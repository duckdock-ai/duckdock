import type { Connection } from '../db.js';
import { anthropicApi } from './anthropicApi.js';
import { openaiApi } from './openaiApi.js';
import type { DirectApi, Reached } from './sdkApi.js';

export type { Answered, Asked, DirectApi, ListedModel } from './sdkApi.js';

export const DUCKDOCK_RUNTIME = 'duckdock';
const BY_RUNTIME: Record<string, DirectApi> = { 'claude-code': anthropicApi, codex: openaiApi };
export const directApiOf = (connection: (Reached & Pick<Connection, 'runtime'>) | undefined): DirectApi | null => {
  const api = connection ? BY_RUNTIME[connection.runtime] : undefined;
  return api && connection && api.reaches(connection) ? api : null;
};
