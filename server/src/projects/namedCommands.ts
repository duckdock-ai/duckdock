import { z } from 'zod';
import type { Project } from '../db.js';
import { readJson } from '../platform/stored.js';

export const MAX_NAMED_COMMANDS = 20;
const MAX_NAME_CHARS = 40;
const MAX_LINE_CHARS = 2000;

export const namedCommand = z.object({ name: z.string().trim().min(1).max(MAX_NAME_CHARS), command: z.string().trim().min(1).max(MAX_LINE_CHARS) });
export type NamedCommand = z.infer<typeof namedCommand>;
export const namedCommands = z.array(namedCommand).max(MAX_NAMED_COMMANDS)
  .refine((list) => new Set(list.map((c) => c.name)).size === list.length);

export const commandsOf = (project: Pick<Project, 'commands'>): NamedCommand[] => readJson(project.commands, z.array(namedCommand), []);
