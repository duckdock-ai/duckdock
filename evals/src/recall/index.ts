import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compact, estimate, keptFrom, keptTokens, prunedContext, prunedEnough } from '../../../server/src/agents/adapters/duckdock/compaction.js';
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

export interface RecallTrial { compacted: Recalled; cheap: Recalled; full: Recalled; before: number; after: number; cheapAfter: number; cheapSummary: boolean }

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

async function cheapStage(port: ModelPort, model: string, history: Message[]): Promise<{ context: Message[]; summary: boolean }> {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-recall-'));
  try {
    let saved = 0;
    const cut = prunedContext(history, EVAL_WINDOW, (text) => { saved += 1; const file = join(folder, `result-${saved}.txt`); writeFileSync(file, text); return file; });
    if (prunedEnough(cut.after, EVAL_WINDOW)) return { context: cut.context, summary: false };
    return { context: (await compacted(port, model, cut.context, EVAL_WINDOW)).context, summary: true };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

export async function recallTrial(port: ModelPort, model: string, window: number): Promise<RecallTrial> {
  const history = workHistory();
  if (keptFrom(history, keptTokens(EVAL_WINDOW)) <= lastPlanted(history)) throw new Error('the kept tail holds a planted fact, so it would be recalled without the account');
  if (estimate(history) + OUTPUT_TOKENS > window) throw new Error('the whole history does not fit the window, so the run without compaction would be cut');
  const done = await compacted(port, model, history, EVAL_WINDOW);
  const cheap = await cheapStage(port, model, history);
  return {
    compacted: recalled(await answerOf(port, model, done.context)), cheap: recalled(await answerOf(port, model, cheap.context)), full: recalled(await answerOf(port, model, history)),
    before: estimate(history), after: done.after, cheapAfter: estimate(cheap.context), cheapSummary: cheap.summary,
  };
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
    console.log(`trial ${at + 1}: summary ${pct(one.compacted.score)} (${one.before} → ${one.after} tokens), cheap stage ${pct(one.cheap.score)} (→ ${one.cheapAfter} tokens${one.cheapSummary ? ', then a summary' : ', no summary'}), whole history ${pct(one.full.score)}`);
  }
  console.log(`\n${model}, ${trials} trials, compacted as in a ${EVAL_WINDOW}-token window (the model has ${window})`);
  const rate = (pick: (r: RecallTrial) => Recalled, id?: string) => pct(mean(results.map((r) => (id === undefined ? pick(r).score : pick(r).facts[id] ? 1 : 0))));
  console.log(`recall: summary ${rate((r) => r.compacted)}, cheap stage ${rate((r) => r.cheap)}, whole history ${rate((r) => r.full)}`);
  for (const fact of FACTS) console.log(`  ${fact.id.padEnd(FACT_COLUMN)} summary ${rate((r) => r.compacted, fact.id)}, cheap ${rate((r) => r.cheap, fact.id)}, whole ${rate((r) => r.full, fact.id)}`);
}

if (import.meta.main) await main();
