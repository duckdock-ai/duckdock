import { getMemory, getMemoryVersion, getTask, listMemory, placeMemory, saveMemory, type MemoryEntry, type MemoryKind, type MemoryOrigin, type Proposal, type Source } from '../db.js';
import { propose, seenPage } from './proposals.js';
import { collectionTable, describeCollection, pagePropsSet } from './pageProperties.js';
import { agentActor, run } from '../platform/command.js';
import type { LinkedProject } from '../projects/linked.js';
import type { Launch } from '../processes/processes.js';
import type { Skill } from './skills.js';
import { linkedPages, pageLink } from './links.shared.js';
import { gist, joinSections, mergeSections, splitSections } from './sections.shared.js';
import { hitsText, plain, searchKnowledge, wordsOf, type KnowledgeHit, type SearchAsked } from './search.js';
import { knowledgeSources, outlineIndexed, pageLabel, readIndexed, registerSource } from './sources.js';
import { withOriginalPicture } from './documents.js';
import type { ToolReply } from '../agents/adapters/types.js';
import { m } from '../platform/i18n.js';
import type { RunOutcome } from '../flows/runtools.js';

const PLAN_LIMIT = 6000;
const LISTED = 40;
const MAX_TREE_DEPTH = 8;
const PAGES = 'pages';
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

const isPage = (hit: KnowledgeHit) => hit.source === PAGES;
export function memoryBrief(projectId: string, related: KnowledgeHit[] = [], attached: string[] = []): string {
  const entries = listMemory(projectId).filter((e) => e.status === 'active' && !attached.includes(e.id));
  if (!entries.length && !related.length) return '';
  const plan = entries.find((e) => e.kind === 'plan');
  const rest = treeOrder(entries.filter((e) => e.kind !== 'plan' && !related.some((x) => isPage(x) && x.ref === e.id))).slice(0, LISTED);
  const parts = [m().memoryHeader];
  if ([...(plan ? [plan] : []), ...rest].some((e) => !e.confirmed) || related.some((x) => isPage(x) && x.trust !== 'rule')) parts.push(m().memoryUnconfirmedNote);
  if (plan) parts.push(`## ${plan.title}${unconfirmed(plan)}\n${plan.body.length > PLAN_LIMIT ? `${plan.body.slice(0, PLAN_LIMIT)}\n… (memory_read ${plan.id})` : plan.body}`);
  if (related.length) parts.push(`${m().memoryRelevant}\n${related.map(pointer).join('\n')}`);
  if (rest.length) parts.push(`${m().memoryIndex}\n${rest.map(line).join('\n')}`);
  return parts.join('\n\n');
}
export async function memoryBriefFor(projectId: string, about: string, attached: string[] = []): Promise<string> {
  return memoryBrief(projectId, await relevantTo(projectId, about, attached), attached);
}

const RELEVANT = 5;
const RELATED_SHOWN = 4;
const GIST = 160;
const TASK_WORDS = 12;
const MIN_TASK_WORD = 4;

const RULE_PAGE_WHOLE = 2000;
export function rulePages(rules: string, projectId: string): string {
  const pages = linkedPages(rules).map((id) => getMemory(id)).filter((e): e is MemoryEntry => !!e && e.project_id === projectId && e.status === 'active');
  if (!pages.length) return '';
  return [m().rulePages, ...pages.map((e) => (e.body.length <= RULE_PAGE_WHOLE ? `## ${e.title} [${e.id}]\n${plain(e.body)}` : `## ${e.title} [${e.id}]\n${m().rulePageLong(e.id, e.body.length)}`))].join('\n\n');
}

function related(e: MemoryEntry, all: MemoryEntry[]): string {
  const out = linkedPages(e.body).map((id) => all.find((x) => x.id === id)).filter((x): x is MemoryEntry => !!x);
  const back = all.filter((x) => x.id !== e.id && linkedPages(x.body).includes(e.id));
  const near = [...new Map([...out, ...back].map((x) => [x.id, x])).values()].slice(0, RELATED_SHOWN);
  return near.length ? `linked: ${near.map((x) => `[${x.id}] ${x.title}`).join('; ')}` : '';
}
const linkedOf = (projectId: string) => {
  const all = listMemory(projectId);
  return (hit: KnowledgeHit) => { const e = isPage(hit) ? all.find((x) => x.id === hit.ref) : undefined; return e ? related(e, all) : ''; };
};

