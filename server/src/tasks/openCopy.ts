import { existsSync } from 'node:fs';
import { z } from 'zod';
import { CommandError, define, isPerson } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { mode } from '../people/people.ee.js';
import { canOpenOnDesktop, desktopBarred, holdBack, openOnDesktop } from '../platform/opener.js';
import { reach } from './reach.js';

export const opensFolders = (): boolean => mode() === 'local' && canOpenOnDesktop();

export const taskOpenCopy = define({
  name: 'task.open_copy',
  lead: 'never',
  effect: 'read',
  description: 'Open the working copy of a task in the file manager of the machine DuckDock runs on. Only for the person sitting at that machine.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().roleForbids);
    const task = reach(id, actor);
    if (!task.worktree || !existsSync(task.worktree)) throw new CommandError('not_found', m().noWorkingCopy);
    if (desktopBarred()) { holdBack(task.worktree); throw new CommandError('invalid', m().noDesktopHere); }
    if (!opensFolders()) throw new CommandError('invalid', m().noFolderOpener);
    openOnDesktop(task.worktree);
    return { opened: task.worktree };
  },
});
