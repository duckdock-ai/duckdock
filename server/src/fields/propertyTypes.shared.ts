export const PROPERTY_TYPES = ['select', 'text', 'number', 'date', 'checkbox'] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
