import { describe, expect, test } from 'bun:test';
import { chatBanner, LARGE_BANNER, WIDE_BANNER } from '../../cli/src/lib/banner.js';
import { duckRows, DUCK_WIDTH, LARGE_DUCK_WIDTH } from '../../cli/src/lib/duck.js';
import { drawText, Composer } from '../../cli/src/chat/composer.js';
import { parseKeys } from '../../cli/src/chat/keys.js';
import { Stream, renderLine, type Ink } from '../../cli/src/chat/markdown.js';
import { complete, parseSlash, taskArgs } from '../../cli/src/chat/slash.js';
import { cut, elapsed, statusLine } from '../../cli/src/chat/status.js';
import { answerOf, stepText } from '../../cli/src/chat/view.js';

const marked: Ink = { bold: (t) => `<b>${t}</b>`, italic: (t) => `<i>${t}</i>`, code: (t) => `<c>${t}</c>`, muted: (t) => `<m>${t}</m>`, heading: (t) => `<h>${t}</h>` };
const plain = { spinner: (t: string) => t, muted: (t: string) => t };
const words = { tokens: (_count: number, shown: string) => `${shown} tokens`, context: (p: number) => `context ${p}%`, queued: (n: number) => `${n} waiting`, stop: 'Esc to stop' };
const working = { activity: 'thinking', elapsedMs: 12_000, model: 'Haiku 5.5', tokens: 1234, context: 41, queued: 1 };

describe('slash commands in the terminal chat', () => {
  test('a known command is read with its arguments, an alias leads to its command', () => {
    expect(parseSlash('/return abc12 make it shorter')).toEqual({ kind: 'slash', name: 'return', args: 'abc12 make it shorter' });
    expect(parseSlash('/exit')).toEqual({ kind: 'slash', name: 'quit', args: '' });
  });

  test('an unknown command goes to the lead agent as it is, and plain text is not a command', () => {
    expect(parseSlash('/compact')).toEqual({ kind: 'other', name: 'compact', args: '' });
    expect(parseSlash('hello /task')).toEqual({ kind: 'text' });
    expect(parseSlash('//not a command')).toEqual({ kind: 'text' });
  });

  test('tab completes a command name, then a task id after a command that takes a task', () => {
    const known = { tasks: ['51b6ca52', '51c0ffee', '9a1b2c3d'], models: ['haiku', 'sonnet'] };
    expect(complete('/ap', known)).toEqual({ line: '/approve ', options: [] });
    expect(complete('/t', known).options).toEqual(['/title', '/task', '/tasks']);
    expect(complete('/task 51', known)).toEqual({ line: '/task 51', options: ['51b6ca52', '51c0ffee'] });
    expect(complete('/task 9', known)).toEqual({ line: '/task 9a1b2c3d ', options: [] });
    expect(complete('/model ha', known)).toEqual({ line: '/model haiku ', options: [] });
  });

  test('a task is named by a unique start of its id; otherwise the words are the note', () => {
    expect(taskArgs('51b fix the wording', ['51b6ca52', '9a1b2c3d'])).toEqual({ id: '51b6ca52', rest: 'fix the wording' });
    expect(taskArgs('fix the wording', ['51b6ca52'])).toEqual({ id: null, rest: 'fix the wording' });
  });
});

describe('streamed answer in the terminal', () => {
  test('only finished lines are printed while the answer streams, the rest when it is said', () => {
    const stream = new Stream(marked);
    expect(stream.draft('Hello **wor')).toEqual([]);
    expect(stream.draft('Hello **world**\nsecond li')).toEqual(['', 'Hello <b>world</b>']);
    expect(stream.draft('Hello **world**\nsecond line\nthi')).toEqual(['second line']);
    expect(stream.said('Hello **world**\nsecond line\nthird')).toEqual(['third']);
  });

  test('an answer that was not streamed is printed whole, once', () => {
    const stream = new Stream(marked);
    expect(stream.said('One\nTwo')).toEqual(['', 'One', 'Two']);
    expect(stream.draft('')).toEqual([]);
  });

  test('a line inside a code fence keeps its text as written', () => {
    const shape = { fenced: false };
    expect(renderLine('```ts', shape, marked)).toBe('<m>```ts</m>');
    expect(renderLine('const a = **b**;', shape, marked)).toBe('<c>const a = **b**;</c>');
    expect(renderLine('```', shape, marked)).toBe('<m>```</m>');
    expect(renderLine('- item with `code`', shape, marked)).toBe('• item with <c>code</c>');
    expect(renderLine('## Plan', shape, marked)).toBe('<h>Plan</h>');
    expect(renderLine('**Plan for `greet.ts`**', shape, marked)).toBe('<b>Plan for <c>greet.ts</c></b>');
  });
});

