import { KEPT_BRANCH_SETTING } from '../shapes/keptBranch.shared.js';
import { STEP } from '../shapes/steps.shared.js';
import { pluginFieldsOf, taskBadges, type ShownBadge } from '../fields/taskExtensions.js';
import { taskProps } from '../fields/properties.js';
import { getProject, pendingAccept, pullsOfTask, shownPull, shownWatch, type Task } from '../db.js';
import type { WatchShown } from '../shapes/pullWatch.shared.js';
import { flowOf } from '../flows/flow.js';
import { awaitsDecision, skipsDelivery, stepsAhead } from '../flows/dispatcher.js';
import { livesFirst, type PullShown } from '../shapes/pulls.shared.js';
import { statusOf } from '../fields/statuses.js';
import { taskPulse } from '../agents/pulse.js';
import { steerable, steeredNow } from '../flows/agentRun.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { authorName, waitingOf, type Waiting } from '../people/waiting.js';
import { taskEvidence } from '../flows/evidenceCommands.js';
import type { EvidenceShown } from '../flows/evidence.js';
import { gateOf, NO_GATE, type Gate } from '../flows/gate.js';
import { decisionBreaks } from '../flows/decisions.js';
import type { DecisionBreak } from '../shapes/decisions.shared.js';

export interface TaskView extends Task {
  status_id: string;
  badges: ShownBadge[];
  ahead: { name: string; kind: string }[];
  pulls: PullShown[];
  watch: WatchShown | null;
  accept_label: string;
  kept_branch: string;
  return_label: string;
  author_name: string;
  waiting: Waiting | null;
  decides: boolean;
  pulse: Pulse | null;
  steers: boolean;
  steered: boolean;
  fields_damaged: string[];
  fields_off: { key: string; value: string }[];
  evidence: EvidenceShown[];
  gate: Gate;
  breaks: DecisionBreak[];
  skips_delivery: boolean;
  accepting: number | null;
  hosting: boolean;
}

const HOSTING_STEPS: string[] = [STEP.push, STEP.pull, STEP.checks];
const acceptDue = (taskId: string): number | null => pendingAccept(taskId)?.due ?? null;

const atDecision = (task: Task, decides: boolean): Pick<TaskView, 'gate' | 'breaks'> => (decides ? { gate: gateOf(task), breaks: decisionBreaks(task.id) } : { gate: NO_GATE, breaks: [] });

export function shown(task: Task): TaskView {
  const project = getProject(task.project_id);
  const flow = task.pipeline_id ? flowOf(task) : undefined;
  const status_id = project ? statusOf(task, project, flow ?? null).id : task.status;
  const stage = task.status === 'review' ? flow?.stages.find((s) => s.id === task.stage_id) : undefined;
  const asked = stage?.settings;
  const fields = pluginFieldsOf(task);
  const decides = awaitsDecision(task);
  return { ...task, props: JSON.stringify({ ...taskProps(task), ...fields.values }), fields_damaged: fields.damaged, fields_off: fields.off, status_id, pulls: livesFirst(pullsOfTask(task.id).map(shownPull)), watch: shownWatch(task.id), accept_label: asked?.accept?.trim() ?? '', return_label: asked?.back?.trim() ?? '', kept_branch: asked?.[KEPT_BRANCH_SETTING] ?? '', ahead: project && task.status === 'review' ? stepsAhead(task, project).map((s) => ({ name: s.name, kind: s.kind })) : [], author_name: authorName(task), waiting: waitingOf(task), decides, evidence: task.status === 'review' ? taskEvidence(task) : [], ...atDecision(task, decides), skips_delivery: task.status !== 'done' && skipsDelivery(task), pulse: taskPulse(task.id), steers: steerable(task.id), steered: steeredNow(task.id), badges: taskBadges(task), accepting: acceptDue(task.id), hosting: HOSTING_STEPS.some((kind) => kind === stage?.kind) };
}
