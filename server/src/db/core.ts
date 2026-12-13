import './schema.js';
import { randomUUID } from 'node:crypto';

const ID_CHARS = 8;

export const newId = () => randomUUID().slice(0, ID_CHARS);
