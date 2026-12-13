import { expect, test } from 'bun:test';
import { overridesOf, placeTabs, type PluginTab } from '../src/plugins/ui.shared.js';

const tab = (view: string, extra: Partial<PluginTab> = {}): PluginTab => ({ view, title: { en: view }, position: 'end', hidden: false, ...extra });

test('a plugin tab goes where its position says, and to the end when its anchor is unknown', () => {
  const placed = placeTabs(['mine', 'board', 'code'], [
    { plugin: 'a', tab: tab('a', { position: 'after:board' }) },
    { plugin: 'b', tab: tab('b', { position: 'before:mine' }) },
    { plugin: 'c', tab: tab('c', { position: 'after:nowhere' }) },
    { plugin: 'd', tab: tab('d') },
  ]);
  expect(placed.map((item) => item.view)).toEqual(['b', 'mine', 'board', 'a', 'code', 'c', 'd']);
  expect(placed.find((item) => item.view === 'a')?.plugin).toBe('a');
});

test('a hidden tab gets no place in the rail, and an override replaces a built-in page instead of adding one', () => {
  const plugins = [{ plugin: 'quiet', tab: tab('quiet', { hidden: true }) }, { plugin: 'editor', tab: tab('editor', { override: 'code' }) }];
  expect(placeTabs(['mine', 'code'], plugins).map((item) => item.view)).toEqual(['mine', 'code']);
  expect(overridesOf(plugins).get('code')).toBe('editor');
});
