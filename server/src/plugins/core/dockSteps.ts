import { joinStep } from '../../flows/joinStep.js';
import { takeStep } from '../../flows/takeStep.js';
import { commandStep } from '../../flows/commandStep.js';
import { requestStep, serviceStep, triedAction, triedRequest } from '../../flows/serviceStep.js';
import { environmentsOf, refreshEnvironment } from '../../projects/environments.js';
import { definePlugin } from '../plugin.js';
import { stepRuns, type StepRun } from '../../flows/stepRegistry.js';
import { type StepResult, type Waiting, ends, holds, waits } from '../../shapes/stepResult.shared.js';
import { PASS, stepType } from '../../flows/steps.js';
import { STEP } from '../../shapes/steps.shared.js';
import { getTask, noteReport, setTask, taskReport, type Project, type Stage, type Task } from '../../db.js';
import { echoDecision } from '../../people/attention.js';
import { modelStep } from '../../models/modelCommands.js';
import { MergeConflict, mergeState, syncWithBase } from '../../platform/git.js';
import { mergeInto, tasksLandedOn, type MergePlan } from '../../platform/merge.js';
import { mergeMethodOf } from '../../platform/merge.shared.js';
import { announce } from '../../platform/lifecycle.js';
import { BASE_MOVE } from '../../map/mapShapes.shared.js';
import { withTask } from '../../flows/stepText.js';
import { m } from '../../platform/i18n.js';
import { conditionStep, switchStep } from '../../flows/conditionStep.js';
import { callStep, eachStep } from '../../flows/callStep.js';
import { MINUTE_MS } from '../../platform/units.js';
import { stepStarted } from '../../flows/flow.js';
import { routeIfAny, stepsAhead } from '../../flows/dispatcher.js';
import { CHECKS_WITHIN_MS, DEFAULT_REMOTE, accessOf, pullStep } from '../../flows/hosting.js';
import { checksStep } from '../../hosting/checksStep.js';
import { gitWith } from '../../platform/gitRun.js';
import { NO_ACCESS } from '../../services/hostAccess.js';
import { CHECK_TIMEOUT_MS, checkFailedInput, heldForHosts, policyOf, runCheck } from '../../flows/stepPolicy.js';
import type { RunsAt } from '../../agents/adapters/types.js';
import { folderConfinement } from '../../flows/confinement.js';
import { watchStep } from '../../hosting/watch.js';
import { mergePullStep } from '../../hosting/pullMerge.js';
import { freshGate, refreshStep } from '../../hosting/refreshStep.js';
import { EVIDENCE_SOURCE, recordEvidence } from '../../flows/evidence.js';
import { EVIDENCE_KIND } from '../../shapes/evidence.shared.js';

export const mergeConflictInput = (base: string) => `While you worked, branch ${base} moved ahead and your changes conflict with it. Run \`git merge ${base}\` in the worktree, resolve the conflicts so that both the changes from ${base} and your task survive, finish the merge with a commit and check that the project builds.`;

const MAX_WAIT_MINUTES = 10_080;
const CHECK_TAIL_CHARS = 2000;
interface CheckAt { worktree: string; step: string; timeoutMs: number; at: RunsAt | undefined }
async function checked(project: Project, task: Task, { worktree, step, timeoutMs, at }: CheckAt) {
  const check = await runCheck(project.check_command, worktree, folderConfinement(project, worktree, task), timeoutMs, at);
  const data = { command: project.check_command, output: check.output.slice(-CHECK_TAIL_CHARS) };
  await recordEvidence({ task, project, kind: EVIDENCE_KIND.check, step, source: EVIDENCE_SOURCE.check, status: check.ok ? 'passed' : 'failed', data });
  return check;
}
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(projectId: string, work: () => Promise<T>, onWait: () => void): Promise<T> {
  const before = turns.get(projectId);
  if (before) onWait();
  const mine = (before ?? Promise.resolve()).then(work, work);
  const tail = mine.catch(() => {});
  turns.set(projectId, tail);
  void tail.then(() => { if (turns.get(projectId) === tail) turns.delete(projectId); });
  return mine;
}
const DEFAULT_MERGE_TITLE = 'Merge {{task.branch}}: {{task.title}}';
const SHORT_SHA = 7;
export function mergePlanOf(project: Project, task: Task, stage: Stage): MergePlan & { sync: boolean } {
  const given = stage.settings ?? {};
  return {
    into: given.into?.trim() || project.base_branch, method: mergeMethodOf(given.merge_method), cleanup: given.merge_cleanup === 'on', sync: given.merge_sync !== 'off',
    title: withTask(given.merge_title?.trim() || DEFAULT_MERGE_TITLE, task), body: withTask(given.merge_body ?? '', task),
  };
}

