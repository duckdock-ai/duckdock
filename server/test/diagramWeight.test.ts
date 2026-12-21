import { expect, test } from 'bun:test';
import { applyOps, EMPTY_DIAGRAM, parseDiagram, printDiagram } from '../src/knowledge/diagram.shared.js';

test('a link keeps its weight through printing and reading, beside its label and tone', () => {
  const drawn = applyOps(EMPTY_DIAGRAM, [
    { op: 'add', kind: 'block', id: 'a', title: 'A' }, { op: 'add', kind: 'block', id: 'b', title: 'B' }, { op: 'add', kind: 'block', id: 'c', title: 'C' },
    { op: 'link', from: 'a', to: 'b', label: '12 uses', tone: 'blue', weight: 3 },
    { op: 'link', from: 'b', to: 'c', weight: 1 },
  ]);
  const read = parseDiagram(printDiagram(drawn));
  expect(read.links).toEqual([{ from: 'a', to: 'b', label: '12 uses', tone: 'blue', weight: 3 }, { from: 'b', to: 'c', label: '', weight: 1 }]);
  expect(applyOps(read, [{ op: 'link', from: 'a', to: 'b', weight: null }]).links[0]).toEqual({ from: 'a', to: 'b', label: '12 uses', tone: 'blue' });
});
