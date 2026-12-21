export const MAP_STATUS = { empty: 'empty', building: 'building', ready: 'ready', partial: 'partial', failed: 'failed' } as const;
export type MapStatus = (typeof MAP_STATUS)[keyof typeof MAP_STATUS];
export const PASS = { skip: 'SKIP', partial: 'PARTIAL_UPDATE', architecture: 'ARCHITECTURE_UPDATE', full: 'FULL_UPDATE' } as const;
export type PassClass = (typeof PASS)[keyof typeof PASS];
export const TIER = { compiler: 'compiler', lsp: 'lsp', syntax: 'syntax', none: 'none' } as const;
export type Tier = (typeof TIER)[keyof typeof TIER];
export const MAP_NODE = { file: 'file', symbol: 'symbol' } as const;
export type MapNodeKind = (typeof MAP_NODE)[keyof typeof MAP_NODE];
export const FILE_ID_PREFIX = 'file:';
export const CONF = { extracted: 'extracted', inferred: 'inferred' } as const;
export type Confidence = (typeof CONF)[keyof typeof CONF];
export const UNREAD = { noProject: 'no_project', failed: 'failed', limit: 'limit', syntax: 'syntax_error' } as const;
export type UnreadReason = (typeof UNREAD)[keyof typeof UNREAD];
export const BASE_MOVE = { merge: 'merge', sync: 'sync', external: 'external', project: 'project', asked: 'asked' } as const;
export type BaseMove = (typeof BASE_MOVE)[keyof typeof BASE_MOVE];
export interface Unread { file: string; reason: UnreadReason }
