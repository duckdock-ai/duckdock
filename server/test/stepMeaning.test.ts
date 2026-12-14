import { expect, test } from 'bun:test';
import { describeStepType } from '../src/flows/stepRegistry.js';
import { CORE_STEP_TYPES } from '../src/plugins/core/coreStepTypes.js';

const typed = (id: string) => {
  const found = CORE_STEP_TYPES.find((type) => type.id === id);
  if (!found) throw new Error(`no step type ${id}`);
  return describeStepType(found);
};

test('a step type says what it does and what each of its settings means, with choices and defaults', () => {
  const join = typed('join');
  expect(join).toContain('join: Where the branches of a fork meet');
  expect(join).toContain('blind (off | on; default off): on: shuffle the branches and label them A, B, C');
  expect(join).toContain('conflict → author (counts as a rework round; only when files is together)');
});

test('a step type says which evidence it records and whether it proves the work or needs proof', () => {
  expect(typed('review')).toContain('records evidence: review; needs proof before it');
  expect(typed('check')).toContain('records evidence: check; proves the work');
});

test('the watch step names its protected files setting by meaning', () => {
  expect(typed('watch')).toContain('watch_protected (default');
  expect(typed('watch')).toContain('change only with a person\'s word');
});
