import { z } from 'zod';
import { getMemory, getPipeline, getProject, saveMemory, setPageData, type MemoryEntry } from '../db.js';
import { printDiagram } from '../knowledge/diagram.shared.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { flowChart } from './chart.js';

const DOCK = 'dock';
const pageOf = (flowId: string, projectId: string) => `flow-${flowId}-${projectId}`;

export const flowChartDraw = define({
  name: 'flow.chart',
  effect: 'write',
  description: 'Draw how a task can go through a flow as a diagram in the knowledge of a project: every step it can reach, where each outcome leads, where the task ends, where it stops for a person because the rounds ran out, and where it would be stranded. The diagram is built from the same function the dispatcher uses to move tasks; drawing again replaces it.',
  input: z.object({ pipeline_id: z.string(), project_id: z.string() }),
  run: ({ pipeline_id, project_id }): MemoryEntry => {
    const flow = getPipeline(pipeline_id);
    if (!flow) throw new CommandError('not_found', m().noSuchPipeline);
    if (!getProject(project_id)) throw new CommandError('not_found', m().chartNoProject);
    const words = m();
    const body = printDiagram(flowChart(flow, {
      start: words.chartStart, end: words.chartEnd, made: words.chartMade(flow.name),
      outcome: (id) => words.chartOutcome[id] ?? id, counted: words.chartCounted, held: words.chartHeld, stranded: words.chartStranded,
    }));
    const id = pageOf(flow.id, project_id);
    const page = { project_id, kind: 'diagram' as const, title: words.chartTitle(flow.name), body, author: DOCK, origin: 'dock' as const, accepted: true };
    const saved = getMemory(id) ? saveMemory({ ...page, id }) : saveMemory({ ...page, as: id });
    setPageData(saved.id, { layout: '{}' });
    return saved;
  },
});
