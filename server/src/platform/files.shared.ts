export const FILES_ROUTE = '/api/files/';
const REFERENCE = /\/api\/files\/([\w-]+\.(?:png|jpg|webp|gif))/g;

export const pictureNamesIn = (markdown: string): string[] => [...new Set([...markdown.matchAll(REFERENCE)].flatMap((found) => (found[1] ? [found[1]] : [])))];
