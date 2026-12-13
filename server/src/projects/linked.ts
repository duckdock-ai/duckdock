import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { getProject, type Project } from '../db.js';
import { memoryBrief, searchMemory, type DockTool } from '../knowledge/memory.js';
import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';

export interface ProjectLink { project_id: string; note: string }
export interface LinkedProject { id: string; name: string; repo_path: string; base_branch: string; note: string }

const READ_LINES = 400;
const LINE_LENGTH = 400;
const LIST_LIMIT = 300;
const SEARCH_LIMIT = 80;
const NOTE_CHARS = 300;
const GIT_OUTPUT_BYTES = 8_388_608;
const KNOWLEDGE_FOUND = 5;
const KNOWLEDGE_ENTRY_CHARS = 4000;

const linkShape = z.object({ project_id: z.string(), note: z.string().catch('') });
export function parseLinks(raw: unknown, self?: string): ProjectLink[] {
  const seen = new Set<string>();
  return readJson(raw, listOf(linkShape), [])
    .map((l) => ({ project_id: l.project_id, note: l.note.trim().slice(0, NOTE_CHARS) }))
    .filter((l) => l.project_id !== self && !seen.has(l.project_id) && (seen.add(l.project_id), true));
}

export function linkedProjects(project: Project): LinkedProject[] {
  return parseLinks(project.links, project.id).flatMap((l) => {
    const p = getProject(l.project_id);
    return p ? [{ id: p.id, name: p.name, repo_path: p.repo_path, base_branch: p.base_branch, note: l.note }] : [];
  });
}

export function linkedPrompt(linked: LinkedProject[]): string {
  if (!linked.length) return '';
  return [
    'This project works together with other projects, listed in <linked_projects>. You can read them with the duckdock tools linked_files, linked_read, linked_search and linked_knowledge; you cannot change them. When your work needs a change there, call propose_task with the project name: the task goes to that project\'s backlog. Do not work around a missing change on your side.',
    '<linked_projects>',
    ...linked.map((p) => `  <project><name>${p.name}</name>${p.note ? `<role>${p.note.replace(/</g, '&lt;')}</role>` : ''}</project>`),
    '</linked_projects>',
  ].join('\n');
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const findLinked = (linked: LinkedProject[] | undefined, name: string) => (linked ?? []).find((p) => p.name.toLowerCase() === name.toLowerCase() || p.id === name);
const unknown = (linked: LinkedProject[] | undefined, name: string) => `No linked project "${name}". Linked: ${(linked ?? []).map((p) => p.name).join(', ') || 'none'}.`;
const gitOut = (cwd: string, args: string[]) => { try { return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: GIT_OUTPUT_BYTES, timeout: 15000 }); } catch (e) { return String((e as { stdout?: string }).stdout ?? ''); } };
const inLinked = (read: (p: LinkedProject, args: Record<string, unknown>) => string): DockTool['run'] => (args, ctx) => {
  const p = findLinked(ctx.linked, str(args.project));
  return p ? read(p, args) : unknown(ctx.linked, str(args.project));
};

const projectProp = { type: 'string', description: 'Name of a linked project' };

const linkedFiles: DockTool = {
  name: 'linked_files',
  description: 'List the files of a linked project that git tracks, optionally under a folder.',
  inputSchema: { type: 'object', properties: { project: projectProp, path: { type: 'string', description: 'A folder inside the repository; omit for the whole repository' } }, required: ['project'] },
  run: inLinked((p, args) => {
    const files = gitOut(p.repo_path, ['ls-files', '--', str(args.path) || '.']).split('\n').filter(Boolean);
    return files.length ? `${files.slice(0, LIST_LIMIT).join('\n')}${files.length > LIST_LIMIT ? `\n… ${files.length - LIST_LIMIT} more; pass a narrower path` : ''}` : 'No tracked files there.';
  }),
};

const linkedRead: DockTool = {
  name: 'linked_read',
  description: `Read a file of a linked project, ${READ_LINES} lines at a time.`,
  inputSchema: { type: 'object', properties: { project: projectProp, path: { type: 'string' }, from: { type: 'number', description: 'First line, counted from 1' } }, required: ['project', 'path'] },
  run: inLinked((p, args) => {
    const target = resolve(p.repo_path, str(args.path));
    if (!target.startsWith(p.repo_path + sep) || target.includes(`${sep}.git${sep}`) || !existsSync(target) || !statSync(target).isFile()) return 'No such file in that project.';
    if (!gitOut(p.repo_path, ['ls-files', '--', target]).trim()) return 'That file is not tracked by git and cannot be read from here.';
    const lines = readFileSync(target, 'utf8').split('\n');
    const from = Math.max(1, Math.floor(Number(args.from) || 1));
    const part = lines.slice(from - 1, from - 1 + READ_LINES).map((l, i) => `${from + i}\t${l.slice(0, LINE_LENGTH)}`);
    return `${part.join('\n')}${from - 1 + READ_LINES < lines.length ? `\n… ${lines.length} lines in all; continue with from=${from + READ_LINES}` : ''}`;
  }),
};

const linkedSearch: DockTool = {
  name: 'linked_search',
  description: 'Search the tracked files of a linked project for a text or a regular expression. Returns file, line number and the line.',
  inputSchema: { type: 'object', properties: { project: projectProp, pattern: { type: 'string' }, path: { type: 'string', description: 'Limit the search to a folder or a glob' } }, required: ['project', 'pattern'] },
  run: inLinked((p, args) => {
    if (!str(args.pattern)) return 'pattern is required';
    const found = gitOut(p.repo_path, ['grep', '-n', '-I', '-E', '-e', str(args.pattern), '--', str(args.path) || '.']).split('\n').filter(Boolean);
    return found.length ? `${found.slice(0, SEARCH_LIMIT).map((l) => l.slice(0, LINE_LENGTH)).join('\n')}${found.length > SEARCH_LIMIT ? `\n… ${found.length - SEARCH_LIMIT} more matches; narrow the pattern or the path` : ''}` : 'Nothing found.';
  }),
};

const linkedKnowledge: DockTool = {
  name: 'linked_knowledge',
  description: 'Read the knowledge of a linked project: without a query, its plan and the list of entries; with a query, the entries that match.',
  inputSchema: { type: 'object', properties: { project: projectProp, query: { type: 'string' } }, required: ['project'] },
  run: inLinked((p, args) => {
    if (!str(args.query)) return memoryBrief(p.id) || 'That project has no knowledge entries.';
    const found = searchMemory(p.id, str(args.query)).slice(0, KNOWLEDGE_FOUND);
    return found.length ? found.map(({ entry }) => `## ${entry.title}\n${entry.body.slice(0, KNOWLEDGE_ENTRY_CHARS)}`).join('\n\n---\n\n') : 'Nothing found.';
  }),
};

export const linkedTools: DockTool[] = [linkedFiles, linkedRead, linkedSearch, linkedKnowledge];
