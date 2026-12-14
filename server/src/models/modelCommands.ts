import { ends, holds, type Ended, type Held } from '../shapes/stepResult.shared.js';
import { z } from 'zod';
import { chartsOf, getProject, planOf, saveChart, savePlan, type Stage, type Task } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, forbiddenText, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { reachableTask } from '../people/taskAccess.js';
import { changeMap, pathsOf, removesLines } from './changeMap.js';
import { proofsOf } from './coverage.js';
import { codeAbout, codeOverview, findingsOf, projectGraph } from './projectGraph.js';
import { FINDING } from './codeGraph.shared.js';
import { PLAN_ACTIONS } from '../shapes/plan.shared.js';
import { codeGraphAt, serverPlaceOf } from './codeGraph.js';
import { baseTexts, git, taskDiff } from '../platform/git.js';
import { checkModels, type ModelRun } from './check.js';
import { confirm, driftOf, readModel } from './manifest.js';
import type { StoredChart } from '../shapes/statechart.shared.js';
import { CHECKER, installChecker, MIN_JAVA, modelTool, WrongDownload, type Tool } from './tool.js';

export const modelsFailedInput = (found: string) => `DuckDock checked the project's models and the check failed. Work through each one and do not weaken a rule to make it pass.\n\n${found}`;

const PASSED = 'pass';
const FAILED = 'fail';
const MAX_FOLDER_CHARS = 300;
const MODEL_TIMEOUT_MS = 600_000;
const folder = z.string().trim().min(1).max(MAX_FOLDER_CHARS);

const lacking = (tool: Extract<Tool, { ready: false }>) => tool.lacks.map((lack) => ({ lack, text: m().modelToolLacks[lack](MIN_JAVA, tool.javaVersion ?? 0, CHECKER.name) }));
const toolLack = (tool: Extract<Tool, { ready: false }>): string => m().modelToolMissing(lacking(tool).map((one) => one.text).join(' '));

function keep(at: { project_id: string; task_id: string | null }, runs: ModelRun[]): void {
  for (const run of runs) saveChart({ ...at, path: run.path, title: run.title, passed: run.passed, chart: run.chart, output: run.output });
  if (runs.length) announce({ type: 'charts', project_id: at.project_id });
}

const kept = (runs: ModelRun[]) => runs.map(({ path, title, passed, command, output }) => ({ path, title, passed, command, output }));

async function checked(task: Task, at: string, timeoutMs: number): Promise<ModelRun[] | { lack: string }> {
  if (!task.worktree) return { lack: m().noWorktree };
  const tool = await modelTool();
  const { runs, needsTool } = await checkModels(task.worktree, at, tool, timeoutMs);
  keep({ project_id: task.project_id, task_id: task.id }, runs);
  const failed = runs.some((run) => !run.passed);
  if (needsTool && !failed && !tool.ready) return { lack: toolLack(tool) };
  return runs;
}

export async function modelStep(task: Task, stage: Stage, timeoutMs: number): Promise<Ended | Held> {
  const at = stage.settings?.folder?.trim();
  if (!at) return holds(m().modelNotSet(stage.name));
  const runs = await checked(task, at, timeoutMs || MODEL_TIMEOUT_MS);
  if ('lack' in runs) return holds(runs.lack);
  if (!runs.length) return holds(m().modelsNotFound(stage.name, at));
  const output = { runs: kept(runs) };
  const failed = runs.filter((run) => !run.passed);
  if (!failed.length) return ends(PASSED, { note: m().modelsPassed(stage.name, runs.length), output });
  return ends(FAILED, { note: m().modelsFailed(stage.name, failed.map((run) => run.title).join(', ')), input: modelsFailedInput(failed.map((run) => `## ${run.title} (${run.path})\n${run.output}`).join('\n\n')), output });
}

