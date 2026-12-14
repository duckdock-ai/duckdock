import { z } from 'zod';
import { readJson } from '../platform/stored.js';

const PATTERN_CHARS = 200;
const WHY_CHARS = 200;
const LEVEL_CHARS = 40;
const RISK_PATHS_MAX = 50;
export const riskPathsShape = z.array(z.object({ pattern: z.string().trim().min(1).max(PATTERN_CHARS), level: z.string().trim().min(1).max(LEVEL_CHARS), why: z.string().trim().max(WHY_CHARS).default('') })).max(RISK_PATHS_MAX);
export type RiskPath = z.infer<typeof riskPathsShape>[number];
export const riskPathsOf = (stored: string): RiskPath[] => readJson(stored, riskPathsShape, []);

const escaped = (text: string) => text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
export function globMatches(pattern: string, path: string): boolean {
  const source = pattern.split('**').map((part) => part.split('*').map((piece) => escaped(piece).replace(/\?/g, '[^/]')).join('[^/]*')).join('.*');
  return new RegExp(`^${source}$`).test(path);
}
