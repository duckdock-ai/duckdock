export const UPDATE_REPOSITORY = { owner: 'duckdock-ai', repo: 'duckdock' } as const;

export type UpdateFeed =
  | { provider: 'github'; owner: string; repo: string }
  | { provider: 'generic'; url: string };

export const feedOf = (override: string | undefined): UpdateFeed => (override ? { provider: 'generic', url: override } : { provider: 'github', ...UPDATE_REPOSITORY });
