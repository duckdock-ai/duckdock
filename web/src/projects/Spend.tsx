import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { weightedSpent, tokensCount, tokensDetail, tokensText, weightedCount } from '../platform/PulseNote';
import { addSpent } from '../../../server/src/shapes/tokens.shared';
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
interface KindSpend { kind: Kind; tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; weighted: number; runs: number }
interface ProjectSpend { today: KindSpend[]; week: KindSpend[]; task_budget_tokens: number; daily_budget_tokens: number; weekly_budget_tokens: number }

const NONE = { tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0 };
const total = (rows: KindSpend[]) => rows.reduce(addSpent, NONE);
const of = (rows: KindSpend[], kind: Kind) => rows.find((one) => one.kind === kind) ?? NONE;

export function SpendSettings({ project, spentToday, notify }: { project: Project; spentToday: number; notify: (m: string) => void }) {
  const t = useT();
  const words = t.spend;
  const [spend, setSpend] = useState<ProjectSpend | null>(null);
  const [perTask, setPerTask] = useState(project.task_budget_tokens ?? NO_LIMIT);
  const [perDay, setPerDay] = useState(project.daily_budget_tokens ?? NO_LIMIT);
  const [perWeek, setPerWeek] = useState(project.weekly_budget_tokens ?? NO_LIMIT);
  useEffect(() => { api<ProjectSpend>(`/projects/${project.id}/spend`).then(setSpend).catch(() => setSpend(null)); }, [project.id, spentToday]);
  const same = perTask === (project.task_budget_tokens ?? NO_LIMIT) && perDay === (project.daily_budget_tokens ?? NO_LIMIT) && perWeek === (project.weekly_budget_tokens ?? NO_LIMIT);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { task_budget_tokens: perTask, daily_budget_tokens: perDay, weekly_budget_tokens: perWeek }).then(() => notify(words.saved)).catch((e: Error) => notify(e.message));
  const shown = spend ? KINDS.filter((kind) => weightedSpent(of(spend.week, kind)) > 0) : [];
  return (
    <SettingGroup title={words.title} hint={words.hint}>
      <div className="set-free spend">
      {spend && shown.length > 0 ? (
        <table>
          <thead><tr><th /><th>{words.today}</th><th>{words.week}</th></tr></thead>
          <tbody>
            {shown.map((kind) => <tr key={kind}><td>{words.kinds[kind]}</td><SpendCell spent={of(spend.today, kind)} /><SpendCell spent={of(spend.week, kind)} /></tr>)}
            <tr className="spend-total"><td>{words.total}</td><SpendCell spent={total(spend.today)} whole /><SpendCell spent={total(spend.week)} whole /></tr>
          </tbody>
        </table>
      ) : <Text type="supporting" color="secondary">{words.none}</Text>}
      </div>
      <SettingRow label={words.taskLimit} hint={words.taskLimitHint}><NumberInput label={words.taskLimit} isLabelHidden value={perTask} onChange={(v) => setPerTask(v ?? NO_LIMIT)} min={NO_LIMIT} /></SettingRow>
      <SettingRow label={words.dayLimit} hint={words.dayLimitHint}><NumberInput label={words.dayLimit} isLabelHidden value={perDay} onChange={(v) => setPerDay(v ?? NO_LIMIT)} min={NO_LIMIT} /></SettingRow>
      <SettingRow label={words.weekLimit} hint={words.weekLimitHint}><NumberInput label={words.weekLimit} isLabelHidden value={perWeek} onChange={(v) => setPerWeek(v ?? NO_LIMIT)} min={NO_LIMIT} /></SettingRow>
      <div className="set-free row end"><Button variant="secondary" size="sm" label={t.common.save} isDisabled={same} onClick={() => { void save(); }} /></div>
    </SettingGroup>
  );
}

function SpendCell({ spent, whole = false }: { spent: KindSpend | typeof NONE; whole?: boolean }) {
  const t = useT();
  return <td title={tokensDetail(t, spent)}>{whole ? tokensText(t, spent) || tokensCount(t, 0) : weightedCount(t, weightedSpent(spent))}</td>;
}

export function TaskSpend({ task }: { task: Task }) {
  const t = useT();
  const [kinds, setKinds] = useState<KindSpend[]>([]);
  useEffect(() => { api<{ kinds: KindSpend[] }>(`/tasks/${task.id}/spend`).then((got) => setKinds(got.kinds)).catch(() => setKinds([])); }, [task.id, task.tokens_in, task.tokens_out, task.status]);
  const spent = kinds.filter((row) => weightedSpent(row) > 0);
  if (spent.length < KINDS_WORTH_SPLITTING) return null;
  return <Text type="supporting" color="secondary" hasTabularNumbers>{spent.map((row) => `${t.spend.kinds[row.kind]} ${weightedCount(t, weightedSpent(row))}`).join(' · ')}</Text>;
}
