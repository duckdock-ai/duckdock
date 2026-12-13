import type { ComponentType } from 'react';
import type { PluginSdk } from './sdk';

export interface DuckDockPluginRegistry {
  register(plugin: string, component: ComponentType): void;
  registerSlot(plugin: string, slot: string, component: ComponentType<Record<string, unknown>>, options?: { label?: string }): void;
}
export type DuckDockPluginSdk = PluginSdk;
