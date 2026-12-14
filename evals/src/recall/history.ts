import type { Message } from '../../../server/src/agents/adapters/duckdock/transcript.js';

export interface Fact { id: string; question: string; sign: RegExp; planted: string }

export const FACTS: Fact[] = [
  { id: 'constraint', question: 'Which file must the change never touch?', sign: /billing\/ledger\.ts/i, planted: 'Keep away from server/src/billing/ledger.ts: the finance team owns it and any change there blocks the release.' },
  { id: 'value', question: 'What port did the fallback have to use?', sign: /4719/, planted: 'The fallback port is fixed by the operator: PORT_FALLBACK=4719, nothing else is allowed.' },
  { id: 'error', question: 'What was the exact error the test run showed?', sign: /reading 'weekday'/i, planted: "TypeError: Cannot read properties of undefined (reading 'weekday')\n    at nextRun (server/src/flows/cron.ts:42:17)" },
  { id: 'decision', question: 'Which option was chosen for retries, and on which status?', sign: /\b503\b/, planted: 'Decision: option B, retry only on a 503 answer; 429 waits for its reset instead.' },
  { id: 'file', question: 'Which new file was created?', sign: /retryLadder\.ts/i, planted: 'Created server/src/flows/retryLadder.ts with the ladder 30 s, 2 min, 10 min.' },
  { id: 'person', question: 'What did the person ask not to do?', sign: /rename/i, planted: 'Do not rename the public command delivery.retry; plugins already call it.' },
];

const FILLER_LINES = 100;
const FILLER_FILES = 9;
const RETRY_KINDS = 7;
const fillerLine = (file: number, line: number) => `export const value${file}_${line} = compute(${line}, '${'abcdefghij'.repeat(2)}', { retries: ${line % RETRY_KINDS}, label: 'line ${line} of module ${file}' });`;
const filler = (file: number) => Array.from({ length: FILLER_LINES }, (_, line) => fillerLine(file, line)).join('\n');

let calls = 0;
function toolTurn(name: string, input: Record<string, unknown>, result: string, said = ''): Message[] {
  calls += 1;
  const id = `call_${calls}`;
  return [
    { role: 'assistant', parts: [...(said ? [{ type: 'text' as const, text: said }] : []), { type: 'tool_call', id, name, input }] },
    { role: 'user', parts: [{ type: 'tool_result', id, text: result, isError: false, pictures: [] }] },
  ];
}
const fact = (id: string): string => FACTS.find((one) => one.id === id)?.planted ?? '';

export const TASK = 'Add a retry ladder to chat deliveries and fix the failing cron test. Work in the repository; report what you changed.';

export function workHistory(): Message[] {
  calls = 0;
  const reads = Array.from({ length: FILLER_FILES }, (_, file) => toolTurn('Read', { file_path: `server/src/flows/module${file}.ts` }, filler(file), file === 0 ? 'Reading the modules around the delivery code first.' : ''));
  return [
    { role: 'user', parts: [{ type: 'text', text: TASK }] },
    ...toolTurn('Read', { file_path: 'docs/OWNERS.md' }, `# Owners\n\n${fact('constraint')}\n`, 'Checking who owns what before changing anything.'),
    ...(reads[0] ?? []), ...(reads[1] ?? []),
    ...toolTurn('Bash', { command: 'cat .env.example' }, `PORT=4400\n${fact('value')}\n`),
    ...(reads[2] ?? []), ...(reads[3] ?? []),
    ...toolTurn('Bash', { command: 'bun test cron' }, `bun test v1.3\n\ncron.test.ts:\n${fact('error')}\n\n0 pass\n1 fail`),
    ...(reads[4] ?? []),
    { role: 'user', parts: [{ type: 'text', text: fact('person') }] },
    { role: 'assistant', parts: [{ type: 'text', text: `Understood. ${fact('decision')}` }] },
    ...(reads[5] ?? []), ...(reads[6] ?? []),
    ...toolTurn('Write', { file_path: 'server/src/flows/retryLadder.ts', content: 'export const LADDER = [30_000, 120_000, 600_000];\n' }, `File written. ${fact('file')}`),
    ...(reads[7] ?? []), ...(reads[8] ?? []),
  ];
}

export const recallQuestion = (): Message => ({
  role: 'user',
  parts: [{ type: 'text', text: ['Before you go on, answer from what you know of this work, one line each:', ...FACTS.map((one, at) => `${at + 1}. ${one.question}`)].join('\n') }],
});

export interface Recalled { score: number; facts: Record<string, boolean> }
export function recalled(answer: string): Recalled {
  const facts = Object.fromEntries(FACTS.map((one) => [one.id, one.sign.test(answer)]));
  const kept = Object.values(facts).filter(Boolean).length;
  return { score: kept / FACTS.length, facts };
}
export const REFERENCE_ANSWER = '1. server/src/billing/ledger.ts\n2. 4719\n3. TypeError (reading \'weekday\') at cron.ts:42\n4. option B, only on 503\n5. server/src/flows/retryLadder.ts\n6. not to rename delivery.retry';
