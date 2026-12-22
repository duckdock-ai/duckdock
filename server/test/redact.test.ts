import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { addChat, addEvent, addNotice, createProject, createTask, listChat, listEvents, setChatText } from '../src/db.js';
import { redacted } from '../src/platform/redact.js';
import { present } from '../src/platform/present.shared.js';
import { HIDDEN_KEY } from '../src/platform/secretShapes.shared.js';

const mixed = (prefix: string, length: number) => prefix + 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zC'.repeat(4).slice(0, length);
const SAMPLES: Record<string, string> = {
  anthropic: mixed('sk-ant-' + 'api03-', 90),
  openai: mixed('sk-' + 'proj-', 48),
  github: mixed('gh' + 'p_', 36),
  githubFine: mixed('github' + '_pat_', 60),
  gitlab: mixed('gl' + 'pat-', 20),
  awsId: 'AK' + 'IA' + 'IOSFODNN7EXAMPLE',
  google: 'AI' + 'za' + 'SyD3x4mpl3K3y_f0r-T3st1ngPurp0s3s0Q',
  slack: 'xo' + 'xb-' + '1234567890-0987654321-' + mixed('', 24),
  jwt: 'ey' + 'JhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 'ey' + 'JzdWIiOiIxMjM0NTY3ODkwIn0.' + mixed('', 43),
};

test('provider keys, tokens and signed tokens are hidden wherever they stand in the text', () => {
  for (const [name, key] of Object.entries(SAMPLES)) {
    const text = `${name}: export VALUE=${key} and more`;
    expect(redacted(text)).toBe(`${name}: export VALUE=${HIDDEN_KEY} and more`);
  }
});

test('a private key block is hidden whole, and a cut-off one to its end', () => {
  const begin = '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----';
  const end = '-----END ' + 'OPENSSH PRIVATE KEY-----';
  expect(redacted(`before\n${begin}\nb3BlbnNzaC1rZXktdjEAAAAA\nQyNTUxOQAAACD\n${end}\nafter`)).toBe(`before\n${HIDDEN_KEY}\nafter`);
  expect(redacted(`cat id\n${begin}\nb3BlbnNzaC1rZXktdjEAAAAA`)).toBe(`cat id\n${HIDDEN_KEY}`);
});

test('a random value after a secret-like name is hidden, the name stays', () => {
  const secret = mixed('', 40);
  expect(redacted(`aws_secret_access_key = ${'wJalrXUtnFEMI/K7MDENG/bPxRfiCY' + 'EXAMPLEKEY'}`)).toBe(`aws_secret_access_key = ${HIDDEN_KEY}`);
  expect(redacted(`DEPLOY_TOKEN=${secret}`)).toBe(`DEPLOY_TOKEN=${HIDDEN_KEY}`);
  expect(redacted(`{"client_secret": "${secret}"}`)).toBe(`{"client_secret": "${HIDDEN_KEY}"}`);
  expect(redacted(`curl -H "Authorization: Bearer ${secret}"`)).toBe(`curl -H "Authorization: Bearer ${HIDDEN_KEY}"`);
  expect(redacted(`postgres://app:${'s3cr3t-Pa55'}@db.local:5432/app`)).toBe(`postgres://app:${HIDDEN_KEY}@db.local:5432/app`);
});

test('hashes, ids, commit ids, paths and plain words stay as they are', () => {
  const kept = [
    'commit 3f786850e387550fdab836ed7e6dc881de23001b',
    'merged at 3f78685 into main',
    'sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    'cache_key=9f86d081884c7d659a2feaa0c55ad015',
    'task id 0f8fad5b-d9cb-469f-a165-70867728950e',
    'session_token=0f8fad5b-d9cb-469f-a165-70867728950e',
    'tokens_in: 1843221, max_tokens=4096',
    'token_file=/home/dev/.config/service/token1',
    'const token = process.env.GITHUB_TOKEN_VALUE;',
    'the password must be at least 16 characters long',
    'sk-short and ghp_short are not keys',
    'integrity sha512-' + 'AbCdEfGh'.repeat(4),
  ];
  for (const text of kept) expect(redacted(text)).toBe(text);
});

test('the task feed, chat lines and notices are stored with the keys hidden', () => {
  const key = SAMPLES.github ?? '';
  const project = createProject({ name: 'Redaction', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'leak' });
  addEvent(task.id, 'tool', 'worker', `Bash: echo ${key}`, { detail: `output ${key}` });
  const event = listEvents(task.id).at(-1);
  expect([event?.text, event?.detail]).toEqual([`Bash: echo ${HIDDEN_KEY}`, `output ${HIDDEN_KEY}`]);
  const line = present(addChat(project.id, 'agent', `the token is ${key}`, { conversationId: currentConversation(project.id, signedBy()).id }), 'the chat line');
  expect(line.text).toBe(`the token is ${HIDDEN_KEY}`);
  setChatText(line.id, `now ${key}`);
  expect(listChat(currentConversation(project.id, signedBy()).id).find((one) => one.id === line.id)?.text).toBe(`now ${HIDDEN_KEY}`);
  const notice = addNotice({ project_id: project.id, task_id: task.id, subject: task.id, kind: 'stopped', title: `failed with ${key}`, text: `error: bad credentials ${key}`, people: [] });
  expect([notice.title, notice.text]).toEqual([`failed with ${HIDDEN_KEY}`, `error: bad credentials ${HIDDEN_KEY}`]);
});
