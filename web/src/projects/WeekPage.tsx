import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { Reason, Stuck, Week } from '../../../server/src/notify/report.shared';
import { api, type Project } from '../platform/api';
import { HBars, runKindName } from '../platform/Bars';
import { useT, type Dict } from '../platform/i18n';
import { compact } from '../platform/PulseNote';
import { StatTile } from '../platform/StatTile';
import { HOUR_MS, PERCENT } from '../platform/units';
import { DayChart } from './WeekChart';
import { TitledPart } from '../platform/TitledPart';
import { SettingGroup } from '../platform/SettingRows';
import { ScoreGroupRows, ScoreSumRows } from '../platform/ScoreRows';

const MAX_WEEKS_BACK = 12;
const HOURS_IN_DAY = 24;
const LISTED = 12;

interface Props { project: Project; onOpenTask: (id: string) => void; notify: (m: string) => void }

export function WeekPage({ project, onOpenTask, notify }: Props) {
  const t = useT();
  const [back, setBack] = useState(0);
  const [week, setWeek] = useState<{ back: number; week: Week } | null>(null);
  useEffect(() => {
    let live = true;
    api<Week>(`/projects/${project.id}/week?weeks_ago=${back}`).then((got) => { if (live) setWeek({ back, week: got }); }).catch((e: Error) => notify(e.message));
    return () => { live = false; };
  }, [project.id, back, notify]);
  const shown = week?.back === back ? week.week : null;
  return (
    <main className="week-page">
      <header className="week-top">
        <span className="week-title">
          <Text size="xl" weight="semibold">{t.week.title}</Text>
          {shown && <Text color="secondary">{rangeOf(t, shown)}</Text>}
        </span>
        <span className="spacer" />
        <Button size="sm" variant="ghost" label={t.week.earlier} isDisabled={back >= MAX_WEEKS_BACK} onClick={() => setBack(back + 1)} />
        <Button size="sm" variant="ghost" label={t.week.later} isDisabled={back === 0} onClick={() => setBack(back - 1)} />
      </header>
      {shown && <WeekBody week={shown} onOpenTask={onOpenTask} />}
    </main>
  );
}

const dayLabel = (t: Dict, day: number) => new Date(day).toLocaleDateString(t.time.locale, { weekday: 'short' });
const dateOf = (t: Dict, at: number) => new Date(at).toLocaleDateString(t.time.locale, { day: 'numeric', month: 'short' });
const rangeOf = (t: Dict, week: Week) => `${dateOf(t, week.since)} — ${dateOf(t, week.until - 1)}`;
const hoursText = (t: Dict, hours: number | null) => (hours === null ? '—' : hours < HOURS_IN_DAY ? t.week.hours(Math.max(1, Math.round(hours))) : t.week.days(Math.round((hours / HOURS_IN_DAY) * DECIMAL) / DECIMAL));
const stateName = (t: Dict, state: string) => Object.entries(t.improve.states).find(([key]) => key === state)?.[1] ?? state;
const DECIMAL = 10;
const shareOf = (part: number, of: number) => (of ? Math.round((part / of) * PERCENT) : null);

