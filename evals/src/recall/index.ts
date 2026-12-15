import { compact, estimate, keptFrom, keptTokens } from '../../../server/src/agents/adapters/duckdock/compaction.js';
import { textOf, type Message, type ModelPort } from '../../../server/src/agents/adapters/duckdock/transcript.js';
import { openaiChatApi } from '../../../server/src/agents/openaiChatApi.js';
import { option } from '../lib/args.js';
import { FACTS, recallQuestion, recalled, workHistory, type Recalled } from './history.js';

const OLLAMA = 'http://127.0.0.1:11434/v1';
const DEFAULT_MODEL = 'qwen3:1.7b';
const DEFAULT_TRIALS = 3;
const OUTPUT_TOKENS = 4096;
const PERCENT = 100;
const TURN_TIMEOUT_MS = 600_000;
export const EVAL_WINDOW = 32_768;
const FACT_COLUMN = 12;
const ANSWER_SYSTEM = 'You are the coding agent doing the work in this conversation. Answer the person briefly and exactly.';

export interface RecallTrial { compacted: Recalled; full: Recalled; before: number; after: number }

async function answerOf(port: ModelPort, model: string, messages: Message[]): Promise<string> {
  let text = '';
  for await (const ev of port.turn({ model, system: ANSWER_SYSTEM, tools: [], messages: [...messages, recallQuestion()], signal: AbortSignal.timeout(TURN_TIMEOUT_MS) }, OUTPUT_TOKENS)) {
    if (ev.kind === 'answer') text = textOf(ev.answer.message);
  }
  return text;
}

async function compacted(port: ModelPort, model: string, history: Message[], window: number): Promise<{ context: Message[]; before: number; after: number }> {
  const run = compact({ port, model, signal: AbortSignal.timeout(TURN_TIMEOUT_MS), output: OUTPUT_TOKENS, context: history, inputTokens: 0, window });
  for (;;) {
    const next = await run.next();
    if (!next.done) continue;
    if (!next.value) throw new Error('the model wrote no account of the work');
    return next.value;
  }
}

const plantedIn = (message: Message) => FACTS.some((fact) => JSON.stringify(message).includes(JSON.stringify(fact.planted).slice(1, -1)));
export const lastPlanted = (history: Message[]) => history.findLastIndex(plantedIn);

export async function recallTrial(port: ModelPort, model: string, window: number): Promise<RecallTrial> {
  const history = workHistory();
  if (keptFrom(history, keptTokens(EVAL_WINDOW)) <= lastPlanted(history)) throw new Error('the kept tail holds a planted fact, so it would be recalled without the account');
  if (estimate(history) + OUTPUT_TOKENS > window) throw new Error('the whole history does not fit the window, so the run without compaction would be cut');
  const done = await compacted(port, model, history, EVAL_WINDOW);
  return { compacted: recalled(await answerOf(port, model, done.context)), full: recalled(await answerOf(port, model, history)), before: estimate(history), after: done.after };
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const pct = (value: number) => `${Math.round(value * PERCENT)}%`;

async function main() {
  const baseUrl = option('base-url') ?? OLLAMA;
  const model = option('model') ?? DEFAULT_MODEL;
  const trials = Number(option('trials') ?? DEFAULT_TRIALS);
  const port = openaiChatApi.port({ auth: 'endpoint', secret: '', base_url: baseUrl });
  const window = (await port.limits(model)).window;
  if (window === null) throw new Error(`the window of ${model} is unknown`);
  const results: RecallTrial[] = [];
  for (let at = 0; at < trials; at += 1) {
    const one = await recallTrial(port, model, window);
    results.push(one);
    console.log(`trial ${at + 1}: after compaction ${pct(one.compacted.score)}, without compaction ${pct(one.full.score)}, ${one.before} → ${one.after} tokens`);
  }
  console.log(`\n${model}, ${trials} trials, compacted as in a ${EVAL_WINDOW}-token window (the model has ${window})`);
  console.log(`recall after compaction: ${pct(mean(results.map((r) => r.compacted.score)))} (without compaction: ${pct(mean(results.map((r) => r.full.score)))})`);
  for (const fact of FACTS) console.log(`  ${fact.id.padEnd(FACT_COLUMN)} ${pct(mean(results.map((r) => (r.compacted.facts[fact.id] ? 1 : 0))))} after, ${pct(mean(results.map((r) => (r.full.facts[fact.id] ? 1 : 0))))} without`);
}

if (import.meta.main) await main();
