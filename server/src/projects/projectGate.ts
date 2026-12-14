import { z } from 'zod';
import { COMBINE, OPERATORS } from '../shapes/condition.shared.js';
import { readJson } from '../platform/stored.js';

export const GATE_BLOCKS = 'on';

const CRITERIA_MAX = 20;
export const projectGateShape = z.object({
  criteria: z.array(z.object({ left: z.string(), operator: z.enum(OPERATORS), right: z.string() })).max(CRITERIA_MAX),
  combine: z.enum(COMBINE).default('all'),
  block: z.boolean().default(false),
});
export type ProjectGate = z.infer<typeof projectGateShape>;
const NO_PROJECT_GATE: ProjectGate = { criteria: [], combine: 'all', block: false };
export const projectGateOf = (stored: string): ProjectGate => readJson(stored, projectGateShape, NO_PROJECT_GATE);
export const gateSettings = (gate: ProjectGate): Record<string, string> => (gate.criteria.length ? { criteria: JSON.stringify(gate.criteria), criteria_combine: gate.combine, criteria_block: gate.block ? GATE_BLOCKS : 'off' } : {});
