import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Command } from 'commander';
import { COMMAND, root, say } from '../lib/env.js';
import { Expected, hint, printJson, wantsJson } from '../lib/output.js';

const launcher = join(root, 'cli', 'bin', `${COMMAND}.mjs`);
const bunBin = () => join(process.env.BUN_INSTALL ?? join(homedir(), '.bun'), 'bin');
const linkedTo = (file: string) => { try { return lstatSync(file).isSymbolicLink() ? readlinkSync(file) : ''; } catch { return null; } };
const onPath = (folder: string) => (process.env.PATH ?? '').split(delimiter).includes(folder);

interface Options { dir?: string; remove?: boolean; json?: boolean }

function remove(file: string, json: boolean) {
  const now = linkedTo(file);
  if (now === null) { if (json) printJson({ ok: true, result: 'absent', file }); else console.log(`There is no ${file}.`); return; }
  if (now !== launcher) throw new Expected(`${file} is not the link DuckDock made: it is left alone.`);
  unlinkSync(file);
  if (json) printJson({ ok: true, result: 'removed', file }); else console.log(`Removed ${file}.`);
}

function make(folder: string, file: string, json: boolean) {
  const now = linkedTo(file);
  if (now !== null && now !== launcher) throw new Expected(`${file} already exists and is not the link to this checkout.`, [`remove it yourself, or choose another folder: ${say('link --dir <folder>')}`]);
  if (now === null) { mkdirSync(folder, { recursive: true }); symlinkSync(launcher, file); }
  const reachable = onPath(folder);
  if (json) { printJson({ ok: true, result: now === null ? 'linked' : 'already', file, target: launcher, on_path: reachable }); return; }
  console.log(now === null ? `Linked ${file} to this checkout.` : `${file} already points to this checkout.`);
  if (reachable) hint('Next', `${COMMAND} status`);
  else hint('Next', `add ${folder} to PATH, then run ${COMMAND} status`);
}

export function registerLink(program: Command) {
  program.command('link').description(`Put the ${COMMAND} command on PATH: a link from Bun's folder of programs to this checkout`)
    .option('--dir <folder>', "Folder to put the link in (default: Bun's folder of programs)").option('--remove', 'Take the link away').option('--json', 'Print JSON')
    .action((opts: Options) => {
      if (!existsSync(launcher)) throw new Expected(`The launcher is missing: ${launcher}`);
      const folder = opts.dir ?? bunBin();
      const file = join(folder, COMMAND);
      if (opts.remove) remove(file, wantsJson(opts)); else make(folder, file, wantsJson(opts));
    });
}
