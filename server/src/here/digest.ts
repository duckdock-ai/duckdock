import { fileWriters } from '../flows/policy.js';
import { m } from '../platform/i18n.js';
import { stepOf } from './here.shared.js';

export interface DigestLine { role: string; text: string; detail: string }
export interface Digest { title: string; description: string }

const TITLE_CHARS = 80;
const REQUESTS_KEPT = 10;
const REQUEST_CHARS = 600;
const ANSWER_CHARS = 2000;
const WRITERS = new Set(fileWriters());

const firstLine = (text: string) => (text.trim().split('\n')[0] ?? '').slice(0, TITLE_CHARS);
const pathOf = (input: Record<string, unknown>): string => (typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : '');
const relative = (folder: string, path: string) => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);

export function editedFiles(lines: DigestLine[], folder: string): string[] {
  const steps = lines.filter((l) => l.role === 'step').map((l) => stepOf(l.detail)).filter((s) => s !== null && WRITERS.has(s.name) && s.ok !== false);
  return [...new Set(steps.map((s) => relative(folder, pathOf(s?.input ?? {}))).filter(Boolean))];
}

export function digestOf(lines: DigestLine[], folder: string, asked: string): Digest {
  const requests = lines.filter((l) => l.role === 'user').map((l) => l.text.trim()).filter(Boolean);
  const answer = lines.filter((l) => l.role === 'agent').at(-1)?.text.trim() ?? '';
  const files = editedFiles(lines, folder);
  const words = m().here.digest;
  const title = firstLine(asked) || firstLine(requests.at(-1) ?? '') || words.untitled;
  const parts = [
    asked.trim() ? `${asked.trim()}\n\n${words.context}` : words.continued,
    `${words.folder}: ${folder}`,
    requests.length ? `## ${words.requests}\n${requests.slice(-REQUESTS_KEPT).map((r) => `- ${r.slice(0, REQUEST_CHARS).replace(/\n+/g, ' ')}`).join('\n')}` : '',
    files.length ? `## ${words.files}\n${files.map((f) => `- ${f}`).join('\n')}\n\n${words.uncommitted}` : '',
    answer ? `## ${words.answer}\n${answer.slice(0, ANSWER_CHARS)}` : '',
  ];
  return { title, description: parts.filter(Boolean).join('\n\n') };
}
