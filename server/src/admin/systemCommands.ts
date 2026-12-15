import { z } from 'zod';
import { CommandError, define, mayManage, run, type Actor } from '../platform/command.js';
import { configSet } from '../settings/config.js';
import { backupDatabase } from '../db.js';
import { m } from '../platform/i18n.js';
import { newOperatorKey, operatorKeyIssued } from '../chat/operator.js';


function manager(actor: Actor) {
  if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
}

const settingValue = z.union([z.string(), z.number(), z.boolean()]).nullable().transform((v) => String(v ?? ''));

export const settingsSet = define({
  name: 'settings.set', grants: true, effect: 'write', description: 'Change several settings of DuckDock itself at once: a record of setting keys to their new values.',
  input: z.record(z.string(), settingValue),
  run: (input, actor) => {
    manager(actor);
    for (const [key, value] of Object.entries(input)) run(configSet, { key, value }, actor);
  },
});

export const backupCreate = define({
  name: 'backup.create', effect: 'write', description: 'Make a copy of the database now. Returns the path of the file.',
  input: z.object({}),
  run: (_, actor) => { manager(actor); return { file: backupDatabase() }; },
});

export const operatorAccessGet = define({
  name: 'operatorAccess.get', lead: 'never', effect: 'read', description: 'Whether a key for an outside agent to connect to DuckDock on behalf of the operator has been issued. The key itself is shown only once, when it is issued.',
  input: z.object({}),
  run: (_, actor) => { manager(actor); return { key: '', issued: operatorKeyIssued() }; },
});

export const operatorAccessRotate = define({
  name: 'operatorAccess.rotate', lead: 'never', effect: 'destructive', description: 'Issue the key an outside agent connects with. It is shown once; the earlier key stops working.',
  input: z.object({}),
  run: (_, actor) => { manager(actor); return { key: newOperatorKey(), issued: true }; },
});
