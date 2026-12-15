export const PERMISSION_TEMPLATES = ['strict', 'normal', 'trusted'] as const;
export type PermissionTemplate = (typeof PERMISSION_TEMPLATES)[number];
