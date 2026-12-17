export const BEATS = ['welcome', 'model', 'project', 'knowledge', 'pipeline', 'start'] as const;
export type Beat = (typeof BEATS)[number];
export const STEP_BEATS = BEATS.filter((beat) => beat !== 'welcome');
export const NEEDED = ['model', 'project', 'knowledge'] as const;
export type Needed = (typeof NEEDED)[number];
export type Segment = 'done' | 'current' | 'ahead' | 'skipped';

const isNeeded = (beat: Beat): beat is Needed => NEEDED.some((one) => one === beat);

export const afterOf = (beat: Beat): Beat | null => BEATS[BEATS.indexOf(beat) + 1] ?? null;
export const beforeOf = (beat: Beat): Beat | null => BEATS[BEATS.indexOf(beat) - 1] ?? null;
export const keptBeatOf = (kept: string | null): Beat | undefined => BEATS.find((one) => one === kept);

export function progressOf(beat: Beat, done: Record<Needed, boolean>): Segment[] {
  const at = BEATS.indexOf(beat);
  return STEP_BEATS.map((one) => {
    if (one === beat) return 'current';
    if (isNeeded(one) && done[one]) return 'done';
    return BEATS.indexOf(one) < at ? (isNeeded(one) ? 'skipped' : 'done') : 'ahead';
  });
}