describe('status line while the lead agent works', () => {
  test('a wide terminal shows activity, time, model, tokens, context, the queue and how to stop', () => {
    expect(statusLine(working, words, 120, plain)).toBe('⠋ thinking… 12s · Haiku 5.5 · 1.2k tokens · context 41% · 1 waiting · Esc to stop');
  });

  test('a narrow terminal drops the least needed parts first and never overflows', () => {
    const line = statusLine(working, words, 48, plain);
    expect(line).toBe('⠋ thinking… 12s · 1 waiting · Esc to stop');
    expect(Bun.stringWidth(statusLine(working, words, 10, plain))).toBeLessThanOrEqual(10);
  });

  test('a coloured line is cut by what shows, keeps its colours whole and closes them', () => {
    const red = (t: string) => `\u001b[31m${t}\u001b[0m`;
    const line = `${red('✓')} task_create title: a long title`;
    const shown = cut(line, 12);
    expect(Bun.stringWidth(shown)).toBe(12);
    expect(shown.startsWith(red('✓'))).toBe(true);
    expect(Bun.stripANSI(shown)).toBe('✓ task_crea…');
    expect(cut(red('a long red text'), 6)).toBe('\u001b[31ma lon…\u001b[0m');
  });

  test('elapsed time reads as seconds, then minutes, then hours', () => {
    expect(elapsed(9_500)).toBe('9s');
    expect(elapsed(65_000)).toBe('1m 05s');
    expect(elapsed(3_720_000)).toBe('1h 02m');
  });
});

describe('start banner', () => {
  const facts = { version: 'v0.1.1', project: 'tiny', place: '/work/tiny', model: 'Haiku 5.5 · Claude Code', waiting: '2 waiting for you', hint: '/help' };

  test('a wide terminal shows the large duck beside the facts', () => {
    const lines = chatBanner(facts, 100);
    expect(lines).toHaveLength(duckRows(false, 'large').length);
    expect(lines.some((line) => line.includes('DuckDock v0.1.1'))).toBe(true);
    expect(lines.every((line) => Bun.stringWidth(line) < 100)).toBe(true);
  });

  test('a terminal too narrow for the large duck gets the small one', () => {
    const lines = chatBanner(facts, LARGE_BANNER - 1);
    expect(lines).toHaveLength(duckRows(false, 'small').length);
    expect(lines.every((line) => Bun.stringWidth(line) < LARGE_BANNER - 1)).toBe(true);
  });

  test('a narrow terminal leaves the duck out and keeps every line inside the width', () => {
    const lines = chatBanner({ ...facts, model: 'A very long model name that does not fit · a long connection name' }, 40);
    expect(lines[0]).toBe('DuckDock v0.1.1');
    expect(lines.join('\n')).not.toContain('█');
    expect(lines.every((line) => Bun.stringWidth(line) < 40)).toBe(true);
    expect(WIDE_BANNER).toBeGreaterThan(DUCK_WIDTH);
  });

  test('without colour the duck keeps its shape, with the eye and the wing left open', () => {
    for (const [size, width] of [['small', DUCK_WIDTH], ['large', LARGE_DUCK_WIDTH]] as const) {
      const rows = duckRows(false, size);
      expect(rows.every((row) => [...row].length === width)).toBe(true);
      expect(rows.join('')).not.toContain('\u001b');
    }
    expect(duckRows(false, 'large')).toHaveLength(duckRows(false, 'small').length * 2);
  });
});

describe('keys and the input field', () => {
  test('a paste arrives as one piece, even split between reads, and never sends', () => {
    const first = parseKeys('ab\u001b[200~line one\rline');
    expect(first.keys).toEqual([{ kind: 'text', text: 'ab' }]);
    const second = parseKeys(' two\u001b[201~\r', first.pasting);
    expect(second.keys).toEqual([{ kind: 'paste', text: 'line one\rline two' }, { kind: 'key', name: 'enter' }]);
  });

  test('escape alone stops, arrows and alt+enter are keys', () => {
    expect(parseKeys('\u001b').keys).toEqual([{ kind: 'key', name: 'escape' }]);
    expect(parseKeys('\u001b[A\u001b\r\t').keys).toEqual([{ kind: 'key', name: 'up' }, { kind: 'key', name: 'newline' }, { kind: 'key', name: 'tab' }]);
  });

  test('history comes back with the up arrow and the unsent text with the down arrow', () => {
    const composer = new Composer();
    composer.set('first'); composer.take();
    composer.set('draft');
    composer.edit('up');
    expect(composer.text).toBe('first');
    composer.edit('down');
    expect(composer.text).toBe('draft');
  });

  test('long input wraps inside the width and the cursor lands on the right row', () => {
    const drawn = drawText('abcdefgh\nxy', 11, 6, { first: '› ', next: '  ', width: 2 });
    expect(drawn.rows).toEqual(['› abcd', '  efgh', '  xy']);
    expect({ row: drawn.row, column: drawn.column }).toEqual({ row: 2, column: 4 });
  });
});

describe('what the chat shows of a step and an answer', () => {
  test('a tool step reads as its name and its input, even when the input was cut short', () => {
    expect(stepText('command {"name":"task.update","input":{"id":"x"}}')).toEqual({ name: 'command task.update', detail: 'input: {"id":"x"}' });
    expect(stepText('create_task {"title":"Add farewell","description":"In greet.ts, add an exp')).toEqual({ name: 'create_task', detail: 'title: Add farewell, description: In greet.ts, add an exp' });
  });

  test('a number picks the option of a question, other words are the answer', () => {
    const question = { question: 'Which?', header: '', multiSelect: true, options: [{ label: 'English', description: '' }, { label: 'German', description: '' }] };
    expect(answerOf(question, '2')).toBe('German');
    expect(answerOf(question, '1, 2')).toBe('English, German');
    expect(answerOf(question, 'Spanish please')).toBe('Spanish please');
    expect(answerOf(question, '7')).toBe('7');
  });
});
