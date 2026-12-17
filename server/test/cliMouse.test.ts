import { describe, expect, test } from 'bun:test';
import { parseKeys } from '../../cli/src/chat/keys.js';
import { footerRowAt, viewport } from '../../cli/src/chat/screen.js';

describe('the mouse in the terminal chat', () => {
  test('a click, a release and the wheel arrive as mouse keys with their cell', () => {
    expect(parseKeys('\u001b[<0;12;30M\u001b[<0;12;30m').keys).toEqual([{ kind: 'mouse', button: 0, x: 12, y: 30, down: true }, { kind: 'mouse', button: 0, x: 12, y: 30, down: false }]);
    expect(parseKeys('\u001b[<64;1;1M\u001b[<65;1;1M').keys.map((key) => (key.kind === 'mouse' ? key.button : -1))).toEqual([64, 65]);
  });

  test('the answer to where the cursor is arrives as its row and column, typed text around it stays text', () => {
    expect(parseKeys('a\u001b[27;3Rb').keys).toEqual([{ kind: 'text', text: 'a' }, { kind: 'cursor', row: 27, column: 3 }, { kind: 'text', text: 'b' }]);
  });

  test('a click lands on the footer row under it, counted from where the cursor stands', () => {
    const footer = { rows: ['panel head', 'task one', 'task two', '› typed', 'status'], row: 3, column: 9 };
    expect(footerRowAt(footer, 27, 25)).toBe(1);
    expect(footerRowAt(footer, 27, 28)).toBe(4);
    expect(footerRowAt(footer, 27, 10)).toBeNull();
  });
});

describe('scrolling the transcript with the wheel', () => {
  const lines = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`);

  test('the view shows the rows that end the given distance above the last line', () => {
    expect(viewport(lines, 0, 3)).toEqual({ rows: ['line 48', 'line 49', 'line 50'], from: 48, to: 50, scroll: 0 });
    expect(viewport(lines, 10, 3)).toEqual({ rows: ['line 38', 'line 39', 'line 40'], from: 38, to: 40, scroll: 10 });
  });

  test('scrolling past the first line stops at it', () => {
    expect(viewport(lines, 500, 3)).toEqual({ rows: ['line 1', 'line 2', 'line 3'], from: 1, to: 3, scroll: 47 });
    expect(viewport(['only'], 5, 3)).toEqual({ rows: ['only'], from: 1, to: 1, scroll: 0 });
  });
});
