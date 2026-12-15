import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { referenceMentions, scannedFile } from './reference-names.js';
import { CORE_STEP_TYPES } from '../server/src/plugins/core/coreStepTypes.js';
import { skillDrift } from './duckdock-skill.js';
import { processSpecDrift } from './process-spec.js';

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


const SITE_DOCS = 'website/docs';
const DICTIONARIES: { file: string; start: RegExp }[] = [{ file: 'web/src/platform/i18n.tsx', start: /^const en\b/ }, { file: 'server/src/platform/i18n.ts', start: /^const en\b/ }, { file: 'desktop/src/app/texts.ts', start: /^const en\b/ }];
const OPERATOR_TOOLS = 'server/src/chat/operator.ts';
const OPERATOR_TOOL = /\{ name: '([a-z]+)[a-z_]*'/g;
const SOURCES = ['server/src', 'web/src', 'web/vite.config.ts', 'desktop/src', 'cli/src', 'scripts', 'install.sh', 'website/docusaurus.config.ts'];
const CODE_FILE = /\.(ts|tsx|mjs|sh)$/;
const LABEL = /<Label>([\s\S]*?)<\/Label>/g;
const SETTING = /<Setting>([\s\S]*?)<\/Setting>/g;
const LABEL_STEP = /\s+[›→]\s+/;
const QUOTED = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
const PLACEHOLDER = /\$\{[^}]*\}/g;
const COMMAND_NAME = /name: '([a-z_]+(?:\.[a-z_]+)+)'/g;
const COMMAND_TOKEN = /^([a-z_]+)(?:\.[a-z_]+)+$/;
const FILE_NAME = /\.(json|md|mdx|ts|tsx|js|mjs|yml|yaml|toml|sh|txt|lock)$/;
const ENV_TOKEN = /^DUCKDOCK_[A-Z_]+$/;
const CLI_TOKEN = /^duckdock ([a-z][\w-]*)/;
const CLI_NAME = /\.command\('([a-z][a-z-]*)/g;
const SETTING_KEY = /\{ key: (MODEL_ROLES\.\w+\.\w+|[A-Z_]+|'[a-z_]+')/g;
const WORD = /\p{L}{3,}/u;
const CODE_SPAN = /`([^`\n]+)`/g;
const CONFIG_PAGE = 'website/docs/reference/configuration.md';
const SETTINGS_TABLE = '<!-- settings -->';
const SETTING_ROW = /^\|\s*<Setting>([\w]+)<\/Setting>\s*\|/;

const filesUnder = (path: string): string[] => {
  const full = join(ROOT, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(ROOT, join(entry.parentPath, entry.name)));
};
const sourceText = SOURCES.flatMap(filesUnder).filter((file) => CODE_FILE.test(file)).map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n');
const normal = (text: string): string => text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/(…|\.\.\.|:)$/, '').trim().toLowerCase();
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function dictionaryTexts(): { exact: Set<string>; patterns: RegExp[] } {
  const exact = new Set<string>();
  const patterns: RegExp[] = [];
  for (const { file, start } of DICTIONARIES.filter(({ file }) => existsSync(join(ROOT, file)))) {
    const lines = readFileSync(join(ROOT, file), 'utf8').split('\n');
    const from = lines.findIndex((line) => start.test(line));
    if (from < 0) continue;
    const to = lines.findIndex((line, i) => i > from && line === '};');
    for (const [, single, double, template] of lines.slice(from, to < 0 ? undefined : to).join('\n').matchAll(QUOTED)) {
      const text = (single ?? double ?? template ?? '').replace(/\\(['"`])/g, '$1');
      if (template === undefined || !template.includes('${')) { exact.add(normal(text)); continue; }
      const parts = normal(template).split(PLACEHOLDER);
      if (parts.some((part) => WORD.test(part))) patterns.push(new RegExp(`^${parts.map(escaped).join('.+')}$`));
    }
  }
  return { exact, patterns };
}

const matches = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].flatMap(([, value]) => (value ? [value] : []));

function settingKeys(): Set<string> {
  const config = readFileSync(join(ROOT, 'server/src/settings/config.ts'), 'utf8');
  const shared = ['server/src/platform/theme.shared.ts', 'server/src/platform/effort.shared.ts', 'server/src/settings/config.ts'].map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n');
  const constants = new Map([...shared.matchAll(/^(?:export )?const ([A-Z_]+) = '([a-z_]+)'/gm)].map(([, name, value]) => [name ?? '', value ?? '']));
  for (const [, role, connection] of config.matchAll(/(\w+): \{ model: (?:[A-Z_]+|'[a-z_]+'), connection: '([a-z_]+)' \}/g)) constants.set(`MODEL_ROLES.${role}.connection`, connection ?? '');
  return new Set(matches(config, SETTING_KEY).flatMap((token) => { const key = token.startsWith("'") ? token.slice(1, -1) : constants.get(token); return key ? [key] : []; }));
}

interface Facts { known: (label: string) => boolean; commands: Set<string>; areas: Set<string>; settings: Set<string>; cli: Set<string> }

function facts(): Facts {
  const texts = dictionaryTexts();
  const commands = new Set(matches(sourceText, COMMAND_NAME));
  return {
    known: (label) => texts.exact.has(normal(label)) || texts.patterns.some((pattern) => pattern.test(normal(label))),
    commands,
    areas: new Set([...commands].map((name) => name.split('.')[0] ?? name)),
    settings: settingKeys(),
    cli: new Set([...filesUnder('cli/src').flatMap((file) => matches(readFileSync(join(ROOT, file), 'utf8'), CLI_NAME)), ...matches(readFileSync(join(ROOT, OPERATOR_TOOLS), 'utf8'), OPERATOR_TOOL)]),
  };
}