function WeekBody({ week, onOpenTask }: { week: Week; onOpenTask: (id: string) => void }) {
  const t = useT();
  const words = t.week;
  const worked = week.done || week.stuck || week.tokens || week.returned;
  if (!worked) return <section className="week-empty"><Text color="secondary">{words.empty}</Text></section>;
  const labels = week.days.map((d) => dayLabel(t, d.day));
  const returnShare = shareOf(week.returned, week.reviewed);
  const freeShare = shareOf(week.hands_free, week.done);
  return (
    <>
      <div className="stat-row">
        <StatTile label={words.done} value={week.done} change={{ now: week.done, before: week.done_before, better: 'more' }} against={words.vs} />
        <StatTile label={words.stuck} value={week.stuck} change={{ now: week.stuck, before: week.stuck_before, better: 'less' }} against={words.vs} />
        <StatTile label={words.lead} value={hoursText(t, week.lead_hours)} sub={words.median} change={week.lead_hours === null ? undefined : { now: week.lead_hours, before: week.lead_hours_before, better: 'less' }} against={words.vs} />
        <StatTile label={words.handsFree} value={freeShare === null ? '—' : `${freeShare}%`} sub={words.of(week.hands_free, week.done)} change={{ now: week.hands_free, before: week.hands_free_before, better: 'more' }} against={words.vs} />
        <StatTile label={words.returns} value={returnShare === null ? '—' : `${returnShare}%`} sub={words.of(week.returned, week.reviewed)} change={{ now: week.returned, before: week.returned_before, better: 'less' }} against={words.vs} />
      </div>
      <div className="week-grid">
        <Panel title={words.byDay} hint={words.byDayHint}>
          <DayChart whole title={words.byDay} labels={labels} format={(n) => String(Math.round(n))} series={[{ key: 'done', label: words.done, tone: 'done', values: week.days.map((d) => d.done) }, { key: 'stuck', label: words.stuck, tone: 'stuck', values: week.days.map((d) => d.stuck) }]} />
        </Panel>
        <Panel title={words.tokensByDay} hint={words.tokensTotal(compact(t, week.tokens), compact(t, week.tokens_before), compact(t, week.cached))}>
          <DayChart title={words.tokensByDay} labels={labels} format={(n) => compact(t, n)} series={[{ key: 'tokens', label: words.tokens, tone: 'tokens', values: week.days.map((d) => d.tokens) }]} />
        </Panel>
        <Panel title={words.byRole} hint={words.barsHint}>
          {week.by_role.length ? <HBars label={words.byRole} format={(n) => compact(t, n)} rows={week.by_role.map((r) => ({ key: r.name, label: runKindName(t, r.name), value: r.tokens, before: r.before }))} /> : <Text color="secondary">{words.none}</Text>}
        </Panel>
        <Panel title={words.byStep} hint={words.barsHint}>
          {week.by_step.length ? <HBars label={words.byStep} format={(n) => compact(t, n)} rows={week.by_step.slice(0, LISTED).map((r) => ({ key: r.name, label: r.name, value: r.tokens, before: r.before }))} /> : <Text color="secondary">{words.noSteps}</Text>}
        </Panel>
      </div>
      <WeekScore week={week} />
      <Reasons reasons={week.reasons} onOpenTask={onOpenTask} />
      <div className="week-grid">
        <Finished week={week} onOpenTask={onOpenTask} />
        <StuckList stuck={week.stuck_tasks} onOpenTask={onOpenTask} />
        <Learned week={week} onOpenTask={onOpenTask} />
        <Improvements week={week} />
      </div>
    </>
  );
}

