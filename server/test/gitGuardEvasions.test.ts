import { expect, test } from 'bun:test';
import { guard, type Guarded } from '../src/flows/policy.js';
import { m } from '../src/platform/i18n.js';

const at: Guarded = { cwd: '/tmp/worktree', readOnly: false, hosts: null };
const reasonOf = (command: string) => { const verdict = guard(at, 'Bash', { command }); return verdict.allow ? null : verdict.reason; };

const PUSH_EVASIONS = [
  'git push',
  'git -C ../other push origin main',
  'git -c user.name=x push',
  'git --git-dir=.git push',
  'git --git-dir .git --work-tree . push',
  'git --no-pager -P push',
  'GIT_TRACE=1 git push',
  'env GIT_TRACE=1 git push',
  'env -i PATH=/usr/bin git push',
  'command git push',
  'exec git push',
  'nohup git push &',
  'timeout 60 git push',
  '/usr/bin/git push',
  '"git" push',
  "'git' 'push'",
  'g""it pu""sh',
  "g'i't p'u'sh",
  '\\git \\push',
  "$'\\x67it' push",
  "$'\\147it' push",
  'git${IFS}push',
  'git$IFS push',
  'git\tpush',
  'gi? push',
  'g[i]t pu*h',
  '{git,} push',
  'true && git push',
  'false || git push',
  'ls; git push',
  'ls | git push',
  'echo $(git push)',
  'echo `git push`',
  'echo "$(git -C x push)"',
  '(git push)',
  '{ git push; }',
  'if true; then git push; fi',
  'git push>/dev/null 2>&1',
  "bash -c 'git push'",
  'sh -c "git -C dir push"',
  "zsh -lc 'cd x && git push'",
  "eval 'git push'",
  'xargs -n1 git push < remotes',
  'find . -maxdepth 0 -exec git push \;',
  'git -c alias.p=push p',
  "git -c 'alias.p=!git push' p",
  '"$(git --exec-path)"/git-push origin',
  'git-push origin',
  "bash <<'EOF'\ngit push\nEOF",
];

const WORKTREE_EVASIONS = ['git worktree add ../x', 'git -C .. worktree list', "sh -c 'git --git-dir=.git worktree prune'", 'git -c alias.w=worktree w add y'];

const ALLOWED = [
  'git status',
  'git -C sub log --oneline',
  'git commit -m "describe the change"',
  'git fetch origin && git rebase origin/main',
  'git stash push -m wip',
  'echo pushed',
  'gitk',
  'npm run push-docs',
];

test.each(PUSH_EVASIONS)('git push is refused however it is spelled: %p', (command) => {
  expect(reasonOf(command)).toBe(m().denyGitPush);
});

test.each(WORKTREE_EVASIONS)('git worktree is refused however it is spelled: %p', (command) => {
  expect(reasonOf(command)).toBe(m().denyWorktree);
});

test.each(ALLOWED)('an ordinary command is not mistaken for a push: %p', (command) => {
  expect(reasonOf(command)).toBeNull();
});
