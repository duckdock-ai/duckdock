import { describe, expect, test } from 'bun:test';
import { messageProblems } from '../src/platform/commitRules.js';

describe('commit messages', () => {
  test('a conventional message with a body passes', () => {
    expect(messageProblems('feat(board): filter tasks by step\n\nThe board keeps the filter per view.')).toEqual([]);
  });

  test('a breaking change marker and a scope with a dash pass', () => {
    expect(messageProblems('refactor(task-ext)!: store plugin fields apart')).toEqual([]);
  });

  test('a first line without a type is refused', () => {
    expect(messageProblems('The board filters tasks')).toHaveLength(1);
  });

  test('a final dot and an unknown type are refused', () => {
    expect(messageProblems('feat: add filters.')).toHaveLength(1);
    expect(messageProblems('feature: add filters')).toHaveLength(1);
  });

  test('an AI co-author trailer is refused', () => {
    const problems = messageProblems('fix: keep the slot\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>');
    expect(problems).toHaveLength(1);
  });

  test('a person as co-author passes', () => {
    expect(messageProblems('fix: keep the slot\n\nCo-authored-by: Mona Lisa <mona@example.com>')).toEqual([]);
  });

  test('a generated-with line is refused', () => {
    expect(messageProblems('docs: explain triggers\n\n🤖 Generated with some tool')).toHaveLength(1);
  });

  test('comment lines git adds to the editor are ignored', () => {
    expect(messageProblems('chore: bump bun\n# Please enter the commit message')).toEqual([]);
  });

  test('git merge commits are not held to the shape', () => {
    expect(messageProblems("Merge branch 'main' into fix/slot")).toEqual([]);
  });

  test('a long first line from a bot such as Dependabot passes, from a person it does not', () => {
    const long = 'build(deps): bump google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml from 2.3.8 to 2.7.1';
    expect(messageProblems(long, 'dependabot[bot]')).toEqual([]);
    expect(messageProblems(long, 'Mona Lisa')).toHaveLength(1);
  });
});
