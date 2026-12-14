import { execFileSync } from 'node:child_process';
import type { Command } from 'commander';
import { root, say } from '../lib/env.js';
import { stableReleases } from '../lib/releases.js';
import { EXIT, Expected, hint, label, printJson, wantsJson } from '../lib/output.js';
import { manager } from '../lib/service.js';

const DETACHED = 'HEAD';
const RELEASE_TAGS = 'v[0-9]*';

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quietly = (...args: string[]) => { try { return git(...args); } catch { return null; } };
const step = (title: string, cmd: string, args: string[]) => { console.log(`→ ${title}`); execFileSync(cmd, args, { cwd: root, stdio: 'inherit' }); };

interface Standing { branch: string | null; release: string | null; commit: string; follows: string | null; newest: string | null; behind: number; dirty: boolean }

function onRelease(fetch: boolean): Pick<Standing, 'release' | 'follows' | 'newest' | 'behind'> {
  if (fetch) quietly('fetch', '--quiet', '--tags');
  const release = stableReleases(quietly('tag', '--points-at', 'HEAD') ?? '')[0] ?? null;
  const newest = stableReleases(git('tag', '--list', RELEASE_TAGS, '--sort=-v:refname'))[0] ?? null;
  return { release, follows: newest ? 'releases' : null, newest, behind: newest && newest !== release ? 1 : 0 };
}

function onBranch(fetch: boolean): Pick<Standing, 'release' | 'follows' | 'newest' | 'behind'> {
  const follows = quietly('rev-parse', '--abbrev-ref', '@{upstream}');
  if (fetch && follows) git('fetch', '--quiet');
  return { release: null, follows, newest: null, behind: follows ? Number(git('rev-list', '--count', `HEAD..${follows}`)) : 0 };
}

function standing(fetch: boolean): Standing {
  const head = git('rev-parse', '--abbrev-ref', 'HEAD');
  const branch = head === DETACHED ? null : head;
  return { branch, commit: git('rev-parse', '--short', 'HEAD'), dirty: git('status', '--porcelain') !== '', ...(branch ? onBranch(fetch) : onRelease(fetch)) };
}

const at = (now: Standing) => `${now.branch ?? now.release ?? 'no branch'} ${now.commit}`;
const news = (now: Standing) => (now.newest ? `Release ${now.newest} is out` : `${now.behind} new commit(s) on ${now.follows ?? ''}`);

function take(now: Standing) {
  if (now.newest) step(`Taking release ${now.newest}`, 'git', ['checkout', '--quiet', '--detach', `refs/tags/${now.newest}`]);
  else step(`Taking ${now.behind} commit(s) from ${now.follows ?? ''}`, 'git', ['pull', '--ff-only', '--quiet']);
  step('Installing dependencies', 'bun', ['install', '--frozen-lockfile']);
  step('Building the interface', 'bun', ['run', '--filter', '@duckdock/web', 'build']);
}

export function registerUpdate(program: Command) {
  const update = program.command('update').description('Update DuckDock to the newest release, or along its git branch, and restart it')
    .option('--dry-run', 'Say what would happen and change nothing').option('--no-restart', 'Leave the running service as it is').option('--json', 'Print JSON')
    .action((opts: { dryRun?: boolean; restart: boolean; json?: boolean }) => {
      const now = standing(true);
      if (!now.follows) throw new Expected(now.branch ? `The branch ${now.branch} follows no remote branch: there is nowhere to update from.` : 'This checkout is on no branch and the repository has no releases: there is nowhere to update from.', [now.branch ? 'git branch --set-upstream-to=origin/main' : 'git checkout main']);
      if (now.dirty) throw new Expected('The checkout has changes of its own; an update would mix with them.', ['git status']);
      if (wantsJson(opts) && opts.dryRun) { printJson({ ...now, would_update: now.behind > 0 }); return; }
      if (!now.behind) { console.log(`DuckDock is up to date (${at(now)}).`); return; }
      if (opts.dryRun) { console.log(`${news(now)}. An update would take it, install dependencies, build the interface${opts.restart ? ' and restart the service' : ''}.`); return; }
      take(now);
      const service = (() => { try { return manager(); } catch { return null; } })();
      if (opts.restart && service?.state().running) { console.log('→ Restarting the service'); service.stop(); service.start(); }
      else hint('Next', say('server restart'));
      console.log(`DuckDock is now at ${at(standing(false))}.`);
    });
  update.command('status').description('Whether there is something to update to').option('--json', 'Print JSON')
    .action((opts: { json?: boolean }) => {
      const now = standing(true);
      if (wantsJson(opts)) { printJson(now); return; }
      label(now.branch ? 'Branch' : 'Release', at(now));
      label('Follows', now.follows ?? 'nothing');
      label('Behind', `${now.behind ? news(now) : 'nothing new'}${now.dirty ? ' · the checkout has changes of its own' : ''}`);
      if (now.behind) { hint('Next', say('update')); process.exitCode = EXIT.incomplete; }
    });
}
