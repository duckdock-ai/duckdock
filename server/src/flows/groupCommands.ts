import { z } from 'zod';
import { getPipeline, updatePipeline, type PipelineEdge, type PipelineLayout, type Stage } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { groupAbout, groupProblem, MAX_GROUP_ABOUT_CHARS, MAX_GROUP_NAME_CHARS, MAX_GROUPS, nextGroupName } from '../shapes/stepGroups.shared.js';
import type { StepGroup } from '../shapes/pipeline.shared.js';

const ID_RADIX = 36;
const ID_END = 10;
const newGroupId = () => `g-${Math.random().toString(ID_RADIX).slice(2, ID_END)}`;

export function groupsChecked(layout: PipelineLayout, stages: Stage[], edges: PipelineEdge[]): PipelineLayout {
  const known = new Set(stages.map((s) => s.id));
  const kept = Object.entries(layout.groups ?? {}).flatMap(([id, group]): [string, StepGroup][] => {
    const steps = group.steps.filter((step) => known.has(step));
    return steps.length ? [[id, { name: group.name, ...(groupAbout(group.description) ? { description: groupAbout(group.description) } : {}), steps }]] : [];
  });
  if (new Set(kept.map(([, group]) => group.name)).size !== kept.length) throw new CommandError('invalid', m().groupNamesUnique);
  for (const [id, group] of kept) {
    const problem = groupProblem(group.steps, known, edges, kept.filter(([other]) => other !== id).map(([, other]) => other));
    if (problem) throw new CommandError('invalid', m().groupRefused(group.name, m().groupWhy[problem]));
  }
  const rest: PipelineLayout = { steps: layout.steps, bends: layout.bends, ...(layout.notes ? { notes: layout.notes } : {}) };
  return kept.length ? { ...rest, groups: Object.fromEntries(kept) } : rest;
}

const stepIdsOf = (stages: Stage[], given: string[]) => given.map((one) => {
  const found = stages.find((s) => s.id === one || s.name === one);
  if (!found) throw new CommandError('invalid', m().groupStepUnknown(one));
  return found.id;
});

function groupMade(given: { name?: string | undefined; description?: string | undefined; steps?: string[] | undefined }, old: StepGroup | undefined, all: StepGroup[]): StepGroup {
  const about = groupAbout(given.description ?? old?.description);
  return { name: given.name ?? old?.name ?? nextGroupName(m().groupDefault, all.map((g) => g.name)), ...(about ? { description: about } : {}), steps: given.steps ?? old?.steps ?? [] };
}

export const pipelineGroup = define({
  name: 'pipeline.group',
  effect: 'write',
  description: 'Draw a frame with a name around adjacent steps of a pipeline draft, or change one (pass group). A group is only for people reading the canvas: it changes nothing in how tasks go. The steps must be one connected section with a single step taking lines from outside and a single step sending lines outside; the start and the end cannot be in a group, and a step belongs to one group at most. Steps are given by name or id. Answers with the group id and the groups of the draft.',
  input: z.object({
    id: z.string().describe('Pipeline id'),
    group: z.string().optional().describe('Id of an existing group to change; leave out to make a new one'),
    name: z.string().trim().min(1).max(MAX_GROUP_NAME_CHARS).optional().describe('The name on the frame; a new group without one is called "Group N"'),
    description: z.string().max(MAX_GROUP_ABOUT_CHARS).optional().describe('One short line under the name on what this part of the pipeline does; an empty text removes it'),
    steps: z.array(z.string()).min(1).optional().describe('The steps inside the frame, by name or id'),
  }),
  run: ({ id, group, name, description, steps }) => {
    const p = getPipeline(id);
    if (!p) throw new CommandError('not_found', m().noSuchPipeline);
    const groups = p.layout.groups ?? {};
    const old = group ? groups[group] : undefined;
    if (group && !old) throw new CommandError('not_found', m().groupMissing);
    if (!old && !steps) throw new CommandError('invalid', m().groupNeedsSteps);
    if (!old && Object.keys(groups).length >= MAX_GROUPS) throw new CommandError('invalid', m().groupsTooMany(MAX_GROUPS));
    const groupId = group ?? newGroupId();
    const made = groupMade({ name, description, steps: steps ? stepIdsOf(p.stages, steps) : undefined }, old, Object.values(groups));
    const layout = groupsChecked({ ...p.layout, groups: { ...groups, [groupId]: made } }, p.stages, p.edges);
    updatePipeline(id, { layout });
    return { group: groupId, groups: layout.groups ?? {} };
  },
});

export const pipelineUngroup = define({
  name: 'pipeline.ungroup',
  effect: 'write',
  description: 'Remove a frame from a pipeline draft; the steps inside stay where they are and keep their lines.',
  input: z.object({ id: z.string().describe('Pipeline id'), group: z.string().describe('Group id, from pipeline.group or the layout of the pipeline') }),
  run: ({ id, group }) => {
    const p = getPipeline(id);
    if (!p) throw new CommandError('not_found', m().noSuchPipeline);
    const { [group]: gone, ...left } = p.layout.groups ?? {};
    if (!gone) throw new CommandError('not_found', m().groupMissing);
    updatePipeline(id, { layout: { ...p.layout, groups: left } });
    return { groups: left };
  },
});
