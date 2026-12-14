import { resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { Command } from 'commander';
import { chatBanner } from '../lib/banner.js';
import { isLoopback, place, serverUrl } from '../lib/env.js';
import { Expected } from '../lib/output.js';
import { release } from '../lib/version.js';
import { chat, language, listen, runCommand, state, type Event, type Project, type State } from '../chat/client.js';
import { Desk } from '../chat/desk.js';
import { parseKeys } from '../chat/keys.js';
import { Stream } from '../chat/markdown.js';
import { ChatSession } from '../chat/session.js';
import { ink, otherLine, personLine, stepLine } from '../chat/view.js';
import { useLanguage, w } from '../chat/words.js';

const LEAD_RUNTIME = 'claude-code';
const CONNECTION_SETTING = 'chat_connection';

export const chatHere = () => process.stdin.isTTY === true && process.stdout.isTTY === true;

const inside = (folder: string, path: string) => { const root = resolve(folder); return path === root || path.startsWith(`${root}${sep}`); };
const names = (projects: Project[]) => projects.map((p) => p.name).join(', ');

async function chosenProject(projects: Project[], wanted: string | undefined, ask: boolean): Promise<Project> {
  if (!projects.length) throw new Expected(w().noProjects);
  if (wanted) {
    const found = projects.find((p) => p.id === wanted || p.name.toLowerCase() === wanted.toLowerCase());
    if (!found) throw new Expected(w().noSuchProject(wanted, names(projects)));
    return found;
  }
  const here = process.cwd();
  const [closest] = projects.filter((p) => p.repo_path && inside(p.repo_path, here)).sort((a, b) => b.repo_path.length - a.repo_path.length);
  if (closest) return closest;
  const [only] = projects;
  if (projects.length === 1 && only) return only;
  if (!ask) throw new Expected(w().needProject(names(projects)));
  projects.forEach((p, i) => console.log(`  ${i + 1}. ${p.name}  ${p.repo_path}`));
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await reader.question(`${w().pickProject} `);
  reader.close();
  const picked = projects[Number(answer.trim()) - 1];
  if (!picked) throw new Expected(w().needProject(names(projects)));
  return picked;
}

async function connectionName(first: State): Promise<string> {
  const set = await runCommand<{ value: string }[]>('config.get', { key: CONNECTION_SETTING }).then((list) => list[0]?.value ?? '', () => '');
  const lead = (first.connections ?? []).filter((c) => !c.runtime || c.runtime === LEAD_RUNTIME);
  return (lead.find((c) => c.id === set) ?? lead[0])?.name ?? '';
}

async function opened(wanted: string | undefined, ask: boolean): Promise<Desk> {
  useLanguage(await language());
  const first = await state();
  const desk = new Desk(await chosenProject(first.projects, wanted, ask), first);
  await desk.loadModels();
  return desk;
}

async function bannerOf(desk: Desk): Promise<string[]> {
  const remote = !isLoopback(new URL(serverUrl()).hostname) || !isLoopback(place().host);
  return chatBanner({
    version: `v${release()}`,
    project: desk.project.name,
    place: remote ? `${desk.project.repo_path} · ${serverUrl()}` : desk.project.repo_path,
    model: w().modelLine(desk.model, await connectionName(desk.state)),
    waiting: w().slots(desk.waiting().length, desk.running(), desk.project.slots),
    hint: w().bannerHint,
  }, process.stdout.columns || 0);
}

async function interactive(desk: Desk) {
  console.log(`${(await bannerOf(desk)).join('\n')}\n`);
  const { stdin, stdout } = process;
  let session: ChatSession | undefined;
  const leave = (code = 0) => { session?.close(); if (stdin.isTTY) stdin.setRawMode(false); stdin.pause(); process.exit(code); };
  session = new ChatSession(desk, stdout, () => leave());
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => leave());
  process.on('uncaughtException', (e) => { session?.close(); console.error(e); process.exit(1); });
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  let pasting: string | null = null;
  let working = Promise.resolve();
  stdin.on('data', (chunk: string) => {
    const parsed = parseKeys(chunk, pasting);
    pasting = parsed.pasting;
    const current = session;
    if (!current) return;
    working = working.then(async () => { for (const key of parsed.keys) await current.key(key); }).catch((e) => current.fail(e));
  });
  await session.open();
}

async function plain(desk: Desk) {
  const stream = new Stream(ink);
  let ended: (() => void) | null = null;
  const print = (lines: string[]) => { if (lines.length) console.log(lines.join('\n')); };
  const on = (event: Event) => {
    if (event.type === 'chat' && event.message.project_id === desk.project.id) {
      const line = event.message;
      if (line.role === 'agent') print(stream.said(line.text));
      else if (line.role === 'tool') print([stepLine(line.text, 'unknown')]);
      else if (line.role === 'user') print(['', ...personLine(line.text)]);
      else print(otherLine(line));
    } else if (event.type === 'chat_question' && event.project_id === desk.project.id && event.question) {
      print([w().plainQuestion]);
      void chat.dismiss(desk.project.id, event.question.id).catch(() => undefined);
    } else if (event.type === 'chat_busy' && event.project_id === desk.project.id && !event.busy) ended?.();
  };
  const listening = listen(on, () => undefined);
  const reader = createInterface({ input: process.stdin });
  for await (const said of reader) {
    const text = said.trim();
    if (!text) continue;
    const done = new Promise<void>((resolve) => { ended = resolve; });
    await chat.send(desk.project.id, text, false);
    await done;
  }
  listening.stop();
}

export function registerChat(program: Command) {
  program.command('chat').description('Talk to the lead agent of a project here in the terminal; lines read from a pipe are sent one by one')
    .option('--project <name>', 'The project to open (default: the one this folder belongs to)')
    .action(async (opts: { project?: string }) => {
      const desk = await opened(opts.project, chatHere());
      if (chatHere()) await interactive(desk); else await plain(desk);
    });
}
