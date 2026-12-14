import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CANARY_KEEP, CHANNEL_OF, CLAIM_SCHEMA, CONTROLLER_REF, CONTROLLER_WORKFLOW, RELEASE_LINES, STABLE_TAG,
  canariesNewestFirst, canariesToPrune, canaryCore, canaryStamp, canaryTag, gateFailures, jobsToRun, laneFlags, lanesOfFlags,
  newestStable, nextAttempt, parseClaim, parseList, payloadOf, platformsOf, policyOfTag, selectLanes,
  type CanaryClaim, type Needs, type Policy, type StableClaim,
} from './release-rules.js';

const ROOT = resolve(import.meta.dirname, '..');
const SHA = /^[0-9a-f]{40}$/;
const ACTIVE_RUN = ['queued', 'in_progress', 'waiting', 'pending', 'requested'];
const RUN_LIST_LIMIT = '50';

function refuse(message: string): never {
  process.stderr.write(`release: ${message}\n`);
  process.exit(1);
}

function run(command: string[], input?: string): string {
  const ran = Bun.spawnSync(command, { cwd: ROOT, stdin: input === undefined ? 'ignore' : new TextEncoder().encode(input), stdout: 'pipe', stderr: 'pipe' });
  if (ran.exitCode !== 0) throw new Error(`${command.join(' ')}: ${ran.stderr.toString().trim()}`);
  return ran.stdout.toString().trim();
}

const attempt = (command: string[]): string | null => { try { return run(command); } catch { return null; } };
const git = (...args: string[]) => run(['git', ...args]);
const say = (line: string) => process.stdout.write(`${line}\n`);

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((one) => one.startsWith(`--${name}=`))?.slice(name.length + '--='.length);
const apply = flag('apply');

function env(name: string): string {
  const value = process.env[name];
  if (!value) refuse(`${name} is not set`);
  return value;
}

function repository(): string {
  return process.env.GITHUB_REPOSITORY ?? run(['gh', 'repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
}

function emit(values: Record<string, string>) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `${lines.join('\n')}\n`);
  say(lines.join('\n'));
}

