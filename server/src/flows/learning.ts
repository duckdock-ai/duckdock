import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { z } from 'zod';
import { learningInterval, learningOn } from '../settings/config.js';
import { addEvent, endRunRow, getProject, getTask, newId, NOTHING_SPENT, RUN_KIND, skillChangesOf, startRunRow, tasksChangingSkill, type Task } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce, when } from '../platform/lifecycle.js';
import { forkedReview, reviewableOf } from './forkedReview.js';

export const LESSONS_AGENT = 'Lessons';
const READS = ['Read', 'Grep', 'Glob', 'ToolSearch'];
const SKILL_TOOLS = `${DUCKDOCK_TOOL}skill_`;
const mayUse = (tool: string) => READS.includes(tool) || tool.startsWith(SKILL_TOOLS);

const REVIEW = `Stop working on the task: this message is not from the people of the project. It starts a review of the conversation above, and you are now the keeper of the team's skill library. Do not continue the task, do not answer anyone, do not touch the files of the work.

A skill is the instruction for one class of work: the steps in order, the commands that work, how the result must look for these people, and the pitfalls. The next agent that meets this class of work loads the skill and gets it right the first time.

Look through the whole conversation for what is worth keeping:
- a person or a reviewer corrected how the work was done, its style, its order or what the result must look like;
- a way of doing something that was not obvious, took several tries to find, and worked;
- a skill that was loaded during this work and turned out wrong, out of date or missing a step.

Tools: skill_list shows the library, skill_read loads one skill, skill_patch changes one place of a skill, skill_edit replaces a whole skill, skill_create makes a new one, skill_write_file and skill_remove_file keep a skill's supporting files. They may wait behind the tool search: load the ones you need in one ToolSearch call, for example "select:${SKILL_TOOLS}list,${SKILL_TOOLS}read,${SKILL_TOOLS}patch,${SKILL_TOOLS}create".

Where the lesson goes, first that fits:
1. A skill was loaded during this work and the lesson belongs to it: patch that skill.
2. A skill in the library already covers this class of work: read it and patch the step the lesson belongs to. Fix a wrong sentence in place; never append "update:" notes. The same lesson twice is one rule.
3. The lesson is long reference material, a template or a script for a class of work a skill already covers: put it into a supporting file of that skill (references/, templates/, scripts/) and add one line to SKILL.md saying when to read it.
4. No skill covers it: create one named for the class of work, never for this task, so that the next lesson of the same class has a home.

Write the rule and one clause of why. Do not narrate what happened here, and keep task ids, dates and quotes out of a skill. Never remove a skill.

Do not keep:
- a failure of the environment (a missing program, a key that was not set, a broken install, a sandbox or a permission that refused a command): people fix those;
- a way around such a failure (running the check another way because the shell refused it, skipping a step that would not start): it hides the failure from the people who must fix it, and the skill tools refuse it;
- a claim that a tool or a feature does not work;
- an error that went away on its own;
- a wish for this one task that nobody stated as a standing rule;
- a way of working that did not succeed by the end of the conversation;
- what the repository's own instructions or the project knowledge already say.

Most real work teaches something: a correction, a command that had to be found, a step a skill missed. "Nothing to save" is an allowed answer, but it is not the expected one: give it only after you have looked for each of the three kinds above. End with one sentence saying what you saved and why, or why there was nothing.`;

function keptLesson(task: Task, skill: string): void {
  const why = skillChangesOf(skill).find((change) => change.task_id === task.id)?.why ?? '';
  announce('lessonKept', { taskId: task.id, source: 'lesson', place: skill, title: skill, text: why, seen: tasksChangingSkill(skill, task.project_id) });
}

async function learn(task: Task) {
  const from = reviewableOf(task.id);
  if (!from) throw new CommandError('invalid', m().nothingToLearnFrom);
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.learning, projectId: task.project_id, taskId: task.id, agent: LESSONS_AGENT, runtime: from.runtime, model: '', connectionId: from.connectionId });
  let told: Awaited<ReturnType<typeof forkedReview>> = null;
  try { told = await forkedReview(task.id, REVIEW, mayUse, 'lessons'); }
  finally { endRunRow(runId, told?.ok ? 'ok' : 'error', told ?? NOTHING_SPENT, told?.model ?? ''); }
  const saved = [...new Set(told?.saved ?? [])];
  const tokens = (told?.tokens_in ?? 0) + (told?.tokens_out ?? 0);
  addEvent(task.id, 'system', 'dock', saved.length ? m().lessonsSaved(saved.join(', '), tokens) : m().lessonsNothing(tokens));
  for (const skill of saved) keptLesson(task, skill);
  return { saved, tokens };
}

const failed = (task: Task) => (e: unknown) => { addEvent(task.id, 'system', 'dock', m().lessonsFailed(e instanceof Error ? e.message : String(e))); };

const since = new Map<string, number>();
when('agentRunOver', ({ taskId, calls, readOnly, learns, ok, saved }) => {
  if (readOnly || !learns || !learningOn()) return;
  const counted = saved ? 0 : (since.get(taskId) ?? 0) + calls;
  const interval = learningInterval();
  const task = getTask(taskId);
  if (!ok || !interval || counted < interval || !task || !reviewableOf(taskId)) { since.set(taskId, counted); return; }
  since.delete(taskId);
  void learn(task).catch(failed(task));
});
when('runOver', ({ taskId, how }) => { if (how === 'deleted') since.delete(taskId); });

export const taskLearn = define({
  name: 'task.learn',
  effect: 'write',
  description: 'Review the work of the agents of a task now and work what it taught into the skill library, without waiting for the usual interval. Answers with the skills it saved and what the review cost. Works while DuckDock still holds the last run of an agent of the task.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    const task = getTask(id);
    if (!task || !getProject(task.project_id)) throw new CommandError('not_found', m().taskNotFound);
    since.delete(task.id);
    return learn(task);
  },
});
