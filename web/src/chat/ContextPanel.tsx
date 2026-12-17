import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { contextMark, type ChatContextShown, type ContextItem } from '../../../server/src/chat/contextItems.shared';
import { outputsOf } from '../../../server/src/chat/outputs.shared';
import type { LeadMode } from '../../../server/src/platform/leadModes.shared';
import { pointMark } from '../platform/AgentPointer';
import { command, type ChatLine, type Project, type State, type Task } from '../platform/api';
import { showFile } from '../platform/FileRef';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { useMemoryList, type ListedPage } from '../platform/memoryList';
import { showPage, showSection, showView } from '../platform/route';
import { ServiceMark } from '../platform/ServiceIcon';
import { showTaskTab } from '../platform/taskTab';
import { useContextShown } from './contextShown';
import { metaOf, projectGoals, StopGoal } from './LeadGoal';
import { PullRefChip, TaskRefChip } from './LiveRefs';

const GOAL_WORD = '/goal ';
const SERVICES_SHOWN = 5;
const OBSOLETE = 'obsolete';
const DONE_STATES = new Set(['review', 'done']);
const REPORT_TAB = 'report';
const PATH_TAIL = 2;
export const tailOf = (path: string) => { const parts = path.split('/').filter(Boolean); return parts.length > PATH_TAIL ? `…/${parts.slice(-PATH_TAIL).join('/')}` : path; };

export function Part({ item, title, count, action, children }: { item: ContextItem; title: string; count?: number | string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="ctx-part" {...pointMark('field', contextMark(item))} aria-label={title}>
      <header className="ctx-head">
        <Text type="supporting" weight="semibold" color="secondary">{title}</Text>
        {count !== undefined && <Text type="supporting" color="secondary" hasTabularNumbers>{count}</Text>}
        <span className="spacer" />
        {action}
      </header>
      {children}
    </section>
  );
}

export function Fact({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="ctx-fact" title={title}>
      <Text type="supporting" color="secondary">{label}</Text>
      <span className="ctx-value">{children}</span>
    </div>
  );
}

function useChatContext(projectId: string): ChatContextShown | null {
  const [shown, setShown] = useState<ChatContextShown | null>(null);
  useEffect(() => {
    let alive = true;
    command<ChatContextShown>('chat.context', { project_id: projectId }).then((got) => { if (alive) setShown(got); }, () => undefined);
    return () => { alive = false; };
  }, [projectId]);
  return shown;
}

interface PanelProps { project: Project; state: State; me: string | null; lines: ChatLine[]; mode: LeadMode | null; tasks: Task[]; onCompose: (text: string) => void; notify: (m: string) => void }

function Environment({ project, state, me, mode, connection, onCompose, notify }: Pick<PanelProps, 'project' | 'state' | 'me' | 'mode' | 'onCompose' | 'notify'> & { connection: string }) {
  const t = useT();
  const words = t.chatContext;
  const [goal] = projectGoals(state, project.id, me);
  return (
    <Part item="environment" title={words.environment}>
      <Fact label={words.project}><Text maxLines={1}>{project.name}</Text></Fact>
      <Fact label={words.folder} title={project.repo_path}><code className="ctx-path">{tailOf(project.repo_path)}</code></Fact>
      <Fact label={words.branch}><code>{project.base_branch}</code></Fact>
      <Fact label={words.model}><Text maxLines={1}>{[state.chat_model || t.agents.modelDefault, connection].filter(Boolean).join(' · ')}</Text></Fact>
      <Fact label={words.mode}><Text>{mode ? t.chat.modes[mode].title : '—'}</Text></Fact>
      <div className="ctx-goal" {...pointMark('field', contextMark('goal'))}>
        {goal ? (
          <>
            <span className="ctx-goal-text"><Text weight="medium" maxLines={2}>{goal.text}</Text><Text type="supporting" color="secondary" hasTabularNumbers>{metaOf(t, goal)}</Text></span>
            <StopGoal goal={goal} notify={notify} />
          </>
        ) : <Button size="sm" variant="ghost" label={words.setGoal} onClick={() => onCompose(GOAL_WORD)} />}
      </div>
    </Part>
  );
}

function Instructions({ shown, onCompose }: { shown: ChatContextShown | null; onCompose: (text: string) => void }) {
  const t = useT();
  const words = t.chatContext;
  const rules = shown?.rules ?? [];
  return (
    <Part item="instructions" title={words.instructions} action={<Button size="sm" variant="ghost" label={words.add} tooltip={words.addHint} onClick={() => onCompose(words.addRule)} />}>
      {rules.map((file) => (
        <button key={file.path} type="button" className="ctx-row" onClick={() => showFile(file.path)}>
          <NavIcon name="memory" /><code className="ctx-path">{file.path}</code><Text type="supporting" color="secondary" hasTabularNumbers>{words.kb(file.kb)}</Text>
        </button>
      ))}
      {shown?.process && (
        <button type="button" className="ctx-row" onClick={() => showFile(shown.process)}>
          <NavIcon name="pipelines" /><code className="ctx-path">{shown.process}</code>{shown.layer && <Text type="supporting" color="secondary" maxLines={1}>{words.layer(shown.layer)}</Text>}
        </button>
      )}
      {shown && !rules.length && !shown.process && <Text type="supporting" color="secondary">{words.noRules}</Text>}
    </Part>
  );
}

