import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { api, command, type FlowVersionGraph, type FlowVersionInfo, type Pipeline } from '../platform/api';
import { useT } from '../platform/i18n';
import { PublishDiff } from './PublishDiff';
import type { StepAgent } from './Flow';

interface Props {
  pipeline: Pipeline;
  flows: Record<string, FlowVersionGraph>;
  dirty: boolean;
  notify: (message: string) => void;
  onRestored: (pipeline: Pipeline) => void;
  agents: StepAgent[];
}

export function FlowVersions({ pipeline, flows, dirty, agents, notify, onRestored }: Props) {
  const t = useT();
  const [versions, setVersions] = useState<FlowVersionInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const n = flows[pipeline.published_id ?? '']?.n ?? 0;
  const changed = !!pipeline.changed;
  const fail = (e: Error) => notify(e.message);
  const load = () => { api<FlowVersionInfo[]>(`/pipelines/${pipeline.id}/versions`).then(setVersions).catch(fail); };
  const [diff, setDiff] = useState(false);
  const [refused, setRefused] = useState('');
  const publish = (named: { name: string; note: string }) => {
    setBusy(true);
    setRefused('');
    api<{ version: number }>(`/pipelines/${pipeline.id}/publish`, 'POST', named).then((r) => { notify(t.pipelines.published(r.version)); setDiff(false); }).catch((e: Error) => setRefused(e.message)).finally(() => setBusy(false));
  };
  const restore = (v: FlowVersionInfo) => {
    api<Pipeline>(`/pipelines/${pipeline.id}/versions/${v.id}/restore`, 'POST', {}).then((p) => { onRestored(p); notify(t.pipelines.versionRestored(v.n)); }).catch(fail);
  };
  const moveTasks = () => { command<{ version: number; moved: number; stayed: { title: string; why: 'running' | 'gone' }[] }>('pipeline.move_tasks', { id: pipeline.id }).then((r) => notify(t.pipelines.movedTasks(r.version, r.moved, r.stayed.map((s) => `${s.title} (${t.pipelines.stayedWhy[s.why]})`).join(', ')))).catch(fail); };
  const when = (at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <span className="flow-versions" onPointerEnter={load} onFocus={load}>
      {n > 0 && <span title={changed ? t.pipelines.stateDraftHint(n) : t.pipelines.stateLiveHint(n)}><Badge variant={changed ? 'warning' : 'success'} label={changed ? t.pipelines.stateDraft(n) : t.pipelines.stateLive(n)} /></span>}
      <DropdownMenu
        button={{ label: t.pipelines.versions, variant: 'ghost', size: 'sm' }} alignment="start" menuWidth={320}
        items={(versions.length
          ? versions.map((v) => ({ label: `${v.name || t.canvas.versionName(v.n)}${v.published ? ` · ${t.pipelines.versionCurrent}` : ''}`, description: [t.pipelines.versionLine(v.n, when(v.created), v.author), v.about || (v.published ? '' : t.pipelines.versionRestore)].filter(Boolean).join(' — '), onClick: () => { if (!v.published) restore(v); } }))
          : [{ label: t.pipelines.versionsEmpty, onClick: () => undefined }]).concat(n > 0 ? [{ label: t.pipelines.moveTasks, description: t.pipelines.moveTasksHint(n), onClick: moveTasks }] : [])}
      />
      {(changed || dirty) && <Button variant="primary" size="sm" label={t.pipelines.publish} tooltip={dirty ? t.pipelines.publishSaveFirst : t.pipelines.publishHint} isDisabled={dirty || busy} onClick={() => { load(); setDiff(true); }} />}
      {diff && <PublishDiff pipeline={pipeline} published={flows[pipeline.published_id ?? '']} last={versions.find((v) => v.published)} agents={agents} busy={busy} refused={refused} onClose={() => { setDiff(false); setRefused(''); }} onPublish={publish} />}
    </span>
  );
}