export const modelCheck = define({
  name: 'model.check',
  effect: 'write',
  description: 'Check the models of a task\'s working copy with the model checker: every file ending in .model.json under folder (or that one file). For each model it says whether its rules hold, and when one is broken, the shortest path to the break as numbered steps. It refuses to count a pass when a file the model describes changed after the model was last confirmed. A chart of each model is drawn into the task: the whole system when the rules hold, the path to the break when one does not.',
  input: z.object({ task_id: z.string(), folder }),
  run: async ({ task_id, folder: at }, actor) => {
    const task = reachableTask(task_id, actor);
    const runs = await checked(task, at, MODEL_TIMEOUT_MS);
    if ('lack' in runs) throw new CommandError('conflict', runs.lack);
    if (!runs.length) throw new CommandError('not_found', m().modelsNotFound('', at));
    return kept(runs);
  },
});

export const modelConfirm = define({
  name: 'model.confirm',
  effect: 'write',
  description: 'Record that a model describes the code as it is now: stamps every file named in "covers" of the model\'s .model.json into its "synced". Call it only after reading those files and bringing the model in line with them; until then model.check refuses to count the model.',
  input: z.object({ task_id: z.string(), path: folder }),
  run: ({ task_id, path }, actor) => {
    const task = reachableTask(task_id, actor);
    if (!task.worktree) throw new CommandError('invalid', m().noWorktree);
    const model = readModel(task.worktree, path);
    if ('fault' in model) throw new CommandError('invalid', model.fault);
    const missing = confirm(task.worktree, model);
    if (missing.length) throw new CommandError('invalid', m().modelCoversMissing(missing.map((d) => d.file).join(', ')));
    return { confirmed: model.manifest.covers };
  },
});

const WHOLE_REPO = '.';
const project = (id: string) => { const found = getProject(id); if (!found) throw new CommandError('not_found', m().projectMissing); return found; };

export const modelCharts = define({
  name: 'model.charts',
  effect: 'read',
  description: "The statecharts of a project: one per checked model, with its regions, states in the reader's words, the rules found broken and the shortest path to each. `stale` says the code a model describes changed after the model was last confirmed.",
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }): StoredChart[] => {
    const { repo_path } = project(project_id);
    return chartsOf(project_id).map((chart) => {
      const model = readModel(repo_path, chart.path);
      if ('fault' in model) return { ...chart, stale: false, covers: [] };
      return { ...chart, stale: driftOf(repo_path, model.manifest).length > 0, covers: model.manifest.covers };
    });
  },
});

export const taskChangeMap = define({
  name: 'task.change_map',
  effect: 'read',
  description: "The map of what a task changed in the code: every function, method, class and top-level value the task added or changed, plus the functions that use them and the functions they use, with who uses whom. Every added or changed function, method and class carries `proof`: `test` when code in a test file reaches it through uses, `model` when a model names its file in `covers`, `both`, or `none`; `bare` counts those with `none`. This is reach read from the code, not a run of the tests. `unread` lists changed files the analysis does not read.",
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }, actor) => {
    const task = reachableTask(task_id, actor);
    if (!task.worktree) throw new CommandError('invalid', m().noWorktree);
    const owner = project(task.project_id);
    const diff = await taskDiff(owner, task);
    const isolation = serverPlaceOf(owner, task.worktree, task);
    const graph = await codeGraphAt(task.worktree, diff, undefined, isolation);
    const asked = { plan: planOf(task.id), proofs: proofsOf(task.worktree, graph) };
    if (!graph.analysed || !removesLines(diff)) return changeMap(graph, diff, { ...asked, before: null });
    const texts = await baseTexts(owner, task, pathsOf(diff));
    return changeMap(graph, diff, { ...asked, before: { graph: await codeGraphAt(task.worktree, diff, texts, isolation), texts } });
  },
});

const MAX_PLAN_ITEMS = 60;
const MAX_WHY_CHARS = 300;
const planItem = z.object({
  file: z.string().trim().min(1).max(MAX_FOLDER_CHARS),
  name: z.string().trim().min(1).max(MAX_FOLDER_CHARS),
  action: z.enum(PLAN_ACTIONS),
  why: z.string().trim().min(1).max(MAX_WHY_CHARS),
});

