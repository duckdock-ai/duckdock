import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode, type SyntheticEvent } from 'react';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { api, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { DEFAULT_FAILURE_MINUTES, EVIDENCE_FIELDS, evidencePlace, inputPlace, placeOf, propPlace, sameFailuresPlace, stepPlace, TASK_VALUES, type AnswerField, type StepAnswer } from '../../../server/src/shapes/stepValues.shared';

const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 420;
const RUN_VALUES: readonly string[] = ['report', 'previous'];

interface Known { answers: StepAnswer[]; noteTried: (name: string, fields: AnswerField[]) => void }
const KnownAnswers = createContext<Known>({ answers: [], noteTried: () => undefined });
export interface EarlierStep { name: string; outputs: { path: string; label: string }[] }
const EarlierSteps = createContext<EarlierStep[]>([]);
export const EarlierStepsProvider = EarlierSteps.Provider;
export interface NamedValue { id: string; label: string }
export interface TaskFields { inputs: NamedValue[]; props: NamedValue[]; evidence: NamedValue[]; extra?: ValueSection[] }
const TaskFieldsContext = createContext<TaskFields>({ inputs: [], props: [], evidence: [] });
export const TaskFieldsProvider = TaskFieldsContext.Provider;
export const evidenceValues = (t: Dict, state: State): NamedValue[] => (state.evidence_kinds ?? []).filter((kind) => !kind.off).map((kind) => ({ id: kind.key, label: t.task.evidenceKinds[kind.key] ?? (kind.name || kind.key) }));
export const useNoteTried = () => useContext(KnownAnswers).noteTried;

export function StepAnswersProvider({ pipelineId, children }: { pipelineId: string | null; children: ReactNode }) {
  const [stored, setStored] = useState<{ of: string; steps: StepAnswer[] } | null>(null);
  const [tried, setTried] = useState<StepAnswer[]>([]);
  useEffect(() => {
    if (!pipelineId) return;
    let live = true;
    api<{ output: { steps: StepAnswer[] } }>('/commands/pipeline.step_answers', 'POST', { id: pipelineId }).then((r) => { if (live) setStored({ of: pipelineId, steps: r.output.steps }); }).catch(() => undefined);
    return () => { live = false; };
  }, [pipelineId]);
  const noteTried = useCallback((name: string, fields: AnswerField[]) => setTried((now) => [{ name, fields }, ...now.filter((one) => one.name !== name)]), []);
  const known = useMemo(() => {
    const kept = stored && stored.of === pipelineId ? stored.steps : [];
    return { answers: [...tried, ...kept.filter((one) => !tried.some((fresh) => fresh.name === one.name))], noteTried };
  }, [stored, tried, pipelineId, noteTried]);
  return <KnownAnswers.Provider value={known}>{children}</KnownAnswers.Provider>;
}

type Pick = (place: string) => void;
export type ValueItems = (onPick: Pick) => DropdownMenuOption[];

export interface PlacedValue { label: string; place: string; note: string }
export interface ValueSection { id: string; title: string; items: PlacedValue[] }

export function useValueSections(): ValueSection[] {
  const t = useT();
  const { answers } = useContext(KnownAnswers);
  const earlier = useContext(EarlierSteps);
  const fields = useContext(TaskFieldsContext);
  const named = (title: string, id: string, items: NamedValue[], place: (id: string) => string): ValueSection[] => (items.length ? [{ title, id, items: items.map((item) => ({ label: item.label, place: place(item.id), note: place(item.id) })) }] : []);
  const plain = (id: string): PlacedValue => ({ label: t.flow.values.names[id] ?? id, place: placeOf(id), note: placeOf(id) });
  const ofStep = ({ name, outputs }: EarlierStep): ValueSection => {
    const seen = answers.find((one) => one.name === name)?.fields ?? [];
    const sampleOf = (path: string) => seen.find((field) => field.path === path)?.sample;
    const described = outputs.map((output) => ({ label: output.label, place: stepPlace(name, output.path), note: sampleOf(output.path) ?? output.path }));
    const others = seen.filter((field) => !outputs.some((output) => output.path === field.path)).map((field) => ({ label: field.path, place: stepPlace(name, field.path), note: field.sample }));
    const known = described.length + others.length > 0;
    return { title: t.flow.values.fromStep(name), id: name, items: [{ label: t.flow.values.result, place: stepPlace(name), note: known ? stepPlace(name) : t.flow.values.tryFirst }, ...described, ...others] };
  };
  return [
    { title: t.flow.values.task, id: 'task', items: [...TASK_VALUES.filter((id) => !RUN_VALUES.includes(id)).map(plain), { label: t.flow.values.sameFailures(DEFAULT_FAILURE_MINUTES), place: sameFailuresPlace(DEFAULT_FAILURE_MINUTES), note: sameFailuresPlace(DEFAULT_FAILURE_MINUTES) }] },
    ...named(t.form.startForm, 'inputs', fields.inputs, inputPlace),
    ...named(t.flow.values.props, 'props', fields.props, propPlace),
    { title: t.flow.values.run, id: 'run', items: RUN_VALUES.map(plain) },
    ...(fields.evidence.length ? [{ title: t.flow.values.evidence, id: 'evidence', items: fields.evidence.flatMap((kind) => EVIDENCE_FIELDS.map((field) => ({ label: t.flow.values.evidenceField(kind.label, field), place: evidencePlace(kind.id, field), note: evidencePlace(kind.id, field) }))) }] : []),
    ...earlier.map(ofStep),
    ...(fields.extra ?? []),
  ];
}

export function InsertValue({ value, put, items, children }: { value: string; put: (value: string) => void; items: ValueItems; children: ReactNode }) {
  const t = useT();
  const [caret, setCaret] = useState<number | null>(null);
  const keep = (e: SyntheticEvent) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) setCaret(e.target.selectionStart); };
  const insert = (place: string) => {
    const at = Math.min(caret ?? value.length, value.length);
    put(value.slice(0, at) + place + value.slice(at));
    setCaret(at + place.length);
  };
  return (
    <div className="with-values" onBlurCapture={keep} onSelectCapture={keep}>
      {children}
      <DropdownMenu button={{ label: t.flow.values.insert, variant: 'ghost', size: 'sm' }} alignment="end" menuWidth={MENU_WIDTH} menuMaxHeight={MENU_MAX_HEIGHT} items={items(insert)} />
    </div>
  );
}
