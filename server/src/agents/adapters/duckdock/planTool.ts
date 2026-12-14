import { PLAN_TOOL, todosInput, todosPlan } from '../../plan.js';
import { planDone, planNow, type PlanItem } from '../../plan.shared.js';
import { declared } from './fileTools.js';
import type { LoopTool } from './loop.js';
import { callsOf, type Message } from './transcript.js';

export const PLAN_DESCRIPTION = [
  'Keep the plan of the work: the whole list of items, each pending, in_progress or completed. Every call replaces the plan, and the people of the project see it as it changes.',
  'Make a plan when the work has three or more steps. Mark an item in_progress before you start it, keep at most one in_progress, and mark it completed as soon as it is done and checked. Add the items you find on the way.',
].join('\n');
export const ONE_AT_A_TIME = 'Only one item can be in_progress at a time. Send the plan again with one item in_progress.';
const MARKS: Record<PlanItem['state'], string> = { pending: '[ ]', in_progress: '[>]', completed: '[x]' };

export const planLines = (items: PlanItem[]): string => items.map((item) => `${MARKS[item.state]} ${item.text}`).join('\n');

function lastPlan(context: Message[]): PlanItem[] | null {
  for (const message of [...context].reverse()) {
    const call = message.role === 'assistant' ? callsOf(message).findLast((one) => one.name === PLAN_TOOL) : undefined;
    const plan = call ? todosInput.safeParse(call.input) : null;
    if (plan?.success) return todosPlan(plan.data.todos);
  }
  return null;
}

export function planTool(): LoopTool {
  return {
    name: PLAN_TOOL, description: PLAN_DESCRIPTION, parallel: false, input: todosInput, inputSchema: declared(todosInput),
    run: (input) => {
      const items = todosPlan(todosInput.parse(input).todos);
      if (items.filter((item) => item.state === 'in_progress').length > 1) return { text: ONE_AT_A_TIME, isError: true };
      const now = planNow(items);
      return { text: [`Plan kept: ${planDone(items)} of ${items.length} done.`, now ? `Now: ${now.text}` : ''].filter(Boolean).join(' ') };
    },
    kept: (context) => {
      const items = lastPlan(context);
      return items?.length ? `The plan so far, kept from before the summary:\n${planLines(items)}` : '';
    },
  };
}
