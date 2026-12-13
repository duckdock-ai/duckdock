import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { taskById } from './battery/index.js';
import type { BatteryTask } from './battery/types.js';
import { drive, start, type Driven } from './drive.js';
import { command, startInstance, state, type Instance } from './duckdock.js';
import { BASE_BRANCH, buildFixture, changedFiles, checkoutAt, git, refExists } from './lib/fixture.js';
import type { GradeContext } from './lib/grade.js';
import { answerOf, leadToolCounts, lessonsOf, routeOf, runsOpen, snapshot, spendByKind, startingContexts, stepsOf, toolCounts, type Snapshot } from './metrics.js';
import { recordShape, type CellRecord } from './record.js';
import { cellRoot } from './lib/places.js';
import { InfraError, sh } from './lib/shell.js';
import { applySeed, readSeed, type Seed } from './seed.js';

const EXIT_INFRA = 3;
const EXIT_USAGE = 2;
const EXIT_INTERRUPTED = 130;
const SETTLE_TIMEOUT_MS = 240_000;
const SETTLE_POLL_MS = 5_000;
const MS_PER_S = 1000;
const ANSWER_CHARS = 4_000;
const RUNTIME = 'claude-code';
const PREPARE = 'bun install --frozen-lockfile';

interface Cell { arm: string; checkout: string; task: BatteryTask; rep: number; out: string; seed: Seed | null }

function parseArgs(): Cell {
  const [arm, checkout, taskId, rep, out, seed] = process.argv.slice(2);
  const task = taskId ? taskById(taskId) : undefined;
  if (!arm || !checkout || !task || !rep || !out) {
    console.error('usage: bun evals/src/worker.ts <arm> <checkout> <task id> <rep> <out.json> [seed.json]');
    process.exit(EXIT_USAGE);
  }
  return { arm, checkout: resolve(checkout), task, rep: Number(rep), out: resolve(out), seed: seed ? readSeed(resolve(seed)) : null };
}

async function prepareProject(instance: Instance, repo: string, task: BatteryTask): Promise<string> {
  const connection = (await state(instance)).connections.find((c) => c.runtime === RUNTIME);
  if (!connection) throw new InfraError(`no ${RUNTIME} connection in a fresh DuckDock`);
  const checked = await command(instance, 'connection.check', { id: connection.id }, z.object({ ok: z.boolean(), detail: z.string() }));
  if (!checked.ok) throw new InfraError(`connection check failed: ${checked.detail}`);
  const project = await command(instance, 'project.create', { repo_path: repo }, z.object({ id: z.string() }));
  await command(instance, 'project.update', { id: project.id, check_command: task.checkCommand, prepare_command: PREPARE }, z.unknown());
  for (const page of task.knowledge) await command(instance, 'memory.save', { project_id: project.id, ...page }, z.unknown());
  for (const pipeline of task.pipelines) await command(instance, 'pipeline.save', { project_id: project.id, ...pipeline }, z.unknown());
  return project.id;
}

async function settle(home: string, projectId: string) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline && runsOpen(home, projectId)) await Bun.sleep(SETTLE_POLL_MS);
}

async function gradedTree(repo: string, base: string, snap: Snapshot, into: string) {
  const delivered = (await git(repo, ['rev-parse', BASE_BRANCH])).trim() !== base;
  const task = snap.tasks[0];
  const branch = !delivered && task?.branch && (await refExists(repo, task.branch)) ? task.branch : BASE_BRANCH;
  const changed = await changedFiles(repo, base, branch);
  await checkoutAt(repo, branch, into);
  const worktree = !delivered ? task?.worktree : null;
  if (worktree) {
    const pending = await sh(['git', '-C', worktree, 'diff', '--binary', 'HEAD'], { cwd: repo });
    if (pending.code === 0 && pending.out.trim()) {
      await sh(['git', 'apply', '--whitespace=nowarn', '-'], { cwd: into, input: new TextEncoder().encode(pending.out) });
      const loose = (await sh(['git', '-C', worktree, 'diff', '--name-only', 'HEAD'], { cwd: repo })).out.split('\n').filter(Boolean);
      for (const file of loose) if (!changed.includes(file)) changed.push(file);
    }
  }
  return { delivered, changed };
}

