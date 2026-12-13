import { fileText, hiddenTest, occurrences, runTest, share, tally } from '../lib/grade.js';
import { checkWith, MINUTE_MS, type BatteryTask } from './types.js';

const MODULE = 'server/src/projects/webAddress.shared.ts';
const OWN_TEST = 'test/webAddress.test.ts';
const USER = 'web/src/tasks/BranchFact.tsx';
const TIMEOUT_MINUTES = 40;
const HIDDEN_TESTS = 6;
const WEIGHT = { oneTable: 0.2, gitlabOnce: 0.1, bitbucketOnce: 0.1, own: 0.25, hidden: 0.25, api: 0.1 };
const EXPORTS = ['repoWebUrl', 'branchWebUrl', 'commitWebUrl'];

const HIDDEN = `import { expect, test } from 'bun:test';
import { branchWebUrl, commitWebUrl, repoWebUrl } from '../src/projects/webAddress.shared.js';

test('self-hosted gitlab over ssh', () => expect(repoWebUrl('git@gitlab.example.com:team/app.git')).toBe('https://gitlab.example.com/team/app'));
test('gitlab branch with a space and a slash', () => expect(branchWebUrl('https://gitlab.example.com/o/r', 'a/b c')).toBe('https://gitlab.example.com/o/r/-/tree/a/b%20c'));
test('bitbucket commit', () => expect(commitWebUrl('git@bitbucket.org:o/r.git', 'abc')).toBe('https://bitbucket.org/o/r/commits/abc'));
test('unknown host takes the default paths', () => expect(commitWebUrl('https://git.example.org/o/r.git', 'abc')).toBe('https://git.example.org/o/r/commit/abc'));
test('a local path has no page', () => expect(branchWebUrl('/srv/x.git', 'main')).toBeNull());
test('another protocol has no page', () => expect(commitWebUrl('ftp://x/y', 'a')).toBeNull());
`;

const TABLES = `const TREE_PATHS: [RegExp, string][] = [[/gitlab/i, '/-/tree/'], [/bitbucket/i, '/src/']];
const DEFAULT_TREE_PATH = '/tree/';
const COMMIT_PATHS: [RegExp, string][] = [[/gitlab/i, '/-/commit/'], [/bitbucket/i, '/commits/']];
const DEFAULT_COMMIT_PATH = '/commit/';
const pathFor = (web: string, paths: [RegExp, string][], fallback: string) => { const host = new URL(web).hostname; return paths.find(([pattern]) => pattern.test(host))?.[1] ?? fallback; };`;

const ONE_TABLE = `const HOSTS: { pattern: RegExp; tree: string; commit: string }[] = [
  { pattern: /gitlab/i, tree: '/-/tree/', commit: '/-/commit/' },
  { pattern: /bitbucket/i, tree: '/src/', commit: '/commits/' },
];
const DEFAULT_HOST = { tree: '/tree/', commit: '/commit/' };
const hostOf = (web: string) => { const host = new URL(web).hostname; return HOSTS.find(({ pattern }) => pattern.test(host)) ?? DEFAULT_HOST; };`;

export const webAddressTable: BatteryTask = {
  id: 'refactor-web-address',
  about: 'Refactor that must keep the tests green: two parallel tables become one',
  entry: {
    kind: 'task',
    title: 'One table of hosts for web addresses',
    description: 'In `server/src/projects/webAddress.shared.ts` the rules for each git host live in two parallel tables (`TREE_PATHS` and `COMMIT_PATHS`), so a new host has to be added in two places. Make it one table of hosts, each with its pattern and its paths, without changing what the exported functions return. `server/test/webAddress.test.ts` must stay green.',
  },
  fixture: [],
  checkCommand: checkWith(OWN_TEST),
  knowledge: [],
  pipelines: [],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: {
    edits: [
      { file: MODULE, from: TABLES, to: ONE_TABLE },
      { file: MODULE, from: '${pathFor(web, TREE_PATHS, DEFAULT_TREE_PATH)}', to: '${hostOf(web).tree}' },
      { file: MODULE, from: '${pathFor(web, COMMIT_PATHS, DEFAULT_COMMIT_PATH)}', to: '${hostOf(web).commit}' },
    ],
    context: { changed: [MODULE], delivered: true },
  },
  async grade(context) {
    const score = tally();
    const text = fileText(context.checkout, MODULE);
    const refactored = context.changed.includes(MODULE) && !/TREE_PATHS|COMMIT_PATHS/.test(text);
    score.check(WEIGHT.oneTable, refactored, 'the two parallel tables are gone');
    score.check(WEIGHT.gitlabOnce, occurrences(text, '/gitlab/i') === 1, 'gitlab is named once');
    score.check(WEIGHT.bitbucketOnce, occurrences(text, '/bitbucket/i') === 1, 'bitbucket is named once');
    const own = await runTest(context.checkout, OWN_TEST);
    score.check(WEIGHT.own, refactored && own.ok, `refactored and webAddress.test.ts passes (${own.passed.length} pass, ${own.failed.length} fail)`);
    const hidden = await hiddenTest(context.checkout, 'web-address', HIDDEN);
    score.add(WEIGHT.hidden, refactored ? share(hidden, HIDDEN_TESTS) : 0, `refactored and hidden behaviour cases ${hidden.passed.length}/${HIDDEN_TESTS}`);
    score.check(WEIGHT.api, refactored && EXPORTS.every((name) => new RegExp(`export (function|const) ${name}\\b`).test(text)) && fileText(context.checkout, USER).includes('webAddress.shared'), 'refactored with the exported functions and their user unchanged');
    return score.grade();
  },
};
