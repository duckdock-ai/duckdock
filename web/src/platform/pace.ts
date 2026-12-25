export const DRAFT_PACES = ['normal', 'slow', 'instant'] as const;
export type DraftPace = (typeof DRAFT_PACES)[number];

export const TRAVEL_MS = 650;
export const HIGHLIGHT_MS = 300;
export const CHAR_MS = 40;
export const TYPE_CAP_MS = 3000;
export const FIELD_DWELL_MS = 700;
export const CLICK_DWELL_MS = 700;
export const TYPED_LINES = 2;
export const FASTER = 2;
const SLOWER = 2;

export const paceFrom = (stored: string | null, reducedMotion: boolean): DraftPace => (reducedMotion ? 'instant' : DRAFT_PACES.find((one) => one === stored) ?? 'normal');

export interface FieldPlay { travelMs: number; highlightMs: number; typedChars: number; charMs: number; dwellMs: number; totalMs: number }
const STILL: FieldPlay = { travelMs: 0, highlightMs: 0, typedChars: 0, charMs: 0, dwellMs: 0, totalMs: 0 };

export const typedLength = (text: string): number => Math.min(text.split('\n').slice(0, TYPED_LINES).join('\n').length, Math.floor(TYPE_CAP_MS / CHAR_MS));

export function fieldPlay(value: unknown, pace: DraftPace, speed = 1): FieldPlay {
  if (pace === 'instant') return STILL;
  const scale = (pace === 'slow' ? SLOWER : 1) / speed;
  const travelMs = TRAVEL_MS;
  const highlightMs = HIGHLIGHT_MS * scale;
  const typedChars = typeof value === 'string' ? typedLength(value) : 0;
  const charMs = typedChars ? CHAR_MS * scale : 0;
  const dwellMs = (typedChars ? FIELD_DWELL_MS : CLICK_DWELL_MS) * scale;
  return { travelMs, highlightMs, typedChars, charMs, dwellMs, totalMs: travelMs + highlightMs + typedChars * charMs + dwellMs };
}

export interface PointerStep { actsAt: number; leavesAt: number }
export const pointerStep = (dwellMs: number): PointerStep => ({ actsAt: TRAVEL_MS, leavesAt: Math.max(dwellMs, TRAVEL_MS) });
export const fieldsPlayed = (pace: DraftPace): boolean => pace !== 'instant';

export const BAND_TOP = 0.33;
export const BAND_BOTTOM = 0.75;
export interface ScrollView { top: number; height: number; scrollTop: number; covered: number }
export interface ScrollTarget { top: number; height: number }

export function bandScroll(view: ScrollView, target: ScrollTarget): number | null {
  const visibleTop = view.top + view.covered;
  const fits = target.top >= visibleTop && target.top + Math.min(target.height, view.height * (BAND_BOTTOM - BAND_TOP)) <= view.top + view.height * BAND_BOTTOM;
  if (fits) return null;
  const wantedTop = view.top + Math.max(view.covered, view.height * BAND_TOP);
  return Math.max(0, view.scrollTop + target.top - wantedTop);
}
