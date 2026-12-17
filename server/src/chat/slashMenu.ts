import { commands } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { slashAvailable, type SlashEntry } from './slashList.shared.js';

export interface SlashShown extends SlashEntry { about: string; args: string; heading: string; say: string | null }

export function slashMenu(): SlashShown[] {
  const words = m().slash;
  const known = new Set(commands().map((one) => one.name));
  return slashAvailable(known).map((one) => ({ ...one, about: words.about[one.name] ?? one.name, args: words.args[one.name] ?? '', heading: words.groups[one.group] ?? one.group, say: words.say[one.name] ?? null }));
}
