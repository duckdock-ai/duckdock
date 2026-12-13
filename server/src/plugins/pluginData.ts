import { existsSync, readdirSync, rmSync } from 'node:fs';
import { forgetPluginState, forgetSettingsStartingWith, forgetTaskExt, pluginsWithState, pluginsWithTaskExt, settingKeysStartingWith, stateRowsOf, taskExtRowsOf } from '../db.js';
import { closePluginStore, pluginDataDir, pluginDataRoot } from './store.js';
import { SETTINGS_PREFIX, settingsPrefixOf } from './settings.js';

export interface PluginData { id: string; files: boolean; state_rows: number; task_values: number; settings: number }

const withFiles = (): string[] => (existsSync(pluginDataRoot()) ? readdirSync(pluginDataRoot(), { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name) : []);
const settingOwner = (key: string) => key.slice(SETTINGS_PREFIX.length).split('.')[0] ?? '';

export function pluginDataOf(id: string): PluginData {
  return { id, files: existsSync(pluginDataDir(id)), state_rows: stateRowsOf(id), task_values: taskExtRowsOf(id), settings: settingKeysStartingWith(settingsPrefixOf(id)).length };
}

export function forgetPluginData(id: string): PluginData {
  const had = pluginDataOf(id);
  closePluginStore(id);
  rmSync(pluginDataDir(id), { recursive: true, force: true });
  forgetPluginState(id);
  forgetTaskExt(id);
  forgetSettingsStartingWith(settingsPrefixOf(id));
  return had;
}

export function dataWithoutPlugin(installed: string[]): PluginData[] {
  const ownsSetting = (key: string) => installed.some((id) => key.startsWith(settingsPrefixOf(id)));
  const fromSettings = settingKeysStartingWith(SETTINGS_PREFIX).filter((key) => !ownsSetting(key)).map(settingOwner);
  const owners = new Set([...withFiles(), ...pluginsWithState(), ...pluginsWithTaskExt(), ...fromSettings].filter((id) => id && !installed.includes(id)));
  return [...owners].sort().map(pluginDataOf);
}
