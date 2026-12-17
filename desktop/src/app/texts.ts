export interface DesktopText {
  open: string;
  checkUpdates: string;
  checking: string;
  current: string;
  downloading: (version: string, percent: number) => string;
  updateAvailable: (version: string) => string;
  download: string;
  restartToUpdate: (version: string) => string;
  updateFailed: string;
  quit: string;
  serverFailedTitle: string;
  serverFailedDetail: (log: string) => string;
  newerData: string;
  openReleases: string;
  showDetails: string;
  chooseFolder: string;
  serverStoppedTitle: string;
  serverStoppedDetail: string;
  serverLogTail: string;
  serverLogEmpty: string;
  restartServer: string;
  restartingServer: string;
  openLog: string;
  stillWorking: (tasks: number, chats: number) => string;
  moreTasks: (count: number) => string;
  quitStopsAgents: string;
  keepRunning: string;
  quitAnyway: string;
}

const en: DesktopText = {
  open: 'Open DuckDock',
  checkUpdates: 'Check for updates',
  checking: 'Checking for updates…',
  current: 'DuckDock is up to date',
  downloading: (version, percent) => `Downloading ${version}: ${percent}%`,
  updateAvailable: (version) => `Update ${version} is available`,
  download: 'Download',
  restartToUpdate: (version) => `Restart to update to ${version}`,
  updateFailed: 'Couldn\'t check for updates',
  quit: 'Quit DuckDock',
  serverFailedTitle: 'DuckDock did not start',
  serverFailedDetail: (log) => `The DuckDock server did not answer. The last lines of its log:\n\n${log}`,
  newerData: 'This data was made by a newer version of DuckDock. Install the newest version.',
  openReleases: 'Open the releases page',
  showDetails: 'Show details',
  chooseFolder: 'Choose a folder',
  serverStoppedTitle: "DuckDock's server stopped",
  serverStoppedDetail: 'DuckDock stopped working in the background. Restart it to keep going: your tasks and settings are safe.',
  serverLogTail: 'The last lines of the server log',
  serverLogEmpty: 'The server wrote nothing before it stopped.',
  restartServer: 'Restart',
  restartingServer: 'Restarting…',
  openLog: 'Open log',
  stillWorking: (tasks, chats) => `DuckDock is still ${[tasks ? `working on ${tasks} ${tasks === 1 ? 'task' : 'tasks'}` : '', chats ? `answering in ${chats} ${chats === 1 ? 'chat' : 'chats'}` : ''].filter(Boolean).join(' and ')}.`,
  moreTasks: (count) => `${count} more`,
  quitStopsAgents: 'Quitting stops the agents mid-task.',
  keepRunning: 'Keep running',
  quitAnyway: 'Quit anyway',
};

export type DesktopLanguage = 'en';
export const DESKTOP_TEXTS: Record<DesktopLanguage, DesktopText> = { en };
