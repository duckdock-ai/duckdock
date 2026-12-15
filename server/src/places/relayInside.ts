import { createServer, type Socket } from 'node:net';
import { FRAME, RELAY_IDLE, frame, frameReader, portBody } from './relayFrames.js';

const LOOPBACK = '127.0.0.1';
const FOREVER_MS = 2_147_483_647;
const live = new Map<number, Socket>();
const listening = new Set<number>();
let next = 1;
const send = (bytes: Buffer) => process.stdout.write(bytes);

function listen(port: number): void {
  if (listening.has(port)) { send(frame(FRAME.listen, 0, portBody(port))); return; }
  listening.add(port);
  createServer((socket) => {
    const id = next++;
    live.set(id, socket);
    send(frame(FRAME.open, id, portBody(port)));
    socket.on('data', (data: Buffer) => send(frame(FRAME.data, id, data)));
    socket.on('close', () => { if (live.delete(id)) send(frame(FRAME.close, id)); });
    socket.on('error', () => socket.destroy());
  }).on('error', () => send(frame(FRAME.listen, 0, portBody(port)))).listen(port, LOOPBACK, () => send(frame(FRAME.listen, 0, portBody(port))));
}

function relay(): void {
  process.stdin.on('data', frameReader(({ kind, id, body }) => {
    if (kind === FRAME.listen) { listen(body.readUInt16BE(0)); return; }
    const socket = live.get(id);
    if (!socket) return;
    if (kind === FRAME.data) socket.write(body);
    else if (kind === FRAME.close) { live.delete(id); socket.end(); }
  }));
  process.stdin.on('end', () => process.exit(0));
}

if (process.argv[2] === RELAY_IDLE) setInterval(() => undefined, FOREVER_MS);
else relay();
