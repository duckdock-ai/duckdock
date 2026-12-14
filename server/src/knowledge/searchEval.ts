import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { createConnection, createProject, saveMemory, setSetting, type MemoryEntry } from '../db.js';
import { setEmbedder } from '../settings/config.js';
import './chunks.js';
import { fillEmbeddings, indexStatus } from './embeddings.js';
import { fillTerms } from './terms.js';
import { foundByMeaning, memoryBriefFor, searchByMeaning, type Found } from './memory.js';
import { parseJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';

const Answer = z.object({ page: z.string().optional(), file: z.string().optional(), needles: z.array(z.string()).optional(), pages: z.array(z.number()).optional() });
const Question = z.object({ ask: z.string(), lang: z.enum(['ru', 'en']), group: z.enum(['short', 'long', 'pdf']), answer: z.array(Answer) });
const Start = z.object({ title: z.string(), lang: z.enum(['ru', 'en']), answer: z.array(Answer) });
const Questions = z.object({ questions: z.array(Question), starts: z.array(Start) });
const Pages = z.array(z.object({ title: z.string(), body: z.string() }));
type Answer = z.infer<typeof Answer>;
type Question = z.infer<typeof Question>;

const HERE = new URL('./searchEval/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, HERE), 'utf8');
const { questions, starts } = parseJson(read('questions.json'), Questions);
const pages = parseJson(read('pages.json'), Pages);
const CORPUS = ['README.md', 'docs/architecture.md', 'docs/engineering.md', 'docs/review.md', 'docs/contributing.md', 'docs/specs/oauth-security-bcp.pdf'];
const TEXT_FILE = /\.(md|txt)$/;

const SHOWN = 8;
const TOP = 3;
const PERCENT = 100;
const PLACES = 2;
const RUNS_ARG = /^runs=(\d+)$/;
const ARGS_FROM = 2;
const AGENT_TERMS = 'agent-terms';
const TERMS_KEY = 'knowledge_terms_model';
const LOCAL_OPENAI_API = 'http://localhost:11434/v1';
const TERMS_MODEL = 'haiku';

const flat = (text: string) => text.replace(/\s+/g, ' ');
const corpusText = new Map(CORPUS.filter((path) => TEXT_FILE.test(path)).map((path) => [path, read(`corpus/${path}`)]));
const flatCorpus = new Map([...corpusText].map(([path, text]) => [path, flat(text)]));

function covers(hit: Found, answer: Answer): boolean {
  if (answer.page) return hit.entry.title === answer.page;
  if (hit.entry.title !== answer.file) return false;
  if (answer.pages) return false;
  const whole = flatCorpus.get(answer.file) ?? '';
  const piece = flat(hit.text).trim();
  const from = whole.indexOf(piece);
  return (answer.needles ?? []).some((needle) => {
    if (from < 0) return piece.includes(needle);
    const at = whole.indexOf(needle, from);
    return at >= from && at < from + piece.length;
  });
}
const placeOf = (found: Found[], answers: Answer[]) => found.findIndex((hit) => answers.some((answer) => covers(hit, answer)));

interface Tally { first: number; top: number; reciprocal: number; chars: number; asked: number; missed: string[] }
const empty = (): Tally => ({ first: 0, top: 0, reciprocal: 0, chars: 0, asked: 0, missed: [] });
const share = (part: number, all: number) => (all ? `${((part / all) * PERCENT).toFixed(0)}%` : '-');

async function scoreOne(projectId: string, question: Question, tally: Tally): Promise<void> {
  const { found, note } = await searchByMeaning(projectId, question.ask, SHOWN);
  if (note) throw new Error(note);
  const place = placeOf(found, question.answer);
  tally.asked++;
  tally.chars += (await foundByMeaning(projectId, question.ask)).length;
  if (place === 0) tally.first++;
  if (place >= 0 && place < TOP) tally.top++;
  if (place >= 0) tally.reciprocal += 1 / (place + 1); else tally.missed.push(question.ask);
}

const RELATED_LINE = /^- \[([^\]]+)\]/;
async function startHits(projectId: string, titles: Map<string, string>): Promise<{ hits: number; asked: number }> {
  let hits = 0;
  for (const start of starts) {
    const brief = await memoryBriefFor(projectId, start.title);
    const heading = m().memoryRelevant.split('\n')[0] ?? '';
    const related = brief.split('\n\n').find((part) => part.startsWith(heading)) ?? '';
    const ids = related.split('\n').map((line) => RELATED_LINE.exec(line)?.[1]).filter((id): id is string => !!id);
    if (ids.some((id) => start.answer.some((answer) => titles.get(id) === (answer.page ?? answer.file)))) hits++;
  }
  return { hits, asked: starts.length };
}

const GROUPS = ['all', 'en', 'ru', 'short', 'long', 'pdf'];
const groupsOf = (q: Question) => ['all', q.lang, q.group];
async function score(label: string, projectId: string, titles: Map<string, string>): Promise<void> {
  const tallies = new Map<string, Tally>();
  for (const question of questions) {
    const own = empty();
    await scoreOne(projectId, question, own);
    for (const group of groupsOf(question)) {
      const tally = tallies.get(group) ?? empty();
      tally.first += own.first; tally.top += own.top; tally.reciprocal += own.reciprocal; tally.chars += own.chars; tally.asked += own.asked; tally.missed.push(...own.missed);
      tallies.set(group, tally);
    }
  }
  const startPick = await startHits(projectId, titles);
  for (const group of GROUPS) {
    const t = tallies.get(group);
    if (!t) continue;
    console.log(`| ${label} | ${group} | ${t.asked} | ${share(t.first, t.asked)} | ${share(t.top, t.asked)} | ${(t.reciprocal / t.asked).toFixed(PLACES)} | ${Math.round(t.chars / t.asked)} |${group === 'all' ? ` ${startPick.hits}/${startPick.asked} |` : ' |'}`);
  }
  console.log(`missed (${label}): ${tallies.get('all')?.missed.join(' · ') || 'none'}`);
}

const MS_PER_SECOND = 1000;
async function timed(what: string, work: () => Promise<void>): Promise<void> {
  const started = Date.now();
  await work();
  console.log(`${what}: ${((Date.now() - started) / MS_PER_SECOND).toFixed(1)} s`);
}

function loadProject(run: number): { id: string; titles: Map<string, string> } {
  const project = createProject({ name: `Search evaluation ${run}`, repo_path: '', base_branch: 'main', slots: 1 });
  const save = (title: string, body: string): MemoryEntry => saveMemory({ project_id: project.id, kind: 'note', title, body, author: 'evaluation', origin: 'person' });
  const titles = new Map<string, string>();
  for (const page of pages) titles.set(save(page.title, page.body).id, page.title);
  for (const [path, text] of corpusText) titles.set(save(path, text).id, path);
  return { id: project.id, titles };
}

const asked = process.argv.slice(ARGS_FROM);
const runs = Number(asked.map((arg) => RUNS_ARG.exec(arg)?.[1]).find(Boolean) ?? 1);
const vectorModel = asked.find((arg) => arg !== AGENT_TERMS && !RUNS_ARG.test(arg)) ?? '';
setSetting(TERMS_KEY, '');
setEmbedder('', '');
const vectorsBy = vectorModel ? createConnection({ name: 'Ollama', runtime: 'duckdock', provider: 'ollama-openai', auth: 'endpoint', base_url: LOCAL_OPENAI_API, models: vectorModel }).id : '';
console.log(`not indexed: ${CORPUS.filter((path) => !TEXT_FILE.test(path)).join(', ') || 'none'} (no reader for the format)`);
console.log('| variant | questions | n | hit@1 | hit@3 | MRR@8 | chars | start pick |');
console.log('|---|---|---|---|---|---|---|---|');
for (let run = 1; run <= runs; run++) {
  setSetting(TERMS_KEY, '');
  setEmbedder('', '');
  const project = loadProject(run);
  if (run === 1) await score('words', project.id, project.titles);
  if (vectorModel) {
    setEmbedder(vectorsBy, vectorModel);
    if (run === 1) await timed(`vectors of ${indexStatus(project.id).chunks} chunks`, fillEmbeddings); else await fillEmbeddings();
    const status = indexStatus(project.id);
    if (status.error || status.embedded < status.chunks) throw new Error(`${vectorModel}: ${status.error || `${status.embedded} of ${status.chunks} chunks embedded`}`);
    if (run === 1) await score(`words + ${vectorModel}`, project.id, project.titles);
    setEmbedder('', '');
  }
  if (!asked.includes(AGENT_TERMS)) continue;
  setSetting(TERMS_KEY, TERMS_MODEL);
  await timed(`terms (run ${run})`, fillTerms);
  const status = indexStatus(project.id);
  if (status.termsError || status.termed < status.chunks) throw new Error(`${AGENT_TERMS}: ${status.termsError || `${status.termed} of ${status.chunks} chunks have terms`}`);
  await score(`words + terms #${run}`, project.id, project.titles);
  if (!vectorModel) continue;
  setEmbedder(vectorsBy, vectorModel);
  await score(`words + terms + ${vectorModel} #${run}`, project.id, project.titles);
}
