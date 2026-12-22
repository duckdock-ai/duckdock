import { useEffect, useState } from 'react';
import { planNow, planOf } from '../../../server/src/agents/plan.shared';
import type { LiveTurn, TurnStatus } from '../../../server/src/chat/turnParts.shared';
import { LeadBlob } from '../agents/Blob';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { PulseNote } from '../platform/PulseNote';
import { ShineText } from '../platform/ShineText';
import { stepNowSaid } from './stepWords';

const THINKING_BLOB = 22;
const TICK_MS = 1000;
const MS_IN_SECOND = 1000;

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

function statusText(status: NonNullable<TurnStatus>, now: number, t: ReturnType<typeof useT>): string {
  if (status.kind === 'compacting') return t.chat.compacting(Math.max(0, Math.round((now - status.since) / MS_IN_SECOND)));
  const left = Math.max(0, Math.ceil((status.at + status.delay_ms - now) / MS_IN_SECOND));
  return t.chat.retrying(status.attempt, status.max, t.chat.retryWhy[status.error] ?? t.chat.retryOther, left);
}

export function WorkingLine({ live, lines }: { live: LiveTurn; lines: ChatLine[] }) {
  const t = useT();
  const now = useNow(live.status !== null);
  const plan = lines.findLast((line) => line.role === 'plan' || line.role === 'user');
  const doing = plan?.role === 'plan' ? planNow(planOf(plan.text)) : undefined;
  const writing = live.parts.some((part) => part.kind === 'text');
  const words = live.status ? statusText(live.status, now, t) : (live.tool && stepNowSaid(t, { name: live.tool, target: '' })) || doing?.active || doing?.text || (writing ? t.chat.writing : t.chat.thinking);
  return (
    <div className={`tool-line working${live.status ? ` ${live.status.kind}` : ''}`} role="status">
      <LeadBlob size={THINKING_BLOB} busy chatty="beside" saying={live.tool} />
      <ShineText text={words} />
      <PulseNote pulse={live.pulse} />
    </div>
  );
}
