import { describe, expect, test } from 'bun:test';
import { DELIVERY_HEADER, GITHUB_DELIVERY_HEADER, GITHUB_EVENT_HEADER, GITHUB_SIGNATURE_HEADER, SIGNATURE_HEADER, SIGNED_WINDOW_S, TIMESTAMP_HEADER, signatureOf, verifyDelivery } from '../src/tasks/webhookSignature.js';

const SECRET = 'whsec_test';
const BODY = '{"action":"opened"}';
const NOW = 1_800_000_000_000;
const seconds = (ms: number) => String(Math.floor(ms / 1000));
const headerOf = (headers: Record<string, string>) => (name: string) => headers[name];

describe('a delivery signed with the timestamp', () => {
  const signed = (at: number, body = BODY, secret = SECRET) => ({ [SIGNATURE_HEADER]: signatureOf(secret, `${seconds(at)}.${body}`), [TIMESTAMP_HEADER]: seconds(at), [DELIVERY_HEADER]: 'd-1' });

  test('the right secret over the time and the body passes and names the delivery', () => {
    expect(verifyDelivery(SECRET, headerOf(signed(NOW)), BODY, NOW)).toEqual({ ok: true, delivery: 'd-1', kind: '' });
  });

  test('another secret, a changed body or a missing header is refused', () => {
    expect(verifyDelivery(SECRET, headerOf(signed(NOW, BODY, 'other')), BODY, NOW)).toEqual({ ok: false, why: 'bad_signature' });
    expect(verifyDelivery(SECRET, headerOf(signed(NOW)), '{"action":"closed"}', NOW)).toEqual({ ok: false, why: 'bad_signature' });
    const { [DELIVERY_HEADER]: _gone, ...noDelivery } = signed(NOW);
    expect(verifyDelivery(SECRET, headerOf(noDelivery), BODY, NOW)).toEqual({ ok: false, why: 'unsigned' });
    expect(verifyDelivery(SECRET, headerOf({}), BODY, NOW)).toEqual({ ok: false, why: 'unsigned' });
  });

  test('a signature older or newer than the window is refused even when it is right', () => {
    const late = NOW + (SIGNED_WINDOW_S + 1) * 1000;
    expect(verifyDelivery(SECRET, headerOf(signed(NOW)), BODY, late)).toEqual({ ok: false, why: 'stale' });
    expect(verifyDelivery(SECRET, headerOf(signed(late)), BODY, NOW)).toEqual({ ok: false, why: 'stale' });
  });
});

describe('a delivery in the GitHub format', () => {
  const github = (body = BODY, secret = SECRET) => ({ [GITHUB_SIGNATURE_HEADER]: signatureOf(secret, body), [GITHUB_DELIVERY_HEADER]: 'g-1', [GITHUB_EVENT_HEADER]: 'issues' });

  test('the body signature passes and keeps the event name', () => {
    expect(verifyDelivery(SECRET, headerOf(github()), BODY, NOW)).toEqual({ ok: true, delivery: 'g-1', kind: 'issues' });
  });

  test('a wrong secret or a changed body is refused', () => {
    expect(verifyDelivery(SECRET, headerOf(github(BODY, 'other')), BODY, NOW)).toEqual({ ok: false, why: 'bad_signature' });
    expect(verifyDelivery(SECRET, headerOf(github()), `${BODY} `, NOW)).toEqual({ ok: false, why: 'bad_signature' });
  });
});
