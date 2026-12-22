import type { Socket } from 'bun';
import { LOOPBACK } from '../../src/platform/http.js';

const ANY_PORT = 0;
const NO_IDLE_TIMEOUT = 0;

export interface FakeServer { url: string; port: number; stop: () => Promise<void> }

export function fakeServer(fetch: (request: Request) => Response | Promise<Response>): FakeServer {
  const server = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, idleTimeout: NO_IDLE_TIMEOUT, fetch });
  const port = server.port ?? ANY_PORT;
  return { url: `http://${LOOPBACK}:${port}`, port, stop: () => server.stop(true) };
}

export const answerLate = (ms: number): Promise<void> => Bun.sleep(ms);

export interface FakeStream { port: number; stop: () => void }

interface Heard { received: string }
export type StreamSocket = Socket<Heard>;

export function fakeStream(answer: (socket: StreamSocket, received: string) => void): FakeStream {
  const server = Bun.listen<Heard>({
    hostname: LOOPBACK,
    port: ANY_PORT,
    socket: {
      open: (socket) => { socket.data = { received: '' }; answer(socket, ''); },
      data: (socket, chunk) => { socket.data.received += chunk.toString('latin1'); answer(socket, socket.data.received); },
    },
  });
  return { port: server.port, stop: () => server.stop(true) };
}

export interface StreamEnd { text: string; reset: boolean }

export async function streamEnd(port: number, request: string): Promise<StreamEnd> {
  let text = '';
  const { promise, resolve } = Promise.withResolvers<StreamEnd>();
  const socket = await Bun.connect({ hostname: LOOPBACK, port, socket: { data: (_, chunk) => { text += chunk.toString('latin1'); }, close: (_, error) => resolve({ text, reset: error !== undefined }) } });
  socket.write(request);
  return promise;
}
