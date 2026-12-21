import { z } from 'zod';
import { getProject, getTask, type Project, type Task } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { taskChanges } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { globMatches, riskPathsOf } from '../projects/riskPaths.js';
import { EVIDENCE_SOURCE, recordEvidence } from './evidence.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';

export async function riskOfChange(project: Project, task: Task) {
  const files = (await taskChanges(project, task)) ?? [];
  const lines = files.reduce((sum, file) => sum + (file.added ?? 0) + (file.removed ?? 0), 0);
  const touched = riskPathsOf(project.risk_paths).flatMap((place) => files.filter((file) => globMatches(place.pattern, file.path)).map((file) => ({ path: file.path, pattern: place.pattern, level: place.level, why: place.why })));
  return { files: files.length, lines, touched };
}

export const evidenceAssessRisk = define({
  name: 'evidence.assess_risk',
  rules: 'free',
  effect: 'write',
  lead: 'never',
  description: 'Measure the risk of a task\'s change and record it as evidence of the kind risk: the files and lines changed, and every sensitive place of the project it touches with that place\'s level and why. The data has files, lines, touched and places (the levels touched, joined with commas), so conditions decide what is too large or too sensitive. Failed means it touches a sensitive place.',
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }) => {
    const task = getTask(task_id);
    const project = task && getProject(task.project_id);
    if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
    const { files, lines, touched } = await riskOfChange(project, task);
    const places = [...new Set(touched.map((place) => place.level))].join(',');
    const data = { files, lines, places, touched };
    return recordEvidence({ task, project, kind: EVIDENCE_KIND.risk, step: '', source: EVIDENCE_SOURCE.risk, status: touched.length ? 'failed' : 'passed', data });
  },
});
