import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ownForm, refOf, shownDraftKeys, SAVE_FIELD, type Draft, type DraftEnd, type DraftItem, type DraftPlace, type DraftShown, type TextChange } from '../../../server/src/platform/draft.shared';
import { diffLines } from './diffLines';
import { isMarked, pointAt, pointClear, pointMark } from './AgentPointer';
import { DRAFT_PACES, FASTER, fieldPlay, fieldsPlayed, paceFrom, type DraftPace } from './pace';
import { api } from './api';
import { actionBarMark } from './actionBar';
import { draftWalk } from './draftWalk';
import { useT, type Dict } from './i18n';
import { linesOf, listOf, namesOf, rowKeysOf, sentenceOf, shapeOf, type FieldSpec, type Namer } from './draftFields';
import type { State } from './api';
import { ProjectBadge, projectInput } from './projectBadge';

const WAIT_MS = 2600;
const LONG_TEXT = 80;
const JSON_INDENT = 2;
const TEXT_ROWS = 4;
const LONG_ROWS = 10;

export interface DraftEnded extends DraftEnd { place: DraftPlace | null }
interface Held { draft: Draft | null; ended: DraftEnded | null; shown: boolean }
let held: Held = { draft: null, ended: null, shown: false };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const tell = () => listeners.forEach((listener) => listener());

const PACE_KEY = 'duckdock.draftPace';
const storedPace = (): string | null => { try { return localStorage.getItem(PACE_KEY); } catch { return null; } };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const draftPace = (): DraftPace => paceFrom(storedPace(), reduced());
export const chosenPace = (): DraftPace => paceFrom(storedPace(), false);
export function chooseDraftPace(pace: DraftPace) { try { localStorage.setItem(PACE_KEY, pace); } catch { return; } tell(); }
export const usePaceChoice = () => useSyncExternalStore(subscribe, chosenPace);
export { DRAFT_PACES };

interface Playing { draftId: string; speed: number; open: number }
let playing: Playing = { draftId: '', speed: 1, open: 0 };
const typers = new Map<string, () => void>();
const fills = new Map<string, string[]>();
export const usePlaying = () => useSyncExternalStore(subscribe, () => playing);
const playingDraft = (fill: string) => fill.startsWith(`${playing.draftId}:`);
function opened(fill: string, by: number) { if (playingDraft(fill)) { playing = { ...playing, open: Math.max(0, playing.open + by) }; tell(); } }
export function playFaster() { playing = { ...playing, speed: playing.speed * FASTER }; tell(); }
export function showAllNow() {
  pointClear();
  for (const finish of [...typers.values()]) finish();
  for (const [fill, keys] of fills) if (playingDraft(fill)) reveal(fill, keys);
  playing = { ...playing, open: 0 };
  tell();
}

function hold(draft: Draft, shown: boolean) { held = { draft, ended: null, shown }; playing = { draftId: draft.id, speed: 1, open: 0 }; }

interface Replay { draft: Draft; open: () => void; answers: number | undefined }
const REPLAY_PREFIX = 'replay-';
let replays: Replay[] = [];
let replayCount = 0;
let playingAnswers: number | undefined;
const skippedAnswers = new Set<number>();
function nextReplay() {
  const [first, ...rest] = replays;
  if (!first || held.draft) return;
  replays = rest;
  playingAnswers = first.answers;
  hold(first.draft, true);
  tell();
  first.open();
}
let missed: Replay[] = [];
function replayOf(projectId: string, item: DraftItem, open: () => void, answers?: number): Replay {
  replayCount += 1;
  return { draft: { id: `${REPLAY_PREFIX}${replayCount}`, project_id: projectId, summary: '', items: [item], done: true }, open, answers };
}
export const replaySkipped = (answers: number) => skippedAnswers.has(answers);
export const replayingAnswer = (answers: number) => !!held.draft?.done && playingAnswers === answers;
export function replay(projectId: string, item: DraftItem, open: () => void, answers: number) {
  replays = [...replays, replayOf(projectId, item, open, answers)];
  nextReplay();
}
export function missReplay(projectId: string, item: DraftItem, open: () => void): number {
  missed = [...missed, replayOf(projectId, item, open)];
  tell();
  return missed.length;
}
export function watchMissed() {
  replays = [...replays, ...missed];
  missed = [];
  tell();
  nextReplay();
}
const forgetMissed = () => { missed = []; tell(); };
const useMissed = () => useSyncExternalStore(subscribe, () => missed.length);
export function MissedNote() {
  const t = useT();
  const count = useMissed();
  if (!count) return null;
  return (
    <div className="missed-note" role="status">
      <span className="agent-dot" />
      <Text type="supporting">{t.drafts.missed(t.chat.agent, count)}</Text>
      <Button variant="secondary" size="sm" label={t.drafts.watch} onClick={watchMissed} />
      <Button variant="ghost" size="sm" label={t.drafts.forget} onClick={forgetMissed} />
    </div>
  );
}
export function replayDone(id: string) {
  if (held.draft?.id !== id || !held.draft.done) return;
  held = { ...held, draft: null, shown: false };
  tell();
  nextReplay();
}
export function skipReplay(draft: Draft) {
  for (const one of [playingAnswers, ...replays.map((queued) => queued.answers)]) if (one !== undefined) skippedAnswers.add(one);
  replays = [];
  showAllNow();
  replayDone(draft.id);
}

