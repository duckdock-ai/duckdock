import { LOOPBACK } from '../../src/platform/http.js';
import { hostOnThisMachine, judgeHostsWith } from '../../src/agents/prices.js';

const ANY_PORT = 0;
const NO_IDLE_TIMEOUT = 0;

export interface FakeServer { url: string; port: number; stop: () => Promise<void> }

export function fakeServer(fetch: (request: Request) => Response | Promise<Response>): FakeServer {
  const server = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, idleTimeout: NO_IDLE_TIMEOUT, fetch });
  const port = server.port ?? ANY_PORT;
  return { url: `http://${LOOPBACK}:${port}`, port, stop: () => server.stop(true) };
}

export const answerLate = (ms: number): Promise<void> => Bun.sleep(ms);

export function fakeServersArePaid(): () => void {
  judgeHostsWith(() => false);
  return () => judgeHostsWith(hostOnThisMachine);
}
