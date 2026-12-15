import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { addToken, deleteToken, getToken, tokenByHash, tokensOf, tokenUsed, type ApiToken } from '../db.js';
import { CommandError, define, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { admittedPerson, mode } from './people.ee.js';

export const API_TOKEN_PREFIX = 'ddk_';
const TOKEN_BYTES = 32;
const HINT_CHARS = 4;
const MAX_NAME_CHARS = 60;
const USED_EVERY_MS = 60_000;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const ownerOf = (actor: Actor): string | null => {
  if (actor.kind !== 'operator') throw new CommandError('forbidden', m().needSignIn);
  return personOf(actor)?.id ?? null;
};
const shown = ({ hash: _hash, person_id: _person, ...token }: ApiToken) => token;

export const apiTokenList = define({
  name: 'api_token.list',
  lead: 'never',
  effect: 'read',
  description: 'Your API tokens: the name, the last characters, when each was made and last used. The token itself is shown only once, when it is made.',
  input: z.object({}),
  run: (_, actor) => tokensOf(ownerOf(actor)).map(shown),
});

export const apiTokenCreate = define({
  name: 'api_token.create',
  lead: 'never',
  effect: 'read',
  description: 'Make an API token for the OpenAI-compatible API of DuckDock. A program that holds it acts with your rights. It is shown once.',
  input: z.object({ name: z.string().trim().min(1).max(MAX_NAME_CHARS) }),
  run: ({ name }, actor) => {
    const token = `${API_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString('base64url')}`;
    const saved = addToken({ person_id: ownerOf(actor), name, hash: hash(token), hint: token.slice(-HINT_CHARS), created: Date.now() });
    return { ...shown(saved), token };
  },
});

export const apiTokenRevoke = define({
  name: 'api_token.revoke',
  lead: 'never',
  effect: 'read',
  description: 'Revoke one of your API tokens: programs holding it are refused from now on.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    const token = getToken(id);
    if (!token || token.person_id !== ownerOf(actor)) throw new CommandError('not_found', m().apiTokenMissing);
    deleteToken(token.id);
    return { ok: true };
  },
});

export function actorByToken(given: string): Actor | null {
  const token = given ? tokenByHash(hash(given)) : undefined;
  if (!token) return null;
  const actor = token.person_id ? withPerson(token.person_id) : mode() === 'local' ? { kind: 'operator' as const } : null;
  if (actor && Date.now() - (token.last_used ?? 0) > USED_EVERY_MS) tokenUsed(token.id, Date.now());
  return actor;
}

function withPerson(id: string): Actor | null {
  const person = admittedPerson(id);
  return person ? { kind: 'operator', person } : null;
}
