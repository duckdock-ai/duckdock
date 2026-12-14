import { platform } from 'node:os';
import type { Isolation } from '../types.js';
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
const LOCAL_NETWORK = [
  '(allow network-outbound (remote ip "localhost:*"))',
  '(allow network-outbound (remote unix-socket))',
  '(allow network-bind network-inbound (local ip "localhost:*"))',
];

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

export function seatbeltProfile(isolation: Isolation, network: 'open' | 'local'): Params {
  const params: Params = { rules: [...BASE], values: [] };
  rule(params, 'deny file-read*', 'DENY_READ', isolation.denyRead.map(real), 'subpath');
  rule(params, 'allow file-read*', 'READ', isolation.read.map(real), 'subpath');
  rule(params, 'allow file-write*', 'WRITE', isolation.write.map(real), 'subpath');
  rule(params, 'allow file-write*', 'DEVICE', DEVICES, 'literal');
  rule(params, 'allow file-write*', 'FD', ['/dev/fd'], 'subpath');
  rule(params, 'deny file-write*', 'DENY_WRITE', isolation.denyWrite.map(real), 'subpath');
  params.rules.push(...(network === 'open' ? ['(allow network*)'] : LOCAL_NETWORK));
  return params;
}

export const sandboxReady = (): boolean => platform() === MAC || (platform() === LINUX && bwrapReady());

export function confined(command: string, isolation: Isolation, network: 'open' | 'local'): Confined {
  if (platform() === LINUX) return linuxConfined(command, isolation, network);
  const { rules, values } = seatbeltProfile(isolation, network);
  return { file: program('sandbox-exec'), args: ['-p', rules.join('\n'), ...values.flatMap(([name, value]) => ['-D', `${name}=${value}`]), program('bash'), '-c', command] };
}
