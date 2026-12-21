import { Duck } from './Duck';
import { useEffect, useRef, useState } from 'react';
import type { UpdatePreferences, UpdateState } from '../../../desktop/src/app/bridge';
import { useDark } from './theme';

export type { UpdateState };

type DesktopPlatform = 'mac' | 'win' | 'linux';
interface TitleBarColors { color: string; symbolColor: string }
interface TitleBar { side: 'left' | 'right'; inset: number; strip: number; fullScreen: boolean }
interface DesktopShell {
  platform: DesktopPlatform;
  titleBar: TitleBar & {
    setColors: (colors: TitleBarColors) => Promise<void>;
    current: () => Promise<TitleBar>;
    watch: (listener: (bar: TitleBar) => void) => () => void;
  };
}
interface DesktopUpdates {
  state: () => Promise<UpdateState>;
  check: () => Promise<UpdateState>;
  apply: () => Promise<void>;
  configure: (preferences: UpdatePreferences) => Promise<void>;
  watch: (listener: (state: UpdateState) => void) => () => void;
}

const PLATFORMS: DesktopPlatform[] = ['mac', 'win', 'linux'];
const BAR_CALLS = ['setColors', 'current', 'watch'];
const MARK = 16;
const NAME = 'DuckDock';
const UPDATE_CALLS = ['state', 'check', 'apply', 'configure', 'watch'];

function desktopShell(): DesktopShell | null {
  const found: unknown = Reflect.get(window, 'duckdockDesktop');
  if (!found || typeof found !== 'object' || !('platform' in found) || !('titleBar' in found)) return null;
  const { platform, titleBar } = found;
  if (!PLATFORMS.some((one) => one === platform) || !titleBar || typeof titleBar !== 'object') return null;
  if (!('inset' in titleBar) || typeof titleBar.inset !== 'number' || !('strip' in titleBar) || typeof titleBar.strip !== 'number') return null;
  if (!BAR_CALLS.every((call) => typeof Reflect.get(titleBar, call) === 'function')) return null;
  return found as DesktopShell;
}

function showTitleBar(bar: TitleBar) {
  const root = document.documentElement;
  root.style.setProperty('--desktop-inset', `${bar.inset}px`);
  root.style.setProperty('--title-strip', `${bar.strip}px`);
  root.toggleAttribute('data-desktop-full', bar.fullScreen);
  root.toggleAttribute('data-title-strip', bar.strip > 0);
}

export function DesktopChrome() {
  const shell = desktopShell();
  const dark = useDark();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shell) return;
    document.documentElement.dataset.desktop = shell.platform;
    showTitleBar(shell.titleBar);
    void shell.titleBar.current().then(showTitleBar);
    return shell.titleBar.watch(showTitleBar);
  }, [shell]);
  useEffect(() => {
    if (!shell || !strip.current) return;
    const shown = getComputedStyle(strip.current);
    void shell.titleBar.setColors({ color: shown.backgroundColor, symbolColor: shown.color });
  }, [shell, dark]);
  if (!shell) return null;
  return (
    <div ref={strip} className="title-strip" aria-hidden="true">
      <Duck size={MARK} className="title-strip-mark" />
      <span className="title-strip-name">{NAME}</span>
    </div>
  );
}

function desktopUpdates(): { updates: DesktopUpdates; version: () => Promise<string> } | null {
  const found: unknown = Reflect.get(window, 'duckdockDesktop');
  if (!found || typeof found !== 'object' || !('update' in found) || !('version' in found)) return null;
  const { update, version } = found;
  if (!update || typeof update !== 'object' || typeof version !== 'function') return null;
  if (!UPDATE_CALLS.every((call) => typeof Reflect.get(update, call) === 'function')) return null;
  return { updates: update as DesktopUpdates, version: version as () => Promise<string> };
}

export function desktopPathOf(file: File): string | null {
  const found: unknown = Reflect.get(window, 'duckdockDesktop');
  const pathOf: unknown = found && typeof found === 'object' ? Reflect.get(found, 'pathOfFile') : null;
  if (typeof pathOf !== 'function') return null;
  const path: unknown = pathOf(file);
  return typeof path === 'string' && path ? path : null;
}

export interface DesktopUpdateControl { state: UpdateState; version: string; check: () => void; apply: () => void }

export function useDesktopUpdates(): DesktopUpdateControl | null {
  const [desktop] = useState(desktopUpdates);
  const [state, setState] = useState<UpdateState>({ kind: 'idle' });
  const [version, setVersion] = useState('');
  useEffect(() => {
    if (!desktop) return;
    void desktop.updates.state().then(setState);
    void desktop.version().then(setVersion);
    return desktop.updates.watch(setState);
  }, [desktop]);
  if (!desktop) return null;
  return { state, version, check: () => { void desktop.updates.check().then(setState); }, apply: () => { void desktop.updates.apply(); } };
}

export function useDesktopUpdatePreferences(preferences: UpdatePreferences) {
  const [desktop] = useState(desktopUpdates);
  const { automatic, preview } = preferences;
  useEffect(() => { if (desktop) void desktop.updates.configure({ automatic, preview }); }, [desktop, automatic, preview]);
}
