export const SERVICE_ROLES = {
  writing: { main: 'lead', account: true, runtime: null, does: 'the writing help that rewrites a fragment of a knowledge page or a text field on request' },
  digest: { main: 'lead', account: true, runtime: null, does: 'the opening paragraph of the daily digest' },
  improvement: { main: 'lead', account: true, runtime: null, does: 'the improvement review that reads how the work of a project went and proposes changes to the harness' },
  memory: { main: 'terms', account: true, runtime: null, does: 'the background review of a conversation with the lead agent that keeps the standing facts said in it' },
  lessons: { main: 'run', account: false, runtime: null, does: 'the lesson review that reads the conversation of a task agent and works what it taught into skills; it continues the agent\'s own session on its account, so only the model changes, and on another model the conversation is not read from the cache' },
  commits: { main: 'terms', account: true, runtime: null, does: 'the commit messages DuckDock writes for the work of a step, in Conventional Commits form; off until a model or an account is chosen for it, and until then, or when the answer fails the commit rules, a commit takes the task title' },
  pictures: { main: 'terms', account: true, runtime: null, does: 'the reading of pictures and scanned pages in knowledge documents, once each; off until a model that sees pictures is chosen' },
  research: { main: 'run', account: false, runtime: null, does: 'the research agents (the Researcher): reading code and memory and searching the web; a small model does the legwork and a run moves once to the agent\'s own model when it goes to the web, runs out of turns or ends without a report; it keeps the account of the run and takes none' },
  compaction: { main: 'run', account: true, runtime: 'duckdock', does: 'the account of the earlier work that DuckDock\'s own runtime writes when a run nears the window of its model' },
} as const;
export type ServiceRole = keyof typeof SERVICE_ROLES;
export type ServiceMain = (typeof SERVICE_ROLES)[ServiceRole]['main'];
export const SERVICE_ROLE_IDS = Object.keys(SERVICE_ROLES).filter((role): role is ServiceRole => role in SERVICE_ROLES);
export const serviceKeys = (role: ServiceRole): { model: string; connection: string } => ({ model: `service_${role}_model`, connection: `service_${role}_connection` });
export const SERVICE_DEFAULT_MODELS: Partial<Record<ServiceRole, string>> = { research: 'haiku' };
