import type { DuckPose } from '../platform/Duck';
export const DUCK_COLOURS = ['yellow', 'lilac', 'mint', 'sky', 'peach', 'butter', 'rose', 'sage', 'sand', 'coral', 'ice', 'slate'] as const;
export type DuckColour = (typeof DUCK_COLOURS)[number];
export const TUFTS = [
  'M50 24q-4-10 2-17M60 22q2-10 10-13',
  'M56 23q-2-12 8-17',
  'M48 25l-2-12M57 22l1-14M66 24l5-11',
  'M46 26q2-16 22-18',
  'M56 23q-6-10 2-15q6-2 6 4',
] as const;
export const EYES = ['dot', 'round', 'sleepy', 'happy', 'shine'] as const;
export type DuckEyes = (typeof EYES)[number];
export const GEAR = ['none', 'glasses', 'cap', 'headphones', 'bow', 'hardhat'] as const;
export type DuckGear = (typeof GEAR)[number];
export const IDLES = ['bob', 'look', 'flutter', 'hop', 'sway'] as const;
export type DuckIdle = (typeof IDLES)[number];
export interface Personality { idle: DuckIdle; idleS: number; idleDelay: number; blinkS: number; blinkDelay: number }
export interface DuckLook { colour: DuckColour; tuft: string; eyes: DuckEyes; gear: DuckGear; gearColour: DuckColour; pose: DuckPose; moves: Personality }

const ROLE_MARK = '#';
const COLOUR_MARK = '@';
const LEAD_SEED = 'lead';
const ROLE_GEAR: { role: RegExp; gear: DuckGear }[] = [
  { role: /review|ревью|провер/i, gear: 'glasses' },
  { role: /code|build|dev|кодер|разраб|строит/i, gear: 'headphones' },
  { role: /test|qa|тест/i, gear: 'hardhat' },
  { role: /research|analy|исслед|аналит/i, gear: 'cap' },
  { role: /keep|doc|writ|хран|док|пис/i, gear: 'bow' },
];
const FNV = { start: 2166136261, step: 16777619 };
const MIX = { add: 0x6d2b79f5, shiftA: 15, shiftB: 7, shiftC: 14, or: 61, span: 4294967296 };
const NO_GEAR_CHANCE = 0.35;
const FRONT_CHANCE = 0.18;
const THREE_CHANCE = 0.3;
const MIRROR_CHANCE = 0.35;
const TILT_DEG = 7;
const STRETCH = 0.08;
const BILL_DEG = 14;
const IDLE = { leastS: 2.6, spreadS: 3.4 };
const BLINK = { leastS: 2.8, spreadS: 4.6 };
const LEAD_POSE: DuckPose = { face: 'side', mirror: false, tilt: 0, stretch: 0, billTurn: 0 };
const LEAD_MOVES: Personality = { idle: 'look', idleS: 7, idleDelay: 0, blinkS: 5, blinkDelay: 0 };
const spread = (next: () => number, size: number) => (next() * 2 - 1) * size;

export function chance(seed: string): () => number {
  let state = FNV.start;
  for (const letter of seed) state = Math.imul(state ^ letter.charCodeAt(0), FNV.step);
  return () => {
    state = (state + MIX.add) | 0;
    let mixed = Math.imul(state ^ (state >>> MIX.shiftA), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> MIX.shiftB), MIX.or | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> MIX.shiftC)) >>> 0) / MIX.span;
  };
}

const one = <T>(list: readonly T[], next: () => number, fallback: T): T => list[Math.floor(next() * list.length)] ?? fallback;
const isColour = (text: string): text is DuckColour => DUCK_COLOURS.some((c) => c === text);

export function lookParts(look: string): { form: string; colour: DuckColour | null } {
  const at = look.lastIndexOf(COLOUR_MARK);
  const named = at < 0 ? '' : look.slice(at + 1);
  return isColour(named) ? { form: look.slice(0, at), colour: named } : { form: look, colour: null };
}
export const lookFrom = (form: string, colour: DuckColour | null) => (colour ? `${form}${COLOUR_MARK}${colour}` : form);
export const roleSeed = (role: string | undefined, id: string) => (role ? `${role}${ROLE_MARK}${id}` : id);

function gearOf(form: string, next: () => number): DuckGear {
  const role = form.includes(ROLE_MARK) ? form.slice(0, form.indexOf(ROLE_MARK)) : '';
  const known = ROLE_GEAR.find((r) => r.role.test(role))?.gear;
  if (known) return known;
  return next() < NO_GEAR_CHANCE ? 'none' : one(GEAR.slice(1), next, 'none');
}

function poseOf(next: () => number, gear: DuckGear): DuckPose {
  const roll = next();
  const face = gear === 'none' && roll < FRONT_CHANCE ? 'front' : roll < FRONT_CHANCE + THREE_CHANCE ? 'three' : 'side';
  return { face, mirror: next() < MIRROR_CHANCE, tilt: spread(next, TILT_DEG), stretch: spread(next, STRETCH), billTurn: spread(next, BILL_DEG) };
}

function movesOf(next: () => number): Personality {
  const idleS = IDLE.leastS + next() * IDLE.spreadS;
  const blinkS = BLINK.leastS + next() * BLINK.spreadS;
  return { idle: one(IDLES, next, 'bob'), idleS, idleDelay: next() * idleS, blinkS, blinkDelay: next() * blinkS };
}

export function duckLook(look: string): DuckLook {
  const { form, colour } = lookParts(look);
  if (form === LEAD_SEED) return { colour: colour ?? 'yellow', tuft: TUFTS[0], eyes: 'dot', gear: 'none', gearColour: 'coral', pose: LEAD_POSE, moves: LEAD_MOVES };
  const next = chance(form);
  const own = one(DUCK_COLOURS.slice(1), next, 'lilac');
  const gear = gearOf(form, next);
  return {
    colour: colour ?? own,
    tuft: one(TUFTS, next, TUFTS[0]),
    eyes: one(EYES, next, 'dot'),
    gear,
    gearColour: one(DUCK_COLOURS.filter((c) => c !== own), next, 'coral'),
    pose: poseOf(next, gear),
    moves: movesOf(next),
  };
}
