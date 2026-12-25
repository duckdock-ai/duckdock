import { Component, Fragment, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';

export const SHELL_SLOTS = ['rail', 'header-right', 'status', 'overlay'] as const;
export const PAGE_SLOTS = ['mine', 'board', 'pipelines', 'agents', 'memory', 'code', 'review', 'customize', 'settings', 'chat'].flatMap((page) => [`${page}:top`, `${page}:bottom`]);
export const DATA_SLOTS = ['task:tab', 'render:<language>', 'step:<step type>', 'view:<extension>'] as const;

export type SlotProps = Record<string, unknown>;
export interface SlotOptions { label?: string }
export interface SlotEntry { plugin: string; component: ComponentType<SlotProps>; options: SlotOptions }

const slots = new Map<string, SlotEntry[]>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version += 1; for (const listen of listeners) listen(); };

export function registerSlot(plugin: string, slot: string, component: ComponentType<SlotProps>, options: SlotOptions = {}): void {
  slots.set(slot, [...(slots.get(slot) ?? []).filter((entry) => entry.plugin !== plugin), { plugin, component, options }]);
  changed();
}

export function unregisterPluginSlots(plugin: string): void {
  for (const [slot, entries] of slots) {
    const kept = entries.filter((entry) => entry.plugin !== plugin);
    if (kept.length) slots.set(slot, kept); else slots.delete(slot);
  }
  changed();
}

export const slotEntries = (slot: string): SlotEntry[] => slots.get(slot) ?? [];
export const hasSlots = (plugin: string): boolean => [...slots.values()].some((entries) => entries.some((entry) => entry.plugin === plugin));
export const onSlots = (listen: () => void): (() => void) => { listeners.add(listen); return () => { listeners.delete(listen); }; };

export function useSlot(slot: string): SlotEntry[] {
  useSyncExternalStore(onSlots, () => version);
  return slotEntries(slot);
}

interface GuardState { failed: boolean }
export class PluginGuard extends Component<{ plugin: string; children: ReactNode }, GuardState> {
  override state: GuardState = { failed: false };
  static getDerivedStateFromError(): GuardState { return { failed: true }; }
  override componentDidCatch(error: Error) { console.warn(`[plugins] ${this.props.plugin}: ${error.message}`); }
  override render() { return this.state.failed ? null : this.props.children; }
}

export function PluginSlot({ name, props = {}, fallback }: { name: string; props?: SlotProps; fallback?: ReactNode }) {
  const entries = useSlot(name);
  if (!entries.length) return fallback ? <Fragment>{fallback}</Fragment> : null;
  return <>{entries.map(({ plugin, component: Shown }) => <PluginGuard key={plugin} plugin={plugin}><Shown {...props} /></PluginGuard>)}</>;
}
