import type { Pulse } from '../../../server/src/agents/pulse.shared';
import { useNow } from './clock';
import { useT, type Dict } from './i18n';
import { HOUR_MS, MINUTE_MS, SECOND_MS } from './units';

function span(t: Dict, ms: number): string {
  const seconds = Math.floor((ms % MINUTE_MS) / SECOND_MS);
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  if (ms < MINUTE_MS) return t.time.seconds(seconds);
  return ms < HOUR_MS ? t.time.minutesSeconds(minutes, seconds) : t.time.hoursMinutes(Math.floor(ms / HOUR_MS), minutes);
}

export const compact = (t: Dict, n: number) => new Intl.NumberFormat(t.time.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const tokensCount = (t: Dict, n: number) => t.pulse.total(compact(t, n));
export const spentOf = (spent: { tokens_in: number; tokens_out: number }) => spent.tokens_in + spent.tokens_out;
export const tokensText = (t: Dict, spent: { tokens_in: number; tokens_out: number }) => (spent.tokens_in || spent.tokens_out ? t.pulse.spent(compact(t, spent.tokens_in), compact(t, spent.tokens_out)) : '');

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
