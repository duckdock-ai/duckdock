import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { END, PASS, START } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PickList } from '../platform/PickList';
import { isStage, outcomeText, stepIcon, type RouteEdge, type StageNode } from './Flow';
import type { FlowEditor } from './useFlowEditor';

export function LinePanel({ line, editor }: { line: RouteEdge; editor: FlowEditor }) {
  const t = useT();
  const on = line.data?.on ?? PASS;
  const stages = editor.nodes.filter((n): n is StageNode => isStage(n));
  const nameOf = (id: string) => (id === START ? t.flow.start : id === END ? t.steps.end : stages.find((s) => s.id === id)?.data.name ?? id);
  const targets = [...stages.filter((s) => s.id !== line.source).map((s) => ({ value: s.id, label: s.data.name, icon: stepIcon(s.data.kind) })), ...(on === PASS && line.source !== START ? [{ value: END, label: t.steps.end, hint: t.steps.endHint, icon: 'stepCheck' as const }] : [])];
  return (
    <aside className="step-panel line-card" aria-label={t.pipelines.line.title}>
      <header className="step-panel-head">
        <Text weight="semibold" maxLines={1}>{t.pipelines.line.title}</Text>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t.common.close} title={t.common.close} onClick={() => editor.selectLine(null)}><NavIcon name="close" /></button>
      </header>
      <div className="step-panel-body">
        <dl className="line-facts">
          <dt><Text type="label" color="secondary">{t.pipelines.line.from}</Text></dt>
          <dd><button type="button" className="link" onClick={() => editor.select(line.source)} disabled={line.source === START}>{nameOf(line.source)}</button></dd>
          <dt><Text type="label" color="secondary">{t.pipelines.line.when}</Text></dt>
          <dd><Text>{line.source === START ? t.flow.startHint : outcomeText(t, on)}</Text></dd>
        </dl>
        <section className="set-group">
          <h3 className="set-title">{t.pipelines.line.to}</h3>
          <PickList label={t.pipelines.line.to} value={line.target} options={targets} onPick={(v) => editor.retarget(line, v)} />
          <Text type="supporting" color="secondary">{t.pipelines.line.toHint}</Text>
        </section>
      </div>
      <footer className="step-panel-foot">
        <span className="spacer" />
        <Button variant="ghost" size="sm" label={t.pipelines.menuDeleteEdge} onClick={() => editor.dropEdge(line.id)} />
      </footer>
    </aside>
  );
}
