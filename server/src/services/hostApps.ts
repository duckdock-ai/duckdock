import { z } from 'zod';

export const HOST_SERVICES = ['github', 'gitlab'] as const;
export type HostService = (typeof HOST_SERVICES)[number];
export interface HostApp { clientId: string; slug: string; site: string }

const GITHUB_SITE = 'https://github.com';
const GITHUB_API_ADDRESS = 'https://api.github.com';
const GITLAB_SITE = 'https://gitlab.com';
const DUCKDOCK_GITHUB_APP = { clientId: 'Iv23liPY3OgLRvtFlIIF', slug: 'duckdock-ai' };
const DUCKDOCK_GITLAB_APP = { clientId: 'f24a4fbddc476af9c13c9f13cf2bd09efb8601c64e8eff220e1c9772e08d8b28' };

const env = z.object({
  DUCKDOCK_GITHUB_CLIENT_ID: z.string().trim().optional(),
  DUCKDOCK_GITHUB_APP_SLUG: z.string().trim().optional(),
  DUCKDOCK_GITLAB_CLIENT_ID: z.string().trim().optional(),
  DUCKDOCK_GITHUB_API: z.url().optional(),
}).parse(process.env);

export const GITHUB_API = (env.DUCKDOCK_GITHUB_API ?? GITHUB_API_ADDRESS).replace(/\/+$/, '');

const APPS: Record<HostService, HostApp> = {
  github: { site: GITHUB_SITE, clientId: env.DUCKDOCK_GITHUB_CLIENT_ID || DUCKDOCK_GITHUB_APP.clientId, slug: env.DUCKDOCK_GITHUB_APP_SLUG || DUCKDOCK_GITHUB_APP.slug },
  gitlab: { site: GITLAB_SITE, clientId: env.DUCKDOCK_GITLAB_CLIENT_ID || DUCKDOCK_GITLAB_APP.clientId, slug: '' },
};

export const builtInApp = (service: HostService): HostApp => APPS[service];
export const installUrl = (service: HostService): string => (service === 'github' && APPS.github.slug ? `${GITHUB_SITE}/apps/${APPS.github.slug}/installations/new` : '');
