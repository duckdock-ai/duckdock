import { DEFAULT_HOME, DUCKDOCK_HOME } from '../platform/home.js';
import { DEFAULT_PORT, DEFAULT_WEB_PORT, serverPort, webPort } from '../platform/http.js';

const OPEN_COMMAND = 'duckdock dashboard';
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

const quoted = (word: string) => (PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

export function openCommand(): string {
  const env = [
    ...(DUCKDOCK_HOME === DEFAULT_HOME ? [] : [`DUCKDOCK_HOME=${quoted(DUCKDOCK_HOME)}`]),
    ...(serverPort() === DEFAULT_PORT ? [] : [`DUCKDOCK_PORT=${serverPort()}`]),
    ...(webPort() === DEFAULT_WEB_PORT ? [] : [`DUCKDOCK_WEB_PORT=${webPort()}`]),
  ];
  return [...env, OPEN_COMMAND].join(' ');
}
