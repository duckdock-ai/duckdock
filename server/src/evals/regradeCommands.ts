import { z } from 'zod';
import { getEvalCase, getEvalRun, setEvalRun } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { evalProject } from './evalCommands.js';
import { regradeFolder, storedCase } from './evalPrograms.js';
import { folderOf, ingest } from './evalRun.js';
import { shownRun } from './runCommands.js';
import { judgeAfter } from './checkCommands.js';

export const evalRegrade = define({
  name: 'eval.regrade',
  effect: 'write',
  description: 'Grade a finished check again from the trials it already recorded, with the examples\' checks as they are now: path checks are counted again from the recorded tool calls, command checks keep their recorded result, a check marked info only stops counting, and the verdict is computed again; for a check of a proposal a clear new answer is recorded on it. No agent runs and nothing is paid. Use it after changing a check instead of running the check again.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const run = getEvalRun(id);
    if (!run) throw new CommandError('not_found', m().evals.runMissing);
    const project = evalProject(actor, run.project_id);
    if (run.state === 'running') throw new CommandError('conflict', m().evals.runBusy);
    const ids = shownRun(run).case_ids;
    const stored = ids.flatMap((caseId) => { const row = getEvalCase(caseId); return row ? [storedCase(row, project)] : []; });
    const broken = await regradeFolder(folderOf(run), stored);
    ingest(run);
    if (!broken && run.improvement_id) await judgeAfter(run.improvement_id, actor)(run);
    return shownRun(setEvalRun(run.id, { note: broken ? m().evals.regradeBroken(broken) : m().evals.regraded }) ?? run);
  },
});
