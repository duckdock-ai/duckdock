import { spawn } from 'node:child_process';
import { cache } from '../../../platform/cache.js';

export const RG = 'rg';
const ERROR_CHARS = 2000;
const NOTHING_FOUND = 1;
const RIPGREP_VERSION = /^ripgrep \d/;

export interface Ripgrep { file: string; argv0: string }
export interface RipgrepRun { cwd: string; args: string[]; signal: AbortSignal }
export class RipgrepFailed extends Error {}

const found = cache<Ripgrep | null>({ name: 'agents.ripgrep', maxEntries: 1 });

function answers(candidate: Ripgrep): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(candidate.file, ['--version'], { argv0: candidate.argv0, stdio: ['ignore', 'pipe', 'ignore'] });
    let said = '';
    child.stdout.on('data', (chunk: Buffer) => { said += chunk.toString('utf8'); });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0 && RIPGREP_VERSION.test(said)));
  });
}

export async function locateRipgrep(path: string): Promise<Ripgrep | null> {
  const own = Bun.which(RG, { PATH: path });
  if (!own) return null;
  const candidate = { file: own, argv0: RG };
  return (await answers(candidate)) ? candidate : null;
}

export const ripgrep = (): Promise<Ripgrep | null> => found.load(RG, () => locateRipgrep(process.env.PATH ?? ''));

export async function* ripgrepLines(rg: Ripgrep, run: RipgrepRun): AsyncGenerator<string> {
  const child = spawn(rg.file, ['--no-config', ...run.args], { cwd: run.cwd, argv0: rg.argv0, stdio: ['ignore', 'pipe', 'pipe'], signal: run.signal });
  child.stdout.setEncoding('utf8');
  let errors = '';
  child.stderr.on('data', (chunk: Buffer) => { if (errors.length < ERROR_CHARS) errors += chunk.toString('utf8'); });
  const closed = new Promise<number | null>((resolve) => { child.on('close', resolve); child.on('error', () => resolve(null)); });
  let rest = '';
  try {
    for await (const chunk of child.stdout) {
      const lines = (rest + String(chunk)).split('\n');
      rest = lines.pop() ?? '';
      yield* lines;
    }
    if (rest) yield rest;
    const code = await closed;
    if (code !== 0 && code !== NOTHING_FOUND && !run.signal.aborted) throw new RipgrepFailed(errors.trim().slice(0, ERROR_CHARS) || `ripgrep stopped with code ${code ?? 'none'}`);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}