export function draftArrived(event: DraftShown, shown: boolean) {
  if (event.draft) {
    if (held.draft?.done) showAllNow();
    hold(event.draft, shown);
  } else if (event.ended && held.draft?.id === event.ended.id) held = { draft: null, ended: { ...event.ended, place: ownForm(held.draft)?.place ?? null }, shown: false };
  else return;
  tell();
  nextReplay();
}
export function draftKept(draft: Draft) {
  if (held.draft?.id === draft.id) return;
  hold(draft, false);
  tell();
}
export const useDraft = () => useSyncExternalStore(subscribe, () => held.draft);
export const useDraftEnd = () => useSyncExternalStore(subscribe, () => held.ended);
export const fieldMark = (key: string) => pointMark('field', key);
export const saveMark = () => pointMark('field', SAVE_FIELD);
export interface Owned { draft: Draft; item: DraftItem; fill: string }
const ownedWhere = (draft: Draft | null, mine: (place: DraftPlace) => boolean): Owned | null => {
  const item = draft ? ownForm(draft) : null;
  return draft && item?.place && mine(item.place) ? { draft, item, fill: `${draft.id}:0` } : null;
};
export const draftAt = (draft: Draft | null, view: DraftPlace['view'], at: string | null | undefined): Owned | null => ownedWhere(draft, (place) => !place.task && place.view === view && (place.item ?? null) === (at ?? null));
export const draftOfTask = (draft: Draft | null, task: string): Owned | null => ownedWhere(draft, (place) => place.task === task);

interface Chosen { take: boolean; input?: Record<string, unknown> }
export const saveDraft = (draft: Draft, items?: Chosen[]) => api(`/projects/${draft.project_id}/drafts/${draft.id}/save`, 'POST', items ? { items } : {});
export const draftSavedBy = (draft: Draft, saved: string) => api(`/projects/${draft.project_id}/drafts/${draft.id}/save`, 'POST', { saved });
export const discardDraft = (draft: Draft) => api(`/projects/${draft.project_id}/drafts/${draft.id}/discard`, 'POST');

const proposed = (input: Record<string, unknown>, order: readonly string[]) => {
  const keys = shownDraftKeys(input);
  const at = (key: string) => { const i = order.indexOf(key); return i < 0 ? order.length : i; };
  return keys.sort((a, b) => at(a) - at(b));
};

const NOTHING: ReadonlySet<string> = new Set();
let filled = new Map<string, ReadonlySet<string>>();
const queued = new Set<string>();
function reveal(fill: string, keys: string[]) {
  filled = new Map(filled).set(fill, new Set([...(filled.get(fill) ?? []), ...keys]));
  tell();
}

function typeInto(fill: string, key: string, value: unknown, play: ReturnType<typeof fieldPlay>, show: (value: string) => void) {
  const id = `${fill}/${key}`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => { clearTimeout(timer); typers.delete(id); if (filled.get(fill)?.has(key)) return; reveal(fill, [key]); opened(fill, -1); };
  if (typeof value !== 'string' || !play.typedChars) { timer = setTimeout(finish, play.highlightMs); typers.set(id, finish); return; }
  let typed = 0;
  const step = () => {
    typed += 1;
    show(value.slice(0, typed));
    timer = typed >= play.typedChars ? setTimeout(finish, play.charMs) : setTimeout(step, play.charMs);
  };
  timer = setTimeout(step, play.highlightMs);
  typers.set(id, finish);
}
export function finishedValues(fill: string, input: Record<string, unknown>): Record<string, unknown> {
  const done = filled.get(fill) ?? NOTHING;
  return Object.fromEntries(Object.entries(input).filter(([key]) => !done.has(key)));
}