function Memory({ projectId, pages }: { projectId: string; pages: ListedPage[] }) {
  const t = useT();
  const words = t.chatContext;
  const plan = pages.find((page) => page.kind === 'plan' && page.status !== OBSOLETE);
  const count = (kind: string) => pages.filter((page) => page.kind === kind && page.status !== OBSOLETE).length;
  const stale = pages.filter((page) => page.status === OBSOLETE).length;
  return (
    <Part item="memory" title={words.memory} action={<Button size="sm" variant="ghost" label={words.open} onClick={() => showView('memory')} />}>
      {plan ? <button type="button" className="ctx-row" onClick={() => showPage(projectId, plan.id)}><NavIcon name="memory" /><Text maxLines={1}>{plan.title}</Text></button> : <Text type="supporting" color="secondary">{words.noPlan}</Text>}
      <div className="ctx-counts">
        <span><b>{count('decision')}</b> {words.decisions}</span>
        <span><b>{count('diagram')}</b> {words.diagrams}</span>
        {stale > 0 && <span className="ctx-stale"><b>{stale}</b> {words.stale}</span>}
      </div>
    </Part>
  );
}

function Connectors({ state }: { state: State }) {
  const t = useT();
  const words = t.chatContext;
  const ok = state.service_connections.filter((one) => one.ok);
  return (
    <Part item="connectors" title={words.connectors}>
      <button type="button" className="ctx-row" onClick={() => showSection('services')}>
        <span className="ctx-marks">{ok.slice(0, SERVICES_SHOWN).map((one) => <ServiceMark key={one.id} icon={one.service} name={one.name} />)}</span>
        <Text>{words.connected(ok.length)}</Text>
      </button>
    </Part>
  );
}

function Outputs({ projectId, lines, tasks, pages }: { projectId: string; lines: ChatLine[]; tasks: Task[]; pages: ListedPage[] }) {
  const t = useT();
  const words = t.chatContext;
  const made = useMemo(() => outputsOf(lines), [lines]);
  const own = made.tasks.flatMap((id) => tasks.filter((task) => task.id === id));
  const pulls = own.flatMap((task) => task.pulls ?? []);
  const written = made.pages.flatMap((id) => pages.filter((page) => page.id === id));
  const reports = own.filter((task) => DONE_STATES.has(task.status));
  const total = own.length + pulls.length + written.length + made.files.length + made.images.length;
  return (
    <Part item="outputs" title={words.outputs} count={total || undefined}>
      {!total && <Text type="supporting" color="secondary">{words.nothingYet}</Text>}
      {own.length > 0 && <div className="ctx-chips">{own.map((task) => <TaskRefChip key={task.id} id={task.id} />)}</div>}
      {pulls.length > 0 && <div className="ctx-chips">{pulls.map((pull) => <PullRefChip key={pull.id} pull={pull} />)}</div>}
      {written.map((page) => <button key={page.id} type="button" className="ctx-row" onClick={() => showPage(projectId, page.id)}><NavIcon name={page.kind === 'diagram' ? 'pipelines' : 'memory'} /><Text maxLines={1}>{page.title}</Text></button>)}
      {made.files.map((file) => <button key={file} type="button" className="ctx-row" onClick={() => showFile(file)}><code className="ctx-path">{file}</code></button>)}
      {reports.map((task) => <button key={task.id} type="button" className="ctx-row" onClick={() => showTaskTab(projectId, task.id, REPORT_TAB)}><NavIcon name="memory" /><Text maxLines={1}>{words.reportOf(task.title)}</Text></button>)}
      {made.images.length > 0 && <div className="ctx-shots">{made.images.map((name) => <a key={name} href={`/api/chat-images/${name}`} target="_blank" rel="noreferrer"><img src={`/api/chat-images/${name}`} alt="" loading="lazy" /></a>)}</div>}
    </Part>
  );
}

export function ContextPanel(props: PanelProps) {
  const t = useT();
  const { open, wide, closePeek } = useContextShown();
  const shown = useChatContext(props.project.id);
  const pages = useMemoryList(props.project.id) ?? [];
  if (!open) return null;
  return (
    <aside className={`ctx-panel${wide ? ' docked' : ' peek'}`} aria-label={t.chatContext.title}>
      {!wide && (
        <header className="ctx-top">
          <Text weight="semibold">{t.chatContext.title}</Text>
          <button type="button" className="icon-btn" aria-label={t.chatContext.close} onClick={closePeek}><NavIcon name="close" /></button>
        </header>
      )}
      <Environment project={props.project} state={props.state} me={props.me} mode={props.mode} connection={shown?.connection ?? ''} onCompose={props.onCompose} notify={props.notify} />
      <Instructions shown={shown} onCompose={props.onCompose} />
      <Memory projectId={props.project.id} pages={pages} />
      <Connectors state={props.state} />
      <Outputs projectId={props.project.id} lines={props.lines} tasks={props.tasks} pages={pages} />
    </aside>
  );
}

export function ContextToggle() {
  const t = useT();
  const { open, toggle } = useContextShown();
  return <button type="button" className="icon-btn tip" aria-pressed={open} aria-label={t.chatContext.toggle} title={t.chatContext.toggle} onClick={toggle}><NavIcon name="openAside" /></button>;
}
