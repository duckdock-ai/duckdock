import { actionOf } from './action.shared.js';
import { stepCallOf } from './steps.shared.js';
import { isText, parsedRecord } from '../platform/narrow.shared.js';

export interface OutputLine { role: string; text: string; images: string }
export interface ConversationOutputs { tasks: string[]; pages: string[]; files: string[]; images: string[] }

const WRITING_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const FILE_FIELD = /"(?:file_path|notebook_path)":"((?:[^"\\]|\\.)*)"/;

function imagesOf(raw: string): string[] {
  try { const list: unknown = JSON.parse(raw || '[]'); return Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : []; } catch { return []; }
}

const added = (list: string[], id: string) => { if (id && !list.includes(id)) list.push(id); };

function fromAction(line: OutputLine, made: ConversationOutputs) {
  const action = actionOf(line.text);
  if (!action || action.act === 'removes') return;
  for (const item of action.items) {
    if (action.kind === 'task') added(made.tasks, item.id);
    if (action.kind === 'page') added(made.pages, item.id);
  }
}

function fromTool(line: OutputLine, made: ConversationOutputs) {
  const call = stepCallOf(line.text);
  if (WRITING_TOOLS.has(call.name)) added(made.files, FILE_FIELD.exec(call.input)?.[1] ?? '');
}

export function outputsOf(lines: readonly OutputLine[]): ConversationOutputs {
  const made: ConversationOutputs = { tasks: [], pages: [], files: [], images: [] };
  for (const line of lines) {
    if (line.role === 'action') fromAction(line, made);
    if (line.role === 'tool') fromTool(line, made);
    if (line.role === 'user') for (const name of imagesOf(line.images)) added(made.images, name);
  }
  return made;
}

export interface OutputPage { id: string; title: string; kind: string }
export interface TaskOutputs { pages: OutputPage[]; files: string[] }
export interface ToolEvent { kind: string; detail: string | null }

const TOOL_EVENT = 'tool';

function toolLineOf(event: ToolEvent): OutputLine[] {
  const detail = event.kind === TOOL_EVENT ? parsedRecord(event.detail ?? '') : null;
  return detail && isText(detail.tool) ? [{ role: TOOL_EVENT, text: `${detail.tool} ${JSON.stringify(detail.input ?? {})}`, images: '' }] : [];
}

export const filesWritten = (events: readonly ToolEvent[]): string[] => outputsOf(events.flatMap(toolLineOf)).files;
