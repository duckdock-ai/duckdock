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

const PRIVATE_V4 = [/^10\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^169\.254\./, /^0\./];
const PRIVATE_V6 = [/^\[f[cd][0-9a-f]{0,2}:/, /^\[fe[89ab][0-9a-f]:/, /^\[::\]$/];
const MAPPED_V4 = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/;
const BYTE = 256;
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
  if (isIPv4(address)) return PRIVATE_V4.some((range) => range.test(address));
  if (!isIPv6(address)) return false;
  const written = new URL(`http://[${address}]/`).hostname;
  const inner = mappedV4(written);
  return inner ? isPrivateAddress(inner) : PRIVATE_V6.some((range) => range.test(written));
}
export const isPrivateName = (name: string): boolean => {
  const bare = name.replace(/^\[|\]$/g, '').toLowerCase();
  return bare === 'localhost' || bare.endsWith(LOCAL_SUFFIX) || isPrivateAddress(bare);
};
export const resolvesPrivate = async (name: string): Promise<boolean> => (await lookup(name, { all: true }).catch(() => [])).some((one) => isPrivateAddress(one.address));
