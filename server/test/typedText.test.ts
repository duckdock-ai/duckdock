import { expect, test } from 'bun:test';
import { typedText } from '../../web/src/knowledge/typedText.js';

function editorOf(saved: string) {
  let shown = saved;
  const sent: string[] = [];
  const waiting: (() => void)[] = [];
  const typed = typedText({
    read: () => shown,
    unchanged: (text) => text === saved,
    emit: (text) => { sent.push(text); },
    settle: () => {},
    later: (run) => { waiting.push(run); return () => { waiting.splice(waiting.indexOf(run), 1); }; },
  });
  return { typed, sent, waiting, type: (text: string) => { shown = text; typed.typed(); } };
}

test('text typed and submitted at once is the text the form sends, before the pause that saves it', () => {
  const editor = editorOf('');
  editor.type('A description typed by hand.');
  expect(editor.sent).toEqual([]);
  expect(editor.typed.flush()).toBe('A description typed by hand.');
  expect(editor.sent).toEqual(['A description typed by hand.']);
  expect(editor.typed.pending()).toBe(false);
  expect(editor.waiting).toEqual([]);
});

test('typing again waits for one pause, and the pause sends what is shown then', () => {
  const editor = editorOf('');
  editor.type('A');
  editor.type('AB');
  expect(editor.waiting).toHaveLength(1);
  editor.waiting[0]?.();
  expect(editor.sent).toEqual(['AB']);
});

test('a flush with nothing changed sends nothing and gives back the saved text', () => {
  const editor = editorOf('Saved.');
  expect(editor.typed.flush()).toBe('Saved.');
  expect(editor.sent).toEqual([]);
});
