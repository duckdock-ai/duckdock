import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { decide, presetOwner, scopesOf, type Scoped } from '../src/flows/permissions.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import { isPreset } from '../src/shapes/permissionTemplates.shared.js';
import {
  createPermissionRule, createProject, livePermissionRules, livePermissionRulesOf, revokePermissionRule, templateRulesOf,
  RULE_EFFECTS, RULE_ORIGINS, RULE_PLACES, RULE_SCOPES, type PermissionRule, type RuleScope,
} from '../src/db.js';
import { planOf, statementsDuring } from './kit/statements.js';
import { scratch } from './kit/temp.js';

const KINDS = ['command', 'host', 'edit', 'page'];
const PATTERNS = ['*', 'git *', 'ls *', 'example.com', 'src/**'];
const TEMPLATES = ['', 'auto', 'read', 'reviewer'];
const IDS = ['', 'p1', 'p2', 'a1', 't1', 't2', 's1'];
const VARIED_RULES = 600;
const REVOKED_EVERY = 5;
const STEP = 7;
const where = { folder: '/work', boxed: true };

const pick = <T>(list: readonly T[], at: number): T => {
  const one = list[at % list.length];
  if (one === undefined) throw new Error('empty list');
  return one;
};

function variedRules(): void {
  for (let at = 0; at < VARIED_RULES; at += 1) {
    const origin = pick(RULE_ORIGINS, at * STEP + 1);
    const rule = createPermissionRule({
      kind: pick(KINDS, at), pattern: pick(PATTERNS, at * 3), match: '', effect: pick(RULE_EFFECTS, at * 5), place: pick(RULE_PLACES, at * 2),
      scope: pick(RULE_SCOPES, at * 11), scope_id: pick(IDS, at * 13), origin, template: origin === 'template' ? pick(TEMPLATES, at * 17) : '',
      category: '', risk: '', remember: at % 2, once: 0, note: '', by: 'test', ask_id: null,
    });
    if (at % REVOKED_EVERY === 0) revokePermissionRule(rule.id, 'test');
  }
}

const everyScoped = (): Scoped[] => IDS.flatMap((project) => IDS.flatMap((task) => IDS.map((agent) => ({ project, person: pick(IDS, task.length + agent.length), step: agent, agent, task, session: task }))));
const sameScope = (one: { scope: RuleScope; id: string }) => (rule: PermissionRule) => rule.scope === one.scope && rule.scope_id === one.id;
const wholeListOf = (kind: string, scopes: { scope: RuleScope; id: string }[]) => livePermissionRules().filter((rule) => rule.kind === kind && scopes.some((one) => sameScope(one)(rule)));
const wholeListTemplates = (scope: RuleScope, id: string) => livePermissionRules().filter((rule) => sameScope({ scope, id })(rule) && rule.origin === 'template');
function wholeListOwner(scopes: { scope: RuleScope; id: string }[]) {
  const presets = livePermissionRules().filter((rule) => rule.origin === 'template' && isPreset(rule.template));
  for (const scope of ['task', 'agent', 'step', 'project'] as RuleScope[]) {
    const owner = scopes.find((one) => one.scope === scope);
    if (owner && presets.some(sameScope(owner))) return owner;
  }
  return null;
}
const ids = (rules: PermissionRule[]) => rules.map((rule) => rule.id);

test('the rules a decision weighs are the ones the whole list gives, in the same order, for every scope', () => {
  variedRules();
  for (const scoped of everyScoped()) {
    const scopes = scopesOf(scoped);
    expect(presetOwner(scopes)).toEqual(wholeListOwner(scopes));
    for (const kind of KINDS) expect(ids(livePermissionRulesOf(kind, scopes))).toEqual(ids(wholeListOf(kind, scopes)));
  }
  for (const scope of RULE_SCOPES) for (const id of IDS) expect(ids(templateRulesOf(scope, id))).toEqual(ids(wholeListTemplates(scope, id)));
});

test('a decision reads only the rules of its own task, project, person and the workspace, through an index', () => {
  const project = createProject({ name: 'Indexed', repo_path: scratch('indexed'), base_branch: 'main', slots: 1 });
  applyTemplate(project.id, 'auto', 'test');
  const scoped: Scoped = { project: project.id, person: 'local', step: 'coder', agent: 'agent', task: 'task', session: '' };
  const read = statementsDuring(() => decide({ kind: 'command', subject: 'git status', where, scoped })).filter((sql) => /from "permission_rules"/i.test(sql));
  expect(read.length).toBeGreaterThan(0);
  expect(read.flatMap(planOf).filter((step) => /^SCAN permission_rules/.test(step))).toEqual([]);
});
