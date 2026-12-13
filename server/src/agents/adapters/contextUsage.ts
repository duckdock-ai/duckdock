import type { SDKControlGetContextUsageResponse } from '@anthropic-ai/claude-agent-sdk';

export interface MeasuredPart { name: string; tokens: number; kind?: string; loaded?: boolean }
export interface Measured { total: number; parts: MeasuredPart[]; systemTools: MeasuredPart[]; mcpTools: MeasuredPart[]; promptSections: MeasuredPart[] }

const measuredList = (list: { name: string; tokens: number; isLoaded?: boolean }[] | undefined): MeasuredPart[] => (list ?? []).map((one) => ({ name: one.name, tokens: one.tokens, ...(one.isLoaded === undefined ? {} : { loaded: one.isLoaded }) })).sort((a, b) => b.tokens - a.tokens);
export const measuredOf = (usage: SDKControlGetContextUsageResponse): Measured => ({
  total: usage.totalTokens,
  parts: usage.categories.filter((part) => part.tokens > 0 && part.kind !== 'free' && part.kind !== 'buffer').map((part) => ({ name: part.name, tokens: part.tokens, kind: part.kind })),
  systemTools: measuredList(usage.systemTools), mcpTools: measuredList(usage.mcpTools), promptSections: measuredList(usage.systemPromptSections),
});
