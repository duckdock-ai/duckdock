import type { Edit } from '../lib/fixture.js';
import type { Grade, GradeContext } from '../lib/grade.js';

export type Entry = { kind: 'task'; title: string; description: string } | { kind: 'chat'; text: string };

export interface KnowledgeSeed { kind: 'decision' | 'note'; title: string; body: string }

export interface PipelineStepSeed { name: string; type: string; agent?: string; settings?: Record<string, string> }

export interface PipelineSeed { name: string; purpose: string; steps: PipelineStepSeed[] }

export interface Reference { edits: Edit[]; context: Partial<GradeContext> }

export interface BatteryTask {
  id: string;
  about: string;
  entry: Entry;
  fixture: Edit[];
  checkCommand: string;
  knowledge: KnowledgeSeed[];
  pipelines: PipelineSeed[];
  routeOnly: boolean;
  timeoutMs: number;
  grade: (context: GradeContext) => Promise<Grade>;
  reference: Reference;
}

export const MINUTE_MS = 60_000;

export const checkWith = (testFile: string) => `cd server && bun run typecheck && bun test ${testFile}`;
