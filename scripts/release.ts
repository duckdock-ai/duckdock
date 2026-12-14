import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import {
  CANARIES_KEPT, MAIN_REF, PUBLISH_AFTER, RECORD_FORMAT, RELEASE_BRANCHES, RELEASE_WORKFLOW, UPDATE_CHANNEL, VERSION_TAG,
  canariesNewestFirst, canariesToPrune, canaryCore, canaryStamp, canaryTag, chooseParts, jobsToRun, kindOfTag, newestStable,
  nextAttempt, platformsOf, readParts, readRecord, releaseOfTag, splitNames, unmetJobs,
  type CanaryRecord, type JobResults, type Kind, type PublishAfter, type StableRecord,
} from './release-rules.js';

const ROOT = resolve(import.meta.dirname, '..');
const FULL_SHA = /^[0-9a-f]{40}$/;
const UNFINISHED_RUN = new Set(['queued', 'in_progress', 'waiting', 'pending', 'requested']);
const RECENT_RUNS = '50';

function fail(message: string): never {
  process.stderr.write(`release: ${message}\n`);
  process.exit(1);
}

function sh(command: string[], input?: string): string {
  const done = Bun.spawnSync(command, { cwd: ROOT, stdin: input === undefined ? 'ignore' : new TextEncoder().encode(input), stdout: 'pipe', stderr: 'pipe' });
  if (done.exitCode !== 0) throw new Error(`${command.join(' ')}: ${done.stderr.toString().trim()}`);
  return done.stdout.toString().trim();
}

const shOrNull = (command: string[]): string | null => { try { return sh(command); } catch { return null; } };
const git = (...words: string[]) => sh(['git', ...words]);
const print = (line: string) => process.stdout.write(`${line}\n`);

