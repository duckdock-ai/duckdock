import { addSettingsPart } from '../platform/settingsParts';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, statusesOf, type Project, type State, type Task } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { Pick } from '../platform/Pick';
import { showTask } from '../platform/route';
import { TaskLinks } from './TaskLinks';

export interface ReleaseRule { from: string; pipeline_id: string; to: string }
const NO_RULE: ReleaseRule = { from: '', pipeline_id: '', to: '' };
const WAITS = ['review', 'done'];

export function releaseRule(project: Pick<Project, 'release'> | undefined): ReleaseRule {
  try {
    const read: unknown = JSON.parse(project?.release || '{}');
    if (typeof read !== 'object' || read === null) return NO_RULE;
    const { from, pipeline_id, to } = read as Partial<ReleaseRule>;
    return typeof from === 'string' && typeof pipeline_id === 'string' && typeof to === 'string' ? { from, pipeline_id, to } : NO_RULE;
  } catch { return NO_RULE; }
}

export const heldBy = (release: Task, tasks: Task[]) => tasks.filter((x) => x.release_id === release.id);
const canBeHeld = (task: Task, tasks: Task[]) => task.kind !== 'story' && !task.archived && !task.release_id && WAITS.includes(task.status) && !tasks.some((x) => x.release_id === task.id);

export function waitingForRelease(project: Project, tasks: Task[]): Task[] {
  const rule = releaseRule(project);
  if (!rule.pipeline_id) return [];
  return tasks.filter((x) => x.project_id === project.id && x.status_id === rule.from && canBeHeld(x, tasks));
}

function selectedForRelease(project: Project | undefined, picked: Task[], tasks: Task[]): Task[] {
  if (!project || !releaseRule(project).pipeline_id) return [];
  return picked.every((x) => x.project_id === project.id && canBeHeld(x, tasks)) ? picked : [];
}

const NAMED_TITLES = 5;
const listed = (titles: string[], more: (n: number) => string) => (titles.length > NAMED_TITLES ? [...titles.slice(0, NAMED_TITLES), more(titles.length - NAMED_TITLES)] : titles);

export function useRelease(project: Project, notify: (m: string) => void) {
  const t = useT();
  return async (tasks: Task[], named: boolean) => {
    if (!await ask(t.release.confirm(tasks.length, listed(tasks.map((x) => x.title), t.release.more)), t.release.go)) return;
    api<{ output: Task }>('/commands/release.create', 'POST', { project_id: project.id, ...(named ? { task_ids: tasks.map((x) => x.id) } : {}) })
      .then((made) => showTask(project.id, made.output.id))
      .catch((e: Error) => notify(e.message));
  };
}

export function ReleaseButton({ project, tasks, notify }: { project: Project; tasks: Task[]; notify: (m: string) => void }) {
  const t = useT();
  const release = useRelease(project, notify);
  const waiting = waitingForRelease(project, tasks);
  if (!waiting.length) return null;
  return <Button size="sm" variant="secondary" label={t.release.make(waiting.length)} onClick={() => { void release(waiting, false); }} />;
}

export function ReleaseSelected({ picked, state, notify }: { picked: Task[]; state: State; notify: (m: string) => void }) {
  const project = state.projects.find((p) => p.id === picked[0]?.project_id);
  const chosen = selectedForRelease(project, picked, state.tasks);
  if (!project || !chosen.length) return null;
  return <SelectedButton project={project} tasks={chosen} notify={notify} />;
}

function SelectedButton({ project, tasks, notify }: { project: Project; tasks: Task[]; notify: (m: string) => void }) {
  const t = useT();
  const release = useRelease(project, notify);
  return <Button size="sm" label={t.release.make(tasks.length)} onClick={() => { void release(tasks, true); }} />;
}

export function ReleaseTasks({ release, tasks }: { release: Task; tasks: Task[] }) {
  return <div className="criteria"><TaskLinks tasks={heldBy(release, tasks)} /></div>;
}

export function ReleaseSettings({ project, state, notify }: { project: Project; state: State; notify: (m: string) => void }) {
  const t = useT();
  const stored = releaseRule(project);
  const [rule, setRule] = useState<ReleaseRule>(stored);
  const statuses = statusesOf(project);
  const named = (states: string[]) => [{ value: '', label: t.release.pick }, ...statuses.filter((s) => states.includes(s.state)).map((s) => ({ value: s.id, label: s.name }))];
  const whole = !rule.pipeline_id || (!!rule.from && !!rule.to && rule.from !== rule.to);
  const save = () => api('/commands/project.release', 'POST', { project_id: project.id, ...rule }).then(() => notify(t.release.saved)).catch((e: Error) => notify(e.message));
  return (
    <div className="transfer">
      <Text type="label">{t.release.title}</Text>
      <Text type="supporting" color="secondary">{t.release.hint}</Text>
      <div className="release-rule">
        <div><span>{t.release.pipeline}</span><Pick label={t.release.pipeline} value={rule.pipeline_id} options={[{ value: '', label: t.release.off }, ...state.pipelines.map((p) => ({ value: p.id, label: p.name }))]} onChange={(pipeline_id) => setRule({ ...rule, pipeline_id })} /></div>
        <div><span>{t.release.from}</span><Pick label={t.release.from} value={rule.from} options={named(WAITS)} onChange={(from) => setRule({ ...rule, from })} /></div>
        <div><span>{t.release.to}</span><Pick label={t.release.to} value={rule.to} options={named(['done'])} onChange={(to) => setRule({ ...rule, to })} /></div>
      </div>
      <div className="row">
        <Button variant="secondary" size="sm" label={t.common.save} isDisabled={!whole || JSON.stringify(rule) === JSON.stringify(stored)} onClick={() => { void save(); }} />
      </div>
    </div>
  );
}

addSettingsPart({ id: 'release', section: 'automation', component: ReleaseSettings });
