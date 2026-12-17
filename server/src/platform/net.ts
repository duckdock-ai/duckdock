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
