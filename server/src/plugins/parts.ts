import { getSetting, setSetting } from '../db.js';
import { listOf, readJson } from '../platform/stored.js';
import { z } from 'zod';
import { mount, note, pluginNamed, unmount, type Mounted } from './host.js';
import { definePlugin, type Plugin } from './plugin.js';
import type { PluginTab, PluginUi } from './ui.shared.js';

const PARTS_OFF = 'parts_off';
interface Part { plugin: Plugin; about: string; tab: PluginTab }

const PARTS: Part[] = [
  {
    plugin: definePlugin({ id: 'duckdock.code', name: 'Code', register() { return undefined; } }),
    about: 'The Code page: the files of the project, the changes of its tasks and the place a file reference opens in.',
    tab: { view: 'code', title: { en: 'Code', ru: 'Код' }, icon: 'code', position: 'after:memory', hidden: false },
  },
];

const off = (): string[] => readJson(getSetting(PARTS_OFF) ?? '[]', listOf(z.string()), []);
const partNamed = (id: string) => PARTS.find((part) => part.plugin.id === id);
const idle = (part: Part): Mounted => ({ id: part.plugin.id, name: part.plugin.name ?? part.plugin.id, version: '', source: 'part', state: 'off', error: '', steps: [], performs: [], services: [], commands: [], tools: [], hooks: [], tasks: [], settings: false, store: false });

export function mountParts(): void {
  const stopped = off();
  for (const part of PARTS) { if (stopped.includes(part.plugin.id)) note(idle(part)); else mount(part.plugin, 'part'); }
}

export const isPart = (id: string): boolean => partNamed(id) !== undefined;
export const partAbout = (id: string): string => partNamed(id)?.about ?? '';

export function partUi(id: string): PluginUi | null {
  const part = partNamed(id);
  return part && pluginNamed(id)?.state === 'on' ? { entry: '', tab: part.tab, slots: [] } : null;
}

export function turnPart(id: string, on: boolean): void {
  const part = partNamed(id);
  if (!part) return;
  if (on && pluginNamed(id)?.state !== 'on') mount(part.plugin, 'part');
  if (!on) unmount(id);
  setSetting(PARTS_OFF, JSON.stringify(on ? off().filter((one) => one !== id) : [...new Set([...off(), id])]));
}
