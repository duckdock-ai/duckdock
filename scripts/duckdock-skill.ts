import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describeStepType } from '../server/src/flows/stepRegistry.js';
import { CORE_STEP_TYPES } from '../server/src/plugins/core/coreStepTypes.js';
import { DUCKDOCK_SKILL, WORKER_SKILL } from '../server/src/knowledge/skills.shared.js';

const ROOT = resolve(import.meta.dirname, '..');
const DOCS = 'website/docs';
const SKILLS_FOLDER = 'server/skills';
const REFERENCES = 'references';
const STEP_TYPES = 'step types';

interface Area { file: string; need: string; from: (string | typeof STEP_TYPES)[] }

const LEAD_AREAS: Area[] = [
  { file: 'tasks-and-epics.md', need: 'Tasks, epics (stories) and their phases, task states, the board and its statuses, drafts', from: ['concepts/tasks.md', 'concepts/statuses.md', 'concepts/drafts.md'] },
  { file: 'pipelines-and-step-types.md', need: 'Pipelines, every step type and its settings, outcomes and where they lead, values in settings', from: [STEP_TYPES, 'concepts/pipelines.md', 'concepts/step-types.md', 'concepts/expressions.md'] },
  { file: 'forks-joins-and-templates.md', need: 'Branches that run at the same time, join and take, blind judging, pipeline templates', from: ['concepts/pipelines.md#branches', 'concepts/step-types.md#join', 'concepts/step-types.md#take', 'concepts/pipeline-editor.md#forks', 'concepts/pipelines.md#building-your-own'] },
  { file: 'rules-and-rule-sets.md', need: 'Rules (when an event, if conditions, run a command), sets of rules, holds, the decision log, schedules', from: ['concepts/rules.md', 'concepts/schedules.md'] },
  { file: 'permissions.md', need: 'What agents may do: permission rules, rule sets, questions, the sandbox, allowed hosts', from: ['concepts/permissions.md', 'concepts/isolation.md'] },
  { file: 'evidence-and-gates.md', need: 'Evidence, kinds of evidence, the gate, proof before review, a person and a merge, acceptance', from: ['concepts/review-and-acceptance.md', 'concepts/rules.md#evidence', 'concepts/rules.md#holds', 'concepts/step-types.md#words-used-below'] },
  { file: 'pr-sync-and-watch.md', need: 'Pull requests, CI checks, watching a pull request, code hosts', from: ['guides/pull-request-and-ci.md', 'concepts/step-types.md#watch', 'using/code-hosts-and-services.md'] },
  { file: 'knowledge.md', need: 'Project knowledge pages, search, skills, lessons, tool servers and plugins', from: ['concepts/knowledge.md', 'concepts/skills-and-plugins.md'] },
  { file: 'agents-and-connections.md', need: 'Agents, routes, the lead agent, connections to models and runtimes, environments', from: ['concepts/agents-and-routes.md', 'concepts/agents-and-connections.md', 'concepts/lead-agent.md', 'concepts/environments.md', 'guides/providers-and-local-models.md'] },
  { file: 'settings.md', need: 'DuckDock and project settings, task properties, spending limits and tokens', from: ['using/settings.md', 'reference/configuration.md', 'concepts/projects.md', 'concepts/tokens-and-spend.md'] },
  { file: 'troubleshooting.md', need: 'Something does not work, provider limits, common questions, proposing an improvement to DuckDock', from: ['reference/troubleshooting.md', 'reference/faq.md', 'guides/provider-limits.md', 'using/improvements.md'] },
];

const WORKER_AREAS: Area[] = [
  { file: 'handing-in-work.md', need: 'Handing in work: the report, evidence, only checks that really ran, acceptance criteria, unfinished work, doubt', from: ['concepts/task-agents.md#handing-in-work', 'concepts/tasks.md#acceptance-criteria', 'concepts/tasks.md#the-report', 'concepts/review-and-acceptance.md#doubt-before-handing-over'] },
  { file: 'asking-or-deciding.md', need: 'When to ask the person and when to decide, how a question reaches the person, waiting on something', from: ['concepts/task-agents.md#task-context', 'concepts/task-agents.md#asking-or-deciding', 'concepts/permissions.md#when-an-agent-asks'] },
  { file: 'project-knowledge.md', need: 'The plan, decisions, diagrams and areas: finding them, updating them or flagging them stale when the work touches them', from: ['concepts/task-agents.md#project-knowledge', 'concepts/knowledge.md#pages-and-areas', 'concepts/knowledge.md#what-an-agent-wrote-is-a-note-until-you-confirm-it', 'concepts/knowledge.md#knowledge-travels-with-the-task'] },
  { file: 'references-and-results.md', need: 'Citing references, keeping every result as its own version', from: ['concepts/task-agents.md#references-and-results'] },
  { file: 'sandbox-and-access.md', need: 'The sandbox: what is closed, TMPDIR, hosts, and how to ask for access', from: ['concepts/task-agents.md#sandbox-and-access', 'concepts/isolation.md#what-an-isolated-agent-can-reach', 'concepts/isolation.md#read-only-agents', 'concepts/isolation.md#processes-and-checks'] },
  { file: 'budget-and-limits.md', need: 'Turns, minutes and the token budget of the task, and what happens when they run out', from: ['concepts/task-agents.md#budget-and-limits', 'concepts/tokens-and-spend.md#limits'] },
];

