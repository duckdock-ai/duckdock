import { LOOPBACK } from '../../src/platform/http.js';

const ANY_PORT = 0;
const NO_IDLE_TIMEOUT = 0;

export interface FakeServer { url: string; port: number; stop: () => void }

export function fakeServer(fetch: (request: Request) => Response | Promise<Response>): FakeServer {
  const server = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, idleTimeout: NO_IDLE_TIMEOUT, fetch });
  const port = server.port ?? ANY_PORT;
  return { url: `http://${LOOPBACK}:${port}`, port, stop: () => { void server.stop(true); } };
}
