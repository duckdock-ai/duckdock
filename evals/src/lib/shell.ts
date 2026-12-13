export interface Ran { code: number; out: string; err: string }

export interface RunOptions { cwd: string; env?: Record<string, string>; input?: Uint8Array; timeoutMs?: number }

export async function sh(cmd: string[], options: RunOptions): Promise<Ran> {
  const child = Bun.spawn(cmd, {
    cwd: options.cwd,
    env: options.env ?? hostEnv(),
    stdin: options.input ?? 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: options.timeoutMs,
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

export async function must(cmd: string[], options: RunOptions): Promise<string> {
  const ran = await sh(cmd, options);
  if (ran.code !== 0) throw new InfraError(`${cmd.join(' ')} exited ${ran.code}: ${ran.err.slice(-TAIL_CHARS) || ran.out.slice(-TAIL_CHARS)}`);
  return ran.out;
}

const TAIL_CHARS = 600;
const LEAKING = [/^CLAUDE/, /^AI_AGENT$/, /^DUCKDOCK_/, /^ANTHROPIC_/, /^OPENAI_/, /^EVAL_/];

export function hostEnv(extra: Record<string, string> = {}): Record<string, string> {
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !LEAKING.some((pattern) => pattern.test(entry[0])));
  return { ...Object.fromEntries(kept), ...extra };
}

export class InfraError extends Error {}
