import { app } from 'electron';

const ru = {
  open: 'Открыть DuckDock',
  checkUpdates: 'Проверить обновления',
  checking: 'Проверяю обновления…',
  current: 'Установлена последняя версия',
  downloading: (version: string, percent: number) => `Загружаю ${version}: ${percent}%`,
  updateAvailable: (version: string) => `Доступно обновление ${version}`,
  download: 'Скачать',
  restartToUpdate: (version: string) => `Перезапустить и обновить до ${version}`,
  updateFailed: 'Не удалось проверить обновления',
  quit: 'Выйти из DuckDock',
  later: 'Позже',
  updateAvailableTitle: 'Доступно обновление',
  updateAvailableDetail: (version: string) => `Вышел DuckDock ${version}. Скачайте его и установите поверх этой версии.`,
  updateReadyDetail: (version: string) => `DuckDock ${version} загружен. Он установится при перезапуске.`,
  restart: 'Перезапустить',
  serverFailedTitle: 'DuckDock не запустился',
  serverFailedDetail: (log: string) => `Сервер DuckDock не ответил. Последние строки журнала:\n\n${log}`,
  chooseFolder: 'Выбрать папку',
};

const en: typeof ru = {
  open: 'Open DuckDock',
  checkUpdates: 'Check for updates',
  checking: 'Checking for updates…',
  current: 'DuckDock is up to date',
  downloading: (version, percent) => `Downloading ${version}: ${percent}%`,
  updateAvailable: (version) => `Update ${version} is available`,
  download: 'Download',
  restartToUpdate: (version) => `Restart to update to ${version}`,
  updateFailed: 'Could not check for updates',
  quit: 'Quit DuckDock',
  later: 'Later',
  updateAvailableTitle: 'An update is available',
  updateAvailableDetail: (version) => `DuckDock ${version} is out. Download it and install it over this version.`,
  updateReadyDetail: (version) => `DuckDock ${version} is downloaded. It installs when DuckDock restarts.`,
  restart: 'Restart',
  serverFailedTitle: 'DuckDock did not start',
  serverFailedDetail: (log) => `The DuckDock server did not answer. The last lines of its log:\n\n${log}`,
  chooseFolder: 'Choose a folder',
};

export const t = (): typeof ru => (app.getLocale().startsWith('ru') ? ru : en);
