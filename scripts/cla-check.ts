import { AGREEMENT_PATH, COMMENT_MARKER, isSignature, verdict, whoMustSign, type Account, type CommitAuthor, type Standing } from './cla-rules.js';
import { fields, rows, text, type Fields } from './json-fields.js';

const PAGE_SIZE = 100;
const SIGNED_LABEL = 'cla-signed';
const ACTIONS_BOT = 'github-actions[bot]';
const WRITE_PERMISSIONS = new Set(['admin', 'maintain', 'write']);
const STATUS = { ok: 200, noContent: 204, notFound: 404, firstFailure: 300 } as const;

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`the environment variable ${name} is not set`);
  return value;
};

const token = need('GITHUB_TOKEN');
const repo = need('GITHUB_REPOSITORY');
const apiUrl = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const serverUrl = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
const organization = need('GITHUB_REPOSITORY_OWNER');
const statusContext = need('STATUS_CONTEXT');
const signaturesBranch = need('SIGNATURES_BRANCH');
const number = Number(need('PR_NUMBER'));
const record = process.argv.includes('--record');
if (!Number.isInteger(number) || number <= 0) throw new Error('PR_NUMBER is not a pull request number');

type Answer = { status: number; data: unknown };
const succeeded = (status: number): boolean => status >= STATUS.ok && status < STATUS.firstFailure;

async function call(method: string, path: string, body?: unknown): Promise<Answer> {
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await response.text();
  return { status: response.status, data: raw ? JSON.parse(raw) : null };
}

async function must(method: string, path: string, body?: unknown): Promise<unknown> {
  const answer = await call(method, path, body);
  if (succeeded(answer.status)) return answer.data;
  throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(answer.data)}`);
}

async function pages(path: string): Promise<Fields[]> {
  const all: Fields[] = [];
  for (let page = 1; ; page += 1) {
    const batch = rows(await must('GET', `${path}?per_page=${PAGE_SIZE}&page=${page}`), path);
    all.push(...batch);
    if (batch.length < PAGE_SIZE) return all;
  }
}

const account = (value: unknown): Account | null => {
  if (typeof value !== 'object' || value === null) return null;
  const user = fields(value, 'user');
  return typeof user.id === 'number' ? { id: user.id, login: text(user.login), bot: text(user.type) === 'Bot' } : null;
};

const commitAuthor = (commit: Fields): CommitAuthor => ({
  sha: text(commit.sha),
  name: text(fields(fields(commit.commit, 'commit').author ?? {}, 'author').name),
  account: account(commit.author),
});

async function exempt(person: Account): Promise<boolean> {
  if (person.login === organization) return true;
  if ((await call('GET', `/orgs/${organization}/members/${person.login}`)).status === STATUS.noContent) return true;
  const permission = await call('GET', `/repos/${repo}/collaborators/${person.login}/permission`);
  return permission.status === STATUS.ok && WRITE_PERMISSIONS.has(text(fields(permission.data, 'permission').permission));
}

const recordPath = (person: Account): string => `signatures/${person.id}.json`;

async function hasRecord(person: Account): Promise<boolean> {
  const answer = await call('GET', `/repos/${repo}/contents/${recordPath(person)}?ref=${signaturesBranch}`);
  if (answer.status === STATUS.ok) return true;
  if (answer.status === STATUS.notFound) return false;
  throw new Error(`reading the signature of ${person.login}: ${answer.status}`);
}

async function writeRecord(person: Account, comment: Fields): Promise<void> {
  const agreement = text(fields(await must('GET', `/repos/${repo}/contents/${AGREEMENT_PATH}`), AGREEMENT_PATH).sha);
  const entry = { login: person.login, id: person.id, pullRequest: number, comment: text(comment.html_url), signedAt: text(comment.created_at), agreement };
  const ref = await call('GET', `/repos/${repo}/git/ref/heads/${signaturesBranch}`);
  const head = ref.status === STATUS.ok ? text(fields(fields(ref.data, 'ref').object, 'object').sha) : '';
  const baseTree = head ? text(fields(fields(await must('GET', `/repos/${repo}/git/commits/${head}`), 'commit').tree, 'tree').sha) : '';
  const tree = await must('POST', `/repos/${repo}/git/trees`, { ...(baseTree ? { base_tree: baseTree } : {}), tree: [{ path: recordPath(person), mode: '100644', type: 'blob', content: `${JSON.stringify(entry, null, 2)}\n` }] });
  const commit = await must('POST', `/repos/${repo}/git/commits`, { message: `chore(cla): record the signature of ${person.login}`, tree: text(fields(tree, 'tree').sha), parents: head ? [head] : [] });
  const sha = text(fields(commit, 'commit').sha);
  if (head) await must('PATCH', `/repos/${repo}/git/refs/heads/${signaturesBranch}`, { sha, force: false });
  else await must('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${signaturesBranch}`, sha });
  console.log(`recorded the signature of ${person.login}`);
}

async function standing(person: Account, comments: Fields[]): Promise<Standing> {
  if (await exempt(person)) return 'exempt';
  if (await hasRecord(person)) return 'signed';
  const signature = comments.find((comment) => account(comment.user)?.id === person.id && isSignature(text(comment.body)));
  if (!signature) return 'missing';
  if (record) await writeRecord(person, signature);
  return 'signed';
}

async function report(comments: Fields[], body: string, failed: boolean): Promise<void> {
  const previous = comments.find((comment) => account(comment.user)?.login === ACTIONS_BOT && text(comment.body).startsWith(COMMENT_MARKER));
  if (previous && text(previous.body) !== body) await must('PATCH', `/repos/${repo}/issues/comments/${String(previous.id)}`, { body });
  else if (!previous && failed) await must('POST', `/repos/${repo}/issues/${number}/comments`, { body });
  if (!failed) { await must('POST', `/repos/${repo}/issues/${number}/labels`, { labels: [SIGNED_LABEL] }); return; }
  const removed = await call('DELETE', `/repos/${repo}/issues/${number}/labels/${SIGNED_LABEL}`);
  if (!succeeded(removed.status) && removed.status !== STATUS.notFound) throw new Error(`removing the ${SIGNED_LABEL} label: ${removed.status}`);
}

async function main(): Promise<void> {
  const pull = fields(await must('GET', `/repos/${repo}/pulls/${number}`), 'pull request');
  if (text(pull.state) !== 'open') { console.log(`pull request #${number} is ${text(pull.state)}; nothing to check`); return; }
  const head = text(fields(pull.head, 'head').sha);
  const opener = account(pull.user);
  if (!opener) throw new Error(`pull request #${number} has no author`);
  const signers = whoMustSign(opener, (await pages(`/repos/${repo}/pulls/${number}/commits`)).map(commitAuthor));
  const comments = await pages(`/repos/${repo}/issues/${number}/comments`);
  const standings = new Map<Account, Standing>();
  for (const person of signers.accounts) standings.set(person, await standing(person, comments));
  const agreementUrl = `${serverUrl}/${repo}/blob/HEAD/${AGREEMENT_PATH}`;
  const result = verdict(standings, signers.unlinked, agreementUrl);
  for (const [person, state] of standings) console.log(`${person.login}: ${state}`);
  for (const commit of signers.unlinked) console.log(`${commit.sha}: author ${commit.name} has no GitHub account`);
  await must('POST', `/repos/${repo}/statuses/${head}`, { state: result.state, context: statusContext, description: result.description, target_url: agreementUrl });
  await report(comments, result.comment, result.state === 'failure');
  console.log(`${statusContext}: ${result.state} on ${head}, ${result.description}`);
}

await main();
