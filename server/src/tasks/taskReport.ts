import { z } from 'zod';
import { listArtifacts } from '../flows/browser.js';
import { define } from '../platform/command.js';
import { getProject, taskProcesses } from '../db.js';
import { environmentsOf, shownEnvironment } from '../projects/environments.js';
import { taskRuns } from '../flows/flow.js';
import { taskChanges } from '../platform/git.js';
import { shownProcess } from '../processes/processes.js';
import { PASS, recordsEvidence, type Performer } from '../flows/steps.js';
import { decisionsReport } from '../flows/decisions.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { readJson } from '../platform/stored.js';
import { reach } from './reach.js';
import { runRecords } from '../projects/runRecords.js';
import { unfoundLinks } from '../flows/reportLinks.js';


const ran = z.object({ command: z.string(), passed: z.boolean(), output: z.string() });
const dockOutput = z.union([ran.transform((r) => [r]), z.object({ environments: z.array(ran) }).transform((o) => o.environments), z.object({ runs: z.array(ran) }).transform((o) => o.runs)]);
const reviewOutput = z.object({ verdict: z.string(), summary: z.string(), findings: z.array(z.object({ file: z.string(), line: z.number().nullable(), severity: z.string(), text: z.string() })) });
const workOutput = z.object({
  summary: z.string(), unfinished: z.string(), alsoChanged: z.string().default(''), unverified: z.string().default(''),
  checks: z.array(z.object({ command: z.string(), passed: z.boolean() })),
  criteria: z.array(z.object({ text: z.string(), met: z.boolean(), evidence: z.string() })),
});

const DOCK: Performer = 'dock';
type Confirmed = 'passed' | 'failed' | 'not_run';

export const taskReport = define({
  name: 'task.report',
  effect: 'read',
  description: 'What is known about a task\'s work and from whom: the files changed, the commands DuckDock ran itself with their output, the review findings, the decisions a decisions check was given and the ones the change breaks, where the project runs, the record of each agent run (model, tokens by kind, time and failures of each tool, the cost of each sub-agent; the same as in spend.task), and separately what the agent said without DuckDock having checked it, with the files, checks and tasks its report names that DuckDock did not find (unfound).',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const task = reach(id, actor);
    const project = getProject(task.project_id);
    const steps = taskRuns(task.id).flatMap((r) => r.steps).filter((s) => s.ended).sort((a, b) => (a.ended ?? 0) - (b.ended ?? 0));
    const work = steps.flatMap((s) => { const said = readJson(s.output, workOutput); return said ? [{ step: s.name, ts: s.ended ?? s.started, ...said }] : []; }).at(-1);
    const review = steps.flatMap((s) => { const given = s.performer === DOCK || recordsEvidence(s.kind, EVIDENCE_KIND.decisions) ? undefined : readJson(s.output, reviewOutput); return given ? [{ step: s.name, ts: s.ended ?? s.started, ...given }] : []; }).at(-1);
    const lastChange = work?.ts ?? 0;
    const latest = new Map<string, { step: string; ts: number; command: string; passed: boolean; output: string; current: boolean }>();
    for (const s of steps) {
      if (s.performer !== DOCK) continue;
      for (const r of readJson(s.output, dockOutput) ?? []) latest.set(`${s.node_id}\n${r.command}`, { step: s.name, ts: s.ended ?? s.started, ...r, current: (s.ended ?? 0) >= lastChange });
    }
    const checked = [...latest.values()];
    const confirmed = (command: string): Confirmed => { const seen = checked.find((c) => c.current && c.command === command); return seen ? (seen.passed ? 'passed' : 'failed') : 'not_run'; };
    return {
      changed: project ? await taskChanges(project, task) : null,
      checked,
      review: review ? { ...review, passed: review.verdict === PASS } : null,
      decisions: decisionsReport(task.id),
      claims: work ? { ...work, checks: work.checks.map((c) => ({ ...c, confirmed: confirmed(c.command) })) } : null,
      unfound: unfoundLinks(task.id),
      environments: environmentsOf(task.project_id).map(shownEnvironment),
      processes: taskProcesses(task.id).filter((p) => p.state !== 'ended').map(shownProcess),
      shots: listArtifacts(task.id).length,
      runs: runRecords(task.id),
    };
  },
});
