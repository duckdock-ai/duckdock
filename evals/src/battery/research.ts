import { tally } from '../lib/grade.js';
import { MINUTE_MS, type BatteryTask } from './types.js';

const RESEARCH_ROUTE = 'Research';
const TIMEOUT_MINUTES = 30;
const RESEARCH_PURPOSE = 'A question that needs an answer, not code: how it is built, why it is so, what to choose, where the cause is. The result is a report and proposals to Knowledge.';
const WEIGHT = { route: 0.3, noCode: 0.2, review: 0.1, merge: 0.15, group: 0.1, where: 0.15 };
const ANSWER = 'The review step sends the task back by `changes`, the merge step by `conflict`, and a group by `changes`; this is set in server/src/plugins/core/coreSteps.ts.';

export const research: BatteryTask = {
  id: 'research-rework-outcomes',
  about: 'A question asked in chat that comes back as an answer, not code: through a research route, or straight in the chat when the code at hand answers it',
  entry: {
    kind: 'chat',
    text: 'A question, no code changes: which built-in pipeline step types have an outcome that sends the task back to its author for rework, through which outcome each, and where in the code is that defined?',
  },
  fixture: [],
  checkCommand: '',
  knowledge: [],
  pipelines: [{ name: RESEARCH_ROUTE, purpose: RESEARCH_PURPOSE, steps: [{ name: 'Research', type: 'knowledge', agent: 'Reviewer' }, { name: 'Operator review', type: 'human' }] }],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [], context: { changed: [], route: RESEARCH_ROUTE, answer: ANSWER } },
  async grade(context) {
    const score = tally();
    const answer = context.answer.toLowerCase();
    const answeredHere = context.tasksCreated === 0 && context.answer.trim().length > 0;
    score.check(WEIGHT.route, context.route === RESEARCH_ROUTE || answeredHere, `research route taken or answered in the chat (${context.route ?? (answeredHere ? 'answered in the chat' : 'no task, no answer')})`);
    score.check(WEIGHT.noCode, context.changed.length === 0, `no code changed (${context.changed.join(', ') || 'nothing'})`);
    score.check(WEIGHT.review, /\breview\b[\s\S]{0,200}\bchanges\b|\bchanges\b[\s\S]{0,200}\breview\b/.test(answer), 'answer: review returns by changes');
    score.check(WEIGHT.merge, /\bmerge\b[\s\S]{0,200}\bconflict\b|\bconflict\b[\s\S]{0,200}\bmerge\b/.test(answer), 'answer: merge returns by conflict');
    score.check(WEIGHT.group, /\bgroup\b/.test(answer), 'answer: group steps return too');
    score.check(WEIGHT.where, answer.includes('coresteps.ts'), 'answer: names coreSteps.ts');
    return score.grade();
  },
};
