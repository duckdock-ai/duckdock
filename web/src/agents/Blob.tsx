import { NavIcon } from '../platform/icons';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Agent } from '../platform/api';
import { Duck, DUCK_EYE } from '../platform/Duck';
import { useT } from '../platform/i18n';
import { useMoves } from '../platform/moments';
import { chance, DUCK_COLOURS, duckLook, lookFrom, lookParts, roleSeed, type DuckColour, type DuckEyes, type DuckGear } from './duckLook';

const FEET_FROM_PX = 24;
const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const colourVar = (colour: DuckColour) => `var(--color-duck-${colour})`;

export const lookOf = (agent: Pick<Agent, 'id' | 'look'> & { role?: string }) => agent.look || roleSeed(agent.role, agent.id);

const { x: EX, y: EY } = DUCK_EYE;
const EYE_SHAPES: Record<DuckEyes, ReactNode> = {
  dot: <circle className="duck-eye" cx={EX} cy={EY} r={6} />,
  round: <g className="duck-eye"><circle className="eye-white" cx={EX} cy={EY} r={8.5} /><circle cx={EX + 2} cy={EY} r={4} /></g>,
  sleepy: <path className="duck-eye duck-line thin" d="M60 53q7 5 14 0" />,
  happy: <path className="duck-eye duck-line thin" d="M60 55q7-9 14 0" />,
  shine: <g className="duck-eye"><circle cx={EX} cy={EY} r={6.5} /><circle className="eye-shine" cx={EX + 2} cy={EY - 2} r={2.2} /></g>,
};
const GEAR_SHAPES: Record<DuckGear, ReactNode> = {
  none: null,
  glasses: <g className="duck-gear"><circle className="gear-lens" cx={EX} cy={EY} r="12" /><path className="duck-line thin" d="M55 50L40 46" /></g>,
  cap: <g className="duck-gear"><path className="gear-fill" d="M36 38c2-18 30-26 48-10l16 3c3 1 2 5-1 5l-63 6Z" /></g>,
  headphones: <g className="duck-gear"><path className="duck-line" d="M38 46c4-30 42-36 56-10" /><circle className="gear-fill" cx={40} cy={56} r={9} /></g>,
  bow: <g className="duck-gear"><path className="gear-fill" d="M70 84l-12-7v14ZM70 84l12-7v14Z" /><circle className="gear-fill" cx={70} cy={84} r={3.5} /></g>,
  hardhat: <g className="duck-gear"><path className="gear-fill" d="M38 34a25 21 0 0 1 48 0Z" /><path className="duck-line" d="M32 35h62" /></g>,
};

type Doing = 'reads' | 'edits' | 'runs' | 'browses' | 'reports' | 'thinks';
interface Speech { key: Doing; doing: RegExp; glyphs: string[] }
const SPEECH: Speech[] = [
  { key: 'reads', doing: /^(Read|Glob|Grep|LS|ToolSearch)\b|search|memory_read|skill_read|skill_list|task_details|list_/i, glyphs: ['?', '/', '…', '*'] },
  { key: 'edits', doing: /^(Edit|Write|MultiEdit|NotebookEdit)\b|diagram_edit|memory_save|memory_edit|skill_(create|patch|edit|write)/i, glyphs: ['{', '}', '+', ';'] },
  { key: 'runs', doing: /^(Bash|BashOutput|KillShell)\b|process_|service_/i, glyphs: ['$', '>', '_', '|'] },
  { key: 'browses', doing: /browser|playwright|WebFetch|WebSearch/i, glyphs: ['@', '#', '~', ':'] },
  { key: 'reports', doing: /report_result|submit_review|propose_|create_task|ask_operator/i, glyphs: ['✓', '!', '→', '✓'] },
];
const THOUGHT: Speech = { key: 'thinks', doing: /^$/, glyphs: ['…', '?', '~', '!'] };
const speechFor = (saying: string): Speech => SPEECH.find(({ doing }) => doing.test(saying)) ?? THOUGHT;
const GEAR_FROM_PX = 22;
const SECONDS = (n: number) => `${n.toFixed(2)}s`;
type Mood = 'idle' | 'working' | 'thinking' | 'talking';
const moodOf = (busy: boolean, saying: string, talking: boolean): Mood => (talking ? 'talking' : !busy ? 'idle' : saying ? 'working' : 'thinking');

export function Blob({ look, size = 20, busy = false, saying = '', talking = false, still = false }: { look: string; size?: number; busy?: boolean; saying?: string; talking?: boolean; still?: boolean }) {
  const shape = useMemo(() => duckLook(look), [look]);
  const { moves } = shape;
  const style = {
    '--duck-body': colourVar(shape.colour), '--duck-gear': colourVar(shape.gearColour),
    '--idle-s': SECONDS(moves.idleS), '--idle-delay': `-${SECONDS(moves.idleDelay)}`, '--blink-s': SECONDS(moves.blinkS), '--blink-delay': `-${SECONDS(moves.blinkDelay)}`,
  } as CSSProperties;
  const mood = moodOf(busy, saying, talking);
  const self = useRef<SVGSVGElement>(null);
  useMoves(self, mood !== 'idle', still);
  return (
    <Duck
      ref={self} size={size} feet={size >= FEET_FROM_PX} tuft={shape.tuft} eye={EYE_SHAPES[shape.eyes]} pose={shape.pose}
      className={`blob idle-${moves.idle} mood-${mood}${size < FEET_FROM_PX ? ' small' : ''}`} style={style}
      extra={size >= GEAR_FROM_PX && shape.pose.face !== 'front' ? GEAR_SHAPES[shape.gear] : null}
    />
  );
}

