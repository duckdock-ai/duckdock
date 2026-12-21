import { z } from 'zod';
import { getProject } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { codeAbout, codeOverview, findingsOf } from '../models/projectGraph.js';
import { FINDING } from '../models/codeGraph.shared.js';
import { mapStatusOf, storedProjectGraph } from './mapGraph.js';
import { queueMapPass } from './mapQueue.js';

const MAX_PLACE_CHARS = 300;
const project = (id: string) => { const found = getProject(id); if (!found) throw new CommandError('not_found', m().projectMissing); return found; };

export const mapStatus = define({
  name: 'map.status',
  effect: 'read',
  description: "The state of a project's code map: the commit of the base branch it was built from, how far the base has moved since (`behind`, `freshness`), the files and areas it holds, files it could not read with the reason, languages it has no reader for, and the progress of a build that is running. The map describes the base branch, never a task's own changes.",
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => mapStatusOf(project(project_id)),
});

export const mapBuild = define({
  name: 'map.build',
  effect: 'write',
  description: "Update a project's code map from its base branch now, instead of waiting for the next merge. Only files that changed since the last build are read again; `full: true` reads every file. It runs in the background: map.status shows the progress.",
  input: z.object({ project_id: z.string(), full: z.boolean().optional() }),
  run: ({ project_id, full }) => {
    project(project_id);
    queueMapPass(project_id, full === true);
    return { queued: true };
  },
});

export const projectCodeWhole = define({
  name: 'project.code_whole',
  effect: 'read',
  lead: 'never',
  description: "Every declaration of a project's code and every use between them, with the findings, from the code map of the base branch. It is large: the interface draws the project map from it. An agent asks project.code_about instead.",
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => { project(project_id); return storedProjectGraph(project_id); },
});

export const projectCodeAbout = define({
  name: 'project.code_about',
  effect: 'read',
  description: "Ask the graph of a project's code instead of searching text. Without `about`: the areas (folders of source files), the uses between them, and the findings: `loop`, two areas using each other (`ids` from the side with fewer uses, `count` uses); `ring`, three or more areas in a circle (`ids` start at its weakest use); `upside`, a settled area using a far less settled one; `hub`, a declaration many use; `wide`, a function using many; `unused`, a function nothing uses (`tested`: only tests use it); `large`, a long function (`count` lines). Findings between areas list in `via` the uses that hold them, on the side to cut. The overview lists the first of each kind (the rest counted in `findings_not_listed`); `findings` set to a kind lists all of it. With `about` set to an area, folder, file or declaration (`path#name`): what is inside, what outside uses it, what it uses. Findings become work grouped by place, never a task per finding: one epic, a task per area or set of files changed together, each finding a criterion the graph can check, small ones in one task, `needs` for order. TypeScript and JavaScript are read; a use through a string or a dynamic import is not seen.",
  input: z.object({ project_id: z.string(), about: z.string().trim().max(MAX_PLACE_CHARS).default(''), findings: z.enum(FINDING).optional() }),
  run: async ({ project_id, about, findings }) => {
    project(project_id);
    const graph = await storedProjectGraph(project_id);
    if (findings) return findingsOf(graph, findings);
    return about ? codeAbout(graph, about) : codeOverview(graph);
  },
});
