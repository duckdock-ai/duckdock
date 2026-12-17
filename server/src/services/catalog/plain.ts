import { OWN_OAUTH, OWN_SERVICE, type ServiceField, type ServiceSpec } from '../services.shared.js';
import { app, bearer, token } from './fields.js';

const ownOauth: ServiceField[] = [{ key: 'url', placeholder: 'https://api.example.com/me' }, { key: 'auth_url', placeholder: 'https://example.com/oauth/authorize' }, { key: 'token_url', placeholder: 'https://example.com/oauth/token' }, { key: 'scope', placeholder: 'read write' }, ...app];

export const plainServices: ServiceSpec[] = [
  { id: 'figma', category: 'docs', about: { en: 'Read files, frames and comments of designs' }, name: 'Figma', icon: 'figma', popular: false, site: 'https://www.figma.com/settings', fields: [token], auth: { kind: 'headers', headers: { 'x-figma-token': '{token}' } }, test: { method: 'GET', url: 'https://api.figma.com/v1/me' } },
  { id: 'sentry', category: 'deploy', about: { en: 'Read errors and issues of your projects' }, name: 'Sentry', icon: 'sentry', popular: false, site: 'https://sentry.io/settings/account/api/auth-tokens/', fields: [token], auth: bearer, test: { method: 'GET', url: 'https://sentry.io/api/0/' } },
  { id: 'vercel', category: 'deploy', about: { en: 'Projects and deployments, and their logs' }, name: 'Vercel', icon: 'vercel', popular: false, site: 'https://vercel.com/account/tokens', fields: [token], auth: bearer, test: { method: 'GET', url: 'https://api.vercel.com/v2/user' } },
  { id: 'cloudflare', category: 'deploy', about: { en: 'Zones, DNS, Workers and storage' }, name: 'Cloudflare', icon: 'cloudflare', popular: false, site: 'https://dash.cloudflare.com/profile/api-tokens', fields: [token], auth: bearer, test: { method: 'GET', url: 'https://api.cloudflare.com/client/v4/user/tokens/verify', mustBeTrue: 'success' } },
  { id: 'stripe', category: 'payments', about: { en: 'Customers, payments and subscriptions' }, name: 'Stripe', icon: 'stripe', popular: false, site: 'https://dashboard.stripe.com/apikeys', fields: [{ key: 'api_key', secret: true, placeholder: 'rk_…' }], auth: { kind: 'headers', headers: { authorization: 'Bearer {api_key}' } }, test: { method: 'GET', url: 'https://api.stripe.com/v1/balance' } },
  { id: OWN_OAUTH, name: '', popular: true, site: '', fields: ownOauth, auth: bearer, test: { method: 'GET', url: '{url}' }, oauth: { authUrl: '{auth_url}', tokenUrl: '{token_url}', scope: '{scope}', fields: ownOauth, apps: '' } },
  { id: OWN_SERVICE, name: '', popular: true, site: '', fields: [{ key: 'url', placeholder: 'https://api.example.com/me' }, { key: 'header_name', placeholder: 'Authorization' }, { key: 'header_value', secret: true, placeholder: 'Bearer …' }], auth: { kind: 'headers', headers: { '{header_name}': '{header_value}' } }, test: { method: 'GET', url: '{url}' } },
];