interface AfterBase { stage: Stage; into: string; at: RunsAt | undefined }
async function redAfterBase(project: Project, task: Task, { stage, into, at }: AfterBase): Promise<Exclude<StepResult, Waiting> | null> {
  if (!project.check_command.trim() || !task.worktree) return null;
  const check = await checked(project, getTask(task.id) ?? task, { worktree: task.worktree, step: stage.name, timeoutMs: CHECK_TIMEOUT_MS, at });
  return check.ok ? null : ends('fail', { note: m().checkAfterBase(into, project.check_command), input: checkFailedInput(project.check_command, check.output) });
}

async function deliver(project: Project, task: Task, stage: Stage, at: RunsAt | undefined): Promise<Exclude<StepResult, Waiting>> {
  const plan = mergePlanOf(project, task, stage);
  const moved = plan.sync ? await syncWithBase(project, task, plan.into) : false;
  if (moved && plan.into === project.base_branch) announce('baseMoved', { projectId: project.id, by: BASE_MOVE.sync });
  const red = moved ? await redAfterBase(project, task, { stage, into: plan.into, at }) : null;
  if (red) return red;
  const delivered = await mergeInto(project, getTask(task.id) ?? task, plan);
  setTask(task.id, { delivered: JSON.stringify(delivered), ...(delivered.cleanup === 'removed' ? { worktree: null } : {}) }, false);
  if (delivered.after !== delivered.before && plan.into === project.base_branch) announce('baseMoved', { projectId: project.id, by: BASE_MOVE.merge });
  const note = delivered.after === delivered.before ? m().nothingToMerge(plan.into) : m().mergedSummary(plan.into, plan.method, delivered.after.slice(0, SHORT_SHA), delivered.files.length);
  const line = delivered.after === delivered.before ? m().decidedNothingApplied(task.title, plan.into) : m().decidedApplied(task.title, plan.into, delivered.files.length);
  noteReport(task.id, { decided: { ts: Date.now(), kind: 'accepted', text: line } });
  echoDecision(getTask(task.id) ?? task, line, true);
  return ends(PASS, { note, output: { ...delivered, commit: delivered.after } });
}

const mergesAt = (stage: Stage) => stepType(stage.kind)?.merges === true;
export async function mergeOutlook(project: Project, task: Task) {
  const stage = stepsAhead(task, project).find(mergesAt) ?? routeIfAny(task)?.stages.find(mergesAt);
  const plan = stage ? mergePlanOf(project, task, stage) : { into: project.base_branch, method: mergeMethodOf(undefined), sync: true };
  return { ...(await mergeState(project, task, plan.into)), into: plan.into, method: plan.method, sync: plan.sync, branch: task.branch ?? '' };
}

export function mergeIntoTarget(project: Project, task: Task, stage: Stage, at?: RunsAt): Promise<Exclude<StepResult, Waiting>> {
  return inTurn(project.id, async () => {
    const now = getTask(task.id) ?? task;
    setTask(now.id, { activity: m().mergingInto(stage.settings?.into?.trim() || project.base_branch), heartbeat: Date.now() }, false);
    try {
      if (stage.settings?.merge_through === 'pull') return await mergePullStep(now, stage, mergeMethodOf(stage.settings.merge_method), withTask(stage.settings.merge_title?.trim() ?? '', now));
      return await deliver(project, now, stage, at);
    } catch (e) {
      if (e instanceof MergeConflict) return ends('conflict', { note: e.message, input: mergeConflictInput(stage.settings?.into?.trim() || project.base_branch) });
      return holds(e instanceof Error ? e.message : String(e));
    } finally { setTask(task.id, { activity: '' }, false); }
  }, () => setTask(task.id, { activity: m().mergeQueued }, false));
}

const mergeTarget = (project: Project, task: Task): string => {
  const stage = stepsAhead(task, project).find(mergesAt) ?? routeIfAny(task)?.stages.find(mergesAt);
  return stage ? mergePlanOf(project, task, stage).into : project.base_branch;
};
const noLandedTasks = (): string[] => [];
async function landedTasks(task: Task, into: string, files: string[]): Promise<Task[]> {
  const ids = await tasksLandedOn(task.worktree ?? '', into, files).catch(noLandedTasks);
  return ids.flatMap((id) => getTask(id) ?? []);
}
async function conflictAt(task: Task, into: string, files: string[]): Promise<Exclude<StepResult, Waiting>> {
  const named = files.join(', ');
  const landed = await landedTasks(task, into, files);
  const said = landed.map((one) => m().syncLanded(one.title, taskReport(one).work?.summary ?? '')).join('\n');
  return ends('conflict', { note: m().syncConflict(into, named), input: m().syncConflictInput(into, named, said), conflict: { with: landed.map((one) => one.title), files } });
}

