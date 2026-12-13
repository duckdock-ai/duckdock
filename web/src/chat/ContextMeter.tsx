import { tokensCount } from '../platform/PulseNote';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { MINUTE_MS, PERCENT, SECOND_MS } from '../platform/units';

export interface ContextPart { id: string; name: string; tokens: number; kind: string }
export interface ContextFill { total: number; max: number; percentage: number; model: string; parts: ContextPart[]; at: number }

const RING = 18;
const RADIUS = 7;
const ROUND = 2 * Math.PI * RADIUS;
const WARN_AT = 85;
const FULL_AT = 95;
const THOUSAND = 1000;
const MILLION = 1_000_000;
const CARD_WIDTH = 320;

const short = (tokens: number) => (tokens >= MILLION ? `${(tokens / MILLION).toFixed(1)}M` : tokens >= THOUSAND ? `${Math.round(tokens / THOUSAND)}k` : String(tokens));
const levelOf = (percentage: number) => (percentage >= FULL_AT ? ' full' : percentage >= WARN_AT ? ' warn' : '');

function Ring({ percentage }: { percentage: number }) {
  const filled = Math.min(PERCENT, Math.max(0, percentage)) / PERCENT;
  return (
    <svg viewBox={`0 0 ${RING} ${RING}`} width={RING} height={RING} aria-hidden="true">
      <circle className="context-ring-track" cx={RING / 2} cy={RING / 2} r={RADIUS} />
      <circle className="context-ring-fill" cx={RING / 2} cy={RING / 2} r={RADIUS} strokeDasharray={`${ROUND * filled} ${ROUND}`} transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
    </svg>
  );
}

function Parts({ fill }: { fill: ContextFill }) {
  const t = useT();
  const names: Record<string, string> = t.chat.context.parts;
  const used = fill.parts.filter((part) => part.kind === 'used').sort((a, b) => b.tokens - a.tokens);
  return (
    <>
      <div className="breakdown-bar">
        {used.map((part) => <span key={part.id || part.name} className={part.id === 'messages' ? 'talk' : ''} style={{ flexGrow: part.tokens }} />)}
        <span className="free" style={{ flexGrow: Math.max(0, fill.max - fill.total) }} />
      </div>
      <ul className="breakdown-parts">
        {used.map((part) => (
          <li key={part.id || part.name}>
            <i className={part.id === 'messages' ? 'talk' : ''} />
            <span>{names[part.id] ?? part.name}</span>
            <b>{short(part.tokens)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ContextMeter({ fill, busy, onCompact }: { fill: ContextFill | null; busy: boolean; onCompact: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!fill) return null;
  const said = t.chat.context.label(fill.percentage);
  const card = (
    <div className="breakdown-card">
      <div className="breakdown-head"><b>{t.chat.context.title}</b><span>{fill.percentage}%</span></div>
      <Text type="supporting" color="secondary">{t.chat.context.used(short(fill.total), short(fill.max))} · {fill.model}</Text>
      <Parts fill={fill} />
      <Text type="supporting" color="secondary">{t.chat.context.auto}</Text>
      <div className="context-act">
        <Button size="sm" label={t.chat.context.compact} isDisabled={busy} onClick={() => { setOpen(false); onCompact(); }} />
        {busy && <Text type="supporting" color="secondary">{t.chat.context.afterAnswer}</Text>}
      </div>
    </div>
  );
  return (
    <Popover content={card} isOpen={open} onOpenChange={setOpen} placement="below" alignment="end" width={CARD_WIDTH}>
      <button type="button" className={`context-meter${levelOf(fill.percentage)}`} title={said} aria-label={said}>
        <Ring percentage={fill.percentage} />
        {fill.percentage >= WARN_AT && <span>{fill.percentage}%</span>}
      </button>
    </Popover>
  );
}

interface Worked { ms: number; steps: number; tokens: number }
export function TurnSummary({ line }: { line: ChatLine }) {
  const t = useT();
  let worked: Worked;
  try { worked = JSON.parse(line.text) as Worked; } catch { return null; }
  const minutes = Math.floor(worked.ms / MINUTE_MS);
  const seconds = Math.round((worked.ms % MINUTE_MS) / SECOND_MS);
  const took = minutes ? t.time.minutesSeconds(minutes, seconds) : t.time.seconds(Math.max(1, seconds));
  const cost = worked.tokens > 0 ? tokensCount(t, worked.tokens) : '';
  return <div className="turn-summary">{[t.chat.worked(took), worked.steps ? t.chat.steps(worked.steps) : '', cost].filter(Boolean).join(' · ')}</div>;
}
