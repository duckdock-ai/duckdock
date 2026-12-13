import { z } from 'zod';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { CommandError, define } from '../../platform/command.js';
import { m } from '../../platform/i18n.js';
import { textOf } from '../../platform/jsonish.shared.js';
import { filePath, storedFile } from '../../fields/inputFiles.js';
import { manage } from '../folder.js';
import { findManifest, frontmatter } from './formats.js';
import { materialized, placeholderEntry, staging } from './library.js';

const UPLOADED = 'uploaded';
const SKILL_FILE = 'SKILL.md';
const ARCHIVES = new Set(['.zip', '.plugin', '.skill']);
const MARKDOWN = '.md';
const ARCHIVE_NOISE = new Set(['__MACOSX', '.DS_Store']);
const UNZIP_MS = 60_000;
const NAME = /[^a-z0-9-]+/g;
const run = promisify(execFile);

const nameOf = (text: string) => text.toLowerCase().replace(NAME, '-').replace(/^-+|-+$/g, '');
const skillName = (folder: string, fallback: string) => nameOf(textOf(frontmatter(readFileSync(join(folder, SKILL_FILE), 'utf8')).name) || fallback);

function onlyFolder(folder: string): string {
  const inside = readdirSync(folder).filter((one) => !ARCHIVE_NOISE.has(one));
  const [first] = inside;
  return inside.length === 1 && first && statSync(join(folder, first)).isDirectory() && !existsSync(join(folder, SKILL_FILE)) ? onlyFolder(join(folder, first)) : folder;
}

async function unpacked(source: string, name: string, staged: string): Promise<string> {
  const into = join(staged, 'unpacked');
  mkdirSync(into, { recursive: true });
  if (extname(name).toLowerCase() === MARKDOWN) {
    writeFileSync(join(into, SKILL_FILE), readFileSync(source));
    return into;
  }
  await run('unzip', ['-q', '-o', source, '-d', into], { timeout: UNZIP_MS }).catch((e: Error) => { throw new CommandError('invalid', m().standardUnzipFailed(name, e.message)); });
  return onlyFolder(into);
}

function asPlugin(root: string, staged: string, fallback: string): { folder: string; name: string } {
  if (existsSync(join(root, SKILL_FILE))) {
    const name = skillName(root, fallback);
    const folder = join(staged, 'plugin');
    mkdirSync(join(folder, 'skills'), { recursive: true });
    renameSync(root, join(folder, 'skills', name));
    return { folder, name };
  }
  const found = findManifest(root);
  if (found.dialect === 'bare' && !existsSync(join(root, 'skills'))) throw new CommandError('invalid', m().standardNotAPlugin(fallback));
  return { folder: root, name: nameOf(textOf(found.manifest?.name) || fallback) };
}

export const standardUpload = define({
  name: 'standard.upload',
  effect: 'write',
  lead: 'ask',
  description: 'Install a plugin or a skill from a file uploaded to the project (POST /api/projects/:id/files): a .zip or .plugin archive of a plugin folder, a .skill or .zip archive of a skill folder, or a SKILL.md. It joins the library under the "uploaded" marketplace and stays off until turned on.',
  input: z.object({ project_id: z.string().min(1), file: z.string().min(1) }),
  run: async ({ project_id, file }, actor) => {
    manage(actor);
    const kept = storedFile(project_id, file);
    if (!kept) throw new CommandError('not_found', m().fileMissing(file));
    const extension = extname(kept.name).toLowerCase();
    if (!ARCHIVES.has(extension) && extension !== MARKDOWN) throw new CommandError('invalid', m().standardNotAPlugin(kept.name));
    const staged = staging();
    try {
      const fallback = nameOf(basename(kept.name, extension)) || UPLOADED;
      const root = await unpacked(filePath(project_id, file), kept.name, staged);
      const plugin = asPlugin(root, staged, fallback);
      return materialized(plugin.folder, { ...placeholderEntry({ name: plugin.name, version: '' }) }, UPLOADED, '');
    } finally { rmSync(staged, { recursive: true, force: true }); }
  },
});
