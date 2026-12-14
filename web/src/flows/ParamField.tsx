import { createContext, useContext, useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { EVIDENCE_DATA, EVIDENCE_VALUE, STEP_VALUE } from '../../../server/src/shapes/stepValues.shared';
import { api, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { ExpressionEditor, type KnownPlace } from './ExpressionEditor';
import { useValueSections, type ValueSection } from './StepValues';

const OPEN = '{{';
const CLOSE = '}}';
const TEXT = 'text/plain';
const RESULT_DEBOUNCE_MS = 350;
const RESULT_KEY = 'value';
type Mode = 'fixed' | 'expression';

const SampleTask = createContext<Task | undefined>(undefined);
export const SampleTaskProvider = SampleTask.Provider;

export const holdsPlaces = (value: string) => value.includes(OPEN);

function knownOf(sections: ValueSection[]): KnownPlace {
  const places = new Set(sections.flatMap((section) => section.items.map((item) => item.place.replace(/\s+/g, ''))));
  const steps = sections.flatMap((section) => section.items.filter((item) => item.place.startsWith(`${OPEN}${STEP_VALUE}.`)).map((item) => item.place.slice(0, -CLOSE.length)));
  const evidenceOf = (place: string): string[] => (place.startsWith(OPEN) && place.endsWith(CLOSE) ? place.slice(OPEN.length, -CLOSE.length).split('.') : []);
  const kinds = new Set([...places].map(evidenceOf).filter((parts) => parts[0] === EVIDENCE_VALUE).map((parts) => parts[1]));
  const evidenceData = (place: string) => { const [root, kind, data, field, ...rest] = evidenceOf(place); return root === EVIDENCE_VALUE && !!kind && kinds.has(kind) && data === EVIDENCE_DATA && !!field && /^[a-z][a-z0-9_]*$/.test(field) && !rest.length; };
  return (place) => places.has(place) || steps.some((step) => place.startsWith(`${step}.`)) || evidenceData(place);
}

function useResult(text: string, task: Task | undefined): { shown: string; busy: boolean } | null {
  const [result, setResult] = useState<{ of: string; shown: string } | null>(null);
  useEffect(() => {
    if (!task || !holdsPlaces(text)) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => {
      api<{ output: Record<string, string> }>('/commands/pipeline.preview_text', 'POST', { task_id: task.id, texts: { [RESULT_KEY]: text } })
        .then((r) => { if (alive) setResult({ of: `${task.id}:${text}`, shown: r.output[RESULT_KEY] ?? '' }); })
        .catch((e: Error) => { if (alive) setResult({ of: `${task.id}:${text}`, shown: e.message }); });
    }, RESULT_DEBOUNCE_MS);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [text, task]);
  if (!task) return null;
  const current = result?.of === `${task.id}:${text}`;
  return { shown: current ? result.shown : result?.shown ?? '', busy: !current };
}

function ExpressionResult({ text }: { text: string }) {
  const t = useT();
  const task = useContext(SampleTask);
  const result = useResult(text, task);
  const words = t.flow.expression;
  if (!holdsPlaces(text)) return null;
  if (!task || !result) return <span className="expr-result"><Text type="supporting" color="secondary">{words.noSample}</Text></span>;
  return (
    <span className={`expr-result${result.busy ? ' busy' : ''}`} aria-live="polite">
      <small>{words.resultOn(task.title)}</small>
      <span className="expr-result-value">{result.shown || words.empty}</span>
    </span>
  );
}

interface FixedProps { value: string; onChange: (value: string) => void }
interface Props {
  label: string; hint?: string | undefined; required?: boolean | undefined; value: string; onChange: (value: string) => void;
  fixed: (props: FixedProps) => ReactNode; long?: boolean | undefined; placeholder?: string | undefined; fixedHolds?: ((value: string) => boolean) | undefined;
}

export function ParamField({ label, hint, required, value, onChange, fixed, long, placeholder, fixedHolds }: Props) {
  const t = useT();
  const words = t.flow.expression;
  const sections = useValueSections();
  const isKnown = useMemo(() => knownOf(sections), [sections]);
  const inFixed = (text: string) => !holdsPlaces(text) || !!fixedHolds?.(text);
  const [mode, setMode] = useState<Mode>(() => (inFixed(value) ? 'fixed' : 'expression'));
  const typedFixed = (text: string) => { onChange(text); if (!inFixed(text)) setMode('expression'); };
  const choose = (next: string) => {
    if (next === 'fixed') { if (!inFixed(value)) onChange(''); setMode('fixed'); }
    if (next === 'expression') setMode('expression');
  };
  const dropped = (e: DragEvent) => {
    const text = e.dataTransfer.getData(TEXT);
    if (mode !== 'fixed' || !holdsPlaces(text)) return;
    e.preventDefault();
    onChange(inFixed(value) && !fixedHolds?.(value) ? `${value}${text}` : text);
    setMode('expression');
  };
  return (
    <div className="param-field" onDropCapture={dropped} onDragOverCapture={(e) => { if (mode === 'fixed') e.preventDefault(); }}>
      <span className="param-head">
        <span className="param-label">{label}{required ? <span className="param-required">{` · ${words.required}`}</span> : null}</span>
        <SegmentedControl size="sm" label={words.mode(label)} value={mode} onChange={choose}>
          <SegmentedControlItem value="fixed" label={words.fixed} />
          <SegmentedControlItem value="expression" label={words.expression} />
        </SegmentedControl>
      </span>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {mode === 'fixed'
        ? fixed({ value, onChange: typedFixed })
        : <ExpressionEditor value={value} onChange={onChange} sections={sections} isKnown={isKnown} label={label} placeholder={placeholder ?? words.placeholder} long={long} />}
      {mode === 'expression' && <ExpressionResult text={value} />}
    </div>
  );
}
