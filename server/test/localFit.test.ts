import { expect, test } from 'bun:test';
import { LOCAL_CATALOG, type CatalogEntry } from '../src/local/catalog.js';
import { budgetOf, contextBytes, fitOf, ladder, needBytes, WINDOW_FLOOR_TOKENS, type Budget } from '../src/local/fit.js';
import { localCatalog } from '../src/local/localCommands.js';
import { decodeTokS, PLEASANT_DECODE_TOK_S, recommendedEntry } from '../src/local/recommend.js';
import type { MachineFacts } from '../src/platform/machine.js';
import { GIB, KIB, MIB } from '../src/platform/units.js';

const HOST_RAM_GIB = 64;
const WIDE_NATIVE = 1024 * KIB;
const MID_NATIVE = 128 * KIB;
const TOKENS_32K = 32 * KIB;
const TOKENS_128K = 128 * KIB;
const DENSE_LAYERS = 64;
const DENSE_PER_LAYER = 4096;
const HYBRID_FULL = 16;
const HYBRID_RECURRENT = 48;
const DENSE_WEIGHTS_GIB = 20;
const NON_Q8_RATIO = 64 / 34;
const SMALL_CARD_GIB = 12;
const CARD_SIZES_GIB = [8, 12, 16, 24, 32, 48];
const CARD_24_GIB = 24;
const UNIFIED_48_USABLE_GIB = 38.4;
const SWA_LAYERS = 5;
const SWA_SPAN = 1024;
const SWA_GROWTH_LIMIT = 0.6 * 8;
const SPLIT_TOLERANCE = 0.25;
const MACHINE_SIZES_GIB = [8, 16, 24, 32, 48, 64, 96, 128];
const NO_RAM = 0;
const DISCRETE_MARGIN_SHARE = 0.09;
const UNIFIED_SHARE = 0.8;
const MARGIN_FLOOR_GIB = 2;

const entry = (over: Partial<CatalogEntry> = {}): CatalogEntry => ({
  id: 'synthetic', name: 'Synthetic', description: 'A synthetic model', license: 'Apache-2.0', license_url: 'https://huggingface.co/owner/repo', license_open: true, repo: 'owner/repo', revision: '0'.repeat(40), quant: 'Q4_K_M',
  files: [{ path: 'model.gguf', size_bytes: DENSE_WEIGHTS_GIB * GIB, sha256: '0'.repeat(64) }],
  architecture: 'llama', native_window: MID_NATIVE, full_layers: DENSE_LAYERS, swa_layers: 0, swa_window: 0, recurrent_layers: 0, per_layer_f16: DENSE_PER_LAYER,
  vocab: 0, moe: false, kv_q8: true, lazy_bytes: 0, window_compute_bytes: 0, min_engine: '', quality: 1, decode_fraction: 1, recommend: true, ...over,
});
const sized = (gib: number) => [{ path: 'model.gguf', size_bytes: Math.floor(gib * GIB), sha256: '0'.repeat(64) }];
const hybrid = (over: Partial<CatalogEntry> = {}) => entry({ full_layers: HYBRID_FULL, recurrent_layers: HYBRID_RECURRENT, native_window: WIDE_NATIVE, files: sized(DENSE_WEIGHTS_GIB + 2), ...over });
const card = (vramGib: number, ramGib = HOST_RAM_GIB): Budget => ({ usable: vramGib * GIB, ram: ramGib * GIB, total: vramGib * GIB, unified: false, processorEngine: false, lazyReads: true });
const discrete = (gib: number): Budget => card((gib * GIB - Math.max(MARGIN_FLOOR_GIB * GIB, gib * GIB * DISCRETE_MARGIN_SHARE)) / GIB);
const pooled = (gib: number): Budget => ({ usable: gib * GIB * UNIFIED_SHARE, ram: NO_RAM, total: gib * GIB, unified: true, processorEngine: false, lazyReads: true });

test('full attention grows linearly with the window and recurrent state stays constant', () => {
  const dense = entry({ native_window: WIDE_NATIVE });
  expect(contextBytes(dense, 2 * TOKENS_32K) / contextBytes(dense, TOKENS_32K)).toBeCloseTo(2, 2);
  const mixed = hybrid();
  const fullOnly = entry({ full_layers: HYBRID_FULL, native_window: WIDE_NATIVE });
  expect(contextBytes(mixed, WIDE_NATIVE) - contextBytes(mixed, TOKENS_32K)).toBe(contextBytes(fullOnly, WIDE_NATIVE) - contextBytes(fullOnly, TOKENS_32K));
});

