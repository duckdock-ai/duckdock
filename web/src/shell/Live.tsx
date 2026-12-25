import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Blob, lookOf } from '../agents/Blob';
import { Said } from '../platform/Said';
import { PlanList } from '../platform/PlanList';
import { PLAN_EVENT } from '../../../server/src/agents/plan.shared';
import { ChatComposer } from '@astryxdesign/core/Chat';
import { PulseNote, tokensOf, tokensCount, tookText } from '../platform/PulseNote';
import { detailOf, SUBAGENT_EVENT, type CallDetail } from '../platform/callDetail';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { api, elapsed, onTaskEvent, taskRoute, type State, type Task, type TaskEvent } from '../platform/api';
import { useT } from '../platform/i18n';
import { useNow } from '../platform/clock';
import { StatusMark } from '../platform/StatusMark';
import { usePicturesOf } from '../chat/taskPictures';
import { picturesOfCall } from '../../../server/src/tasks/pictures.shared';
import { PictureScope } from '../platform/pictureScope';
import { PictureShots } from '../platform/PictureTiles';
import { McpAppView } from '../platform/McpAppView';
import { shownAppOf } from '../../../server/src/agents/mcpApps.shared';

const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const TICK_MS = 1000;
const STICK_PX = 40;
const PENDING_LAST = 3;
const FEED_LINES = 8;
const FEED_LINE_CHARS = 140;

function CallInput({ detail }: { detail: CallDetail }) {
  const input = detail.input ?? {};
  if (typeof input.command === 'string') return <pre className="live-pre">{input.command}</pre>;
  if (typeof input.old_string === 'string' || typeof input.new_string === 'string') {
    return (
      <pre className="live-pre">
        {input.file_path ? <span className="dim">{String(input.file_path)}{'\n'}</span> : null}
        {String(input.old_string ?? '').split('\n').map((l, i) => <span key={`o${i}`} className="del">- {l}{'\n'}</span>)}
        {String(input.new_string ?? '').split('\n').map((l, i) => <span key={`n${i}`} className="add">+ {l}{'\n'}</span>)}
      </pre>
    );
  }
  const fields = Object.entries(input);
  if (!fields.length) return null;
  return <pre className="live-pre">{fields.map(([k, v]) => `${k}: ${text(v)}`).join('\n')}</pre>;
}

interface LiveEventProps { event: TaskEvent; before: TaskEvent | undefined; recent: boolean; time: (ts: number) => string }
function lastShot(events: TaskEvent[]): { src: string; event: TaskEvent } | null {
  for (const event of events.toReversed()) {
    const src = detailOf(event)?.images?.at(-1);
    if (src !== undefined) return { src, event };
  }
  return null;
}

function LiveCall({ event: e, recent, time }: Omit<LiveEventProps, 'before'>) {
  const t = useT();
  const d = detailOf(e);
  const pending = d !== null && d.ok === undefined && recent;
  const pictures = picturesOfCall(d, e.text, e.task_id, e.ts);
  const app = shownAppOf(d?.app);
  return (
    <>
    <details className={`live-call${d?.ok === false ? ' failed' : ''}`}>
      <summary><span className="live-mark" aria-hidden="true">{d?.ok === false ? '✕' : pending ? '…' : '✓'}</span><code>{e.text.replace(/^mcp__[a-z0-9-]+__/i, '')}</code><span className="live-time">{d?.ms === undefined ? '' : `${tookText(t, d.ms)} · `}{time(e.ts)}</span></summary>
      {d ? (
        <div className="live-call-body">
          <CallInput detail={d} />
          {d.output ? <><Text type="supporting" color="secondary">{t.dispatch.liveOutput}</Text><pre className="live-pre out">{d.output}</pre></> : null}
        </div>
      ) : <div className="live-call-body"><Text type="supporting" color="secondary">{t.dispatch.liveNoDetail}</Text></div>}
    </details>
    {pictures.length > 0 && <div className="live-pictures"><PictureShots files={pictures} /></div>}
    {app && <div className="live-pictures"><McpAppView app={app} name={d?.tool ?? e.text} /></div>}
    </>
  );
}

