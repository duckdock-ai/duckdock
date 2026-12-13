import { useSyncExternalStore, type ReactNode } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { duckdockTheme } from '../../theme/duckdock.js';

import { DEFAULT_THEME, THEME_SETTING, THEMES, type ThemeChoice } from '../../../server/src/platform/theme.shared';
import { api } from './api';
export { THEMES, type ThemeChoice };
const KEPT_AS = 'duckdock.theme';
const PREFERS_DARK = '(prefers-color-scheme: dark)';
const watchers = new Set<() => void>();

const isChoice = (value: string | null): value is ThemeChoice => THEMES.some((theme) => theme === value);
function chosen(): ThemeChoice {
  const kept = localStorage.getItem(KEPT_AS);
  return isChoice(kept) ? kept : DEFAULT_THEME;
}
function watch(changed: () => void) {
  const system = window.matchMedia(PREFERS_DARK);
  watchers.add(changed);
  window.addEventListener('storage', changed);
  system.addEventListener('change', changed);
  return () => { watchers.delete(changed); window.removeEventListener('storage', changed); system.removeEventListener('change', changed); };
}

export function showTheme(theme: string) {
  if (!isChoice(theme) || chosen() === theme) return;
  localStorage.setItem(KEPT_AS, theme);
  for (const changed of watchers) changed();
}
export function chooseTheme(theme: ThemeChoice) {
  const before = chosen();
  showTheme(theme);
  void api('/settings', 'PATCH', { [THEME_SETTING]: theme }).catch(() => showTheme(before));
}
export const useThemeChoice = () => useSyncExternalStore(watch, chosen);
const shownDark = () => (chosen() === 'system' ? window.matchMedia(PREFERS_DARK).matches : chosen() === 'dark');
export const useDark = () => useSyncExternalStore(watch, shownDark);

export function Themed({ children }: { children: ReactNode }) {
  return <Theme theme={duckdockTheme} mode={useThemeChoice()}>{children}</Theme>;
}
