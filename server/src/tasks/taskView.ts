import { pluginFieldsOf, taskBadges, type ShownBadge } from '../fields/taskExtensions.js';
import { taskProps } from '../fields/properties.js';
import { getProject, type Task } from '../db.js';
import { flowOf } from '../flows/flow.js';
import { awaitsDecision, stepsAhead } from '../flows/dispatcher.js';
import { pullOf, type PullState } from '../flows/hosting.js';
import { STEP } from '../shapes/steps.shared.js';
import { statusOf } from '../fields/statuses.js';
import { taskPulse } from '../agents/pulse.js';
import { steerable } from '../flows/agentRun.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { authorName, waitingOf, type Waiting } from '../people/waiting.js';
import { taskEvidence } from '../flows/evidenceCommands.js';
import type { EvidenceShown } from '../flows/evidence.js';
import { gateOf, NO_GATE, type Gate } from '../flows/gate.js';

export interface TaskView extends Task {
  status_id: string;
  badges: ShownBadge[];
  ahead: { name: string; kind: string }[];
  pull: PullState | null;
  accept_label: string;
  return_label: string;
  author_name: string;
  waiting: Waiting | null;
  decides: boolean;
  pulse: Pulse | null;
  steers: boolean;
  fields_damaged: string[];
  fields_off: { key: string; value: string }[];
  evidence: EvidenceShown[];
  gate: Gate;
}

export function shown(task: Task): TaskView {
  const project = getProject(task.project_id);
  const flow = task.pipeline_id ? flowOf(task) : undefined;
  const status_id = project ? statusOf(task, project, flow ?? null).id : task.status;
  const asked = task.status === 'review' ? flow?.stages.find((s) => s.id === task.stage_id)?.settings : undefined;
  const pull = flow?.stages.some((s) => s.kind === STEP.pull) ? pullOf(task.id) : null;
  const fields = pluginFieldsOf(task);
  const decides = awaitsDecision(task);
  return { ...task, props: JSON.stringify({ ...taskProps(task), ...fields.values }), fields_damaged: fields.damaged, fields_off: fields.off, status_id, pull, accept_label: asked?.accept?.trim() ?? '', return_label: asked?.back?.trim() ?? '', ahead: project && task.status === 'review' ? stepsAhead(task, project).map((s) => ({ name: s.name, kind: s.kind })) : [], author_name: authorName(task), waiting: waitingOf(task), decides, evidence: task.status === 'review' ? taskEvidence(task) : [], gate: decides ? gateOf(task) : NO_GATE, pulse: taskPulse(task.id), steers: steerable(task.id), badges: taskBadges(task) };
}
