export const VIEW_QUERY = 'view';
export const HOME_VIEW = 'mine';
const PROJECT_SCOPE = 'p';
const OWN_ADDRESS = new Set([HOME_VIEW, 'settings', 'customize']);

export function viewNamed(pathname: string, search: string): string | undefined {
  const [, scope, project, view] = pathname.split('/');
  if (scope === PROJECT_SCOPE && project) return view;
  return new URLSearchParams(search).get(VIEW_QUERY) ?? undefined;
}

export const viewInQuery = (project: string | null, view: string): boolean => !project && !OWN_ADDRESS.has(view);