export interface Doors { of: (key: string) => string | undefined; title: (door: string) => string; open: (door: string) => void; close: () => void }
const DOOR_PREFIX = 'door.';
const BACK_FIELD = 'back';
export const doorMark = (door: string) => pointMark('field', `${DOOR_PREFIX}${door}`);
export const backMark = () => pointMark('field', BACK_FIELD);
interface Fill { fill: string; input: Record<string, unknown>; order?: readonly string[]; mark?: (key: string) => string; last?: boolean; doors?: Doors }
const animatedFor = (fill: string) => held.shown && !!held.draft && fill.startsWith(`${held.draft.id}:`);
const reachable = (key: string, markOf: (key: string) => string, door: string | undefined) => isMarked('field', markOf(key)) || (!!door && isMarked('field', `${DOOR_PREFIX}${door}`));
function useApplyShown(id: string, now: { current: { apply: (key: string, value: unknown) => void; fill: Fill | null } }) {
  const shownKeys = useSyncExternalStore(subscribe, () => (id ? filled.get(id) ?? NOTHING : NOTHING));
  const applied = useRef<{ id: string; keys: Set<string> }>({ id: '', keys: new Set() });
  useEffect(() => {
    const at = now.current.fill;
    if (!at) return;
    if (applied.current.id !== at.fill) applied.current = { id: at.fill, keys: new Set() };
    for (const key of shownKeys) {
      if (applied.current.keys.has(key)) continue;
      applied.current.keys.add(key);
      now.current.apply(key, at.input[key]);
    }
  }, [id, shownKeys, now]);
}
export function useDraftFill(fill: Fill | null, apply: (key: string, value: unknown) => void) {
  const t = useT();
  const now = useRef({ apply, t, fill });
  useEffect(() => { now.current = { apply, t, fill }; });
  const id = fill?.fill ?? '';
  useApplyShown(id, now);
  useEffect(() => {
    const at = now.current.fill;
    if (!at || queued.has(at.fill)) return;
    queued.add(at.fill);
    const keys = proposed(at.input, at.order ?? []);
    const animated = animatedFor(at.fill);
    const markOf = at.mark ?? ((key: string) => key);
    const doors = at.doors;
    const doorOf = doors?.of ?? (() => undefined);
    const unseen = animated && fieldsPlayed(draftPace()) ? keys.filter((key) => !reachable(key, markOf, doorOf(key))) : keys;
    if (unseen.length) reveal(at.fill, unseen);
    if (!animated) return;
    const words = now.current.t;
    const who = words.chat.agent;
    const walk = draftWalk(keys.filter((one) => !unseen.includes(one)), doorOf);
    fills.set(at.fill, keys);
    opened(at.fill, walk.filter((step) => step.kind === 'field').length);
    for (const step of walk) {
      if (step.kind === 'open') { pointAt({ kind: 'field', id: `${DOOR_PREFIX}${step.door}`, act: 'writes', text: words.pointer.opens(who, doors?.title(step.door) ?? ''), dwell: stepDwell, after: () => doors?.open(step.door) }); continue; }
      if (step.kind === 'back') { pointAt({ kind: 'field', id: BACK_FIELD, act: 'writes', text: words.pointer.back(who), dwell: stepDwell, after: () => doors?.close() }); continue; }
      const { key } = step;
      const value = at.input[key];
      const play = () => fieldPlay(value, draftPace(), playing.speed);
      pointAt({ kind: 'field', id: markOf(key), act: 'writes', text: words.pointer.fills(who), dwell: () => play().totalMs, after: () => typeInto(at.fill, key, value, play(), (shown) => now.current.apply(key, shown)) });
    }
    if (at.last === false) return;
    const ended = held.draft?.done ? held.draft.id : null;
    if (ended) pointAt({ kind: 'field', id: SAVE_FIELD, act: 'writes', text: words.pointer.saves(who), dwell: stepDwell, after: () => replayDone(ended) });
    else pointAt({ kind: 'field', id: SAVE_FIELD, act: 'writes', text: words.pointer.waits(who), dwell: WAIT_MS });
  }, [id]);
}

