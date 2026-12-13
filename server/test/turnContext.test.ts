import { expect, test } from 'bun:test';
import { changedContext } from '../src/chat/turnContext.js';

const asOf = (session: string | null) => ({ id: 'talk', session_id: session, resume_at: null });

test('the lead is told memory and person notes when the session is new or they changed, never twice', () => {
  const parts = { person: 'notes of Ann', memory: 'plan v1' };
  expect(changedContext(asOf(null), parts)).toEqual(['notes of Ann', 'plan v1']);
  expect(changedContext(asOf('s1'), parts)).toEqual([]);
  expect(changedContext(asOf('s1'), { person: 'notes of Bo', memory: 'plan v1' })).toEqual(['notes of Bo']);
  expect(changedContext(asOf('s1'), { person: 'notes of Bo', memory: 'plan v2' })).toEqual(['plan v2']);
  expect(changedContext(asOf(null), { person: 'notes of Bo', memory: 'plan v2' })).toEqual(['notes of Bo', 'plan v2']);
});
