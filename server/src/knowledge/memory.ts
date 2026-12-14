import { chunksById, getMemory, getMemoryVersion, listMemory, placeMemory, type Chunk, saveMemory, type MemoryEntry, type MemoryKind, type MemoryOrigin, type Proposal, type Source } from '../db.js';
import { propose, seenPage } from './proposals.js';
import { collectionTable, describeCollection, pagePropsSet } from './pageProperties.js';
import { agentActor, run } from '../platform/command.js';
import type { LinkedProject } from '../projects/linked.js';
import type { Launch } from '../processes/processes.js';
import type { Skill } from './skills.js';
import { linkedPages, pageLink } from './links.shared.js';
import { gist, joinSections, mergeSections, splitSections } from './sections.shared.js';
import { searchChunks } from './chunks.js';
import { embedderOn, nearestChunks } from './embeddings.js';
import { m } from '../platform/i18n.js';
import type { RunOutcome } from '../flows/runtools.js';

const PLAN_LIMIT = 6000;
const LISTED = 40;
const MAX_TREE_DEPTH = 8;
const STEM_WORD_CHARS = 4;
const STEM_LONG_WORD_CHARS = 6;
const STEM_LONG_ENDING_CHARS = 2;
const PASSAGE_LEAD_PART = 3;
const unconfirmed = (e: MemoryEntry) => (e.confirmed ? '' : ` (${m().memoryUnconfirmed})`);
const by = (e: MemoryEntry) => `${e.author}${e.confirmed ? '' : `, ${m().memoryUnconfirmed}`}`;
const line = (e: MemoryEntry & { depth?: number }) => `${'  '.repeat(e.depth ?? 0)}- [${e.id}] ${e.kind}: ${e.title}${unconfirmed(e)}`;
export function readEntry(e: MemoryEntry): string {
  const all = listMemory(e.project_id);
  const title = (id: string) => all.find((x) => x.id === id)?.title;
  const out = linkedPages(e.body).filter((id) => title(id)).map((id) => `- [${id}] ${title(id)}`);
  const back = all.filter((x) => x.id !== e.id && linkedPages(x.body).includes(e.id)).map((x) => `- [${x.id}] ${x.title}`);
  const parent = e.parent_id ? all.find((x) => x.id === e.parent_id) : undefined;
  const kids = all.filter((x) => x.parent_id === e.id).map((x) => `- [${x.id}] ${x.title}`);
  return [
    `# ${e.title}\n(${e.kind}${e.status === 'obsolete' ? ', obsolete' : ''}, ${by(e)}${parent ? `, under [${parent.id}] ${parent.title}` : ''})`,
    e.body,
    ...[describeCollection(e)].filter(Boolean),
    ...(kids.length ? [`Entries under this one:\n${kids.join('\n')}`] : []),
    ...(out.length ? [`Links to:\n${out.join('\n')}`] : []),
    ...(back.length ? [`Linked from:\n${back.join('\n')}`] : []),
  ].join('\n\n');
}
export function treeOrder(entries: MemoryEntry[]): (MemoryEntry & { depth: number })[] {
  const ids = new Set(entries.map((e) => e.id));
  const under = (parent: string | null) => entries.filter((e) => (e.parent_id && ids.has(e.parent_id) ? e.parent_id : null) === parent).sort((a, b) => a.position - b.position);
  const out: (MemoryEntry & { depth: number })[] = [];
  const walk = (parent: string | null, depth: number) => { for (const e of under(parent)) { out.push({ ...e, depth }); if (depth < MAX_TREE_DEPTH) walk(e.id, depth + 1); } };
  walk(null, 0);
  return out;
}