const pointer = (hit: KnowledgeHit) => `- [${hit.ref}] ${hit.kind}: ${hit.title}${hit.heading ? ` › ${hit.heading}` : ''}${hit.pages ? ` › ${pageLabel(hit.pages)}` : ''} (${hit.trust}) — ${plain(hit.text).replace(/\s+/g, ' ').trim().slice(0, GIST)}`;
const viewerOf = (ctx: ToolContext): string | null => (ctx.taskId ? getTask(ctx.taskId)?.author || null : null);
export async function foundByMeaning(projectId: string, query: string, asked: SearchAsked = {}): Promise<string> {
  const { found, note } = await searchKnowledge(projectId, query, asked);
  return [hitsText(found, query, linkedOf(projectId)) || m().memoryNothing, note].filter(Boolean).join('\n\n');
}

const LEFT_OUT_OF_RELATED: readonly string[] = ['plan', 'area'];
const fitsRelated = (attached: string[]) => (hit: KnowledgeHit) => {
  if (!isPage(hit)) return !attached.includes(hit.ref);
  const e = getMemory(hit.ref);
  return !!e && e.status === 'active' && !LEFT_OUT_OF_RELATED.includes(e.kind) && !attached.includes(e.id);
};
async function relevantTo(projectId: string, about: string, attached: string[]): Promise<KnowledgeHit[]> {
  const words = wordsOf(about).filter((w) => w.length >= MIN_TASK_WORD).slice(0, TASK_WORDS);
  if (!words.length) return [];
  const { found } = await searchKnowledge(projectId, words.join(' '), { limit: RELEVANT * 2 });
  return found.filter(fitsRelated(attached)).slice(0, RELEVANT);
}

registerSource({
  id: PAGES,
  describe: 'knowledge pages: the plan, decisions, notes, standards and gotchas people and agents wrote',
  hit: (chunk) => {
    const e = getMemory(chunk.ref);
    return e ? { kind: e.kind, trust: e.confirmed ? 'rule' : 'note', stamp: e.status === 'obsolete' ? 'obsolete' : '' } : null;
  },
});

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
  ownPort?: number;
  decisions?: string[];
}
export interface StepContract { doubt: boolean; marks: boolean }
export interface DockTool {
  name: string;
  roles?: RunRole[];
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run(args: Record<string, unknown>, ctx: ToolContext): ToolReply | Promise<ToolReply>;
}


export const memoryTools: DockTool[] = [
  {
    name: 'memory_search',
    get description() { return `Search what the project knows, by words and, when search by meaning is set up, by meaning; best matches first. It searches ${knowledgeSources().map((x) => `${x.id} (${x.describe})`).join('; ')}. Returns for each finding its id in brackets, its title, whether it is a rule, a note or history, the section or page that matched with its passage, and for pages the entries one link away. Pass the id and the section to memory_read to read only that part. Use before designing or changing anything that may already be decided.`; },
    get inputSchema() {
      return { type: 'object' as const, properties: { query: { type: 'string', description: 'What you are looking for: words or a question. Every section has search terms in English, so English finds a section whatever language it is written in. Sections that have all the words come first, then those with some of them, merged with the matches by meaning when that is set up.' }, source: { type: 'string', enum: knowledgeSources().map((x) => x.id), description: 'Search only this kind of knowledge; leave out to search all of them' } }, required: ['query'] };
    },
    run: ({ query, source }, ctx) => foundByMeaning(ctx.projectId, String(query ?? ''), { sources: knowledgeSources().filter((x) => x.id === source).map((x) => x.id), viewer: viewerOf(ctx) }),
  },
  {
    name: 'memory_read',
    description: 'Read a finding by its id: a knowledge page, a document of the repository, a past task or an earlier conversation. For a long one call memory_outline first and pass `section` to read only the part you need. A picture of the repository comes with its description, the text read from it and the picture itself.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The id in brackets from memory_search, the index or the start of the task' }, section: { type: 'string', description: 'Section id from memory_outline or memory_search' } }, required: ['id'] },
    run: ({ id, section }, ctx) => {
      const e = seenPage(String(id), ctx.taskId);
      const part = typeof section === 'string' && section ? section : undefined;
      if (!e || e.project_id !== ctx.projectId) { const found = readIndexed(ctx.projectId, String(id), viewerOf(ctx), part); return found === null ? m().memoryNotFound : withOriginalPicture(ctx.projectId, String(id), found); }
      return part ? readSection(e, part) : readEntry(e);
    },
  },
  {
    name: 'memory_outline',
    description: 'List the sections of a finding: section ids, headings or pages, sizes and the first line of each. Cheap; use it before reading or editing a long one.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: ({ id }, ctx) => { const e = seenPage(String(id), ctx.taskId); return e && e.project_id === ctx.projectId ? outline(e) : outlineIndexed(ctx.projectId, String(id)) ?? m().memoryNotFound; },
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
