import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { option } from './lib/args.js';
import { checkGrader } from './lib/graderCheck.js';
import { cellRoot } from './lib/places.js';
import { loadSuite } from './suite.js';

async function main() {
  const root = mkdtempSync(join(cellRoot(), 'graders-'));
  let wrong = 0;
  try {
    for (const task of await loadSuite(option('suite'))) {
      const { bare, solved, ok } = await checkGrader(task, root);
      if (!ok) wrong += 1;
      console.log(`${ok ? 'ok  ' : 'BAD '} ${task.id}: untouched ${bare.score}, reference ${solved.score}`);
      if (!ok) for (const note of [...bare.notes.map((n) => `untouched ${n}`), ...solved.notes.map((n) => `reference ${n}`)]) console.log(`       ${note}`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  process.exit(wrong ? 1 : 0);
}

await main();
