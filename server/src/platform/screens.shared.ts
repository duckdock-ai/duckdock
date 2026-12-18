
export const PANEL_VIEWS = ['mine', 'state', 'week', 'live', 'board', 'pipelines', 'agents', 'memory', 'review', 'pulls', 'evals', 'code', 'settings', 'customize'] as const;
export type PanelView = (typeof PANEL_VIEWS)[number];
export const SECTIONS = ['project', 'general', 'notifications', 'people', 'accounts', 'models', 'knowledge', 'services', 'skills', 'plugins', 'permissions', 'trash'] as const;
export type Section = (typeof SECTIONS)[number];
export const EXTENSIONS = ['services', 'skills', 'plugins'] as const satisfies readonly Section[];
export type Extension = (typeof EXTENSIONS)[number];
export const extensionOf = (text: string | undefined): Extension => EXTENSIONS.find((e) => e === text) ?? 'services';
export const sectionView = (section: Section): PanelView => (EXTENSIONS.some((e) => e === section) ? 'customize' : 'settings');