test('sliding-window layers stop growing at their window', () => {
  const swa = entry({ full_layers: 1, swa_layers: SWA_LAYERS, swa_window: SWA_SPAN });
  expect(contextBytes(swa, TOKENS_32K) / contextBytes(swa, TOKENS_32K / (SWA_GROWTH_LIMIT / UNIFIED_SHARE))).toBeLessThan(SWA_GROWTH_LIMIT);
});

test('a model whose head sizes refuse the 8-bit cache is priced at the full 16-bit cache', () => {
  expect(contextBytes(entry({ kv_q8: false }), WINDOW_FLOOR_TOKENS) / contextBytes(entry(), WINDOW_FLOOR_TOKENS)).toBeCloseTo(NON_Q8_RATIO, 3);
});

test('a model is refused only when the floor window does not fit the GPU and RAM together, never for its native window', () => {
  const big = entry({ files: sized(HOST_RAM_GIB - CARD_24_GIB + SMALL_CARD_GIB) });
  expect(fitOf(big, card(CARD_24_GIB, HOST_RAM_GIB)).verdict).not.toBe('none');
  expect(fitOf(big, card(CARD_24_GIB, SMALL_CARD_GIB)).verdict).toBe('none');
  expect(fitOf(hybrid(), card(CARD_24_GIB, SMALL_CARD_GIB)).verdict).not.toBe('none');
});

test('the overhead counts in every verdict, to the byte', () => {
  const model = hybrid({ native_window: WINDOW_FLOOR_TOKENS, files: sized(SMALL_CARD_GIB) });
  const exact: Budget = { ...card(0, 0), usable: needBytes(model, card(0), WINDOW_FLOOR_TOKENS) };
  expect(fitOf(model, exact).verdict).toBe('gpu_large');
  expect(fitOf(model, { ...exact, usable: exact.usable - 1 }).verdict).toBe('none');
  expect(fitOf(model, { ...exact, usable: exact.usable - 1, ram: GIB }).verdict).toBe('ram');
});

test('the ladder starts at the floor, ends at the native window and never more than doubles', () => {
  const rungs = ladder(WIDE_NATIVE);
  expect(rungs[0]).toBe(WINDOW_FLOOR_TOKENS);
  expect(rungs.at(-1)).toBe(WIDE_NATIVE);
  rungs.slice(1).forEach((rung, i) => { const before = rungs[i] ?? 0; expect(rung).toBeGreaterThan(before); expect(rung / before).toBeLessThanOrEqual(2); });
});

test('the window stays between the floor and the native window and never shrinks as the card grows', () => {
  for (const model of [entry(), hybrid(), entry({ moe: true, native_window: TOKENS_32K })]) {
    const windows = CARD_SIZES_GIB.map((gib) => fitOf(model, card(gib))).filter((fit) => fit.verdict !== 'none').map((fit) => fit.window);
    windows.forEach((window, i) => { expect(window).toBeGreaterThanOrEqual(Math.min(WINDOW_FLOOR_TOKENS, model.native_window)); expect(window).toBeLessThanOrEqual(model.native_window); if (i) expect(window).toBeGreaterThanOrEqual(windows[i - 1] ?? 0); });
  }
});

test('a hybrid reaches its native window where a dense model of the same size cannot', () => {
  const flat = hybrid({ per_layer_f16: DENSE_PER_LAYER / 10, files: sized(DENSE_WEIGHTS_GIB - 2) });
  const steep = entry({ per_layer_f16: DENSE_PER_LAYER * 2, native_window: WIDE_NATIVE, files: sized(DENSE_WEIGHTS_GIB - 2) });
  expect(fitOf(flat, card(CARD_24_GIB))).toMatchObject({ window: WIDE_NATIVE, spill: 0 });
  expect(fitOf(steep, card(CARD_24_GIB)).window).toBeLessThan(WIDE_NATIVE);
});

test('a dense model on a small card holds the floor and moves weights to RAM', () => {
  expect(fitOf(entry(), card(SMALL_CARD_GIB))).toMatchObject({ verdict: 'ram', window: WINDOW_FLOOR_TOKENS });
});

