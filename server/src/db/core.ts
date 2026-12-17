import { randomBytes } from 'node:crypto';

const ID_BYTES = 16;

export const newId = () => randomBytes(ID_BYTES).toString('hex');
