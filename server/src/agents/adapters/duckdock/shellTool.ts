import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Isolation } from '../types.js';
import { declared, FILE_BYTES } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import { confined, type Confined } from './sandbox.js';
import type { Scope } from './scope.js';

export const DEFAULT_TIMEOUT_MS = 120_000;
export const MAX_TIMEOUT_MS = 600_000;
export const OUTPUT_CHARS = 30_000;
export const OUTPUT_LINES = 2000;
const MS_IN_SECOND = 1000;
const LOCAL_NAMES = 'localhost,127.0.0.1,::1';
const KEY_NAMES = /^(ANTHROPIC_|OPENAI_|CLAUDE_CODE_OAUTH_TOKEN$)/;

export interface ShellPlace { scope: Scope; env: Record<string, string>; isolation: Isolation | null; proxy: string | null }

export function shellEnv(place: ShellPlace): Record<string, string> {
  const own = Object.fromEntries(Object.entries(place.env).filter(([name]) => !KEY_NAMES.test(name)));
  const proxied: Record<string, string> = place.proxy ? { HTTP_PROXY: place.proxy, HTTPS_PROXY: place.proxy, http_proxy: place.proxy, https_proxy: place.proxy, NO_PROXY: LOCAL_NAMES, no_proxy: LOCAL_NAMES } : {};
  return { ...own, TMPDIR: place.scope.scratch, ...proxied };
}

export function commandOf(place: ShellPlace, command: string): Confined {
  if (!place.isolation) return { file: 'bash', args: ['-c', command] };
  return confined(command, { ...place.isolation, write: [...place.isolation.write, place.scope.scratch] }, 'local');
}

function shaped(place: ShellPlace, output: string): string {
  const lines = output.split('\n');
  if (output.length <= OUTPUT_CHARS && lines.length <= OUTPUT_LINES) return output;
  const file = join(place.scope.scratch, `command-${randomUUID()}.log`);
  writeFileSync(file, output);
  const half = Math.floor(OUTPUT_CHARS / 2);
  return `${output.slice(0, half)}\n\n… (the output was ${output.length} characters and ${lines.length} lines; the whole of it is in ${file}) …\n\n${output.slice(-half)}`;
}

interface Ran { output: string; code: number | null; timedOut: boolean }
function execute(place: ShellPlace, command: string, timeoutMs: number, signal: AbortSignal): Promise<Ran> {
  const how = commandOf(place, command);
  const child = spawn(how.file, how.args, { cwd: place.scope.cwd, env: shellEnv(place), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let timedOut = false;
  const take = (chunk: Buffer) => { if (output.length < FILE_BYTES) output += chunk.toString('utf8'); };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  const kill = () => { if (child.pid && child.exitCode === null) { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } } };
  const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
  signal.addEventListener('abort', kill, { once: true });
  return new Promise((resolve) => {
    child.on('error', (error) => { output += error.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', kill);
      resolve({ output, code, timedOut });
    });
  });
}

const bashInput = z.object({
  command: z.string().min(1).describe('The shell command to run in the working copy'),
  timeout: z.number().int().min(1).max(MAX_TIMEOUT_MS).optional().describe(`Milliseconds before the command is stopped; ${DEFAULT_TIMEOUT_MS} when left out, at most ${MAX_TIMEOUT_MS}`),
  description: z.string().optional().describe('Five to ten words on what the command does'),
});

export function bashTool(place: ShellPlace): LoopTool {
  return {
    name: 'Bash', parallel: false, input: bashInput, inputSchema: declared(bashInput),
    description: `Run a shell command (bash) in the working copy and get its output and exit code. Each call starts a new shell. It is stopped after ${DEFAULT_TIMEOUT_MS / MS_IN_SECOND} seconds unless timeout says otherwise; a server or watcher that must keep running belongs in start_process, not here. Long output is cut in the middle and saved whole to a file you can Read.`,
    run: async (raw, signal): Promise<ToolAnswer> => {
      const input = bashInput.parse(raw);
      const timeoutMs = input.timeout ?? DEFAULT_TIMEOUT_MS;
      const ran = await execute(place, input.command, timeoutMs, signal);
      const text = shaped(place, ran.output.trimEnd());
      if (ran.timedOut) return { text: `${text}\nThe command was stopped after ${timeoutMs / MS_IN_SECOND} seconds.`, isError: true };
      if (ran.code !== 0) return { text: `${text}\nExit code ${ran.code ?? 'none (killed)'}`, isError: true };
      return { text: text || '(no output)' };
    },
  };
}
