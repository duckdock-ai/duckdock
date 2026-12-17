import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { openDatabase, addChat, addDecision, addEvent, createConnection, createConversation, createProject, createTask, DECISION_KINDS, saveMemory, setSetting, setTask, updateConversation } from '../db.js';
import { setEmbedder } from '../settings/config.js';
import './chunks.js';
import { fillEmbeddings, indexStatus } from './embeddings.js';
import { fillTerms } from './terms.js';
import { foundByMeaning, memoryBriefFor } from './memory.js';
import { searchKnowledge, type KnowledgeHit } from './search.js';
import { earlierConversations, indexHistoryNow } from './history.js';
import { knowledgeDocuments, knowledgeDocumentsList } from './indexCommands.js';
import { run } from '../platform/command.js';
import { git } from '../platform/gitRun.js';
import { parseJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';

const EVAL_PERSON = 'eval';

openDatabase();

const GROUP = ['short', 'long', 'pdf', 'history'] as const;
const Answer = z.object({ page: z.string().optional(), file: z.string().optional(), needles: z.array(z.string()).optional(), pages: z.array(z.number()).optional(), task: z.string().optional(), conversation: z.string().optional() });
const Question = z.object({ ask: z.string(), lang: z.enum(['ru', 'en']), group: z.enum(GROUP), answer: z.array(Answer) });
const Start = z.object({ title: z.string(), lang: z.enum(['ru', 'en']), answer: z.array(Answer) });
const Hint = z.object({ first: z.string(), answer: z.string() });
const Questions = z.object({ questions: z.array(Question), starts: z.array(Start), hints: z.array(Hint) });
const Pages = z.array(z.object({ title: z.string(), body: z.string() }));
const History = z.object({
  tasks: z.array(z.object({ title: z.string(), description: z.string(), summary: z.string(), review: z.object({ verdict: z.string(), summary: z.string() }).optional(), decisions: z.array(z.object({ kind: z.enum(DECISION_KINDS), decider: z.string(), why: z.string() })), said: z.array(z.string()) })),
  conversations: z.array(z.object({ title: z.string(), turns: z.array(z.object({ person: z.string(), lead: z.string() })) })),
});
type Answer = z.infer<typeof Answer>;
type Question = z.infer<typeof Question>;

const HERE = new URL('../../test/fixtures/search-eval/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, HERE), 'utf8');
const { questions, starts, hints } = parseJson(read('questions.json'), Questions);
const pages = parseJson(read('pages.json'), Pages);
const history = parseJson(read('history.json'), History);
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
const TERMS_MODEL = 'haiku';
const LOCAL_OPENAI_API = 'http://localhost:11434/v1';

const flat = (text: string) => text.replace(/\s+/g, ' ');
const flatCorpus = new Map(CORPUS.filter((path) => TEXT_FILE.test(path)).map((path) => [path, flat(read(`corpus/${path}`))]));

function needleCovered(hit: KnowledgeHit, file: string, needles: string[]): boolean {
  const whole = flatCorpus.get(file) ?? '';
  const piece = flat(hit.text).trim();
  const from = whole.indexOf(piece);
  return needles.some((needle) => {
    if (from < 0) return piece.includes(needle);
    const at = whole.indexOf(needle, from);
    return at >= from && at < from + piece.length;
  });
}
function covers(hit: KnowledgeHit, answer: Answer): boolean {
  if (answer.page) return hit.source === 'pages' && hit.title === answer.page;
  if (answer.task) return hit.source === 'tasks' && hit.title === answer.task;
  if (answer.conversation) return hit.source === 'conversations' && hit.title === answer.conversation;
  if (hit.ref !== answer.file) return false;
  if (answer.pages) return hit.pages.split(/\D+/).some((p) => answer.pages?.includes(Number(p)));
  return needleCovered(hit, answer.file, answer.needles ?? []);
}
const placeOf = (found: KnowledgeHit[], answers: Answer[]) => found.findIndex((hit) => answers.some((answer) => covers(hit, answer)));

interface Tally { first: number; top: number; reciprocal: number; chars: number; asked: number; missed: string[] }
const empty = (): Tally => ({ first: 0, top: 0, reciprocal: 0, chars: 0, asked: 0, missed: [] });
const share = (part: number, all: number) => (all ? `${((part / all) * PERCENT).toFixed(0)}%` : '-');

async function scoreOne(projectId: string, question: Question): Promise<Tally> {
  const { found, note } = await searchKnowledge(projectId, question.ask, { limit: SHOWN, viewer: EVAL_PERSON });
  if (note) throw new Error(note);
  const place = placeOf(found, question.answer);
  const chars = (await foundByMeaning(projectId, question.ask, { viewer: EVAL_PERSON })).length;
  return { first: place === 0 ? 1 : 0, top: place >= 0 && place < TOP ? 1 : 0, reciprocal: place >= 0 ? 1 / (place + 1) : 0, chars, asked: 1, missed: place >= 0 ? [] : [question.ask] };
}

const RELATED_LINE = /^- \[([^\]]+)\] [^:]+: (.+?)(?: › .*)? \(/;
async function startHits(projectId: string): Promise<number> {
  const heading = m().memoryRelevant.split('\n')[0] ?? '';
  let hits = 0;
  for (const start of starts) {
    const brief = await memoryBriefFor(projectId, start.title);
    const related = brief.split('\n\n').find((part) => part.startsWith(heading)) ?? '';
    const shown = related.split('\n').flatMap((line) => { const got = RELATED_LINE.exec(line); return got?.[1] && got[2] ? [{ ref: got[1], title: got[2] }] : []; });
    if (shown.some((x) => start.answer.some((a) => x.ref === a.file || x.title === (a.page ?? a.task ?? a.conversation)))) hits++;
  }
  return hits;
}

async function hintScore(projectId: string): Promise<string> {
  let right = 0;
  let wrong = 0;
  for (const hint of hints) {
    const shown = await earlierConversations(projectId, hint.first, '');
    if (hint.answer && shown.some((x) => x.title === hint.answer)) right++;
    else if (!hint.answer && shown.length) wrong++;
  }
  const wanted = hints.filter((h) => h.answer).length;
  return `${right}/${wanted} related, ${wrong}/${hints.length - wanted} unrelated`;
}

const GROUPS = ['all', 'en', 'ru', ...GROUP];
async function score(label: string, projectId: string): Promise<void> {
  const tallies = new Map<string, Tally>();
  for (const question of questions) {
    const own = await scoreOne(projectId, question);
    for (const group of ['all', question.lang, question.group]) {
      const t = tallies.get(group) ?? empty();
      tallies.set(group, { first: t.first + own.first, top: t.top + own.top, reciprocal: t.reciprocal + own.reciprocal, chars: t.chars + own.chars, asked: t.asked + own.asked, missed: [...t.missed, ...own.missed] });
    }
  }
  const startPick = `${await startHits(projectId)}/${starts.length}`;
  const hinted = await hintScore(projectId);
  for (const group of GROUPS) {
    const t = tallies.get(group);
    if (t) console.log(`| ${label} | ${group} | ${t.asked} | ${share(t.first, t.asked)} | ${share(t.top, t.asked)} | ${(t.reciprocal / t.asked).toFixed(PLACES)} | ${Math.round(t.chars / t.asked)} |${group === 'all' ? ` ${startPick} | ${hinted} |` : ' | |'}`);
  }
  console.log(`missed (${label}): ${tallies.get('all')?.missed.join(' · ') || 'none'}`);
}

const MS_PER_SECOND = 1000;
async function timed(what: string, work: () => Promise<void>): Promise<void> {
  const started = Date.now();
  await work();
  console.log(`${what}: ${((Date.now() - started) / MS_PER_SECOND).toFixed(1)} s`);
}

async function corpusRepo(): Promise<string> {
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-search-corpus-'));
  for (const path of CORPUS) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), readFileSync(new URL(`corpus/${path}`, HERE)));
  }
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost', 'commit', '-q', '-m', 'corpus']]) await git(repo, ...args);
  return repo;
}
function loadHistory(projectId: string): void {
  for (const t of history.tasks) {
    const task = createTask({ project_id: projectId, title: t.title, description: t.description });
    for (const said of t.said) { const [who = '', ...words] = said.split(': '); addEvent(task.id, 'user', who, words.join(': ')); }
    for (const d of t.decisions) addDecision({ project_id: projectId, task_id: task.id, task_title: t.title, kind: d.kind, decider_kind: 'person', decider: d.decider, rule_id: null, why: d.why, evidence: '[]', gate: '{}', page_id: null, would: '[]' });
    setTask(task.id, { status: 'done', report: JSON.stringify({ work: { by: 'worker', ts: Date.now(), summary: t.summary, checks: [], criteria: [], unfinished: '' }, ...(t.review ? { review: { by: 'reviewer', ts: Date.now(), verdict: t.review.verdict, summary: t.review.summary, findings: 1 } } : {}) }) });
  }
  for (const c of history.conversations) {
    const conversation = createConversation(projectId, EVAL_PERSON);
    updateConversation(conversation.id, { title: c.title });
    for (const turn of c.turns) { addChat(projectId, 'user', turn.person, { conversationId: conversation.id }); addChat(projectId, 'agent', turn.lead, { conversationId: conversation.id }); }
  }
  indexHistoryNow();
}

