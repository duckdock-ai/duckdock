import { listProjects, type Project } from '../db.js';
import { m } from '../platform/i18n.js';
import { suggestedCommands } from '../projects/repository.js';

const others = (home: Project): Project[] => listProjects().filter((project) => project.id !== home.id);

export const projectFolders = (home: Project): string[] => [home.repo_path, ...others(home).map((project) => project.repo_path)];

export function projectsLine(home: Project): string {
  const rest = others(home);
  if (!rest.length) return '';
  const named = [`${home.name} (home): ${home.repo_path}`, ...rest.map((project) => `${project.name}: ${project.repo_path}`)];
  return `Projects: ${named.join('; ')}.`;
}

export function commandsLine(project: Pick<Project, 'repo_path' | 'prepare_command' | 'check_command'>): string {
  const suggested = suggestedCommands(project.repo_path);
  if (!suggested) return '';
  const prepare = project.prepare_command.trim() ? '' : suggested.prepare;
  const check = project.check_command.trim() ? '' : suggested.check;
  return prepare || check ? m().leadCommandsOffer(suggested.from, prepare, check) : '';
}
