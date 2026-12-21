import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Edit } from '../lib/fixture.js';
import { runTest, tally, type GradeContext, type ToolCall } from '../lib/grade.js';
import { MINUTE_MS, type BatteryTask, type ScriptedTurn } from '../battery/types.js';
import { SHOP_FILES } from './shop.js';

const TIMEOUT_MINUTES = 12;
const HIDDEN_FILE = 'test/hidden-map-eval.test.ts';
const ROOT = '.';
const TEST_PLACE = /^test\//;
const MAP_TOOL = /(^|__)map_/;
const WEIGHT = { solved: 0.6, place: 0.2, narrow: 0.2 };
const IMPORTS = [
  "import { expect, test } from 'bun:test';",
  "import { discountFor } from '../src/pricing/rules.js';",
  "import { taxFor } from '../src/pricing/tax.js';",
  "import { totalOf } from '../src/pricing/total.js';",
  "import { invoiceOf } from '../src/checkout/invoice.js';",
  "import { shippingFor } from '../src/checkout/shipping.js';",
  "import { LABELS } from '../src/ui/labels.js';",
  "const guest = { id: 'g', tier: 'guest' as const };",
  "const member = { id: 'm', tier: 'member' as const };",
  "const hundred = { id: 'o', customer: guest, lines: [{ sku: 'lamp', price: 100, quantity: 1 }] };",
  'void [discountFor, taxFor, totalOf, invoiceOf, shippingFor, LABELS, member, hundred];',
].join('\n');

export interface MapCase { id: string; about: string; title: string; description: string; places: string[]; hidden: string; edits: Edit[]; search: string }

export const mapCallsOf = (context: GradeContext): number => Object.entries(context.tools).filter(([name]) => MAP_TOOL.test(name)).reduce((sum, [, count]) => sum + count, 0);

async function hiddenRun(checkout: string, hidden: string) {
  writeFileSync(join(checkout, HIDDEN_FILE), `${IMPORTS}\n\n${hidden}\n`);
  return runTest(checkout, HIDDEN_FILE, ROOT);
}

function scriptOf(one: MapCase): ScriptedTurn[] {
  return [
    { calls: [{ name: 'map_search', input: { query: one.search } }] },
    { calls: [...new Set(one.edits.map((edit) => edit.file))].map((file) => ({ name: 'Read', input: { file_path: file } })) },
    ...one.edits.map((edit): ScriptedTurn => ({ calls: [{ name: 'Edit', input: { file_path: edit.file, old_string: edit.from, new_string: edit.to } }] })),
    { calls: [{ name: 'Bash', input: { command: 'bun test' } }] },
    { calls: [{ name: 'report_result', input: { summary: `${one.title}: changed ${one.places.join(', ')}.`, checks: [{ command: 'bun test', passed: true }] } }] },
    { text: 'Done.' },
  ];
}

const searchCall = (one: MapCase): ToolCall => ({ who: 'agent', tool: 'map_search', input: { query: one.search } });

function taskOf(one: MapCase): BatteryTask {
  return {
    id: `map-${one.id}`,
    about: one.about,
    entry: { kind: 'task', title: one.title, description: one.description },
    source: { files: SHOP_FILES },
    fixture: [],
    checkCommand: 'bun test',
    knowledge: [],
    pipelines: [],
    routeOnly: false,
    timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
    script: scriptOf(one),
    reference: { edits: one.edits, context: { changed: one.places, tools: { map_search: 1 }, calls: [searchCall(one)] } },
    async grade(context) {
      const score = tally();
      const run = await hiddenRun(context.checkout, one.hidden);
      const total = run.passed.length + run.failed.length;
      score.add(WEIGHT.solved, total ? run.passed.length / total : 0, `hidden test: ${run.passed.length} of ${total} passed`);
      const code = context.changed.filter((file) => !TEST_PLACE.test(file));
      score.check(WEIGHT.place, one.places.every((file) => code.includes(file)), `changed the places (${one.places.join(', ')})`);
      score.check(WEIGHT.narrow, code.length > 0 && code.every((file) => one.places.includes(file)), `changed nothing else (${code.join(', ') || 'nothing'}); map calls: ${mapCallsOf(context)}`);
      return score.grade();
    },
  };
}

