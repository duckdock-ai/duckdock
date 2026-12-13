import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Database } from 'bun:sqlite';
import type { Command } from 'commander';
import { home, say } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { Expected, printJson, table, wantsJson } from '../lib/output.js';
import { KIB } from '../lib/units.js';

const DATABASE = 'duckdock.db';
const PARTS = ['files', 'chat-images', 'artifacts', 'secret.key'];
const SUFFIX = '-duckdock-backup.tar.gz';
const archives = () => join(home(), 'backups');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const tar = (args: string[]) => execFileSync('tar', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function snapshot(into: string) {
  const target = join(into, DATABASE);
  if (await answers()) { const { file } = await api<{ file: string }>('/backup', 'POST', {}); cpSync(file, target); return; }
  const source = join(home(), DATABASE);
  if (!existsSync(source)) throw new Expected(`There is no database at ${source}: nothing to back up.`);
  const db = new Database(source, { readonly: true });
  try { db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`); } finally { db.close(); }
}
function intact(file: string): boolean {
  const db = new Database(file, { readonly: true });
  try { const rows = db.prepare('PRAGMA quick_check').all(); return rows.length === 1 && Object.values(rows[0] ?? {})[0] === 'ok'; } finally { db.close(); }
}
function verify(archive: string): { ok: boolean; entries: string[]; dir: string } {
  if (!existsSync(archive)) throw new Expected(`No such archive: ${archive}`, [say('backup list')]);
  const dir = mkdtempSync(join(tmpdir(), 'duckdock-restore-'));
  try { tar(['-xzf', archive, '-C', dir]); } catch { return { ok: false, entries: [], dir }; }
  const entries = readdirSync(dir);
  return { ok: entries.includes(DATABASE) && intact(join(dir, DATABASE)), entries, dir };
}

export function registerBackup(program: Command) {
  const backup = program.command('backup').description('Create, verify and restore backup archives');
  backup.command('create').description('Make an archive of the database and the files that belong to it')
    .option('--output <file>', 'Where to write the archive').option('--verify', 'Check the archive after writing it').option('--json', 'Print JSON')
    .action(async (opts: { output?: string; verify?: boolean; json?: boolean }) => {
      const stage = mkdtempSync(join(tmpdir(), 'duckdock-backup-'));
      try {
        await snapshot(stage);
        for (const part of PARTS.filter((p) => existsSync(join(home(), p)))) cpSync(join(home(), part), join(stage, part), { recursive: true });
        mkdirSync(archives(), { recursive: true });
        const file = resolve(opts.output ?? join(archives(), `${stamp()}${SUFFIX}`));
        tar(['-czf', file, '-C', stage, ...readdirSync(stage)]);
        const checked = opts.verify ? verify(file) : null;
        if (checked) rmSync(checked.dir, { recursive: true, force: true });
        if (checked && !checked.ok) throw new Expected(`The archive was written but does not verify: ${file}`);
        if (wantsJson(opts)) printJson({ ok: true, file, bytes: statSync(file).size, verified: checked !== null });
        else console.log(`${file}${checked ? '   (verified)' : ''}`);
      } finally { rmSync(stage, { recursive: true, force: true }); }
    });
  backup.command('list').description('Archives in the data folder').option('--json', 'Print JSON')
    .action((opts: { json?: boolean }) => {
      const list = existsSync(archives()) ? readdirSync(archives()).filter((f) => f.endsWith(SUFFIX)).sort().reverse().map((f) => ({ file: join(archives(), f), bytes: statSync(join(archives(), f)).size })) : [];
      if (wantsJson(opts)) printJson(list);
      else console.log(list.length ? table(['Archive', 'Size'], list.map((a) => [a.file, `${(a.bytes / KIB).toFixed(0)} KB`])) : `No archives in ${archives()} yet.`);
    });
  backup.command('verify <archive>').description('Check that an archive unpacks and its database is whole').option('--json', 'Print JSON')
    .action((archive: string, opts: { json?: boolean }) => {
      const checked = verify(resolve(archive));
      rmSync(checked.dir, { recursive: true, force: true });
      if (wantsJson(opts)) printJson({ ok: checked.ok, entries: checked.entries }); else console.log(checked.ok ? `ok: ${checked.entries.join(', ')}` : 'The archive is damaged or is not a DuckDock backup.');
      if (!checked.ok) process.exitCode = 1;
    });
  backup.command('restore <archive>').description('Put a DuckDock back to what an archive holds; what is there now is set aside').option('--yes', 'Do not ask')
    .action(async (archive: string, opts: { yes?: boolean }) => {
      if (await answers()) throw new Expected('DuckDock is running: stop it before restoring, so nothing is written over the restored data.', [say('server stop')]);
      if (!opts.yes) throw new Expected(`This replaces the database and files in ${home()}. What is there now is moved aside, not deleted.`, [say(`backup restore ${archive} --yes`)]);
      const checked = verify(resolve(archive));
      try {
        if (!checked.ok) throw new Expected('The archive is damaged or is not a DuckDock backup; nothing was changed.');
        const aside = join(home(), `before-restore-${stamp()}`);
        mkdirSync(aside, { recursive: true });
        for (const name of [DATABASE, `${DATABASE}-wal`, `${DATABASE}-shm`, ...PARTS].filter((n) => existsSync(join(home(), n)))) renameSync(join(home(), name), join(aside, name));
        for (const name of checked.entries) cpSync(join(checked.dir, name), join(home(), name), { recursive: true });
        console.log(`Restored from ${archive}.\nWhat was there before is in ${aside}.`);
      } finally { rmSync(checked.dir, { recursive: true, force: true }); }
    });
}