const FRONT_MATTER = /^---\n[\s\S]*?\n---\n/;
const HEADING = /^(#{1,6}) (.*?)(?: \{#([\w-]+)\})?\s*$/;
const LABEL = /<Label>([\s\S]*?)<\/Label>/g;
const SETTING = /<Setting>([\s\S]*?)<\/Setting>/g;
const LOCAL_LINK = /\[([^\]]+)\]\((?!https?:)[^)]*\)/g;
const ADMONITION_OPEN = /^:::\w+ ?(.*)$/;
const ADMONITION_CLOSE = /^:::\s*$/;
const FENCE = /^```/;
const IMAGE = /^!\[[^\]]*\]\([^)]*\)$/;
const ROUTE_OPEN = /^<Route label="([^"]*)">$/;
const ROUTE_CLOSE = /^<\/Route>$/;
const ROUTE_STEP = /^<Step by="([^"]*)" name="([^"]*)" kind="([^"]*)" \/>$/;

const slug = (title: string) => title.toLowerCase().replace(/[`*]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');

function plain(markdown: string): string {
  let fenced = false;
  let afterImage = false;
  return markdown.split('\n').flatMap((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced || FENCE.test(line)) return [line];
    const blankAfterImage = afterImage && !line.trim();
    afterImage = IMAGE.test(line.trim());
    if (afterImage || blankAfterImage) return [];
    if (ADMONITION_CLOSE.test(line) || ROUTE_CLOSE.test(line.trim())) return [];
    const route = ROUTE_OPEN.exec(line.trim());
    if (route) return [`${route[1] ?? ''}:`];
    const step = ROUTE_STEP.exec(line.trim());
    if (step) return [`- ${step[2] ?? ''} (\`${step[3] ?? ''}\`), by ${step[1] ?? ''}`];
    const admonition = ADMONITION_OPEN.exec(line);
    if (admonition) return admonition[1] ? [`**${admonition[1]}.**`] : [];
    const heading = HEADING.exec(line);
    const text = heading ? `${heading[1]} ${heading[2]}` : line;
    return [text.replace(LABEL, '*$1*').replace(SETTING, '`$1`').replace(LOCAL_LINK, '$1')];
  }).join('\n');
}

function deeper(markdown: string, by: number): string {
  let fenced = false;
  return markdown.split('\n').map((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    const heading = !fenced && HEADING.exec(line);
    return heading?.[1] ? `${'#'.repeat(Math.min(heading[1].length + by, 6))}${line.slice(heading[1].length)}` : line;
  }).join('\n');
}

function section(lines: string[], anchor: string): string[] {
  const start = lines.findIndex((line) => { const heading = HEADING.exec(line); return heading !== null && (heading[3] === anchor || slug(heading[2] ?? '') === anchor); });
  if (start < 0) throw new Error(`${anchor} is not a heading`);
  const level = HEADING.exec(lines[start] ?? '')?.[1]?.length ?? 1;
  const end = lines.findIndex((line, i) => { const heading = i > start ? HEADING.exec(line) : null; return heading?.[1] !== undefined && heading[1].length <= level; });
  return lines.slice(start, end < 0 ? undefined : end);
}

function page(source: string): string {
  const [path = '', anchor] = source.split('#');
  const full = join(ROOT, DOCS, path);
  if (!existsSync(full)) throw new Error(`${DOCS}/${path} does not exist`);
  const lines = readFileSync(full, 'utf8').replace(FRONT_MATTER, '').trim().split('\n');
  const taken = anchor ? section(lines, anchor) : lines;
  const level = HEADING.exec(taken[0] ?? '')?.[1]?.length ?? 1;
  return deeper(plain(taken.join('\n')), 2 - level);
}