test('unified memory never spills: a model fits the pool or it does not', () => {
  const fit = fitOf(hybrid({ files: sized(DENSE_WEIGHTS_GIB / 2) }), { ...card(UNIFIED_48_USABLE_GIB, NO_RAM), unified: true });
  expect(fit.spill).toBe(0);
  expect(fit.need).toBeLessThanOrEqual(UNIFIED_48_USABLE_GIB * GIB);
});

test('exactly enough GPU memory for the weights is not enough: the context counts', () => {
  const model = entry();
  expect(fitOf(model, card(DENSE_WEIGHTS_GIB + MIB / GIB)).verdict).toBe('ram');
});

test('a hybrid pays context only for its full-attention layers', () => {
  const mixed = hybrid();
  const dense = entry({ full_layers: HYBRID_FULL + HYBRID_RECURRENT, native_window: WIDE_NATIVE });
  const expected = (contextBytes(dense, WINDOW_FLOOR_TOKENS) * HYBRID_FULL) / (HYBRID_FULL + HYBRID_RECURRENT);
  expect(Math.abs(contextBytes(mixed, WINDOW_FLOOR_TOKENS) - expected) / expected).toBeLessThan(SPLIT_TOLERANCE);
});

test('more GPU memory only improves the fit shape of a catalog model', () => {
  const rank = { none: 0, ram: 1, gpu: 2, gpu_large: 3 } as const;
  for (const model of LOCAL_CATALOG) {
    const shapes = CARD_SIZES_GIB.map((gib) => rank[fitOf(model, card(gib)).verdict]);
    expect(shapes).toEqual([...shapes].sort((a, b) => a - b));
  }
});

test('every recommendable catalog entry carries a quality and an honest decode fraction', () => {
  for (const model of LOCAL_CATALOG) {
    if (model.recommend) expect(model.quality).toBeGreaterThan(0);
    expect(model.decode_fraction).toBeGreaterThan(0);
    expect(model.decode_fraction).toBeLessThanOrEqual(1);
    if (!model.moe) expect(model.decode_fraction).toBe(1);
  }
});

test('a recommendation runs entirely on the GPU and fast, on every machine size', () => {
  for (const gib of MACHINE_SIZES_GIB) {
    for (const budget of [discrete(gib), pooled(gib), { ...pooled(gib), processorEngine: true }]) {
      const pick = recommendedEntry(LOCAL_CATALOG, budget);
      if (!pick) continue;
      expect(['gpu', 'gpu_large']).toContain(fitOf(pick.entry, budget).verdict);
      expect(decodeTokS(pick.entry, budget, false)).toBeGreaterThanOrEqual(PLEASANT_DECODE_TOK_S);
    }
  }
});

test('where speed allows, the highest quality model that fits and stays fast is the pick', () => {
  const budget = discrete(MACHINE_SIZES_GIB.at(-1) ?? 0);
  const fitting = LOCAL_CATALOG.filter((model) => model.recommend && fitOf(model, budget).spill === 0 && fitOf(model, budget).verdict !== 'none');
  const fast = fitting.filter((model) => decodeTokS(model, budget, false) >= PLEASANT_DECODE_TOK_S);
  const best = fast.reduce((a, b) => (b.quality > a.quality ? b : a));
  const reason = fitting.some((model) => model.quality > best.quality) ? 'speed-gated-quality' : 'best-quality-resident';
  expect(recommendedEntry(LOCAL_CATALOG, budget)).toEqual({ entry: best, reason });
});

test('every catalog model links its licence on Hugging Face, open or not', () => {
  for (const model of LOCAL_CATALOG) expect(model.license_url.startsWith('https://huggingface.co/')).toBe(true);
  expect(LOCAL_CATALOG.some((model) => !model.license_open)).toBe(true);
});

test('a model that would be too slow loses to a faster one, and the reason says so', () => {
  const slow = entry({ id: 'slow', quality: 90, files: sized(DENSE_WEIGHTS_GIB) });
  const quick = entry({ id: 'quick', quality: 10, files: sized(1), moe: true, decode_fraction: 0.1 });
  const budget = { ...pooled(HOST_RAM_GIB), processorEngine: true };
  expect(decodeTokS(slow, budget, false)).toBeLessThan(PLEASANT_DECODE_TOK_S);
  expect(recommendedEntry([slow, quick], budget)).toEqual({ entry: quick, reason: 'speed-gated-quality' });
  expect(recommendedEntry([slow], budget)).toBeNull();
  expect(recommendedEntry([{ ...quick, recommend: false }], budget)).toBeNull();
});