const blankOf = (input: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.filter((key) => typeof input[key] === 'string').map((key) => [key, '']));
const UNMARKED = 'unmarked.';
export function useReplayTyped(replayed: Owned | null, typedKeys: readonly string[], order: readonly string[], marked?: readonly string[]): Record<string, unknown> {
  const id = replayed?.draft.id ?? '';
  const input = replayed?.item.input ?? {};
  const [typed, setTyped] = useState<{ id: string; values: Record<string, unknown> }>({ id: '', values: {} });
  const mark = marked ? (key: string) => (marked.includes(key) ? key : `${UNMARKED}${key}`) : undefined;
  useDraftFill(replayed ? { fill: replayed.fill, input, order, ...(mark ? { mark } : {}) } : null, (key, value) => setTyped((was) => ({ id, values: { ...(was.id === id ? was.values : blankOf(input, typedKeys)), [key]: value } })));
  return typed.id === id ? typed.values : blankOf(input, typedKeys);
}
export const typedText = (typed: Record<string, unknown> | null, key: string): string | undefined => {
  const value = typed?.[key];
  return typeof value === 'string' ? value : undefined;
};

export const typedOf = (replay: { typed: Record<string, unknown> } | null): Record<string, unknown> | null => replay?.typed ?? null;
export function ReplayNote({ replay, saves = false, notify }: { replay: { draft: Draft } | null; saves?: boolean; notify: (m: string) => void }) {
  if (!replay) return null;
  return <div {...(saves ? saveMark() : {})}><DraftNote draft={replay.draft} notify={notify} /></div>;
}

export const stepDwell = (): number => fieldPlay(null, draftPace(), playing.speed).totalMs;

export function DraftNote({ draft, notify, children }: { draft: Draft; notify: (m: string) => void; children?: ReactNode }) {
  const t = useT();
  const play = usePlaying();
  const moving = play.draftId === draft.id && play.open > 0;
  return (
    <div className="draft-note" role="status" {...actionBarMark()}>
      <span className="agent-dot" />
      <Text type="supporting">{draft.done ? t.drafts.replayed(t.chat.agent) : t.drafts.note(t.chat.agent)}</Text>
      <span className="draft-note-acts">
        {moving && <Button variant="ghost" size="sm" label={t.drafts.faster} onClick={playFaster} />}
        {moving && !draft.done && <Button variant="ghost" size="sm" label={t.drafts.showAll} onClick={showAllNow} />}
        {draft.done
          ? <Button variant="ghost" size="sm" label={t.drafts.skip} onClick={() => skipReplay(draft)} />
          : <Button variant="ghost" size="sm" label={t.drafts.discard} onClick={() => { discardDraft(draft).catch((e: Error) => notify(e.message)); }} />}
        {children}
      </span>
    </div>
  );
}

const specOf = (shape: unknown, key: string): FieldSpec => {
  if (!shape || typeof shape !== 'object' || !('properties' in shape)) return {};
  const all = shape.properties;
  if (!all || typeof all !== 'object') return {};
  const spec: unknown = Object.entries(all).find(([name]) => name === key)?.[1];
  if (!spec || typeof spec !== 'object') return {};
  const type = 'type' in spec && typeof spec.type === 'string' ? spec.type : undefined;
  const choices = 'enum' in spec && Array.isArray(spec.enum) ? spec.enum : undefined;
  return { ...(type ? { type } : {}), ...(choices ? { enum: choices } : {}) };
};
const named = (words: Record<string, string>, key: string): string | undefined => Object.entries(words).find(([one]) => one === key)?.[1];
const labelOf = (t: Dict, key: string) => named(t.drafts.fields, key) ?? sentenceOf(key);
function valueLabel(t: Dict, key: string, value: string): string {
  const status = key === 'status' ? Object.entries(t.status).find(([one]) => one === value)?.[1].title : undefined;
  return status ?? named(t.drafts.values[key] ?? {}, value) ?? sentenceOf(value);
}
const shownJson = (value: unknown) => (value === undefined ? '' : JSON.stringify(value, null, JSON_INDENT));

