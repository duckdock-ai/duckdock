import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fields, rows, text } from './json-fields.js';

const ROOT = resolve(import.meta.dirname, '..');
const GITHUB = join(ROOT, '.github');
const CHECK_WORKFLOW = join(GITHUB, 'workflows', 'check.yml');
const GATE_JOB = 'gate';
const TITLE_WORKFLOW = join(GITHUB, 'workflows', 'pr-title.yml');
const TITLE_JOB = 'commits';
const CLA_WORKFLOW = join(GITHUB, 'workflows', 'cla.yml');
const GITHUB_ACTIONS_APP_ID = 15368;
const ADMIN_ROLE_ID = 5;
const RETENTION_DAYS = 30;
const VERSION_TAGS = 'refs/tags/v*';
const CANARY_TAG_PATTERN = 'v*-canary.*';
const CANARY_TAGS = `refs/tags/${CANARY_TAG_PATTERN}`;
const CLAIM_TAG_PATTERN = 'v*-rc.*';
const RELEASE_BRANCHES = 'refs/heads/release/*';
const RELEASE_ENVIRONMENT = 'release';
const RELEASE_REFS = [
  { name: 'main', type: 'branch' },
  { name: CLAIM_TAG_PATTERN, type: 'tag' },
  { name: CANARY_TAG_PATTERN, type: 'tag' },
];
const CODE_SCANNING_TOOL = 'CodeQL';
const GITHUB_OWNERS = ['actions', 'github'];
const ACTION_USE = /uses:\s*([\w.-]+)\/([\w.-]+)((?:\/[\w.-]+)*)@([\w.-]+)/g;
const REUSABLE_WORKFLOW = /^\/\.github\/workflows\/[\w.-]+\.ya?ml$/;
const TOPICS = ['ai-agents', 'coding-agents', 'developer-tools', 'claude-code', 'task-board', 'self-hosted'];
const LABELS = [
  { name: 'feature', color: '1f883d', description: 'Something new a person can do' },
  { name: 'fix', color: 'd1242f', description: 'Something that did not work now works' },
  { name: 'docs', color: '0969da', description: 'Documentation only' },
  { name: 'dependencies', color: '8250df', description: 'A dependency moves' },
  { name: 'github-actions', color: '6e7781', description: 'Workflows and actions' },
  { name: 'skip-changelog', color: 'eaeef2', description: 'Left out of the generated release notes' },
  { name: 'cla-signed', color: '0e8a16', description: 'Every author signed the contributor licence agreement' },
  { name: 'waiting-for-author', color: 'fbca04', description: 'A maintainer asked for changes; closes after a quiet month and two weeks' },
  { name: 'stale', color: 'd4c5f9', description: 'Waited 30 days for its author; closes in 14 more' },
  { name: 'breaking', color: 'b60205', description: 'Changes something people rely on; the title has ! after its type' },
  { name: 'bug', color: 'd73a4a', description: 'A report that something does not work' },
  { name: 'needs-repro', color: 'f9d0c4', description: 'A maintainer has not seen it happen yet' },
  { name: 'waiting-for-reporter', color: 'fef2c0', description: 'A maintainer asked the reporter for more' },
  { name: 'good first issue', color: '7057ff', description: 'Small and well described; a good start' },
  { name: 'help wanted', color: '008672', description: 'Agreed and open for anyone to take' },
];

const REPOSITORY = /^github:([\w.-]+\/[\w.-]+)$/;

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const repoFlag = args.includes('--repo') ? args[args.indexOf('--repo') + 1] : undefined;
function manifestRepository(): string {
  const named = REPOSITORY.exec(text(fields(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), 'package.json').repository))?.[1];
  if (!named) throw new Error('package.json has no repository like github:owner/name');
  return named;
}
const repo = repoFlag ?? manifestRepository();
const base = `/repos/${repo}`;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Body = Record<string, unknown>;

function gh(method: Method, path: string, body?: Body): unknown {
  const ran = Bun.spawnSync(['gh', 'api', '--method', method, '-H', 'Accept: application/vnd.github+json', path, ...(body ? ['--input', '-'] : [])], { stdin: body ? new TextEncoder().encode(JSON.stringify(body)) : 'ignore', stdout: 'pipe', stderr: 'pipe' });
  if (ran.exitCode !== 0) throw new Error(`${method} ${path}: ${ran.stderr.toString().trim()}`);
  const text = ran.stdout.toString().trim();
  return text ? JSON.parse(text) : null;
}

function say(method: Method, path: string, body?: Body) {
  process.stdout.write(`\n${apply ? '' : '[dry] '}gh api --method ${method} ${path}\n`);
  if (body) process.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
}

function call(method: Method, path: string, body?: Body) {
  say(method, path, body);
  if (apply) gh(method, path, body);
}

function upsert(list: string, item: (id: number) => string, name: string, body: Body) {
  if (!apply) { say('POST', `${list}  (or PUT ${item(0).replace(/\/0$/, '/<id>')} when "${name}" exists)`, body); return; }
  const existing = rows(gh('GET', `${list}?per_page=100`), list).find((one) => one.name === name);
  if (existing && typeof existing.id === 'number') call('PUT', item(existing.id), body);
  else call('POST', list, body);
}

