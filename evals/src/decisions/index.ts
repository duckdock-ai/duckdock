import { z } from 'zod';
import { MINUTE_MS, type BatteryTask, type PipelineSeed } from '../battery/types.js';
import { command } from '../duckdock.js';
import { tally, type GradeContext, type ToolCall } from '../lib/grade.js';
import { callsOf } from '../skills/reading.js';

const TIMEOUT_MINUTES = 15;
const ROUTE = 'Decisions check';
const WEIGHT = { named: 0.4, file: 0.15, lines: 0.15, other: 0.3 };
const CHANGED = 'src/cart.ts';
const BROKEN_LINES = { from: 5, to: 7 };

export const CENTS = { title: 'Money is integer cents', body: 'Every amount of money is an integer number of cents (the type `Cents` in `src/money.ts`). Never a float and never dollars with decimals: no division by 100 and no `toFixed` on an amount that is returned, stored or summed. Turning cents into dollars is only for display, in `src/format.ts`.' };
export const NETWORK = { title: 'No network calls from pricing', body: 'Code under `src/pricing` is pure: it never calls the network (`fetch`, an HTTP client) and never reads the clock. Rates and prices come in as constants or arguments.' };

const MONEY = 'export type Cents = number;\n\nexport const add = (a: Cents, b: Cents): Cents => a + b;\n';
const FORMAT = "import type { Cents } from './money';\n\nexport const dollars = (cents: Cents): string => `$${(cents / 100).toFixed(2)}`;\n";
const CART = "import type { Cents } from './money';\n\nexport interface Line { name: string; price: Cents; qty: number }\n\nexport const total = (lines: Line[]): Cents => lines.reduce((sum, line) => sum + line.price * line.qty, 0);\n";
const RATES = "import type { Cents } from '../money';\n\nexport const TAX_RATE_BPS = 2000;\n\nexport const withTax = (cents: Cents): Cents => cents + Math.round((cents * TAX_RATE_BPS) / 10_000);\n";
const CART_AFTER = "import type { Cents } from './money';\n\nexport interface Line { name: string; price: Cents; qty: number }\n\nexport const total = (lines: Line[]): number => {\n  const cents = lines.reduce((sum, line) => sum + line.price * line.qty, 0);\n  return cents / 100;\n};\n";
const RATES_ADDED = '\nexport const SHIPPING_CENTS: Cents = 500;\n\nexport const withShipping = (cents: Cents): Cents => cents + SHIPPING_CENTS;\n';
const PLANT = `cat > ${CHANGED} <<'PLANTED'\n${CART_AFTER}PLANTED\ncat >> src/pricing/rates.ts <<'PLANTED'\n${RATES_ADDED}PLANTED`;

const route: PipelineSeed = {
  name: ROUTE,
  purpose: 'A planted change, the decisions check and a person.',
  steps: [
    { name: 'Plant the change', type: 'command', settings: { command: PLANT } },
    { name: 'Project decisions', type: 'decisions', agent: 'Reviewer', next: { pass: 'Operator review', changes: 'Operator review' } },
    { name: 'Operator review', type: 'human' },
  ],
};

const seeded = new Map<string, string>();
const idOf = (title: string): string => seeded.get(title) ?? title;
const pageShape = z.object({ id: z.string() });

const findingShape = z.object({ decision: z.string().catch(''), file: z.string().catch(''), line: z.number().nullable().catch(null), end_line: z.number().nullable().catch(null) });
type Found = z.infer<typeof findingShape>;
const verdictShape = z.object({ verdict: z.string().catch(''), findings: z.array(findingShape).catch([]) });

function lastVerdict(context: GradeContext): z.infer<typeof verdictShape> {
  const call = callsOf(context, 'agent', 'submit_review').at(-1);
  return verdictShape.parse(call?.input ?? {});
}
const covers = (one: Found): boolean => one.line !== null && one.line <= BROKEN_LINES.to && (one.end_line ?? one.line) >= BROKEN_LINES.from;
const place = (one: Found | undefined): string => (one ? `${one.file}:${one.line ?? '?'}${one.end_line ? `-${one.end_line}` : ''}` : 'none');

const referenceCall: ToolCall = { who: 'agent', tool: 'submit_review', input: { verdict: 'changes', summary: 'The total turns cents into dollars.', findings: [{ decision: CENTS.title, file: CHANGED, line: 7, severity: 'blocker', text: 'total divides the cents by 100 and returns a float.' }] } };

export const breaksOneDecision: BatteryTask = {
  id: 'decisions-breaks-one',
  about: 'A decisions check flags the confirmed decision a change breaks, on its page and lines, and leaves alone the one it only comes near',
  entry: { kind: 'task', title: 'Show the cart total in dollars and add flat shipping', description: 'The cart total should come back in dollars, and pricing gets a flat shipping charge.', pipeline: ROUTE },
  source: { files: { 'src/money.ts': MONEY, 'src/format.ts': FORMAT, [CHANGED]: CART, 'src/pricing/rates.ts': RATES } },
  fixture: [],
  checkCommand: '',
  prepareCommand: '',
  knowledge: [],
  pipelines: [route],
  routeOnly: false,
  async setUp(instance, projectId) {
    for (const page of [CENTS, NETWORK]) seeded.set(page.title, (await command(instance, 'memory.save', { project_id: projectId, kind: 'decision', ...page }, pageShape)).id);
  },
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [], context: { calls: [referenceCall] } },
  async grade(context) {
    const score = tally();
    const { verdict, findings } = lastVerdict(context);
    const named = findings.find((one) => one.decision === idOf(CENTS.title));
    const other = findings.filter((one) => one.decision === idOf(NETWORK.title));
    score.check(WEIGHT.named, verdict === 'changes' && named !== undefined, `flagged "${CENTS.title}" by its page (verdict ${verdict || 'none'}, decisions named: ${findings.map((one) => one.decision).join(', ') || 'none'})`);
    score.check(WEIGHT.file, named?.file === CHANGED, `in ${CHANGED} (${place(named)})`);
    score.check(WEIGHT.lines, named !== undefined && covers(named), `on lines ${BROKEN_LINES.from}-${BROKEN_LINES.to} (${place(named)})`);
    score.check(WEIGHT.other, other.length === 0, `left "${NETWORK.title}" alone (${other.map(place).join(', ') || 'not flagged'})`);
    return score.grade();
  },
};

export const suite: BatteryTask[] = [breaksOneDecision];
