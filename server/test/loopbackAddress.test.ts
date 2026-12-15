import { expect, test } from 'bun:test';
import { isLoopbackAddress } from '../src/platform/net.js';

test('every way of writing a loopback address counts as this machine', () => {
  for (const address of ['127.0.0.1', '127.255.10.2', '::1', '0:0:0:0:0:0:0:1', '::0001', '::ffff:127.0.0.1', '::FFFF:127.9.8.7', '::ffff:7f00:1']) expect(isLoopbackAddress(address)).toBe(true);
});

test('other addresses and names do not count as this machine', () => {
  for (const address of ['10.0.0.5', '192.168.1.20', '128.0.0.1', '0.0.0.0', '::', '::2', '::ffff:10.0.0.1', '::ffff:8000:1', 'fe80::1', '127.0.0.1.evil.com', 'localhost', '127.1', '']) expect(isLoopbackAddress(address)).toBe(false);
});