function LiveEvent({ event: e, before, recent, time }: LiveEventProps) {
  if (e.kind === PLAN_EVENT) return <PlanList text={e.detail ?? ''} />;
  if (e.kind === 'tool') return <LiveCall event={e} recent={recent} time={time} />;
  if (e.kind === 'tool_error' && detailOf(before ?? e)?.ok === false) return null;
  if (e.kind === 'tool_error') return <div className="live-line error"><code>{e.text}</code></div>;
  if (e.kind === 'system' || e.kind === 'guardrail' || e.kind === SUBAGENT_EVENT) return <div className={`live-line ${e.kind}`}>{e.kind === 'guardrail' ? '⛔ ' : ''}{e.text} · {time(e.ts)}</div>;
  return <Said event={e} time={time(e.ts)} />;
}

export function LiveSession({ task, state, onBack, onOpenTask, notify }: { task: Task; state: State; onBack: () => void; onOpenTask: (id: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const now = useNow(TICK_MS);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const { agent, stage } = taskRoute(task, state);
  const running = task.status === 'running';

  useEffect(() => {
    api<TaskEvent[]>(`/tasks/${task.id}/events`).then(setEvents).catch((e) => notify(e.message));
    return onTaskEvent((e) => { if (e.task_id === task.id) setEvents((l) => (l.some((x) => x.id === e.id) ? l.map((x) => (x.id === e.id ? e : x)) : [...l, e])); });
  }, [task.id, notify]);
  useLayoutEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [events]);

  const shot = useMemo(() => lastShot(events), [events]);
  const pictures = usePicturesOf([task], notify);
  const send = (text: string) => {
    const message = text.trim();
    if (message) api(`/tasks/${task.id}/message`, 'POST', { text: message }).catch((e) => notify(e.message));
  };
  const stop = () => { api(`/tasks/${task.id}/stop`, 'POST').catch((e) => notify(e.message)); };
  const time = (ts: number) => new Date(ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <PictureScope value={pictures}>
    <aside className="live" aria-label={t.dispatch.feedAria}>
      <header className="live-head">
        <div className="live-bar">
          <button type="button" className="live-back" onClick={onBack}>← {t.dispatch.feed}</button>
          <span className="spacer" />
          <Button variant="ghost" size="sm" label={t.dispatch.liveOpenTask} onClick={() => onOpenTask(task.id)} />
          {running && <Button variant="ghost" size="sm" label={t.dispatch.liveStop} onClick={stop} />}
        </div>
        <div className="live-title"><StatusMark status={task.status} label={t.status[task.status].title} /><span>{task.title}</span></div>
        <span className="feed-head">
          {agent && <Blob look={lookOf(agent)} size={16} busy={running} saying={task.activity} />}
          <Text type="supporting" color="secondary">
            {[stage?.name, agent?.name, running ? (task.pulse ? '' : elapsed(task.run_started, now, t)) : t.status[task.status].title, tokensOf(task) > 0 ? tokensCount(t, tokensOf(task)) : ''].filter(Boolean).join(' · ')}
          </Text>
          {running && <PulseNote pulse={task.pulse} />}
        </span>
      </header>
      {shot && (
        <a className="live-shot" href={shot.src} target="_blank" rel="noreferrer" title={t.dispatch.liveBrowserOpen}>
          <span className="live-shot-head"><Text type="label">{t.dispatch.liveBrowser}</Text><Text type="supporting" color="secondary" maxLines={1}>{time(shot.event.ts)} · {shot.event.text.replace(/^mcp__[a-z0-9-]+__/i, '')}</Text></span>
          <img src={shot.src} alt={t.dispatch.liveBrowser} />
        </a>
      )}
      <div className="live-stream" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX; }}>
        {!events.length && <Text type="supporting" color="secondary">{t.dispatch.liveNone}</Text>}
        {events.map((e, i) => <LiveEvent key={e.id} event={e} before={events[i - 1]} recent={running && i >= events.length - PENDING_LAST} time={time} />)}
      </div>
      <div className="live-send"><ChatComposer density="compact" onSubmit={send} isStopShown={running} onStop={stop} placeholder={t.dispatch.liveMessage} /></div>
    </aside>
    </PictureScope>
  );
}

