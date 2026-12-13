const SSH_REMOTE = /^[^@/]+@([^:/]+):(.+)$/;
const GIT_SUFFIX = /\.git$/;

export function repoWebUrl(remote: string): string | null {
  const ssh = SSH_REMOTE.exec(remote);
  if (ssh) return `https://${ssh[1] ?? ''}/${(ssh[2] ?? '').replace(GIT_SUFFIX, '')}`;
  try {
    const url = new URL(remote);
    if (!['http:', 'https:', 'ssh:'].includes(url.protocol)) return null;
    return `https://${url.hostname}${url.pathname.replace(GIT_SUFFIX, '').replace(/\/$/, '')}`;
  } catch { return null; }
}

const TREE_PATHS: [RegExp, string][] = [[/gitlab/i, '/-/tree/'], [/bitbucket/i, '/src/']];
const DEFAULT_TREE_PATH = '/tree/';
const COMMIT_PATHS: [RegExp, string][] = [[/gitlab/i, '/-/commit/'], [/bitbucket/i, '/commits/']];
const DEFAULT_COMMIT_PATH = '/commit/';
const pathFor = (web: string, paths: [RegExp, string][], fallback: string) => { const host = new URL(web).hostname; return paths.find(([pattern]) => pattern.test(host))?.[1] ?? fallback; };

export function branchWebUrl(remote: string, branch: string): string | null {
  const web = repoWebUrl(remote);
  if (!web) return null;
  return `${web}${pathFor(web, TREE_PATHS, DEFAULT_TREE_PATH)}${branch.split('/').map(encodeURIComponent).join('/')}`;
}

export function commitWebUrl(remote: string, commit: string): string | null {
  const web = repoWebUrl(remote);
  return web ? `${web}${pathFor(web, COMMIT_PATHS, DEFAULT_COMMIT_PATH)}${commit}` : null;
}