export async function syncStep(project: Project, task: Task, stage: Stage, at?: RunsAt): Promise<Exclude<StepResult, Waiting>> {
  if (!task.worktree) return ends(PASS, { note: m().syncUpToDate(project.base_branch) });
  const into = mergeTarget(project, task);
  const outlook = await mergeState(project, task, into);
  if (!outlook.behind) return ends(PASS, { note: m().syncUpToDate(into) });
  if (outlook.conflicts.length) return conflictAt(task, into, outlook.conflicts);
  try { await syncWithBase(project, task, into); } catch (e) {
    if (e instanceof MergeConflict) return conflictAt(task, into, e.files);
    throw e;
  }
  const red = await redAfterBase(project, task, { stage, into, at });
  if (red) return red;
  return ends(PASS, { note: m().syncMerged(into, outlook.behind) });
}

function waitUntil(task: Task, stage: Stage): StepResult {
  const said = withTask(stage.settings?.until?.trim() ?? '', task);
  const at = Date.parse(said);
  if (!Number.isFinite(at)) return holds(m().waitUntilBad(stage.name, said));
  if (at <= Date.now()) return ends(PASS, { note: m().waitUntilPast(stage.name) });
  if (at - Date.now() > MAX_WAIT_MINUTES * MINUTE_MS) return holds(m().waitUntilFar(stage.name, MAX_WAIT_MINUTES / MINUTES_IN_DAY));
  return waits(at);
}
const MINUTES_IN_DAY = 1440;
function awake(task: Task, activity: string): void {
  if (task.wake) setTask(task.id, { wake: null }, false);
  setTask(task.id, { activity, heartbeat: Date.now() }, false);
}

