import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { BRIDGE_NAME, CHANNELS, desktopPlatform, titleBarOf, type DesktopBridge, type TitleBar, type UpdateState } from './bridge.js';

const platform = desktopPlatform(process.platform);

const bridge: DesktopBridge = {
  platform,
  titleBar: {
    ...titleBarOf(platform),
    setColors: (colors) => ipcRenderer.invoke(CHANNELS.titleBarColors, colors),
    current: () => ipcRenderer.invoke(CHANNELS.titleBarState),
    watch: (listener) => {
      const relay = (_event: IpcRendererEvent, bar: TitleBar) => listener(bar);
      ipcRenderer.on(CHANNELS.titleBarChanged, relay);
      return () => { ipcRenderer.removeListener(CHANNELS.titleBarChanged, relay); };
    },
  },
  version: () => ipcRenderer.invoke(CHANNELS.version),
  update: {
    state: () => ipcRenderer.invoke(CHANNELS.updateState),
    check: () => ipcRenderer.invoke(CHANNELS.updateCheck),
    apply: () => ipcRenderer.invoke(CHANNELS.updateApply),
    configure: (preferences) => ipcRenderer.invoke(CHANNELS.updateConfigure, preferences),
    watch: (listener) => {
      const relay = (_event: IpcRendererEvent, state: UpdateState) => listener(state);
      ipcRenderer.on(CHANNELS.updateChanged, relay);
      return () => { ipcRenderer.removeListener(CHANNELS.updateChanged, relay); };
    },
  },
  chooseFolder: () => ipcRenderer.invoke(CHANNELS.chooseFolder),
  pathOfFile: (file) => webUtils.getPathForFile(file),
  server: {
    restart: () => ipcRenderer.invoke(CHANNELS.serverRestart),
    openLog: () => ipcRenderer.invoke(CHANNELS.serverOpenLog),
  },
};

contextBridge.exposeInMainWorld(BRIDGE_NAME, bridge);
