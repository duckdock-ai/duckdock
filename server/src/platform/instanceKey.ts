import { createHmac, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME, OWNER_ONLY } from './home.js';

const KEY_BYTES = 32;
const CREDENTIAL_PURPOSE = 'duckdock credential hash';
const keyFile = join(DUCKDOCK_HOME, 'secret.key');

export function instanceKey(): Buffer {
  if (!existsSync(keyFile)) { writeFileSync(keyFile, randomBytes(KEY_BYTES), { mode: OWNER_ONLY }); chmodSync(keyFile, OWNER_ONLY); }
  return readFileSync(keyFile);
}

const credentialKey = (): Buffer => createHmac('sha256', instanceKey()).update(CREDENTIAL_PURPOSE).digest();
export const credentialHash = (credential: string): string => createHmac('sha256', credentialKey()).update(credential).digest('hex');
