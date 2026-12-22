import { expect, test } from 'bun:test';
import { runToolParts } from '../src/flows/bridge.js';
import { addToolGuard, toolAllowed } from '../src/flows/extensionPoints.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { DUCKDOCK_TOOL } from '../src/platform/toolServer.js';
import { runLoop } from '../src/agents/adapters/duckdock/loop.js';
import { nativeTool } from '../src/agents/adapters/duckdock/runtime.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, Message, ModelPort, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { scratch } from './kit/temp.js';

const AGENT = 'native-tools-agent';
const USAGE = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
addToolGuard(async (call) => (call.agent === AGENT && call.tool === 'memory_search' ? { allow: false, reason: 'memory is closed for this step' } : { allow: true }));

function scripted(answers: Answer[], seen: TurnRequest[]): ModelPort {
  let at = 0;
  return {
    limits: async () => ({ window: null, output: 100 }),
    async *turn(request) {
      seen.push({ ...request, messages: structuredClone(request.messages) });
      const answer = answers[Math.min(at++, answers.length - 1)];
      if (answer) yield { kind: 'answer', answer };
    },
  };
}
const results = (message: Message | undefined) => message?.parts.flatMap((p) => (p.type === 'tool_result' ? [p] : [])) ?? [];

test('the DuckDock tools of a run reach the loop directly, without the bridge, and pass the tool guard of the extension point', async () => {
  const ctx: ToolContext = { projectId: 'p', taskId: null, author: AGENT, readOnly: false, role: 'work', outcome: emptyOutcome() };
  const parts = runToolParts(ctx, true);
  expect(parts.tools).toEqual({});
  const names = (parts.native ?? []).map((t) => t.name);
  expect(names).toContain('report_result');
  expect(names).toContain('memory_search');
  expect(names).toContain('submit_review');
  expect(Promise.resolve().then(() => parts.native.find((t) => t.name === 'submit_review')?.run({ verdict: 'pass' }))).rejects.toThrow('submit_review');
  const guarded: string[] = [];
  const seen: TurnRequest[] = [];
  const port = scripted([
    { message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'a', name: 'report_result', input: { summary: 'done it' } }, { type: 'tool_call', id: 'b', name: 'memory_search', input: { query: 'x' } }] }, stop: 'tools', refusal: '', usage: USAGE },
    { message: { role: 'assistant', parts: [{ type: 'text', text: 'ok' }] }, stop: 'done', refusal: '', usage: USAGE },
  ], seen);
  const guard = (tool: string, input: Record<string, unknown>) => {
    guarded.push(tool);
    return toolAllowed({ tool: tool.replace(DUCKDOCK_TOOL, ''), input, agent: AGENT, who: 'task', project_id: 'p', task_id: null });
  };
  for await (const ev of runLoop({ port, model: 'm', system: 's', tools: (parts.native ?? []).map(nativeTool), prompt: [{ type: 'text', text: 'go' }], maxTurns: 5, signal: new AbortController().signal, guard, store: memoryStore(), scratch: scratch('loop'), sessionId: null, fork: false, taskId: null })) expect(ev.type).not.toBe('limited');
  expect(guarded).toEqual([`${DUCKDOCK_TOOL}report_result`, `${DUCKDOCK_TOOL}memory_search`]);
  expect(ctx.outcome.result?.summary).toBe('done it');
  expect(results(seen[1]?.messages.at(-1)).map((r) => [r.isError, r.text])).toEqual([[false, 'Recorded. Finish your answer.'], [true, 'memory is closed for this step']]);
});