function WeekScore({ week }: { week: Week }) {
  const t = useT();
  if (!week.score.tasks) return null;
  return (
    <Panel title={t.score.title} hint={t.score.hint}>
      <div className="week-score">
        <SettingGroup><ScoreSumRows sum={week.score} /></SettingGroup>
        <ScoreGroupRows title={t.score.byAgent} groups={week.score_by.agents} />
        <ScoreGroupRows title={t.score.byPipeline} groups={week.score_by.pipelines} unnamed={t.score.noPipeline} />
        <ScoreGroupRows title={t.score.byModel} groups={week.score_by.models} />
      </div>
    </Panel>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <TitledPart className="week-panel" title={title} {...(hint ? { hint } : {})}>{children}</TitledPart>;
}

function Reasons({ reasons, onOpenTask }: { reasons: Reason[]; onOpenTask: (id: string) => void }) {
  const t = useT();
  const words = t.week;
  return (
    <Panel title={words.reasons} hint={reasons.length ? words.reasonsHint : undefined}>
      {!reasons.length && <Text color="secondary">{words.reasonsNone}</Text>}
      <ol className="week-reasons">
        {reasons.map((r) => (
          <li key={`${r.by}:${r.reason}`}>
            <span className="week-reason-count"><Text weight="semibold" hasTabularNumbers>{r.count}</Text></span>
            <span className="week-reason-text">
              <Text>{r.reason || words.noReason}</Text>
              {r.by && <Text type="supporting" color="secondary">{words.returnedBy(r.by)}</Text>}
              <span className="improve-tasks">{r.tasks.map((task) => <button key={task.id} type="button" className="improve-task" title={task.title} onClick={() => onOpenTask(task.id)}>{task.title}</button>)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function TaskRows({ rows, onOpenTask }: { rows: { id: string; title: string; tail: string; key: string; badge?: string }[]; onOpenTask: (id: string) => void }) {
  return (
    <ul className="week-rows">
      {rows.map((r) => (
        <li key={r.key}>
          <button type="button" onClick={() => onOpenTask(r.id)}>
            <span className="week-row-text"><Text maxLines={1}>{r.title}</Text>{r.tail && <Text type="supporting" color="secondary" maxLines={2}>{r.tail}</Text>}</span>
            {r.badge && <Badge variant="neutral" label={r.badge} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Finished({ week, onOpenTask }: { week: Week; onOpenTask: (id: string) => void }) {
  const t = useT();
  const rows = week.finished.slice(0, LISTED).map((f) => ({ key: f.id, id: f.id, title: f.title, tail: `${dateOf(t, f.at)} · ${hoursText(t, (f.at - f.created) / HOUR_MS)}`, ...(f.merged ? { badge: t.digest.merged } : {}) }));
  return <Panel title={t.week.finished}>{rows.length ? <TaskRows rows={rows} onOpenTask={onOpenTask} /> : <Text color="secondary">{t.week.none}</Text>}</Panel>;
}

function StuckList({ stuck, onOpenTask }: { stuck: Stuck[]; onOpenTask: (id: string) => void }) {
  const t = useT();
  const rows = stuck.slice(0, LISTED).map((s, i) => ({ key: `${s.id}:${i}`, id: s.id, title: s.title, tail: s.why ? `${t.digest.how[s.how]}: ${s.why}` : t.digest.how[s.how] }));
  return <Panel title={t.week.stuckTitle}>{rows.length ? <TaskRows rows={rows} onOpenTask={onOpenTask} /> : <Text color="secondary">{t.week.stuckNone}</Text>}</Panel>;
}

function Learned({ week, onOpenTask }: { week: Week; onOpenTask: (id: string) => void }) {
  const t = useT();
  const words = t.week;
  const project = week.project_id;
  return (
    <Panel title={words.learned} hint={words.learnedCount(week.lessons.length, week.decisions.length)}>
      {!week.lessons.length && !week.decisions.length && <Text color="secondary">{words.learnedNone}</Text>}
      <ul className="week-rows">
        {week.lessons.slice(0, LISTED).map((l, i) => (
          <li key={`${l.skill}:${i}`}>
            <button type="button" disabled={!l.task_id} onClick={() => l.task_id && onOpenTask(l.task_id)}>
              <span className="week-row-text"><Text maxLines={1}>{l.skill}</Text><Text type="supporting" color="secondary" maxLines={1}>{l.why}</Text></span>
              <Badge variant="neutral" label={words.lessonOp(l.op)} />
            </button>
          </li>
        ))}
        {week.decisions.slice(0, LISTED).map((d) => (
          <li key={d.id}>
            <a href={`/p/${project}/memory?page=${d.id}`}>
              <span className="week-row-text"><Text maxLines={1}>{d.title}</Text><Text type="supporting" color="secondary">{dateOf(t, d.created)}</Text></span>
              <Badge variant="neutral" label={words.decision} />
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Improvements({ week }: { week: Week }) {
  const t = useT();
  const words = t.week;
  return (
    <Panel title={words.improvements} hint={words.improvementsCount(week.proposed, week.accepted)}>
      {!week.improvements.length && <Text color="secondary">{words.improvementsNone}</Text>}
      <ul className="week-rows">
        {week.improvements.slice(0, LISTED).map((i) => (
          <li key={i.id}>
            <span className="week-row-static">
              <span className="week-row-text"><Text maxLines={2}>{i.title}</Text></span>
              <Badge variant={i.status === 'accepted' ? 'green' : i.status === 'open' ? 'blue' : 'neutral'} label={stateName(t, i.status)} />
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
