import type { Edit, Source } from '../lib/fixture.js';
import type { Grade, GradeContext } from '../lib/grade.js';
import type { Instance } from '../duckdock.js';
import type { LeadMode } from '../drive.js';

export type Entry = { kind: 'task'; title: string; description: string; pipeline?: string; skills?: string[] } | { kind: 'chat'; text: string };

export interface KnowledgeSeed { kind: 'decision' | 'note'; title: string; body: string }

export interface PipelineStepSeed { name: string; type: string; agent?: string; settings?: Record<string, string>; next?: Record<string, string> }

export interface PipelineSeed { name: string; purpose: string; steps: PipelineStepSeed[] }

export interface Reference { edits: Edit[]; patch?: string; context: Partial<GradeContext> }

export interface ScriptedCall { name: string; input: Record<string, unknown> }
export interface ScriptedTurn { text?: string; calls?: ScriptedCall[] }
export interface ScriptedPart { marker: string; turns: ScriptedTurn[]; fromMarker?: true }
export interface AlsoTask { title: string; description: string; pipeline?: string }

export interface BatteryTask {
  id: string;
  about: string;
  entry: Entry;
  mode?: LeadMode;
  source?: Source;
  fixture: Edit[];
  checkCommand: string;
  prepareCommand?: string;
  script?: ScriptedTurn[];
  scripts?: ScriptedPart[];
  maxApprovals?: number;
  also?: AlsoTask[];
  knowledge: KnowledgeSeed[];
  pipelines: PipelineSeed[];
  routeOnly: boolean;
  draftOnly?: boolean;
  leadOnly?: true;
  workspace?: 'own';
  setUp?: (instance: Instance, projectId: string) => Promise<void>;
  archive?: unknown;
  timeoutMs: number;
  grade: (context: GradeContext) => Promise<Grade>;
  reference: Reference;
}

export const MINUTE_MS = 60_000;

export const checkWith = (testFile: string) => `cd server && bun run typecheck && bun test ${testFile}`;

export const smallChangeSteps = (): PipelineStepSeed[] => [{ name: 'Build', type: 'work', agent: 'Coder', settings: { lessons: 'off' } }, { name: 'Project check', type: 'check' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }];
