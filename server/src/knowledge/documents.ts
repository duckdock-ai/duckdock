import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { dropKnowledgeItems, getProject, getTask, keepKnowledgeItem, knowledgeItem, knowledgeItemsOf, listProjects, replaceChunks, type ChunkDraft, type KnowledgeItem, type Project } from '../db.js';
import { announce } from '../platform/bus.js';
import { when } from '../platform/lifecycle.js';
import { listOf, readJson } from '../platform/stored.js';
import { CHUNKER, chunkBody, chunkText, hashOf } from './chunks.js';
import { documentExtensions, parseDocument, type ParsedDocument } from './documentParsers.js';
import { pageSection, registerSource } from './sources.js';

export const DOCUMENTS = 'documents';
export const DEFAULT_DOCUMENT_GLOBS = ['README*', 'docs/**'];
const RULE_FILES = ['AGENTS.md', 'CLAUDE.md'];
const MAX_DOCUMENT_BYTES = 20_971_520;
const SHORT_COMMIT = 7;
const BLOB_LINE = /^\d+ blob ([0-9a-f]+)\t(.+)$/;

export const documentGlobs = (project: Pick<Project, 'knowledge_globs'>): string[] => readJson(project.knowledge_globs, listOf(z.string().trim().min(1)), []);
const wanted = (globs: string[]) => {
  const patterns = globs.map((glob) => new Bun.Glob(glob));
  const extensions = documentExtensions();
  return (path: string) => !RULE_FILES.includes(basename(path)) && extensions.some((ext) => path.toLowerCase().endsWith(ext)) && patterns.some((p) => p.match(path));
};