function summary(text: string) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${text}\n`);
}

const releaseLineRefspecs = RELEASE_LINES.map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
const onLines = (commit: string, lines: string[]) => git('for-each-ref', '--contains', commit, '--format=%(refname)', ...lines.map((line) => `refs/remotes/origin/${line}`)) !== '';

interface ReleaseView { tagName: string; isDraft: boolean; isPrerelease: boolean }

function releaseOf(repo: string, tag: string): ReleaseView | null {
  const raw = attempt(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease']);
  if (raw === null) return null;
  const view: unknown = JSON.parse(raw);
  if (typeof view !== 'object' || view === null) return null;
  const fields = Object.fromEntries(Object.entries(view));
  if (typeof fields.tagName !== 'string' || typeof fields.isDraft !== 'boolean' || typeof fields.isPrerelease !== 'boolean') return null;
  return { tagName: fields.tagName, isDraft: fields.isDraft, isPrerelease: fields.isPrerelease };
}

function checkController() {
  const repo = env('GITHUB_REPOSITORY');
  const expected = `${repo}/.github/workflows/${CONTROLLER_WORKFLOW}@${CONTROLLER_REF}`;
  if (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || process.env.GITHUB_REF !== CONTROLLER_REF || process.env.GITHUB_WORKFLOW_REF !== expected) {
    refuse(`a release runs only as ${expected} started by workflow_dispatch`);
  }
}

function custody(claimTag: string): { object: string; commit: string } {
  const ref = `refs/tags/${claimTag}`;
  git('fetch', '--quiet', '--no-tags', 'origin', `+${ref}:${ref}`, ...releaseLineRefspecs);
  const object = git('rev-parse', ref);
  const commit = git('rev-parse', `${ref}^{commit}`);
  if (git('cat-file', '-t', object) !== 'tag') refuse(`${claimTag} must be an annotated tag`);
  if (!SHA.test(commit)) refuse(`${claimTag} names no exact commit`);
  const remote = new Map(git('ls-remote', 'origin', ref, `${ref}^{}`).split('\n').filter(Boolean).map((line) => { const [sha = '', name = ''] = line.split(/\s+/); return [name, sha]; }));
  if (remote.get(ref) !== object || remote.get(`${ref}^{}`) !== commit) refuse(`${claimTag} moved: the tag on GitHub is not the one fetched`);
  return { object, commit };
}

function previousStable(commit: string): string {
  return attempt(['git', 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', '*-*', `${commit}^`]) ?? '';
}

function admit() {
  checkController();
  const repo = env('GITHUB_REPOSITORY');
  const claimTag = env('RELEASE_CLAIM_TAG');
  const policy = policyOfTag(claimTag);
  const { object, commit } = custody(claimTag);
  const claim = parseClaim(git('tag', '-l', claimTag, '--format=%(contents)'), claimTag, commit);
  if (policy === 'canary' && !onLines(commit, ['main'])) refuse(`${commit} is not on main: only main is cut as a canary`);
  if (policy === 'stable' && !onLines(commit, RELEASE_LINES)) refuse(`${commit} is not on main or a release/* branch`);
  const payload = payloadOf(claimTag);
  const release = releaseOf(repo, payload.tag);
  if (policy === 'canary' && (!release || !release.isDraft || !release.isPrerelease)) refuse(`the canary ${claimTag} must own one draft pre-release; a published canary is never changed`);
  if (policy === 'stable' && release && !release.isDraft) refuse(`${payload.tag} is published; a published release is never changed`);
  const requireGreen = claim.kind === 'canary' ? claim.requireGreen : true;
  emit({
    'claim-tag': claimTag, 'claim-object': object, tag: payload.tag, commit, version: payload.version, policy,
    channel: CHANNEL_OF[policy], lanes: JSON.stringify(laneFlags(claim.lanes)), jobs: JSON.stringify(jobsToRun(claim.lanes, policy)),
    platforms: JSON.stringify(platformsOf(claim.lanes)), 'require-green': String(requireGreen),
    previous: policy === 'stable' ? previousStable(commit) : '',
  });
  summary([
    `## ${policy === 'stable' ? 'Stable' : 'Canary'} candidate ${claimTag}`, '',
    `Commit: ${commit}`, `Version: ${payload.version}`, `Payload tag: ${payload.tag}`, `Update channel: ${CHANNEL_OF[policy]}`,
    `Lanes on: ${claim.lanes.join(', ') || 'none'}`,
    `Publication ${requireGreen ? 'waits for every suite' : 'waits only for the built and smoked candidate'}`,
  ].join('\n'));
}

function needsOf(): Needs {
  const raw: unknown = JSON.parse(env('RELEASE_NEEDS'));
  if (typeof raw !== 'object' || raw === null) refuse('RELEASE_NEEDS is not an object');
  return Object.fromEntries(Object.entries(raw).map(([job, value]) => [job, { result: typeof value === 'object' && value !== null && 'result' in value && typeof value.result === 'string' ? value.result : undefined }]));
}

function policyOf(value: string): Policy {
  if (value === 'stable' || value === 'canary') return value;
  refuse(`unknown release policy "${value}"`);
}

function gate() {
  const required = args.slice(1).filter((one) => !one.startsWith('--'));
  const needs = needsOf();
  if (needs.admit?.result !== 'success') refuse(`release blocked: admit=${needs.admit?.result ?? 'missing'}`);
  const failures = gateFailures(needs, required, lanesOfFlags(JSON.parse(env('LANES'))), policyOf(env('POLICY')));
  if (failures.length) refuse(`release blocked: ${failures.join(', ')}`);
  say(`release: ${required.join(', ')} as the claim expects`);
}

function laneChoice(policy: Policy) {
  return selectLanes({ only: parseList(option('only')), with: parseList(option('with')), without: parseList(option('without')), policy });
}

function verifyTree(commit: string, tag: string) {
  const tree = mkdtempSync(join(tmpdir(), 'duckdock-claim-'));
  run(['sh', '-c', `git archive "$0" package.json desktop/package.json CHANGELOG.md | tar -x -C "$1"`, commit, tree]);
  say(run([process.execPath, join(ROOT, 'scripts', 'version.ts'), 'verify', tag, `--tree=${tree}`]));
}

function dispatch(tag: string) {
  run(['gh', 'workflow', 'run', CONTROLLER_WORKFLOW, '--ref', CONTROLLER_REF.replace('refs/heads/', ''), '-f', `tag=${tag}`]);
  say(`started ${CONTROLLER_WORKFLOW} on main for ${tag}`);
}

function claim() {
  const version = args[1];
  if (!version || !STABLE_TAG.test(`v${version}`)) refuse('usage: release.ts claim X.Y.Z [--only=a,b] [--with=a] [--without=a] [--apply]');
  git('fetch', '--quiet', '--tags', 'origin', ...releaseLineRefspecs);
  const commit = git('rev-parse', 'HEAD');
  if (!onLines(commit, RELEASE_LINES)) refuse(`HEAD ${commit} is not on origin/main or an origin/release/* branch: merge first`);
  const tags = git('tag', '--list', 'v*').split('\n');
  if (tags.includes(`v${version}`)) refuse(`v${version} exists: a version is released once`);
  const next = nextAttempt(tags, version);
  const tag = `v${version}-rc.${next}`;
  verifyTree(commit, tag);
  const record: StableClaim = { schema: CLAIM_SCHEMA, kind: 'stable', version, attempt: next, commit, lanes: laneChoice('stable') };
  const message = JSON.stringify(record);
  say(`claim ${tag} on ${commit}\n${message}`);
  if (!apply) { say('dry run: nothing tagged or started; add --apply'); return; }
  git('tag', '-a', tag, '-m', message, commit);
  git('push', 'origin', `refs/tags/${tag}`);
  dispatch(tag);
}

function activeRun(tag: string): boolean {
  const raw: unknown = JSON.parse(run(['gh', 'run', 'list', '--workflow', CONTROLLER_WORKFLOW, '--limit', RUN_LIST_LIMIT, '--json', 'displayTitle,status']));
  if (!Array.isArray(raw)) return false;
  return raw.some((one: unknown) => typeof one === 'object' && one !== null && 'displayTitle' in one && 'status' in one && one.displayTitle === `Canary release ${tag}` && typeof one.status === 'string' && ACTIVE_RUN.includes(one.status));
}

function resume(repo: string, last: string) {
  const release = releaseOf(repo, last);
  if (!release || !release.isDraft) { say(`no new commits on main since ${last}: nothing to do`); return; }
  if (activeRun(last)) { say(`${last} is still being built: nothing to do`); return; }
  say(`resuming the unpublished canary ${last}`);
  if (apply) dispatch(last);
}

function createTag(repo: string, tag: string, message: string, commit: string) {
  const object: unknown = JSON.parse(run(['gh', 'api', '--method', 'POST', `repos/${repo}/git/tags`, '--input', '-'], JSON.stringify({ tag, message, object: commit, type: 'commit' })));
  const sha = typeof object === 'object' && object !== null && 'sha' in object && typeof object.sha === 'string' ? object.sha : refuse(`GitHub made no tag object for ${tag}`);
  run(['gh', 'api', '--method', 'POST', `repos/${repo}/git/refs`, '--input', '-'], JSON.stringify({ ref: `refs/tags/${tag}`, sha }));
}

function canary() {
  const repo = repository();
  const head = git('rev-parse', 'HEAD');
  git('fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  if (head !== git('rev-parse', 'refs/remotes/origin/main')) refuse(`HEAD ${head} is not the tip of main`);
  const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean);
  const last = canariesNewestFirst(tags)[0];
  if (last && git('rev-parse', `${last}^{commit}`) === head) { resume(repo, last); return; }
  const core = canaryCore(tags);
  const tag = canaryTag(core, canaryStamp(new Date()));
  if (tags.includes(tag)) refuse(`${tag} exists`);
  const record: CanaryClaim = { schema: CLAIM_SCHEMA, kind: 'canary', version: core, commit: head, lanes: laneChoice('canary'), requireGreen: !flag('no-require-green') };
  const message = JSON.stringify(record);
  const since = last ?? newestStable(tags) ?? '';
  say(`canary ${tag} on ${head}, notes since ${since || 'the start'}\n${message}`);
  if (!apply) { say('dry run: nothing tagged or started; add --apply'); return; }
  createTag(repo, tag, message, head);
  const notes = `A preview build of main at ${head}. It is offered only to apps with Get preview versions turned on, and is tested less than a stable version.`;
  run(['gh', 'release', 'create', tag, '--repo', repo, '--draft', '--prerelease', '--latest=false', '--verify-tag', '--title', `DuckDock ${tag.slice(1)}`, '--notes', notes, ...(since ? ['--generate-notes', '--notes-start-tag', since] : [])]);
  dispatch(tag);
}

function prune() {
  const repo = repository();
  const raw: unknown = JSON.parse(run(['gh', 'api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`]));
  const pages: unknown[] = Array.isArray(raw) ? raw : [];
  const listed = pages.flatMap((page) => (Array.isArray(page) ? page : [])).flatMap((one: unknown) => (typeof one === 'object' && one !== null && 'tag_name' in one && typeof one.tag_name === 'string' && 'prerelease' in one && one.prerelease === true ? [one.tag_name] : []));
  const doomed = canariesToPrune(listed, CANARY_KEEP);
  if (!doomed.length) { say(`release: at most ${CANARY_KEEP} canary releases, nothing to prune`); return; }
  for (const tag of doomed) {
    say(`${apply ? 'deleting' : 'would delete'} the canary release ${tag}; its tag stays`);
    if (apply) run(['gh', 'release', 'delete', tag, '--repo', repo, '--yes']);
  }
}

const COMMANDS: Record<string, () => void> = { admit, gate, claim, canary, prune };
const chosen = command ? COMMANDS[command] : undefined;
if (!chosen) refuse('usage: release.ts claim X.Y.Z [--only=…] [--with=…] [--without=…] [--apply] | canary [--no-require-green] [--apply] | prune [--apply] | admit | gate <job…>');
try { chosen(); } catch (error) { refuse(error instanceof Error ? error.message : String(error)); }
