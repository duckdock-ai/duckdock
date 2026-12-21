import type { Options } from '@anthropic-ai/claude-agent-sdk';

export const SHOWN_DEFAULT = 'claude-opus-5-5';
export const OFFERED_MODELS = [
  { value: 'default', resolvedModel: SHOWN_DEFAULT, displayName: 'Default (recommended)', description: 'Opus 5.5 · Best for everyday, complex tasks' },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', description: 'Most efficient for simpler tasks' },
];

interface QueryInput { prompt: unknown; options?: Options }
const modelList = () => Object.assign((async function* () {})(), { supportedModels: async () => OFFERED_MODELS });

export function listingModels<I extends QueryInput, R>(run: (input: I) => R): (input: I) => R | ReturnType<typeof modelList> {
  return (input) => (input.options?.systemPrompt === undefined ? modelList() : run(input));
}