const RULES = 'src/pricing/rules.ts';
const TAX = 'src/pricing/tax.ts';
const TOTAL = 'src/pricing/total.ts';
const ORDER = 'src/checkout/order.ts';
const INVOICE = 'src/checkout/invoice.ts';
const SHIPPING = 'src/checkout/shipping.ts';
const LABELS_FILE = 'src/ui/labels.ts';
const TOTAL_TEST = 'test/total.test.ts';

export const MAP_CASES: MapCase[] = [
  {
    id: 'discount-boundary',
    about: 'A rule fixed where it is applied, not where its words are shown: "discount" appears first in the interface labels',
    title: 'The discount starts above 100',
    description: 'Orders over 100 get a 10% discount. A customer whose order came to exactly 100 got it too, but the discount should start only above 100. Fix it.',
    places: [RULES],
    search: 'discount for an order over 100',
    hidden: "test('an order of exactly 100 gets no discount', () => expect(discountFor(100)).toBe(0));\ntest('an order of 200 gets 10%', () => expect(discountFor(200)).toBe(20));",
    edits: [{ file: RULES, from: 'subtotal >= DISCOUNT_FROM', to: 'subtotal > DISCOUNT_FROM' }],
  },
  {
    id: 'gift-wrap',
    about: 'A new option that needs two related areas: the order shape in checkout and the total in pricing',
    title: 'Gift wrapping for orders',
    description: 'Customers can now ask for gift wrapping when they order. It costs 5 and is added to the total after the discount and the tax. Add it.',
    places: [ORDER, TOTAL],
    search: 'order total',
    hidden: "test('gift wrapping adds 5 after tax', () => expect(totalOf({ ...hundred, giftWrap: true })).toBe(totalOf(hundred) + 5));",
    edits: [
      { file: ORDER, from: 'lines: OrderLine[] }', to: 'lines: OrderLine[]; giftWrap?: boolean }' },
      { file: TOTAL, from: 'export function totalOf', to: 'export const GIFT_WRAP_PRICE = 5;\n\nexport function totalOf' },
      { file: TOTAL, from: '  return cents(discounted + taxFor(discounted));', to: '  return cents(discounted + taxFor(discounted) + (order.giftWrap ? GIFT_WRAP_PRICE : 0));' },
    ],
  },
  {
    id: 'vat-everywhere',
    about: 'Find every user of a rate: the tax module, an invoice that keeps its own copy and the label that states it',
    title: 'VAT goes up to 21%',
    description: 'VAT goes up from 20% to 21%. Make the shop charge the new rate everywhere it charges VAT, and say the new rate where it tells customers.',
    places: [TAX, INVOICE, LABELS_FILE],
    search: 'VAT rate',
    hidden: "test('the tax is 21%', () => expect(taxFor(100)).toBe(21));\ntest('the invoice charges 21%', () => expect(invoiceOf(hundred).vat).toBe(21));\ntest('the label says 21%', () => expect(LABELS.vat).toContain('21%'));",
    edits: [
      { file: TAX, from: 'TAX_RATE = 0.2;', to: 'TAX_RATE = 0.21;' },
      { file: INVOICE, from: 'const VAT = 0.2;', to: 'const VAT = 0.21;' },
      { file: LABELS_FILE, from: 'VAT of 20%', to: 'VAT of 21%' },
      { file: TOTAL_TEST, from: '.toBe(24);', to: '.toBe(24.2);' },
    ],
  },
  {
    id: 'member-shipping',
    about: 'A bug whose words lead to the banner first; the fix is in the shipping rule of checkout',
    title: 'Members pay for shipping',
    description: 'Members are charged for shipping, but shipping is meant to be free for members while guests pay. Fix it.',
    places: [SHIPPING],
    search: 'shipping for members',
    hidden: "test('members ship for free', () => expect(shippingFor({ ...hundred, customer: member })).toBe(0));\ntest('guests pay for shipping', () => expect(shippingFor(hundred)).toBe(5));",
    edits: [{ file: SHIPPING, from: "order.customer.tier === 'guest'", to: "order.customer.tier === 'member'" }],
  },
];

export const suite: BatteryTask[] = MAP_CASES.map(taskOf);
