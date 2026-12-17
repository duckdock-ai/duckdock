export const MODEL_SETUPS = ['quality', 'cost'] as const;
export type ModelSetup = (typeof MODEL_SETUPS)[number];
const LEAD_EFFORT = 'chat_effort';
const EFFORT_OF = { quality: 'high', cost: 'low' } as const satisfies Record<ModelSetup, string>;

export const patchOf = (setup: ModelSetup): Record<string, string> => ({ [LEAD_EFFORT]: EFFORT_OF[setup] });
export const modelSetupOf = (effort: string): ModelSetup | null => MODEL_SETUPS.find((one) => EFFORT_OF[one] === effort) ?? null;
