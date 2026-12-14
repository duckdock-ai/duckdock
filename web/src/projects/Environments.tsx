import { useState } from 'react';
import { useClock } from '../platform/clock';
import { FormCard, FormList } from '../platform/FormList';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, elapsed, type Environment, type Project, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';

const mine = (state: State, projectId: string) => (state.environments ?? []).filter((e) => e.project_id === projectId || e.serves.includes(projectId));

interface MarksProps { state: State; project: Project; notify: (m: string) => void; placement?: 'above' | 'below' }
export function EnvironmentMarks({ state, project, notify, placement = 'below' }: MarksProps) {
  return <>{mine(state, project.id).map((e) => <EnvironmentMark key={e.id} env={e} state={state} project={project} notify={notify} placement={placement} />)}</>;
}

function EnvironmentMark({ env, state, project, notify, placement }: Omit<MarksProps, 'placement'> & { env: Environment; placement: 'above' | 'below' }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const now = useClock(open);
  const fail = (e: Error) => notify(e.message);
  const commit = env.revisions[project.id];
  const busy = env.state === 'updating';
  const card = (
    <div className="run-card">
      <header>
        <Text weight="semibold">{env.name}</Text>
        <span className={`run-state run-${env.state}`}>{t.env.states[env.state]}</span>
      </header>
      {env.url && <a href={env.url} target="_blank" rel="noreferrer">{env.url}</a>}
      <dl>
        {[env.project_id, ...env.serves].map((id) => { const p = state.projects.find((x) => x.id === id); return p ? [<dt key={`n${id}`}>{p.name}</dt>, <dd key={`c${id}`}>{env.revisions[id] ? <code>{env.revisions[id]}</code> : t.env.noCommit}</dd>] : null; })}
        <dt>{t.env.updated}</dt><dd>{env.updated ? t.env.ago(elapsed(env.updated, now, t)) : t.env.never}</dd>
        <dt>{t.env.checked}</dt><dd>{env.checked ? t.env.ago(elapsed(env.checked, now, t)) : t.env.never}</dd>
      </dl>
      {env.detail && <pre>{env.detail}</pre>}
      <div className="row end">
        {env.stop_command && <Button size="sm" variant="ghost" label={t.env.stop} isDisabled={busy} onClick={() => { api(`/environments/${env.id}/stop`, 'POST').catch(fail); }} />}
        <Button size="sm" label={busy ? t.env.states.updating : t.env.refresh} isDisabled={busy} onClick={() => { api(`/environments/${env.id}/refresh`, 'POST').catch(fail); }} />
      </div>
    </div>
  );
  return (
    <Popover content={card} isOpen={open} onOpenChange={setOpen} placement={placement} alignment={placement === 'below' ? 'end' : 'start'}>
      <button type="button" className="run-mark" aria-label={t.env.markAria(env.name, t.env.states[env.state])}>
        <span className={`run-dot run-${env.state}`} aria-hidden="true" />
        <span>{env.name}</span>
        {commit && <code>{commit}</code>}
      </button>
    </Popover>
  );
}

type Draft = Pick<Environment, 'name' | 'dir' | 'refresh_command' | 'status_command' | 'stop_command' | 'url' | 'serves'> & { id?: string };
const EMPTY: Draft = { name: '', dir: '', refresh_command: '', status_command: '', stop_command: '', url: '', serves: [] };

export function EnvironmentSettings({ project, state, notify }: { project: Project; state: State; notify: (m: string) => void }) {
  const t = useT();
  const own = (state.environments ?? []).filter((e) => e.project_id === project.id);
  return (
    <FormList title={t.env.title} hint={t.env.hint} addLabel={t.env.add} blank={(done) => <EnvironmentForm project={project} state={state} from={{ ...EMPTY, name: t.env.firstName }} notify={notify} onDone={done} />}>
      {own.map((e) => <EnvironmentForm key={e.id} project={project} state={state} from={e} notify={notify} />)}
    </FormList>
  );
}

function EnvironmentForm({ project, state, from, notify, onDone }: { project: Project; state: State; from: Draft; notify: (m: string) => void; onDone?: () => void }) {
  const t = useT();
  const [d, setD] = useState<Draft>(from);
  const set = (fields: Partial<Draft>) => setD((now) => ({ ...now, ...fields }));
  const others = state.projects.filter((p) => p.id !== project.id);
  const fail = (e: Error) => notify(e.message);
  const save = () => api(`/projects/${project.id}/environments`, 'POST', d).then(() => { notify(t.env.saved(d.name)); onDone?.(); }).catch(fail);
  const remove = async () => { if (from.id && await ask(t.env.removeConfirm(from.name), t.env.remove)) api(`/environments/${from.id}`, 'DELETE').catch(fail); };
  const dirty = JSON.stringify(d) !== JSON.stringify(from);
  return (
    <FormCard
      name={d.name} onName={(name) => set({ name })} stored={!!from.id} removeLabel={t.env.remove} onRemove={() => { void remove(); }} onCancel={() => onDone?.()}
      canSave={dirty && !!d.name.trim() && !!d.refresh_command.trim()} onSave={() => { void save(); }}
      beside={<TextInput label={t.env.url} description={t.env.urlHint} value={d.url} onChange={(url) => set({ url })} placeholder={t.env.examples.url} />}
    >
      <TextInput label={t.env.refreshCommand} description={t.env.refreshHint} value={d.refresh_command} onChange={(refresh_command) => set({ refresh_command })} placeholder={t.env.examples.refresh} />
      <TextInput label={t.env.statusCommand} description={t.env.statusHint} value={d.status_command} onChange={(status_command) => set({ status_command })} placeholder={t.env.examples.status} />
      <div className="grid2">
        <TextInput label={t.env.stopCommand} value={d.stop_command} onChange={(stop_command) => set({ stop_command })} placeholder={t.env.examples.stop} />
        <TextInput label={t.env.dir} description={t.env.dirHint} value={d.dir} onChange={(dir) => set({ dir })} placeholder={project.repo_path} />
      </div>
      {others.length > 0 && (
        <div className="env-serves">
          <Text type="label" color="secondary">{t.env.serves}</Text>
          {others.map((p) => <Switch key={p.id} label={p.name} value={d.serves.includes(p.id)} onChange={(on) => set({ serves: on ? [...d.serves, p.id] : d.serves.filter((id) => id !== p.id) })} />)}
        </div>
      )}
    </FormCard>
  );
}
