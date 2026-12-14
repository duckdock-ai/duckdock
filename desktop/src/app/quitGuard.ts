import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DesktopText } from './i18n.js';

export const WORK_COMMAND = 'agent.working';
export const LOCAL_KEY_FILE = 'local.key';
export const LOCAL_HEADER = 'x-duckdock-local';
const WORK_ANSWER_MS = 3_000;
const MAX_LISTED = 4;

const ActiveWorkShape = z.object({
  tasks: z.array(z.object({ id: z.string(), title: z.string() })),
  lead_turns: z.number().int().min(0),
});
export type ActiveWork = z.infer<typeof ActiveWorkShape>;
const WorkAnswer = z.object({ output: ActiveWorkShape });

export async function activeWork(url: string, home: string): Promise<ActiveWork> {
  const key = readFileSync(join(home, LOCAL_KEY_FILE), 'utf8').trim();
  const answer = await fetch(`${url}/api/commands/${WORK_COMMAND}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [LOCAL_HEADER]: key },
    body: '{}',
    signal: AbortSignal.timeout(WORK_ANSWER_MS),
  });
  if (!answer.ok) throw new Error(`${WORK_COMMAND} answered ${answer.status}`);
  return WorkAnswer.parse(await answer.json()).output;
}

export interface QuitPrompt { message: string; detail: string; buttons: readonly [string, string] }
export const KEEP_RUNNING = 0;
export const QUIT_ANYWAY = 1;

export function quitPromptFor(work: ActiveWork, text: DesktopText): QuitPrompt | null {
  if (work.tasks.length + work.lead_turns === 0) return null;
  const listed = work.tasks.slice(0, MAX_LISTED).map((task) => `• ${task.title}`);
  const rest = work.tasks.length - listed.length;
  const lines = [...listed, ...(rest > 0 ? [`• ${text.moreTasks(rest)}`] : [])];
  return { message: text.stillWorking(work.tasks.length, work.lead_turns), detail: [...(lines.length ? [...lines, ''] : []), text.quitStopsAgents].join('\n'), buttons: [text.keepRunning, text.quitAnyway] };
}

export interface QuitSteps {
  serverUp: () => boolean;
  handingOff: () => boolean;
  ask: () => Promise<boolean>;
  decided: () => void;
  kept: () => void;
  stop: () => Promise<void>;
  finalQuit: () => void;
}

export interface QuitEvent { preventDefault: () => void }

export function createQuitFlow(steps: QuitSteps) {
  let state: 'open' | 'holding' | 'released' = 'open';
  const agreed = () => (steps.handingOff() ? Promise.resolve(true) : steps.ask().catch(() => true));
  async function finish() {
    if (!(await agreed())) { state = 'open'; steps.kept(); return; }
    steps.decided();
    try { await steps.stop(); }
    finally { state = 'released'; steps.finalQuit(); }
  }
  return (event: QuitEvent) => {
    if (state === 'released') return;
    if (state === 'holding') { event.preventDefault(); return; }
    if (!steps.serverUp()) { state = 'released'; steps.decided(); return; }
    event.preventDefault();
    state = 'holding';
    void finish();
  };
}
