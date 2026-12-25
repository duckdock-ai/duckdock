export const STEP = { work: 'work', review: 'review', decisions: 'decisions', knowledge: 'knowledge', check: 'check', human: 'human', command: 'command', environment: 'environment', merge: 'merge', push: 'push', pull: 'pull', checks: 'checks', watch: 'watch', refresh: 'refresh', fresh: 'fresh', sync: 'sync', wait: 'wait', request: 'request', service: 'service', own: 'own', model: 'model', condition: 'condition', switch: 'switch', call: 'call', each: 'each', join: 'join', take: 'take' } as const;
export const STEP_SECTIONS = ['agents', 'people', 'checks', 'git', 'services', 'branching', 'waiting', 'pipelines'] as const;
export type StepSection = (typeof STEP_SECTIONS)[number];
export const TASK_AGENT = '$task';
interface Performed { kind: string; agent_id: string }
export const takesTaskAgent = (s: Performed): boolean => s.kind === STEP.work && s.agent_id === TASK_AGENT;