test('a model that only fits with weights in RAM is never recommended', () => {
  expect(recommendedEntry([entry()], card(SMALL_CARD_GIB))).toBeNull();
});

const facts = (over: Partial<MachineFacts>): MachineFacts => ({ system: 'linux', arch: 'x64', processor: 'A processor', ram_total_bytes: HOST_RAM_GIB * GIB, ram_available_bytes: HOST_RAM_GIB * GIB, gpus: [], ...over });

test('an NVIDIA card is budgeted from its own memory less the desktop margin, with RAM to spill into', () => {
  const { budget, machine } = budgetOf(facts({ gpus: [{ vendor: 'nvidia', name: 'A card', memory_bytes: CARD_24_GIB * GIB, free_bytes: null }] }));
  expect(budget).toMatchObject({ unified: false, total: CARD_24_GIB * GIB, usable: CARD_24_GIB * GIB - Math.floor(CARD_24_GIB * GIB * DISCRETE_MARGIN_SHARE), ram: HOST_RAM_GIB * GIB });
  expect(machine).toMatchObject({ memory: 'gpu', gpu_name: 'A card', gpu_known: true });
});

test('a Mac shares its memory with the model and keeps a fifth for everything else', () => {
  const { budget, machine } = budgetOf(facts({ system: 'darwin', arch: 'arm64', gpus: [{ vendor: 'apple', name: 'A chip', memory_bytes: null, free_bytes: null }] }));
  expect(budget).toMatchObject({ unified: true, ram: 0, usable: Math.floor(HOST_RAM_GIB * GIB * UNIFIED_SHARE), processorEngine: false });
  expect(machine).toMatchObject({ memory: 'unified', gpu_known: true });
});

test('without a usable GPU the processor runs the model from RAM', () => {
  const { budget, machine } = budgetOf(facts({ gpus: [{ vendor: 'other', name: 'A display chip', memory_bytes: null, free_bytes: null }] }));
  expect(budget).toMatchObject({ unified: true, processorEngine: true });
  expect(machine.memory).toBe('processor');
});

test('integrated graphics on Windows gets what Windows lets it allocate, never more than RAM', () => {
  const ram = 32 * GIB;
  const one = (memory: number) => budgetOf(facts({ system: 'win32', ram_total_bytes: ram, gpus: [{ vendor: 'intel', name: 'Graphics', memory_bytes: memory, free_bytes: null }] })).budget.total;
  expect(one(MIB * DENSE_PER_LAYER / 32)).toBe(MIB * DENSE_PER_LAYER / 32 + ram / 2);
  expect(one(ram * 2)).toBe(ram);
  const two = budgetOf(facts({ system: 'win32', ram_total_bytes: ram, gpus: [{ vendor: 'intel', name: 'A', memory_bytes: GIB, free_bytes: null }, { vendor: 'amd', name: 'B', memory_bytes: GIB, free_bytes: null }] }));
  expect(two.budget.total).toBe(ram);
  expect(two.machine.gpu_known).toBe(false);
});

test('AMD and Intel graphics load the tables a GPU engine would read from disk', () => {
  const lazy = entry({ lazy_bytes: GIB });
  const amd = budgetOf(facts({ gpus: [{ vendor: 'amd', name: 'Radeon', memory_bytes: null, free_bytes: null }] })).budget;
  const mac = budgetOf(facts({ system: 'darwin', arch: 'arm64' })).budget;
  expect(needBytes(lazy, amd, WINDOW_FLOOR_TOKENS) - needBytes(lazy, mac, WINDOW_FLOOR_TOKENS)).toBe(GIB);
});

test('the catalog names one recommendation and prices every model for the machine', () => {
  const found = localCatalog(facts({ system: 'darwin', arch: 'arm64', gpus: [{ vendor: 'apple', name: 'A chip', memory_bytes: null, free_bytes: null }] }));
  expect(found.models).toHaveLength(LOCAL_CATALOG.length);
  expect(found.models.filter((row) => row.recommended).map((row) => row.id)).toEqual(found.recommended ? [found.recommended] : []);
  for (const row of found.models) expect(row.need_bytes).toBeGreaterThan(0);
});

const DECISION_TABLE: [number, string | null, string | null][] = [
  [8, null, null],
  [16, 'qwen3.5-9b', 'qwen3.5-9b'],
  [24, 'qwen3.8-27b', 'gpt-oss-20b'],
  [32, 'qwen4-35b-a3b', 'qwen4-35b-a3b'],
  [64, 'qwen4-35b-a3b', 'qwen4-35b-a3b'],
];

