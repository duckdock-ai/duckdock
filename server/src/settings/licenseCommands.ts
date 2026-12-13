import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { certFromEnv, keepCert, license, readCert, type License } from './license.js';

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
const settable = () => { if (certFromEnv()) throw new CommandError('conflict', m().licenseFromEnv); };

export const licenseShow = define({
  name: 'license.show', effect: 'read', description: 'The license of this DuckDock: the plan, who it was issued to, until when, which paid features it turns on and their limits. Without a license the plan is Community: everything for one person on this machine.',
  input: z.object({}),
  run: (): License => license(),
});

export const licenseActivate = define({
  name: 'license.activate', lead: 'never', effect: 'write', description: 'Put in a license certificate. It is checked by its signature on this machine; nothing is sent anywhere.',
  input: z.object({ cert: z.string().trim().min(1) }),
  run: ({ cert }, actor): License => {
    manage(actor);
    settable();
    const read = readCert(cert);
    if (!read) throw new CommandError('invalid', m().licenseBad);
    if (read.expires <= Date.now()) throw new CommandError('invalid', m().licenseExpired);
    keepCert(cert);
    announce({ type: 'state' });
    return license();
  },
});

export const licenseRemove = define({
  name: 'license.remove', effect: 'destructive', description: 'Take the license certificate out. Paid features stop: with shared access only the owner keeps coming in.',
  input: z.object({}),
  run: (_, actor): License => {
    manage(actor);
    settable();
    keepCert('');
    announce({ type: 'state' });
    return license();
  },
});
