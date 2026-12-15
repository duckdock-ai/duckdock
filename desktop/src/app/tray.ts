import { Menu, Tray, app, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import { TRAY_ICONS, desktopPlatform, type UpdateState } from './bridge.js';
import { t } from './i18n.js';

export interface TrayActions { open: () => void; check: () => void; apply: () => void; quit: () => void }

const ICON = TRAY_ICONS[desktopPlatform(process.platform)];
const assets = () => (app.isPackaged ? join(process.resourcesPath, 'assets') : join(app.getAppPath(), 'assets'));

function updateItem(state: UpdateState, actions: TrayActions): MenuItemConstructorOptions | null {
  const text = t();
  switch (state.kind) {
    case 'unconfigured': return null;
    case 'idle': return { label: text.checkUpdates, click: actions.check };
    case 'current': return { label: text.current, click: actions.check };
    case 'failed': return { label: text.updateFailed, click: actions.check };
    case 'checking': return { label: text.checking, enabled: false };
    case 'downloading': return { label: text.downloading(state.version, state.percent), enabled: false };
    case 'available': return { label: `${text.updateAvailable(state.version)} — ${text.download}`, click: actions.apply };
    case 'ready': return { label: text.restartToUpdate(state.version), click: actions.apply };
    default: { const unknown: never = state; return unknown; }
  }
}

function menuOf(state: UpdateState, actions: TrayActions) {
  const text = t();
  const update = updateItem(state, actions);
  return Menu.buildFromTemplate([
    { label: text.open, click: actions.open },
    ...(update ? [{ type: 'separator' as const }, update] : []),
    { type: 'separator' },
    { label: text.quit, click: actions.quit },
  ]);
}

export function createTray(actions: TrayActions) {
  const tray = new Tray(nativeImage.createFromPath(join(assets(), ICON)));
  tray.setToolTip('DuckDock');
  tray.on('click', () => { if (process.platform !== 'darwin') actions.open(); });
  return (state: UpdateState) => tray.setContextMenu(menuOf(state, actions));
}
