import { z } from 'zod';
import { CommandError, define, mayManage, personOf } from '../platform/command.js';
import { agentNameTaken, createAgent, type Agent } from '../db.js';
import { m } from '../platform/i18n.js';
import type { DenyKey } from './commandFloor.js';
import { SECRET_READERS } from './catalogue.js';
import type { CommandMatch } from './commandMatch.js';
import { matchWords, replaceTemplateRules, type TemplateRule } from './permissionTemplates.js';
import { WATCH_NEVER } from '../shapes/pullWatch.shared.js';
import type { RuleEffect } from '../db.js';

const MAX_NAME_CHARS = 80;
const CATEGORY = 'agent-template';
const KEY_TEXT = ['.pem', '.p12', '.key', 'id_rsa', 'id_ed25519', 'id_ecdsa'];
const KEY_PLACES = ['**/.ssh/**', '**/.config/gh/**', '**/.gnupg/**', '**/.aws/**', '**/*.pem', '**/*.p12', '**/.netrc', '**/.git-credentials'];
const PUSH: CommandMatch = { programs: ['git'], words: [['push']] };
const PUBLISH: CommandMatch[] = [
  { programs: ['gh'], words: [['release'], ['edit', 'delete', 'upload']] },
  { programs: ['gh'], words: [['api']], text: ['pending_deployments'] },
];

const command = (match: CommandMatch, effect: RuleEffect, risk: DenyKey): TemplateRule => ({ kind: 'command', pattern: matchWords(match), match, effect, place: 'any', category: CATEGORY, risk, remember: false });
const edit = (glob: string): TemplateRule => ({ kind: 'edit', pattern: glob, effect: 'deny', place: 'any', category: CATEGORY, risk: 'riskSecretRead', remember: false });
const keyRules = (): TemplateRule[] => [
  command({ programs: SECRET_READERS, target: 'secret' }, 'deny', 'riskSecretRead'),
  command({ programs: SECRET_READERS, text: KEY_TEXT }, 'deny', 'riskSecretRead'),
  command({ programs: ['gh'], words: [['auth']] }, 'deny', 'riskCliToken'),
  command({ programs: ['security', 'ssh-add'] }, 'deny', 'riskKeychain'),
  ...KEY_PLACES.map(edit),
  ...WATCH_NEVER.map((match) => command(match, 'deny', 'riskAgentNever')),
];

export const AGENT_TEMPLATE_KEYS = ['integrator', 'release'] as const;
export type AgentTemplateKey = (typeof AGENT_TEMPLATE_KEYS)[number];
interface AgentTemplate { key: AgentTemplateKey; look: string; rules: () => TemplateRule[] }
const TEMPLATES: AgentTemplate[] = [
  { key: 'integrator', look: 'integrator', rules: () => [command(PUSH, 'deny', 'riskAgentPush'), ...keyRules()] },
  { key: 'release', look: 'release', rules: () => [command(PUSH, 'ask', 'riskReleasePush'), ...PUBLISH.map((match) => command(match, 'deny', 'riskPublishPerson')), ...keyRules()] },
];
export const templateRuleSet = (key: AgentTemplateKey): string => `agent-${key}`;

const wordsOf = (key: AgentTemplateKey) => {
  const words = m().agentTemplates[key];
  if (!words) throw new CommandError('not_found', m().agentTemplateMissing(key));
  return words;
};
const shown = (template: AgentTemplate) => ({ key: template.key, name: wordsOf(template.key).name, about: wordsOf(template.key).about, rules: template.rules().map((rule) => ({ kind: rule.kind, pattern: rule.pattern, effect: rule.effect })) });

export const agentTemplates = define({
  name: 'agent.templates',
  effect: 'read',
  description: 'The agents DuckDock ships as templates: the integrator, which brings a pull request to a mergeable state without pushing or merging by itself, and the release agent, which bumps the version, writes the notes, opens the version pull request and claims the release while a person publishes. Each comes with its own narrow permission rules.',
  input: z.object({}),
  run: () => TEMPLATES.map(shown),
});

export const agentFromTemplate = define({
  name: 'agent.from_template',
  effect: 'write',
  lead: 'draft',
  description: 'Make a new agent from a shipped template (see agent.templates): its name, about, working rules and its permission rules (scope agent). The copy is an ordinary agent; every field and rule can be changed afterwards.',
  input: z.object({
    template: z.string().describe('The key of the template'),
    name: z.string().trim().min(1).max(MAX_NAME_CHARS).optional().describe('The name of the new agent; the template name when left out'),
  }),
  run: ({ template: key, name }, actor): Agent => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    const template = TEMPLATES.find((one) => one.key === key);
    if (!template) throw new CommandError('not_found', m().agentTemplateMissing(key));
    const words = wordsOf(template.key);
    const named = name ?? words.name;
    if (agentNameTaken(named)) throw new CommandError('conflict', m().agentNameTaken(named));
    const agent = createAgent({ runtime: '', name: named, about: words.about, prompt: words.prompt, role: template.key, look: template.look, read_only: 0 });
    replaceTemplateRules({ scope: 'agent', id: agent.id }, templateRuleSet(template.key), template.rules(), personOf(actor)?.name ?? m().operator);
    return agent;
  },
  touches: (_, made) => [{ kind: 'agent', id: made.id, act: 'creates' }],
});
