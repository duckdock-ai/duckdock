import { HOOK_EVENTS } from '../../agents/adapters/duckdock/pluginHooks.js';
import { CODEX_HOOK_EVENTS } from '../../agents/adapters/codexHooks.js';
import type { Contents } from './formats.js';

export const RUNTIMES = ['claude-code', 'duckdock', 'codex'] as const;
type Runtime = (typeof RUNTIMES)[number];
export interface PartReach { part: 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp'; runtimes: Runtime[]; event?: string }

const FIRED: Record<Runtime, ReadonlySet<string> | null> = { 'claude-code': null, duckdock: new Set(HOOK_EVENTS), codex: new Set(CODEX_HOOK_EVENTS) };
const firedOn = (event: string, runs: boolean): Runtime[] => RUNTIMES.filter((runtime) => runtime === 'claude-code' || (runs && FIRED[runtime]?.has(event) === true));
const whole = (part: PartReach['part'], count: number): PartReach[] => (count ? [{ part, runtimes: [...RUNTIMES] }] : []);

export function reachOf(contents: Pick<Contents, 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp'>): PartReach[] {
  const events = [...new Set(contents.hooks.map((hook) => hook.event))].map((event) => ({ event, runtimes: firedOn(event, contents.hooks.filter((hook) => hook.event === event).every((hook) => hook.runs)) }));
  const partly = events.filter((one) => one.runtimes.length < RUNTIMES.length);
  return [
    ...whole('skills', contents.skills.length), ...whole('commands', contents.commands.length), ...whole('agents', contents.agents.length),
    ...whole('hooks', events.length - partly.length), ...partly.map((one): PartReach => ({ part: 'hooks', runtimes: one.runtimes, event: one.event })),
    ...whole('mcp', contents.mcp.length),
  ];
}
