import { expect, test } from 'bun:test';
import { createHash, createHmac } from 'node:crypto';
import { getToken } from '../src/db.js';
import { credentialHash, instanceKey } from '../src/platform/instanceKey.js';
import { actorByToken, apiTokenCreate, apiTokenList, apiTokenRevoke } from '../src/people/apiTokens.js';
import { run, type Actor, type PersonRef } from '../src/platform/command.js';

const person = (id: string): PersonRef => ({ id, name: id, effects: ['read', 'write', 'destructive'], manage: false });
const operator: Actor = { kind: 'operator' };
const gone: Actor = { kind: 'operator', person: person('person-gone') };
const lead: Actor = { kind: 'lead', projectId: 'p' };

test('a token made by the operator of this machine opens as the operator, and only its owner lists or revokes it', () => {
  const made = run(apiTokenCreate, { name: 'Script' }, operator);
  expect(made.token.startsWith('ddk_')).toBe(true);
  expect(actorByToken(made.token)).toEqual({ kind: 'operator' });
  expect(JSON.stringify(run(apiTokenList, {}, operator))).not.toContain(made.token);
  expect(() => run(apiTokenRevoke, { id: made.id }, gone)).toThrow();
  run(apiTokenRevoke, { id: made.id }, operator);
  expect(actorByToken(made.token)).toBeNull();
});

test('an empty or unknown token opens nothing, and nothing but a person makes a token', () => {
  expect(actorByToken('')).toBeNull();
  expect(actorByToken('ddk_unknown')).toBeNull();
  expect(() => run(apiTokenCreate, { name: 'Lead' }, lead)).toThrow();
});

test('a token is kept only as a hash keyed by the secret of this DuckDock, so the database alone cannot check one', () => {
  const made = run(apiTokenCreate, { name: 'Kept' }, operator);
  const stored = getToken(made.id)?.hash ?? '';
  expect(stored).toBe(credentialHash(made.token));
  expect(stored).not.toBe(createHash('sha256').update(made.token).digest('hex'));
  expect(stored).not.toBe(createHmac('sha256', instanceKey()).update(made.token).digest('hex'));
  expect(stored).not.toContain(made.token);
});
