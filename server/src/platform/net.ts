import { lookup } from 'node:dns/promises';
import { createServer, isIPv4, isIPv6 } from 'node:net';
import { LOOPBACK } from './http.js';

export const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, LOOPBACK, () => {
    const address = probe.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    probe.close(() => resolve(port));
  });
});

export const portFree = (port: number) => new Promise<boolean>((resolve) => {
  const probe = createServer();
  probe.once('error', () => resolve(false));
  probe.listen(port, LOOPBACK, () => probe.close(() => resolve(true)));
});

const LOOPBACK_V4_FIRST_PART = '127';
const LOOPBACK_V6 = '[::1]';
const LOOPBACK_V4_IN_V6 = /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/;

export function isLoopbackAddress(address: string): boolean {
  if (isIPv4(address)) return address.split('.')[0] === LOOPBACK_V4_FIRST_PART;
  if (!isIPv6(address)) return false;
  const written = new URL(`http://[${address}]/`).hostname;
  return written === LOOPBACK_V6 || LOOPBACK_V4_IN_V6.test(written);
}

const BYTE = 256;
const NON_PUBLIC_V4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4'];
const PRIVATE_V6 = [/^\[f[cd][0-9a-f]{0,2}:/, /^\[fe[89ab][0-9a-f]:/, /^\[::\]$/, /^\[ff[0-9a-f]{0,2}:/, /^\[64:ff9b:1:/];
const V4_BITS = 32;
const v4Number = (address: string): number => address.split('.').reduce((all, part) => all * BYTE + Number(part), 0);
const inV4Range = (address: string, range: string): boolean => {
  const [base = '', prefix = ''] = range.split('/');
  const size = 2 ** (V4_BITS - Number(prefix));
  return Math.floor(v4Number(address) / size) === Math.floor(v4Number(base) / size);
};
const HEX = 16;
const V6_GROUPS = 8;
const LOCAL_SUFFIX = '.local';
const MAPPED_MARK = 0xffff;
const NAT64_FIRST = 0x64;
const NAT64_SECOND = 0xff9b;
const V4_HIGH_GROUP = 6;
const MARK_GROUP = 5;
const NAT64_ZEROS_FROM = 2;
const SIX_TO_FOUR = 0x2002;
const SITE_LOCAL = 0xfec0;
const SITE_LOCAL_MASK = 0xffc0;
function groupsOf(written: string): number[] {
  const [head = '', tail] = written.slice(1, -1).split('::');
  const hex = (part: string) => (part ? part.split(':').map((group) => Number.parseInt(group, HEX)) : []);
  const [front, back] = [hex(head), hex(tail ?? '')];
  return tail === undefined ? front : [...front, ...Array<number>(V6_GROUPS - front.length - back.length).fill(0), ...back];
}
const v4Of = (high: number, low: number): string => [Math.floor(high / BYTE), high % BYTE, Math.floor(low / BYTE), low % BYTE].join('.');
const zeros = (groups: number[]) => groups.every((group) => group === 0);
function embeddedV4(groups: number[]): string | null {
  const [first = 0, second = 0, third = 0, , , mark = 0, high = 0, low = 0] = groups;
  if (zeros(groups.slice(0, MARK_GROUP)) && (mark === MAPPED_MARK || mark === 0)) return v4Of(high, low);
  if (first === NAT64_FIRST && second === NAT64_SECOND && zeros(groups.slice(NAT64_ZEROS_FROM, V4_HIGH_GROUP))) return v4Of(high, low);
  return first === SIX_TO_FOUR ? v4Of(second, third) : null;
}
export function isPrivateAddress(address: string): boolean {
  if (isLoopbackAddress(address)) return true;
  if (isIPv4(address)) return NON_PUBLIC_V4.some((range) => inV4Range(address, range));
  if (!isIPv6(address)) return false;
  const written = new URL(`http://[${address}]/`).hostname;
  const groups = groupsOf(written);
  const inner = embeddedV4(groups);
  if (inner) return isPrivateAddress(inner);
  return ((groups[0] ?? 0) & SITE_LOCAL_MASK) === SITE_LOCAL || PRIVATE_V6.some((range) => range.test(written));
}
export const isPrivateName = (name: string): boolean => {
  const bare = name.replace(/^\[|\]$/g, '').toLowerCase();
  return bare === 'localhost' || bare.endsWith(LOCAL_SUFFIX) || isPrivateAddress(bare);
};
const NO_ADDRESS = new Set(['ENOTFOUND', 'ENODATA']);
const noAddress = (error: unknown): { address: string }[] => {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string' && NO_ADDRESS.has(error.code)) return [];
  throw error;
};
export const privateAddressesOf = async (name: string): Promise<string[]> =>
  (await lookup(name, { all: true }).catch(noAddress)).map((one) => one.address).filter(isPrivateAddress);