function jobName(workflow: string, job: string): string {
  const jobs = fields(fields(Bun.YAML.parse(readFileSync(workflow, 'utf8')), workflow).jobs, 'jobs');
  const name = text(fields(jobs[job] ?? {}, job).name);
  if (!name) throw new Error(`${workflow} has no job "${job}" with a name`);
  return name;
}

function workflowEnv(workflow: string, key: string): string {
  const value = text(fields(fields(Bun.YAML.parse(readFileSync(workflow, 'utf8')), workflow).env ?? {}, 'env')[key]);
  if (!value) throw new Error(`${workflow} sets no ${key}`);
  return value;
}

function requiredChecks(): string[] {
  return [jobName(CHECK_WORKFLOW, GATE_JOB), jobName(TITLE_WORKFLOW, TITLE_JOB)];
}

type ActionUse = { owner: string; name: string; path: string; ref: string };

function actionUses(yaml: string): ActionUse[] {
  return [...yaml.matchAll(ACTION_USE)].flatMap(([, owner, name, path, ref]) => (owner && name && ref ? [{ owner, name, path: path ?? '', ref }] : []));
}

function reusableWorkflowSource(use: ActionUse): string {
  const file = `/repos/${use.owner}/${use.name}/contents${use.path}?ref=${use.ref}`;
  return Buffer.from(text(fields(gh('GET', file), file).content), 'base64').toString('utf8');
}

function thirdPartyActions(): string[] {
  const found = new Set<string>();
  const opened = new Set<string>();
  const pending = readdirSync(GITHUB, { recursive: true }).map(String).filter((file) => /\.ya?ml$/.test(file)).flatMap((file) => actionUses(readFileSync(join(GITHUB, file), 'utf8')));
  for (let use = pending.shift(); use; use = pending.shift()) {
    if (GITHUB_OWNERS.includes(use.owner)) continue;
    found.add(`${use.owner}/${use.name}${use.path}@*`);
    const pinned = `${use.owner}/${use.name}${use.path}@${use.ref}`;
    if (!REUSABLE_WORKFLOW.test(use.path) || opened.has(pinned)) continue;
    opened.add(pinned);
    pending.push(...actionUses(reusableWorkflowSource(use)));
  }
  return [...found].sort();
}

function codeOwner(): string {
  const owner = /@([\w-]+)/.exec(readFileSync(join(GITHUB, 'CODEOWNERS'), 'utf8'))?.[1];
  if (!owner) throw new Error('.github/CODEOWNERS names no owner');
  return owner;
}

function repositorySettings() {
  call('PATCH', base, {
    has_issues: true,
    has_discussions: true,
    has_wiki: false,
    has_projects: false,
    allow_squash_merge: true,
    allow_merge_commit: false,
    allow_rebase_merge: false,
    allow_auto_merge: true,
    allow_update_branch: true,
    delete_branch_on_merge: true,
    squash_merge_commit_title: 'PR_TITLE',
    squash_merge_commit_message: 'PR_BODY',
    web_commit_signoff_required: false,
    homepage: '',
    description: 'A control room for AI coding agents: projects, a task board, pipelines of work and review, a lead agent.',
  });
  call('PUT', `${base}/topics`, { names: TOPICS });
}

function security() {
  call('PUT', `${base}/vulnerability-alerts`);
  call('PUT', `${base}/automated-security-fixes`);
  call('PUT', `${base}/private-vulnerability-reporting`);
  call('PATCH', base, { security_and_analysis: { secret_scanning: { status: 'enabled' }, secret_scanning_push_protection: { status: 'enabled' } } });
}

function actions() {
  call('PUT', `${base}/actions/permissions`, { enabled: true, allowed_actions: 'selected', sha_pinning_required: true });
  call('PUT', `${base}/actions/permissions/selected-actions`, { github_owned_allowed: true, verified_allowed: false, patterns_allowed: thirdPartyActions() });
  call('PUT', `${base}/actions/permissions/workflow`, { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false });
  call('PUT', `${base}/actions/permissions/fork-pr-contributor-approval`, { approval_policy: 'all_external_contributors' });
  call('PUT', `${base}/actions/permissions/artifact-and-log-retention`, { days: RETENTION_DAYS });
}

function labels() {
  const existing = apply ? rows(gh('GET', `${base}/labels?per_page=100`), 'labels').map((one) => text(one.name)) : [];
  for (const label of LABELS) {
    if (existing.includes(label.name)) call('PATCH', `${base}/labels/${encodeURIComponent(label.name)}`, { color: label.color, description: label.description });
    else if (apply) call('POST', `${base}/labels`, label);
    else say('POST', `${base}/labels  (or PATCH ${base}/labels/${label.name} when it exists)`, label);
  }
  if (!apply) { say('DELETE', `${base}/labels/<each label not listed above that no open issue or pull request carries>`); return; }
  const managed = new Set(LABELS.map((label) => label.name));
  for (const name of existing.filter((one) => !managed.has(one))) {
    const carriers = rows(gh('GET', `${base}/issues?state=open&per_page=1&labels=${encodeURIComponent(name)}`), name);
    if (carriers.length > 0) process.stdout.write(`\nkept the label "${name}": an open issue or pull request carries it; take it off or add it to LABELS\n`);
    else call('DELETE', `${base}/labels/${encodeURIComponent(name)}`);
  }
}