const RECENT_SHOWN = 5;
function FeedIdle({ tasks, onWatch, onMine, onBoard }: { tasks: Task[]; onWatch: (id: string) => void; onMine: () => void; onBoard: () => void }) {
  const t = useT();
  const words = t.dispatch;
  const live = tasks.filter((task) => !task.archived && task.kind !== 'epic');
  const queued = live.filter((task) => task.status === 'ready').length;
  const waiting = live.filter((task) => task.waiting).length;
  const recent = live.filter((task) => task.run_started).sort((a, b) => b.updated - a.updated).slice(0, RECENT_SHOWN);
  return (
    <div className="feed-idle">
      <div className="feed-idle-say">
        <Text weight="semibold">{words.idleTitle}</Text>
        <Text type="supporting" color="secondary">{queued ? words.idleQueued(queued) : waiting ? words.idleWaiting(waiting) : words.idleNothing}</Text>
        <div className="row wrap">
          {waiting > 0 && <Button size="sm" variant="primary" label={words.idleToMine(waiting)} onClick={onMine} />}
          <Button size="sm" variant={waiting ? 'ghost' : 'secondary'} label={words.idleToBoard} onClick={onBoard} />
        </div>
      </div>
      {recent.length > 0 && (
        <div className="feed-recent">
          <Text type="label">{words.idleRecent}</Text>
          {recent.map((task) => (
            <button key={task.id} type="button" className="feed-recent-row" onClick={() => onWatch(task.id)}>
              <StatusMark status={task.status} label={t.status[task.status].title} />
              <span className="feed-recent-title">{task.title}</span>
              <small>{[t.status[task.status].title, tokensOf(task) > 0 ? tokensCount(t, tokensOf(task)) : ''].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LiveFeed({ running, tasks, slots, state, onOpen, onMine, onBoard, notify }: { running: Task[]; tasks: Task[]; slots: number; state: State; onOpen: (id: string) => void; onMine: () => void; onBoard: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [watch, setWatch] = useState<string | null>(null);
  const watched = watch ? state.tasks.find((x) => x.id === watch) : undefined;
  const [lines, setLines] = useState<Record<string, TaskEvent[]>>({});
  const ids = running.map((task) => task.id).join(',');

  useEffect(() => {
    for (const id of ids ? ids.split(',') : []) {
      api<TaskEvent[]>(`/tasks/${id}/events`).then((list) => setLines((l) => ({ ...l, [id]: list.slice(-FEED_LINES) }))).catch(() => {});
    }
  }, [ids]);
  useEffect(() => onTaskEvent((e) => setLines((l) => {
    const list = l[e.task_id] ?? [];
    return list.some((x) => x.id === e.id) ? l : { ...l, [e.task_id]: [...list, e].slice(-FEED_LINES) };
  })), []);

  if (watched) return <LiveSession key={watched.id} task={watched} state={state} onBack={() => setWatch(null)} onOpenTask={onOpen} notify={notify} />;
  return (
    <aside className="feed" aria-label={t.dispatch.feedAria}>
      <header><Text weight="semibold">{t.dispatch.feed}</Text><Text color="secondary" hasTabularNumbers>{t.app.slots(running.length, slots)}</Text></header>
      {!running.length && <FeedIdle tasks={tasks} onWatch={setWatch} onMine={onMine} onBoard={onBoard} />}
      {running.map((task) => {
        const { agent, stage } = taskRoute(task, state);
        return (
          <button key={task.id} className="feed-item" onClick={() => setWatch(task.id)}>
            <span className="feed-head">
              <StatusDot variant="warning" isPulsing label={t.common.working} />
              <Text weight="medium" maxLines={1}>{task.title}</Text>
            </span>
            <span className="feed-head">
              {agent && <Blob look={lookOf(agent)} size={16} busy />}
              <Text type="supporting" color="secondary" maxLines={1}>{stage ? `${stage.name} · ` : ''}{agent?.name ?? t.common.agent}</Text>
              <PulseNote pulse={task.pulse} />
            </span>
            <span className="feed-log">
              {(lines[task.id] ?? []).filter((e) => e.kind !== 'system').map((e) => (
                <code key={e.id} className={e.kind}>{e.kind === 'tool' ? '$ ' : e.kind === 'guardrail' ? '⛔ ' : ''}{e.text.replace(/\s+/g, ' ').slice(0, FEED_LINE_CHARS)}</code>
              ))}
            </span>
          </button>
        );
      })}
    </aside>
  );
}
