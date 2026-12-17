import { createHash } from 'node:crypto';
import { z } from 'zod';
import { changeInputs, startedInputs, type ChatInputRow } from '../db.js';
import { members } from '../people/people.ee.js';
import { readJson } from '../platform/stored.js';
import { looking } from './chatLooking.js';
import { imagesNamed, type Turn } from './chatTurn.js';

const payloadShape = z.object({
  uuid: z.string().optional(),
  text: z.string(),
  names: z.array(z.string()).default([]),
  looking: looking.optional().catch(undefined),
  asked: z.boolean().optional(),
  trying: z.array(z.string()).optional(),
  after: z.boolean().optional(),
  bare: z.boolean().optional(),
  goal: z.string().optional(),
  compact: z.boolean().optional(),
  interrupted: z.boolean().optional(),
  questioned: z.boolean().optional(),
});
export type InputPayload = z.infer<typeof payloadShape>;
const EMPTY: InputPayload = { text: '', names: [] };

export const payloadOf = (row: Pick<ChatInputRow, 'payload'>): InputPayload => readJson(row.payload, payloadShape, EMPTY);
export const payloadText = ({ images: _images, sender: _sender, id: _id, ...turn }: Turn): string => JSON.stringify(turn);
const personOf = (id: string) => (id ? members().find((person) => person.id === id) : undefined);
export const senderName = (row: Pick<ChatInputRow, 'sender'>): string => personOf(row.sender)?.name ?? '';

export function turnOf(row: ChatInputRow): Turn {
  const { questioned: _questioned, ...payload } = payloadOf(row);
  const sender = personOf(row.sender);
  return { ...payload, id: row.id, images: imagesNamed(payload.names), ...(sender ? { sender } : {}) };
}

interface Digested { text: string; images: unknown; after?: boolean | undefined; now?: boolean | undefined; trying?: string[] | undefined }
export const digestOf = ({ text, images, after, now, trying }: Digested): string =>
  createHash('sha256').update(JSON.stringify({ text, images: Array.isArray(images) ? images : [], after: after === true, now: now === true, trying: trying ?? [] })).digest('hex');

export function noteQuestion(conversationId: string): void {
  for (const row of startedInputs(conversationId)) changeInputs([row.id], { payload: JSON.stringify({ ...payloadOf(row), questioned: true }) });
}
