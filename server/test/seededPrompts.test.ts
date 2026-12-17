import { expect, test } from 'bun:test';
import { createAgent, getAgent } from '../src/db.js';
import { agentTakeDefaultPrompt } from '../src/agents/agentCommands.js';
import { newerPrompt, refreshSeededPrompts } from '../src/agents/seededPrompts.js';
import { promptHash, SEEDED } from '../src/agents/seeds.js';
import { CommandError, run } from '../src/platform/command.js';
import { LANGUAGES, m, messagesIn } from '../src/platform/i18n.js';
import { REPORT_LIST_ITEMS } from '../src/flows/runtools.js';

const OLD = 'You investigate a question the way the first version said.';
const shippedBefore = { ...SEEDED, researcher: { ...SEEDED.researcher, shipped: [...SEEDED.researcher.shipped, promptHash(OLD)] } };
const operator = { kind: 'operator' as const };
const lead = { kind: 'lead' as const, projectId: 'none', mode: 'auto' as const };
const builtIn = (name: string, role: string, prompt: string) => createAgent({ name, role, look: role, prompt });
const stored = (id: string) => { const agent = getAgent(id); if (!agent) throw new Error('the agent is gone'); return agent; };

test('a built-in agent whose prompt is a default it shipped with gets the current default on start', () => {
  const agent = builtIn('Researcher', 'researcher', OLD);
  refreshSeededPrompts(shippedBefore);
  const now = stored(agent.id);
  expect(now.prompt).toBe(m().seedResearcher);
  expect(now.seed).toBe('researcher');
  expect(now.seed_hash).toBe(promptHash(m().seedResearcher));
  expect(newerPrompt(now)).toBeNull();
});

test('a built-in agent whose prompt the person edited keeps it and is offered the newer default', () => {
  const agent = builtIn('Reviewer', 'reviewer', 'Check only the spelling.');
  refreshSeededPrompts(shippedBefore);
  const now = stored(agent.id);
  expect(now.prompt).toBe('Check only the spelling.');
  expect(now.seed).toBe('reviewer');
  expect(newerPrompt(now)).toBe(m().seedReviewer);
});

test('an agent the person made is never taken for a built-in one', () => {
  const agent = createAgent({ name: 'Researcher', role: 'coder', prompt: OLD });
  refreshSeededPrompts(shippedBefore);
  expect(stored(agent.id)).toMatchObject({ prompt: OLD, seed: '' });
  expect(newerPrompt(stored(agent.id))).toBeNull();
});

test('Update puts the newer default in place of an edited prompt, and only a person runs it', () => {
  const agent = builtIn('Coder', 'coder', 'Write it all in one file.');
  refreshSeededPrompts(shippedBefore);
  expect(() => run(agentTakeDefaultPrompt, { id: agent.id }, lead)).toThrow(CommandError);
  run(agentTakeDefaultPrompt, { id: agent.id }, operator);
  expect(stored(agent.id).prompt).toBe(m().seedCoder);
  expect(newerPrompt(stored(agent.id))).toBeNull();
});

test('the Researcher is told to keep its report short, and an install with the earlier default gets the new one', () => {
  for (const language of LANGUAGES) {
    const words = messagesIn(language);
    expect(words.seedResearcher).toContain(String(REPORT_LIST_ITEMS));
    expect(words.seedResearcher).toContain('"url"');
  }
  expect(SEEDED.researcher.shipped).toContain('449f13a1b83b9dbdb31bd3c82a5bdf558d52ee7b3f743eb3ce2cfad77040d49d');
  expect(SEEDED.researcher.shipped).toContain('b6fe025135127a3774cf0537310cc6abda18a9a3bc45a096b7808dc44182cd80');
  expect(SEEDED.researcher.shipped).toContain('970c8f886f06ea7928b9ac36dbb38dd8b5721337c16e4bd6b991e26f61bd539d');
});
