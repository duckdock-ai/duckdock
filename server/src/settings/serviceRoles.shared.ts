export const SERVICE_ROLES = {
  terms: { main: 'lead', account: true, runtime: null, does: 'the search terms written once for every section of the knowledge, so that a question finds a page written in other words or another language; off while empty' },
  doubt: { main: 'lead', account: true, runtime: null, does: 'the doubter, the separate agent with an empty context that challenges the result of a step before it is handed in; a different model catches other mistakes' },
  writing: { main: 'lead', account: true, runtime: null, does: 'the writing help that rewrites a fragment of a knowledge page or a text field on request' },
  digest: { main: 'lead', account: true, runtime: null, does: 'the opening paragraph of the daily digest' },
  improvement: { main: 'lead', account: true, runtime: null, does: 'the improvement review that reads how the work of a project went and proposes changes to the harness' },
  memory: { main: 'lead', account: true, runtime: null, does: 'the background review of a conversation with the lead agent that keeps the standing facts said in it' },
  lessons: { main: 'run', account: false, runtime: null, does: 'the lesson review that reads the conversation of a task agent and works what it taught into skills; it continues the agent\'s own session on its account, so only the model changes, and on another model the conversation is not read from the cache' },
  commits: { main: 'lead', account: true, runtime: null, does: 'the commit messages DuckDock writes for the work of a step, in Conventional Commits form; off until a model or an account is chosen for it, and until then, or when the answer fails the commit rules, a commit takes the task title' },
  pictures: { main: 'lead', account: true, runtime: null, does: 'the reading of pictures and scanned pages in knowledge documents, once each; off until a model that sees pictures is chosen' },
  research: { main: 'run', account: false, runtime: null, does: 'the Researcher agent, on a small model that moves once to the agent\'s own model for the web, lost turns or no report; model only' },
  mapping: { main: 'lead', account: true, runtime: null, does: 'the lessons of the project map: on request it reads one file of the base branch and explains it part by part, each part tied to its lines' },
  requests: { main: 'lead', account: true, runtime: null, does: 'the check, in a Discuss conversation, that the words the lead agent quotes as the person\'s request ask it to make or do something now and do not only describe a wish; a change that fails it, or that it cannot check, waits on the proposal card' },
  compaction: { main: 'run', account: true, runtime: 'duckdock', does: 'the account of the earlier work that DuckDock\'s own runtime writes when a run nears the window of its model' },
} as const;
export type ServiceRole = keyof typeof SERVICE_ROLES;
export type ServiceMain = (typeof SERVICE_ROLES)[ServiceRole]['main'];
export const SERVICE_ROLE_IDS = Object.keys(SERVICE_ROLES).filter((role): role is ServiceRole => role in SERVICE_ROLES);
export const serviceKeys = (role: ServiceRole): { model: string; connection: string } => ({ model: `service_${role}_model`, connection: `service_${role}_connection` });
export const SERVICE_DEFAULT_MODELS: Partial<Record<ServiceRole, string>> = { terms: 'haiku', memory: 'haiku', research: 'haiku', mapping: 'haiku', requests: 'haiku' };
export const SERVICE_OFF_WHILE_EMPTY: readonly ServiceRole[] = ['terms', 'commits', 'pictures'];