function nameDrift(page: string, token: string, known: Facts): string[] {
  const area = COMMAND_TOKEN.exec(token)?.[1];
  if (area && known.areas.has(area) && !FILE_NAME.test(token) && !known.commands.has(token) && !sourceText.includes(`'${token}'`)) return [`${page} names the command ${token}, which no server command defines`];
  if (ENV_TOKEN.test(token) && !new RegExp(`\\b${token}\\b`).test(sourceText)) return [`${page} names ${token}, which no code reads`];
  const sub = CLI_TOKEN.exec(token)?.[1];
  if (sub && !known.cli.has(sub)) return [`${page} names the command line duckdock ${sub}, which the CLI does not have`];
  return [];
}

function pageDrift(page: string, known: Facts): string[] {
  const text = readFileSync(join(ROOT, page), 'utf8');
  return [
    ...matches(text, LABEL).flatMap((label) => label.split(LABEL_STEP)).filter((part) => !known.known(part)).map((part) => `${page} quotes the label "${part}", which is not in the English dictionary of the interface`),
    ...matches(text, SETTING).filter((key) => !known.settings.has(key)).map((key) => `${page} names the setting ${key}, which server/src/settings/config.ts does not define`),
    ...matches(text, CODE_SPAN).flatMap((token) => nameDrift(page, token, known)),
  ];
}

function siteDrift(): string[] {
  const known = facts();
  const pages = filesUnder(SITE_DOCS).filter((file) => /\.mdx?$/.test(file));
  const missing = DICTIONARIES.filter(({ file }) => !existsSync(join(ROOT, file))).map(({ file }) => `the docs check reads the dictionary ${file}, which does not exist`);
  return [...missing, ...pages.flatMap((page) => pageDrift(page, known)), ...settingsTableDrift(known.settings)];
}

function settingsTableDrift(settings: Set<string>): string[] {
  if (!existsSync(join(ROOT, CONFIG_PAGE))) return [];
  const lines = readFileSync(join(ROOT, CONFIG_PAGE), 'utf8').split('\n');
  const start = lines.indexOf(SETTINGS_TABLE);
  if (start < 0) return [`${CONFIG_PAGE} has no ${SETTINGS_TABLE} table`];
  const listed = lines.slice(start + 1).filter((line, i, rest) => rest.slice(0, i + 1).every((row) => row.startsWith('|'))).flatMap((line) => { const key = SETTING_ROW.exec(line)?.[1]; return key ? [key] : []; });
  return [...settings].filter((key) => !listed.includes(key)).map((key) => `${CONFIG_PAGE} does not list the setting ${key}`);
}

const STEP_PAGE = 'website/docs/concepts/step-types.md';
const STEP_HEADING = /^### `([\w.-]+)`/;
const FIRST_CELL = /^\|([^|]*)\|/;

function stepSections(): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of readFileSync(join(ROOT, STEP_PAGE), 'utf8').split('\n')) {
    const id = STEP_HEADING.exec(line)?.[1];
    if (id) { current = []; sections.set(id, current); } else if (line.startsWith('## ')) current = null;
    else current?.push(line);
  }
  return sections;
}

function stepTypesDrift(): string[] {
  const sections = stepSections();
  const declared = CORE_STEP_TYPES.map((type) => type.id);
  return [
    ...CORE_STEP_TYPES.flatMap((type) => {
      const settings = type.settings ?? [];
      const rows = (sections.get(type.id) ?? []).flatMap((line) => matches(FIRST_CELL.exec(line)?.[1] ?? '', CODE_SPAN));
      return [
        ...(type.does ? [] : [`the step type ${type.id} has no does: say what it does in its declaration`]),
        ...settings.filter((setting) => !setting.does).map((setting) => `the setting ${setting.id} of the step type ${type.id} has no does: say what it is in its declaration`),
        ...(sections.has(type.id) ? settings.filter((setting) => !rows.includes(setting.id)).map((setting) => `${STEP_PAGE} does not describe the setting ${setting.id} of the step type ${type.id}`) : [`${STEP_PAGE} has no section for the step type ${type.id}`]),
      ];
    }),
    ...[...sections.keys()].filter((id) => !declared.includes(id)).map((id) => `${STEP_PAGE} describes the step type ${id}, which no declaration has`),
  ];
}

function referenceNames(): string[] {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((path) => path && scannedFile(path) && existsSync(join(ROOT, path)));
  return tracked.flatMap((path) => referenceMentions(readFileSync(join(ROOT, path), 'utf8')).map(({ line, name }) => `${path}:${line} names "${name}"; say what DuckDock does in its own words`));
}

const found = [...GUIDES.flatMap(missingPaths), ...areaDrift(), ...layerDrift(), ...referenceNames(), ...siteDrift(), ...stepTypesDrift(), ...skillDrift(), ...processSpecDrift()];
for (const line of found) console.error(`  ${line}`);
if (found.length) { console.error(`\ndocs: ${found.length} findings. Change the guides, the docs site, the step types or the lint layers in the same change as the code, then run bun run skill and bun run spec.`); process.exit(1); }
console.log('docs: ok');
