export const sectionLink = (projectId: string) => `/p/${projectId}/memory`;
export const pageLink = (projectId: string, pageId: string) => `${sectionLink(projectId)}?page=${pageId}`;

const LINK = /\/p\/[\w-]+\/memory\?page=([\w-]+)/g;

export function linkedPages(body: string): string[] {
  const ids: string[] = [];
  for (const [, id] of body.matchAll(LINK)) if (id && !ids.includes(id)) ids.push(id);
  return ids;
}

export function linkTarget(href: string): string | null {
  const m = /\/p\/[\w-]+\/memory\?page=([\w-]+)/.exec(href);
  return m?.[1] ?? null;
}
