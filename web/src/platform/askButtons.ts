export const REFUSE = 'refuse';
export const STOP = 'stop';
const ONCE = 'once';
const WIDEST_HERE = 'project';
const NO_ENTER_KINDS = new Set(['host', 'unsandboxed']);

export interface AskButtons { allow: string | null; here: string | null; scopes: string[]; deny: string | null; stop: string | null }

export function askButtons(options: string[]): AskButtons {
  const granting = options.filter((one) => one !== REFUSE && one !== STOP);
  const allow = granting.includes(ONCE) ? ONCE : (granting[0] ?? null);
  const scopes = granting.filter((one) => one !== allow);
  const here = scopes.includes(WIDEST_HERE) ? WIDEST_HERE : (scopes[0] ?? null);
  return { allow, here, scopes, deny: options.includes(REFUSE) ? REFUSE : null, stop: options.includes(STOP) ? STOP : null };
}

export const keyedChoices = (buttons: AskButtons): string[] => [buttons.allow, buttons.here, buttons.deny, buttons.stop].filter((one): one is string => one !== null);

export function choiceForKey(buttons: AskButtons, kind: string, key: string): string | null {
  if (key === 'Enter') return NO_ENTER_KINDS.has(kind) ? null : buttons.allow;
  if (key === 'Escape') return buttons.deny ?? buttons.stop;
  const digit = Number(key);
  return Number.isInteger(digit) && digit > 0 ? (keyedChoices(buttons)[digit - 1] ?? null) : null;
}
