import { useTalkOver } from '../platform/talkOver';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { ChatComposer, ChatLayout, ChatMessageList, ChatSystemMessage } from '@astryxdesign/core/Chat';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { PLAN_EVENT } from '../../../server/src/agents/plan.shared';
import { BRIEF_EVENT } from '../../../server/src/flows/stepBrief.shared';
import { useConversation } from '../chat/conversation';
import { QuestionCard } from '../chat/QuestionCard';
import { ThreadLine, threadItems, type ThreadItem } from '../chat/ThreadLines';
import { WorkingLine } from '../chat/Working';
import { picturesOfCall } from '../../../server/src/tasks/pictures.shared';
import { PictureShots } from '../platform/PictureTiles';
import { McpAppView } from '../platform/McpAppView';
import { shownAppOf } from '../../../server/src/agents/mcpApps.shared';
import { api, statusesOf, STATUS_EVENT, type Project, type ProjectStatus, type Task, type TaskEvent } from '../platform/api';
import { detailOf, SUBAGENT_EVENT } from '../platform/callDetail';
import { fieldMark } from '../platform/drafts';
import { useT } from '../platform/i18n';
import { PlanList } from '../platform/PlanList';
import { PulseNote, tookText } from '../platform/PulseNote';
import { newRequestId } from '../platform/requestId';
import { moverName, Said } from '../platform/Said';
import { ShineText } from '../platform/ShineText';
import { useFeedWindow } from '../platform/useFeedWindow';
import { TaskAsks } from './Account';
import { NeedCard } from './NeedCard';
import { Hint, useHint } from '../platform/Hint';
import { StatusLine } from './StatusLine';
import { firstBrief, TaskBrief } from './TaskBrief';
import type { Act } from './taskActions';

const NOTE = 'note';
function ToolLine({ event }: { event: TaskEvent }) {
  const t = useT();
  const detail = detailOf(event);
  const ms = detail?.ms;
  const pictures = picturesOfCall(detail, event.text, event.task_id, event.ts);
  const app = shownAppOf(detail?.app);
  const line = <div className="tool-line"><code>{event.text}</code>{ms === undefined ? null : <Text type="supporting" color="secondary" hasTabularNumbers>{tookText(t, ms)}</Text>}</div>;
  if (!pictures.length && !app) return line;
  return <div className="tool-pictures">{line}<PictureShots files={pictures} />{app && <McpAppView app={app} name={detail?.tool ?? event.text} />}</div>;
}
const noteTarget = (detail: string | null | undefined) => { try { const read: unknown = JSON.parse(detail || '{}'); return typeof read === 'object' && read !== null && 'to' in read && typeof read.to === 'string' ? read.to : ''; } catch { return ''; } };
function Message({ e, statuses, first }: { e: TaskEvent; statuses: ProjectStatus[]; first: boolean }) {
  const t = useT();
  const time = new Date(e.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  if (e.kind === STATUS_EVENT) return <StatusLine event={e} statuses={statuses} time={time} />;
  if (e.kind === PLAN_EVENT) return <PlanList text={e.detail ?? ''} />;
  if (e.kind === BRIEF_EVENT) return <TaskBrief event={e} open={first} />;
  if (e.kind === 'tool') return <ToolLine event={e} />;
  if (e.kind === 'tool_error') return <div className="tool-line error"><code>{e.text}</code></div>;
  if (e.kind === 'guardrail') return <div className="guard-line"><Badge variant="warning" label="Guardrail" /> <Text>{e.text}</Text></div>;
  if (e.kind === NOTE) return <div className="guard-line"><Badge variant="info" label={t.task.noteTo(moverName(t, e.actor), noteTarget(e.detail))} /> <Text>{e.text}</Text></div>;
  if (e.kind === 'system' || e.kind === SUBAGENT_EVENT) return <ChatSystemMessage>{e.text} · {time}</ChatSystemMessage>;
  return <Said event={e} time={time} />;
}

interface TaskFeed { events: TaskEvent[]; loaded: boolean; failed: boolean }
type Entry = { kind: 'event'; ts: number; key: string; e: TaskEvent } | ({ kind: 'lead' } & ThreadItem);
interface Talked { to: 'agent' | 'lead'; conversation_id: string | null }

const entriesOf = (events: TaskEvent[], lead: ThreadItem[]): Entry[] => [
  ...events.map((e): Entry => ({ kind: 'event', ts: e.ts, key: `event:${e.id}`, e })),
  ...lead.map((item): Entry => ({ kind: 'lead', ...item })),
].sort((a, b) => a.ts - b.ts);

function Waiting({ task, notify }: { task: Task; notify: (m: string) => void }) {
  if (!task.waiting) return null;
  return <div className="thread-waits"><NeedCard task={task} startsOpen isOpen={false} notify={notify} /><TaskAsks task={task} notify={notify} /></div>;
}

type Thread = ReturnType<typeof useConversation>;
function useThread(task: Task, project: Project, setDraft: (fill: (draft: string) => string) => void): Thread {
  return useConversation(project.id, null, (taken) => setDraft((draft) => (draft.trim() ? `${draft.trimEnd()}\n${taken.text}` : taken.text)), `/tasks/${task.id}/thread`);
}

interface ComposerProps { task: Task; thread: Thread; value: string; onChange: (text: string) => void; onSend: (text: string) => void; act: Act; onStop: () => void; onStopLead: () => void }
function ThreadComposer({ task, thread, value, onChange, onSend, act, onStop, onStopLead }: ComposerProps) {
  const t = useT();
  const running = task.status === 'running';
  const waiting = running && task.steers ? task.pending_input.trim() : '';
  const [talking, talked] = useTalkOver(task.id);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (talking) box.current?.querySelector<HTMLElement>('textarea, [contenteditable="true"]')?.focus(); }, [talking]);
  return (
    <div ref={box} {...fieldMark('text')}><ChatComposer
      density="compact"
      onSubmit={(text) => { onSend(text); talked(); }}
      value={value}
      onChange={onChange}
      isStopShown={running || thread.busy}
      onStop={running ? onStop : onStopLead}
      placeholder={running ? t.task.placeholderRunning : talking ? t.task.placeholderTalkOver : t.task.placeholderLead}
      drawer={waiting ? (
        <div className="task-waiting">
          <Text type="supporting" color="secondary">{task.steered ? t.task.steeredInput : t.task.waitingInput}</Text>
          <span className="task-waiting-text" title={waiting}>{waiting}</span>
          {!task.steered && <Button size="sm" variant="secondary" label={t.task.sendNow} onClick={() => act(api(`/tasks/${task.id}/steer`, 'POST'))} />}
        </div>
      ) : undefined}
    /></div>
  );
}