test('the recommendation by machine size, for a GPU card and for unified memory', () => {
  for (const [gib, card, unified] of DECISION_TABLE) {
    expect([gib, recommendedEntry(LOCAL_CATALOG, discrete(gib))?.entry.id ?? null]).toEqual([gib, card]);
    expect([gib, recommendedEntry(LOCAL_CATALOG, pooled(gib))?.entry.id ?? null]).toEqual([gib, unified]);
  }
});

const M2_MAX_RAM = 34_359_738_368;
const LAZY_ENTRY = 'qwen4-35b-a3b';

test('on a 32 GB Mac the model that downloads more than the memory a model may use still fits, priced by the weights it holds', () => {
  const mac = facts({ system: 'darwin', arch: 'arm64', ram_total_bytes: M2_MAX_RAM, gpus: [{ vendor: 'apple', name: 'Apple M2 Max', memory_bytes: null, free_bytes: null }] });
  const found = localCatalog(mac);
  const row = found.models.find((one) => one.id === LAZY_ENTRY);
  const entry = LOCAL_CATALOG.find((one) => one.id === LAZY_ENTRY);
  expect(row && entry).toBeTruthy();
  if (!row || !entry) return;
  expect(row.download_bytes).toBeGreaterThan(found.machine.usable_bytes);
  expect(row.weights_bytes).toBe(row.download_bytes - entry.lazy_bytes);
  expect(row.need_bytes).toBeGreaterThan(row.weights_bytes);
  expect(row.need_bytes).toBeLessThanOrEqual(found.machine.usable_bytes);
  expect(row.verdict).toBe('gpu');
  const amd = budgetOf(facts({ ram_total_bytes: M2_MAX_RAM, gpus: [{ vendor: 'amd', name: 'Radeon', memory_bytes: null, free_bytes: null }] })).budget;
  expect(fitOf(entry, amd).verdict).toBe('none');
});

test('each model that fits carries its expected speed, and a model in RAM is never fast', () => {
  const found = localCatalog(facts({ system: 'darwin', arch: 'arm64', ram_total_bytes: M2_MAX_RAM, gpus: [{ vendor: 'apple', name: 'Apple M2 Max', memory_bytes: null, free_bytes: null }] }));
  expect(new Set(found.models.filter((row) => row.verdict !== 'none').map((row) => row.speed)).size).toBeGreaterThan(1);
  const spilled = localCatalog(facts({ ram_total_bytes: HOST_RAM_GIB * GIB, gpus: [{ vendor: 'nvidia', name: 'A card', memory_bytes: SMALL_CARD_GIB * GIB, free_bytes: null }] }));
  for (const row of spilled.models.filter((one) => one.verdict === 'ram')) expect(row.speed).not.toBe('fast');
});

test('the catalog lists every model that fits first, fast before slow and then by quality, and the ones that do not fit after them', async () => {
  const { LOCAL_CATALOG } = await import('../src/local/catalog.js');
  const { SPEEDS } = await import('../src/local/local.shared.js');
  const quality = new Map(LOCAL_CATALOG.map((entry) => [entry.id, entry.quality]));
  const rows = localCatalog(facts({ system: 'darwin', arch: 'arm64', ram_total_bytes: M2_MAX_RAM, gpus: [{ vendor: 'apple', name: 'Apple M2 Max', memory_bytes: null, free_bytes: null }] })).models;
  const firstTooBig = rows.findIndex((row) => row.verdict === 'none');
  expect(firstTooBig).toBeGreaterThan(0);
  expect(rows.slice(firstTooBig).every((row) => row.verdict === 'none')).toBe(true);
  const fitting = rows.slice(0, firstTooBig);
  const rank = (row: (typeof rows)[number]) => [SPEEDS.indexOf(row.speed), -(quality.get(row.id) ?? 0)];
  for (let n = 1; n < fitting.length; n++) {
    const [before, after] = [fitting[n - 1], fitting[n]];
    if (!before || !after) continue;
    const [speedBefore = 0, qualityBefore = 0] = rank(before);
    const [speedAfter = 0, qualityAfter = 0] = rank(after);
    expect(speedBefore < speedAfter || (speedBefore === speedAfter && qualityBefore <= qualityAfter)).toBe(true);
  }
});
