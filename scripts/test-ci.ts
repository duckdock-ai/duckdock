import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildTemplate } from '../server/test/kit/template.ts';
import { RUN_ROOT_ENV, RUN_ROOT_PREFIX, TEMPLATE_ENV, TEMPLATE_FILE } from '../server/test/kit/run.ts';

const SERVER = resolve(import.meta.dirname, '..', 'server');
const TESTS = 'test';
const TEST_FILE = /\.test\.tsx?$/;
const MILLISECONDS = 1000;
const dry = process.argv.includes('--dry');
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

interface Ran { file: string; code: number; output: string }

const runRoot = mkdtempSync(join(tmpdir(), RUN_ROOT_PREFIX));
const template = join(runRoot, TEMPLATE_FILE);
const runEnv = { ...process.env, [RUN_ROOT_ENV]: runRoot, [TEMPLATE_ENV]: template };

const testFiles = (): string[] => readdirSync(join(SERVER, TESTS))
  .filter((name) => TEST_FILE.test(name))
  .map((name) => `${TESTS}/${name}`)
  .filter((file) => !only.length || only.some((wanted) => file.includes(wanted)))
  .sort();

async function runFile(file: string): Promise<Ran> {
  if (dry) return { file, code: 0, output: `$ bun test ${file}\n` };
  const child = Bun.spawn([process.execPath, 'test', `./${file}`], { cwd: SERVER, env: runEnv, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { file, code, output: `${out}${err}` };
}

async function runAll(files: string[], workers: number): Promise<Ran[]> {
  const queue = [...files];
  const done: Ran[] = [];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const ran = await runFile(file);
      process.stdout.write(ran.output);
      done.push(ran);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, files.length) }, worker));
  return done;
}

function announce(flaky: string[]) {
  for (const file of flaky) process.stdout.write(`::error file=server/${file},title=Flaky test file::server/${file} failed on the first run and passed on the rerun. The job still fails: find the cause.\n`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `### Flaky test files\n\nFailed on the first run, passed on the one rerun. The job failed all the same:\n\n${flaky.map((file) => `- \`server/${file}\``).join('\n')}\n`);
}

const started = Date.now();
const files = testFiles();
if (!dry) buildTemplate(template);
process.on('exit', () => { rmSync(runRoot, { recursive: true, force: true }); });
const LOCAL_SHARE = 4;
const asked = Number(process.env.DUCKDOCK_TEST_WORKERS);
const workers = asked > 0 ? asked : process.env.CI ? availableParallelism() : Math.max(1, Math.floor(availableParallelism() / LOCAL_SHARE));
process.stdout.write(`test-ci: ${files.length} file(s), each in its own process, ${workers} at a time\n`);
const failed = (await runAll(files, workers)).filter((ran) => ran.code !== 0).map((ran) => ran.file).sort();
process.stdout.write(`test-ci: ${files.length - failed.length} of ${files.length} file(s) passed in ${Math.round((Date.now() - started) / MILLISECONDS)} s\n`);
if (!failed.length) process.exit(0);
process.stdout.write(`test-ci: ${failed.length} file(s) failed; running them once more to tell a steady failure from a flaky one. The job fails either way:\n${failed.map((file) => `  ${file}`).join('\n')}\n`);
const again = await runAll(failed, 1);
const steady = again.filter((ran) => ran.code !== 0);
if (!steady.length) announce(failed);
process.exitCode = 1;
