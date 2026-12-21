import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { BatteryTask } from './battery/types.js';
import { drive, leadModeShape, start, type Driven, type LeadMode } from './drive.js';
import { command, startInstance, state, watchDrafts, type Instance } from './duckdock.js';
import { flag, option } from './lib/args.js';
import { BASE_BRANCH, buildFixture, changedFiles, checkoutAt, git, PREPARE, refExists } from './lib/fixture.js';
import type { GradeContext } from './lib/grade.js';
import { answerOf, leadToolCounts, proposedCalls, toolCalls, lessonsOf, routeOf, runsOpen, runtimeCounts, snapshot, spendByKind, startingContexts, stepsOf, toolCounts, type Snapshot } from './metrics.js';
import { recordShape, type CellRecord } from './record.js';
import { connectionPlan, MODEL_KEY, OPENAI_KEY, runtimeShape, setUpRuntime, Skipped, type Runtime } from './runtimes.js';
import { scriptedModel, scriptedParts, type ScriptedModel } from './lib/scriptedModel.js';
import { queueFacts, type QueueFacts } from './lib/queue.js';
import { loadSuite, taskIn } from './suite.js';
import { cellRoot } from './lib/places.js';
import { InfraError, sh } from './lib/shell.js';
import { applySeed, readSeed, type Seed } from './seed.js';
import { madeIn } from './lib/made.js';

const EXIT_INFRA = 3;
const EXIT_SKIPPED = 4;
const EXIT_USAGE = 2;
const EXIT_INTERRUPTED = 130;
const SETTLE_TIMEOUT_MS = 240_000;
const SETTLE_POLL_MS = 5_000;
const MS_PER_S = 1000;
const ANSWER_CHARS = 4_000;
const ARCHIVE_PARTS = ['knowledge', 'pipelines'];
const USAGE = 'usage: bun evals/src/worker.ts --arm=<name> --checkout=<dir> --runtime=<duckdock|claude-code|codex> --task=<id> --rep=<n> --out=<file.json> [--suite=<module>] [--model=<id>] [--scripted] [--seed=<seed.json>] [--mode=<read|ask|auto>] [--base-url=<openai-compatible server>]';

interface Cell { arm: string; checkout: string; runtime: Runtime; model: string; scripted: boolean; task: BatteryTask; rep: number; out: string; seed: Seed | null; mode: LeadMode | null; baseUrl: string }

async function parseArgs(): Promise<Cell> {
  const [arm, checkout, taskId, rep, out, seed] = ['arm', 'checkout', 'task', 'rep', 'out', 'seed'].map(option);
  const runtime = runtimeShape.safeParse(option('runtime'));
  const mode = leadModeShape.safeParse(option('mode') ?? null);
  const task = taskId ? taskIn(await loadSuite(option('suite')), taskId) : undefined;
  if (!arm || !checkout || !task || !rep || !out || !runtime.success || !mode.success) {
    console.error(USAGE);
    process.exit(EXIT_USAGE);
  }
  return { arm, checkout: resolve(checkout), runtime: runtime.data, model: option('model') ?? '', scripted: flag('scripted'), task, rep: Number(rep), out: resolve(out), seed: seed ? readSeed(resolve(seed)) : null, mode: mode.data, baseUrl: option('base-url') ?? '' };
}

const draftCalls = (driven: Driven) => driven.drafts.flatMap((one) => one.items);

const prepareOf = (task: BatteryTask) => task.prepareCommand ?? PREPARE;

function scriptedFor(cell: Cell): ScriptedModel | null {
  if (!cell.scripted) return null;
  if (cell.task.scripts) return scriptedParts(cell.task.scripts);
  if (!cell.task.script) throw new InfraError(`${cell.task.id} has no script for the scripted model`);
  return scriptedModel(cell.task.script, cell.task.entry.kind === 'task' ? cell.task.entry.title : cell.task.entry.text);
}

async function prepareProject(instance: Instance, repo: string, task: BatteryTask): Promise<string> {
  const project = task.archive === undefined
    ? await command(instance, 'project.create', task.workspace === 'own' ? { own: true } : { repo_path: repo }, z.object({ id: z.string() }))
    : (await command(instance, 'project.import', { repo_path: repo, archive: task.archive, parts: ARCHIVE_PARTS }, z.object({ project: z.object({ id: z.string() }) }))).project;
  await command(instance, 'project.update', { id: project.id, check_command: task.checkCommand, prepare_command: prepareOf(task) }, z.unknown());
  for (const page of task.knowledge) await command(instance, 'memory.save', { project_id: project.id, ...page }, z.unknown());
  for (const pipeline of task.pipelines) await command(instance, 'pipeline.save', { project_id: project.id, ...pipeline }, z.unknown());
  await task.setUp?.(instance, project.id);
  return project.id;
}

async function settle(home: string, projectId: string) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline && runsOpen(home, projectId)) await Bun.sleep(SETTLE_POLL_MS);
}

