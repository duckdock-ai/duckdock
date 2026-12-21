export const SERVER_KINDS = ['ollama', 'lmstudio', 'llamacpp', 'openai', 'anthropic'] as const;
export type ServerKind = (typeof SERVER_KINDS)[number];
export type Found = { found: true; kind: ServerKind; base_url: string; runtime: string; models: string[]; embedding: string[]; added_v1: boolean } | { found: false; reason: 'nothing' | 'key' | 'no_models' };
