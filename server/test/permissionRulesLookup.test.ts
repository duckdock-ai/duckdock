import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { decide, presetOwner, scopesOf, type Scoped } from '../src/flows/permissions.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import { isPreset } from '../src/shapes/permissionTemplates.shared.js';
import {
  createPermissionRule, createProject, livePermissionRules, livePermissionRulesOf, revokePermissionRule, setPermissionRule, templateRulesOf,
  RULE_EFFECTS, RULE_ORIGINS, RULE_PLACES, RULE_SCOPES, type PermissionRule, type RuleScope,
} from '../src/db.js';
import { openConnection } from '../src/db/connection.js';
import { planOf, statementsDuring } from './kit/statements.js';
import { scratch } from './kit/temp.js';

const KINDS = ['command', 'host', 'edit', 'page'];
const PATTERNS = ['*', 'git *', 'ls *', 'example.com', 'src/**'];
const TEMPLATES = ['', 'auto', 'read', 'reviewer'];
const IDS = ['', 'i1', 'i2'];
const ABSENT = 'none';
const VARIED_RULES = 240;
const REVOKED_EVERY = 5;
const TIED_TIMES = 17;
const FIRST_AT = 1_000;
const STEP = 7;
const PRESET_ORDER: RuleScope[] = ['task', 'agent', 'step', 'project'];
const SCOPED_KEYS = ['person', 'project', 'step', 'agent', 'task', 'session'] as const;
const where = { folder: '/work', boxed: true };

const pick = <T>(list: readonly T[], at: number): T => {
  const one = list[at % list.length];
  if (one === undefined) throw new Error('empty list');
  return one;
};

interface Made { rule: PermissionRule; order: number }
function variedRules(): Made[] {
  const made: Made[] = [];
  openConnection().transaction(() => {
    for (let order = 0; order < VARIED_RULES; order += 1) {
      const origin = pick(RULE_ORIGINS, order * STEP + 1);
      const created = createPermissionRule({
        kind: pick(KINDS, order), pattern: pick(PATTERNS, order * 3), match: '', effect: pick(RULE_EFFECTS, order * 5), place: pick(RULE_PLACES, order * 2),
        scope: pick(RULE_SCOPES, order * 11), scope_id: pick(IDS, order * 13), origin, template: origin === 'template' ? pick(TEMPLATES, order * 17) : '',
        category: '', risk: '', remember: order % 2, once: 0, note: '', by: 'test', ask_id: null,
      });
      const at = FIRST_AT + ((order * STEP) % TIED_TIMES);
      setPermissionRule(created.id, { at });
      if (order % REVOKED_EVERY === 0) revokePermissionRule(created.id, 'test');
      else made.push({ rule: { ...created, at }, order });
    }
  })();
  return made.sort((one, other) => one.rule.at - other.rule.at || one.order - other.order);
}

const blank: Scoped = { project: '', person: '', step: '', agent: '', task: '', session: '' };
const withKeys = (keys: readonly (keyof Scoped)[], id: string): Scoped => ({ ...blank, ...Object.fromEntries(keys.map((key) => [key, id])) });
const pairs = SCOPED_KEYS.flatMap((one, at) => SCOPED_KEYS.slice(at + 1).map((other) => [one, other] as const));
const scopedCases = (): Scoped[] => [
  blank,
  ...[...IDS.slice(1), ABSENT].flatMap((id) => SCOPED_KEYS.map((key) => withKeys([key], id))),
  ...pairs.flatMap((keys) => IDS.slice(1).map((id) => withKeys(keys, id))),
  ...IDS.slice(1).map((id) => withKeys(SCOPED_KEYS, id)),
  { project: 'i1', person: 'i2', step: 'i1', agent: 'i2', task: ABSENT, session: 'i1' },
];

const sameScope = (one: { scope: RuleScope; id: string }) => (rule: PermissionRule) => rule.scope === one.scope && rule.scope_id === one.id;
function wholeListOwner(presets: PermissionRule[], scopes: { scope: RuleScope; id: string }[]) {
  for (const scope of PRESET_ORDER) {
    const owner = scopes.find((one) => one.scope === scope);
    if (owner && presets.some(sameScope(owner))) return owner;
  }
  return null;
}
const ids = (rules: PermissionRule[]) => rules.map((rule) => rule.id);

test('the rules a decision weighs are the ones the whole list gives, in the same order, for each scope alone, combined and tied in time', () => {
  const whole = variedRules().map((one) => one.rule);
  expect(ids(livePermissionRules())).toEqual(ids(whole));
  const presets = whole.filter((rule) => rule.origin === 'template' && isPreset(rule.template));
  const owners = new Set<string>();
  for (const scoped of scopedCases()) {
    const scopes = scopesOf(scoped);
    const owner = presetOwner(scopes);
    expect(owner).toEqual(wholeListOwner(presets, scopes));
    owners.add(owner?.scope ?? 'none');
    const inScopes = whole.filter((rule) => scopes.some((one) => sameScope(one)(rule)));
    for (const kind of KINDS) expect(ids(livePermissionRulesOf(kind, scopes))).toEqual(ids(inScopes.filter((rule) => rule.kind === kind)));
  }
  expect([...owners].sort()).toEqual([...PRESET_ORDER, 'none'].sort());
  for (const scope of RULE_SCOPES) for (const id of [...IDS, ABSENT]) expect(ids(templateRulesOf(scope, id))).toEqual(ids(whole.filter((rule) => sameScope({ scope, id })(rule) && rule.origin === 'template')));
});

test('a decision reads only the rules of its own task, project, person and the workspace, through an index', () => {
  const project = createProject({ name: 'Indexed', repo_path: scratch('indexed'), base_branch: 'main', slots: 1 });
  applyTemplate(project.id, 'auto', 'test');
  const scoped: Scoped = { project: project.id, person: 'local', step: 'coder', agent: 'agent', task: 'task', session: '' };
  const read = statementsDuring(() => decide({ kind: 'command', subject: 'git status', where, scoped })).filter((sql) => /from "permission_rules"/i.test(sql));
  expect(read.length).toBeGreaterThan(0);
  expect(read.flatMap(planOf).filter((step) => /^SCAN permission_rules/.test(step))).toEqual([]);
});
