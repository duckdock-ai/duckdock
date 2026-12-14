export const JOIN_WAITS = ['all', 'first'] as const;
export type JoinWait = (typeof JOIN_WAITS)[number];
export const JOIN_GATHERS = ['list', 'fields'] as const;
export const JOIN_FILES = ['apart', 'together'] as const;
export const JOIN_SWITCH = ['off', 'on'] as const;
export const JOIN_RETURN = 'changes';
export const JOIN_CONFLICT = 'conflict';

export const BRANCH_STATE = { arrived: 'arrived', skipped: 'skipped', failed: 'failed', stopped: 'stopped', live: 'live' } as const;
export type BranchState = (typeof BRANCH_STATE)[keyof typeof BRANCH_STATE];
export type BranchEnd = { state: typeof BRANCH_STATE.arrived; returned: boolean } | { state: Exclude<BranchState, typeof BRANCH_STATE.arrived> };

export const JOIN_VERDICT = { wait: 'wait', pass: 'pass', return: 'return', fail: 'fail' } as const;
export type JoinVerdict = (typeof JOIN_VERDICT)[keyof typeof JOIN_VERDICT];
export interface JoinRules { wait: JoinWait; returns: boolean }

const arrivedOf = (ends: BranchEnd[]) => ends.flatMap((end) => (end.state === BRANCH_STATE.arrived ? [end] : []));
const has = (ends: BranchEnd[], state: BranchState) => ends.some((end) => end.state === state);

function decided(arrived: { returned: boolean }[], rules: JoinRules): JoinVerdict {
  return rules.returns && arrived.some((end) => end.returned) ? JOIN_VERDICT.return : JOIN_VERDICT.pass;
}

export function joinVerdict(ends: BranchEnd[], rules: JoinRules): JoinVerdict {
  const arrived = arrivedOf(ends);
  if (rules.wait === 'first' && arrived.length) return decided(arrived.slice(0, 1), rules);
  if (has(ends, BRANCH_STATE.live)) return JOIN_VERDICT.wait;
  if (has(ends, BRANCH_STATE.failed)) return JOIN_VERDICT.fail;
  return decided(arrived, rules);
}

export const joinRules = (settings: Record<string, string> | undefined): JoinRules => ({ wait: settings?.wait === 'first' ? 'first' : 'all', returns: settings?.returns === 'on' });
export const isBlind = (settings: Record<string, string> | undefined): boolean => settings?.blind === 'on';
export const joinsFiles = (settings: Record<string, string> | undefined): boolean => settings?.files === 'together';
export const combinesFields = (settings: Record<string, string> | undefined): boolean => settings?.gather === 'fields';

const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const blindLabel = (at: number): string => LABELS[at] ?? String(at + 1);
