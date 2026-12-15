import type { Socket } from 'node:net';

export const FRAME = { open: 1, data: 2, close: 3, listen: 4 } as const;
export type FrameKind = (typeof FRAME)[keyof typeof FRAME];
export const RELAY_LISTEN = 'listen';
export const RELAY_IDLE = 'idle';
export const PORT_BYTES = 2;
const HEADER_BYTES = 9;
const KIND_AT = 0;
const ID_AT = 1;
const SIZE_AT = 5;

export interface Frame { kind: number; id: number; body: Buffer }

export function frame(kind: FrameKind, id: number, body: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(HEADER_BYTES);
  head.writeUInt8(kind, KIND_AT);
  head.writeUInt32BE(id, ID_AT);
  head.writeUInt32BE(body.length, SIZE_AT);
  return Buffer.concat([head, body]);
}

export function portBody(port: number): Buffer {
  const body = Buffer.alloc(PORT_BYTES);
  body.writeUInt16BE(port, 0);
  return body;
}

export function frameReader(take: (one: Frame) => void): (chunk: Buffer) => void {
  let pending = Buffer.alloc(0);
  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= HEADER_BYTES) {
      const size = pending.readUInt32BE(SIZE_AT);
      if (pending.length < HEADER_BYTES + size) return;
      take({ kind: pending.readUInt8(KIND_AT), id: pending.readUInt32BE(ID_AT), body: pending.subarray(HEADER_BYTES, HEADER_BYTES + size) });
      pending = pending.subarray(HEADER_BYTES + size);
    }
  };
}

export type Send = (bytes: Buffer) => void;
export function carried(socket: Socket, id: number, live: Map<number, Socket>, send: Send): void {
  live.set(id, socket);
  socket.on('data', (data: Buffer) => send(frame(FRAME.data, id, data)));
  socket.on('close', () => { if (live.delete(id)) send(frame(FRAME.close, id)); });
  socket.on('error', () => socket.destroy());
}

export function delivered(live: Map<number, Socket>, { kind, id, body }: Frame): void {
  const socket = live.get(id);
  if (!socket) return;
  if (kind === FRAME.data) socket.write(body);
  else if (kind === FRAME.close) { live.delete(id); socket.end(); }
}