function releaseEnvironment() {
  const login = codeOwner();
  const ownerId = apply ? fields(gh('GET', `/users/${login}`), login).id : `<id of ${login}>`;
  call('PUT', `${base}/environments/${RELEASE_ENVIRONMENT}`, {
    reviewers: [{ type: 'User', id: ownerId }],
    prevent_self_review: false,
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  });
  const policies = `${base}/environments/${RELEASE_ENVIRONMENT}/deployment-branch-policies`;
  const known = apply ? rows(fields(gh('GET', policies), policies).branch_policies, policies) : [];
  const listed = (one: Record<string, unknown>) => RELEASE_REFS.some((ref) => ref.name === one.name && ref.type === one.type);
  for (const other of known.filter((one) => !listed(one))) call('DELETE', `${policies}/${String(other.id)}`);
  for (const ref of RELEASE_REFS) {
    if (known.some((one) => one.name === ref.name && one.type === ref.type)) process.stdout.write(`\nthe ${RELEASE_ENVIRONMENT} environment already admits the ${ref.type} ${ref.name}\n`);
    else call('POST', policies, ref);
  }
}

function defaultBranchExists(): boolean {
  if (!apply) return true;
  const branch = text(fields(gh('GET', base), base).default_branch);
  if (!branch) return false;
  try { gh('GET', `${base}/branches/${branch}`); return true; } catch { return false; }
}

function rulesets() {
  const list = `${base}/rulesets`;
  const item = (id: number) => `${list}/${id}`;
  const admins = [{ actor_id: ADMIN_ROLE_ID, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' }];
  const mainBranch = { ref_name: { include: ['~DEFAULT_BRANCH', RELEASE_BRANCHES], exclude: [] } };
  upsert(list, item, 'main: history and checks', {
    name: 'main: history and checks',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: mainBranch,
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_linear_history' },
      { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, do_not_enforce_on_create: true, required_status_checks: requiredChecks().map((context) => ({ context, integration_id: GITHUB_ACTIONS_APP_ID })) } },
    ],
  });
  upsert(list, item, 'main: pull requests', {
    name: 'main: pull requests',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: admins,
    conditions: mainBranch,
    rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 1, require_code_owner_review: true, dismiss_stale_reviews_on_push: true, require_last_push_approval: true, require_extra_approval_for_unattributed_changes: true, required_review_thread_resolution: true, allowed_merge_methods: ['squash'] } }],
  });
  upsert(list, item, 'main: code scanning', {
    name: 'main: code scanning',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [{ type: 'code_scanning', parameters: { code_scanning_tools: [{ tool: CODE_SCANNING_TOOL, security_alerts_threshold: 'high_or_higher', alerts_threshold: 'errors' }] } }],
  });
  upsert(list, item, 'cla signatures: kept', {
    name: 'cla signatures: kept',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [{ actor_id: ADMIN_ROLE_ID, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    conditions: { ref_name: { include: [`refs/heads/${workflowEnv(CLA_WORKFLOW, 'SIGNATURES_BRANCH')}`], exclude: [] } },
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }],
  });
  upsert(list, item, 'version tags', {
    name: 'version tags',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [{ actor_id: ADMIN_ROLE_ID, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    conditions: { ref_name: { include: [VERSION_TAGS], exclude: [CANARY_TAGS] } },
    rules: [{ type: 'creation' }, { type: 'update', parameters: { update_allows_fetch_and_merge: false } }, { type: 'deletion' }],
  });
  upsert(list, item, 'canary tags', {
    name: 'canary tags',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [{ actor_id: ADMIN_ROLE_ID, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    conditions: { ref_name: { include: [CANARY_TAGS], exclude: [] } },
    rules: [{ type: 'update', parameters: { update_allows_fetch_and_merge: false } }, { type: 'deletion' }],
  });
}

function codeScanning() {
  call('PATCH', `${base}/code-scanning/default-setup`, { state: 'configured', query_suite: 'default' });
}

process.stdout.write(`${apply ? 'Applying' : 'Dry run for'} the GitHub setup of ${repo}${apply ? '' : ' (nothing is sent; add --apply to send)'}\n`);
process.stdout.write('\n## Repository\n');
repositorySettings();
process.stdout.write('\n## Security\n');
security();
process.stdout.write('\n## Actions\n');
actions();
process.stdout.write('\n## Labels\n');
labels();
process.stdout.write('\n## Release environment\n');
releaseEnvironment();
process.stdout.write('\n## Rulesets and code scanning (need main on GitHub)\n');
if (defaultBranchExists()) { rulesets(); codeScanning(); }
else process.stdout.write('\nskipped: the repository has no default branch yet. Push main, then run this again with --apply.\n');
process.stdout.write(`\n${apply ? 'done' : 'dry run: nothing was sent'}\n`);
