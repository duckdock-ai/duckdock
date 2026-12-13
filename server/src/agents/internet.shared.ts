export const INTERNET = ['open', 'off'] as const;
export type Internet = (typeof INTERNET)[number];
export const INTERNET_OFF: Internet = 'off';
