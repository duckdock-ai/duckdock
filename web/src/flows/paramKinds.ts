export const RESOURCE_KINDS = ['project', 'pipeline', 'agent', 'task', 'page', 'view', 'agentConnection', 'serviceConnection', 'toolServer', 'trigger', 'environment', 'plugin'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

const AREA_MARK = '.';
const ID = 'id';
const PARENT = 'parent_id';
const BY_NAME: Partial<Record<string, ResourceKind>> = {
  project_id: 'project', pipeline_id: 'pipeline', pipeline: 'pipeline', failure_flow: 'pipeline', agent_id: 'agent', task_id: 'task',
  page_id: 'page', view_id: 'view', connection: 'serviceConnection', connection_id: 'agentConnection', trigger_id: 'trigger', environment_id: 'environment',
};
const BY_AREA: Partial<Record<string, ResourceKind>> = {
  project: 'project', pipeline: 'pipeline', agent: 'agent', task: 'task', memory: 'page', page: 'page', view: 'view', connection: 'agentConnection',
  service: 'serviceConnection', tool_server: 'toolServer', trigger: 'trigger', environment: 'environment', plugin: 'plugin',
};
const PARENT_BY_AREA: Partial<Record<string, ResourceKind>> = { task: 'task', memory: 'page' };
const NOT_THE_AREA_ID = new Set(['pipeline.run']);

export function kindOfParam(command: string, field: string): ResourceKind | undefined {
  const area = command.split(AREA_MARK)[0] ?? command;
  if (field === ID) return NOT_THE_AREA_ID.has(command) ? undefined : BY_AREA[area];
  if (field === PARENT) return PARENT_BY_AREA[area];
  return BY_NAME[field];
}

export const MANY_KINDS = ['pages', 'skills', 'texts', 'tasks'] as const;
export type ManyKind = (typeof MANY_KINDS)[number];
const MANY_BY_NAME: Partial<Record<string, ManyKind>> = { pages: 'pages', skills: 'skills', criteria: 'texts', needs: 'tasks', task_ids: 'tasks' };
export const manyOfParam = (field: string): ManyKind | undefined => MANY_BY_NAME[field];
