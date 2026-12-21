import { homedir } from 'node:os';
import { posix } from 'node:path';
import { ASSIGNMENT, baseName, codeWords, GLOB_MARK, GIT_DASHED, gitOptionsEnd, nameIn, OPEN_PROGRAM, programsAt, SHELL_ALIAS, SHELL_CODE_FLAG, SHELLS, seenPieces, statementsOf, WRAPPERS, type Seen } from './commandFloor.js';
import { nestedScript } from '../platform/shellWords.js';

export const GIT = 'git';
const EVAL = 'eval';
const STRIPPED = ['env', 'command', 'exec', 'builtin', 'nohup', 'timeout', 'nice', 'ionice', 'stdbuf', 'time', 'setsid', 'caffeinate', 'unbuffer', 'chronic'];
const DURATION = /^\d+(\.\d+)?[smhd]?$/;
const OPERAND_LEAD = /[<>]&?$/;
const OUTPUT_LEAD = />$/;
const HEREDOC_LEAD = /<<-?$/;
const PIPE = '|';
const SUBSTITUTION_WORD = /\$\(|`|<\(/;
const HOME_WORDS = ['~', '$HOME', '${HOME}'];
const QUIET_TARGETS = ['/dev/null', '/dev/stdout', '/dev/stderr'];
const WORD_GAP = ' ';

export interface Call { program: string; args: string[]; scripts: string[]; options: string[]; settings: string[] }
export interface Site { call: Call; operands: string[]; fed: string[]; pipedInto: string | null }

export const readable = (command: string): string => command.normalize('NFKC');
export const isOperand = (piece: Seen): boolean => OPERAND_LEAD.test(piece.lead);
export const writesTo = (piece: Seen): string | null => (OUTPUT_LEAD.test(piece.lead) ? piece.argv[0] ?? null : null);
export const quietTarget = (target: string): boolean => QUIET_TARGETS.includes(target);
export const hasSubstitution = (word: string): boolean => SUBSTITUTION_WORD.test(word);
export const positional = (args: string[]): string[] => args.filter((word) => !word.startsWith('-'));

export function homeExpanded(word: string): string {
  const home = HOME_WORDS.find((one) => word === one || word.startsWith(`${one}/`));
  return posix.normalize(home ? homedir() + word.slice(home.length) : word);
}

function gitWords(rest: string[]): Pick<Call, 'args' | 'scripts' | 'options'> {
  const { at, aliases } = gitOptionsEnd(rest, 0);
  const options = rest.slice(0, at);
  const value = aliases.get(rest[at] ?? '');
  if (value === undefined) return { args: rest.slice(at), scripts: [], options };
  if (value.startsWith(SHELL_ALIAS)) return { args: [], scripts: [value.slice(SHELL_ALIAS.length)], options };
  return { args: [...value.trim().split(/\s+/), ...rest.slice(at + 1)], scripts: [], options };
}

const SETTING_MARK = '=';
const settingName = (word: string): string => word.slice(0, word.indexOf(SETTING_MARK));
export function callAt(argv: string[], at: number): Call {
  const word = argv[at] ?? '';
  const rest = argv.slice(at + 1);
  const settings = argv.slice(0, at).filter((one) => ASSIGNMENT.test(one)).map(settingName);
  const dashed = GIT_DASHED.exec(baseName(word))?.[1];
  if (dashed) return { program: GIT, settings, ...gitWords([dashed, ...rest]) };
  if (nameIn(word, [GIT])) return { program: GIT, settings, ...gitWords(rest) };
  return { program: baseName(word), args: rest, scripts: [], options: [], settings };
}

export const scriptsOf = (argv: string[]): string[] => [...new Set([...argv.filter(nestedScript), ...codeWords(argv)])];

const wrapperOption = (word: string | undefined): boolean => word !== undefined && (word.startsWith('-') || ASSIGNMENT.test(word) || DURATION.test(word));
export type Stripped = { kind: 'call'; call: Call } | { kind: 'carrier'; scripts: string[] } | { kind: 'hidden' };
export function strippedCall(argv: string[]): Stripped {
  let at = 0;
  while (at < argv.length) {
    const word = argv[at] ?? '';
    if (ASSIGNMENT.test(word)) { at += 1; continue; }
    if (!STRIPPED.includes(baseName(word))) break;
    at += 1;
    while (wrapperOption(argv[at])) at += 1;
  }
  const word = argv[at];
  if (word === undefined || GLOB_MARK.test(baseName(word))) return { kind: 'hidden' };
  const rest = argv.slice(at + 1);
  if (nameIn(word, [EVAL]) || (nameIn(word, SHELLS) && rest.some((one) => SHELL_CODE_FLAG.test(one)))) return { kind: 'carrier', scripts: codeWords(argv.slice(at)) };
  if (nameIn(word, WRAPPERS) || rest.some((one) => OPEN_PROGRAM.has(one))) return { kind: 'hidden' };
  return { kind: 'call', call: callAt(argv, at) };
}

function heredocBodies(pieces: Seen[]): Map<Seen, string[]> {
  const bodies = new Map<Seen, string[]>();
  let owner: Seen | null = null;
  for (const [index, piece] of pieces.entries()) {
    if (!isOperand(piece)) { owner = piece; continue; }
    if (!HEREDOC_LEAD.test(piece.lead) || !owner) continue;
    const end = piece.argv[0] ?? '';
    const after = pieces.slice(index + 1);
    const stop = after.findIndex((one) => one.argv.join(WORD_GAP) === end);
    bodies.set(owner, (stop < 0 ? after : after.slice(0, stop)).map((one) => one.argv.join(WORD_GAP)));
  }
  return bodies;
}

export interface Walked { piece: Seen; fed: string[]; operands: string[]; pipedInto: string | null }
function walkedOf(statement: Seen[], index: number, bodies: Map<Seen, string[]>): Walked | null {
  const piece = statement[index];
  if (!piece || isOperand(piece)) return null;
  const following = statement.slice(index + 1);
  const firstProgram = following.findIndex((one) => !isOperand(one));
  const redirects = (firstProgram < 0 ? following : following.slice(0, firstProgram)).map((one) => one.argv[0] ?? '');
  const next = firstProgram < 0 ? undefined : following[firstProgram];
  const piped = next?.lead.includes(PIPE) ? next.argv[programsAt(next.argv)[0] ?? 0] : undefined;
  const fed = [...(piece.lead.includes(PIPE) ? statement.slice(0, index).flatMap((one) => one.argv) : []), ...(bodies.get(piece) ?? [])];
  return { piece, fed, operands: redirects, pipedInto: piped ? baseName(piped) : null };
}

export function walk(command: string): { walked: Walked[]; pieces: Seen[] } | null {
  const pieces = seenPieces(readable(command));
  if (!pieces) return null;
  const bodies = heredocBodies(pieces);
  const walked = statementsOf(pieces).flatMap((statement) => statement.flatMap((_, index) => walkedOf(statement, index, bodies) ?? []));
  return { walked, pieces };
}

export const siteOf = (walked: Walked, call: Call): Site => ({ call, operands: [...positional(call.args), ...walked.operands], fed: walked.fed, pipedInto: walked.pipedInto });