async function run(cwd: string, args: string[]): Promise<Uint8Array> {
  const child = Bun.spawn(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(err.trim() || `git ${args.join(' ')} failed`);
  return new Uint8Array(out);
}
const text = async (cwd: string, args: string[]) => new TextDecoder().decode(await run(cwd, args)).trim();

interface Listed { path: string; version: string; read: () => Promise<Uint8Array>; changed: number; commit: string }
async function fromGit(project: Project, keep: (path: string) => boolean): Promise<Listed[] | null> {
  if (!existsSync(join(project.repo_path, '.git'))) return null;
  const commit = await text(project.repo_path, ['rev-parse', '--verify', `${project.base_branch}^{commit}`]).catch(() => '');
  if (!commit) return null;
  const changed = Number(await text(project.repo_path, ['show', '-s', '--format=%ct', commit])) * MS_PER_SECOND;
  const tree = await text(project.repo_path, ['ls-tree', '-r', '--full-tree', commit]);
  return tree.split('\n').flatMap((line) => {
    const found = BLOB_LINE.exec(line);
    const sha = found?.[1];
    const path = found?.[2];
    return sha && path && keep(path) ? [{ path, version: sha, read: () => run(project.repo_path, ['cat-file', 'blob', sha]), changed, commit: commit.slice(0, SHORT_COMMIT) }] : [];
  });
}
const MS_PER_SECOND = 1000;
function fromFolder(project: Project, globs: string[], keep: (path: string) => boolean): Listed[] {
  const paths = new Set(globs.flatMap((glob) => [...new Bun.Glob(glob).scanSync({ cwd: project.repo_path, onlyFiles: true })]));
  return [...paths].filter(keep).map((path) => {
    const full = join(project.repo_path, path);
    const bytes = readFileSync(full);
    return { path, version: createHash('sha1').update(`blob ${bytes.length}\u0000`).update(bytes).digest('hex'), read: async () => new Uint8Array(bytes), changed: statSync(full).mtimeMs, commit: '' };
  });
}

function draftsOf(path: string, parsed: ParsedDocument): ChunkDraft[] {
  if (parsed.kind === 'unreadable') return [];
  if (parsed.kind === 'markdown') return chunkBody(path, parsed.text);
  return parsed.pages.flatMap((page) => chunkText(page.text).map((piece, part) => ({ section: pageSection(page.page), part, heading: '', text: piece.text, flag: piece.flag, pages: String(page.page), hash: hashOf(path, String(page.page), piece.text) })));
}
const formatOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase();
const versionOf = (listed: Listed) => `${CHUNKER}:${listed.version}`;

async function indexOne(project: Project, listed: Listed): Promise<void> {
  const version = versionOf(listed);
  if (knowledgeItem(project.id, DOCUMENTS, listed.path)?.version === version) return;
  const bytes = await listed.read();
  const parsed: ParsedDocument = bytes.length > MAX_DOCUMENT_BYTES ? { kind: 'unreadable', reason: 'too_large', detail: String(bytes.length) } : await parseDocument(bytes, listed.path);
  const drafts = draftsOf(listed.path, parsed);
  replaceChunks({ project_id: project.id, source: DOCUMENTS, ref: listed.path, title: listed.path, changed: listed.changed }, drafts);
  const base = { project_id: project.id, source: DOCUMENTS, ref: listed.path, version, format: formatOf(listed.path), detail: listed.commit, chars: drafts.reduce((sum, d) => sum + d.text.length, 0), pages: parsed.kind === 'pages' ? parsed.pages.length : 0 } as const;
  keepKnowledgeItem(parsed.kind === 'unreadable' ? { ...base, state: 'skipped', reason: parsed.reason, detail: parsed.detail } : { ...base, state: 'indexed', reason: '' });
}

export interface DocumentPreview { path: string; format: string; chunks: number; reason: string }
export async function previewDocuments(project: Project, globs: string[]): Promise<{ documents: DocumentPreview[]; rules: string[] }> {
  if (!project.repo_path || !existsSync(project.repo_path)) return { documents: [], rules: [] };
  const keep = wanted(globs);
  const listed = (await fromGit(project, keep)) ?? fromFolder(project, globs, keep);
  const documents: DocumentPreview[] = [];
  for (const one of listed) {
    const bytes = await one.read();
    const parsed: ParsedDocument = bytes.length > MAX_DOCUMENT_BYTES ? { kind: 'unreadable', reason: 'too_large', detail: '' } : await parseDocument(bytes, one.path);
    documents.push({ path: one.path, format: formatOf(one.path), chunks: draftsOf(one.path, parsed).length, reason: parsed.kind === 'unreadable' ? parsed.reason : '' });
  }
  const rules = ((await fromGit(project, (path) => RULE_FILES.includes(basename(path)))) ?? fromFolder(project, RULE_FILES.map((name) => `**/${name}`), () => true)).map((one) => one.path);
  return { documents, rules };
}

const syncing = new Map<string, Promise<void>>();
async function sync(project: Project): Promise<void> {
  const globs = documentGlobs(project);
  if (!globs.length || !project.repo_path || !existsSync(project.repo_path)) { if (dropKnowledgeItems(project.id, DOCUMENTS, []).length) announce({ type: 'knowledge_index' }); return; }
  const keep = wanted(globs);
  const listed = (await fromGit(project, keep)) ?? fromFolder(project, globs, keep);
  for (const one of listed) await indexOne(project, one);
  dropKnowledgeItems(project.id, DOCUMENTS, listed.map((one) => one.path));
  announce({ type: 'knowledge_index' });
}
export function refreshDocuments(projectId: string): Promise<void> {
  const project = getProject(projectId);
  if (!project) return Promise.resolve();
  const running = syncing.get(projectId);
  if (running) return running;
  const started = sync(project).catch((e: unknown) => { console.error('duckdock documents index failed:', e instanceof Error ? e.message : String(e)); }).finally(() => syncing.delete(projectId));
  syncing.set(projectId, started);
  return started;
}
export const projectDocuments = (projectId: string): KnowledgeItem[] => knowledgeItemsOf(projectId, DOCUMENTS);

registerSource({
  id: DOCUMENTS,
  describe: 'documents of the repository (README, docs/ and the folders the project names, in any format DuckDock reads, PDF and Word included) as they are on the main branch',
  hit: (chunk) => {
    const item = knowledgeItem(chunk.project_id, DOCUMENTS, chunk.ref);
    return { kind: 'document', trust: 'note', stamp: item?.detail ? `as of ${item.detail} on the main branch` : '' };
  },
});

when('taskMoved', ({ taskId, to }) => { const task = to === 'done' ? getTask(taskId) : undefined; if (task) void refreshDocuments(task.project_id); });
export function refreshAllDocuments(): void {
  for (const project of listProjects()) void refreshDocuments(project.id);
}