const OFFERED = 7;
const PICK_SIZE = 36;
export function BlobPicker({ value, own, onChange }: { value: string; own: string; onChange: (look: string) => void }) {
  const t = useT();
  const [page, setPage] = useState(0);
  const current = lookParts(value || own);
  const base = [own, ...Array.from({ length: OFFERED }, (_, i) => `${own}-${page}-${i}`)];
  const forms = base.includes(current.form) ? base : [current.form, ...base];
  return (
    <div className="blob-pick">
      <div className="blob-picker" role="radiogroup" aria-label={t.agents.blobForm}>
        {forms.map((form, i) => (
          <button key={form} type="button" role="radio" aria-checked={form === current.form} aria-label={t.agents.blobChoice(i + 1)} className={form === current.form ? 'on' : ''} onClick={() => onChange(lookFrom(form, current.colour))}><Blob look={lookFrom(form, current.colour)} size={PICK_SIZE} /></button>
        ))}
        <button type="button" className="blob-more" onClick={() => setPage(page + 1)}>{t.agents.blobMore}</button>
      </div>
      <div className="blob-hues" role="radiogroup" aria-label={t.agents.blobColour}>
        <button type="button" role="radio" aria-checked={current.colour === null} className={`blob-hue own${current.colour === null ? ' on' : ''}`} onClick={() => onChange(current.form)}>{t.agents.blobOwnColour}</button>
        {DUCK_COLOURS.map((colour) => (
          <button key={colour} type="button" role="radio" aria-checked={current.colour === colour} aria-label={t.agents.blobHue(t.agents.duckColours[colour])} className={`blob-hue${current.colour === colour ? ' on' : ''}`} style={{ '--swatch': colourVar(colour) } as CSSProperties} onClick={() => onChange(lookFrom(current.form, colour))} />
        ))}
      </div>
    </div>
  );
}

const TALK = { firstS: 4, firstSpreadS: 8, showS: 3, quietS: 18, quietSpreadS: 18 };
const SECOND_MS = 1000;
function usePhrase(look: string, lines: string[], on: boolean): string {
  const [phrase, setPhrase] = useState('');
  const latest = useRef(lines);
  useEffect(() => { latest.current = lines; });
  useEffect(() => {
    if (!on || reducedMotion) return;
    const next = chance(`${look}:talks`);
    let timer: ReturnType<typeof setTimeout>;
    const hush = () => { setPhrase(''); timer = setTimeout(speak, (TALK.quietS + next() * TALK.quietSpreadS) * SECOND_MS); };
    const speak = () => { setPhrase(latest.current[Math.floor(next() * latest.current.length)] ?? ''); timer = setTimeout(hush, TALK.showS * SECOND_MS); };
    timer = setTimeout(speak, (TALK.firstS + next() * TALK.firstSpreadS) * SECOND_MS);
    return () => { clearTimeout(timer); setPhrase(''); };
  }, [look, on]);
  return on ? phrase : '';
}

export function ChattyBlob({ look, size, busy = true, saying = '', beside = false }: { look: string; size: number; busy?: boolean; saying?: string; beside?: boolean }) {
  const t = useT();
  const phrase = usePhrase(look, t.ducks.says[speechFor(saying).key], busy);
  return (
    <span className={`duck-talk${beside ? ' beside' : ''}`}>
      <Blob look={look} size={size} busy={busy} saying={saying} talking={!!phrase} />
      {phrase && <span className="duck-bubble" aria-hidden="true">{phrase}</span>}
    </span>
  );
}

const LEAD_LOOK = 'lead';
const LEAD_BLOB = 32;
export function LeadBlob({ size, busy = false, saying = '', chatty, still = false }: { size: number; busy?: boolean; saying?: string; chatty?: 'above' | 'beside'; still?: boolean }) {
  return chatty ? <ChattyBlob look={LEAD_LOOK} size={size} busy={busy} saying={saying} beside={chatty === 'beside'} /> : <Blob look={LEAD_LOOK} size={size} busy={busy} saying={saying} still={still} />;
}
export function LeadRow({ name, about, onClick }: { name: string; about: string; onClick: () => void }) {
  return (
    <button type="button" className="start-row" onClick={onClick}>
      <LeadBlob size={LEAD_BLOB} />
      <span className="grow"><b>{name}</b><small>{about}</small></span>
      <NavIcon name="next" />
    </button>
  );
}
