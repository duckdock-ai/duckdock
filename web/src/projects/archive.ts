export interface Archive { format: string; project: { name: string; remote: string }; memory: unknown[]; tasks: unknown[]; pipelines: unknown[]; agents: unknown[]; chat: unknown[] }

export const ARCHIVE_FORMAT = 'duckdock-project';

const fieldOf = (value: object, name: string): unknown => Object.entries(value).find(([key]) => key === name)?.[1];
const listOf = (value: object, name: string): unknown[] | null => { const found = fieldOf(value, name); return Array.isArray(found) ? found : null; };

function projectOf(raw: object): Archive['project'] | null {
  const project = fieldOf(raw, 'project');
  if (!project || typeof project !== 'object') return null;
  const name = fieldOf(project, 'name');
  const remote = fieldOf(project, 'remote');
  return typeof name === 'string' ? { ...project, name, remote: typeof remote === 'string' ? remote : '' } : null;
}

export function archiveOf(raw: unknown): Archive | null {
  if (!raw || typeof raw !== 'object' || fieldOf(raw, 'format') !== ARCHIVE_FORMAT) return null;
  const project = projectOf(raw);
  const [memory, tasks, pipelines, agents] = ['memory', 'tasks', 'pipelines', 'agents'].map((name) => listOf(raw, name));
  const chat = fieldOf(raw, 'chat') === undefined ? [] : listOf(raw, 'chat');
  if (!project || !memory || !tasks || !pipelines || !agents || !chat) return null;
  return { ...raw, format: ARCHIVE_FORMAT, project, memory, tasks, pipelines, agents, chat };
}

export function archiveFromText(text: string): Archive | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  return archiveOf(raw);
}
