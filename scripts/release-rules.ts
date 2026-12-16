import { z } from 'zod';

export const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
export const CANDIDATE_TAG = /^v(\d+\.\d+\.\d+)-rc\.([1-9]\d*)$/;
export const CANARY_TAG = /^v(\d+\.\d+\.\d+)-canary\.(\d{12})$/;
export const CANARIES_KEPT = 5;
export const RECORD_FORMAT = 1;
export const RELEASE_WORKFLOW = 'release.yml';
export const RELEASE_BRANCHES = ['main', 'release/*'];
const STAMP_LENGTH = 'YYYYMMDDHHmm'.length;

export const PARTS = ['checks', 'install', 'macos', 'windows', 'linux', 'smoke', 'sbom'] as const;
export type Part = (typeof PARTS)[number];
export const PLATFORMS: Part[] = ['macos', 'windows', 'linux'];

export type Kind = 'stable' | 'canary';
export const UPDATE_CHANNEL: Record<Kind, string> = { stable: 'latest', canary: 'canary' };

export const PUBLISH_AFTER = ['all', 'build'] as const;
export type PublishAfter = (typeof PUBLISH_AFTER)[number];

type JobRule = (parts: ReadonlySet<Part>, kind: Kind) => boolean;
const somePlatform: JobRule = (parts) => PLATFORMS.some((platform) => parts.has(platform));
const everyPlatform = (parts: ReadonlySet<Part>) => PLATFORMS.every((platform) => parts.has(platform));

export const JOB_RULES: Record<string, JobRule> = {
  verify: (parts) => parts.has('checks'),
  'install-test': (parts) => parts.has('install'),
  'desktop-builds': somePlatform,
  'bill-of-materials': (parts) => parts.has('sbom'),
  assemble: somePlatform,
  'draft-stable': (parts, kind) => kind === 'stable' && everyPlatform(parts),
  'ship-canary': (parts, kind) => kind === 'canary' && everyPlatform(parts),
};

const isPart = (name: string): name is Part => (PARTS as readonly string[]).includes(name);

function onlyParts(names: string[]): Part[] {
  const strangers = names.filter((name) => !isPart(name));
  if (strangers.length) throw new Error(`no release part is called ${strangers.join(', ')} (there are ${PARTS.join(', ')})`);
  return names.filter(isPart);
}

export const splitNames = (value: string | undefined): string[] | undefined => value?.split(',').map((name) => name.trim()).filter(Boolean);

export function chooseParts(choice: { only?: string[]; add?: string[]; drop?: string[] }): Part[] {
  const add = onlyParts(choice.add ?? []);
  const drop = onlyParts(choice.drop ?? []);
  const clash = add.filter((name) => drop.includes(name));
  if (clash.length) throw new Error(`${clash.join(', ')} cannot be added and dropped at once`);
  const chosen = new Set<Part>([...onlyParts(choice.only ?? [...PARTS]), ...add].filter((name) => !drop.includes(name)));
  return PARTS.filter((name) => chosen.has(name));
}

export function jobsToRun(parts: Part[], kind: Kind): Record<string, boolean> {
  const chosen = new Set(parts);
  return Object.fromEntries(Object.entries(JOB_RULES).map(([job, rule]) => [job, rule(chosen, kind)]));
}

export const platformsOf = (parts: Part[]): Part[] => PLATFORMS.filter((platform) => parts.includes(platform));

const partList = z.array(z.string()).transform((names, context) => {
  try {
    const parts = onlyParts(names);
    if (parts.join() !== PARTS.filter((name) => parts.includes(name)).join()) throw new Error('parts are listed out of order or twice');
    return parts;
  } catch (error) {
    context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : String(error) });
    return z.NEVER;
  }
});

export function readParts(raw: unknown): Part[] {
  const read = partList.safeParse(raw);
  if (!read.success) throw new Error(`not a list of release parts: ${read.error.issues.map((issue) => issue.message).join('; ')}`);
  return read.data;
}

export type JobResults = Record<string, { result?: string }>;

export function unmetJobs(results: JobResults, jobs: string[], parts: Part[], kind: Kind): string[] {
  if (!jobs.length || new Set(jobs).size !== jobs.length) throw new Error('name each job to check once, and at least one');
  const runs = jobsToRun(parts, kind);
  return jobs.flatMap((job) => {
    const wanted = runs[job] === false ? 'skipped' : 'success';
    const ended = results[job]?.result;
    return ended === wanted ? [] : [`${job} ended ${ended ?? 'without running'}, wanted ${wanted}`];
  });
}

const stableRecord = z.strictObject({
  format: z.literal(RECORD_FORMAT), kind: z.literal('stable'), version: z.string(), attempt: z.number().int(), commit: z.string(), parts: partList,
});
const canaryRecord = z.strictObject({
  format: z.literal(RECORD_FORMAT), kind: z.literal('canary'), version: z.string(), commit: z.string(), parts: partList, publishAfter: z.enum(PUBLISH_AFTER),
});
export type StableRecord = z.infer<typeof stableRecord>;
export type CanaryRecord = z.infer<typeof canaryRecord>;
export type ClaimRecord = StableRecord | CanaryRecord;

