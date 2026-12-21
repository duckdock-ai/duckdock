import { z } from 'zod';
import { findAgents, findPages, findPipelines, findTasks, type FoundNamed, type FoundPage, type FoundTask } from '../db.js';
import { define } from '../platform/command.js';

export const FIND_LIMIT = 8;
const MAX_LIMIT = 50;
const MAX_QUERY = 200;

export interface Found { tasks: FoundTask[]; pages: FoundPage[]; pipelines: FoundNamed[]; agents: FoundNamed[] }

export const workspaceFind = define({
  name: 'workspace.find',
  effect: 'read',
  description: 'Find things by the words of their title or name across every project: tasks (also by the first characters of their id), knowledge pages, pipelines and agents. Every word must appear; an empty query gives the most recently changed tasks and pages. Answers each kind as a short list, best match first, with ids to open or pass to other commands.',
  input: z.object({ query: z.string().max(MAX_QUERY), limit: z.number().int().min(1).max(MAX_LIMIT).optional() }),
  run: ({ query, limit = FIND_LIMIT }): Found => ({
    tasks: findTasks(query, limit),
    pages: findPages(query, limit),
    pipelines: query.trim() ? findPipelines(query, limit) : [],
    agents: query.trim() ? findAgents(query, limit) : [],
  }),
});
