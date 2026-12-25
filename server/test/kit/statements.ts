import { spyOn } from 'bun:test';
import { openConnection } from '../../src/db/connection.js';

export function statementsDuring(work: () => unknown): string[] {
  const client = openConnection();
  const prepared = spyOn(client, 'prepare');
  const queried = spyOn(client, 'query');
  try {
    work();
    return [...prepared.mock.calls, ...queried.mock.calls].map(([sql]) => sql);
  } finally { prepared.mockRestore(); queried.mockRestore(); }
}

export function planOf(sql: string): string[] {
  const rows: unknown[] = openConnection().query(`EXPLAIN QUERY PLAN ${sql}`).all();
  return rows.flatMap((row) => (typeof row === 'object' && row !== null && 'detail' in row && typeof row.detail === 'string' ? [row.detail] : []));
}
