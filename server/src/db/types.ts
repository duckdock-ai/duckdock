import type { PipelineLayout, Stage } from '../shapes/pipeline.shared.js';
import type { StepPins } from '../shapes/trial.shared.js';
import type { ChatMessage } from './chat.js';
import type { Notice } from './notices.js';
import type { Task, TaskEvent } from './schema/tasks.js';

export { type Project, type ViewRow } from './schema/projects.js';
export { type Agent } from './schema/agents.js';
export { AUTONOMIES, STATUSES, TASK_KINDS, type Autonomy, type Status, type Task, type TaskEvent, type TaskKind } from './schema/tasks.js';
export type { PipelineLayout, Stage, StageKind } from '../shapes/pipeline.shared.js';
export { START, END } from '../shapes/pipeline.shared.js';
export interface PipelineEdge { from: string; to: string; on: string }
export interface Point { x: number; y: number }
export interface Pipeline {
  id: string; name: string; purpose: string; stages: Stage[]; edges: PipelineEdge[]; max_loops: number; created: number;
  layout: PipelineLayout;
  published_id: string | null;
  failure_flow_id?: string | null;
  version_id?: string;
  inputs: StartForm | null;
  pins?: StepPins;
}
export type StartForm = Record<string, unknown>;

declare module '../platform/bus.js' {
  interface AnnouncedEntities { task: Task; event: TaskEvent; message: ChatMessage; notice: Notice; pipeline: Pipeline }
}