async function loadProject(n: number): Promise<string> {
  const project = createProject({ name: `Search evaluation ${n}`, repo_path: await corpusRepo(), base_branch: 'main', slots: 1 });
  for (const page of pages) saveMemory({ project_id: project.id, kind: 'note', title: page.title, body: page.body, author: 'evaluation', origin: 'person' });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['README*', 'docs/**'] }, { kind: 'operator' });
  loadHistory(project.id);
  return project.id;
}

const asked = process.argv.slice(ARGS_FROM);
const runs = Number(asked.map((arg) => RUNS_ARG.exec(arg)?.[1]).find(Boolean) ?? 1);
const vectorModel = asked.find((arg) => arg !== AGENT_TERMS && !RUNS_ARG.test(arg)) ?? '';
setSetting(TERMS_KEY, '');
setEmbedder('', '');
const vectorsBy = vectorModel ? createConnection({ name: 'Ollama', runtime: 'duckdock', provider: 'ollama-openai', auth: 'endpoint', base_url: LOCAL_OPENAI_API, models: vectorModel }).id : '';
console.log('| variant | questions | n | hit@1 | hit@3 | MRR@8 | chars | start pick | lead hint |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (let n = 1; n <= runs; n++) {
  setSetting(TERMS_KEY, '');
  setEmbedder('', '');
  const projectId = await loadProject(n);
  if (n === 1) {
    const listed = run(knowledgeDocumentsList, { project_id: projectId }, { kind: 'operator' });
    console.log(`documents: ${listed.documents.map((d) => `${d.path} ${d.state}${d.reason ? ` (${d.reason})` : ''}${d.pages ? `, ${d.pages} pages` : ''}`).join('; ')}`);
    await score('words', projectId);
  }
  if (vectorModel) {
    setEmbedder(vectorsBy, vectorModel);
    if (n === 1) await timed(`vectors of ${indexStatus(projectId).chunks} chunks`, fillEmbeddings); else await fillEmbeddings();
    const status = indexStatus(projectId);
    if (status.error || status.embedded < status.chunks) throw new Error(`${vectorModel}: ${status.error || `${status.embedded} of ${status.chunks} chunks embedded`}`);
    if (n === 1) await score(`words + ${vectorModel}`, projectId);
    setEmbedder('', '');
  }
  if (!asked.includes(AGENT_TERMS)) continue;
  setSetting(TERMS_KEY, TERMS_MODEL);
  await timed(`terms (run ${n})`, fillTerms);
  const status = indexStatus(projectId);
  if (status.termsError || status.termed < status.chunks) throw new Error(`${AGENT_TERMS}: ${status.termsError || `${status.termed} of ${status.chunks} chunks have terms`}`);
  await score(`words + terms #${n}`, projectId);
  if (!vectorModel) continue;
  setEmbedder(vectorsBy, vectorModel);
  await fillEmbeddings();
  await score(`words + terms + ${vectorModel} #${n}`, projectId);
}
