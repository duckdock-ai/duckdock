import { expect, test } from 'bun:test';
import { liveRefOf, REF_PATTERN, type Known } from '../src/hosting/liveRefs.shared.js';
import { stepSaid } from '../src/chat/stepSaid.shared.js';
import { shownOf, type PartOf } from '../../web/src/chat/worked.js';
import { NO_CHECKS, type PullShown } from '../src/shapes/pulls.shared.js';

const TASK_ID = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const PAGE_ID = 'f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3';
const HEAD = '3f9c2e1d0b8a7c6e5f4d3c2b1a0f9e8d7c6b5a49';
const pull = (number: number, state: PullShown['state'], more: Partial<PullShown> = {}): PullShown => ({
  id: `p${number}`, host: 'github', repo: 'duck/pond', number, title: `Pull ${number}`, url: `https://github.com/duck/pond/pull/${number}`, author: 'duck', author_bot: false, state,
  head_ref: 'swim', head_sha: '', base_ref: 'main', fork: false, can_modify: false, labels: [], review: '', review_requested: [], checks: '', checks_counts: NO_CHECKS,
  comments: 0, threads_open: 0, mergeable: '', additions: 0, deletions: 0, files: 0, task_id: null, origin: 'outside', host_created: 0, host_updated: 0, ...more,
});
const known: Known = {
  pulls: [pull(12, 'merged', { checks: 'passing' }), pull(14, 'open', { checks: 'failing', head_sha: HEAD })],
  repos: [{ host: 'github', site: 'https://github.com', repo: 'duck/pond' }],
  tasks: [{ id: TASK_ID, title: 'Teach the ducks to swim' }],
  pages: [{ id: PAGE_ID, title: 'Where the ducks swim', kind: 'note' }],
};
const refsIn = (text: string, with_: Known = known) => [...text.matchAll(REF_PATTERN)].map((match) => liveRefOf(match, with_));

test('a reference in a reply becomes a pull request, a commit or a task, with the state DuckDock already keeps', () => {
  const [merged, other, commit, task] = refsIn(`Merged #12, see goose/nest#3, head ${HEAD.slice(0, 9)} and task ${TASK_ID}.`);
  expect(merged).toMatchObject({ kind: 'pull', label: '#12', url: 'https://github.com/duck/pond/pull/12', pull: { state: 'merged', checks: 'passing' } });
  expect(other).toMatchObject({ kind: 'pull', label: 'goose/nest#3', url: 'https://github.com/goose/nest/issues/3', pull: null });
  expect(commit).toMatchObject({ kind: 'commit', label: HEAD.slice(0, 7), url: `https://github.com/duck/pond/commit/${HEAD.slice(0, 9)}`, pull: { number: 14, checks: 'failing' } });
  expect(task).toEqual({ kind: 'task', id: TASK_ID });
});

test('a knowledge page named by its id in a reply becomes a page chip', () => {
  expect(refsIn(`Wrote ${PAGE_ID} for it.`)).toEqual([{ kind: 'page', page: { id: PAGE_ID, title: 'Where the ducks swim', kind: 'note' } }]);
});

test('text that only looks like a reference stays text', () => {
  expect([...'C#1 page#12 1234567 deadbeef'.matchAll(REF_PATTERN)].map((match) => liveRefOf(match, known)).filter(Boolean)).toEqual([]);
  expect(refsIn('#12 and abc1234', { ...known, repos: [] })).toEqual([null, null]);
});

test('a lead tool call reads as a sentence that names the task', () => {
  expect(stepSaid(`update_task {"id":"${TASK_ID}","status":"ready"}`)).toMatchObject({ kind: 'started', task: TASK_ID });
  expect(stepSaid(`show {"view":"board","task":"${TASK_ID}"}`)).toMatchObject({ kind: 'opened', task: TASK_ID });
  expect(stepSaid('show {"view":"board"}')).toMatchObject({ kind: 'openedView', view: 'board' });
  expect(stepSaid(`command {"name":"task.update","input":{"id":"${TASK_ID}","status":"backlog"}}`)).toMatchObject({ kind: 'parked', task: TASK_ID });
  expect(stepSaid('create_task {"title":"Swim"}', `{"id":"${TASK_ID}","title":"Swim"}`)).toMatchObject({ kind: 'created', task: TASK_ID });
  expect(stepSaid('Read {"file_path":"a.ts"}')).toBeNull();
  expect(stepSaid(`command {"name":"task.drop","input":{"id":"${TASK_ID}","reason":"Done in #9"}}`, '{"dropped":true,"problems":[]}')).toMatchObject({ kind: 'dropped', task: TASK_ID });
  expect(stepSaid(`update_task {"id":"${TASK_ID}","status":"ready"}`, 'Not done: this conversation is in Discuss')).toMatchObject({ kind: 'proposed', task: TASK_ID });
  expect(stepSaid(`update_task {"id":"${TASK_ID}","status":"ready"}`, 'The task is running.')).toBeNull();
});

test('the work between two replies folds into one group, and its result cards stay in sight', () => {
  const line = (id: number, role: 'agent' | 'thinking' | 'tool' | 'action') => ({ id, project_id: 'p', ts: id, role, text: '', images: '', outcome: '' });
  const parts: PartOf<ReturnType<typeof line>>[] = [
    { kind: 'text', line: line(1, 'agent') },
    { kind: 'thinking', line: line(2, 'thinking') },
    { kind: 'steps', id: 3, lines: [line(3, 'tool')] },
    { kind: 'action', line: line(4, 'action') },
    { kind: 'steps', id: 5, lines: [line(5, 'tool')] },
    { kind: 'text', line: line(6, 'agent') },
  ];
  const shown = shownOf(parts);
  expect(shown.map((one) => one.kind)).toEqual(['one', 'work', 'one']);
  const work = shown[1];
  expect(work?.kind === 'work' ? [work.parts.length, work.cards.length] : []).toEqual([3, 1]);
});