export function kindOfTag(tag: string): Kind {
  if (CANDIDATE_TAG.test(tag)) return 'stable';
  if (CANARY_TAG.test(tag)) return 'canary';
  throw new Error(`${tag} is not a release tag: a stable candidate is vX.Y.Z-rc.N, a canary vX.Y.Z-canary.<YYYYMMDDHHmm>`);
}

function jsonOf(message: string, tag: string): unknown {
  try { return JSON.parse(message.trim()); } catch { throw new Error(`${tag} does not carry a release record`); }
}

export function readRecord(message: string, tag: string, commit: string): ClaimRecord {
  const kind = kindOfTag(tag);
  const read = (kind === 'stable' ? stableRecord : canaryRecord).safeParse(jsonOf(message, tag));
  if (!read.success) throw new Error(`the record of ${tag} is malformed: ${read.error.issues.map((issue) => `${issue.path.join('.') || 'record'} ${issue.message}`).join('; ')}`);
  const record = read.data;
  const named = (kind === 'stable' ? CANDIDATE_TAG : CANARY_TAG).exec(tag);
  if (record.version !== named?.[1] || record.commit !== commit) throw new Error(`the record of ${tag} is for a different version or commit`);
  if (record.kind === 'stable' && record.attempt !== Number(named[2])) throw new Error(`the record of ${tag} is for attempt ${record.attempt}`);
  return record;
}

export const tagRef = (tag: string): string => `refs/tags/${tag}`;

export function startCommand(tag: string): string[] {
  kindOfTag(tag);
  return ['gh', 'workflow', 'run', RELEASE_WORKFLOW, '--ref', tag, '-f', `tag=${tag}`];
}

export type ReleaseRun = { repo: string; event?: string; ref?: string; workflowRef?: string; sha?: string };

export function claimedCommit(run: ReleaseRun, claim: string, tagCommit: string): string {
  kindOfTag(claim);
  const ref = tagRef(claim);
  const workflowRef = `${run.repo}/.github/workflows/${RELEASE_WORKFLOW}@${ref}`;
  if (run.event !== 'workflow_dispatch' || run.ref !== ref || run.workflowRef !== workflowRef) throw new Error(`${claim} is built only by ${workflowRef}, started by hand on the tag`);
  if (run.sha !== tagCommit) throw new Error(`the run is on ${run.sha ?? 'no commit'}, but ${claim} points at ${tagCommit}`);
  return tagCommit;
}

export function releaseOfTag(tag: string): { tag: string; version: string; kind: Kind } {
  const kind = kindOfTag(tag);
  const version = kind === 'canary' ? tag.slice(1) : CANDIDATE_TAG.exec(tag)?.[1] ?? '';
  return { tag: kind === 'canary' ? tag : `v${version}`, version, kind };
}

const versionNumbers = (tag: string): number[] => (VERSION_TAG.exec(tag)?.slice(1) ?? []).map(Number);

function laterThan(a: number[], b: number[]): boolean {
  const index = a.findIndex((value, at) => value !== b[at]);
  return index >= 0 && (a[index] ?? 0) > (b[index] ?? 0);
}

export function newestStable(tags: string[]): string | null {
  return tags.filter((tag) => VERSION_TAG.test(tag)).reduce<string | null>((best, tag) => (best === null || laterThan(versionNumbers(tag), versionNumbers(best)) ? tag : best), null);
}

export function canaryCore(tags: string[]): string {
  const stable = newestStable(tags);
  if (!stable) throw new Error('a canary is the patch after a stable version, and there is no stable version vX.Y.Z yet');
  const [major = 0, minor = 0, patch = 0] = versionNumbers(stable);
  return `${major}.${minor}.${patch + 1}`;
}

export const canaryStamp = (at: Date): string => at.toISOString().replace(/\D/g, '').slice(0, STAMP_LENGTH);

export const canaryTag = (core: string, stamp: string): string => `v${core}-canary.${stamp}`;

const stampOf = (tag: string): string => CANARY_TAG.exec(tag)?.[2] ?? '';

export const canariesNewestFirst = (tags: string[]): string[] => tags.filter((tag) => CANARY_TAG.test(tag)).sort((a, b) => stampOf(b).localeCompare(stampOf(a)));

export const canariesToPrune = (tags: string[], keep: number = CANARIES_KEPT): string[] => canariesNewestFirst(tags).slice(keep);

export function nextAttempt(tags: string[], version: string): number {
  const attempts = tags.flatMap((tag) => {
    const match = CANDIDATE_TAG.exec(tag);
    return match?.[1] === version ? [Number(match[2])] : [];
  });
  return Math.max(0, ...attempts) + 1;
}
