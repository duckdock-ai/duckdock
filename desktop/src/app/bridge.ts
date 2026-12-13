export const CHANNELS = {
  version: 'duckdock:version',
  updateState: 'duckdock:update-state',
  updateCheck: 'duckdock:update-check',
  updateApply: 'duckdock:update-apply',
  updateChanged: 'duckdock:update-changed',
  chooseFolder: 'duckdock:choose-folder',
  titleBarColors: 'duckdock:title-bar-colors',
  titleBarState: 'duckdock:title-bar-state',
  titleBarChanged: 'duckdock:title-bar-changed',
} as const;

export const BRIDGE_NAME = 'duckdockDesktop';

export type UpdateState =
  | { kind: 'unconfigured' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; version: string }
  | { kind: 'available'; version: string; download: string }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'failed'; message: string };

export type DesktopPlatform = 'mac' | 'win' | 'linux';
export interface TitleBar { side: 'left' | 'right'; inset: number; fullScreen: boolean }
export interface TitleBarColors { color: string; symbolColor: string }

export const MAC_TITLE_INSET = 40;
export const OVERLAY_HEIGHT = 40;
export const OVERLAY_WIDTH = 138;

const NO_INSET = 0;
export const titleBarOf = (platform: DesktopPlatform, fullScreen = false): TitleBar => {
  const side = platform === 'mac' ? 'left' : 'right';
  const inset = fullScreen ? NO_INSET : platform === 'mac' ? MAC_TITLE_INSET : OVERLAY_WIDTH;
  return { side, inset, fullScreen };
};
export const desktopPlatform = (platform: string): DesktopPlatform => (platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : 'linux');

export interface DesktopBridge {
  platform: DesktopPlatform;
  titleBar: TitleBar & {
    setColors: (colors: TitleBarColors) => Promise<void>;
    current: () => Promise<TitleBar>;
    watch: (listener: (bar: TitleBar) => void) => () => void;
  };
  version: () => Promise<string>;
  update: {
    state: () => Promise<UpdateState>;
    check: () => Promise<UpdateState>;
    apply: () => Promise<void>;
    watch: (listener: (state: UpdateState) => void) => () => void;
  };
  chooseFolder: () => Promise<string | null>;
}
