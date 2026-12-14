export const LOOP_CHECK_CHARS = 16_000;
export const LOOP_TAIL_CHARS = 64_000;
const WINDOW_CHARS = 60;
const MIN_REPEATS = 5;
const PERIOD_SAMPLES = 31;
const PERIOD_ATTEMPTS = 8;

function lineCounts(text: string): { counts: Map<string, number>; lines: number } {
  const counts = new Map<string, number>();
  let lines = 0;
  for (const line of text.split(/\r\n|[\r\n]/)) {
    const kept = line.trim();
    if (!kept) continue;
    counts.set(kept, (counts.get(kept) ?? 0) + 1);
    lines += 1;
  }
  return { counts, lines };
}

function linesDominate(counts: Map<string, number>, dominant: number): boolean {
  let repeated = 0;
  for (const [line, count] of counts) if (count >= MIN_REPEATS) repeated = Math.max(repeated, line.length * count);
  return repeated >= dominant;
}

function windowsDominate(text: string, dominant: number): boolean {
  const windows = new Map<string, { count: number; end: number }>();
  const needed = Math.max(MIN_REPEATS, Math.ceil(dominant / WINDOW_CHARS));
  for (let start = 0; start <= text.length - WINDOW_CHARS; start += 1) {
    const window = text.slice(start, start + WINDOW_CHARS);
    const previous = windows.get(window);
    if (previous && start < previous.end) continue;
    const count = (previous?.count ?? 0) + 1;
    if (count >= needed) return true;
    windows.set(window, { count, end: start + WINDOW_CHARS });
  }
  return false;
}

function periodCovers(text: string, start: number, period: number, dominant: number): boolean {
  let left = start;
  let right = start + WINDOW_CHARS;
  while (left > 0 && text[left - 1] === text[left - 1 + period]) left -= 1;
  while (right + period < text.length && text[right] === text[right + period]) right += 1;
  const coverage = right + period - left;
  return coverage >= MIN_REPEATS * period && coverage >= dominant;
}

function periodsDominate(text: string, dominant: number): boolean {
  const lastStart = text.length - WINDOW_CHARS;
  const step = Math.max(1, Math.ceil(lastStart / PERIOD_SAMPLES));
  for (let sample = 0; sample <= PERIOD_SAMPLES; sample += 1) {
    const start = Math.min(sample * step, lastStart);
    const anchor = text.slice(start, start + WINDOW_CHARS);
    let match = start;
    for (let attempt = 0; attempt < PERIOD_ATTEMPTS; attempt += 1) {
      match = text.indexOf(anchor, match + 1);
      if (match < 0) break;
      if (periodCovers(text, start, match - start, dominant)) return true;
    }
    if (start === lastStart) break;
  }
  return false;
}

export function loops(whole: string): boolean {
  if (whole.length < LOOP_CHECK_CHARS) return false;
  const text = whole.slice(-LOOP_TAIL_CHARS);
  const { counts, lines } = lineCounts(text);
  if (lines >= MIN_REPEATS && counts.size > lines / 2) return false;
  const dominant = text.length / 2;
  return linesDominate(counts, dominant) || windowsDominate(text, dominant) || periodsDominate(text, dominant);
}
