export const PLUGIN_SDK_VERSION = '1.0.0';
export interface PluginTab { view: string; title: { en: string; ru?: string | undefined }; tag?: { en: string; ru?: string | undefined } | undefined; icon?: string | undefined; position: string; override?: string | undefined; hidden: boolean }
export interface PluginUi { entry: string; css?: string | undefined; tab?: PluginTab | undefined; slots: string[] }
export interface TabbedPlugin { plugin: string; tab: PluginTab }
export interface NavItem { view: string; plugin?: string | undefined }

const AFTER = 'after:';
const BEFORE = 'before:';

function placeOne(items: NavItem[], item: NavItem, position: string): NavItem[] {
  const anchor = position.startsWith(AFTER) ? position.slice(AFTER.length) : position.startsWith(BEFORE) ? position.slice(BEFORE.length) : '';
  const at = anchor ? items.findIndex((one) => one.view === anchor) : -1;
  if (at < 0) return [...items, item];
  const index = position.startsWith(AFTER) ? at + 1 : at;
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function placeTabs(builtIn: readonly string[], plugins: TabbedPlugin[]): NavItem[] {
  return plugins
    .filter(({ tab }) => !tab.hidden && !tab.override)
    .reduce<NavItem[]>((items, { plugin, tab }) => placeOne(items, { view: tab.view, plugin }, tab.position), builtIn.map((view) => ({ view })));
}

export function overridesOf(plugins: TabbedPlugin[]): Map<string, string> {
  return new Map(plugins.flatMap(({ plugin, tab }) => (tab.override ? [[tab.override, plugin] as const] : [])));
}

export const tabTitle = (tab: PluginTab, language: string): string => (language === 'ru' ? tab.title.ru ?? tab.title.en : tab.title.en);
export const tabTag = (tab: PluginTab, language: string): string => (tab.tag ? (language === 'ru' ? tab.tag.ru ?? tab.tag.en : tab.tag.en) : '');
