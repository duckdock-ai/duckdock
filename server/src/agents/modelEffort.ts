import type { MessageCreateParamsNonStreaming } from '@anthropic-ai/sdk/resources/messages';
import type { ReasoningEffort } from 'openai/resources/shared';
import { EFFORT_LEVELS, type Effort } from '../platform/effort.shared.js';
import type { ModelProfile } from './modelLimits.js';

export type ModelShape = Pick<ModelProfile, 'provider' | 'reasoning'> & Partial<Pick<ModelProfile, 'tools' | 'images'>>;
export const UNKNOWN_SHAPE: ModelShape = { provider: null, reasoning: undefined };

export const THINKING_BUDGET_TOKENS: Record<Effort, number> = { low: 4_000, medium: 8_000, high: 16_000, xhigh: 32_000, max: 32_000 };
export const MIN_THINKING_BUDGET_TOKENS = 1_024;
export const ANSWER_RESERVE_TOKENS = 4_096;
const ADAPTIVE_EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const NO_XHIGH_EFFORTS: Effort[] = ['low', 'medium', 'high', 'max'];
const BUDGET_EFFORTS: Effort[] = ['low', 'medium', 'high'];
const OPENAI_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const satisfies readonly Effort[];
const DEFAULT_OPENAI_EFFORTS: Effort[] = ['low', 'medium', 'high'];
const OPENAI_REASONING_MODELS = /^(?:o\d|gpt-[5-9]|codex)/i;
const EFFORT_FIELD_PROVIDERS = new Set(['zai', 'moonshotai']);
const ADAPTIVE_FROM = { major: 4, minor: 6 } as const;
const FIRST_THINKING = { major: 3, minor: 7 } as const;
const OPUS_WITH_EFFORT = { major: 4, minor: 5 } as const;

type AnthropicThinking = Pick<MessageCreateParamsNonStreaming, 'thinking' | 'output_config'>;
interface ClaudeVersion { family: string; major: number; minor: number }

export function claudeVersion(model: string): ClaudeVersion | null {
  const id = model.toLowerCase();
  if (!id.includes('claude')) return null;
  const familyFirst = /(opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?!\d)(?:[.-](\d{1,2})(?!\d))?/.exec(id);
  const versionFirst = /claude-(\d+)(?:[.-](\d{1,2})(?!\d))?-(opus|sonnet|haiku)/.exec(id);
  const family = familyFirst?.[1] ?? versionFirst?.[3];
  const major = Number(familyFirst?.[2] ?? versionFirst?.[1]);
  const minor = Number(familyFirst?.[3] ?? versionFirst?.[2] ?? 0);
  return family && Number.isFinite(major) ? { family, major, minor } : { family: '', major: Infinity, minor: 0 };
}

const known = (values: readonly string[] | undefined): Effort[] => EFFORT_LEVELS.filter((level) => values?.includes(level));

export function effortWithin(effort: Effort, allowed: readonly Effort[]): Effort | null {
  const at = EFFORT_LEVELS.indexOf(effort);
  return allowed.find((level) => EFFORT_LEVELS.indexOf(level) >= at) ?? allowed.at(-1) ?? null;
}

const before = (v: ClaudeVersion, limit: { major: number; minor: number }) => v.major < limit.major || (v.major === limit.major && v.minor < limit.minor);

function budget(effort: Effort, output: number): AnthropicThinking {
  const tokens = Math.min(THINKING_BUDGET_TOKENS[effort], output - ANSWER_RESERVE_TOKENS);
  return tokens >= MIN_THINKING_BUDGET_TOKENS ? { thinking: { type: 'enabled', budget_tokens: tokens } } : {};
}

function claudeThinking(version: ClaudeVersion, effort: Effort, output: number, shape: ModelShape): AnthropicThinking {
  if (before(version, FIRST_THINKING)) return {};
  if (before(version, ADAPTIVE_FROM)) {
    const opus = version.family === 'opus' && version.major === OPUS_WITH_EFFORT.major && version.minor === OPUS_WITH_EFFORT.minor;
    const level = opus ? effortWithin(effort, BUDGET_EFFORTS) : null;
    return { ...budget(effort, output), ...(level ? { output_config: { effort: level } } : {}) };
  }
  const listed = known(shape.reasoning?.efforts);
  const defaults = version.major === ADAPTIVE_FROM.major && version.minor === ADAPTIVE_FROM.minor ? NO_XHIGH_EFFORTS : ADAPTIVE_EFFORTS;
  const level = effortWithin(effort, listed.length ? listed : defaults);
  return { thinking: { type: 'adaptive' }, ...(level ? { output_config: { effort: level } } : {}) };
}

export function anthropicThinking(model: string, effort: Effort | undefined, output: number, shape: ModelShape): AnthropicThinking {
  if (!effort) return {};
  const version = claudeVersion(model);
  if (version) return claudeThinking(version, effort, output, shape);
  if (!shape.reasoning) return {};
  const level = shape.provider && EFFORT_FIELD_PROVIDERS.has(shape.provider) ? effortWithin(effort, known(shape.reasoning.efforts)) : null;
  return { ...budget(effort, output), ...(level ? { output_config: { effort: level } } : {}) };
}

export function openaiEffort(model: string, effort: Effort | undefined, shape: ModelShape): ReasoningEffort | null {
  if (!effort || shape.reasoning === null) return null;
  if (shape.reasoning === undefined && !OPENAI_REASONING_MODELS.test(model)) return null;
  const listed = known(shape.reasoning?.efforts).filter((level) => OPENAI_EFFORTS.some((one) => one === level));
  const level = effortWithin(effort, listed.length ? listed : DEFAULT_OPENAI_EFFORTS);
  return OPENAI_EFFORTS.find((one) => one === level) ?? null;
}

const OPENAI_EFFORT_PROVIDERS = new Set(['openai', 'azure']);
export function chatEffort(model: string, effort: Effort | undefined, shape: ModelShape): ReasoningEffort | null {
  if (shape.provider && OPENAI_EFFORT_PROVIDERS.has(shape.provider)) return openaiEffort(model, effort, shape);
  const listed = known(shape.reasoning?.efforts).filter((level) => OPENAI_EFFORTS.some((one) => one === level));
  if (!effort || !listed.length) return null;
  const level = effortWithin(effort, listed);
  return OPENAI_EFFORTS.find((one) => one === level) ?? null;
}
