import { PluginSlot } from '../platform/slots';
import { useClock } from '../platform/clock';
import { useState, type ReactNode } from 'react';
import { Blob, lookOf } from '../agents/Blob';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { api, elapsed, taskRoute, type AgentSpend, type Project, type State, type Task } from '../platform/api';
import { EnvironmentMarks } from '../projects/Environments';
import { ProjectCommands } from './Commands';
import { useT } from '../platform/i18n';
import { compact, tokensOf, tokensCount, tokensDetail } from '../platform/PulseNote';
import { addSpent } from '../../../server/src/shapes/tokens.shared';

const WORKING_BLOB = 36;
export function WorkingDucks({ state, tasks, onOpen }: Pick<StatusLineProps, 'state' | 'tasks' | 'onOpen'>) {
  const t = useT();
  const running = tasks.filter((x) => x.status === 'running').flatMap((task) => { const { stage, agent } = taskRoute(task, state); return agent ? [{ task, stage, agent }] : []; });
  if (!running.length) return null;
  return (
    <div className="working-ducks" aria-label={t.statusLine.working}>
      {running.map(({ task, stage, agent }) => (
        <button type="button" key={task.id} title={task.title} onClick={() => onOpen(task.id)}>
          <Blob look={lookOf(agent)} size={WORKING_BLOB} busy saying={task.activity} />
          <span><b>{agent.name}</b><small>{task.activity || stage?.name || task.title}</small></span>
        </button>
      ))}
    </div>
  );
}

interface StatusLineProps { project: Project; state: State; tasks: Task[]; onOpen: (taskId: string) => void; onCommands: () => void; notify: (m: string) => void; children?: ReactNode }

export function StatusLine({ project, state, tasks, onOpen, onCommands, notify, children }: StatusLineProps) {
  const t = useT();
  const running = tasks.filter((x) => x.status === 'running');
  const all = (state.processes ?? []).filter((p) => p.project_id === project.id);
  const processes = all.filter((p) => p.task_id);
  const started = all.length - processes.length;
  const spend = (state.spend_today ?? []).filter((a) => a.project_id === project.id);
  const now = useClock(running.length > 0 || all.length > 0);
  const titleOf = (id: string | null) => tasks.find((x) => x.id === id)?.title ?? '';
  return (
    <div className="status-line" aria-label={t.statusLine.aria}>
      <Mark label={t.app.slots(running.length, project.slots)} on={running.length > 0}>
        {running.length === 0 && <Text type="supporting" color="secondary">{t.statusLine.noAgents}</Text>}
        {running.map((task) => {
          const { stage, agent } = taskRoute(task, state);
          return (
            <button type="button" key={task.id} className="run-row" onClick={() => onOpen(task.id)}>
              <b>{agent && <Blob look={lookOf(agent)} size={14} busy saying={task.activity} />}{task.title}</b>
              <small>{[stage?.name, agent?.name, elapsed(task.run_started, now, t)].filter(Boolean).join(' · ')}</small>
              {task.activity && <code>{task.activity}</code>}
            </button>
          );
        })}
      </Mark>
      <Mark label={t.commands.mark(started)} on={started > 0}>
        <ProjectCommands project={project} processes={all} now={now} notify={notify} onEdit={onCommands} />
      </Mark>
      {processes.length > 0 && (
        <Mark label={t.statusLine.processes(processes.length)} on>
          {processes.map((p) => (
            <div key={p.id} className="run-row">
              <b>{p.name}{p.url && <> · <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a></>}</b>
              <small>{[titleOf(p.task_id), p.state === 'stopping' ? t.statusLine.stopping : elapsed(p.started, now, t)].filter(Boolean).join(' · ')}</small>
              <code>{p.command}</code>
              <div className="row end">
                {p.task_id && <Button size="sm" variant="ghost" label={t.statusLine.openTask} onClick={() => p.task_id && onOpen(p.task_id)} />}
                {p.state === 'running' && <Button size="sm" label={t.statusLine.stop} onClick={() => { api(`/processes/${p.id}/stop`, 'POST').catch((e: Error) => notify(e.message)); }} />}
              </div>
            </div>
          ))}
        </Mark>
      )}
      <TodaySpend spend={spend} />
      <EnvironmentMarks state={state} project={project} notify={notify} placement="above" />
      <PluginSlot name="status" props={{ project }} />
      {children && <span className="status-end">{children}</span>}
    </div>
  );
}

function Mark({ label, on, children }: { label: string; on: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover content={<div className="run-card">{children}</div>} isOpen={open} onOpenChange={setOpen} placement="above" alignment="start">
      <button type="button" className="run-mark">
        <span className={`run-dot${on ? ' run-updating' : ''}`} aria-hidden="true" />
        <span>{label}</span>
      </button>
    </Popover>
  );
}

const TODAY_WIDTH = 320;
function TodaySpend({ spend }: { spend: AgentSpend[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const all = spend.reduce(addSpent, { tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0, cache_write_hour: 0, weighted: 0 });
  const total = tokensOf(all);
  const rows = [...spend].sort((a, b) => tokensOf(b) - tokensOf(a));
  const card = (
    <div className="breakdown-card">
      <div className="breakdown-head"><b>{t.statusLine.todayTitle}</b><span>{compact(t, total)}</span></div>
      {rows.length ? (
        <>
          <Text type="supporting" color="secondary" hasTabularNumbers>{tokensDetail(t, all)}</Text>
          <div className="breakdown-bar">{rows.map((a, i) => <span key={a.agent_name} className={i === 0 ? 'talk' : ''} style={{ flexGrow: tokensOf(a) }} />)}</div>
          <ul className="breakdown-parts">
            {rows.map((a, i) => (
              <li key={a.agent_name}>
                <i className={i === 0 ? 'talk' : ''} />
                <span>{a.agent_name}</span>
                <small>{t.statusLine.todayRuns(a.runs)}</small>
                <b>{compact(t, tokensOf(a))}</b>
              </li>
            ))}
          </ul>
          <Text type="supporting" color="secondary">{t.statusLine.todayAbout}</Text>
        </>
      ) : <Text type="supporting" color="secondary">{t.statusLine.todayNone}</Text>}
    </div>
  );
  return (
    <Popover content={card} isOpen={open} onOpenChange={setOpen} placement="above" alignment="start" width={TODAY_WIDTH}>
      <button type="button" className="run-mark">
        <span className="run-dot" aria-hidden="true" />
        <span>{t.statusLine.today(tokensCount(t, total), compact(t, all.cache_read))}</span>
      </button>
    </Popover>
  );
}