const declared = () => ['## Step types as declared', '', 'What every built-in step type does, who performs it, its outcomes and the meaning, choices and default of each setting. list_workflow gives the same for the step types of this DuckDock, plugins included.', '', '```text', ...CORE_STEP_TYPES.map(describeStepType), '```'].join('\n');

const reference = (area: Area) => [`# ${area.need}`, ...area.from.map((source) => (source === STEP_TYPES ? declared() : page(source)))].join('\n\n') + '\n';

interface MadeSkill { name: string; description: string; title: string; hub: string; areas: Area[] }

const SKILLS: MadeSkill[] = [
  {
    name: DUCKDOCK_SKILL,
    description: 'How DuckDock itself works and is set up: tasks and epics, pipelines and step types, forks and joins, rules, permissions, evidence and gates, pull requests, knowledge, agents and connections, settings, troubleshooting. Load it before you change or propose a change to how DuckDock is set up (the board, settings and limits, agents, permissions, pipelines, how a task runs past a person, an improvement) or say what DuckDock can or cannot do.',
    title: 'DuckDock',
    hub: `This skill is a map. Each row names a reference made from DuckDock's documentation; load the one for the question with skill_read, name "${DUCKDOCK_SKILL}" and file the path in the row, before you answer or propose a change, and do not answer details from this page alone.

Never answer "DuckDock can't do that" from memory: check the reference or \`commands\` first. A setting you are not sure of is in the reference or in list_workflow; the input of a command is in command_shape.`,
    areas: LEAD_AREAS,
  },
  {
    name: WORKER_SKILL,
    description: 'How to work on a task inside DuckDock: hand in work with evidence, ask the person or decide, find and keep the project knowledge, cite references and keep results, the sandbox, installing packages and reaching hosts, and how to get access, the budget and limits. Load the reference before you hand in, ask, change knowledge, install or reach the network, or need access.',
    title: 'Working on a task in DuckDock',
    hub: `You work on one task inside DuckDock, a harness that runs tasks through steps and people. This skill is a map. Each row names a reference made from DuckDock's documentation; load the one you need with skill_read, name "${WORKER_SKILL}" and file the path in the row, when you reach that moment, and do not act on this page alone.

What this task is, its route and current step, who it is for and who decides at its person steps, its epic, what was already done, its diagrams and references, and the plan and decisions that bear on it: task_context gives them as DuckDock holds them now. Call it at the start of a session and whenever you are unsure, instead of guessing from memory.

The first message names the files and declarations the project map ranks for this task's words ("Where this task lands in the code"): open those first, and skip a place that does not fit. When the work leads elsewhere, map_search finds a place by words or a name, map_explain gives one function's or file's callers and tests, and map_area an area and what depends on it; before changing an exported function that other files use, ask map_impact, and map_path shows how one place reaches another. A literal value or message is found by searching the text. The map shows the base branch, not your own edits.`,
    areas: WORKER_AREAS,
  },
];

const folderOf = (made: MadeSkill) => join(SKILLS_FOLDER, made.name);

const hubOf = (made: MadeSkill) => `---
name: ${made.name}
description: "${made.description}"
---

# ${made.title}

${made.hub}

| What you need | Load |
|---|---|
${made.areas.map((area) => `| ${area.need} | \`${REFERENCES}/${area.file}\` |`).join('\n')}
`;

const filesOfSkill = (made: MadeSkill): [string, string][] => [[join(folderOf(made), 'SKILL.md'), hubOf(made)], ...made.areas.map((area): [string, string] => [join(folderOf(made), REFERENCES, area.file), reference(area)])];

export function skillFiles(): Map<string, string> {
  return new Map(SKILLS.flatMap(filesOfSkill));
}

const filesIn = (folder: string): string[] => (existsSync(join(ROOT, folder)) ? readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(ROOT, join(entry.parentPath, entry.name))) : []);

export function skillDrift(): string[] {
  const wanted = skillFiles();
  const stale = [...wanted].filter(([path, text]) => !existsSync(join(ROOT, path)) || readFileSync(join(ROOT, path), 'utf8') !== text).map(([path]) => path);
  const extra = SKILLS.flatMap((made) => filesIn(folderOf(made))).filter((path) => !wanted.has(path));
  return [...stale, ...extra].map((path) => `${path} is not what bun run skill makes from ${DOCS} and the step types; run it and commit the result`);
}

if (import.meta.main) {
  for (const made of SKILLS) rmSync(join(ROOT, folderOf(made)), { recursive: true, force: true });
  for (const [path, text] of skillFiles()) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true });
    writeFileSync(join(ROOT, path), text);
  }
  console.log(`skill: wrote ${skillFiles().size} files to ${SKILLS.map(folderOf).join(', ')}`);
}
