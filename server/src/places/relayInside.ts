import { createServer, type Socket } from 'node:net';
import { FRAME, RELAY_IDLE, carried, delivered, frame, frameReader, portBody } from './relayFrames.js';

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
    send(frame(FRAME.open, id, portBody(port)));
    carried(socket, id, live, send);
  }).on('error', () => send(frame(FRAME.listen, 0, portBody(port)))).listen(port, LOOPBACK, () => send(frame(FRAME.listen, 0, portBody(port))));
}

function relay(): void {
  process.stdin.on('data', frameReader((one) => {
    if (one.kind === FRAME.listen) listen(one.body.readUInt16BE(0));
    else delivered(live, one);
  }));
  process.stdin.on('end', () => process.exit(0));
}

if (process.argv[2] === RELAY_IDLE) setInterval(() => undefined, FOREVER_MS);
else relay();
