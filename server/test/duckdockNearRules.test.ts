import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { runLoop, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, Message, ModelPort, Part, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import { AGENT_RULES, nearRules, READS_ITSELF } from '../src/agents/adapters/projectRules.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-near-'));
afterAll(() => { rmSync(repo, { recursive: true, force: true }); });
mkdirSync(join(repo, '.git'));
mkdirSync(join(repo, 'web', 'src'), { recursive: true });
writeFileSync(join(repo, AGENT_RULES), 'Root rules.');
writeFileSync(join(repo, 'web', AGENT_RULES), 'Web rules: take components from the design system.');
writeFileSync(join(repo, 'web', 'src', 'App.tsx'), 'app');

const TOKENS = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 };
const read = (path: string): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: path, name: 'Read', input: { path } }] }, stop: 'tools', refusal: '', usage: TOKENS });
const done: Answer = { message: { role: 'assistant', parts: [{ type: 'text', text: 'done' }] }, stop: 'done', refusal: '', usage: TOKENS };
const readTool: LoopTool = { name: 'Read', description: 'Read', parallel: true, inputSchema: { type: 'object', properties: { path: { type: 'string' } } }, input: z.object({ path: z.string() }), run: () => ({ text: 'body' }) };
const texts = (message: Message | undefined): string[] => message?.parts.flatMap((part: Part) => (part.type === 'text' ? [part.text] : [])) ?? [];

test('the own runtime gives the rules of a deeper folder once, next to the first result from that folder', async () => {
  const answers = [read('README.md'), read('web/src/App.tsx'), read('web/src/App.tsx'), done];
  const seen: TurnRequest[] = [];
  let at = 0;
  const port: ModelPort = {
    limits: async () => ({ window: null, output: 1000 }),
    async *turn(request) { seen.push({ ...request, messages: structuredClone(request.messages) }); yield { kind: 'answer', answer: answers[Math.min(at++, answers.length - 1)] ?? done }; },
  };
  for await (const ev of runLoop({ port, model: 'm', system: 'sys', tools: [readTool], prompt: [{ type: 'text', text: 'go' }], maxTurns: 10, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch: repo, sessionId: null, fork: false, taskId: 't', nearRules: nearRules(repo, READS_ITSELF.nothing) })) void ev;
  expect(seen[0]?.system).toBe('sys');
  expect(texts(seen[1]?.messages.at(-1))).toEqual([]);
  expect(texts(seen[2]?.messages.at(-1)).join('')).toContain('Web rules: take components from the design system.');
  expect(texts(seen[2]?.messages.at(-1)).join('')).toContain(join('web', AGENT_RULES));
  expect(texts(seen[3]?.messages.at(-1))).toEqual([]);
  expect(seen.every((request) => request.system === 'sys')).toBe(true);
});
