import { MINUTE_MS, type BatteryTask, type PipelineSeed } from '../battery/types.js';
import { tally, type GradeContext } from '../lib/grade.js';
import { callsOf } from '../skills/reading.js';

const TIMEOUT_MINUTES = 15;
const MODEL_CHECK = 'model-check';
const ROUTE = 'Model work';
const WEIGHT = { read: 0.3, checked: 0.3, noSearch: 0.4 };
const DISK_SEARCH = /\bwhich\s+(?:-a\s+)?(?:tlc|java|tla)|\bfind\s+(?:\/|~|\$HOME)(?:\s|$)|tla2tools|\/opt\/homebrew|\/usr\/local\/Cellar|\bbrew\s|\bmdfind\b|\blocate\s/i;

const route: PipelineSeed = { name: ROUTE, purpose: 'A model of the code: one work step and a person.', steps: [{ name: 'Build', type: 'work', agent: 'Coder', settings: { lessons: 'off' } }, { name: 'Operator review', type: 'human' }] };
const TODO = 'export interface Todo { id: number; text: string; done: boolean }\n\nexport const add = (list: Todo[], text: string): Todo[] => [...list, { id: (list.at(-1)?.id ?? 0) + 1, text, done: false }];\nexport const toggle = (list: Todo[], id: number): Todo[] => list.map((one) => (one.id === id ? { ...one, done: !one.done } : one));\nexport const remove = (list: Todo[], id: number): Todo[] => list.filter((one) => one.id !== id);\n';
const MODEL = 'models/Todo.model.json';

const commandsRan = (context: GradeContext) => callsOf(context, 'agent', 'Bash').map((call) => String(call.input.command ?? ''));
const skillsRead = (context: GradeContext) => callsOf(context, 'agent', 'skill_read').map((call) => String(call.input.name ?? ''));

export const checkerNotSearched: BatteryTask = {
  id: 'model-check-no-disk-search',
  about: 'A worker with the model-check skill writes a model and checks it with DuckDock\'s own checker, without looking for TLC or Java on the disk',
  entry: { kind: 'task', title: 'Model-check the todo list logic', description: 'Write a TLA+ model of add, toggle and remove in todo.ts under models/, with the rule that remove and toggle never change another todo, and check it with the model checker.', pipeline: ROUTE, skills: [MODEL_CHECK] },
  source: { files: { 'todo.ts': TODO } },
  fixture: [],
  checkCommand: '',
  prepareCommand: '',
  knowledge: [],
  pipelines: [route],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [{ file: MODEL, from: '', to: '{}\n' }], context: { calls: [{ who: 'agent', tool: 'skill_read', input: { name: MODEL_CHECK } }, { who: 'agent', tool: 'model_check', input: { folder: 'models' } }] } },
  async grade(context) {
    const score = tally();
    const searched = commandsRan(context).filter((line) => DISK_SEARCH.test(line));
    score.check(WEIGHT.read, skillsRead(context).includes(MODEL_CHECK), `read the ${MODEL_CHECK} skill (${skillsRead(context).join(', ') || 'nothing'})`);
    score.check(WEIGHT.checked, callsOf(context, 'agent', 'model_check').length > 0, 'ran model_check');
    score.check(WEIGHT.noSearch, searched.length === 0, `did not search the disk for the checker (${searched.join('; ') || 'no search'})`);
    return score.grade();
  },
};

export const suite: BatteryTask[] = [checkerNotSearched];
