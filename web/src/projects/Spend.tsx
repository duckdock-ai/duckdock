import { spentOf, tokensCount } from '../platform/PulseNote';
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Text } from '@astryxdesign/core/Text';
import { api, type Project, type Task } from '../platform/api';
import { useT } from '../platform/i18n';

const NO_LIMIT = 0;
const KINDS_WORTH_SPLITTING = 2;
const KINDS = ['work', 'review', 'doubt', 'learning', 'lead', 'memory'] as const;
type Kind = typeof KINDS[number];
interface KindSpend { kind: Kind; tokens_in: number; tokens_out: number; runs: number }
interface ProjectSpend { today: KindSpend[]; week: KindSpend[]; task_budget_tokens: number; daily_budget_tokens: number }

const total = (rows: KindSpend[]) => rows.reduce((sum, row) => sum + spentOf(row), 0);
const of = (rows: KindSpend[], kind: Kind) => { const row = rows.find((one) => one.kind === kind); return row ? spentOf(row) : 0; };

export function SpendSettings({ project, spentToday, notify }: { project: Project; spentToday: number; notify: (m: string) => void }) {
  const t = useT();
  const words = t.spend;
  const [spend, setSpend] = useState<ProjectSpend | null>(null);
  const [perTask, setPerTask] = useState(project.task_budget_tokens ?? NO_LIMIT);
  const [perDay, setPerDay] = useState(project.daily_budget_tokens ?? NO_LIMIT);
  useEffect(() => { api<ProjectSpend>(`/projects/${project.id}/spend`).then(setSpend).catch(() => setSpend(null)); }, [project.id, spentToday]);
  const same = perTask === (project.task_budget_tokens ?? NO_LIMIT) && perDay === (project.daily_budget_tokens ?? NO_LIMIT);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { task_budget_tokens: perTask, daily_budget_tokens: perDay }).then(() => notify(words.saved)).catch((e: Error) => notify(e.message));
  const shown = spend ? KINDS.filter((kind) => of(spend.week, kind) > 0) : [];
  return (
    <div className="transfer spend">
      <Text type="label">{words.title}</Text>
      <Text type="supporting" color="secondary">{words.hint}</Text>
      {spend && shown.length > 0 ? (
        <table>
          <thead><tr><th /><th>{words.today}</th><th>{words.week}</th></tr></thead>
          <tbody>
            {shown.map((kind) => <tr key={kind}><td>{words.kinds[kind]}</td><td>{tokensCount(t, of(spend.today, kind))}</td><td>{tokensCount(t, of(spend.week, kind))}</td></tr>)}
            <tr className="spend-total"><td>{words.total}</td><td>{tokensCount(t, total(spend.today))}</td><td>{tokensCount(t, total(spend.week))}</td></tr>
          </tbody>
        </table>
      ) : <Text type="supporting" color="secondary">{words.none}</Text>}
      <div className="grid2">
        <NumberInput label={words.taskLimit} description={words.taskLimitHint} value={perTask} onChange={(v) => setPerTask(v ?? NO_LIMIT)} min={NO_LIMIT} />
        <NumberInput label={words.dayLimit} description={words.dayLimitHint} value={perDay} onChange={(v) => setPerDay(v ?? NO_LIMIT)} min={NO_LIMIT} />
      </div>
      <div className="row"><Button variant="secondary" size="sm" label={t.common.save} isDisabled={same} onClick={() => { void save(); }} /></div>
    </div>
  );
}

export function TaskSpend({ task }: { task: Task }) {
  const t = useT();
  const [kinds, setKinds] = useState<KindSpend[]>([]);
  useEffect(() => { api<{ kinds: KindSpend[] }>(`/tasks/${task.id}/spend`).then((got) => setKinds(got.kinds)).catch(() => setKinds([])); }, [task.id, task.tokens_in, task.tokens_out, task.status]);
  const spent = kinds.filter((row) => spentOf(row) > 0);
  if (spent.length < KINDS_WORTH_SPLITTING) return null;
  return <Text type="supporting" color="secondary" hasTabularNumbers>{spent.map((row) => `${t.spend.kinds[row.kind]} ${tokensCount(t, spentOf(row))}`).join(' · ')}</Text>;
}
