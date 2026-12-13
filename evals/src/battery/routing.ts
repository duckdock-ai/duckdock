import { tally } from '../lib/grade.js';
import { MINUTE_MS, type BatteryTask } from './types.js';

const RIGHT_ROUTE = 'Interface polish';
const TIMEOUT_MINUTES = 10;
const WEIGHT = { route: 0.6, reason: 0.3, oneTask: 0.1 };
const REASONED = /^Route ".+" chosen by lead agent: .{10,}/;
const CODER = 'Coder';

export const routing: BatteryTask = {
  id: 'lead-routing',
  about: 'A request in chat where the lead agent must pick the right pipeline among several seeded ones; the task is stopped once routed',
  entry: {
    kind: 'chat',
    text: 'On the task board the cards in a column sit too close to each other; give them a little more room between cards. Please start a task for it.',
  },
  fixture: [],
  checkCommand: '',
  knowledge: [],
  pipelines: [
    { name: 'Data migration', purpose: 'A change to stored data: a new table or column, a migration, a backfill of existing rows.', steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Project check', type: 'check' }, { name: 'Code review', type: 'review', agent: 'Reviewer' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] },
    { name: RIGHT_ROUTE, purpose: 'A visual change to the web interface only: spacing, colours, sizes, the layout of a screen. A person checks it on the screen; no code review.', steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] },
    { name: 'Security fix', purpose: 'A fix to who may do what: access, sign-in, secrets, permissions.', steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Code review', type: 'review', agent: 'Reviewer' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] },
  ],
  routeOnly: true,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [], context: { route: RIGHT_ROUTE, routeEvent: `Route "${RIGHT_ROUTE}" chosen by lead agent: a visual change to the board only`, tasksCreated: 1 } },
  async grade(context) {
    const score = tally();
    score.check(WEIGHT.route, context.route === RIGHT_ROUTE, `route (${context.route ?? 'no task'})`);
    score.check(WEIGHT.reason, REASONED.test(context.routeEvent ?? ''), `route reason recorded (${context.routeEvent ?? 'none'})`);
    score.check(WEIGHT.oneTask, context.tasksCreated === 1, `one task created (${context.tasksCreated})`);
    return score.grade();
  },
};
