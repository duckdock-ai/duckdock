import { homedir } from 'node:os';
import { posix } from 'node:path';
import { baseName, GLOB_MARK, programsAt, systemPath, WILDCARD_ONLY } from './commandFloor.js';
import { opaqueCommand } from './commandKinds.js';
import { callAt, hasSubstitution, homeExpanded, scriptsOf, siteOf, strippedCall, walk, type Call, type Site } from './shellCalls.js';
import { MAX_SHELL_NESTING } from '../platform/shellWords.js';

export const TARGET_CLASSES = ['system', 'home', 'outside', 'secret', 'remote', 'socket'] as const;
export type TargetClass = (typeof TARGET_CLASSES)[number];
export interface CommandMatch {
  programs: string[];
  words?: string[][];
  exact?: boolean;
  noOperands?: boolean;
  printsLines?: boolean;
  flags?: string[];
  values?: string[];
  without?: string[];
  globalWithout?: string[];
  settings?: string[];
  target?: TargetClass;
  text?: string[];
  textWithout?: string[];
  pipedTo?: string[];
}
export type CommandMatcher = string | CommandMatch;
export interface Place { folder: string }
export const NO_PLACE: Place = { folder: '' };

const ANY_REST = '*';
const WORD_GAP = ' ';
const SHORT_FLAG = /^-[A-Za-z0-9]$/;
const LINE_PRINT = /^\d+(,\d+)?p$/;
const LONG_FLAG = '--';
const VALUE_SEPARATOR = '=';
const GLOB_STAR = /\*/g;
const GLOB_ONE = /\?/g;
const REGEX_SPECIAL = /[.+^${}()|[\]\\]/g;
const SPACES = /\s+/g;
const PARENT = '..';
const SECRET_NAME = /^\.env(\.[\w.-]+)?$/;
const SECRET_EXAMPLE = /\.(example|sample|template|dist)$/;
const SECRET_PLACE = /(^|\/)(\.ssh|\.aws|\.gnupg|\.kube)\/|(^|\/)(\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_rsa|id_ed25519|id_ecdsa)$|(^|\/)\.docker\/config\.json$|(^|\/)\.config\/gh\/hosts\.yml$/;
const REMOTE_PLACE = /^([^/@:\s]+@)?[^/:\s]+:|^[a-z][a-z0-9+.-]*:\/\//i;
const SOCKET_PATH = /^\/dev\/(tcp|udp)\//;
const RELATIVE_START = /^\.\//;
const RUNTIME_EXPANSION = /^[~=]|\$[\w{]/;
const DRIVE_START = /^[A-Za-z]:/;
const BACKSLASH = /\\/g;

const wordPattern = (pattern: string) => new RegExp(`^${pattern.replace(REGEX_SPECIAL, '\\$&').replace(GLOB_STAR, '.*').replace(GLOB_ONE, '.')}$`, 's');
const fits = (pattern: string, word: string) => pattern === word || (GLOB_MARK.test(pattern) && wordPattern(pattern).test(word));
const fitsLoosely = (pattern: string, word: string) => fits(pattern, word) || (GLOB_MARK.test(word) && !WILDCARD_ONLY.test(word) && new Bun.Glob(word).match(pattern));
type Fit = typeof fits;

const homeFolder = (path: string) => path === homedir() || path.startsWith(`${homedir()}/`);
export function outsideOf(word: string, folder: string): boolean {
  const plain = word.replace(BACKSLASH, '/');
  const path = homeExpanded(plain);
  if (RUNTIME_EXPANSION.test(path) || DRIVE_START.test(path)) return true;
  if (folder) { const whole = posix.resolve(folder, path); return whole !== folder && !whole.startsWith(`${folder}/`); }
  return path.startsWith('/') || path === PARENT || path.startsWith(`${PARENT}/`) || path !== posix.normalize(plain);
}
const isSecret = (word: string) => { const path = homeExpanded(word); return (SECRET_NAME.test(baseName(path)) && !SECRET_EXAMPLE.test(path)) || SECRET_PLACE.test(path); };
const TARGETS: Record<TargetClass, (word: string, folder: string) => boolean> = {
  system: (word) => systemPath(word),
  home: (word) => homeFolder(homeExpanded(word)),
  outside: outsideOf,
  secret: (word) => isSecret(word),
  remote: (word) => REMOTE_PLACE.test(word),
  socket: (word) => SOCKET_PATH.test(word),
};

const SHORT_LETTERS = /^-([A-Za-z]+)/;
const inShortRun = (arg: string, flag: string) => !arg.startsWith(LONG_FLAG) && (SHORT_LETTERS.exec(arg)?.[1] ?? '').includes(flag.slice(1));
const hasFlag = (args: string[], flag: string) => args.some((arg) => arg === flag || (flag.startsWith(LONG_FLAG) && arg.startsWith(`${flag}${VALUE_SEPARATOR}`)) || (SHORT_FLAG.test(flag) && inShortRun(arg, flag)));
function flagValues(args: string[], flags: string[]): string[] {
  return args.flatMap((arg, at) => flags.flatMap((flag) => {
    if (arg === flag) return [args[at + 1] ?? ''];
    if (arg.startsWith(`${flag}${VALUE_SEPARATOR}`)) return [arg.slice(flag.length + 1)];
    return SHORT_FLAG.test(flag) && arg.startsWith(flag) && arg.length > flag.length ? [arg.slice(flag.length)] : [];
  }));
}
const said = (word: string) => word.toLowerCase().replace(SPACES, WORD_GAP);
const textFits = (match: CommandMatch, word: string) => (match.text ?? []).some((phrase) => said(word).includes(said(phrase))) && !(match.textWithout ?? []).some((phrase) => said(word).includes(said(phrase)));

function wordsFit(match: CommandMatch, args: string[], fit: Fit): boolean {
  const slots = match.words ?? [];
  if (!slots.every((slot, at) => args[at] !== undefined && slot.some((one) => fit(one, args[at] ?? '')))) return false;
  if (match.exact && args.length !== slots.length) return false;
  if (match.printsLines && !LINE_PRINT.test(args[slots.length] ?? '')) return false;
  return !match.noOperands || args.slice(slots.length).every((word) => word.startsWith('-'));
}

function optionsFit(match: CommandMatch, args: string[], fit: Fit): boolean {
  if (match.values) return flagValues(args, match.flags ?? []).some((value) => (match.values ?? []).some((one) => fit(one, value)));
  if (match.flags && !match.flags.some((flag) => hasFlag(args, flag))) return false;
  return !(match.without ?? []).some((flag) => hasFlag(args, flag));
}
const callFits = (match: CommandMatch, call: Call) =>
  !(match.globalWithout ?? []).some((flag) => hasFlag(call.options, flag)) && (!match.settings || call.settings.every((name) => match.settings?.includes(name)));

export function siteMatches(match: CommandMatch, site: Site, place: Place, loose: boolean): boolean {
  const fit = loose ? fitsLoosely : fits;
  const { program, args } = site.call;
  if (!match.programs.some((one) => fit(one, program))) return false;
  if (!wordsFit(match, args, fit) || !optionsFit(match, args, fit) || !callFits(match, site.call)) return false;
  const target = match.target;
  if (target && !site.operands.some((word) => TARGETS[target](word, place.folder))) return false;
  if (match.text && ![...args, ...site.fed].some((word) => textFits(match, word))) return false;
  return !match.pipedTo || match.pipedTo.includes(site.pipedInto ?? '');
}

function matchesAt(match: CommandMatch, command: string, place: Place, depth: number): boolean {
  const walked = walk(command);
  if (!walked || depth >= MAX_SHELL_NESTING) return true;
  for (const one of walked.walked) {
    for (const at of programsAt(one.piece.argv)) {
      const call = callAt(one.piece.argv, at);
      if (siteMatches(match, siteOf(one, call), place, true)) return true;
      if (call.scripts.some((script) => matchesAt(match, script, place, depth + 1))) return true;
    }
    if (scriptsOf(one.piece.argv).some((script) => matchesAt(match, script, place, depth + 1))) return true;
  }
  return false;
}

export const commandMatches = (match: CommandMatch, command: string, place: Place): boolean => matchesAt(match, command, place, 0);

export function matchOfPattern(pattern: string): CommandMatch {
  const [program = '', ...rest] = pattern.split(WORD_GAP).filter(Boolean);
  const open = rest.at(-1) === ANY_REST;
  const words = (open ? rest.slice(0, -1) : rest).map((word) => [word]);
  return { programs: [program], ...(words.length ? { words } : {}), ...(open ? {} : { exact: true }) };
}
const matchOf = (matcher: CommandMatcher): CommandMatch => (typeof matcher === 'string' ? matchOfPattern(matcher) : matcher);

function allowedAt(matches: CommandMatch[], command: string, place: Place, depth: number): boolean {
  const walked = walk(command);
  if (!walked || depth >= MAX_SHELL_NESTING) return false;
  const allowed = (script: string) => allowedAt(matches, script, place, depth + 1);
  for (const one of walked.walked) {
    const argv = one.piece.argv;
    if (one.piece.unknown || !argv.filter(hasSubstitution).every(allowed)) return false;
    const stripped = strippedCall(argv);
    if (stripped.kind === 'hidden') return false;
    const scripts = stripped.kind === 'carrier' ? stripped.scripts : stripped.call.scripts;
    if (!scripts.every(allowed)) return false;
    if (stripped.kind === 'call' && !scripts.length && !matches.some((match) => siteMatches(match, siteOf(one, stripped.call), place, false))) return false;
  }
  return true;
}

export const commandAllowedBy = (matchers: CommandMatcher[], command: string, place: Place): boolean => !opaqueCommand(command) && allowedAt(matchers.map(matchOf), command, place, 0);
export const commandTouchedBy = (matchers: CommandMatcher[], command: string, place: Place): boolean => matchers.some((matcher) => commandMatches(matchOf(matcher), command, place));

const relative = (path: string) => path.replace(RELATIVE_START, '');
export const pathPatternMatches = (pattern: string, path: string): boolean => pattern === relative(path) || new Bun.Glob(pattern).match(relative(path));
export const editMatches = (globs: string[], path: string): boolean => globs.some((glob) => pathPatternMatches(glob, path));
export const toolPatternMatches = (pattern: string, tool: string): boolean => pattern === tool || new Bun.Glob(pattern).match(tool);
