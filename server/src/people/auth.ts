import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { z } from 'zod';
import { announce, onAnnounced } from '../platform/bus.js';
import { readJson } from '../platform/stored.js';
import { claudeCodeExecutable } from '../platform/serverFiles.js';

export type Provider = 'claude' | 'github' | 'codex';
export const PROVIDERS: Provider[] = ['claude', 'github', 'codex'];

export interface Account {
  provider: Provider;
  installed: boolean;
  signedIn: boolean;
  detail: string;
  expires: number | null;
  login: Login | null;
}

export interface Login {
  running: boolean;
  ok: boolean;
  url: string;
  code: string;
  lines: string[];
  started: number;
}

interface Spec { bin: () => string; login: string[]; install: string }
const SPECS: Record<Provider, Spec> = {
  claude: { bin: claudeCodeExecutable, login: ['auth', 'login'], install: 'npm i -g @anthropic-ai/claude-code' },
  github: { bin: () => 'gh', login: ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https'], install: 'brew install gh' },
  codex: { bin: () => 'codex', login: ['login'], install: 'npm i -g @openai/codex' },
};
export const installHint = (p: Provider) => SPECS[p].install;
export const signInLine = (p: Provider): string => [SPECS[p].bin(), ...SPECS[p].login].join(' ');
export const programOf = (p: Provider): (() => string) => SPECS[p].bin;

const LOGIN_TIMEOUT_MS = 600_000;
const KEPT_LINES = 12;
const exec = (bin: () => string, args: string[], env: Record<string, string> = {}) => new Promise<string>((resolve, reject) =>
  execFile(bin(), args, { timeout: 15000, env: { ...process.env, ...env } }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout + stderr))));

const claudeStatus = z.object({ loggedIn: z.boolean().optional(), authMethod: z.string().optional(), subscriptionType: z.string().optional(), loginExpiresAt: z.string().optional(), email: z.string().optional(), orgName: z.string().optional() });
function claudeAccount(output: string): { signedIn: boolean; account: string; expires: number | null } {
  const s = readJson(output, claudeStatus, {});
  const expires = s.loginExpiresAt ? Date.parse(s.loginExpiresAt) || null : null;
  return s.loggedIn ? { signedIn: true, account: [s.email || s.orgName || s.authMethod, s.subscriptionType].filter(Boolean).join(' · '), expires } : { signedIn: false, account: '', expires: null };
}

const OWN_LOGIN_ONLY = { ANTHROPIC_API_KEY: '' };
export const settingsAt = (dir: string): Record<string, string> => (dir ? { CLAUDE_CONFIG_DIR: dir } : {});
export const claudeSignedIn = (dir = '') => exec(SPECS.claude.bin, ['auth', 'status'], { ...OWN_LOGIN_ONLY, ...settingsAt(dir) }).then(claudeAccount);

export const programVersion = (p: Provider): Promise<string> => exec(SPECS[p].bin, ['--version']);
export const programRuns = (p: Provider): Promise<boolean> => programVersion(p).then(() => true, () => false);

async function status(p: Provider, dir = ''): Promise<{ installed: boolean; signedIn: boolean; detail: string; expires?: number | null }> {
  const installed = await programRuns(p);
  if (!installed) return { installed, signedIn: false, detail: '' };
  try {
    if (p === 'claude') {
      const { signedIn, account, expires } = await claudeSignedIn(dir);
      return { installed, signedIn, detail: account, expires };
    }
    if (p === 'github') {
      const user = (await exec(SPECS.github.bin, ['api', 'user', '--jq', '.login'])).trim();
      return { installed, signedIn: !!user, detail: user };
    }
    const out = (await exec(SPECS.codex.bin, ['login', 'status'])).trim();
    return { installed, signedIn: /logged in/i.test(out) && !/not logged in/i.test(out), detail: out.split('\n')[0] ?? '' };
  } catch {
    return { installed, signedIn: false, detail: '' };
  }
}

const slot = (provider: Provider, dir: string) => `${provider}:${dir}`;
const logins = new Map<string, Login>();
const children = new Map<string, ChildProcessWithoutNullStreams>();
const changed = (provider: Provider) => announce({ type: 'auth', provider });

const ESCAPE = '\u001b';
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
const URL_RE = /https?:\/\/[^\s"'<>]+/;
const CODE_RE = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/;

export const signOutAt = (dir: string) => exec(SPECS.claude.bin, ['auth', 'logout'], settingsAt(dir)).then(() => undefined, () => undefined);
export const accountAt = async (provider: Provider, dir = ''): Promise<Account> => ({ provider, expires: null, ...(await status(provider, dir)), login: logins.get(slot(provider, dir)) ?? null });
export const accounts = (): Promise<Account[]> => Promise.all(PROVIDERS.map((provider) => accountAt(provider)));

export function startLogin(provider: Provider, dir = ''): Login {
  const running = logins.get(slot(provider, dir));
  if (running?.running) return running;
  const spec = SPECS[provider];
  const login: Login = { running: true, ok: false, url: '', code: '', lines: [], started: Date.now() };
  logins.set(slot(provider, dir), login);
  const child = spawn(spec.bin(), spec.login, { env: { ...process.env, NO_COLOR: '1', ...settingsAt(dir) } });
  children.set(slot(provider, dir), child);
  const timer = setTimeout(() => child.kill(), LOGIN_TIMEOUT_MS);

  const read = (chunk: Buffer) => {
    for (const raw of chunk.toString().replace(ANSI, '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      login.lines = [...login.lines, line].slice(-KEPT_LINES);
      login.url ||= line.match(URL_RE)?.[0] ?? '';
      if (provider === 'github') login.code ||= line.match(CODE_RE)?.[0] ?? '';
    }
    changed(provider);
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  child.on('error', (e) => { login.lines = [...login.lines, e.message]; });
  child.on('close', (exit) => {
    clearTimeout(timer);
    children.delete(slot(provider, dir));
    login.running = false;
    login.ok = exit === 0;
    changed(provider);
  });
  if (provider === 'github') child.stdin.write('\n');
  return login;
}

const LINK_WAIT_MS = 20_000;
export function loginWithLink(provider: Provider, dir = ''): Promise<Login> {
  const login = startLogin(provider, dir);
  const shown = () => !!login.url || !login.running;
  if (shown()) return Promise.resolve(login);
  return new Promise((resolve) => {
    const settle = () => { clearTimeout(cap); unwatch(); resolve(login); };
    const cap = setTimeout(settle, LINK_WAIT_MS);
    const unwatch = onAnnounced({ auth: () => { if (shown()) settle(); } });
  });
}

export function loginInput(provider: Provider, text: string, dir = ''): boolean {
  const child = children.get(slot(provider, dir));
  if (!child) return false;
  child.stdin.write(`${text.trim()}\n`);
  return true;
}

export function cancelLogin(provider: Provider, dir = '') {
  children.get(slot(provider, dir))?.kill();
  logins.delete(slot(provider, dir));
  changed(provider);
}