async function gradedTree(repo: string, base: string, snap: Snapshot, into: string, prepare: string) {
  const delivered = (await git(repo, ['rev-parse', BASE_BRANCH])).trim() !== base;
  const task = snap.tasks[0];
  const branch = !delivered && task?.branch && (await refExists(repo, task.branch)) ? task.branch : BASE_BRANCH;
  const changed = await changedFiles(repo, base, branch);
  await checkoutAt(repo, branch, into, prepare);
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

function recordOf(cell: Cell, commit: string, driven: Driven, snap: Snapshot, graded: { score: number; notes: string[]; delivered: boolean; changed: string[]; queue: QueueFacts }): CellRecord {
  const route = routeOf(snap);
  const walked = stepsOf(snap);
  const tools = toolCounts(snap.events);
  const spend = spendByKind(snap.runs);
  return recordShape.parse({
    arm: cell.arm, runtime: cell.runtime, model: cell.model, checkout: cell.checkout, commit, task: cell.task.id, rep: cell.rep,
    score: graded.score, notes: graded.notes, error: null, outcome: driven.outcome,
    wall_s: (Date.now() - driven.sentAt) / MS_PER_S,
    weighted: spend.total.weighted,
    run_runtimes: runtimeCounts(snap.runs),
    turns: snap.tasks.reduce((sum, t) => sum + t.turns, 0),
    tool_calls_total: Object.values(tools).reduce((sum, n) => sum + n, 0),
    tool_counts: tools, lead_tool_counts: leadToolCounts(snap.chat),
    spend,
    route: route.pipeline, route_event: route.event,
    steps: walked.steps, verdicts: walked.verdicts, returns: walked.returns,
    approvals: driven.approvals, user_roundtrips: driven.roundtrips, manual_starts: driven.manualStarts,
    tasks_created: snap.tasks.length, delivered: graded.delivered, changed_files: graded.changed,
    answer: answerOf(snap, driven.sentAt).slice(0, ANSWER_CHARS),
    contexts: startingContexts(snap), lessons: lessonsOf(snap), drafts: draftCalls(driven), queue: graded.queue,
  });
}

async function runCell(cell: Cell, dir: string): Promise<CellRecord> {
  const repo = join(dir, 'repo');
  const home = join(dir, 'home');
  mkdirSync(home, { recursive: true });
  const commit = (await sh(['git', '-C', cell.checkout, 'rev-parse', 'HEAD'], { cwd: cell.checkout })).out.trim() || 'unknown';
  const base = await buildFixture(repo, cell.task.fixture, cell.task.source);
  const scripted = scriptedFor(cell);
  const instance = await startInstance(cell.checkout, home);
  const stopAll = async () => { await instance.stop(); scripted?.stop(); };
  const interrupted = () => { void stopAll().finally(() => process.exit(EXIT_INTERRUPTED)); };
  process.once('SIGTERM', interrupted);
  process.once('SIGINT', interrupted);
  try {
    const projectId = await prepareProject(instance, repo, cell.task);
    await setUpRuntime(instance, { runtime: cell.runtime, model: cell.model, key: process.env[MODEL_KEY] ?? '', scriptedUrl: scripted?.url ?? null, baseUrl: cell.baseUrl, openaiKey: process.env[OPENAI_KEY] ?? '', connection: connectionPlan() });
    if (cell.seed) await applySeed(instance, projectId, cell.seed);
    const watched = watchDrafts(instance);
    const driven = await drive(instance, projectId, cell.task, await start(instance, projectId, cell.task, cell.mode), watched.drafts).finally(watched.stop);
    await settle(home, projectId);
    if ((await state(instance)).connections.some((c) => c.limited_until !== null)) throw new InfraError('the connection hit its plan limit');
    const snap = snapshot(home, projectId);
    const measured = await command(instance, 'harness.measure', { project_id: projectId }, z.unknown()).catch((failure: unknown) => ({ failed: String(failure) }));
    writeFileSync(`${cell.out}.transcript.json`, JSON.stringify({ ...snap, measured }));
    const tree = await gradedTree(repo, base, snap, join(dir, 'graded'), prepareOf(cell.task));
    const route = routeOf(snap);
    const queue = queueFacts(snap, driven);
    const context: GradeContext = { checkout: join(dir, 'graded'), changed: tree.changed, delivered: tree.delivered, route: route.pipeline, routeEvent: route.event, answer: answerOf(snap, driven.sentAt), tasksCreated: snap.tasks.length, tools: toolCounts(snap.events), drafts: [...draftCalls(driven), ...proposedCalls(snap.chat)], made: madeIn(home, projectId, driven.sentAt, { started: new Set(driven.started), before: new Set(driven.before) }), calls: toolCalls(snap), queue };
    const grade = await cell.task.grade(context).catch((crash: unknown) => ({ score: 0, notes: [`grader crashed: ${String(crash)}`] }));
    return recordOf(cell, commit, driven, snap, { ...grade, ...tree, queue });
  } finally { await stopAll(); }
}

async function main() {
  const cell = await parseArgs();
  const dir = mkdtempSync(join(cellRoot(), `${cell.arm}-${cell.runtime}-${cell.task.id}-r${cell.rep}-`));
  try {
    mkdirSync(dirname(cell.out), { recursive: true });
    const record = await runCell(cell, dir);
    writeFileSync(cell.out, JSON.stringify(record, null, 1));
    console.log(JSON.stringify({ arm: record.arm, runtime: record.runtime, task: record.task, rep: record.rep, score: record.score, outcome: record.outcome, wall_s: Math.round(record.wall_s), weighted: record.weighted, route: record.route }));
    if (!process.env.EVAL_KEEP) rmSync(dir, { recursive: true, force: true });
  } catch (failure) {
    if (failure instanceof Skipped) {
      rmSync(dir, { recursive: true, force: true });
      console.log(failure.message);
      process.exitCode = EXIT_SKIPPED;
      return;
    }
    console.error(`cell folder kept: ${dir}`);
    console.error(failure instanceof Error ? `${failure.name}: ${failure.message}\n${failure.stack ?? ''}` : String(failure));
    process.exitCode = failure instanceof InfraError ? EXIT_INFRA : 1;
  }
}

await main();
