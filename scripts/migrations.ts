import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SERVER = resolve(import.meta.dirname, '../server');
const DIR = join(SERVER, 'src/db/migrations');
const SNAPSHOT = join(SERVER, 'drizzle/snapshot.json');
const REGISTRY = join(SERVER, 'src/db/migrations.gen.ts');
const BASELINE = 'baseline';
const NOTHING_CHANGED = /No schema changes/i;
const MIGRATION_FILE = /^\d{14}_[a-z0-9_]+\.ts$/;
const check = process.argv.includes('--check');
const name = process.argv.find((arg) => arg.startsWith('--name='))?.slice('--name='.length) ?? 'change';

function drizzle(out: string): { id: string; sql: string; snapshot: string }[] {
  if (existsSync(SNAPSHOT)) {
    mkdirSync(join(out, BASELINE), { recursive: true });
    cpSync(SNAPSHOT, join(out, BASELINE, 'snapshot.json'));
  }
  const ran = Bun.spawnSync(['bunx', 'drizzle-kit', 'generate', '--name', name], { cwd: SERVER, env: { ...process.env, DRIZZLE_OUT: relative(SERVER, out) }, stdout: 'pipe', stderr: 'pipe' });
  const said = `${ran.stdout.toString()}${ran.stderr.toString()}`;
  const made = readdirSync(out).filter((folder) => folder !== BASELINE && existsSync(join(out, folder, 'migration.sql'))).sort();
  if (ran.exitCode !== 0 || (!made.length && !NOTHING_CHANGED.test(said))) throw new Error(`drizzle-kit generate failed:\n${said}`);
  return made.map((id) => ({ id, sql: readFileSync(join(out, id, 'migration.sql'), 'utf8'), snapshot: join(out, id, 'snapshot.json') }));
}

const statementsOf = (sql: string) => sql.split('--> statement-breakpoint').map((one) => one.trim()).filter(Boolean);
const render = (id: string, statements: string[]) => `import type { Migration } from '../migrate.js';\n\nexport const migration: Migration = {\n  id: '${id}',\n  statements: [\n${statements.map((one) => `    ${JSON.stringify(one)},`).join('\n')}\n  ],\n};\n`;
const files = () => readdirSync(DIR).filter((file) => MIGRATION_FILE.test(file)).sort();
const registry = () => {
  const list = files();
  const imports = list.map((file, i) => `import { migration as m${i} } from './migrations/${file.replace(/\.ts$/, '.js')}';`).join('\n');
  return `import type { Migration } from './migrate.js';\n${imports}\n\nexport const MIGRATIONS: Migration[] = [${list.map((_, i) => `m${i}`).join(', ')}];\n`;
};

const out = mkdtempSync(join(SERVER, '.migrations-'));
try {
  const made = drizzle(out);
  if (check) {
    if (made.length) { console.error('migrations: the schema changed without a migration. Run bun run migrations --name=<what changed>.'); process.exit(1); }
    if (!existsSync(REGISTRY) || readFileSync(REGISTRY, 'utf8') !== registry()) { console.error('migrations: migrations.gen.ts does not list the migration files. Run bun run migrations.'); process.exit(1); }
    console.log(`migrations: ok (${files().length})`);
  } else {
    mkdirSync(DIR, { recursive: true });
    for (const migration of made) {
      writeFileSync(join(DIR, `${migration.id}.ts`), render(migration.id, statementsOf(migration.sql)));
      cpSync(migration.snapshot, SNAPSHOT);
      console.log(`migrations: wrote ${migration.id}`);
    }
    writeFileSync(REGISTRY, registry());
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
