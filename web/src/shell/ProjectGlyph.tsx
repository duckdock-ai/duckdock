export function ProjectGlyph({ project }: { project: { name: string; icon: string } }) {
  return <span className={`project-glyph${project.icon ? ' own' : ''}`} aria-hidden="true">{project.icon || [...project.name][0]?.toUpperCase()}</span>;
}