export const taskPlan = define({
  name: 'task.plan',
  effect: 'write',
  description: "Say which code a task is going to add and change, before writing it: one item per function, method, class or top-level value, with its file (path from the repository root), its name (a method as Class.method), add, change or remove, and one sentence of why. DuckDock draws the plan on the map of the code and later shows what was done as planned, what was not done and what was done beyond the plan. Calling it again replaces the plan.",
  input: z.object({ task_id: z.string(), items: z.array(planItem).min(1).max(MAX_PLAN_ITEMS) }),
  run: ({ task_id, items }, actor) => {
    const task = reachableTask(task_id, actor);
    savePlan(task.id, items);
    announce({ type: 'task', task });
    return { planned: items.length };
  },
});

const projectCode = async (id: string) => { const root = project(id).repo_path; return projectGraph(await codeGraphAt(root, await git(root, 'status', '--porcelain').catch(() => ''), undefined, null)); };

export const projectCodeWhole = define({
  name: 'project.code_whole',
  effect: 'read',
  lead: 'never',
  description: "Every declaration of a project's code and every use between them, with the findings. It is large: the interface draws the project map from it. An agent asks project.code_about instead.",
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => projectCode(project_id),
});

export const projectCodeAbout = define({
  name: 'project.code_about',
  effect: 'read',
  description: "Ask the graph of a project's code instead of searching text. Without `about`: the areas (folders of source files), the uses between them, and the findings: `loop`, two areas using each other (`ids` from the side with fewer uses, `count` uses); `ring`, three or more areas in a circle (`ids` start at its weakest use); `upside`, a settled area using a far less settled one; `hub`, a declaration many use; `wide`, a function using many; `unused`, a function nothing uses (`tested`: only tests use it); `large`, a long function (`count` lines). Findings between areas list in `via` the uses that hold them, on the side to cut. The overview lists the first of each kind (the rest counted in `findings_not_listed`); `findings` set to a kind lists all of it. With `about` set to an area, folder, file or declaration (`path#name`): what is inside, what outside uses it, what it uses. Findings become work grouped by place, never a task per finding: one story, a task per area or set of files changed together, each finding a criterion the graph can check, small ones in one task, `needs` for order. TypeScript and JavaScript are read; a use through a string or a dynamic import is not seen.",
  input: z.object({ project_id: z.string(), about: z.string().trim().max(MAX_FOLDER_CHARS).default(''), findings: z.enum(FINDING).optional() }),
  run: async ({ project_id, about, findings }) => {
    const graph = await projectCode(project_id);
    if (findings) return findingsOf(graph, findings);
    return about ? codeAbout(graph, about) : codeOverview(graph);
  },
});

export const modelReview = define({
  name: 'model.review',
  effect: 'write',
  description: "Check every model in a project's repository (files ending in .model.json) and redraw the project's statecharts from the result.",
  input: z.object({ project_id: z.string(), folder: folder.default(WHOLE_REPO) }),
  run: async ({ project_id, folder: at }) => {
    const { repo_path } = project(project_id);
    const tool = await modelTool();
    const { runs, needsTool } = await checkModels(repo_path, at, tool, MODEL_TIMEOUT_MS);
    if (needsTool && !tool.ready) throw new CommandError('conflict', toolLack(tool));
    keep({ project_id, task_id: null }, runs);
    return kept(runs);
  },
});

const toolState = async () => {
  const tool = await modelTool();
  return { ready: tool.ready, lacking: tool.ready ? [] : lacking(tool), checker: CHECKER.name, version: CHECKER.version, java: tool.javaVersion };
};

export const modelToolState = define({
  name: 'model.tool',
  effect: 'read',
  description: 'Whether this machine can check models: the Java it has and whether the model checker is installed.',
  input: z.object({}),
  run: () => toolState(),
});

export const modelInstall = define({
  name: 'model.install',
  effect: 'write',
  description: 'Install the model checker: download its pinned release into DuckDock\'s own folder and verify the file before keeping it. Java is not installed by DuckDock.',
  input: z.object({}),
  run: async (_, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', forbiddenText());
    try { await installChecker(); } catch (e) {
      if (e instanceof WrongDownload) throw new CommandError('conflict', m().modelDownloadFailed(CHECKER.url, e.message));
      throw e;
    }
    return toolState();
  },
});
