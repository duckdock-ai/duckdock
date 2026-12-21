export const GROUPS = ['recent', 'tasks', 'conversations', 'pages', 'screens', 'settings', 'pipelines', 'agents', 'chat', 'skills'] as const;
export type Group = (typeof GROUPS)[number];
export type Kind = Exclude<Group, 'recent'>;
export type Act = 'open' | 'run' | 'write';
export interface Entry { id: string; label: string; about: string; kind: Kind; act: Act; icon?: string }
export interface Row { group: Group; entry: Entry }

const SLASH = /^\//;
const MATCH = { same: 0, starts: 1, word: 2, inside: 3 } as const;
const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
const bare = (text: string) => text.toLowerCase().replace(SLASH, '');
export const asksSlash = (query: string) => SLASH.test(query.trimStart());

function matchOf(entry: Entry, query: string): number {
  const keep = (text: string) => (asksSlash(query) ? text.toLowerCase() : bare(text));
  const words = wordsOf(query).map(keep);
  const whole = words.join(' ');
  const label = keep(entry.label);
  if (label === whole) return MATCH.same;
  if (label.startsWith(whole)) return MATCH.starts;
  return label.split(/[\s/._-]+/).some((part) => part.startsWith(bare(words[0] ?? ''))) ? MATCH.word : MATCH.inside;
}

const byMatch = (entries: Entry[], query: string) => entries.map((entry, at) => ({ entry, at, match: matchOf(entry, query) })).sort((a, b) => a.match - b.match || a.at - b.at);

export function ranked(entries: Entry[], query: string): Entry[] {
  const words = wordsOf(query);
  return byMatch(entries.filter((entry) => words.every((word) => `${entry.label} ${entry.about}`.toLowerCase().includes(word))), query).map((one) => one.entry);
}

export function paletteRows(recent: Entry[], rest: Entry[], query: string, limit: number): Row[] {
  const shownRecent = wordsOf(query).length ? [] : recent;
  const taken = new Set(shownRecent.map((one) => one.id));
  const slash = asksSlash(query);
  const kept = byMatch(rest.filter((one) => !taken.has(one.id) && (one.kind !== 'skills' || slash)), query);
  const groups = GROUPS.flatMap((group, order) => {
    const rows = kept.filter((one) => one.entry.kind === group).slice(0, limit);
    const best = rows[0]?.match;
    return best === undefined ? [] : [{ best, order, rows: rows.map((one): Row => ({ group, entry: one.entry })) }];
  }).sort((a, b) => a.best - b.best || a.order - b.order);
  return [...shownRecent.map((entry): Row => ({ group: 'recent', entry })), ...groups.flatMap((one) => one.rows)];
}
