import { listProjects, type Project } from '../db.js';

const others = (home: Project): Project[] => listProjects().filter((project) => project.id !== home.id);

export const projectFolders = (home: Project): string[] => [home.repo_path, ...others(home).map((project) => project.repo_path)];

export function projectsLine(home: Project): string {
  const rest = others(home);
  if (!rest.length) return '';
  const named = [`${home.name} (home): ${home.repo_path}`, ...rest.map((project) => `${project.name}: ${project.repo_path}`)];
  return `Projects: ${named.join('; ')}.`;
}
