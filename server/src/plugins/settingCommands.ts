import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { manage, named, shownOne } from './folder.js';
import { pluginSettingsView, savePluginSettings } from './settings.js';

export const pluginSettings = define({
  name: 'plugin.settings',
  effect: 'read',
  description: 'The settings of a plugin: the shape of its form, the values set, and for each secret only whether it is set.',
  input: named,
  run: ({ id }, actor) => {
    manage(actor);
    shownOne(id);
    const view = pluginSettingsView(id);
    if (!view) throw new CommandError('not_found', m().pluginNoSettings(id));
    return view;
  },
});

export const pluginConfigure = define({
  name: 'plugin.configure',
  effect: 'write',
  lead: 'ask',
  description: 'Change the settings of a plugin. A secret left empty keeps the stored one. The values are checked against the plugin\'s own shape.',
  input: z.object({ id: z.string(), values: z.record(z.string(), z.unknown()) }),
  run: ({ id, values }, actor) => {
    manage(actor);
    shownOne(id);
    const saved = savePluginSettings(id, values);
    if ('problems' in saved) throw new CommandError('invalid', saved.problems.join('; '));
    return pluginSettingsView(id);
  },
});
