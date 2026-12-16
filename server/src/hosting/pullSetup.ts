import { basename } from 'node:path';
import type { Project } from '../db.js';
import { mayManage, type Actor } from '../platform/command.js';
import { programRuns, signInLine } from '../people/auth.js';
import { appReady, cliLogin } from '../services/hostCommands.js';
import { builtInApp } from '../services/hostApps.js';
import type { PullAccessStep, PullRemoteStep, PullSetupStep } from '../shapes/pulls.shared.js';
import { GITHUB } from './github.js';
import { reposOf, syncConnection, type RepoOfProject } from './repos.js';

const FIRST_REMOTE = 'origin';
const SECOND_REMOTE = 'github';
const OWNER_PLACEHOLDER = 'OWNER';
const PLAIN_WORD = /^[\w./@:-]+$/;
const shellWord = (word: string): string => (PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

function remoteStep(project: Pick<Project, 'repo_path'>, repos: RepoOfProject[], login: string): PullRemoteStep {
  const name = basename(project.repo_path);
  const remote = repos.some((one) => one.remote === FIRST_REMOTE) ? SECOND_REMOTE : FIRST_REMOTE;
  const folder = shellWord(project.repo_path);
  const others = [...new Map(repos.map((one) => [one.remote, { remote: one.remote, host: new URL(one.site).host }])).values()];
  return {
    kind: 'remote', folder: project.repo_path, others,
    add: `git -C ${folder} remote add ${remote} ${builtInApp(GITHUB).site}/${shellWord(login || OWNER_PLACEHOLDER)}/${shellWord(name)}.git`,
    create: `gh repo create ${shellWord(name)} --private --source ${folder} --remote ${remote} --push`,
  };
}

async function accessStep(actor: Actor): Promise<PullAccessStep> {
  const site = builtInApp(GITHUB).site;
  const app = appReady(GITHUB, site).ready;
  if (!mayManage(actor)) return { kind: 'access', app, gh: null };
  const installed = await programRuns(GITHUB);
  return { kind: 'access', app, gh: { installed, login: installed ? await cliLogin(GITHUB, site) : '', sign_in: signInLine(GITHUB) } };
}

export async function pullSetupSteps(project: Pick<Project, 'id' | 'repo_path'>, actor: Actor): Promise<PullSetupStep[]> {
  const repos = await reposOf(project);
  const github = repos.filter((one) => one.host === GITHUB);
  const sites = github.length ? [...new Set(github.map((one) => one.site))] : [builtInApp(GITHUB).site];
  const reached = sites.every((site) => syncConnection(GITHUB, site));
  const access = reached ? null : await accessStep(actor);
  const remote = github.length ? null : remoteStep(project, repos, access?.gh?.login ?? '');
  return [remote, access].filter((step): step is PullSetupStep => step !== null);
}
