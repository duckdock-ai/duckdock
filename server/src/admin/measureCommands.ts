import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { cacheUseSince, getProject, startingContexts } from '../db.js';
import { readJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';
import { leadContextParts } from '../chat/chat.js';
import { cacheStats } from '../platform/cache.js';

const measuredPart = z.object({ name: z.string(), tokens: z.number(), kind: z.string().optional(), loaded: z.boolean().optional() });
const measuredShape = z.object({ total: z.number(), parts: z.array(measuredPart), systemTools: z.array(measuredPart), mcpTools: z.array(measuredPart), promptSections: z.array(measuredPart) }).nullable();

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 7;
const MAX_DAYS = 90;
const PERCENT = 100;

export const harnessMeasure = define({
  name: 'harness.measure',
  effect: 'read',
  description: "Measure what the lead agent of a project carries in its context before the first message, and what the latest run of each kind (work, review, …) carried when it started: the system prompt, built-in tools, MCP tools (loaded and deferred behind tool search), MCP instructions, skills and memory files, in tokens. Opens an idle runtime session and calls no model. Also how much of the input of recent runs was read from the prompt cache, by kind of run, and how DuckDock's own caches are doing (the same as harness.caches).",
  input: z.object({ project_id: z.string(), days: z.number().int().min(1).max(MAX_DAYS).default(DEFAULT_DAYS) }),
  run: async ({ project_id, days }) => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    const cache = cacheUseSince(Date.now() - days * DAY_MS).map((one) => ({ ...one, read_share: one.tokens_in ? Math.round((one.cache_read / one.tokens_in) * PERCENT) : 0 }));
    const runs = startingContexts().map((one) => ({ kind: one.kind, agent: one.agent_name, started: one.started, context: readJson(one.context, measuredShape, null) }));
    return { lead: await leadContextParts(project), runs, cache, caches: cacheStats() };
  },
});

export const harnessCaches = define({
  name: 'harness.caches',
  effect: 'read',
  description: "How DuckDock's own in-memory caches are doing since the server started: for each named cache, how long a value stays fresh (ttl_ms, null for no limit), how many entries it may hold and holds now, hits and misses, loads it ran, entries pushed out by the size limit and entries dropped because something they depend on changed.",
  input: z.object({}),
  run: () => cacheStats(),
});
