import { z } from 'zod';
import { getProject, getTask } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { taskChanges } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { globMatches, riskPathsOf, type RiskLevel } from '../projects/riskPaths.js';
import { EVIDENCE_KIND, EVIDENCE_SOURCE, recordEvidence } from './evidence.js';

export const RISK_FILES_MEDIUM = 10;
export const RISK_LINES_MEDIUM = 400;
const RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };
const higher = (a: RiskLevel, b: RiskLevel): RiskLevel => (RANK[b] > RANK[a] ? b : a);

export const evidenceAssessRisk = define({
  name: 'evidence.assess_risk',
  effect: 'write',
  lead: 'never',
  description: 'Assess the risk of a task\'s change and record it as evidence of the kind risk: high or medium when it touches a place the project lists as sensitive, medium when it is large, low otherwise. Failed means high.',
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }) => {
    const task = getTask(task_id);
    const project = task && getProject(task.project_id);
    if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
    const files = (await taskChanges(project, task)) ?? [];
    const lines = files.reduce((sum, file) => sum + (file.added ?? 0) + (file.removed ?? 0), 0);
    const touched = riskPathsOf(project.risk_paths).flatMap((place) => files.filter((file) => globMatches(place.pattern, file.path)).map((file) => ({ ...place, path: file.path })));
    const large = files.length > RISK_FILES_MEDIUM || lines > RISK_LINES_MEDIUM;
    const level = touched.reduce<RiskLevel>((most, place) => higher(most, place.level), large ? 'medium' : 'low');
    const data = { level, files: files.length, lines, touched: touched.map((place) => ({ path: place.path, pattern: place.pattern, level: place.level, why: place.why })) };
    return recordEvidence({ task, project, kind: EVIDENCE_KIND.risk, step: '', source: EVIDENCE_SOURCE.risk, status: level === 'high' ? 'failed' : 'passed', data });
  },
});
