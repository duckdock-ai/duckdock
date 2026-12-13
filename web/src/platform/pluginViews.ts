import { overridesOf, placeTabs, tabTitle, type NavItem, type TabbedPlugin } from '../../../server/src/plugins/ui.shared';
import type { PluginShown } from './api';

const MARK = 'plugin:';
export type PluginView = `plugin:${string}`;
export const pluginView = (tabView: string): PluginView => `${MARK}${tabView}`;
export const PART_VIEWS = ['code'] as const;
export type PartView = (typeof PART_VIEWS)[number];
export const partView = (view: string): PartView | undefined => PART_VIEWS.find((one) => one === view);
export const partOf = (plugins: PluginShown[], view: PartView): string | undefined => tabbed(plugins).find(({ tab }) => tab.view === view)?.plugin;
export const isPluginView = (view: string | undefined): view is PluginView => !!view && view.startsWith(MARK);

export const tabbed = (plugins: PluginShown[]): TabbedPlugin[] => plugins.flatMap((p) => (p.ui?.tab ? [{ plugin: p.id, tab: p.ui.tab }] : []));
export const railItems = (builtIn: readonly string[], plugins: PluginShown[]): NavItem[] => placeTabs(builtIn, tabbed(plugins));
export const tabOf = (plugins: PluginShown[], view: PluginView): TabbedPlugin | undefined => tabbed(plugins).find(({ tab }) => pluginView(tab.view) === view);
export const overriding = (plugins: PluginShown[], view: string): string | undefined => overridesOf(tabbed(plugins)).get(view);
export const viewTitle = (plugins: PluginShown[], view: PluginView, language: string): string => { const found = tabOf(plugins, view); return found ? tabTitle(found.tab, language) : view.slice(MARK.length); };
