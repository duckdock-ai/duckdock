import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { command, type Project } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { agoText, useAgo } from '../platform/PullRow';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

export interface PlanItem { area: string; name: string; act: string; widens: string[]; shared: { id: string; name: string }[]; origin?: 'base' | 'layer' | 'both' }
export interface Plan { items: PlanItem[]; refused: { item: PlanItem; message: string } | null; unchecked: string[] }

function layerFolderOf(project: Project): string {
  if (!project.process_source) return '';
  const stored: unknown = JSON.parse(project.process_source);
  if (!stored || typeof stored !== 'object' || !('layer' in stored)) return '';
  const layer: unknown = stored.layer;
  return layer && typeof layer === 'object' && 'folder' in layer && typeof layer.folder === 'string' ? layer.folder : '';
}

const sharedOf = (plan: Plan) => [...new Map(plan.items.flatMap((one) => one.shared).map((one) => [one.id, one])).values()];

function PlanRows({ plan }: { plan: Plan }) {
  const t = useT();
  return (
    <ul className="process-plan">
      {plan.items.map((one) => (
        <li key={`${one.area}:${one.name}:${one.act}`} className={one.act === 'remove' || one.widens.length ? 'process-plan-alert' : ''}>
          <Text weight="semibold">{t.processFile.acts[one.act] ?? one.act}</Text>
          <Text color="secondary">{t.processFile.areas[one.area] ?? one.area}</Text>
          <Text>{one.name}</Text>
          {one.origin && <Badge variant={one.origin === 'base' ? 'neutral' : 'info'} label={t.processFile.origins[one.origin]} />}
          {one.widens.length > 0 && <Badge variant="warning" label={`${t.processFile.widens}: ${one.widens.join('; ')}`} />}
          {one.shared.length > 0 && <Text type="supporting" color="secondary">{t.processFile.alsoChanges(one.shared.map((p) => p.name).join(', '))}</Text>}
        </li>
      ))}
      {plan.unchecked.map((line) => <li key={line}><Text type="supporting" color="secondary">{t.processFile.unchecked}: {line}</Text></li>)}
    </ul>
  );
}

export function PlanBody({ plan }: { plan: Plan }) {
  const t = useT();
  return (
    <>
      {plan.items.length === 0 ? <Text color="secondary">{t.processFile.same}</Text> : <PlanRows plan={plan} />}
      {plan.refused && <Banner status="error" title={t.processFile.refused(plan.refused.item.name)} description={plan.refused.message} />}
    </>
  );
}

interface ByWhom { name: string; at: number }
interface FileStatus { kept: boolean; path: string; same: boolean; file_changed: boolean; settings_changed: boolean; file_by: ByWhom | null; settings_by: (ByWhom & { command: string }) | null }

function statusFacts(t: Dict, status: FileStatus, now: number): string[] {
  if (!status.kept || status.same) return [status.kept ? t.processFile.sameHint : t.processFile.missingHint];
  const file = status.file_changed ? [t.processFile.fileFact(status.file_by ? t.processFile.by(status.file_by.name, agoText(status.file_by.at, now, t)) : t.processFile.notCommitted)] : [];
  const settings = status.settings_changed && status.settings_by ? [t.processFile.settingsFact(t.processFile.by(status.settings_by.name, agoText(status.settings_by.at, now, t)))] : [];
  return [...file, ...settings];
}
const headlineOf = (t: Dict, status: FileStatus): string => (!status.kept ? t.processFile.statusMissing(status.path) : status.same ? t.processFile.statusSame(status.path) : t.processFile.statusDiffer);

function useFileStatus(project: Project): [FileStatus | null, () => void] {
  const [status, setStatus] = useState<FileStatus | null>(null);
  const load = useCallback(() => { command<FileStatus>('process_file.status', { project_id: project.id }).then(setStatus).catch(() => setStatus(null)); }, [project.id]);
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load); }, [load, project]);
  return [status, load];
}

function FileStatusRow({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const now = useAgo();
  const [status, reload] = useFileStatus(project);
  if (!status) return null;
  const take = () => command('process_file.import', { project_id: project.id, folder: project.repo_path }).then(() => { notify(t.processFile.applied); reload(); }).catch((e: Error) => notify(e.message));
  const write = () => command('process_file.write', { project_id: project.id }).then(() => { notify(t.processFile.written(1)); reload(); }).catch((e: Error) => notify(e.message));
  const differ = status.kept && !status.same;
  return (
    <div className="set-free process-status">
      <Text weight="medium">{headlineOf(t, status)}</Text>
      {statusFacts(t, status, now).map((fact) => <Text key={fact} type="supporting" color="secondary">{fact}</Text>)}
      {(differ || !status.kept) && (
        <span className="process-status-actions">
          {differ && <Button variant="secondary" size="sm" label={t.processFile.takeFile} onClick={() => { void take(); }} />}
          <Button variant={differ ? 'ghost' : 'secondary'} size="sm" label={status.kept ? t.processFile.writeSettings : t.processFile.write} onClick={() => { void write(); }} />
        </span>
      )}
    </div>
  );
}

export function ProcessFile({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [layer, setLayer] = useState(() => layerFolderOf(project));
  const from = layer.trim() ? { layer: layer.trim() } : {};
  const failed = (e: Error) => { notify(e.message); setBusy(false); };
  const show = () => { setBusy(true); setAgreed(false); command<Plan>('process_file.import', { project_id: project.id, ...from, dry: true }).then((next) => { setPlan(next); setBusy(false); }).catch(failed); };
  const shared = plan ? sharedOf(plan) : [];
  const apply = () => {
    setBusy(true);
    command<Plan>('process_file.import', { project_id: project.id, ...from, also: agreed ? shared.map((one) => one.id) : [] }).then(() => { notify(t.processFile.applied); setPlan(null); setBusy(false); }).catch(failed);
  };
  const ready = plan !== null && plan.items.length > 0 && plan.refused === null && (shared.length === 0 || agreed);
  return (
    <SettingGroup mark="process_file" title={t.processFile.title} hint={t.processFile.hint}>
      <FileStatusRow project={project} notify={notify} />
      <SettingRow label={t.processFile.layerLabel} hint={t.processFile.layerHint}><TextInput label={t.processFile.layerLabel} isLabelHidden placeholder={t.processFile.layerPlaceholder} value={layer} onChange={(next) => { setLayer(next); setPlan(null); }} /></SettingRow>
      <SettingRow label={t.processFile.planLabel} hint={t.processFile.planHint}><Button variant="secondary" size="sm" label={t.processFile.plan} isDisabled={busy} onClick={show} /></SettingRow>
      {plan && (
        <div className="set-free process-plan-box">
          <PlanBody plan={plan} />
          {shared.length > 0 && !plan.refused && <CheckboxInput label={t.processFile.agree(shared.map((one) => one.name).join(', '))} value={agreed} onChange={setAgreed} />}
          {plan.items.length > 0 && <div className="row end"><Button variant="primary" label={t.processFile.apply} isDisabled={!ready || busy} onClick={apply} /></div>}
        </div>
      )}
    </SettingGroup>
  );
}
