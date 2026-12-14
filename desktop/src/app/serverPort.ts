import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';

export const LOOPBACK = '127.0.0.1';
export const PORT_FILE = 'desktop-port.json';
const ANY_PORT = 0;
const MAX_PORT = 65_535;

const StoredPort = z.object({ port: z.number().int().min(1).max(MAX_PORT) });

async function listenOn(port: number): Promise<number | null> {
  const probe = createServer();
  try {
    probe.listen(port, LOOPBACK);
    await once(probe, 'listening');
  } catch { return null; }
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return address === null || typeof address === 'string' ? null : address.port;
}

function storedPort(file: string): number | null {
  try {
    const parsed = StoredPort.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data.port : null;
  } catch { return null; }
}

export async function serverPort(home: string): Promise<number> {
  const file = join(home, PORT_FILE);
  const kept = storedPort(file);
  if (kept !== null && (await listenOn(kept)) === kept) return kept;
  const port = await listenOn(ANY_PORT);
  if (port === null) throw new Error('The system gave no loopback port.');
  mkdirSync(home, { recursive: true });
  writeFileSync(file, JSON.stringify({ port }));
  return port;
}
