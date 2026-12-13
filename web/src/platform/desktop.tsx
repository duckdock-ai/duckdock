import { useEffect, useRef } from 'react';
import { Duck } from './Duck';
import { useDark } from './theme';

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

const PLATFORMS: DesktopPlatform[] = ['mac', 'win', 'linux'];
const BAR_CALLS = ['setColors', 'current', 'watch'];
const MARK = 16;
const NAME = 'DuckDock';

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
