import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { aiMentions, headerProblem, messageProblems } from '../server/src/platform/commitRules.js';

const RECORD_SEPARATOR = '\u001e';

const report = (where: string, problems: string[]): boolean => {
  for (const problem of problems) console.error(`${where}: ${problem}`);
  return problems.length === 0;
};

const checkFile = (path: string): boolean => report('commit message', messageProblems(readFileSync(path, 'utf8')));

const checkRange = (range: string): boolean => {
  const log = spawnSync('git', ['log', `--format=%h %an%x1f%B${RECORD_SEPARATOR}`, range], { encoding: 'utf8' });
  if (log.status !== 0) return report(range, [log.stderr.trim()]);
  let ok = true;
  for (const entry of log.stdout.split(RECORD_SEPARATOR)) {
    const text = entry.trim();
    if (!text) continue;
    const [hash = '', ...rest] = text.split(' ');
    const [author = '', message = ''] = rest.join(' ').split('\u001f');
    ok = report(`commit ${hash}`, messageProblems(message, author)) && ok;
  }
  return ok;
};

const checkPullRequest = (): boolean => {
  const title = process.env.PR_TITLE ?? '';
  const body = process.env.PR_BODY ?? '';
  const shape = headerProblem(title, process.env.PR_AUTHOR ?? '');
  const problems = [
    ...(shape ? [`title: ${shape}`] : []),
    ...aiMentions(`${title}\n${body}`).map((finding) => `"${finding.line.trim()}" ${finding.reason}`),
  ];
  return report('pull request', problems);
};

const [mode, value] = process.argv.slice(2);
const ok = mode === '--range' && value ? checkRange(value) : mode === '--pull-request' ? checkPullRequest() : mode ? checkFile(mode) : false;
if (!mode) console.error('usage: commit-message.ts <message file> | --range <base..head> | --pull-request');
process.exit(ok ? 0 : 1);
