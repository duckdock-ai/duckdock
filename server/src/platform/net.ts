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
const MAPPED_V4 = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/;
const HEX = 16;
const LOCAL_SUFFIX = '.local';
function mappedV4(written: string): string | null {
  const parts = MAPPED_V4.exec(written);
  if (!parts?.[1] || !parts[2]) return null;
  const [high, low] = [Number.parseInt(parts[1], HEX), Number.parseInt(parts[2], HEX)];
  return [Math.floor(high / BYTE), high % BYTE, Math.floor(low / BYTE), low % BYTE].join('.');
}
export function isPrivateAddress(address: string): boolean {
  if (isLoopbackAddress(address)) return true;
  if (isIPv4(address)) return NON_PUBLIC_V4.some((range) => inV4Range(address, range));
  if (!isIPv6(address)) return false;
  const written = new URL(`http://[${address}]/`).hostname;
  const inner = mappedV4(written);
  return inner ? isPrivateAddress(inner) : PRIVATE_V6.some((range) => range.test(written));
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