interface FieldProps { name: string; spec: FieldSpec; value: unknown; namer: Namer; onChange: (value: unknown) => void }
function TextField({ label, value, onChange }: { label: string; value: unknown; onChange: (value: unknown) => void }) {
  const text = typeof value === 'string' ? value : '';
  const lines = text.split('\n').length;
  return text.length > LONG_TEXT || lines > 1 ? <TextArea label={label} value={text} rows={lines > TEXT_ROWS ? LONG_ROWS : TEXT_ROWS} onChange={onChange} /> : <TextInput label={label} value={text} onChange={onChange} />;
}
function NamesField({ label, names }: { label: string; names: string[] }) {
  return (
    <div className="draft-names">
      <Text type="label">{label}</Text>
      <span className="draft-names-list">{names.map((one, i) => <Text key={`${i}:${one}`} className="draft-name">{one}</Text>)}</span>
    </div>
  );
}
function GroupField({ t, value, onChange }: { t: Dict; value: Record<string, string>; onChange: (value: unknown) => void }) {
  return <div className="draft-group">{Object.entries(value).map(([key, text]) => <TextField key={key} label={labelOf(t, key)} value={text} onChange={(next) => onChange({ ...value, [key]: next })} />)}</div>;
}
type Row = Record<string, string>;
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.map((row: unknown) => (row && typeof row === 'object' ? Object.fromEntries(Object.entries(row).map(([key, one]) => [key, String(one)])) : {})) : []);
function RowsField({ t, label, value, onChange }: { t: Dict; label: string; value: unknown; onChange: (value: unknown) => void }) {
  const keys = rowKeysOf(value) ?? [];
  const rows = rowsOf(value);
  const write = (at: number, key: string, text: string) => onChange(rows.map((row, i) => (i === at ? { ...row, [key]: text } : row)));
  return (
    <div className="draft-rows">
      <Text type="label">{label}</Text>
      <div className="draft-row draft-row-head">{keys.map((key) => <Text key={key} type="supporting" color="secondary">{labelOf(t, key)}</Text>)}</div>
      {rows.map((row, i) => (
        <div key={i} className="draft-row">
          {keys.map((key) => <TextInput key={key} label={`${labelOf(t, key)} ${i + 1}`} isLabelHidden value={row[key] ?? ''} onChange={(text) => write(i, key, text)} />)}
        </div>
      ))}
    </div>
  );
}
function DraftField({ name, spec, value, namer, onChange }: FieldProps) {
  const t = useT();
  const label = labelOf(t, name);
  const shape = shapeOf(value, spec, namer);
  if (shape === 'names') return <NamesField label={label} names={namesOf(value, namer) ?? []} />;
  if (shape === 'choice') return <Selector label={label} value={typeof value === 'string' ? value : ''} onChange={(v) => onChange(v)} options={(spec.enum ?? []).map((one) => ({ value: String(one), label: valueLabel(t, name, String(one)) }))} />;
  if (shape === 'switch') return <Switch label={label} value={value === true} onChange={onChange} />;
  if (shape === 'number') return <NumberInput label={label} value={typeof value === 'number' ? value : 0} onChange={onChange} />;
  if (shape === 'text') return <TextField label={label} value={value} onChange={onChange} />;
  if (shape === 'list') return <ListField label={label} hint={t.drafts.listHint} value={listOf(value) ?? []} onChange={onChange} />;
  if (shape === 'rows') return <RowsField t={t} label={label} value={value} onChange={onChange} />;
  if (shape === 'group' && value && typeof value === 'object' && !Array.isArray(value)) return <GroupField t={t} value={Object.fromEntries(Object.entries(value).map(([key, one]) => [key, String(one)]))} onChange={onChange} />;
  return <JsonField label={label} value={value} onChange={onChange} />;
}

function ListField({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (value: unknown) => void }) {
  const [text, setText] = useState(value.join('\n'));
  const [was, setWas] = useState(value);
  if (was.join('\n') !== value.join('\n')) { setWas(value); setText(value.join('\n')); }
  const write = (next: string) => { setText(next); const items = linesOf(next); setWas(items); onChange(items); };
  return <TextArea label={label} description={hint} value={text} rows={Math.max(TEXT_ROWS, value.length + 1)} onChange={write} />;
}

function JsonField({ label, value, onChange }: { label: string; value: unknown; onChange: (value: unknown) => void }) {
  const [text, setText] = useState(shownJson(value));
  const [was, setWas] = useState(value);
  if (was !== value) { setWas(value); setText(shownJson(value)); }
  const write = (next: string) => {
    setText(next);
    try { const parsed: unknown = JSON.parse(next); setWas(parsed); onChange(parsed); } catch { setWas(value); }
  };
  return <TextArea label={label} value={text} rows={TEXT_ROWS} onChange={write} />;
}

export function ChangeShown({ change }: { change: TextChange }) {
  const t = useT();
  const lines = diffLines(change.before, change.after).filter((c, i, all) => c.sign !== ' ' || all[i - 1]?.sign !== ' ' || all[i + 1]?.sign !== ' ');
  return (
    <div className="draft-change">
      <Text type="supporting" color="secondary">{t.drafts.changes}</Text>
      <div className="memory-diff"><pre>{lines.map((c, i) => <span key={i} className={c.sign === '+' ? 'add' : c.sign === '-' ? 'del' : ''}>{c.sign} {c.text}{'\n'}</span>)}</pre></div>
    </div>
  );
}

