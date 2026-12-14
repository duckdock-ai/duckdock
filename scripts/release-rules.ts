export const STABLE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
export const CLAIM_TAG = /^v(\d+\.\d+\.\d+)-rc\.([1-9]\d*)$/;
export const CANARY_TAG = /^v(\d+\.\d+\.\d+)-canary\.(\d{12})$/;
export const CANARY_KEEP = 5;
export const CLAIM_SCHEMA = 1;
export const CONTROLLER_WORKFLOW = 'release.yml';
export const CONTROLLER_REF = 'refs/heads/main';
export const RELEASE_LINES = ['main', 'release/*'];
const STAMP_LENGTH = 'YYYYMMDDHHmm'.length;

export const LANES = {
  checks: 'the gate of check.yml: types, lint, migrations, proofs, server tests, interface build, workflows',
  install: 'install.sh on Linux and macOS: a fresh install of the commit, and the newest stable version updated to it',
  macos: 'the macOS package: DMG and ZIP',
  windows: 'the Windows installer',
  linux: 'the Linux AppImage',
  smoke: 'every built package installed silently and its server started on a throwaway data folder',
  sbom: 'the SPDX bill of materials of the locked dependencies',
} as const;

export type Lane = keyof typeof LANES;
export const LANE_NAMES: Lane[] = ['checks', 'install', 'macos', 'windows', 'linux', 'smoke', 'sbom'];
const DESKTOP: Lane[] = ['macos', 'windows', 'linux'];
const DERIVED = ['bundles', 'desktop-channel'] as const;
type Derived = (typeof DERIVED)[number];
type Switch = Lane | Derived;

export const POLICIES = ['stable', 'canary'] as const;
export type Policy = (typeof POLICIES)[number];
export const CHANNEL_OF: Record<Policy, string> = { stable: 'latest', canary: 'canary' };

export const JOB_LANES: Record<string, Switch[]> = {
  checks: ['checks'],
  'install-e2e': ['install'],
  candidates: ['bundles'],
  sbom: ['sbom'],
  'candidate-manifest': ['bundles'],
  'publish-bundles': ['desktop-channel'],
  'publish-canary': ['desktop-channel'],
};

export const POLICY_JOBS: Record<string, Policy[]> = {
  'publish-bundles': ['stable'],
  'publish-canary': ['canary'],
};

export const POLICY_BASE: Record<Policy, Lane[]> = { stable: LANE_NAMES, canary: LANE_NAMES };

const isLane = (name: string): name is Lane => (LANE_NAMES as string[]).includes(name);

function known(names: string[]): Lane[] {
  const unknown = names.filter((name) => !isLane(name));
  if (unknown.length) throw new Error(`unknown lane ${unknown.join(', ')}; lanes are ${LANE_NAMES.join(', ')}`);
  return names.filter(isLane);
}

export const parseList = (value: string | undefined): string[] | undefined => (value === undefined ? undefined : value.split(',').map((name) => name.trim()).filter(Boolean));

export function selectLanes(choice: { only?: string[]; with?: string[]; without?: string[]; policy: Policy }): Lane[] {
  const base = known(choice.only ?? POLICY_BASE[choice.policy]);
  const added = known(choice.with ?? []);
  const removed = known(choice.without ?? []);
  const both = added.filter((name) => removed.includes(name));
  if (both.length) throw new Error(`--with and --without both name ${both.join(', ')}`);
  const lanes = new Set<Lane>([...base, ...added]);
  for (const name of removed) lanes.delete(name);
  return LANE_NAMES.filter((name) => lanes.has(name));
}

function effective(lanes: Lane[]): Set<Switch> {
  const on = new Set<Switch>(lanes);
  if (DESKTOP.some((name) => on.has(name))) on.add('bundles');
  if (DESKTOP.every((name) => on.has(name))) on.add('desktop-channel');
  return on;
}

export function laneFlags(lanes: Lane[]): Record<string, boolean> {
  const on = effective(lanes);
  return Object.fromEntries([...LANE_NAMES, ...DERIVED].map((name) => [name, on.has(name)]));
}

export function lanesOfFlags(raw: unknown): Lane[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('lanes must be a boolean for every lane');
  const flags = new Map(Object.entries(raw));
  const names = [...LANE_NAMES, ...DERIVED];
  if (flags.size !== names.length || names.some((name) => typeof flags.get(name) !== 'boolean')) throw new Error('lanes must be a boolean for every lane');
  return LANE_NAMES.filter((name) => flags.get(name) === true);
}

export function jobsToRun(lanes: Lane[], policy: Policy): Record<string, boolean> {
  const on = effective(lanes);
  return Object.fromEntries(Object.entries(JOB_LANES).map(([job, needs]) => [job, needs.every((name) => on.has(name)) && (POLICY_JOBS[job] ?? [policy]).includes(policy)]));
}

export const platformsOf = (lanes: Lane[]): Lane[] => DESKTOP.filter((name) => lanes.includes(name));

export function gateExpectations(required: string[], lanes: Lane[], policy: Policy): Record<string, 'success' | 'skipped'> {
  const runs = jobsToRun(lanes, policy);
  return Object.fromEntries(required.map((job) => [job, runs[job] === false ? 'skipped' : 'success']));
}

export type Needs = Record<string, { result?: string }>;

