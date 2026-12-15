import type { Pulse } from '../../../server/src/agents/pulse.shared';
import { anySpent, newOf, plainOf, splitOf, weightedOf, type Billed } from '../../../server/src/shapes/tokens.shared';
import { useNow } from './clock';
import { useT, type Dict } from './i18n';
import { HOUR_MS, MINUTE_MS, SECOND_MS } from './units';

function span(t: Dict, ms: number): string {
  const seconds = Math.floor((ms % MINUTE_MS) / SECOND_MS);
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  if (ms < MINUTE_MS) return t.time.seconds(seconds);
  return ms < HOUR_MS ? t.time.minutesSeconds(minutes, seconds) : t.time.hoursMinutes(Math.floor(ms / HOUR_MS), minutes);
}

const TENTHS = 1;
export function tookText(t: Dict, ms: number): string {
  if (ms < SECOND_MS) return t.time.millis(ms);
  return ms < MINUTE_MS ? t.time.secondsTenths((ms / SECOND_MS).toFixed(TENTHS)) : span(t, ms);
}

export const compact = (t: Dict, n: number) => new Intl.NumberFormat(t.time.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const tokensCount = (t: Dict, n: number) => t.pulse.total(compact(t, n));
export const weightedCount = (t: Dict, n: number) => t.pulse.weighted(compact(t, n));
export const tokensOf = (spent: Billed) => plainOf(spent);
export const weightedSpent = (spent: Billed) => weightedOf(spent);
export const tokensText = (t: Dict, spent: Billed) => (anySpent(spent) ? t.pulse.spent(compact(t, newOf(spent)), compact(t, spent.cache_read ?? 0), compact(t, spent.tokens_out)) : '');
export function tokensDetail(t: Dict, spent: Billed): string {
  if (!anySpent(spent)) return '';
  const split = splitOf(spent);
  return t.pulse.split(compact(t, split.fresh), compact(t, split.write), compact(t, split.read), compact(t, split.out));
}

function pulseText(t: Dict, pulse: Pulse, now: number): string {
  const tokens = compact(t, pulse.tokens);
  const thought = pulse.thinking ? t.pulse.thinking(span(t, now - pulse.thinking)) : pulse.thought >= SECOND_MS ? t.pulse.thought(span(t, pulse.thought)) : '';
  return [span(t, now - pulse.started), pulse.tokens ? t.pulse.tokens(tokens) : '', thought].filter(Boolean).join(' · ');
}

export function PulseNote({ pulse }: { pulse: Pulse | null | undefined }) {
  const t = useT();
  const now = useNow(SECOND_MS, !!pulse);
  if (!pulse) return null;
  return <span className="pulse-note">{pulseText(t, pulse, Math.max(now, pulse.started, pulse.thinking ?? 0))}</span>;
}
