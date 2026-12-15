import { describe, expect, test } from 'bun:test';
import { completeName, parseNamed } from '../../cli/src/chat/slash.js';
import { editsOf, fold, lineDiff, patchEdits } from '../../cli/src/here/diff.js';
import { HERE_ALIASES, HERE_SLASH } from '../../cli/src/here/slash.js';
import { FOLD_ROWS, TAIL_LINES, askLines, confirmsUndo, optionLabel, replyOf, stepLines, tailLines, undoLines } from '../../cli/src/here/view.js';
import { m } from '../src/platform/i18n.js';

const plain = (lines: string[]) => lines.map((line) => line.replace(/\u001b\[[0-9;]*m/g, ''));

describe('slash commands of a folder session', () => {
  test('a known command is read with its words; an alias leads to it; another word goes to the agent', () => {
    expect(parseNamed('/task write the docs', HERE_SLASH, HERE_ALIASES)).toEqual({ kind: 'slash', name: 'task', args: 'write the docs' });
    expect(parseNamed('/exit', HERE_SLASH, HERE_ALIASES)).toEqual({ kind: 'slash', name: 'quit', args: '' });
    expect(parseNamed('/compact', HERE_SLASH, HERE_ALIASES)).toEqual({ kind: 'other', name: 'compact', args: '' });
    expect(parseNamed('fix /task', HERE_SLASH, HERE_ALIASES)).toEqual({ kind: 'text' });
  });

  test('tab completes a command name and lists the ones that share the start', () => {
    expect(completeName('/rev', HERE_SLASH)).toEqual({ line: '/review ', options: [] });
    expect(completeName('/r', HERE_SLASH).options).toEqual(['/runtime', '/review']);
    expect(completeName('/mode a', HERE_SLASH)).toEqual({ line: '/mode a', options: [] });
  });
});

describe('an edit shown as a compact diff', () => {
  test('only the changed lines and one line around them are kept', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f'].join('\n');
    const after = ['a', 'b', 'c', 'D', 'e', 'f'].join('\n');
    expect(lineDiff(before, after)).toEqual([{ sign: ' ', text: 'c' }, { sign: '-', text: 'd' }, { sign: '+', text: 'D' }, { sign: ' ', text: 'e' }]);
  });

  test('a write is all added lines; a patch names its files; counts follow the rows', () => {
    const [write] = editsOf('Write', { file_path: '/w/new.ts', content: 'one\ntwo\n' });
    expect(write).toMatchObject({ path: '/w/new.ts', added: 2, removed: 0 });
    const patched = patchEdits(['*** Begin Patch', '*** Update File: src/a.ts', '@@', ' keep', '-old', '+new', '*** Add File: src/b.ts', '+hello', '*** End Patch'].join('\n'));
    expect(patched.map((p) => [p.path, p.added, p.removed])).toEqual([['src/a.ts', 1, 1], ['src/b.ts', 1, 0]]);
  });

  test('a long diff is folded, says how much is hidden, and keeps the whole for Ctrl+O', () => {
    const content = Array.from({ length: FOLD_ROWS + 5 }, (_, i) => `line ${i}`).join('\n');
    expect(fold(editsOf('Write', { file_path: 'x', content })[0]?.rows ?? [], FOLD_ROWS).hidden).toBe(5);
    const drawn = stepLines({ name: 'Write', input: { file_path: '/w/x.ts', content }, ok: true, output: '' }, '/w', 100);
    expect(plain(drawn.lines)[0]).toContain('Write x.ts +17');
    expect(drawn.lines).toHaveLength(FOLD_ROWS + 2);
    expect(drawn.whole).toHaveLength(FOLD_ROWS + 6);
  });

  test('a failed edit shows its error, not a diff', () => {
    const drawn = stepLines({ name: 'Edit', input: { file_path: '/w/a.ts', old_string: 'x', new_string: 'y' }, ok: false, output: 'old_string not found' }, '/w', 100);
    expect(plain(drawn.lines).join('\n')).toContain('old_string not found');
    expect(plain(drawn.lines).join('\n')).not.toContain('+ y');
  });
});

describe('command output and answers to a question', () => {
  test('a command shows the tail of its output and how many lines are above it', () => {
    const output = Array.from({ length: 9 }, (_, i) => `out ${i}`).join('\n');
    const tail = plain(tailLines(output, 80).lines);
    expect(tail).toHaveLength(TAIL_LINES + 1);
    expect(tail.at(-1)).toContain('out 8');
    expect(plain(stepLines({ name: 'Bash', input: { command: 'bun test' }, ok: true, output: 'ok' }, '/w', 80).lines)).toHaveLength(2);
    expect(stepLines({ name: 'Read', input: { file_path: '/w/a.ts' }, ok: true, output: 'text' }, '/w', 80).lines).toHaveLength(1);
  });

  test('an approval is answered only by one of its own options; other words are a message to queue, never a refusal', () => {
    const asked = (options: string[]) => ({ id: 'a', project_id: 'p', kind: 'command', tool: 'Bash', subject: 'bun test', input: {}, options, patterns: ['bun test *'], risk: '', reason: { text: 'Rule', rule_id: null } });
    const full = asked(['once', 'session', 'project', 'always', 'refuse']);
    expect(replyOf(full, '4')).toEqual({ kind: 'answer', answer: 'always' });
    expect(replyOf(full, 'y')).toEqual({ kind: 'answer', answer: 'once' });
    expect(replyOf(full, 'p')).toEqual({ kind: 'answer', answer: 'project' });
    expect(replyOf(full, 'n')).toEqual({ kind: 'answer', answer: 'refuse' });
    expect(replyOf(full, '6')).toEqual({ kind: 'note' });
    expect(replyOf(full, 'also rename add to sum')).toEqual({ kind: 'message' });
    expect(replyOf(full, 'no')).toEqual({ kind: 'message' });
    const unremembered = asked(['once', 'session', 'refuse']);
    expect(replyOf(unremembered, 'a')).toEqual({ kind: 'message' });
    expect(replyOf(unremembered, '3')).toEqual({ kind: 'answer', answer: 'refuse' });
    expect(replyOf(unremembered, '4')).toEqual({ kind: 'note' });
    expect(optionLabel(full, 'project')).toContain('bun test *');
  });

  test('an approval says why it was asked and where the rule lives', () => {
    const ask = { id: 'a', project_id: 'p1', kind: 'command', tool: 'Bash', subject: 'npm publish', input: {}, options: ['once', 'refuse'], patterns: [], risk: '', reason: { text: 'Rule "npm publish" from the Normal rule set.', rule_id: 'r9' } };
    const lines = plain(askLines(ask, '/w', 200)).join('\n');
    expect(lines).toContain(m().cli.here.why(ask.reason.text));
    expect(lines).toContain('/settings/permissions?project=p1&id=r9');
  });

  test('undo lists the files of the last turn and goes ahead only on a yes', () => {
    const lines = plain(undoLines([{ path: 'a.ts', kind: 'modified' }, { path: 'new.ts', kind: 'added' }, { path: 'b.ts', kind: 'deleted' }], 80));
    expect(lines.join('\n')).toContain(m().cli.here.undoTitle(3));
    expect(lines.filter((line) => /^ {2}[+~-] /.test(line))).toEqual(['  ~ a.ts', '  + new.ts', '  - b.ts']);
    expect(plain(undoLines([], 80))).toEqual([`  ${m().cli.here.undoNothing}`]);
    expect(['y', 'Yes', 'да'].every(confirmsUndo)).toBe(true);
    expect(['', 'n', 'undo it later'].some(confirmsUndo)).toBe(false);
  });
});
