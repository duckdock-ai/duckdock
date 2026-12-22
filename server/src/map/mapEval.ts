import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { createProject, openDatabase } from '../db.js';
import { run } from '../platform/command.js';
import { git } from '../platform/gitRun.js';
import { parseJson } from '../platform/stored.js';
import { buildMap } from './mapBuild.js';
import { mapSearch } from './mapCommands.js';
import { mapIndexOf } from './mapIndex.js';
import { estimateTokens } from './budget.js';
import { FILE_ID_PREFIX } from './mapShapes.shared.js';

openDatabase();

const Repo = z.object({ name: z.string(), url: z.string(), commit: z.string(), licence: z.string() });
const Case = z.object({ repo: z.string(), ask: z.string(), files: z.array(z.string()).min(1) });
const Cases = z.object({ repos: z.array(Repo), cases: z.array(Case) });
type Repo = z.infer<typeof Repo>;

const HERE = new URL('../../test/kit/fixtures/map-eval/', import.meta.url);
const SELF = 'self';
const OWN_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const REPOS = join(tmpdir(), 'duckdock-map-eval-repos');
const EVAL_BRANCH = 'map-eval';
const TOP = 3;
const PERCENT = 100;
const P95 = 0.95;
const MIDDLE = 0.5;
const SHOWN_DIGITS = 2;
const LABEL_WIDTH = 10;
const MS_PER_SECOND = 1000;
const DEFAULT_BUDGET = 2000;
const OPERATOR = { kind: 'operator' } as const;
const { repos, cases } = parseJson(readFileSync(new URL('cases.json', HERE), 'utf8'), Cases);

async function checkout(repo: Repo): Promise<string> {
  const folder = join(REPOS, repo.name);
  mkdirSync(REPOS, { recursive: true });
  if (!existsSync(join(folder, '.git'))) await git(REPOS, 'clone', '--quiet', repo.url === SELF ? OWN_ROOT : repo.url, folder);
  if (!(await git(folder, 'cat-file', '-e', `${repo.commit}^{commit}`).then(() => true, () => false))) await git(folder, 'fetch', '--quiet', 'origin');
  await git(folder, 'checkout', '--quiet', '--force', '-B', EVAL_BRANCH, repo.commit);
  return folder;
}

const fileOfHit = (hit: { id: string; where: string }) => (hit.id.startsWith(FILE_ID_PREFIX) ? hit.id.slice(FILE_ID_PREFIX.length) : hit.where.split(':')[0] ?? '');
const quantile = (sorted: number[], at: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? 0;
const share = (part: number, all: number) => (all ? `${((part / all) * PERCENT).toFixed(0)}%` : '-');

interface Tally { first: number; top: number; reciprocal: number; asked: number; ms: number[]; tokens: number[]; over: number; missed: string[] }
const empty = (): Tally => ({ first: 0, top: 0, reciprocal: 0, asked: 0, ms: [], tokens: [], over: 0, missed: [] });

async function scoreRepo(repo: Repo, tally: Tally): Promise<void> {
  const folder = await checkout(repo);
  const project = createProject({ name: repo.name, repo_path: folder, base_branch: EVAL_BRANCH, slots: 1 });
  const started = performance.now();
  await buildMap(project, true);
  const built = performance.now();
  await mapIndexOf(project.id);
  console.log(`${repo.name} (${repo.licence}, ${repo.commit}): map built in ${((built - started) / MS_PER_SECOND).toFixed(1)} s, search index in ${(performance.now() - built).toFixed(0)} ms`);
  for (const one of cases.filter((c) => c.repo === repo.name)) {
    for (const file of one.files) if (!existsSync(join(folder, file))) throw new Error(`${repo.name}: ${file} of "${one.ask}" is not in the tree`);
    const asked = performance.now();
    const answer = await run(mapSearch, { project_id: project.id, query: one.ask }, OPERATOR);
    tally.ms.push(performance.now() - asked);
    tally.tokens.push(estimateTokens(JSON.stringify({ hits: answer.hits, near: answer.near })));
    if (estimateTokens(JSON.stringify(answer.hits)) > DEFAULT_BUDGET) tally.over += 1;
    const place = answer.hits.findIndex((hit) => one.files.includes(fileOfHit(hit)));
    tally.asked += 1;
    tally.first += place === 0 ? 1 : 0;
    tally.top += place >= 0 && place < TOP ? 1 : 0;
    tally.reciprocal += place >= 0 ? 1 / (place + 1) : 0;
    if (place < 0 || place >= TOP) tally.missed.push(`${repo.name}: ${one.ask} → ${answer.hits.slice(0, TOP).map(fileOfHit).join(', ')}`);
  }
}


function line(label: string, tally: Tally): string {
  const ms = [...tally.ms].sort((a, b) => a - b);
  const tokens = [...tally.tokens].sort((a, b) => a - b);
  return `${label.padEnd(LABEL_WIDTH)} n=${tally.asked} hit@1 ${share(tally.first, tally.asked)} hit@3 ${share(tally.top, tally.asked)} MRR ${(tally.asked ? tally.reciprocal / tally.asked : 0).toFixed(SHOWN_DIGITS)} p50 ${quantile(ms, MIDDLE).toFixed(1)} ms p95 ${quantile(ms, P95).toFixed(1)} ms tokens p50 ${quantile(tokens, MIDDLE)} over budget ${tally.over}`;
}

const all = empty();
const lines: string[] = [];
for (const repo of repos) {
  const own = empty();
  await scoreRepo(repo, own);
  lines.push(line(repo.name, own));
  all.first += own.first; all.top += own.top; all.reciprocal += own.reciprocal; all.asked += own.asked; all.over += own.over;
  all.ms.push(...own.ms); all.tokens.push(...own.tokens); all.missed.push(...own.missed);
}
console.log([...lines, line('all', all), '', 'Outside the top 3:', ...all.missed.map((miss) => `- ${miss}`)].join('\n'));