const ATTACHED_LIMIT = 24_000;
function pagesWithin(pages: MemoryEntry[], limit: number): { whole: string[]; left: MemoryEntry[] } {
  const whole: string[] = [];
  const left: MemoryEntry[] = [];
  let used = 0;
  for (const page of pages) {
    if (used + page.body.length > limit) { left.push(page); continue; }
    used += page.body.length;
    whole.push(`## ${page.title} [${page.id}]\n${page.body}`);
  }
  return { whole, left };
}
export function attachedPages(ids: string[]): string {
  const pages = ids.map((id) => getMemory(id)).filter((e): e is MemoryEntry => !!e && e.status === 'active');
  if (!pages.length) return '';
  const { whole, left } = pagesWithin(pages, ATTACHED_LIMIT);
  return [m().memoryAttached, ...whole, left.length ? m().memoryAttachedLeft(left.map(line).join('\n')) : ''].filter(Boolean).join('\n\n');
}

const STANDARDS_LIMIT = 12_000;
const SERVED_KINDS: readonly string[] = ['standard', 'gotcha'];
export function standardsBrief(projectId: string): { text: string; ids: string[] } {
  const pages = listMemory(projectId).filter((e) => SERVED_KINDS.includes(e.kind) && e.confirmed === 1 && e.status === 'active');
  if (!pages.length) return { text: '', ids: [] };
  const { whole, left } = pagesWithin(pages, STANDARDS_LIMIT);
  return { text: [m().standardsBrief, ...whole, left.length ? m().standardsLeft(left.map(line).join('\n')) : ''].filter(Boolean).join('\n\n'), ids: pages.map((page) => page.id) };
}

export function memoryBrief(projectId: string, related: Found[] = [], attached: string[] = []): string {
  const entries = listMemory(projectId).filter((e) => e.status === 'active' && !attached.includes(e.id));
  if (!entries.length) return '';
  const plan = entries.find((e) => e.kind === 'plan');
  const rest = treeOrder(entries.filter((e) => e.kind !== 'plan' && !related.some((x) => x.entry.id === e.id))).slice(0, LISTED);
  const parts = [m().memoryHeader];
  if ([...(plan ? [plan] : []), ...related.map((x) => x.entry), ...rest].some((e) => !e.confirmed)) parts.push(m().memoryUnconfirmedNote);
  if (plan) parts.push(`## ${plan.title}${unconfirmed(plan)}\n${plan.body.length > PLAN_LIMIT ? `${plan.body.slice(0, PLAN_LIMIT)}\n… (memory_read ${plan.id})` : plan.body}`);
  if (related.length) parts.push(`${m().memoryRelevant}\n${related.map(pointer).join('\n')}`);
  if (rest.length) parts.push(`${m().memoryIndex}\n${rest.map(line).join('\n')}`);
  return parts.join('\n\n');
}
export async function memoryBriefFor(projectId: string, about: string, attached: string[] = []): Promise<string> {
  return memoryBrief(projectId, await relevantTo(projectId, about, attached), attached);
}

const FOUND = 8;
const RELEVANT = 5;
const RELATED_SHOWN = 4;
const PASSAGE = 600;
const GIST = 160;
const TASK_WORDS = 12;
const MIN_TASK_WORD = 4;
const wordsOf = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
const stem = (word: string) => `"${word.length >= STEM_LONG_WORD_CHARS ? word.slice(0, -STEM_LONG_ENDING_CHARS) : word.length >= STEM_WORD_CHARS ? word.slice(0, -1) : word}"*`;

export interface Found { entry: MemoryEntry; section: string; heading: string; text: string }
const CHUNKS_PER_PAGE = 4;
export function searchMemory(projectId: string, query: string, limit = FOUND): Found[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const found: Found[] = [];
  for (const chunk of searchChunks(projectId, words.map(stem), limit * CHUNKS_PER_PAGE)) {
    if (found.some((f) => f.entry.id === chunk.memory_id)) continue;
    const entry = getMemory(chunk.memory_id);
    if (entry) found.push({ entry, section: chunk.section, heading: chunk.heading, text: chunk.text });
  }
  return found.slice(0, limit);
}

const plain = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
const RULE_PAGE_WHOLE = 2000;
export function rulePages(rules: string, projectId: string): string {
  const pages = linkedPages(rules).map((id) => getMemory(id)).filter((e): e is MemoryEntry => !!e && e.project_id === projectId && e.status === 'active');
  if (!pages.length) return '';
  return [m().rulePages, ...pages.map((e) => (e.body.length <= RULE_PAGE_WHOLE ? `## ${e.title} [${e.id}]\n${plain(e.body)}` : `## ${e.title} [${e.id}]\n${m().rulePageLong(e.id, e.body.length)}`))].join('\n\n');
}

