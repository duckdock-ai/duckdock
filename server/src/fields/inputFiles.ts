import { z } from 'zod';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getProject, newId, type Task } from '../db.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { CommandError, define } from '../platform/command.js';
import { fieldsOf, fileIdsOf, type FieldValues, type StoredFile } from '../platform/fields.shared.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { MAX_INPUT_FILE_BYTES, MAX_INPUT_FILE_MIB } from './uploads.shared.js';

const MAX_NAME_CHARS = 255;
const META = '.json';
const ID = /^[a-z0-9]+$/i;

const folderOf = (projectId: string) => join(DUCKDOCK_HOME, 'files', projectId);
export const filePath = (projectId: string, id: string) => join(folderOf(projectId), id);
const stored = z.object({ id: z.string(), name: z.string(), mime: z.string(), bytes: z.number() });

export function storedFile(projectId: string, id: string): StoredFile | null {
  if (!ID.test(id)) return null;
  const meta = filePath(projectId, id) + META;
  return existsSync(meta) ? readJson(readFileSync(meta, 'utf8'), stored.nullable(), null) : null;
}

const bytesOf = (data: string | Uint8Array): Uint8Array => (typeof data === 'string' ? Buffer.from(data, 'base64') : data);

export function keepFile(projectId: string, name: string, mime: string, bytes: Uint8Array): StoredFile {
  if (bytes.byteLength > MAX_INPUT_FILE_BYTES) throw new CommandError('invalid', m().fileTooLarge(name, MAX_INPUT_FILE_MIB));
  const file: StoredFile = { id: newId(), name, mime: mime || 'application/octet-stream', bytes: bytes.byteLength };
  mkdirSync(folderOf(projectId), { recursive: true });
  writeFileSync(filePath(projectId, file.id), bytes);
  writeFileSync(filePath(projectId, file.id) + META, JSON.stringify(file));
  return file;
}

export const fileUpload = define({
  name: 'file.upload',
  effect: 'write',
  description: `Keep a file for the start form of a task (a field of format "file"). data is the content in base64. Answers the file id to put into the form value. Up to ${MAX_INPUT_FILE_MIB} MiB.`,
  input: z.object({ project_id: z.string(), name: z.string().trim().min(1).max(MAX_NAME_CHARS), mime: z.string().default('application/octet-stream'), data: z.union([z.string(), z.instanceof(Uint8Array)]) }),
  run: ({ project_id, name, mime, data }): StoredFile => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    return keepFile(project_id, name, mime, bytesOf(data));
  },
});

export const fileInfo = define({
  name: 'file.info',
  effect: 'read',
  description: 'The name, type and size of a file kept for the start form of a task.',
  input: z.object({ project_id: z.string(), id: z.string() }),
  run: ({ project_id, id }): StoredFile => {
    const file = storedFile(project_id, id);
    if (!file) throw new CommandError('not_found', m().inputFileMissing(id));
    return file;
  },
});

export function knownFiles(projectId: string, form: unknown, values: FieldValues): StoredFile[] {
  return fileIdsOf(fieldsOf(form, 'en'), values).map((id) => {
    const file = storedFile(projectId, id);
    if (!file) throw new CommandError('invalid', m().inputFileMissing(id));
    return file;
  });
}

const valuesShape = z.record(z.string(), z.unknown());
export const taskInputs = (task: Pick<Task, 'inputs'>): FieldValues => readJson(task.inputs, valuesShape, {});

export function forgetInputFiles(task: Pick<Task, 'project_id' | 'inputs'>): void {
  for (const value of Object.values(taskInputs(task))) {
    for (const id of (Array.isArray(value) ? value : [value]).filter((one): one is string => typeof one === 'string' && ID.test(one))) {
      if (storedFile(task.project_id, id)) { rmSync(filePath(task.project_id, id), { force: true }); rmSync(filePath(task.project_id, id) + META, { force: true }); }
    }
  }
}

const forgottenTask = z.object({ project_id: z.string(), inputs: z.string() });
when('rowsForgotten', ({ table, rows }) => {
  if (table !== 'tasks') return;
  for (const row of rows) { const task = forgottenTask.safeParse(row); if (task.success) forgetInputFiles(task.data); }
});

function shownValue(projectId: string, kind: string, value: unknown): string {
  if (kind !== 'file' && kind !== 'files') return Array.isArray(value) ? value.join(', ') : String(value);
  return (Array.isArray(value) ? value : [value]).map((id) => {
    const file = typeof id === 'string' ? storedFile(projectId, id) : null;
    return file ? m().inputFileLine(file.name, file.mime, file.bytes, filePath(projectId, file.id)) : String(id);
  }).join('; ');
}

export function startBrief(task: Pick<Task, 'project_id' | 'inputs'>, form: unknown, language: string): string {
  const values = taskInputs(task);
  const lines = fieldsOf(form, language).filter((field) => values[field.id] !== undefined && values[field.id] !== '').map((field) => `- ${field.title}: ${shownValue(task.project_id, field.kind, values[field.id])}`);
  return lines.length ? m().startInputs(lines.join('\n')) : '';
}

export function valueText(projectId: string, value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map((one) => valueText(projectId, one)).join(', ');
  if (typeof value === 'string') { const file = storedFile(projectId, value); return file ? filePath(projectId, file.id) : value; }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
