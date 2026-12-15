import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DESKTOP = resolve(import.meta.dir, '..', '..');
export const ROOT = resolve(DESKTOP, '..');
export const WEB_DIST = join(ROOT, 'web', 'dist');
export const SERVER_ENTRY = join(DESKTOP, 'src', 'server', 'entry.ts');
const APP_DIST = join(DESKTOP, 'dist');

export async function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}) {
  const child = Bun.spawn([command, ...args], { cwd, stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, ...env } });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${code}`);
}

export const buildInterface = () => run(process.execPath, ['run', '--filter', '@duckdock/web', 'build'], ROOT);

export async function bundleApp() {
  const result = await Bun.build({
    entrypoints: [join(DESKTOP, 'src', 'app', 'main.ts'), join(DESKTOP, 'src', 'app', 'preload.ts')],
    outdir: APP_DIST,
    target: 'node',
    format: 'cjs',
    external: ['electron'],
    naming: '[name].cjs',
  });
  if (!result.success) throw new AggregateError(result.logs, 'The desktop app did not bundle');
}

export function installedForUser(inside: string): { programs: string; folders: string[]; found: string | null } {
  const programs = join(process.env.LOCALAPPDATA ?? '', 'Programs');
  const folders = existsSync(programs) ? readdirSync(programs) : [];
  const folder = folders.find((name) => existsSync(join(programs, name, inside)));
  return { programs, folders, found: folder === undefined ? null : join(programs, folder) };
}
