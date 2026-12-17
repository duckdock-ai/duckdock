import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { option } from './lib/args.js';
import { CASES_FILE, INFO_FAILED, INFO_PASSED, pathOutcome, readStoredCases, scored, type Check, type Outcome } from './cases/examples.js';
import { chatRow, eventRow, toolCalls } from './metrics.js';
import { readRecord } from './record.js';

const TALLIED = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?) ([\s\S]*)$/;
const RECORD_FILE = /__rep\d+\.json$/;
const transcriptShape = z.object({ events: z.array(eventRow).default([]), chat: z.array(chatRow).default([]) });

function noteResult(note: string): { ok: boolean; text: string } {
  if (note.startsWith(INFO_PASSED)) return { ok: true, text: note.slice(INFO_PASSED.length) };
  if (note.startsWith(INFO_FAILED)) return { ok: false, text: note.slice(INFO_FAILED.length) };
  const tallied = TALLIED.exec(note);
  return tallied ? { ok: Number(tallied[1]) >= Number(tallied[2]), text: tallied[3] ?? '' } : { ok: false, text: note };
}

const names = (text: string, name: string) => text === name || text.startsWith(`${name}: `) || text.startsWith(`${name} (`);

function storedOutcome(check: Check, notes: string[]): Outcome | null {
  const found = notes.map(noteResult).find((one) => names(one.text, check.name));
  return found ? { check, ok: found.ok, said: found.text } : null;
}

function regraded(file: string, checks: Check[]): void {
  const record = readRecord(file);
  if (!record || record.outcome === 'infra') return;
  const transcript = `${file}.transcript.json`;
  const calls = existsSync(transcript) ? toolCalls(transcriptShape.parse(JSON.parse(readFileSync(transcript, 'utf8')))) : null;
  const outcomes = checks.flatMap((check) => {
    const outcome = check.kind === 'path' ? (calls ? pathOutcome(check, calls) : null) : storedOutcome(check, record.notes);
    return outcome ? [outcome] : [];
  });
  const grade = scored(outcomes);
  writeFileSync(file, JSON.stringify({ ...record, score: grade.score, notes: grade.notes }, null, 1));
}

function main() {
  const folder = resolve(option('out') ?? '');
  const cases = new Map(readStoredCases(process.env[CASES_FILE] ?? '').map((one) => [one.id, one.checks]));
  for (const name of readdirSync(folder).filter((one) => RECORD_FILE.test(one))) {
    const file = join(folder, name);
    const checks = cases.get(readRecord(file)?.task ?? '');
    if (checks) regraded(file, checks);
  }
}

main();