function AgentWorking({ task }: { task: Task }) {
  const t = useT();
  if (task.status !== 'running') return null;
  return (
    <div className="tool-line working">
      <StatusDot variant="warning" isPulsing label={t.common.working} />
      <ShineText text={task.activity || t.common.workingNow} />
      <PulseNote pulse={task.pulse} />
    </div>
  );
}

function LeadAsks({ thread, projectId, notify }: { thread: Thread; projectId: string; notify: (m: string) => void }) {
  const { question } = thread;
  if (!question) return thread.busy ? <WorkingLine live={thread.live} lines={thread.lines} /> : null;
  const said = (path: string, more: object) => { api(`/projects/${projectId}/chat/${path}`, 'POST', { project_id: projectId, conversation_id: thread.conversation, id: question.id, ...more }).catch((e: Error) => notify(e.message)); };
  return <QuestionCard key={question.id} question={question} onAnswer={(answers) => said('answer', { answers })} onDismiss={() => said('dismiss', {})} />;
}

interface Props { task: Task; project: Project; feed: TaskFeed; typed: string | undefined; act: Act; onStop: () => void; notify: (m: string) => void }
export function TaskThread({ task, project, feed, typed, act, onStop, notify }: Props) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const thread = useThread(task, project, setDraft);
  const lead = threadItems(thread.lines);
  const entries = useFeedWindow(entriesOf(feed.events, lead));
  const asked = thread.lines.findLast((line) => line.role === 'user')?.id ?? 0;
  const answering = thread.busy ? lead.findLast((entry) => entry.item.kind === 'answer' && entry.item.id > asked)?.key : undefined;
  const brief = firstBrief(feed.events)?.id;
  const send = (text: string) => {
    const body = text.trim();
    if (!body) return;
    setDraft('');
    act(api<Talked>(`/tasks/${task.id}/talk`, 'POST', { text: body, request_id: newRequestId() })
      .then((talked) => { if (talked.conversation_id && talked.conversation_id !== thread.conversation) thread.reload(); })
      .catch((e: Error) => { setDraft(body); throw e; }));
  };
  const stopLead = () => { api(`/projects/${project.id}/chat/stop`, 'POST', { project_id: project.id, conversation_id: thread.conversation }).catch((e: Error) => notify(e.message)); };
  const hint = useHint('thread');
  const quiet = feed.loaded && !feed.events.length && !lead.length && task.status !== 'running';
  return (
    <div className="chat">
      <ChatLayout density="compact" composer={<>{hint.shown && <Hint id="thread" onDismiss={hint.dismiss} />}<ThreadComposer task={task} thread={thread} value={typed ?? draft} onChange={setDraft} onSend={send} act={act} onStop={onStop} onStopLead={stopLead} /></>}>
        <ChatMessageList density="compact" align="top" isStreaming={thread.busy}>
          {entries.top}
          {entries.shown.map((entry) => (entry.kind === 'event'
            ? <Message key={entry.key} e={entry.e} statuses={statusesOf(project)} first={entry.e.id === brief} />
            : <ThreadLine key={entry.key} item={entry.item} running={entry.key === answering} live={entry.key === answering ? thread.live.parts : []} root={project.repo_path} />))}
          <LeadAsks thread={thread} projectId={project.id} notify={notify} />
          <AgentWorking task={task} />
          <Waiting task={task} notify={notify} />
          {quiet && <ChatSystemMessage>{t.task.emptyChat}</ChatSystemMessage>}
          {feed.failed && <ChatSystemMessage>{t.task.feedFailed}</ChatSystemMessage>}
        </ChatMessageList>
      </ChatLayout>
    </div>
  );
}
