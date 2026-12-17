export const SLASH_GROUPS = ['conversation', 'work', 'setup', 'info'] as const;
export type SlashGroup = (typeof SLASH_GROUPS)[number];

export interface SlashEntry { name: string; group: SlashGroup; command: string | null; takes: boolean; often: boolean }

const entry = (group: SlashGroup, name: string, command: string | null, more: Partial<Pick<SlashEntry, 'takes' | 'often'>> = {}): SlashEntry => ({ name, group, command, takes: more.takes ?? false, often: more.often ?? false });

export const SLASH_LIST: SlashEntry[] = [
  entry('conversation', 'new', 'chat.clear', { often: true }),
  entry('conversation', 'compact', 'chat.compact', { often: true }),
  entry('conversation', 'btw', 'chat.aside', { takes: true }),
  entry('conversation', 'stop', 'chat.stop'),
  entry('conversation', 'retry', 'chat.retry'),
  entry('conversation', 'rewind', 'chat.rewind'),
  entry('conversation', 'title', 'conversation.update', { takes: true }),
  entry('conversation', 'resume', 'conversation.open'),
  entry('conversation', 'queue', 'chat.unqueue'),
  entry('conversation', 'steer', 'chat.send', { takes: true }),
  entry('conversation', 'copy', null),
  entry('work', 'task', 'task.create', { takes: true, often: true }),
  entry('work', 'tasks', 'report.state'),
  entry('work', 'board', null),
  entry('work', 'state', 'report.state'),
  entry('work', 'agents', 'agent.working'),
  entry('work', 'goal', 'goal.set', { takes: true, often: true }),
  entry('work', 'approve', 'ask.answer'),
  entry('work', 'deny', 'ask.answer'),
  entry('work', 'diff', 'project.changes'),
  entry('work', 'review', 'pull.review_with_agent'),
  entry('work', 'catchup', 'task.catch_up'),
  entry('work', 'snooze', 'attention.snooze'),
  entry('work', 'example', 'eval.case_from_task'),
  entry('work', 'check', 'eval.case_check'),
  entry('setup', 'model', 'settings.set'),
  entry('setup', 'mode', 'conversation.update', { often: true }),
  entry('setup', 'effort', 'settings.set', { often: true }),
  entry('setup', 'skills', 'skill.list'),
  entry('setup', 'mcp', 'service.list'),
  entry('setup', 'memory', 'memory.save'),
  entry('setup', 'init', 'task.create'),
  entry('setup', 'schedule', 'trigger.save', { takes: true }),
  entry('setup', 'rules', 'permission.list'),
  entry('info', 'status', 'connection.usage'),
  entry('info', 'context', null),
  entry('info', 'usage', 'spend.project'),
  entry('info', 'help', null),
];

export interface SlashTyped { name: string; args: string }
export function slashTyped(text: string): SlashTyped | null {
  const found = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return found?.[1] ? { name: found[1].toLowerCase(), args: found[2]?.trim() ?? '' } : null;
}

export const slashAvailable = (known: ReadonlySet<string>): SlashEntry[] => SLASH_LIST.filter((one) => one.command === null || known.has(one.command));

export function slashFound<T extends Pick<SlashEntry, 'name' | 'group' | 'often'>>(entries: T[], typed: string): T[] {
  const word = typed.trim().toLowerCase();
  if (word) return entries.filter((one) => one.name.startsWith(word)).concat(entries.filter((one) => !one.name.startsWith(word) && one.name.includes(word)));
  const byGroup = SLASH_GROUPS.flatMap((group) => entries.filter((one) => one.group === group && !one.often));
  return [...entries.filter((one) => one.often), ...byGroup];
}
