import { listAgents, updateAgent, type Agent } from '../db.js';
import { promptHash, SEEDED, SEEDS, seededFromCurrent, seedOf, seedPrompt, shippedPrompt, type Seed, type Seeded } from './seeds.js';

const seedOfAgent = (agent: Agent): Seed | undefined => seedOf(agent.seed) ?? SEEDS.find((seed) => agent.name === SEEDED[seed].name && agent.role === seed && agent.look === seed);

export function refreshSeededPrompts(seeded: Record<Seed, Seeded> = SEEDED) {
  for (const agent of listAgents()) {
    const seed = seedOfAgent(agent);
    if (!seed) continue;
    const now = seedPrompt(seed);
    const kept = { prompt: now, seed, seed_hash: promptHash(now) };
    const unchanged = shippedPrompt(seed, agent.prompt, seeded);
    if (unchanged && (agent.prompt !== kept.prompt || agent.seed !== seed || agent.seed_hash !== kept.seed_hash)) updateAgent(agent.id, kept);
    else if (!unchanged && agent.seed !== seed) updateAgent(agent.id, { seed });
  }
}

export function newerPrompt(agent: Agent): string | null {
  const seed = seedOf(agent.seed);
  if (!seed) return null;
  const now = seedPrompt(seed);
  return agent.prompt !== now && !seededFromCurrent(seed, agent.seed_hash) ? now : null;
}

export function takeDefaultPrompt(agent: Agent): boolean {
  const seed = seedOf(agent.seed);
  if (!seed) return false;
  const now = seedPrompt(seed);
  updateAgent(agent.id, { prompt: now, seed_hash: promptHash(now) });
  return true;
}