function recordOf(cell: Cell, commit: string, driven: Driven, snap: Snapshot, graded: { score: number; notes: string[]; delivered: boolean; changed: string[] }): CellRecord {
  const route = routeOf(snap);
  const walked = stepsOf(snap);
  const tools = toolCounts(snap.events);
  return recordShape.parse({
    arm: cell.arm, checkout: cell.checkout, commit, task: cell.task.id, rep: cell.rep,
    score: graded.score, notes: graded.notes, error: null, outcome: driven.outcome,
    wall_s: (Date.now() - driven.sentAt) / MS_PER_S,
    turns: snap.tasks.reduce((sum, t) => sum + t.turns, 0),
    tool_calls_total: Object.values(tools).reduce((sum, n) => sum + n, 0),
    tool_counts: tools, lead_tool_counts: leadToolCounts(snap.chat),
    spend: spendByKind(snap.runs),
    route: route.pipeline, route_event: route.event,
    steps: walked.steps, verdicts: walked.verdicts, returns: walked.returns,
    approvals: driven.approvals, user_roundtrips: driven.roundtrips, manual_starts: driven.manualStarts,
    tasks_created: snap.tasks.length, delivered: graded.delivered, changed_files: graded.changed,
    answer: answerOf(snap, driven.sentAt).slice(0, ANSWER_CHARS),
    contexts: startingContexts(snap), lessons: lessonsOf(snap),
  });
}

async function runCell(cell: Cell, dir: string): Promise<CellRecord> {
  const repo = join(dir, 'repo');
  const home = join(dir, 'home');
  mkdirSync(home, { recursive: true });
  const commit = (await sh(['git', '-C', cell.checkout, 'rev-parse', 'HEAD'], { cwd: cell.checkout })).out.trim() || 'unknown';
  const base = await buildFixture(repo, cell.task.fixture);
  const instance = await startInstance(cell.checkout, home);
  const interrupted = () => { void instance.stop().finally(() => process.exit(EXIT_INTERRUPTED)); };
  process.once('SIGTERM', interrupted);
  process.once('SIGINT', interrupted);
  try {
    const projectId = await prepareProject(instance, repo, cell.task);
    if (cell.seed) await applySeed(instance, projectId, cell.seed);
    const driven = await drive(instance, projectId, cell.task, await start(instance, projectId, cell.task));
    await settle(home, projectId);
    if ((await state(instance)).connections.some((c) => c.limited_until !== null)) throw new InfraError('the connection hit its plan limit');
    const snap = snapshot(home, projectId);
    const measured = await command(instance, 'harness.measure', { project_id: projectId }, z.unknown()).catch((failure: unknown) => ({ failed: String(failure) }));
    writeFileSync(`${cell.out}.transcript.json`, JSON.stringify({ ...snap, measured }));
    const tree = await gradedTree(repo, base, snap, join(dir, 'graded'));
    const route = routeOf(snap);
    const context: GradeContext = { checkout: join(dir, 'graded'), changed: tree.changed, delivered: tree.delivered, route: route.pipeline, routeEvent: route.event, answer: answerOf(snap, driven.sentAt), tasksCreated: snap.tasks.length };
    const grade = await cell.task.grade(context).catch((crash: unknown) => ({ score: 0, notes: [`grader crashed: ${String(crash)}`] }));
    return recordOf(cell, commit, driven, snap, { ...grade, ...tree });
  } finally { await instance.stop(); }
}

async function main() {
  const cell = parseArgs();
  const dir = mkdtempSync(join(cellRoot(), `${cell.arm}-${cell.task.id}-r${cell.rep}-`));
  try {
    const record = await runCell(cell, dir);
    mkdirSync(dirname(cell.out), { recursive: true });
    writeFileSync(cell.out, JSON.stringify(record, null, 1));
    console.log(JSON.stringify({ arm: record.arm, task: record.task, rep: record.rep, score: record.score, outcome: record.outcome, wall_s: Math.round(record.wall_s), route: record.route }));
    if (!process.env.EVAL_KEEP) rmSync(dir, { recursive: true, force: true });
  } catch (failure) {
    console.error(`cell folder kept: ${dir}`);
    console.error(failure instanceof Error ? `${failure.name}: ${failure.message}\n${failure.stack ?? ''}` : String(failure));
    process.exitCode = failure instanceof InfraError ? EXIT_INFRA : 1;
  }
}

await main();
