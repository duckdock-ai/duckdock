import { m } from '../../platform/i18n.js';
import type { GuardVerdict, RunSpec } from './types.js';

export function failsClosed(guard: RunSpec['guard']): RunSpec['guard'] {
  return async (tool, input, counted): Promise<GuardVerdict> => {
    try { return await guard(tool, input, counted); }
    catch (error) { return { allow: false, reason: m().guardFailed(error instanceof Error ? error.message : String(error)) }; }
  };
}
