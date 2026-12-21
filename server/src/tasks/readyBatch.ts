import { z } from 'zod';
import { getProject, getTask, listTasks, pendingAccept, taskReport, type Project, type Task } from '../db.js';
import { CommandError, define, run, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { waitingOf } from '../people/waiting.js';
import { awaitsDecision } from '../flows/dispatcher.js';
import { gateOf } from '../flows/gate.js';
import { taskEvidence } from '../flows/evidenceCommands.js';
import { riskOfChange } from '../flows/risk.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { taskApprove } from './reviewCommands.js';

const MAX_BATCH = 100;

const SHOWN_NAMES = 2;
const namesOf = (names: string[]): string => { const shown = names.slice(0, SHOWN_NAMES).join(', '); return names.length > SHOWN_NAMES ? m().setup.andMore(shown, names.length - SHOWN_NAMES) : shown; };

function plainSingle(task: Task): string | null {
  if (waitingOf(task)?.kind !== 'accept' || !awaitsDecision(task)) return m().singleWhy.waits;
  const gate = gateOf(task);
  return gate.held || gate.state === 'unsatisfied' ? m().singleWhy.held : null;
}

function checkedSingle(task: Task): string | null {
  const evidence = taskEvidence(task);
  const checks = taskReport(task).work?.checks ?? [];
  const notGreen = [...checks.filter((check) => !check.passed).map((check) => check.command), ...evidence.filter((one) => one.state !== 'passed').map((one) => m().singleWhy.evidence(one.name || one.kind, one.state))];
  if (notGreen.length) return m().singleWhy.notGreen(namesOf(notGreen));
  const kinds = new Set(evidence.map((one) => one.kind));
  const ran = kinds.has(EVIDENCE_KIND.check) || (checks.length > 0 && kinds.has(EVIDENCE_KIND.links));
  return ran ? null : m().singleWhy.unchecked;
}

export async function singleReason(task: Task, project: Project): Promise<string | null> {
  const plain = plainSingle(task) ?? checkedSingle(task);
  if (plain) return plain;
  const { touched } = await riskOfChange(project, task);
  return touched.length ? m().singleWhy.risky(namesOf([...new Set(touched.map((place) => place.path))])) : null;
}

const waitingIn = (projectId: string): Task[] => listTasks().filter((task) => task.project_id === projectId && task.status === 'review' && task.kind !== 'epic' && !task.archived);
function projectOf(id: string, actor: Actor): Project {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().agentsDoNotChangeTasks);
  const project = getProject(id);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  return project;
}

interface Named { id: string; title: string }
interface Sorted { ready: Named[]; accepting: Named[]; single: (Named & { why: string })[] }
async function sortWaiting(project: Project, tasks: Task[]): Promise<Sorted> {
  const sorted: Sorted = { ready: [], accepting: [], single: [] };
  for (const task of tasks) {
    const why = await singleReason(task, project);
    const named = { id: task.id, title: task.title };
    if (why) sorted.single.push({ ...named, why });
    else (pendingAccept(task.id) ? sorted.accepting : sorted.ready).push(named);
  }
  return sorted;
}

export const taskReadyToAccept = define({
  name: 'task.ready_to_accept',
  effect: 'read',
  description: 'Which tasks of a project wait only for a plain acceptance and can be accepted together: finished as reported, every check really run and passed, nothing named in the report missing, no risky place of the project touched, no hold on the decision. Those already being accepted with an undo window are listed under accepting; the rest are listed under single with the reason each needs its own look. Accept the ready ones together with task.accept_ready.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }, actor): Promise<Sorted> => {
    const project = projectOf(project_id, actor);
    return sortWaiting(project, waitingIn(project.id));
  },
});

export const taskAcceptReady = define({
  name: 'task.accept_ready',
  effect: 'write',
  lead: 'ask',
  description: 'Accept several tasks at once that task.ready_to_accept lists as ready. Each is checked again and accepted with the same acceptance as one task, so each still goes through its own merge and its conflict handling; a task that is no longer ready is left waiting and listed under single with the reason.',
  input: z.object({
    project_id: z.string(),
    ids: z.array(z.string()).min(1).max(MAX_BATCH).describe('Ids of the tasks to accept, from task.ready_to_accept'),
    undoable: z.boolean().optional().describe('Record each acceptance now and carry it out when the undo window ends, so the person can take it back meanwhile. Only a person accepts this way.'),
  }),
  run: async ({ project_id, ids, undoable }, actor): Promise<{ accepted: string[]; accepting: Named[]; single: Sorted['single'] }> => {
    const project = projectOf(project_id, actor);
    const asked = ids.flatMap((id) => { const task = getTask(id); return task && task.project_id === project.id ? [task] : []; });
    const { ready, accepting, single } = await sortWaiting(project, asked);
    const accepted: string[] = [];
    for (const task of ready) {
      await run(taskApprove, { id: task.id, ...(undoable ? { undoable } : {}) }, actor);
      accepted.push(task.id);
    }
    return { accepted, accepting, single };
  },
});
