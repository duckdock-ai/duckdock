import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { CommandError, define, isPerson } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { mode } from '../people/people.ee.js';
import { reach } from './reach.js';

const OPENERS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'open', win32: 'explorer', linux: 'xdg-open' };
export const opensFolders = (): boolean => mode() === 'local' && !!OPENERS[process.platform];

export const taskOpenCopy = define({
  name: 'task.open_copy',
  lead: 'never',
  effect: 'read',
  description: 'Open the working copy of a task in the file manager of the machine DuckDock runs on. Only for the person sitting at that machine.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().roleForbids);
    const opener = OPENERS[process.platform];
    if (!opener || mode() !== 'local') throw new CommandError('invalid', m().noFolderOpener);
    const task = reach(id, actor);
    if (!task.worktree || !existsSync(task.worktree)) throw new CommandError('not_found', m().noWorkingCopy);
    execFile(opener, [task.worktree], () => undefined);
    return { opened: task.worktree };
  },
});
