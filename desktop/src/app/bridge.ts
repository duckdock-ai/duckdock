export const CHANNELS = {
  version: 'duckdock:version',
  updateState: 'duckdock:update-state',
  updateCheck: 'duckdock:update-check',
  updateApply: 'duckdock:update-apply',
  updateChanged: 'duckdock:update-changed',
  updateConfigure: 'duckdock:update-configure',
  chooseFolder: 'duckdock:choose-folder',
  titleBarColors: 'duckdock:title-bar-colors',
  titleBarState: 'duckdock:title-bar-state',
  titleBarChanged: 'duckdock:title-bar-changed',
  serverRestart: 'duckdock:server-restart',
  serverOpenLog: 'duckdock:server-open-log',
} as const;

export const BRIDGE_NAME = 'duckdockDesktop';

export type UpdateState =
  | { kind: 'unconfigured' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; version: string; checkedAt: number }
  | { kind: 'available'; version: string; download: string }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'failed'; message: string };

export interface UpdatePreferences { automatic: boolean; preview: boolean }

export type DesktopPlatform = 'mac' | 'win' | 'linux';
export interface TitleBar { side: 'left' | 'right'; inset: number; strip: number; fullScreen: boolean }
export interface TitleBarColors { color: string; symbolColor: string }

export const TITLE_STRIP_HEIGHT = 40;
export const MAC_LIGHTS_WIDTH = 86;
export const OVERLAY_WIDTH = 138;

const NO_ROOM = 0;
export const titleBarOf = (platform: DesktopPlatform, fullScreen = false): TitleBar => {
  const side = platform === 'mac' ? 'left' : 'right';
  const inset = fullScreen ? NO_ROOM : platform === 'mac' ? MAC_LIGHTS_WIDTH : OVERLAY_WIDTH;
  const strip = fullScreen ? NO_ROOM : TITLE_STRIP_HEIGHT;
  return { side, inset, strip, fullScreen };
};
export const TRAY_ICONS: Record<DesktopPlatform, string> = { mac: 'trayTemplate.png', win: 'tray.ico', linux: 'tray.png' };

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
    configure: (preferences: UpdatePreferences) => Promise<void>;
    watch: (listener: (state: UpdateState) => void) => () => void;
  };
  chooseFolder: () => Promise<string | null>;
  pathOfFile: (file: File) => string;
  server: { restart: () => Promise<void>; openLog: () => Promise<void> };
}
