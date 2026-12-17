import { describe, expect, test } from 'bun:test';
import { actionLines, proposalLines, proposalOutcome } from '../../cli/src/chat/view.js';
import { useLanguage } from '../../cli/src/chat/words.js';

useLanguage('en');
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ command: 'task.create', title: `Task ${i + 1}`, id: `id${i + 1}abcdef` }));

describe('lead cards in the terminal', () => {
  test('the actions of one turn are one card that counts them and lists each with its id', () => {
    expect(actionLines(JSON.stringify({ kind: 'task', act: 'creates', items: items(3), by: '' }))).toEqual(['✓ Created 3 tasks', '  • Task 1  id1abcde', '  • Task 2  id2abcde', '  • Task 3  id3abcde']);
  });

  test('a single action names what it made and for whom', () => {
    expect(actionLines(JSON.stringify({ kind: 'task', act: 'creates', items: items(1), by: 'Ann' }))).toEqual(['✓ Created a task · for Ann', '  • Task 1  id1abcde']);
  });

  test('an open proposal lists its changes and says how to do it', () => {
    const open = { items: [{ command: 'task.create', title: 'Add a wish list', shown: 'A heart on every product', input: {} }, { command: 'task.create', title: 'Export orders', shown: 'Export orders', input: {} }], done: null };
    expect(proposalLines(JSON.stringify(open))).toEqual(['◇ Proposal: 2 changes', '  • Add a wish list', '    A heart on every product', '  • Export orders', '  Ctrl+Y or /do to do it']);
  });

  test('a done proposal says who did it and what was refused', () => {
    const done = { items: [{ command: 'task.create', title: 'Add a wish list', shown: '', input: {} }], done: { at: 1, by: 'Ann', results: [{ title: 'Add a wish list', ok: false, said: 'no room' }] } };
    expect(proposalLines(JSON.stringify(done))).toEqual(['◇ Proposal', '  • Add a wish list', '  Not done: Add a wish list — no room', '  Done · Ann']);
  });

  test('when a proposal is done later, one short line says so instead of the whole card again', () => {
    const done = { items: [{ command: 'task.create', title: 'Add a wish list', shown: '', input: {} }], done: { at: 1, by: '', results: [{ title: 'Add a wish list', ok: true, said: '' }] } };
    expect(proposalOutcome(JSON.stringify(done))).toEqual(['◇ Proposal · Done']);
    expect(proposalOutcome(JSON.stringify({ ...done, done: null }))).toEqual([]);
  });

  test('text that is not a card shows nothing', () => {
    expect(actionLines('not json')).toEqual([]);
    expect(proposalLines('{}')).toEqual([]);
  });
});
