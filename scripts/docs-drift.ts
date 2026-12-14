import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { referenceMentions, scannedFile } from './reference-names.js';

const ROOT = resolve(import.meta.dirname, '..');
const STANDARD = 'docs/engineering.md';
const GUIDES = [STANDARD, 'AGENTS.md', 'REVIEW.md', 'CONTRIBUTING.md'];
const NAMED = /`([^`\s]+)`/g;
const PATH = /^[\w.-]+(\/[\w.-]+)+\/?$/;
const AREA_ROW = /^\|\s*`([\w-]+)`\s*\|/;
const TABLES: { title: string; folder: string }[] = [{ title: '**Server areas**', folder: 'server/src' }, { title: '**Interface areas**', folder: 'web/src' }];
const LAYER_RULES: { files: string; above: (area: string) => boolean }[] = [
  { files: 'server/src/platform/**', above: (area) => area !== 'platform' },
  { files: 'server/src/db/**', above: (area) => !['platform', 'shapes', 'db'].includes(area) },
];

const text = readFileSync(join(ROOT, STANDARD), 'utf8');
const lines = text.split('\n');
const folders = (folder: string) => readdirSync(join(ROOT, folder), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readdirSync(join(ROOT, folder, entry.name)).length > 0).map((entry) => entry.name).sort();
const difference = (left: string[], right: string[]) => left.filter((name) => !right.includes(name));

function missingPaths(guide: string): string[] {
  const named = new Set([...readFileSync(join(ROOT, guide), 'utf8').matchAll(NAMED)].flatMap(([, token]) => (token && PATH.test(token) ? [token] : [])));
  return [...named].filter((path) => !existsSync(join(ROOT, path))).map((path) => `${guide} names ${path}, which does not exist`);
}

function areasIn(title: string): string[] {
  const start = lines.findIndex((line) => line.startsWith(title));
  if (start < 0) return [];
  const rows = lines.slice(start + 1).findIndex((line, i) => i > 0 && line.trim() !== '' && !line.startsWith('|'));
  const table = lines.slice(start + 1, rows < 0 ? undefined : start + 1 + rows);
  return table.flatMap((line) => { const area = AREA_ROW.exec(line)?.[1]; return area ? [area] : []; }).sort();
}

function areaDrift(): string[] {
  return TABLES.flatMap(({ title, folder }) => {
    const listed = areasIn(title);
    if (!listed.length) return [`${STANDARD} has no ${title} table`];
    const real = folders(folder);
    return [
      ...difference(real, listed).map((area) => `${folder}/${area} is not in the ${title} table of ${STANDARD}`),
      ...difference(listed, real).map((area) => `the ${title} table of ${STANDARD} lists ${area}, which is not a folder of ${folder}`),
    ];
  });
}

interface Override { files: string[]; rules: Record<string, unknown> }
const restrictedGroups = (override: Override | undefined): string[] => {
  const rule = override?.rules['eslint/no-restricted-imports'];
  if (!Array.isArray(rule)) return [];
  const options: unknown = rule[1];
  if (typeof options !== 'object' || options === null || !('patterns' in options) || !Array.isArray(options.patterns)) return [];
  return options.patterns.flatMap((pattern: unknown) => (typeof pattern === 'object' && pattern !== null && 'group' in pattern && Array.isArray(pattern.group) ? pattern.group.filter((group): group is string => typeof group === 'string') : []));
};

function layerDrift(): string[] {
  const config: unknown = JSON.parse(readFileSync(join(ROOT, '.oxlintrc.json'), 'utf8'));
  const overrides: Override[] = typeof config === 'object' && config !== null && 'overrides' in config && Array.isArray(config.overrides) ? config.overrides : [];
  const areas = folders('server/src');
  return LAYER_RULES.flatMap(({ files, above }) => {
    const groups = restrictedGroups(overrides.find((override) => override.files.includes(files)));
    return areas.filter(above).filter((area) => !groups.includes(`../${area}/**`)).map((area) => `.oxlintrc.json does not keep ${files} from importing ${area}`);
  });
}

function referenceNames(): string[] {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((path) => path && scannedFile(path) && existsSync(join(ROOT, path)));
  return tracked.flatMap((path) => referenceMentions(readFileSync(join(ROOT, path), 'utf8')).map(({ line, name }) => `${path}:${line} names "${name}"; say what DuckDock does in its own words`));
}

const found = [...GUIDES.flatMap(missingPaths), ...areaDrift(), ...layerDrift(), ...referenceNames()];
for (const line of found) console.error(`  ${line}`);
if (found.length) { console.error(`\ndocs: ${found.length} findings. Change the guides or the lint layers in the same change as the code.`); process.exit(1); }
console.log('docs: ok');
