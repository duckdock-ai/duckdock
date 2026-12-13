import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { createProject, saveMemory, setSetting } from '../db.js';
import './chunks.js';
import { fillEmbeddings, indexStatus } from './embeddings.js';
import { fillTerms } from './terms.js';
import { foundByMeaning, searchByMeaning } from './memory.js';
import { parseJson } from '../platform/stored.js';

const Fixture = z.object({ pages: z.array(z.object({ title: z.string(), body: z.string() })), questions: z.array(z.object({ ask: z.string(), page: z.string() })) });
const fixture = parseJson(readFileSync(new URL('./searchEval.json', import.meta.url), 'utf8'), Fixture);
const TOP = 3;
const SHOWN = 5;
const MODEL_ARGS = 2;
const LABEL_WIDTH = 28;
const WORDS = 'words only';

const AGENT_TERMS = 'agent-terms';
const TERMS_KEY = 'knowledge_terms_model';
const TERMS_MODEL = 'haiku';
const asked = process.argv.slice(MODEL_ARGS);
setSetting(TERMS_KEY, '');
setSetting('knowledge_embed_model', '');
const project = createProject({ name: 'Search evaluation', repo_path: '', base_branch: 'main', slots: 1 });
const titles = new Map(fixture.pages.map((page) => [saveMemory({ project_id: project.id, kind: 'note', title: page.title, body: page.body, author: 'evaluation', origin: 'person' }).id, page.title]));

async function score(label: string): Promise<void> {
  let first = 0;
  let top = 0;
  const missed: string[] = [];
  let handed = 0;
  for (const question of fixture.questions) {
    const { found, note } = await searchByMeaning(project.id, question.ask, SHOWN);
    if (note) throw new Error(note);
    handed += (await foundByMeaning(project.id, question.ask)).length;
    const place = found.findIndex((hit) => titles.get(hit.entry.id) === question.page);
    if (place === 0) first++;
    if (place >= 0 && place < TOP) top++; else missed.push(question.ask);
  }
  const all = fixture.questions.length;
  console.log(`${label.padEnd(LABEL_WIDTH)} first ${first}/${all}   top ${TOP}: ${top}/${all}   characters handed to the agent per question: ${Math.round(handed / all)}`);
  console.log(`  missed: ${missed.join(' · ') || 'none'}`);
}

await score(WORDS);
if (asked.includes(AGENT_TERMS)) {
  setSetting(TERMS_KEY, TERMS_MODEL);
  await fillTerms();
  const status = indexStatus(project.id);
  if (status.termsError || status.termed < status.chunks) throw new Error(`${AGENT_TERMS}: ${status.termsError || `${status.termed} of ${status.chunks} chunks have terms`}`);
  await score(`words + ${AGENT_TERMS}`);
}
for (const model of asked.filter((name) => name !== AGENT_TERMS)) {
  setSetting('knowledge_embed_model', model);
  await fillEmbeddings();
  const status = indexStatus(project.id);
  if (status.error || status.embedded < status.chunks) throw new Error(`${model}: ${status.error || `${status.embedded} of ${status.chunks} chunks embedded`}`);
  await score(`words + ${model}`);
}
