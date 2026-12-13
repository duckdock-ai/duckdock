import type { Project, State, Task } from '../platform/api';
import { useSyncExternalStore, type ComponentType } from 'react';
import { hasSlots, registerSlot, unregisterPluginSlots, type SlotOptions, type SlotProps } from '../platform/slots';

export const LOAD_FAILED = 'LOAD_FAILED';
export const NO_REGISTER = 'NO_REGISTER';

export interface PageProps { state: State; project?: Project | undefined; tasks: Task[]; file: string | null; onFile: (file: string | null) => void; copy: string | null; onCopy: (copy: string | null) => void; notify: (message: string) => void }
const pages = new Map<string, ComponentType<PageProps>>();
const failures = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version += 1; for (const listen of listeners) listen(); };

export function register(plugin: string, component: ComponentType<PageProps>): void {
  failures.delete(plugin);
  pages.set(plugin, component);
  changed();
}

export function failed(plugin: string, why: string): void { failures.set(plugin, why); changed(); }
export const registered = (plugin: string): boolean => pages.has(plugin) || hasSlots(plugin);

export function forget(plugin: string): void {
  pages.delete(plugin);
  failures.delete(plugin);
  unregisterPluginSlots(plugin);
  changed();
}

const onRegistry = (listen: () => void) => { listeners.add(listen); return () => { listeners.delete(listen); }; };
export function usePluginPage(plugin: string): { page: ComponentType<PageProps> | undefined; failure: string | undefined } {
  useSyncExternalStore(onRegistry, () => version);
  return { page: pages.get(plugin), failure: failures.get(plugin) };
}

export interface PluginRegistry {
  register: (plugin: string, component: ComponentType<PageProps>) => void;
  registerSlot: (plugin: string, slot: string, component: ComponentType<SlotProps>, options?: SlotOptions) => void;
}
export const pluginRegistry: PluginRegistry = { register, registerSlot };
