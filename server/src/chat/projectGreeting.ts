import { listConnections, type Project } from '../db.js';
import type { PersonRef } from '../platform/command.js';
import { startersOf } from '../projects/repository.js';
import { workspaceKind } from '../projects/sources.js';
import type { Starter, StarterAsk } from '../projects/starters.shared.js';
import { personConversation, wakeLead } from './chat.js';

const MAX_GOAL_CHARS = 2000;

const HINTS: Record<Starter, (detail: string) => string> = {
  agents: () => 'it has no AGENTS.md or CLAUDE.md yet',
  tests: (detail) => `its check command is \`${detail}\``,
  explain: (detail) => `its top folders are ${detail}`,
  commit: (detail) => `its last commit is "${detail}"`,
  ci: () => 'it has no CI configuration',
  readme: () => 'it has no README',
  plan: () => 'the folder is empty',
};

export interface Greeting { project: Pick<Project, 'name' | 'repo_path'>; person: string; goal: string; starters: StarterAsk[] }

export function greetingOf({ project, person, goal, starters }: Greeting): string {
  const own = workspaceKind(project.repo_path) === 'own';
  const said = goal.trim().slice(0, MAX_GOAL_CHARS);
  return [
    `${person || 'The person'} just created the project "${project.name}" and opened its chat. Nothing has been asked yet.`,
    said ? `What they want to work on, in their words:\n<goal>\n${said}\n</goal>` : 'They did not say what they want to work on.',
    own ? 'The project has no folder or repository of theirs: DuckDock keeps its files, which are only what they added.' : `The project works in ${project.repo_path}.`,
    starters.length ? `About the repository: ${starters.map((one) => HINTS[one.kind](one.detail)).join('; ')}.` : '',
    `Greet ${person || 'them'} by name in one short sentence. Look at what the project holds, then propose two or three concrete first steps${said ? ' toward their goal' : ''}, one line each, and ask which one to start with. Do not start any work, create tasks or change anything until they choose.`,
  ].filter(Boolean).join('\n\n');
}

export async function greetNewProject(project: Project, person: PersonRef | undefined, goal: string): Promise<void> {
  if (!listConnections().some((connection) => connection.ok)) return;
  const starters = await startersOf(project.repo_path);
  wakeLead(personConversation(project.id, person).id, greetingOf({ project, person: person?.name ?? '', goal, starters }));
}
