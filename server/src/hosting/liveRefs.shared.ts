import type { PullShown, RepoShown } from '../shapes/pulls.shared.js';

export const REF_PATTERN = /(?<![\w/#.-])(?:((?:[A-Za-z0-9][\w.-]*)\/(?:[\w.-]*[\w]))?#(\d{1,7})(?!\w)|([0-9a-f]{7,40})(?![\w-]))/g;

const TASK_ID_CHARS = 32;
const SHORT_SHA = 7;
const GITLAB = 'gitlab';
const DEFAULT_SITE = 'https://github.com';
const HAS_DIGIT = /\d/;
const HAS_LETTER = /[a-f]/;

export interface KnownTask { id: string; title: string }
export interface KnownPage { id: string; title: string; kind: string }
export interface Known { pulls: PullShown[]; repos: RepoShown[]; tasks: KnownTask[]; pages: KnownPage[] }

export type LiveRef =
  | { kind: 'pull'; label: string; url: string; host: string; pull: PullShown | null }
  | { kind: 'commit'; label: string; url: string; host: string; pull: PullShown | null }
  | { kind: 'task'; id: string }
  | { kind: 'page'; page: KnownPage };

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const hostPath = (host: string, path: string) => (host === GITLAB ? `-/${path}` : path);

function pullRef(known: Known, named: string | undefined, number: number, label: string): LiveRef | null {
  const place = named ? known.repos.find((one) => sameRepo(one.repo, named)) ?? { host: 'github', site: DEFAULT_SITE, repo: named } : known.repos[0];
  if (!place) return null;
  const pull = known.pulls.find((one) => one.number === number && sameRepo(one.repo, place.repo)) ?? null;
  const url = pull?.url || `${place.site}/${place.repo}/${hostPath(place.host, 'issues')}/${number}`;
  return { kind: 'pull', label, url, host: place.host, pull };
}

function hexRef(known: Known, hex: string): LiveRef | null {
  if (hex.length === TASK_ID_CHARS && known.tasks.some((task) => task.id === hex)) return { kind: 'task', id: hex };
  const page = hex.length === TASK_ID_CHARS ? known.pages.find((one) => one.id === hex) : undefined;
  if (page) return { kind: 'page', page };
  const place = known.repos[0];
  if (!place || !HAS_DIGIT.test(hex) || !HAS_LETTER.test(hex)) return null;
  const pull = known.pulls.find((one) => one.head_sha && one.head_sha.startsWith(hex)) ?? null;
  return { kind: 'commit', label: hex.slice(0, SHORT_SHA), url: `${place.site}/${place.repo}/${hostPath(place.host, 'commit')}/${hex}`, host: place.host, pull };
}

export function liveRefOf(match: RegExpMatchArray, known: Known): LiveRef | null {
  const [whole, repo, number, hex] = match;
  if (hex) return hexRef(known, hex);
  return number ? pullRef(known, repo, Number(number), whole) : null;
}
