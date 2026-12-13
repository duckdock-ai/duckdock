import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { MAX_BYTES, isSecretFile, secretsIn } from './secrets.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const EXCLUDED = ['site/', 'evals/results/'];
const LOCAL_PATH = /(\/Users\/|\/home\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]+[\\/]/;
const KIB = 1024;
const SHOWN_FILES = 40;
const MESSAGE = "feat: DuckDock, the first public version";
const DEFAULT_AUTHOR = 'DuckDock <duckdock-ai@users.noreply.github.com>';
const AUTHOR_SHAPE = /^([^<>]+?)\s*<([^<>\s]+@[^<>\s]+)>$/;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const valueOf = (name: string) => args.filter((_, i) => args[i - 1] === name);
const apply = flag('--apply');
const identityReviewed = flag('--identity-reviewed');
const ref = valueOf('--ref')[0] ?? 'HEAD';
const out = valueOf('--out')[0] ?? join(tmpdir(), `duckdock-snapshot-${Date.now()}`);
const authorShape = AUTHOR_SHAPE.exec(valueOf('--author')[0] ?? DEFAULT_AUTHOR);
if (!authorShape?.[1] || !authorShape[2]) { process.stderr.write('snapshot: --author is "Name <email>"\n'); process.exit(1); }
const author = { name: authorShape[1], email: authorShape[2] };

type Finding = { file: string; what: string; blocking: boolean };

function git(gitArgs: string[], cwd = ROOT): string {
  const ran = Bun.spawnSync(['git', ...gitArgs], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (ran.exitCode !== 0) throw new Error(`git ${gitArgs.join(' ')}: ${ran.stderr.toString()}`);
  return ran.stdout.toString();
}

function identities(): string[] {
  const people = git(['log', ref, '--format=%an%n%ae%n%cn%n%ce']).split('\n');
  const configured = ['user.name', 'user.email'].map((key) => Bun.spawnSync(['git', 'config', key], { cwd: ROOT, stdout: 'pipe' }).stdout.toString());
  const terms = new Set([...people, ...configured, homedir(), basename(homedir()), ...valueOf('--forbid')].map((term) => term.trim()).filter(Boolean));
  return [...terms];
}

function lineOf(text: string, term: string): number {
  return text.slice(0, text.indexOf(term)).split('\n').length;
}

function inspect(file: string, size: number, terms: string[]): Finding[] {
  if (isSecretFile(file)) return [{ file, what: 'a file of secrets', blocking: true }];
  if (size > MAX_BYTES) return [{ file, what: `${Math.round(size / KIB)} KB, over ${MAX_BYTES / KIB} KB`, blocking: true }];
  const text = git(['show', `${ref}:${file}`]);
  if (text.includes('\0')) return [];
  const found: Finding[] = secretsIn(text).map((what) => ({ file, what: `looks like ${what}`, blocking: true }));
  for (const place of valueOf('--block')) if (text.includes(place)) found.push({ file: `${file}:${lineOf(text, place)}`, what: `names "${place}", which must stay private`, blocking: true });
  const local = LOCAL_PATH.exec(text);
  if (local) found.push({ file: `${file}:${lineOf(text, local[0])}`, what: `a local path ${local[0]}`, blocking: true });
  for (const term of terms) if (text.includes(term)) found.push({ file: `${file}:${lineOf(text, term)}`, what: `names "${term}"`, blocking: false });
  return found;
}

function tracked(): { file: string; size: number }[] {
  return git(['ls-tree', '-r', '-l', '-z', ref]).split('\0').filter(Boolean).map((row) => {
    const [meta = '', file = ''] = row.split('\t');
    return { file, size: Number(meta.trim().split(/\s+/)[3] ?? 0) };
  }).filter(({ file }) => !EXCLUDED.some((prefix) => file.startsWith(prefix)));
}

function build(files: string[]) {
  mkdirSync(out, { recursive: true });
  const archive = Bun.spawnSync(['git', 'archive', '--format=tar', ref, '--', ...files], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
  if (archive.exitCode !== 0) throw new Error(archive.stderr.toString());
  const unpack = Bun.spawnSync(['tar', '-x', '-C', out], { stdin: archive.stdout, stderr: 'pipe' });
  if (unpack.exitCode !== 0) throw new Error(unpack.stderr.toString());
  git(['init', '-q', '-b', 'main'], out);
  git(['add', '-A'], out);
  git(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '-q', '--author', `${author.name} <${author.email}>`, '-m', MESSAGE], out);
  process.stdout.write(`\nsnapshot: one commit in ${out}, no remote, nothing pushed\n${git(['log', '--format=%H %an <%ae>%n%s', '-1'], out)}`);
}

const files = tracked();
const terms = identities();
const findings = files.flatMap(({ file, size }) => inspect(file, size, terms));
const blocking = findings.filter((one) => one.blocking);
const review = findings.filter((one) => !one.blocking);
const commit = git(['rev-parse', ref]).trim();
const bytes = files.reduce((sum, one) => sum + one.size, 0);

process.stdout.write(`snapshot of ${ref} (${commit}) without its history\n`);
process.stdout.write(`files: ${files.length}, ${Math.round(bytes / KIB)} KB; left out: ${EXCLUDED.join(', ')}\n`);
process.stdout.write(`first files:\n${files.slice(0, SHOWN_FILES).map(({ file }) => `  ${file}`).join('\n')}\n  …\n`);
process.stdout.write(`\nmust not be published (${blocking.length}):\n${blocking.map((one) => `  ${one.file}  ${one.what}`).join('\n') || '  none'}\n`);
process.stdout.write(`\nnames a person or a home folder, review before publishing (${review.length}):\n${review.map((one) => `  ${one.file}  ${one.what}`).join('\n') || '  none'}\n`);
process.stdout.write(`\nthe commit would be authored and committed by: ${author.name} <${author.email}> (change with --author "Name <email>")\n`);

if (!apply) {
  process.stdout.write(`\ndry run: nothing created. With --apply the snapshot is made in ${out}; it never gets a remote and is never pushed.\n`);
  process.exit(blocking.length ? 1 : 0);
}
if (blocking.length) { process.stderr.write('\nsnapshot: not made, remove what must not be published first\n'); process.exit(1); }
if (review.length && !identityReviewed) { process.stderr.write('\nsnapshot: not made, read the names above and add --identity-reviewed when each may be published\n'); process.exit(1); }
if (existsSync(out) && readdirSync(out).length) { process.stderr.write(`\nsnapshot: not made, ${out} is not empty\n`); process.exit(1); }
try { build(files.map(({ file }) => file)); }
catch (error) { rmSync(out, { recursive: true, force: true }); throw error; }