export function gateFailures(needs: Needs, required: string[], lanes: Lane[], policy: Policy): string[] {
  if (!required.length || new Set(required).size !== required.length) throw new Error('the list of required jobs is empty or repeats a job');
  return Object.entries(gateExpectations(required, lanes, policy))
    .filter(([job, want]) => needs[job]?.result !== want)
    .map(([job, want]) => `${job}=${needs[job]?.result ?? 'missing'} (expected ${want})`);
}

export interface StableClaim { schema: number; kind: 'stable'; version: string; attempt: number; commit: string; lanes: Lane[] }
export interface CanaryClaim { schema: number; kind: 'canary'; version: string; commit: string; lanes: Lane[]; requireGreen: boolean }
export type Claim = StableClaim | CanaryClaim;

export function policyOfTag(tag: string): Policy {
  if (CLAIM_TAG.test(tag)) return 'stable';
  if (CANARY_TAG.test(tag)) return 'canary';
  throw new Error(`"${tag}" is neither a stable claim vX.Y.Z-rc.N nor a canary vX.Y.Z-canary.<YYYYMMDDHHmm>`);
}

const STABLE_KEYS = ['schema', 'kind', 'version', 'attempt', 'commit', 'lanes'];
const CANARY_KEYS = ['schema', 'kind', 'version', 'commit', 'lanes', 'requireGreen'];
const sameKeys = (record: Record<string, unknown>, keys: string[]) => Object.keys(record).length === keys.length && keys.every((key) => key in record);

function claimLanes(raw: unknown): Lane[] {
  if (!Array.isArray(raw) || raw.some((name) => typeof name !== 'string')) throw new Error('the claim lists no lanes');
  const names = raw.filter((name): name is string => typeof name === 'string');
  const lanes = known(names);
  if (lanes.join(',') !== LANE_NAMES.filter((name) => lanes.includes(name)).join(',')) throw new Error('the claim lanes are not in the order of the lane table or repeat one');
  return lanes;
}

export function parseClaim(message: string, tag: string, commit: string): Claim {
  const policy = policyOfTag(tag);
  let record: unknown;
  try { record = JSON.parse(message.trim()); } catch { throw new Error(`the message of ${tag} is not a claim`); }
  if (typeof record !== 'object' || record === null || Array.isArray(record)) throw new Error(`the message of ${tag} is not a claim`);
  const fields = Object.fromEntries(Object.entries(record));
  const claimed = policy === 'stable' ? CLAIM_TAG.exec(tag) : CANARY_TAG.exec(tag);
  const version = claimed?.[1];
  if (!version) throw new Error(`"${tag}" names no version`);
  if (fields.schema !== CLAIM_SCHEMA || fields.kind !== policy || fields.version !== version || fields.commit !== commit) throw new Error(`the claim of ${tag} names another kind, version or commit`);
  const lanes = claimLanes(fields.lanes);
  if (policy === 'stable') {
    if (!sameKeys(fields, STABLE_KEYS) || fields.attempt !== Number(claimed?.[2])) throw new Error(`the claim of ${tag} has another shape or attempt`);
    return { schema: CLAIM_SCHEMA, kind: 'stable', version, attempt: Number(claimed?.[2]), commit, lanes };
  }
  if (!sameKeys(fields, CANARY_KEYS) || typeof fields.requireGreen !== 'boolean') throw new Error(`the claim of ${tag} has another shape`);
  return { schema: CLAIM_SCHEMA, kind: 'canary', version, commit, lanes, requireGreen: fields.requireGreen };
}

export function payloadOf(tag: string): { tag: string; version: string; policy: Policy } {
  const policy = policyOfTag(tag);
  if (policy === 'canary') return { tag, version: tag.slice(1), policy };
  const core = CLAIM_TAG.exec(tag)?.[1] ?? '';
  return { tag: `v${core}`, version: core, policy };
}

const numbers = (tag: string): number[] => (STABLE_TAG.exec(tag)?.slice(1) ?? []).map(Number);

function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

export function newestStable(tags: string[]): string | null {
  return tags.filter((tag) => STABLE_TAG.test(tag)).reduce<string | null>((best, tag) => (best === null || newer(numbers(tag), numbers(best)) ? tag : best), null);
}

export function canaryCore(tags: string[]): string {
  const stable = newestStable(tags);
  if (!stable) throw new Error('there is no stable version vX.Y.Z yet: a canary is the next patch after one');
  const [major = 0, minor = 0, patch = 0] = numbers(stable);
  return `${major}.${minor}.${patch + 1}`;
}

export const canaryStamp = (at: Date): string => at.toISOString().replace(/\D/g, '').slice(0, STAMP_LENGTH);

export const canaryTag = (core: string, stamp: string): string => `v${core}-canary.${stamp}`;

const stampOf = (tag: string): string => CANARY_TAG.exec(tag)?.[2] ?? '';

export const canariesNewestFirst = (tags: string[]): string[] => tags.filter((tag) => CANARY_TAG.test(tag)).sort((a, b) => stampOf(b).localeCompare(stampOf(a)));

export const canariesToPrune = (tags: string[], keep: number = CANARY_KEEP): string[] => canariesNewestFirst(tags).slice(keep);

export function nextAttempt(tags: string[], version: string): number {
  const attempts = tags.map((tag) => CLAIM_TAG.exec(tag)).filter((match) => match?.[1] === version).map((match) => Number(match?.[2]));
  return Math.max(0, ...attempts) + 1;
}
