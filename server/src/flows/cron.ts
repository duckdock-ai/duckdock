const MINUTE_MS = 60_000;
const HORIZON_MINUTES = 527_040;
const FIELDS = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12 },
  { min: 0, max: 6 },
] as const;
const PART = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/;

export interface Schedule { minutes: Set<number>; hours: Set<number>; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean }

function valuesOf(part: string, min: number, max: number): number[] | null {
  const found = PART.exec(part);
  if (!found) return null;
  const [, range = '', every] = found;
  const step = every === undefined ? 1 : Number(every);
  const [from, to] = range === '*' ? [min, max] : range.includes('-') ? range.split('-').map(Number) : [Number(range), every === undefined ? Number(range) : max];
  if (from === undefined || to === undefined || step < 1 || from < min || to > max || from > to) return null;
  const out: number[] = [];
  for (let value = from; value <= to; value += step) out.push(value);
  return out;
}

function fieldOf(text: string, min: number, max: number): Set<number> | null {
  const all = text.split(',').map((part) => valuesOf(part, min, max));
  return all.every((values) => values !== null) ? new Set(all.flatMap((values) => values ?? [])) : null;
}

export function parseCron(text: string): Schedule | null {
  const words = text.trim().split(/\s+/);
  if (words.length !== FIELDS.length) return null;
  const sets = FIELDS.map((field, i) => fieldOf(words[i] ?? '', field.min, field.max));
  const [minutes, hours, days, months, weekdays] = sets;
  if (!minutes || !hours || !days || !months || !weekdays) return null;
  return { minutes, hours, days, months, weekdays, anyDay: words[2] === '*', anyWeekday: words[4] === '*' };
}

function onDay(s: Schedule, at: Date): boolean {
  const day = s.days.has(at.getDate());
  const weekday = s.weekdays.has(at.getDay());
  if (s.anyDay || s.anyWeekday) return day && weekday;
  return day || weekday;
}

export function nextAfter(s: Schedule, after: number): number | null {
  const at = new Date(after - (after % MINUTE_MS) + MINUTE_MS);
  for (let passed = 0; passed < HORIZON_MINUTES; passed++) {
    if (s.months.has(at.getMonth() + 1) && onDay(s, at) && s.hours.has(at.getHours()) && s.minutes.has(at.getMinutes())) return at.getTime();
    at.setTime(at.getTime() + MINUTE_MS);
  }
  return null;
}
