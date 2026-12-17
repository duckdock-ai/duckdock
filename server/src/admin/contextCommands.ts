import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { getConnection, getProject, getSetting } from '../db.js';
import { AGENT_RULES, CLAUDE_FOLDER_AGENT_RULES, CLAUDE_RULES, kbOf } from '../agents/adapters/projectRules.js';
import { CONTEXT_ITEMS, contextMark, type ChatContextShown } from '../chat/contextItems.shared.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { FORMAT, sourceOf } from './processCommands.js';

const CHAT_CONNECTION = 'chat_connection';
const RULE_FILES = [AGENT_RULES, CLAUDE_FOLDER_AGENT_RULES, CLAUDE_RULES];

export const chatContext = define({
  name: 'chat.context',
  effect: 'read',
  description: 'What the agents of a project are told before they start, for the context panel beside the chat: the instruction files in the repository (AGENTS.md, .claude/AGENTS.md, CLAUDE.md) with their size in KB, the process file when the repository has one, and the layer the process was imported with, and the connection the lead agent talks through. Nothing changes.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }): ChatContextShown => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
    const rules = RULE_FILES.flatMap((path) => { const full = join(project.repo_path, path); return existsSync(full) ? [{ path, kb: Math.max(1, kbOf(statSync(full).size)) }] : []; });
    const connection = getConnection(getSetting(CHAT_CONNECTION) ?? null)?.name ?? '';
    return { connection, rules, process: existsSync(join(project.repo_path, FORMAT.main)) ? FORMAT.main : '', layer: sourceOf(project)?.layer?.folder ?? '' };
  },
});

export const chatShowContext = define({
  name: 'chat.show_context',
  effect: 'read',
  description: `Point the person at one part of the context panel beside the chat, opening the panel when it is closed: ${CONTEXT_ITEMS.join(', ')}. environment is the project, folder, branch, model, mode and goal; instructions the rule files and the process; memory the plan, decisions and diagrams; connectors the connected services; outputs what this conversation made. In a task's thread worktree, route, brief and results point at the task's own panel. Use it when your answer is about that part.`,
  input: z.object({ item: z.enum(CONTEXT_ITEMS) }),
  touches: ({ item }) => [{ kind: 'field', id: contextMark(item), act: 'opens' }],
  run: ({ item }) => ({ shown: item }),
});
