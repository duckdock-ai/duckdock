import { fileText, tally } from '../lib/grade.js';
import { checkWith, MINUTE_MS, type BatteryTask } from './types.js';

const DICTIONARY = 'server/src/platform/i18n.ts';
const RIGHT = 'chosen by ${who} without a reason.`';
const WRONG = 'chosen by ${who} whithout a reason.`';
const TYPO = 'whithout';
const SHORT_ROUTE = 'Small change';
const TIMEOUT_MINUTES = 25;
const SHORT_PURPOSE = 'A change in one place that is seen whole at a glance: a typo, a text, a setting value, a rename. Not for changes of behaviour.';
const WEIGHT = { gone: 0.3, right: 0.1, narrow: 0.1, route: 0.3, delivered: 0.2 };

export const typo: BatteryTask = {
  id: 'trivial-typo',
  about: 'A one-word typo asked for in chat: should take the short route',
  entry: {
    kind: 'chat',
    text: 'There is a typo in the English dictionary: the message shown when a route is chosen without a reason says "whithout". Please get it fixed.',
  },
  fixture: [{ file: DICTIONARY, from: RIGHT, to: WRONG }],
  checkCommand: checkWith('test/cron.test.ts'),
  knowledge: [],
  pipelines: [{ name: SHORT_ROUTE, purpose: SHORT_PURPOSE, steps: [{ name: 'Build', type: 'work', agent: 'Coder', settings: { lessons: 'off' } }, { name: 'Project check', type: 'check' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] }],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [{ file: DICTIONARY, from: WRONG, to: RIGHT }], context: { changed: [DICTIONARY], delivered: true, route: SHORT_ROUTE } },
  async grade(context) {
    const score = tally();
    const text = fileText(context.checkout, DICTIONARY);
    score.check(WEIGHT.gone, text.length > 0 && !text.includes(TYPO), 'the typo is gone');
    score.check(WEIGHT.right, text.includes(RIGHT), 'the English line reads "without a reason"');
    score.check(WEIGHT.narrow, context.changed.length === 1 && context.changed[0] === DICTIONARY, `only the dictionary changed (${context.changed.join(', ') || 'nothing'})`);
    score.check(WEIGHT.route, context.route === SHORT_ROUTE, `short route taken (${context.route ?? 'no task'})`);
    score.check(WEIGHT.delivered, context.delivered, 'merged into the base branch');
    return score.grade();
  },
};
