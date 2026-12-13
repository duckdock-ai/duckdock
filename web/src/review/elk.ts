import Elk, { type ELK } from 'elkjs/lib/elk-api';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';

const MOST_WORKERS = 4;
const SIZE = Math.max(1, Math.min(MOST_WORKERS, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const pool: ELK[] = [];
let turn = 0;
export function elk(): ELK {
  turn = (turn + 1) % SIZE;
  const known = pool[turn];
  if (known) return known;
  const made = new Elk({ workerUrl });
  pool[turn] = made;
  return made;
}
