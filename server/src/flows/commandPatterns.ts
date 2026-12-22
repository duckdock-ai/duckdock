import { commandDenial } from './commandFloor.js';
import { commandHit, opaqueCommand } from './catalogue.js';
import { hasSubstitution, strippedCall, walk, type Call } from './shellCalls.js';
import { MAX_SHELL_NESTING } from '../platform/shellWords.js';
import { commandAllowedBy, NO_PLACE } from './commandMatch.js';

export { commandAllowedBy, commandTouchedBy, matchOfPattern, pathPatternMatches, toolPatternMatches, type CommandMatcher } from './commandMatch.js';

const ANY_REST = '*';
const WORD_GAP = ' ';
const DEFAULT_ARITY = 1;
const ARITY: Record<string, number> = {
  git: 2, npm: 2, 'npm run': 3, pnpm: 2, 'pnpm run': 3, yarn: 2, 'yarn run': 3, bun: 2, 'bun run': 3, npx: 2, bunx: 2, pnpx: 2,
  docker: 2, 'docker compose': 3, podman: 2, gh: 3, kubectl: 2, helm: 2, cargo: 2, go: 2, make: 2, pip: 2, pip3: 2, uv: 2, 'uv run': 3,
  poetry: 2, 'poetry run': 3, brew: 2, deno: 2, terraform: 2, dotnet: 2, mvn: 2, gradle: 2, rustup: 2, swift: 2, composer: 2,
  bundle: 2, 'bundle exec': 3, rails: 2, rake: 2, mix: 2,
};
const EXACT_PROGRAMS = ['rm', 'rmdir', 'mv', 'cp', 'ln', 'chmod', 'chown', 'chgrp', 'kill', 'pkill', 'killall', 'dd', 'tee', 'truncate', 'curl', 'wget', 'scp', 'rsync', 'ssh', 'unlink', 'shred', 'find', 'sed'];
const UNREMEMBERED_LEAD = /\$\(|`|<\(|>\(|<</;
const UNSTORABLE = /[\s*?[\]{}]/;

const storable = (word: string) => word.length > 0 && !UNSTORABLE.test(word);

function patternOf(call: Call): string | null {
  const tokens = [call.program, ...call.args];
  if (EXACT_PROGRAMS.includes(call.program)) return tokens.every(storable) ? tokens.join(WORD_GAP) : null;
  const arity = ARITY[tokens.slice(0, 2).join(WORD_GAP)] ?? ARITY[call.program] ?? DEFAULT_ARITY;
  const head = tokens.slice(0, arity);
  const flagAt = head.findIndex((word, at) => at > 0 && word.startsWith('-'));
  const short = flagAt < 0 && head.length < arity;
  const words = flagAt < 0 ? head : tokens;
  if (!words.every(storable)) return null;
  return short ? words.join(WORD_GAP) : [...words, ANY_REST].join(WORD_GAP);
}

const unremembered = (command: string) => [true, false].some((boxed) => commandHit(command, boxed)?.remember === false);

function piecePatterns(argv: string[], depth: number): string[] | null {
  const stripped = strippedCall(argv);
  if (stripped.kind === 'hidden') return null;
  if (stripped.kind === 'carrier') {
    if (depth >= MAX_SHELL_NESTING) return null;
    const nested = stripped.scripts.map((script) => patternsAt(script, depth + 1));
    return nested.every((one) => one !== null) ? nested.flatMap((one) => one ?? []) : null;
  }
  if (stripped.call.scripts.length) return null;
  const pattern = patternOf(stripped.call);
  return pattern === null ? null : [pattern];
}

function patternsAt(command: string, depth: number): string[] | null {
  if (opaqueCommand(command) || commandDenial(command) || unremembered(command)) return null;
  const walked = walk(command);
  if (!walked || walked.pieces.some((piece) => UNREMEMBERED_LEAD.test(piece.lead) || piece.argv.some(hasSubstitution))) return null;
  const patterns: string[] = [];
  for (const one of walked.walked) {
    const found = piecePatterns(one.piece.argv, depth);
    if (!found) return null;
    patterns.push(...found);
  }
  const unique = [...new Set(patterns)];
  return unique.length && commandAllowedBy(unique, command, NO_PLACE) ? unique : null;
}

export const commandPatterns = (command: string): string[] | null => patternsAt(command, 0);