interface ItemProps { draft: Draft; item: DraftItem; index: number; last: boolean; take: boolean; onTake: (take: boolean) => void; values: Record<string, unknown>; onValue: (key: string, value: unknown) => void; namer: Namer }
function DraftItemFields({ draft, item, index, last, take, onTake, values, onValue, namer }: ItemProps) {
  const t = useT();
  const mark = (key: string) => `${index}.${key}`;
  const several = draft.items.length > 1;
  useDraftFill({ fill: `${draft.id}:${index}`, input: item.input, mark, last }, onValue);
  const change = item.change?.before ? item.change : null;
  return (
    <section className={`draft-item${take ? '' : ' left'}`} aria-label={item.title}>
      <header>
        {several ? <Switch label={item.title} value={take} onChange={onTake} /> : <Text weight="medium">{item.title}</Text>}
        <span className="draft-item-where"><Text type="supporting" color="secondary">{named(t.drafts.commands, item.command) ?? ''}</Text><ProjectBadge id={projectInput(item.input)} home={draft.project_id} /></span>
      </header>
      {take && change && (values[change.field] !== undefined || !(change.field in item.input)) && <ChangeShown change={change} />}
      {take && proposed(item.input, []).map((key) => (
        <div key={key} className="draft-field" {...fieldMark(mark(key))}>
          <DraftField name={key} spec={specOf(item.shape, key)} value={values[key]} namer={namer} onChange={(value) => onValue(key, value)} />
        </div>
      ))}
    </section>
  );
}

function draftNamer(refs: Record<string, string>, known: (id: string) => string | null): Namer {
  return (value) => { const ref = refOf(value); return ref === null ? known(value) : refs[ref] ?? null; };
}
function knownName(state: State): (id: string) => string | null {
  const names = new Map<string, string>([...state.tasks.map((x): [string, string] => [x.id, x.title]), ...state.agents.map((x): [string, string] => [x.id, x.name]), ...state.projects.map((x): [string, string] => [x.id, x.name]), ...state.pipelines.map((x): [string, string] => [x.id, x.name])]);
  return (id) => names.get(id) ?? null;
}
function DraftFields({ draft, state, notify }: { draft: Draft; state: State; notify: (m: string) => void }) {
  const t = useT();
  const namer = draftNamer(Object.fromEntries(draft.items.flatMap((item) => (item.ref ? [[item.ref, item.title]] : []))), knownName(state));
  const [values, setValues] = useState<Record<string, unknown>[]>(() => draft.items.map(() => ({})));
  const [takes, setTakes] = useState<boolean[]>(() => draft.items.map(() => true));
  const chosen = () => draft.items.map((item, i) => ({ take: takes[i] ?? true, input: { ...item.input, ...values[i], ...finishedValues(`${draft.id}:${i}`, item.input) } }));
  const taken = takes.filter(Boolean).length;
  return (
    <section className="draft-card" aria-label={t.drafts.title}>
      <header><Text weight="medium">{t.drafts.title}</Text>{draft.items.length > 1 && <Text type="supporting" color="secondary">{t.drafts.taken(taken, draft.items.length)}</Text>}</header>
      <Text>{draft.summary}</Text>
      {draft.items.map((item, i) => (
        <DraftItemFields
          key={i} draft={draft} item={item} index={i} last={i === draft.items.length - 1}
          take={takes[i] ?? true} onTake={(take) => setTakes((was) => was.map((x, j) => (j === i ? take : x)))}
          values={values[i] ?? {}} onValue={(key, value) => setValues((was) => was.map((x, j) => (j === i ? { ...x, [key]: value } : x)))} namer={namer}
        />
      ))}
      <DraftNote draft={draft} notify={notify}>
        <span {...saveMark()}><Button variant="primary" size="sm" label={draft.items.length > 1 ? t.drafts.saveTaken(taken) : t.drafts.save} isDisabled={!taken} onClick={() => { const items = chosen(); showAllNow(); saveDraft(draft, items).catch((e: Error) => notify(e.message)); }} /></span>
      </DraftNote>
    </section>
  );
}

export function DraftCard({ state, notify }: { state: State; notify: (m: string) => void }) {
  const draft = useDraft();
  if (!draft || ownForm(draft)) return null;
  return <DraftFields key={draft.id} draft={draft} state={state} notify={notify} />;
}