function passage(text: string, query: string): string {
  const low = text.toLowerCase();
  const at = wordsOf(query).map((w) => low.indexOf(w.length >= STEM_LONG_WORD_CHARS ? w.slice(0, -STEM_LONG_ENDING_CHARS) : w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const from = Math.max(0, at - PASSAGE / PASSAGE_LEAD_PART);
  return plain(`${from > 0 ? '…' : ''}${text.slice(from, from + PASSAGE).trim()}${text.length > from + PASSAGE ? '…' : ''}`);
}
function related(e: MemoryEntry, all: MemoryEntry[]): string {
  const out = linkedPages(e.body).map((id) => all.find((x) => x.id === id)).filter((x): x is MemoryEntry => !!x);
  const back = all.filter((x) => x.id !== e.id && linkedPages(x.body).includes(e.id));
  const near = [...new Map([...out, ...back].map((x) => [x.id, x])).values()].slice(0, RELATED_SHOWN);
  return near.length ? `linked: ${near.map((x) => `[${x.id}] ${x.title}`).join('; ')}` : '';
}
export function foundEntry(f: Found, query: string, all: MemoryEntry[] = listMemory(f.entry.project_id)) {
  return { id: f.entry.id, kind: f.entry.kind, title: f.entry.title, trust: trustOf(f.entry), section: f.section, heading: f.heading, passage: passage(f.text, query), linked: related(f.entry, all) };
}
const inOrder = (near: { id: number }[]): Chunk[] => { const byId = new Map(chunksById(near.map((n) => n.id)).map((c) => [c.id, c])); return near.flatMap((n) => byId.get(n.id) ?? []); };
const RANK_DAMPING = 60;
const rankScore = (place: number) => 1 / (RANK_DAMPING + place + 1);
const hitOf = (chunk: Chunk): Found | undefined => { const entry = getMemory(chunk.memory_id); return entry && { entry, section: chunk.section, heading: chunk.heading, text: chunk.text }; };
function bestPerPage(near: Chunk[]): Chunk[] {
  const seen = new Set<string>();
  return near.filter((c) => !seen.has(c.memory_id) && seen.add(c.memory_id));
}
export async function searchByMeaning(projectId: string, query: string, limit = FOUND): Promise<{ found: Found[]; note: string }> {
  const worded = searchMemory(projectId, query, limit);
  if (!embedderOn() || !query.trim()) return { found: worded, note: '' };
  let near: Chunk[];
  try { near = bestPerPage(inOrder(await nearestChunks(projectId, query, limit * CHUNKS_PER_PAGE))).slice(0, limit); }
  catch (e) { return { found: worded, note: m().searchWordsOnly(e instanceof Error ? e.message : String(e)) }; }
  const scores = new Map<string, { hit: Found; score: number }>();
  worded.forEach((hit, place) => scores.set(hit.entry.id, { hit, score: rankScore(place) }));
  near.forEach((chunk, place) => {
    const had = scores.get(chunk.memory_id);
    const hit = had?.hit ?? hitOf(chunk);
    if (hit) scores.set(chunk.memory_id, { hit, score: (had?.score ?? 0) + rankScore(place) });
  });
  return { found: [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.hit), note: '' };
}

export type Trust = 'rule' | 'note' | 'outside';
export const trustOf = (e: MemoryEntry): Trust => (e.confirmed ? 'rule' : 'note');
const TRUST_LABELS = 'rule: confirmed by a person, follow it. note: not confirmed by a person, check it against the code and the task.';
const pointer = (f: Found) => `- [${f.entry.id}] ${f.entry.kind}: ${f.entry.title}${f.heading ? ` › ${f.heading}` : ''} (${trustOf(f.entry)}) — ${plain(f.text).replace(/\s+/g, ' ').trim().slice(0, GIST)}`;
export const hitsText = (hits: Found[], query: string, all: MemoryEntry[]): string => (hits.length ? [TRUST_LABELS, ...hits.map((hit) => {
  const f = foundEntry(hit, query, all);
  return [`[${f.id}] ${f.kind}: ${f.title} (${f.trust})`, f.heading ? `section ${f.section}: ${f.heading}` : '', f.passage, f.linked].filter(Boolean).join('\n');
})].join('\n\n') : '');
export async function foundByMeaning(projectId: string, query: string, limit?: number): Promise<string> {
  const { found, note } = await searchByMeaning(projectId, query, limit);
  return [hitsText(found, query, listMemory(projectId)) || m().memoryNothing, note].filter(Boolean).join('\n\n');
}

const LEFT_OUT_OF_RELATED: readonly string[] = ['plan', 'area'];
async function relevantTo(projectId: string, about: string, attached: string[]): Promise<Found[]> {
  const words = wordsOf(about).filter((w) => w.length >= MIN_TASK_WORD).slice(0, TASK_WORDS);
  if (!words.length) return [];
  const { found } = await searchByMeaning(projectId, words.join(' '), RELEVANT * 2);
  return found.filter((f) => f.entry.status === 'active' && !LEFT_OUT_OF_RELATED.includes(f.entry.kind) && !attached.includes(f.entry.id)).slice(0, RELEVANT);
}

export function outline(e: MemoryEntry): string {
  const sections = splitSections(e.body);
  const head = `# ${e.title} [${e.id}] (${e.kind}${e.status === 'obsolete' ? ', obsolete' : ''}, version ${e.version}, ${by(e)})`;
  return sections.length ? `${head}\n${sections.map((s) => `- ${s.id} (${s.body.length} chars)${s.heading ? `: ${s.heading}` : ''} — ${gist(s)}`).join('\n')}` : `${head}\n(empty)`;
}

export function readSection(e: MemoryEntry, sectionId: string): string {
  const s = splitSections(e.body).find((x) => x.id === sectionId);
  return s ? `${s.heading ? `## ${s.heading}\n` : ''}${s.body}` : `no section "${sectionId}"; sections: ${splitSections(e.body).map((x) => x.id).join(', ') || 'none'}`;
}

function proposePage(ctx: Pick<ToolContext, 'projectId' | 'author'> & { taskId: string }, at: Record<'id' | 'parent' | 'reason', unknown>, page: { kind: MemoryKind; title: string; body: string }): string {
  const said = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const id = said(at.id); const parent = said(at.parent); const reason = said(at.reason);
  try { return proposed(propose({ projectId: ctx.projectId, taskId: ctx.taskId, author: ctx.author, ...page, ...(id ? { id } : {}), ...(parent ? { parent } : {}), ...(reason ? { reason } : {}) })); } catch (e) { return e instanceof Error ? e.message : String(e); }
}
const proposed = (p: Proposal) => m().memoryProposed(p.memory_id ?? p.id, p.title);
export function editSection(ctx: Pick<ToolContext, 'projectId' | 'taskId' | 'author'> & { origin?: MemoryOrigin; from?: Source }, id: string, sectionId: string | undefined, heading: string | undefined, text: { body: string; reason?: string }): string {
  const { projectId, author } = ctx;
  const { body } = text;
  const e = seenPage(id, ctx.taskId);
  if (!e || e.project_id !== projectId) return m().memoryNotFound;
  const sections = splitSections(e.body);
  const at = sectionId ? sections.findIndex((s) => s.id === sectionId) : -1;
  const was = sections[at];
  if (was) sections[at] = { ...was, heading: was.heading && heading ? heading : was.heading, body: body.trim() };
  else if (heading?.trim()) sections.push({ id: '', heading: heading.trim(), body: body.trim() });
  else return `no section "${sectionId ?? ''}"; pass heading to add a new section. Sections: ${sections.map((s) => s.id).join(', ') || 'none'}`;
  if (ctx.taskId) return proposed(propose({ projectId, taskId: ctx.taskId, author, id: e.id, kind: e.kind, title: e.title, body: joinSections(sections), ...(text.reason ? { reason: text.reason } : {}) }));
  const saved = saveMemory({ id: e.id, project_id: projectId, kind: e.kind, title: e.title, body: joinSections(sections), author, origin: ctx.origin ?? 'agent', ...(ctx.from ? { from: ctx.from } : {}) });
  return `saved ${saved.id} version ${saved.version}`;
}

export class MemoryConflict extends Error { constructor(public current: MemoryEntry) { super(m().memoryConflict(current.author)); } }

export function saveEdited(entry: Parameters<typeof saveMemory>[0] & { id: string }, baseVersion: number, force = false): MemoryEntry {
  const current = getMemory(entry.id);
  if (!current || current.version === baseVersion || force) return saveMemory(entry);
  const base = getMemoryVersion(entry.id, baseVersion);
  const merged = base && entry.title === base.title ? mergeSections(base.body, entry.body, current.body) : null;
  if (merged === null) throw new MemoryConflict(current);
  return saveMemory({ ...entry, title: current.title, body: merged });
}

export type RunRole = 'work' | 'review';
export interface ToolContext {
  projectId: string; taskId: string | null; author: string;
  readOnly: boolean;
  role: RunRole;
  outcome: RunOutcome;
  skills?: Skill[];
  linked?: LinkedProject[];
  output?: Record<string, unknown> | null;
  worktree?: string;
  contract?: StepContract;
  stepTools?: string[];
  only?: string[];
  launch?: Launch;
}
export interface StepContract { doubt: boolean; marks: boolean }
export interface DockTool {
  name: string;
  roles?: RunRole[];
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run(args: Record<string, unknown>, ctx: ToolContext): string | Promise<string>;
}


export const memoryTools: DockTool[] = [
  {
    name: 'memory_search',
    description: 'Search the project memory (plan, decisions, notes) by words and, when search by meaning is set up, by meaning; best matches first. Returns ids, titles, the section that matched with its passage, and the entries one link away. Pass the section id to memory_read to read only that part. Use before designing or changing anything that may already be decided.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What you are looking for: words or a question, in any language. Sections that have all the words come first, then those with some of them, merged with the matches by meaning when that is set up.' } }, required: ['query'] },
    run: ({ query }, ctx) => foundByMeaning(ctx.projectId, String(query ?? '')),
  },
  {
    name: 'memory_read',
    description: 'Read a memory entry by its id. For a long entry call memory_outline first and pass `section` to read only the part you need.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, section: { type: 'string', description: 'Section id from memory_outline' } }, required: ['id'] },
    run: ({ id, section }, ctx) => {
      const e = seenPage(String(id), ctx.taskId);
      if (!e || e.project_id !== ctx.projectId) return m().memoryNotFound;
      return typeof section === 'string' && section ? readSection(e, section) : readEntry(e);
    },
  },
  {
    name: 'memory_outline',
    description: 'List the sections of a memory entry: section ids, headings, sizes and the first line of each. Cheap; use it before reading or editing a long entry.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: ({ id }, ctx) => { const e = seenPage(String(id), ctx.taskId); return e && e.project_id === ctx.projectId ? outline(e) : m().memoryNotFound; },
  },
  {
    name: 'memory_edit_section',
    roles: ['work'],
    description: 'Rewrite one section of a memory entry and leave the rest untouched. Prefer this to memory_save for an existing entry: other sections may be edited by someone else at the same time. `section` is an id from memory_outline; to add a new section omit it and pass `heading`. Start the section with one sentence that says what it is about.',
    inputSchema: {
      type: 'object',
      properties: { reason: { type: 'string', description: 'Inside a task: one line on why the knowledge should change' }, id: { type: 'string' }, section: { type: 'string' }, heading: { type: 'string', description: 'Heading of a new section, or a new heading for an existing one' }, body: { type: 'string', description: 'The section text in Markdown, without its heading line' } },
      required: ['id', 'body'],
    },
    run: ({ id, section, heading, body, reason }, ctx) => {
      const e = seenPage(String(id), ctx.taskId);
      if (e?.kind === 'plan') return m().memoryPlanOperator;
      if (!ctx.taskId && ctx.readOnly) return m().memoryReadOnly;
      return editSection(ctx, String(id), typeof section === 'string' ? section : undefined, typeof heading === 'string' ? heading : undefined, { body: String(body ?? ''), reason: typeof reason === 'string' ? reason : '' });
    },
  },
  {
    name: 'memory_save',
    roles: ['work'],
    description: 'Record a decision or a note in the project memory so later tasks and agents know it. A decision: what was chosen and why, in a few sentences. A note: a fact about the project that is costly to rediscover. Pass id to rewrite an existing entry.',
    inputSchema: {
      type: 'object',
      properties: { reason: { type: 'string', description: 'Inside a task: one line on why the knowledge should change' }, kind: { type: 'string', enum: ['decision', 'note'] }, title: { type: 'string' }, body: { type: 'string', description: 'Markdown. To link another entry write [its title](/p/<project id>/memory?page=<entry id>); memory_read lists such links with their ids.' }, id: { type: 'string', description: 'Existing entry to rewrite' }, parent: { type: 'string', description: 'For a new entry: id of the entry to put it under' } },
      required: ['kind', 'title', 'body'],
    },
    run: ({ kind, title, body, id, parent, reason }, ctx) => {
      if (!ctx.taskId && ctx.readOnly) return m().memoryReadOnly;
      if (kind !== 'decision' && kind !== 'note') return 'kind must be decision or note';
      if (!String(title ?? '').trim() || !String(body ?? '').trim()) return 'title and body are required';
      if (ctx.taskId) return proposePage({ ...ctx, taskId: ctx.taskId }, { id, parent, reason }, { kind, title: String(title).trim(), body: String(body).trim() });
      const saved = saveMemory({ ...(typeof id === 'string' && id ? { id } : {}), project_id: ctx.projectId, kind: kind as MemoryKind, title: String(title).trim(), body: String(body).trim(), author: ctx.author, origin: 'agent', task_id: ctx.taskId, ...(typeof parent === 'string' && parent ? { parent_id: parent } : {}) });
      return `saved ${saved.id}; link to it as [${saved.title}](${pageLink(ctx.projectId, saved.id)})`;
    },
  },
  {
    name: 'memory_props',
    roles: ['work'],
    description: `${pagePropsSet.description} memory_read of the area lists the properties and their choices.`,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, props: { type: 'object', description: 'Values by property name, e.g. {"Status": "Accepted"}' } }, required: ['id', 'props'] },
    run: ({ id, props }, ctx) => {
      if (ctx.readOnly) return m().memoryReadOnly;
      if (getMemory(String(id))?.project_id !== ctx.projectId) return m().memoryNothing;
      try { return JSON.stringify(run(pagePropsSet, { id, props }, agentActor(ctx))); } catch (e) { return e instanceof Error ? e.message : String(e); }
    },
  },
  {
    name: 'memory_table',
    description: 'The pages of a knowledge area as a table: one line per page with its property values. For an area whose pages have properties.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The area' } }, required: ['id'] },
    run: ({ id }, ctx) => { const area = getMemory(String(id)); return area?.project_id === ctx.projectId ? collectionTable(area) || m().memoryNothing : m().memoryNothing; },
  },
  {
    name: 'memory_move',
    roles: ['work'],
    description: 'Put a memory entry under another entry, or at the top level. The list of entries in your instructions is this tree.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, parent: { type: 'string', description: 'Id of the new parent entry; omit for the top level' } }, required: ['id'] },
    run: ({ id, parent }, ctx) => {
      if (ctx.readOnly) return m().memoryReadOnly;
      const e = getMemory(String(id));
      if (!e || e.project_id !== ctx.projectId) return m().memoryNotFound;
      try { placeMemory(e.id, { parent_id: typeof parent === 'string' && parent ? parent : null }); } catch (err) { return err instanceof Error ? err.message : String(err); }
      return `moved ${e.id}`;
    },
  },
];
