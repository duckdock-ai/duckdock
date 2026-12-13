import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SERVER = resolve(import.meta.dirname, '..', 'server');
const SUITE = /<testsuite\b[^>]*>/g;
const ATTRIBUTE = (name: string) => new RegExp(`\\b${name}="([^"]*)"`);
const dry = process.argv.includes('--dry');
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

function failedFiles(report: string): string[] {
  const files = new Set<string>();
  for (const [tag] of report.matchAll(SUITE)) {
    const file = ATTRIBUTE('file').exec(tag)?.[1];
    const failures = Number(ATTRIBUTE('failures').exec(tag)?.[1] ?? '0');
    if (file && failures > 0) files.add(file);
  }
  return [...files].sort();
}

function run(args: string[]): number {
  process.stdout.write(`$ bun ${args.join(' ')}\n`);
  if (dry) return 0;
  return Bun.spawnSync([process.execPath, ...args], { cwd: SERVER, stdio: ['inherit', 'inherit', 'inherit'] }).exitCode;
}

function announce(flaky: string[]) {
  for (const file of flaky) process.stdout.write(`::error file=server/${file},title=Flaky test file::server/${file} failed on the first run and passed on the rerun. The job still fails: find the cause.\n`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `### Flaky test files\n\nFailed on the first run, passed on the one rerun. The job failed all the same:\n\n${flaky.map((file) => `- \`server/${file}\``).join('\n')}\n`);
}

const folder = mkdtempSync(join(tmpdir(), 'duckdock-junit-'));
const reportFile = join(folder, 'report.xml');
try {
  const first = run(['test', '--reporter=junit', `--reporter-outfile=${reportFile}`, ...only]);
  if (first === 0) process.exit(0);
  const failed = failedFiles(readFileSync(reportFile, 'utf8'));
  if (!failed.length) {
    process.stderr.write('test-ci: the run failed outside any test (a file that does not load, an error between tests); not rerun.\n');
    process.exit(first);
  }
  process.stdout.write(`test-ci: ${failed.length} file(s) failed; running them once more to tell a steady failure from a flaky one. The job fails either way:\n${failed.map((file) => `  ${file}`).join('\n')}\n`);
  const second = run(['test', ...failed]);
  if (second !== 0) process.exit(second);
  announce(failed);
  process.exitCode = first;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
