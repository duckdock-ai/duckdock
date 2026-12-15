import { platform } from 'node:os';
import { m } from '../../../platform/i18n.js';
import type { Isolation, LocalReach } from '../types.js';
import { bwrapReady, linuxConfined } from './linuxSandbox.js';
import { program } from './programs.js';
import { real } from './scope.js';

const MAC = 'darwin';
const LINUX = 'linux';

export interface Confined { file: string; args: string[] }

const SINGLE_QUOTE = /'/g;
export const shellLine = (words: string[]): string => words.map((word) => `'${word.replace(SINGLE_QUOTE, `'\\''`)}'`).join(' ');

const DEVICES = ['/dev/null', '/dev/zero', '/dev/tty', '/dev/dtracehelper', '/dev/urandom', '/dev/random'];
const BASE = [
  '(version 1)',
  '(deny default)',
  '(allow process-exec process-fork process-info*)',
  '(allow signal (target same-sandbox))',
  '(allow sysctl-read mach-lookup ipc-posix* pseudo-tty iokit-open file-ioctl system-socket)',
  '(allow file-read*)',
];
const LOCAL_NETWORK = ['(allow network-bind network-inbound (local ip "localhost:*"))'];
const NO_SOCKETS = '(deny network-outbound (remote unix-socket))';
const ANY_LOCAL_PORT = '*';
const outbound = (action: 'allow' | 'deny', port: number | typeof ANY_LOCAL_PORT) => `(${action} network-outbound (remote ip "localhost:${port}"))`;
export function localRules(local: LocalReach, ports: number[]): string[] {
  const open = [...new Set([...local.ports, ...ports])].filter((port) => !local.never.includes(port));
  return [...LOCAL_NETWORK, ...(local.any ? [outbound('allow', ANY_LOCAL_PORT)] : open.map((port) => outbound('allow', port))), ...local.never.map((port) => outbound('deny', port))];
}

interface Params { rules: string[]; values: [string, string][] }
function rule(params: Params, action: string, prefix: string, paths: string[], kind: 'subpath' | 'literal') {
  if (!paths.length) return;
  const names = paths.map((path, i) => {
    const name = `${prefix}_${i}`;
    params.values.push([name, path]);
    return `(${kind} (param "${name}"))`;
  });
  params.rules.push(`(${action} ${names.join(' ')})`);
}

function socketRules(params: Params, sockets: string[]) {
  [...new Set(sockets.flatMap((path) => [path, real(path)]))].forEach((path, i) => {
    const name = `SOCKET_${i}`;
    params.values.push([name, path]);
    params.rules.push(`(allow network-outbound (remote unix-socket (path-literal (param "${name}"))))`);
  });
}

export function seatbeltProfile(isolation: Isolation, network: 'open' | 'local', ports: number[] = []): Params {
  const params: Params = { rules: [...BASE], values: [] };
  const shut = isolation.shut ?? { folders: [], passable: [], kept: [], loose: isolation.denyRead.map(real) };
  rule(params, 'deny file-read*', 'SHUT', shut.folders, 'subpath');
  rule(params, 'allow file-read*', 'PASSABLE', shut.passable, 'literal');
  rule(params, 'allow file-read*', 'KEPT', shut.kept, 'subpath');
  rule(params, 'deny file-read*', 'DENY_READ', shut.loose, 'subpath');
  rule(params, 'allow file-read*', 'READ', isolation.read.map(real), 'subpath');
  rule(params, 'allow file-write*', 'WRITE', isolation.write.map(real), 'subpath');
  rule(params, 'allow file-write*', 'DEVICE', DEVICES, 'literal');
  rule(params, 'allow file-write*', 'FD', ['/dev/fd'], 'subpath');
  rule(params, 'deny file-write*', 'DENY_WRITE', isolation.denyWrite.map(real), 'subpath');
  params.rules.push(...(network === 'open' ? ['(allow network*)', ...isolation.local.never.map((port) => outbound('deny', port))] : localRules(isolation.local, ports)), NO_SOCKETS);
  socketRules(params, isolation.local.sockets);
  return params;
}

export const sandboxReady = (): boolean => platform() === MAC || (platform() === LINUX && bwrapReady());

export function confined(command: string, isolation: Isolation, network: 'open' | 'local', ports: number[] = []): Confined {
  if (platform() === LINUX) return linuxConfined(command, isolation, network);
  const { rules, values } = seatbeltProfile(isolation, network, ports);
  return { file: program('sandbox-exec'), args: ['-p', rules.join('\n'), ...values.flatMap(([name, value]) => ['-D', `${name}=${value}`]), program('bash'), '-c', command] };
}

export class SandboxMissing extends Error { constructor() { super(m().sandboxMissing); } }
const quoted = (part: string) => `'${part.replaceAll("'", `'\\''`)}'`;
export function confinedProgram(file: string, args: string[], isolation: Isolation | null): Confined {
  if (!isolation) return { file, args };
  if (!sandboxReady()) throw new SandboxMissing();
  return confined([file, ...args].map(quoted).join(' '), isolation, 'local');
}
