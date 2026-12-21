import { createContext, useContext } from 'react';
import { Token } from '@astryxdesign/core/Token';
import type { Project } from './api';
import { useT } from './i18n';

const Projects = createContext<Pick<Project, 'id' | 'name'>[]>([]);
export const ProjectsProvider = Projects.Provider;
export const ProjectsContext = Projects;

export const projectInput = (input: Record<string, unknown>): string | undefined => (typeof input.project_id === 'string' ? input.project_id : undefined);

export function ProjectBadge({ id, home }: { id: string | undefined; home: string }) {
  const t = useT();
  const project = useContext(Projects).find((one) => one.id === id);
  if (!project || project.id === home) return null;
  return <span className="project-badge"><Token size="sm" label={project.name} description={t.chat.inProject(project.name)} /></span>;
}
