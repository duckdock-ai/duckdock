import { isText, parsedRecord, recordOf } from '../platform/narrow.shared.js';

export const NOT_DONE = 'Not done:';

export interface ProposalItem { command: string; title: string; shown: string; input: Record<string, unknown> }
export interface ProposalResult { title: string; ok: boolean; said: string; skipped?: boolean }
export interface ProposalDone { at: number; by: string; results: ProposalResult[] }
export interface Proposal { items: ProposalItem[]; done: ProposalDone | null }

const itemOf = (x: unknown): ProposalItem[] => {
  const raw = recordOf(x);
  const input = recordOf(raw?.input);
  return raw && input && isText(raw.command) && isText(raw.title) && isText(raw.shown) ? [{ command: raw.command, title: raw.title, shown: raw.shown, input }] : [];
};
const resultOf = (x: unknown): ProposalResult[] => {
  const raw = recordOf(x);
  return raw && isText(raw.title) && typeof raw.ok === 'boolean' && isText(raw.said) ? [{ title: raw.title, ok: raw.ok, said: raw.said, ...(raw.skipped === true ? { skipped: true } : {}) }] : [];
};
const doneOf = (x: unknown): ProposalDone | null => {
  const raw = recordOf(x);
  return raw && typeof raw.at === 'number' && isText(raw.by) && Array.isArray(raw.results) ? { at: raw.at, by: raw.by, results: raw.results.flatMap(resultOf) } : null;
};

export function proposalOf(text: string): Proposal | undefined {
  const shown = parsedRecord(text);
  const items = Array.isArray(shown?.items) ? shown.items.flatMap(itemOf) : [];
  return items.length ? { items, done: doneOf(shown?.done) } : undefined;
}
