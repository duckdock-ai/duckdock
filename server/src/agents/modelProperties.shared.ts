export const PROPERTY_SOURCES = ['user', 'server', 'catalog', 'assumed'] as const;
export type PropertySource = (typeof PROPERTY_SOURCES)[number];
export interface Sourced<T> { value: T; source: PropertySource }
export interface ModelProperties { model: string; window: Sourced<number>; tools: Sourced<boolean>; images: Sourced<boolean> }
export interface ChosenProperties { window?: number; tools?: boolean; images?: boolean }
export const PROPERTY_NAMES = ['window', 'tools', 'images'] as const;
