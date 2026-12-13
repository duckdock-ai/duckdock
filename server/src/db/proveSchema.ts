import { Database } from 'bun:sqlite';
import { appliedMigrations, migrate } from './migrate.js';
import { MIGRATIONS } from './migrations.gen.js';

const whole = new Database(':memory:');
migrate(whole, () => undefined);
const stepwise = new Database(':memory:');
MIGRATIONS.forEach((_, at) => migrate(stepwise, () => undefined, MIGRATIONS.slice(0, at + 1)));
const shape = (db: Database) => JSON.stringify(db.prepare("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name").all());
const reached = appliedMigrations(whole).length === MIGRATIONS.length && appliedMigrations(stepwise).length === MIGRATIONS.length;
if (!reached || shape(whole) !== shape(stepwise)) {
  console.error(`schema: a new database and one updated migration by migration do not end the same (${appliedMigrations(whole).length} and ${appliedMigrations(stepwise).length} of ${MIGRATIONS.length})`);
  process.exit(1);
}
console.log(`schema: ok (${MIGRATIONS.length} migrations)`);