const DUCKDOCK_STEPS: Record<string, StepRun> = {
  [STEP.check]: {
    inWorktree: true,
    trial: true,
    idle: (project) => !project.check_command.trim(),
    run: async ({ task, project, stage, timeoutMs, at }) => {
      if (!project.check_command.trim()) return ends(PASS, { note: m().checkNotSet(stage.name, project.name) });
      if (!task.worktree) return holds(m().noWorktree);
      setTask(task.id, { activity: m().checkRunning(project.check_command), heartbeat: Date.now() }, false);
      const check = await checked(project, task, { worktree: task.worktree, step: stage.name, timeoutMs, at });
      const output = { command: project.check_command, passed: check.ok, output: check.output };
      const held = heldForHosts(check, m().checkDoing(project.check_command));
      if (held) return held;
      if (check.ok) return ends(PASS, { note: m().checkPassed(project.check_command), output });
      return ends('fail', { note: m().checkFailed(project.check_command), input: checkFailedInput(project.check_command, check.output), output });
    },
  },
  [STEP.command]: {
    inWorktree: true,
    trial: true,
    run: async ({ project, task, stage, timeoutMs, at }) => {
      const command = stage.settings?.command?.trim();
      if (!command) return holds(m().stepNotSet(stage.name));
      if (!task.worktree) return holds(m().noWorktree);
      setTask(task.id, { activity: m().checkRunning(command), heartbeat: Date.now() }, false);
      const result = await runCheck(command, task.worktree, folderConfinement(project, task.worktree, task), timeoutMs, at);
      const output = { command, passed: result.ok, output: result.output };
      const held = heldForHosts(result, m().commandDoing(stage.name, command));
      if (held) return held;
      return result.ok ? ends(PASS, { note: m().commandPassed(stage.name, command), output }) : ends('fail', { note: m().commandFailed(stage.name, command), input: checkFailedInput(command, result.output), output });
    },
  },
  [STEP.model]: {
    inWorktree: true,
    run: ({ task, stage, timeoutMs }) => {
      setTask(task.id, { activity: m().modelChecking(stage.settings?.folder?.trim() ?? ''), heartbeat: Date.now() }, false);
      return modelStep(task, stage, timeoutMs);
    },
  },
  [STEP.merge]: { run: ({ task, project, stage, at }) => mergeIntoTarget(project, task, stage, at) },
  [STEP.environment]: {
    idle: (project) => !environmentsOf(project.id).length,
    run: async ({ task, project, stage }) => {
      const runs: { command: string; passed: boolean; output: string }[] = [];
      for (const e of environmentsOf(project.id)) {
        setTask(task.id, { activity: m().environmentRefreshing(e.name), heartbeat: Date.now() }, false);
        const result = await refreshEnvironment(e.id);
        runs.push({ command: e.refresh_command, passed: result.ok, output: result.output });
        if (!result.ok) return ends('fail', { note: m().environmentFailed(stage.name, e.name), input: checkFailedInput(e.refresh_command, result.output), output: { environments: runs } });
      }
      return ends(PASS, { note: m().environmentRefreshed(stage.name, environmentsOf(project.id).map((e) => e.name).join(', ')), output: { environments: runs } });
    },
  },
  [STEP.wait]: {
    run: async ({ task, stage }) => {
      if (task.wake) { setTask(task.id, { wake: null }, false); return ends(PASS, { note: m().waitOver(stage.name) }); }
      if (stage.settings?.until?.trim()) return waitUntil(task, stage);
      const minutes = Number(stage.settings?.minutes);
      if (!Number.isFinite(minutes) || minutes <= 0 || minutes > MAX_WAIT_MINUTES) return holds(m().waitNotSet(stage.name, MAX_WAIT_MINUTES));
      return waits(Date.now() + minutes * MINUTE_MS);
    },
  },
  [STEP.request]: { trial: true, tryOut: triedRequest, run: async ({ task, stage }) => requestStep(task, stage) },
  [STEP.own]: { run: async ({ task, stage }) => commandStep(task, stage) },
  [STEP.condition]: { trial: true, run: async ({ task, stage }) => conditionStep(task, stage) },
  [STEP.switch]: { trial: true, run: async ({ task, stage }) => switchStep(task, stage) },
  [STEP.join]: { run: ({ task, project, stage }) => joinStep(task, project, stage) },
  [STEP.take]: { inWorktree: true, run: ({ task, project, stage }) => takeStep(task, project, stage) },
  [STEP.call]: { run: async ({ task, stage }) => callStep(task, stage) },
  [STEP.each]: { run: async ({ task, stage }) => eachStep(task, stage) },
  [STEP.service]: {
    trial: true,
    tryOut: triedAction,
    run: async ({ task, stage }) => {
      if (task.wake) setTask(task.id, { wake: null }, false);
      return serviceStep(task, stage, { since: stepStarted(task.id), woken: !!task.wake, withinMs: policyOf(stage).timeoutMs || CHECKS_WITHIN_MS });
    },
  },
  [STEP.pull]: {
    inWorktree: true,
    run: ({ task, project, stage }) => {
      setTask(task.id, { activity: m().pullOpening(stage.name), heartbeat: Date.now() }, false);
      return pullStep(task, project, stage);
    },
  },
  [STEP.checks]: {
    inWorktree: true,
    run: ({ task, stage }) => {
      awake(task, m().checksReading(stage.name));
      return checksStep(task, stage, stepStarted(task.id), policyOf(stage).timeoutMs || CHECKS_WITHIN_MS);
    },
  },
  [STEP.refresh]: {
    inWorktree: true,
    run: ({ task, project, stage }) => {
      awake(task, m().refreshReading(stage.name));
      return refreshStep(getTask(task.id) ?? task, stage, { project, since: stepStarted(task.id), withinMs: policyOf(stage).timeoutMs || CHECKS_WITHIN_MS });
    },
  },
  [STEP.sync]: {
    inWorktree: true,
    run: ({ task, project, stage, at }) => {
      awake(task, m().syncReading(stage.name));
      return syncStep(project, getTask(task.id) ?? task, stage, at);
    },
  },
  [STEP.fresh]: {
    inWorktree: true,
    run: ({ task, project, stage }) => {
      awake(task, m().freshReading(stage.name));
      return freshGate(getTask(task.id) ?? task, project, stage);
    },
  },
  [STEP.watch]: {
    inWorktree: true,
    run: ({ task, stage }) => {
      awake(task, m().watchReading(stage.name));
      return watchStep(getTask(task.id) ?? task, stage);
    },
  },
  [STEP.push]: {
    run: async ({ task, project, stage }) => {
      const remote = stage.settings?.remote?.trim() || DEFAULT_REMOTE;
      setTask(task.id, { activity: m().pushing(remote, project.base_branch), heartbeat: Date.now() }, false);
      let access = NO_ACCESS;
      try {
        access = await accessOf(project.repo_path, remote, task);
        await gitWith(project.repo_path, access.env, ['push', remote, project.base_branch]);
      } catch (e) { return holds(m().pushFailed(remote, access.hide(e instanceof Error ? e.message : String(e)))); }
      return ends(PASS, { note: m().pushed(remote, project.base_branch) });
    },
  },
};
export const dockSteps = definePlugin({
  id: 'duckdock.performers',
  name: 'Built-in step performers',
  register(api) { for (const [kind, run] of Object.entries(DUCKDOCK_STEPS)) api.perform(kind, run); },
});
export const idleSteps = (project: Project) => stepRuns().filter(([, step]) => step.idle?.(project)).map(([kind]) => kind);
