import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { option } from './lib/args.js';
import { checkGrader, type GraderCheck } from './lib/graderCheck.js';
import { cellRoot } from './lib/places.js';
import { loadSuite } from './suite.js';

const scores = (check: GraderCheck) => check.solved.map((grade) => grade.score).join(', ') || 'none';

async function main() {
  const root = mkdtempSync(join(cellRoot(), 'graders-'));
  const out = option('out');
  const checked: (GraderCheck & { id: string })[] = [];
  try {
    for (const task of await loadSuite(option('suite'))) {
      const check = await checkGrader(task, root, Number(option('reference-runs') ?? 1));
      checked.push({ id: task.id, ...check });
      console.log(`${check.ok ? 'ok  ' : 'BAD '} ${task.id}: untouched ${check.bare.score}, reference ${scores(check)}`);
      if (!check.ok) for (const note of [...check.bare.notes.map((n) => `untouched ${n}`), ...check.solved.flatMap((grade) => grade.notes.map((n) => `reference ${n}`))]) console.log(`       ${note}`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  if (out) writeFileSync(resolve(out), JSON.stringify(checked));
  process.exit(checked.some((check) => !check.ok) ? 1 : 0);
}

await main();
