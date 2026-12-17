import type { ProjectState, RunningTask } from '../../../server/src/notify/projectState.shared.js';
import { cut, elapsed } from './status.js';
import type { w } from './words.js';

export type WorkWords = ReturnType<typeof w>['work'];
export interface PanelPaint { strong: (t: string) => string; muted: (t: string) => string; run: (t: string) => string; wait: (t: string) => string; stuck: (t: string) => string }
export interface Row { text: string; task: string | null }
export interface Room { width: number; rows: number }

const INDENT = '  ';
const SEPARATOR = ' · ';
const GAP = '  ';
const MARK = { run: '◐', wait: '⚑', stuck: '✗', next: '○', agent: '●', mode: '⏵' };
const NEXT_ORDER = ['ready', 'backlog'];

type Brief = ProjectState['loose'][number];
export const waitWord = (words: WorkWords, kind: string | null): string => Object.entries(words.waits).find(([name]) => name === kind)?.[1] ?? '';

interface Item { id: string; mark: string; title: string; detail: string[]; markPaint: (t: string) => string; titlePaint?: (t: string) => string }

function rowOf(item: Item, width: number, paint: PanelPaint): Row {
  const tail = item.detail.filter(Boolean).join(SEPARATOR);
  const text = cut(`${INDENT}${item.mark} ${item.title}${tail ? `${SEPARATOR}${tail}` : ''}`, width);
  const start = INDENT.length + item.mark.length + 1;
  const end = text.indexOf(SEPARATOR, start);
  const title = end < 0 ? text.slice(start) : text.slice(start, end);
  const rest = end < 0 ? '' : text.slice(end);
  return { text: `${INDENT}${item.markPaint(item.mark)} ${(item.titlePaint ?? String)(title)}${rest ? paint.muted(rest) : ''}`, task: item.id };
}

function itemsOf(state: ProjectState, mine: (id: string) => boolean, words: WorkWords, paint: PanelPaint): Item[] {
  const all: Brief[] = [...state.epics.flatMap((epic) => epic.tasks), ...state.loose];
  const running = state.running.map((task): Item => ({ id: task.id, mark: MARK.run, title: task.title, detail: [task.step, task.agent], markPaint: paint.run, titlePaint: paint.strong }));
  const waiting = state.waiting.filter((task) => mine(task.id)).map((task): Item => ({ id: task.id, mark: MARK.wait, title: task.title, detail: [waitWord(words, task.waits)], markPaint: paint.wait }));
  const stuck = state.stuck.map((task): Item => ({ id: task.id, mark: MARK.stuck, title: task.title, detail: [words.stopped], markPaint: paint.stuck }));
  const next = all.filter((task) => NEXT_ORDER.includes(task.status)).sort((a, b) => NEXT_ORDER.indexOf(a.status) - NEXT_ORDER.indexOf(b.status))
    .map((task): Item => ({ id: task.id, mark: MARK.next, title: task.title, detail: [task.status === 'ready' ? words.queued : ''], markPaint: paint.muted }));
  return [...running, ...waiting, ...stuck, ...next];
}

export function taskPanel(state: ProjectState, mine: (id: string) => boolean, room: Room, words: WorkWords, paint: PanelPaint): Row[] {
  if (!state.counts.total) return [];
  const forYou = state.waiting.filter((task) => mine(task.id)).length;
  const counts = [words.done(state.counts.done, state.counts.total), state.counts.running ? words.running(state.counts.running) : '', forYou ? words.forYou(forYou) : '', state.counts.stuck ? words.stuck(state.counts.stuck) : ''].filter(Boolean).join(SEPARATOR);
  if (room.rows <= 1) {
    const [first] = state.running;
    return [{ text: cut(`${counts}${first ? `${SEPARATOR}${MARK.run} ${first.title}` : ''}`, room.width), task: first?.id ?? null }];
  }
  const head: Row = { text: paint.muted(cut(counts, room.width)), task: null };
  const items = itemsOf(state, mine, words, paint).map((item) => rowOf(item, room.width, paint));
  const space = room.rows - 1;
  if (items.length <= space) return [head, ...items];
  return [head, ...items.slice(0, space - 1), { text: paint.muted(`${INDENT}${words.more(items.length - space + 1)}`), task: null }];
}

function agentRow(task: RunningTask, now: number, width: number, paint: PanelPaint): Row {
  const time = task.since === null ? '' : elapsed(Math.max(0, now - task.since));
  const words = [task.agent, task.title, task.step, task.activity].filter(Boolean).join(SEPARATOR);
  const room = width - Bun.stringWidth(time) - GAP.length;
  const said = cut(`${INDENT}${MARK.agent} ${words}`, room);
  return { text: `${INDENT}${paint.run(MARK.agent)}${paint.muted(said.slice(INDENT.length + MARK.agent.length))}${time ? `${GAP}${time}` : ''}`, task: task.id };
}

export function agentRows(running: RunningTask[], now: number, room: Room, words: WorkWords, paint: PanelPaint): Row[] {
  if (running.length <= room.rows) return running.map((task) => agentRow(task, now, room.width, paint));
  const shown = Math.max(0, room.rows - 1);
  return [...running.slice(0, shown).map((task) => agentRow(task, now, room.width, paint)), { text: paint.muted(`${INDENT}${words.agentsMore(running.length - shown)}`), task: null }];
}

export function statusBar(mode: string, key: string, counts: string[], width: number, paint: PanelPaint): string {
  const head = `${INDENT}${MARK.mode} ${mode}`;
  const join = (parts: string[]) => [head, ...parts].join(SEPARATOR);
  const withKey = [key, ...counts].filter(Boolean);
  const parts = Bun.stringWidth(join(withKey)) <= width ? withKey : counts;
  const plain = cut(join(parts), width);
  if (!plain.startsWith(head)) return paint.muted(plain);
  return `${INDENT}${paint.run(MARK.mode)} ${paint.strong(mode)}${paint.muted(plain.slice(head.length))}`;
}
