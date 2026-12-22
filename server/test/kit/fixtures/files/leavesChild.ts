import { test } from 'bun:test';
import { startProcess } from '../../process.js';

const LONGER_THAN_THE_FILE = '30';

test('starts a child and does not stop it', () => {
  startProcess(['sleep', LONGER_THAN_THE_FILE]);
});
