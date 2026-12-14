import { m } from '../../platform/i18n.js';
import type { AgentRuntime, RuntimeNeed } from './types.js';

export const unmetNeeds = (runtime: Pick<AgentRuntime, 'meets'>, needs: RuntimeNeed[]): RuntimeNeed[] => needs.filter((need) => !runtime.meets(need));

export function contractRefusal(runtime: Pick<AgentRuntime, 'meets' | 'label'>, needs: RuntimeNeed[]): string | null {
  const unmet = unmetNeeds(runtime, needs);
  return unmet.length ? m().runtimeCannot(runtime.label, unmet.map((need) => m().runtimeNeed[need])) : null;
}
