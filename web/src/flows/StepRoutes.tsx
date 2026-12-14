import type { DragEvent } from 'react';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { END, PASS, START, stepType } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { isStage, outcomeText, stepIcon, type StageNode } from './Flow';
import { useValueSections } from './StepValues';
import type { FlowEditor } from './useFlowEditor';

interface Props { step: StageNode; editor: FlowEditor }
const NOWHERE = '';
const TEXT = 'text/plain';

function Comes({ step, editor }: Props) {
  const t = useT();
  const into = editor.edges.filter((e) => e.target === step.id);
  if (!into.length) return <Text type="supporting" color="secondary">{t.pipelines.comesNone}</Text>;
  return (
    <ul className="ndv-lines">
      {into.map((e) => {
        const from = editor.nodes.find((n) => n.id === e.source);
        const fromStep = from && isStage(from) ? from : undefined;
        return (
          <li key={e.id}>
            <button type="button" disabled={!fromStep} onClick={() => editor.select(e.source)}>
              <NavIcon name={fromStep ? stepIcon(fromStep.data.kind) : 'next'} />
              <span className="grow">{fromStep ? fromStep.data.name : t.flow.start}</span>
              <small>{e.source === START ? t.flow.startHint : outcomeText(t, e.data?.on ?? PASS)}</small>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Values() {
  const t = useT();
  const sections = useValueSections();
  const drag = (place: string) => (e: DragEvent) => { e.dataTransfer.setData(TEXT, place); e.dataTransfer.effectAllowed = 'copy'; };
  return (
    <div className="ndv-values">
      {sections.map((section) => (
        <section key={section.id}>
          <h4>{section.title}</h4>
          <ul>
            {section.items.map((item) => (
              <li key={item.place} draggable onDragStart={drag(item.place)} title={t.flow.ndv.dragValue}>
                <span>{item.label}</span><code>{item.note}</code>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function ValuesTray() {
  const t = useT();
  return (
    <details className="ndv-tray">
      <summary><NavIcon name="next" /><span>{t.flow.ndv.values}</span><small>{t.flow.ndv.valuesHint}</small></summary>
      <div className="ndv-tray-list"><Values /></div>
    </details>
  );
}

export function StepInput({ step, editor, full }: Props & { full: boolean }) {
  const t = useT();
  return (
    <section className="ndv-route" aria-label={t.flow.ndv.input}>
      <h3 className="ndv-section-title">{t.flow.ndv.input}</h3>
      <Comes step={step} editor={editor} />
      {full && (
        <>
          <h3 className="ndv-section-title">{t.flow.ndv.values}</h3>
          <Text type="supporting" color="secondary">{t.flow.ndv.valuesHint}</Text>
          <Values />
        </>
      )}
    </section>
  );
}

export function StepOutput({ step, editor }: Props) {
  const t = useT();
  const others = editor.nodes.filter((n): n is StageNode => isStage(n) && n.id !== step.id);
  return (
    <section className="ndv-route" aria-label={t.flow.ndv.output}>
      <h3 className="ndv-section-title">{t.flow.ndv.output}</h3>
      <div className="ndv-fields">
        {outcomesOf(stepType(step.data.kind)?.outcomes, step.data).map((o) => {
          const lines = editor.edges.filter((e) => e.source === step.id && e.data?.on === o.id);
          const targets = [
            ...others.map((n) => ({ value: n.id, label: n.data.name, icon: <NavIcon name={stepIcon(n.data.kind)} /> })),
            ...(o.id === PASS ? [{ value: END, label: t.steps.end, description: t.steps.endHint, icon: <NavIcon name="stepCheck" /> }] : []),
          ];
          const options = [...targets, { type: 'divider' as const }, { value: NOWHERE, label: t.steps.outcomeNone }];
          const first = lines[0];
          return (
            <div key={o.id} className="ndv-outcome">
              <Selector size="sm" label={t.steps.onOutcome(outcomeText(t, o.id))} value={first?.target ?? NOWHERE} options={options} onChange={(v) => (first && v ? editor.retarget(first, v) : editor.link(step.id, v || null, o.id))} />
              {lines.slice(1).map((line) => <Selector key={line.id} size="sm" label={t.steps.andAlso} value={line.target} options={options} onChange={(v) => (v ? editor.retarget(line, v) : editor.dropEdge(line.id))} />)}
              {first && <Selector size="sm" label={t.steps.alsoTo} description={t.steps.alsoToHint} value={NOWHERE} options={[{ value: NOWHERE, label: t.steps.alsoNone }, ...targets.filter((one) => !lines.some((line) => line.target === one.value))]} onChange={(v) => { if (v) editor.addLine(step.id, v, o.id); }} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}
