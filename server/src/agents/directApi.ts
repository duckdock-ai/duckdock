import type { Connection } from '../db.js';
import { anthropicApi } from './anthropicApi.js';
import { openaiApi } from './openaiApi.js';
import { openaiChatApi } from './openaiChatApi.js';
import type { DirectApi, Reached } from './sdkApi.js';
import { DUCKDOCK_RUNTIME } from './providers.shared.js';

export { DUCKDOCK_RUNTIME } from './providers.shared.js';

export type { Answered, Asked, DirectApi, ListedModel } from './sdkApi.js';

const byRuntime = (): Record<string, DirectApi> => ({ 'claude-code': anthropicApi, codex: openaiApi, [DUCKDOCK_RUNTIME]: openaiChatApi });
export const directApiOf = (connection: (Reached & Pick<Connection, 'runtime'>) | undefined): DirectApi | null => {
  const api = connection ? byRuntime()[connection.runtime] : undefined;
  return api && connection && api.reaches(connection) ? api : null;
};
