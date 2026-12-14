import { claimTask, createProject, createTask, releaseRun, setTask, stillHeld, type Task } from '../db.js';

const STAGE = 'step';
const RUNS = ['a', 'b'] as const;
type RunName = (typeof RUNS)[number];
const ACTS = ['claim:a', 'claim:b', 'settle:a', 'settle:b', 'end:a', 'end:b', 'person:backlog', 'person:ready'] as const;
type Act = (typeof ACTS)[number];
interface Run { token: string; displaced: boolean; settled: boolean; ended: boolean }
interface Walk { task: Task; runs: Partial<Record<RunName, Run>>; broken: string[] }

const active = (run: Run | undefined) => !!run && !run.settled && !run.ended;

function claim(walk: Walk, name: RunName) {
  if (walk.runs[name]) return;
  const got = claimTask(walk.task.id, '');
  if (!got) return;
  const other = RUNS.find((one) => one !== name && active(walk.runs[one]));
  if (other) walk.broken.push(`run ${name} was claimed while run ${other} still held the task`);
  for (const one of RUNS) { const run = walk.runs[one]; if (run) run.displaced = true; }
  walk.runs[name] = { token: got.run_token, displaced: false, settled: false, ended: false };
}

function settle(walk: Walk, name: RunName) {
  const run = walk.runs[name];
  if (!run || !active(run)) return;
  if (!stillHeld(walk.task.id, { token: run.token, stage_id: STAGE })) return;
  if (run.displaced) walk.broken.push(`run ${name} settled after a person or another run had moved the task`);
  releaseRun(walk.task.id, run.token);
  setTask(walk.task.id, { status: 'ready' }, false);
  run.settled = true;
}

function act(walk: Walk, step: Act) {
  const [kind, who] = step.split(':');
  const name = RUNS.find((one) => one === who);
  if (kind === 'claim' && name) claim(walk, name);
  if (kind === 'settle' && name) settle(walk, name);
  const run = name ? walk.runs[name] : undefined;
  if (kind === 'end' && run) { releaseRun(walk.task.id, run.token); run.ended = true; }
  if (kind === 'person' && (who === 'backlog' || who === 'ready')) {
    setTask(walk.task.id, { status: who }, false);
    for (const one of RUNS) { const held = walk.runs[one]; if (held) held.displaced = true; }
  }
}

function* sequences(length: number): Generator<Act[]> {
  if (length === 0) { yield []; return; }
  for (const rest of sequences(length - 1)) for (const step of ACTS) yield [...rest, step];
}

export function walkRuns(length: number): { walks: number; broken: string[] } {
  const project = createProject({ name: 'Walk', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Walked' });
  const broken: string[] = [];
  let walks = 0;
  for (const steps of sequences(length)) {
    walks++;
    const fresh = setTask(task.id, { status: 'ready', stage_id: STAGE, run_token: '' }, false) ?? task;
    const walk: Walk = { task: fresh, runs: {}, broken: [] };
    for (const step of steps) act(walk, step);
    if (walk.broken[0]) broken.push(`${walk.broken[0]}: ${steps.join(' ')}`);
  }
  return { walks, broken };
}
