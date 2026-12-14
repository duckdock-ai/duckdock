import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { GITHUB_API, GITHUB_SITE, appJwt, mintToken, openPull, pushEnv, readBotEnv, readKey, redact, revokeToken, type Repository } from './bot-github.js';

const ROOT = resolve(import.meta.dirname, '..');
const MANIFEST_REPOSITORY = /^github:([\w.-]+)\/([\w.-]+)$/;
const PROTECTED_BRANCHES = ['main', 'HEAD'];
const MILLISECONDS = 1000;

const Args = z.object({ title: z.string().trim().min(1, '--title is required'), body: z.string().optional(), 'body-file': z.string().optional(), base: z.string().trim().min(1) });

function manifestRepository(): Repository {
  const manifest = z.object({ repository: z.string() }).parse(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')));
  const match = MANIFEST_REPOSITORY.exec(manifest.repository);
  if (!match?.[1] || !match[2]) throw new Error('package.json has no repository like github:owner/name');
  return { owner: match[1], name: match[2] };
}

function git(args: string[], env: Record<string, string> = {}): { code: number; out: string } {
  const ran = Bun.spawnSync(['git', ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' });
  return { code: ran.exitCode, out: `${ran.stdout.toString()}${ran.stderr.toString()}`.trim() };
}

function currentBranch(): string {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).out;
  if (PROTECTED_BRANCHES.includes(branch)) throw new Error(`On ${branch}: switch to the branch the pull request is for`);
  return branch;
}

function push(repository: Repository, branch: string, token: string) {
  const ran = git(['push', `${GITHUB_SITE}/${repository.owner}/${repository.name}.git`, `HEAD:refs/heads/${branch}`], pushEnv(token));
  if (ran.out) process.stderr.write(`${redact(ran.out, token)}\n`);
  if (ran.code !== 0) throw new Error(`git push failed with code ${ran.code}`);
}

async function main() {
  const { values } = parseArgs({ options: { title: { type: 'string' }, body: { type: 'string' }, 'body-file': { type: 'string' }, base: { type: 'string', default: 'main' } } });
  const args = Args.parse(values);
  const body = args['body-file'] ? readFileSync(args['body-file'], 'utf8') : (args.body ?? '');
  const settings = readBotEnv(process.env);
  const repository = manifestRepository();
  const branch = currentBranch();
  const jwt = appJwt(settings.appId, readKey(settings.keyFile), Math.floor(Date.now() / MILLISECONDS));
  const { token } = await mintToken({ api: GITHUB_API, jwt, repository });
  try {
    push(repository, branch, token);
    const pull = await openPull({ api: GITHUB_API, token, repository, head: branch, base: args.base, title: args.title, body });
    process.stderr.write(`author: ${pull.author}\n`);
    process.stdout.write(`${pull.url}\n`);
  } finally {
    await revokeToken(GITHUB_API, token);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
