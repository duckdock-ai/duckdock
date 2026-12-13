import { useEffect, useRef } from 'react';
import { useDark } from './theme';

type DesktopPlatform = 'mac' | 'win' | 'linux';
interface TitleBarColors { color: string; symbolColor: string }
interface TitleBar { side: 'left' | 'right'; inset: number; fullScreen: boolean }
interface DesktopShell {
  platform: DesktopPlatform;
  titleBar: TitleBar & {
    setColors: (colors: TitleBarColors) => Promise<void>;
    current: () => Promise<TitleBar>;
    watch: (listener: (bar: TitleBar) => void) => () => void;
  };
}

const PLATFORMS: DesktopPlatform[] = ['mac', 'win', 'linux'];
const BAR_CALLS = ['setColors', 'current', 'watch'];

function desktopShell(): DesktopShell | null {
  const found: unknown = Reflect.get(window, 'duckdockDesktop');
  if (!found || typeof found !== 'object' || !('platform' in found) || !('titleBar' in found)) return null;
  const { platform, titleBar } = found;
  if (!PLATFORMS.some((one) => one === platform) || !titleBar || typeof titleBar !== 'object') return null;
  if (!('inset' in titleBar) || typeof titleBar.inset !== 'number') return null;
  if (!BAR_CALLS.every((call) => typeof Reflect.get(titleBar, call) === 'function')) return null;
  return found as DesktopShell;
}

function showTitleBar(bar: TitleBar) {
  const root = document.documentElement;
  root.style.setProperty('--desktop-inset', `${bar.inset}px`);
  root.toggleAttribute('data-desktop-full', bar.fullScreen);
}

export function DesktopChrome() {
  const shell = desktopShell();
  const dark = useDark();
  const probe = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!shell) return;
    document.documentElement.dataset.desktop = shell.platform;
    showTitleBar(shell.titleBar);
    void shell.titleBar.current().then(showTitleBar);
    return shell.titleBar.watch(showTitleBar);
  }, [shell]);
  useEffect(() => {
    if (!shell || !probe.current) return;
    const shown = getComputedStyle(probe.current);
    void shell.titleBar.setColors({ color: shown.backgroundColor, symbolColor: shown.color });
  }, [shell, dark]);
  return shell ? <span ref={probe} className="desktop-probe" aria-hidden="true" /> : null;
}
