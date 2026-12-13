export const WAYS = ['local', 'token', 'api_key', 'endpoint'] as const;
export type Way = (typeof WAYS)[number];
