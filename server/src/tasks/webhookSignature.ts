import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-duckdock-signature';
export const TIMESTAMP_HEADER = 'x-duckdock-timestamp';
export const DELIVERY_HEADER = 'x-duckdock-delivery';
export const GITHUB_SIGNATURE_HEADER = 'x-hub-signature-256';
export const GITHUB_DELIVERY_HEADER = 'x-github-delivery';
export const GITHUB_EVENT_HEADER = 'x-github-event';
export const SIGNED_WINDOW_S = 300;
const SCHEME = 'sha256=';
const MAX_DELIVERY_CHARS = 200;
const MS_PER_S = 1000;
const DIGITS = /^\d+$/;

export const WEBHOOK_REFUSALS = ['unsigned', 'bad_signature', 'stale', 'replayed', 'too_large', 'not_json'] as const;
export type WebhookRefusal = (typeof WEBHOOK_REFUSALS)[number];
export type Verified = { ok: true; delivery: string; kind: string } | { ok: false; why: WebhookRefusal };
type Header = (name: string) => string | undefined;

export const signatureOf = (secret: string, signed: string): string => `${SCHEME}${createHmac('sha256', secret).update(signed).digest('hex')}`;

function matches(given: string, expected: string): boolean {
  const a = Buffer.from(given.trim().toLowerCase());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const deliveryOf = (raw: string | undefined): string => (raw ?? '').trim().slice(0, MAX_DELIVERY_CHARS);

function github(secret: string, header: Header, body: string, signature: string): Verified {
  const delivery = deliveryOf(header(GITHUB_DELIVERY_HEADER));
  if (!delivery) return { ok: false, why: 'unsigned' };
  if (!matches(signature, signatureOf(secret, body))) return { ok: false, why: 'bad_signature' };
  return { ok: true, delivery, kind: (header(GITHUB_EVENT_HEADER) ?? '').trim() };
}

function timed(secret: string, header: Header, body: string, now: number): Verified {
  const signature = header(SIGNATURE_HEADER);
  const stamp = (header(TIMESTAMP_HEADER) ?? '').trim();
  const delivery = deliveryOf(header(DELIVERY_HEADER));
  if (!signature || !DIGITS.test(stamp) || !delivery) return { ok: false, why: 'unsigned' };
  if (!matches(signature, signatureOf(secret, `${stamp}.${body}`))) return { ok: false, why: 'bad_signature' };
  if (Math.abs(now - Number(stamp) * MS_PER_S) > SIGNED_WINDOW_S * MS_PER_S) return { ok: false, why: 'stale' };
  return { ok: true, delivery, kind: '' };
}

export function verifyDelivery(secret: string, header: Header, body: string, now: number): Verified {
  const githubSignature = header(GITHUB_SIGNATURE_HEADER);
  return githubSignature ? github(secret, header, body, githubSignature) : timed(secret, header, body, now);
}
