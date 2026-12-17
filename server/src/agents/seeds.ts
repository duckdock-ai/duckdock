import { createHash } from 'node:crypto';
import { LANGUAGES, m, messagesIn, type Messages } from '../platform/i18n.js';

export const SEEDS = ['coder', 'reviewer', 'researcher'] as const;
export type Seed = (typeof SEEDS)[number];
export interface Seeded { name: string; prompt: (words: Messages) => string; shipped: readonly string[] }

export const SEEDED: Record<Seed, Seeded> = {
  coder: { name: 'Coder', prompt: (words) => words.seedCoder, shipped: [
    '90e1ac2c8fa799998deeceb99d1f0f5632bdf0a0b7f0807dc12a141ea8025af0',
    'd119eba04fc66b31c4cda1f2339ec553af0c10c409099f0bb3d000e02a78cb0a',
  ] },
  reviewer: { name: 'Reviewer', prompt: (words) => words.seedReviewer, shipped: [
    '7f1872d05d7b19380d56916c0594b88591f3a0eeef3b184430d4ec7bb21a98d7',
    '333d1e5ae60030121ccd7566f544adaa81ce3affaf1d8fbf9b2e6275b929f649',
    '119ded21987a1b8f7835b975b7a2063dc054e3634a8d4459f45d4ef87bbb981d',
    'e61b881b6d85919924c1661e931ec51a1f7001a6144f60c6bffbb01ab60b09bc',
  ] },
  researcher: { name: 'Researcher', prompt: (words) => words.seedResearcher, shipped: [
    'b6fe025135127a3774cf0537310cc6abda18a9a3bc45a096b7808dc44182cd80',
    '449f13a1b83b9dbdb31bd3c82a5bdf558d52ee7b3f743eb3ce2cfad77040d49d',
    'cedc740a91091153d4acbf93949eb849678d809b2c0ad9098a06c80c3372f2b9',
    'b5699c12eb8a21458c4c2d456b56ef2237835e0827253143a3bf47e4bf464cbb',
    'f54fb504ddea8aed9ffbe910a52d90b64f1651e43891c4d67ec15d5f5df4e5bd',
    'ab0fd2a19b2e920490504e224ea7725094ff28c05fc12b4456ad4ba7c27e8a43',
    '970c8f886f06ea7928b9ac36dbb38dd8b5721337c16e4bd6b991e26f61bd539d',
    'faa116c274b3ea4575540c98a819d1454fbe09e590a1906f03977a5ad957082e',
  ] },
};

export const promptHash = (text: string): string => createHash('sha256').update(text).digest('hex');
export const seedPrompt = (seed: Seed): string => SEEDED[seed].prompt(m());
export const seedOf = (raw: string): Seed | undefined => SEEDS.find((seed) => seed === raw);
const currentHashes = (seed: Seed): string[] => LANGUAGES.map((language) => promptHash(SEEDED[seed].prompt(messagesIn(language))));
export const seededFromCurrent = (seed: Seed, hash: string): boolean => currentHashes(seed).includes(hash);
export const shippedPrompt = (seed: Seed, prompt: string, seeded: Record<Seed, Seeded> = SEEDED): boolean => {
  const hash = promptHash(prompt);
  return seeded[seed].shipped.includes(hash) || seededFromCurrent(seed, hash);
};
