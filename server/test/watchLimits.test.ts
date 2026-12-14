import { expect, test } from 'bun:test';
import { flakyCause, limitsOf, protectedOf, reasonFor, trimmedLog } from '../src/hosting/watchLimits.js';
import { commandTouchedBy, NO_PLACE } from '../src/flows/commandMatch.js';

const FAKE_KEY = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_');
const defaults = limitsOf();

test('the limits come from the step settings, with editable defaults', () => {
  expect(defaults).toMatchObject({ days: 7, pushes: 3, repeats: 2 });
  const mine = limitsOf({ watch_days: '2', watch_pushes: '5', watch_protected: 'secrets/**', watch_flaky: 'flaked' });
  expect(mine).toMatchObject({ days: 2, pushes: 5, protectedFiles: ['secrets/**'] });
  expect(flakyCause('it flaked once', mine)).toBe('flaked');
  expect(limitsOf({ watch_days: 'soon' }).days).toBe(7);
});

test('protected files cover workflows, owners, agent instructions, hooks and secret-shaped names', () => {
  const files = ['.github/workflows/ci.yml', 'CODEOWNERS', 'docs/CODEOWNERS', 'AGENTS.md', 'web/CLAUDE.md', '.claude/settings.json', '.githooks/pre-commit', '.env.local', 'keys/deploy.pem', 'config/db-credentials.json', 'src/index.ts', 'README.md'];
  expect(protectedOf(files, defaults)).toEqual(files.slice(0, -2));
});

const refused = (command: string, limits = defaults) => commandTouchedBy(limits.never, command, NO_PLACE);
test('merging, approving, auto-merge and force-push are refused in any spelling, and a person can only add to the list', () => {
  for (const command of ['gh pr merge 20 --squash', 'cd web && gh pr review 20 --approve', 'bash -c "gh pr merge 20"', 'GH_TOKEN=x gh api -X PUT repos/a/b/pulls/1/merge', 'gh api graphql -f query="mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }"', 'git push --force origin swim', 'git push -f', 'git push --force-with-lease', 'git push origin +swim', 'curl -X PUT https://api.github.com/repos/a/b/pulls/1/merge']) {
    expect(refused(command)).toBe(true);
  }
  for (const command of ['gh pr view 20', 'git push origin swim', 'gh pr checks 20', 'bun test']) expect(refused(command)).toBe(false);
  expect(refused('gh release create v1', limitsOf({ watch_never: 'gh release create' }))).toBe(true);
  expect(refused('gh pr merge 1', limitsOf({ watch_never: 'nothing' }))).toBe(true);
});

test('remarks and checks that always go to the person are named by reason', () => {
  expect(reasonFor('@duck: I think we should redesign this module', 'comment', defaults)).toBe('redesign');
  expect(reasonFor('@duck: this opens an SQL injection', 'comment', defaults)).toBe('security');
  expect(reasonFor('CodeQL', 'check', defaults)).toBe('security');
  expect(reasonFor("@duck: I disagree with this split, let's discuss", 'comment', defaults)).toBe('design debate');
  expect(reasonFor('@duck: please rename sink to float', 'comment', defaults)).toBe('');
});

test('a check is re-run only when its log shows a chance cause', () => {
  expect(flakyCause('npm ERR! network read ECONNRESET', defaults)).toBe('ECONNRESET');
  expect(flakyCause('The runner has received a shutdown signal.', defaults)).not.toBe('');
  expect(flakyCause('FAIL swim test: expected paddle, got sink', defaults)).toBe('');
});

test('a job log is cut to its last lines, without time stamps, colours or keys', () => {
  const escape = String.fromCharCode(27);
  const log = ['2026-12-14T10:00:00.1234567Z start', ...Array.from({ length: 300 }, (_, n) => `line ${n}`), `${escape}[31mFAIL${escape}[0m with ${FAKE_KEY}`].join('\n');
  const cut = trimmedLog(log);
  expect(cut.split('\n')).toHaveLength(120);
  expect(cut).not.toContain('start');
  expect(cut).not.toContain(escape);
  expect(cut).not.toContain(FAKE_KEY);
  expect(cut.endsWith('FAIL with [hidden key]')).toBe(true);
});
