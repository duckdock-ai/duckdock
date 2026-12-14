import { baseName, codeWords, interpreterIn, nameIn, programsAt, seenPieces, SHELL_CODE_FLAG, SHELLS, type Seen } from './commandFloor.js';
import { callAt, hasSubstitution, isOperand, positional, readable, strippedCall } from './shellCalls.js';
import { MAX_SHELL_NESTING, PROGRAM_OUTPUT } from '../platform/shellWords.js';

const SCRIPT_FILE = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|tsx|jsx|rb|pl|php|lua|ps1)$/;
const RELATIVE_PROGRAM = /^\.\.?\//;
const UNEXPANDED = '$';
const INLINE_CODE = new Set(['-c', '-e', '-E', '--eval', '-p', '--print', '-r']);
const MODULE_FLAG = '-m';
const SCRIPT_RUNNERS = ['bun', 'deno', 'tsx', 'ts-node', 'osascript', 'Rscript', 'julia', 'pwsh'];
const EVAL = 'eval';
const SOURCES = ['source', '.'];
const OPENERS = ['$(', '`'];

const substitutedProgram = (piece: Seen, index: number, inArgument: boolean) => piece.unknown || (piece.lead.includes(PROGRAM_OUTPUT) && !(inArgument && index === 0));

function hiddenProgram(argv: string[]): boolean {
  const first = argv[programsAt(argv)[0] ?? 0] ?? '';
  const stripped = strippedCall(argv);
  const program = stripped.kind === 'call' ? stripped.call.program : first;
  return [first, program].some((word) => word.includes(UNEXPANDED) || RELATIVE_PROGRAM.test(word) || SCRIPT_FILE.test(baseName(word)));
}

function runsUnseenCode(argv: string[]): boolean {
  return programsAt(argv).some((at) => {
    const word = argv[at] ?? '';
    const rest = argv.slice(at + 1);
    const inline = rest.some((one) => INLINE_CODE.has(one));
    if (nameIn(word, SOURCES)) return true;
    if (nameIn(word, [EVAL])) return rest.some((one) => one.includes(UNEXPANDED) || hasSubstitution(one));
    if (interpreterIn(word)) return inline || (!rest.includes(MODULE_FLAG) && positional(rest).length > 0);
    if (nameIn(word, SCRIPT_RUNNERS)) return inline || positional(rest).some((one) => SCRIPT_FILE.test(one) || one === EVAL);
    return nameIn(word, SHELLS) !== undefined && !rest.some((one) => SHELL_CODE_FLAG.test(one));
  });
}

const fedToEval = (pieces: Seen[], index: number) => nameIn(pieces[index]?.argv[0] ?? '', [EVAL]) !== undefined && pieces.slice(index + 1).some((one) => OPENERS.some((opener) => one.lead.includes(opener)));

function opaqueAt(command: string, depth: number, inArgument: boolean): boolean {
  const pieces = seenPieces(command);
  if (!pieces) return true;
  for (const [index, piece] of pieces.entries()) {
    if (isOperand(piece)) continue;
    if (substitutedProgram(piece, index, inArgument) || hiddenProgram(piece.argv) || runsUnseenCode(piece.argv) || fedToEval(pieces, index)) return true;
    const code = [...codeWords(piece.argv), ...programsAt(piece.argv).flatMap((at) => callAt(piece.argv, at).scripts)];
    const substituted = piece.argv.filter(hasSubstitution);
    if ((code.length || substituted.length) && depth >= MAX_SHELL_NESTING) return true;
    if (code.some((script) => opaqueAt(script, depth + 1, false)) || substituted.some((word) => opaqueAt(word, depth + 1, true))) return true;
  }
  return false;
}

export const opaqueCommand = (command: string): boolean => opaqueAt(readable(command), 0, false);
