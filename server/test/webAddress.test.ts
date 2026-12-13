import { expect, test } from 'bun:test';
import { branchWebUrl, commitWebUrl, repoWebUrl } from '../src/projects/webAddress.shared.js';

test('a remote in ssh or https form gives the repository page', () => {
  expect(repoWebUrl('git@github.com:duckdock-ai/duckdock.git')).toBe('https://github.com/duckdock-ai/duckdock');
  expect(repoWebUrl('https://gitlab.com/team/app.git')).toBe('https://gitlab.com/team/app');
  expect(repoWebUrl('ssh://git@git.example.org/team/app.git')).toBe('https://git.example.org/team/app');
  expect(repoWebUrl('/srv/repos/app.git')).toBeNull();
});

test('a branch page follows the way each host addresses a branch', () => {
  expect(branchWebUrl('git@github.com:o/r.git', 'duckdock/62f4-release')).toBe('https://github.com/o/r/tree/duckdock/62f4-release');
  expect(branchWebUrl('https://gitlab.com/o/r.git', 'duckdock/x')).toBe('https://gitlab.com/o/r/-/tree/duckdock/x');
  expect(branchWebUrl('git@bitbucket.org:o/r.git', 'feature')).toBe('https://bitbucket.org/o/r/src/feature');
});

test('a commit page follows each host too', () => {
  expect(commitWebUrl('git@github.com:o/r.git', 'abc123')).toBe('https://github.com/o/r/commit/abc123');
  expect(commitWebUrl('https://gitlab.com/o/r.git', 'abc123')).toBe('https://gitlab.com/o/r/-/commit/abc123');
});
