import { afterAll, expect, test } from 'bun:test';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import { RESUME_AFTER_RESTART } from '../src/db/runs.js';
import { reviewerRemarks } from '../src/flows/agentEnd.js';
import { callFailedInput, eachFailedInput } from '../src/flows/callStep.js';
import { stepErrorInput } from '../src/flows/dispatcher.js';
import { joinConflictInput, joinRemarks } from '../src/flows/joinStep.js';
import { checksFailedInput } from '../src/flows/hosting.js';
import { outsideRunFailedInput } from '../src/flows/serviceStep.js';
import { checkFailedInput } from '../src/flows/stepPolicy.js';
import { modelsFailedInput } from '../src/models/modelCommands.js';
import { mergeConflictInput } from '../src/plugins/core/dockSteps.js';

const before = getLanguage();
afterAll(() => setLanguage(before));

const inputs = () => ({
  check: checkFailedInput('bun test', '1 failed'),
  merge: mergeConflictInput('main'),
  error: stepErrorInput('Build', 'exit 2'),
  join: joinRemarks('Reviews'),
  joinConflict: joinConflictInput('A', 'a.ts'),
  review: reviewerRemarks('Review', '- a.ts:3 missing check'),
  checks: checksFailedInput('lint https://ci/1'),
  outside: outsideRunFailedInput('failure', 'https://ci/2'),
  each: eachFailedInput('Child (t1)'),
  call: callFailedInput('Child', 't1'),
  models: modelsFailedInput('## Orders (orders.tla)\nviolated'),
  restart: RESUME_AFTER_RESTART,
});

test('what a task agent is handed after a step is English whatever language people use, and changes only with its snapshot', () => {
  setLanguage('ru');
  const inRussian = inputs();
  setLanguage('en');
  expect(inputs()).toEqual(inRussian);
  expect(inRussian).toMatchSnapshot();
});