const [verb, ...rest] = process.argv.slice(2);
const hasFlag = (name: string) => rest.includes(`--${name}`);
const valueOf = (name: string) => rest.find((word) => word.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const applying = hasFlag('apply');

function required(name: string): string {
  const value = process.env[name];
  if (!value) fail(`the environment has no ${name}`);
  return value;
}

const repoName = (): string => process.env.GITHUB_REPOSITORY ?? sh(['gh', 'repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);

function setOutputs(values: Record<string, string>) {
  const text = Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n');
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, `${text}\n`);
  print(text);
}

function addSummary(text: string) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${text}\n`);
}

const branchRefspecs = RELEASE_BRANCHES.map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
const reachableFrom = (commit: string, branches: string[]) => git('for-each-ref', '--contains', commit, '--format=%(refname)', ...branches.map((branch) => `refs/remotes/origin/${branch}`)) !== '';

const releaseState = z.object({ isDraft: z.boolean(), isPrerelease: z.boolean() });
type ReleaseState = z.infer<typeof releaseState>;

function githubRelease(repo: string, tag: string): ReleaseState | null {
  const raw = shOrNull(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'isDraft,isPrerelease']);
  const read = raw === null ? null : releaseState.safeParse(JSON.parse(raw));
  return read?.success ? read.data : null;
}

function requireMainDispatch() {
  const workflowRef = `${required('GITHUB_REPOSITORY')}/.github/workflows/${RELEASE_WORKFLOW}@${MAIN_REF}`;
  const fromMain = process.env.GITHUB_REF === MAIN_REF && process.env.GITHUB_WORKFLOW_REF === workflowRef;
  if (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !fromMain) fail(`releases are built only by ${workflowRef}, started by hand`);
}

function pinTag(tag: string): string {
  const ref = `refs/tags/${tag}`;
  git('fetch', '--quiet', '--no-tags', 'origin', `+${ref}:${ref}`, ...branchRefspecs);
  const tagObject = git('rev-parse', ref);
  const commit = git('rev-parse', `${ref}^{commit}`);
  if (git('cat-file', '-t', tagObject) !== 'tag') fail(`${tag} is a lightweight tag; a release needs an annotated one`);
  if (!FULL_SHA.test(commit)) fail(`${tag} does not point at a commit`);
  const listed = git('ls-remote', 'origin', ref, `${ref}^{}`).split('\n').map((line) => line.split(/\s+/));
  const shaOf = (name: string) => listed.find((fields) => fields[1] === name)?.[0];
  if (shaOf(ref) !== tagObject || shaOf(`${ref}^{}`) !== commit) fail(`${tag} on GitHub differs from the copy just fetched`);
  return commit;
}

const stableBefore = (commit: string): string => shOrNull(['git', 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', '*-*', `${commit}^`]) ?? '';

function checkBranch(kind: Kind, commit: string) {
  if (kind === 'canary' && !reachableFrom(commit, ['main'])) fail(`${commit} is not on main, and canaries are cut only from main`);
  if (kind === 'stable' && !reachableFrom(commit, RELEASE_BRANCHES)) fail(`${commit} is on neither main nor a release/* branch`);
}

function checkGithubRelease(kind: Kind, repo: string, tag: string) {
  const existing = githubRelease(repo, tag);
  if (kind === 'canary' && !(existing?.isDraft && existing.isPrerelease)) fail(`${tag} has no draft pre-release to fill, or it is already out`);
  if (kind === 'stable' && existing && !existing.isDraft) fail(`${tag} is already out and stays as it is`);
}

function intake() {
  requireMainDispatch();
  const repo = required('GITHUB_REPOSITORY');
  const claim = required('CLAIM');
  const kind = kindOfTag(claim);
  const commit = pinTag(claim);
  const record = readRecord(git('tag', '-l', claim, '--format=%(contents)'), claim, commit);
  checkBranch(kind, commit);
  const release = releaseOfTag(claim);
  checkGithubRelease(kind, repo, release.tag);
  const publishAfter: PublishAfter = record.kind === 'canary' ? record.publishAfter : 'all';
  setOutputs({
    claim, tag: release.tag, commit, version: release.version, kind, channel: UPDATE_CHANNEL[kind],
    parts: JSON.stringify(record.parts), runs: JSON.stringify(jobsToRun(record.parts, kind)),
    platforms: JSON.stringify(platformsOf(record.parts)), 'publish-after': publishAfter,
    previous: kind === 'stable' ? stableBefore(commit) : '',
  });
  addSummary([
    `## ${claim}`, '',
    `| | |`, `|---|---|`, `| Kind | ${kind} |`, `| Commit | ${commit} |`, `| Version | ${release.version} |`, `| Release tag | ${release.tag} |`,
    `| Update channel | ${UPDATE_CHANNEL[kind]} |`, `| Parts | ${record.parts.join(', ') || 'none'} |`,
    `| Published after | ${publishAfter === 'all' ? 'every part passed' : 'the packages are built and smoked'} |`,
  ].join('\n'));
}

const resultsSchema = z.record(z.string(), z.object({ result: z.string().optional() }).loose());

function readKind(value: string): Kind {
  if (value === 'stable' || value === 'canary') return value;
  fail(`KIND must be stable or canary, not ${value}`);
}

function expectJobs() {
  const jobs = rest.filter((word) => !word.startsWith('--'));
  const results: JobResults = resultsSchema.parse(JSON.parse(required('RESULTS')));
  const unmet = unmetJobs(results, jobs, readParts(JSON.parse(required('PARTS'))), readKind(required('KIND')));
  if (unmet.length) fail(`not releasable: ${unmet.join('; ')}`);
  print(`release: ${jobs.join(', ')} ended as the claim asks`);
}

const pickParts = () => chooseParts({ only: splitNames(valueOf('only')), add: splitNames(valueOf('add')), drop: splitNames(valueOf('drop')) });

function checkTree(commit: string, tag: string) {
  const tree = mkdtempSync(join(tmpdir(), 'duckdock-claim-'));
  sh(['sh', '-c', `git archive "$0" package.json desktop/package.json CHANGELOG.md | tar -x -C "$1"`, commit, tree]);
  print(sh([process.execPath, join(ROOT, 'scripts', 'version.ts'), 'verify', tag, `--tree=${tree}`]));
}

function startBuild(tag: string) {
  sh(['gh', 'workflow', 'run', RELEASE_WORKFLOW, '--ref', MAIN_REF.replace('refs/heads/', ''), '-f', `tag=${tag}`]);
  print(`${RELEASE_WORKFLOW} is building ${tag} from main`);
}

function claimVersion() {
  const version = rest[0];
  if (!version || !VERSION_TAG.test(`v${version}`)) fail('usage: release.ts claim X.Y.Z [--only=a,b] [--add=a] [--drop=a] [--apply]');
  git('fetch', '--quiet', '--tags', 'origin', ...branchRefspecs);
  const commit = git('rev-parse', 'HEAD');
  if (!reachableFrom(commit, RELEASE_BRANCHES)) fail(`HEAD ${commit} is not on origin/main or an origin/release/* branch yet; merge it first`);
  const tags = git('tag', '--list', 'v*').split('\n');
  if (tags.includes(`v${version}`)) fail(`v${version} is already released`);
  const attempt = nextAttempt(tags, version);
  const tag = `v${version}-rc.${attempt}`;
  checkTree(commit, tag);
  const record: StableRecord = { format: RECORD_FORMAT, kind: 'stable', version, attempt, commit, parts: pickParts() };
  const message = JSON.stringify(record);
  print(`${tag} would claim ${commit}\n${message}`);
  if (!applying) { print('dry run; --apply tags it and starts the build'); return; }
  git('tag', '-a', tag, '-m', message, commit);
  git('push', 'origin', `refs/tags/${tag}`);
  startBuild(tag);
}

const runList = z.array(z.object({ displayTitle: z.string(), status: z.string() }));

function buildRunning(tag: string): boolean {
  const runs = runList.parse(JSON.parse(sh(['gh', 'run', 'list', '--workflow', RELEASE_WORKFLOW, '--limit', RECENT_RUNS, '--json', 'displayTitle,status'])));
  return runs.some((one) => one.displayTitle === `Release ${tag}` && UNFINISHED_RUN.has(one.status));
}

function retryUnpublished(repo: string, tag: string) {
  if (!githubRelease(repo, tag)?.isDraft) { print(`main has not moved since ${tag}, which is out; today has no canary`); return; }
  if (buildRunning(tag)) { print(`${tag} is being built right now; leaving it alone`); return; }
  print(`${tag} never went out; building it again`);
  if (applying) startBuild(tag);
}

const createdTag = z.object({ sha: z.string() });

function pushAnnotatedTag(repo: string, tag: string, message: string, commit: string) {
  const made = createdTag.safeParse(JSON.parse(sh(['gh', 'api', '--method', 'POST', `repos/${repo}/git/tags`, '--input', '-'], JSON.stringify({ tag, message, object: commit, type: 'commit' }))));
  if (!made.success) fail(`GitHub did not return the tag object of ${tag}`);
  sh(['gh', 'api', '--method', 'POST', `repos/${repo}/git/refs`, '--input', '-'], JSON.stringify({ ref: `refs/tags/${tag}`, sha: made.data.sha }));
}

function publishAfterFlag(): PublishAfter {
  const chosen = valueOf('publish-after') ?? 'all';
  const known = PUBLISH_AFTER.find((one) => one === chosen);
  if (!known) fail(`--publish-after is ${PUBLISH_AFTER.join(' or ')}, not ${chosen}`);
  return known;
}

function cutCanary() {
  const repo = repoName();
  const head = git('rev-parse', 'HEAD');
  git('fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  if (head !== git('rev-parse', 'refs/remotes/origin/main')) fail(`HEAD ${head} is behind or ahead of origin/main`);
  const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean);
  const previous = canariesNewestFirst(tags)[0];
  if (previous && git('rev-parse', `${previous}^{commit}`) === head) { retryUnpublished(repo, previous); return; }
  const core = canaryCore(tags);
  const tag = canaryTag(core, canaryStamp(new Date()));
  if (tags.includes(tag)) fail(`${tag} is taken`);
  const record: CanaryRecord = { format: RECORD_FORMAT, kind: 'canary', version: core, commit: head, parts: pickParts(), publishAfter: publishAfterFlag() };
  const message = JSON.stringify(record);
  const notesFrom = previous ?? newestStable(tags) ?? '';
  print(`${tag} would mark ${head}; notes start at ${notesFrom || 'the first commit'}\n${message}`);
  if (!applying) { print('dry run; --apply tags it, drafts its pre-release and starts the build'); return; }
  pushAnnotatedTag(repo, tag, message, head);
  const notes = `A preview build of main at ${head}. It is offered only to apps with Get preview versions turned on, and is tested less than a stable version.`;
  sh(['gh', 'release', 'create', tag, '--repo', repo, '--draft', '--prerelease', '--latest=false', '--verify-tag', '--title', `DuckDock ${tag.slice(1)}`, '--notes', notes, ...(notesFrom ? ['--generate-notes', '--notes-start-tag', notesFrom] : [])]);
  startBuild(tag);
}

const releasePage = z.array(z.array(z.object({ tag_name: z.string(), prerelease: z.boolean() }).loose()));

function pruneCanaries() {
  const repo = repoName();
  const pages = releasePage.parse(JSON.parse(sh(['gh', 'api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`])));
  const prereleases = pages.flat().filter((one) => one.prerelease).map((one) => one.tag_name);
  const old = canariesToPrune(prereleases, CANARIES_KEPT);
  if (!old.length) { print(`release: ${CANARIES_KEPT} canary releases or fewer; none to delete`); return; }
  for (const tag of old) {
    print(`${applying ? 'deleting' : 'would delete'} the release of ${tag} (the tag is kept)`);
    if (applying) sh(['gh', 'release', 'delete', tag, '--repo', repo, '--yes']);
  }
}

const VERBS: Record<string, () => void> = { claim: claimVersion, canary: cutCanary, prune: pruneCanaries, intake, expect: expectJobs };
const handler = verb ? VERBS[verb] : undefined;
if (!handler) fail('usage: release.ts claim X.Y.Z [--only=…] [--add=…] [--drop=…] [--apply] | canary [--publish-after=all|build] [--apply] | prune [--apply] | intake | expect <job…>');
try { handler(); } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
