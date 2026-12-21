export const PERMISSION_TEMPLATES = ['read', 'ask', 'auto', 'full'] as const;
export type PermissionTemplate = (typeof PERMISSION_TEMPLATES)[number];
export const isPreset = (name: string): name is PermissionTemplate => PERMISSION_TEMPLATES.some((one) => one === name);
