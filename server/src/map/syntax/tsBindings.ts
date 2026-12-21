import { getStringValue, type TreeSitterNode as Node } from './syntaxNodes.js';

interface Write { node: Node; value?: Node | undefined; members: string[] }
interface PropertyWrite extends Write { object: Node; property?: string | undefined }
interface Binding { role?: string | undefined; declaration?: Node; initializer?: Write; writes: Write[] }
interface Scope { parent?: Scope; functionScope: boolean; bindings: Map<string, Binding> }
type Roles = ReadonlySet<string | undefined>;

const FUNCTIONS = new Set(['function_declaration', 'generator_function_declaration', 'function_expression', 'generator_function', 'arrow_function', 'method_definition']);
const CLASS_FIELDS = new Set(['public_field_definition', 'field_definition']);
const TRANSPARENT_VALUES = new Set(['parenthesized_expression', 'as_expression', 'satisfies_expression', 'non_null_expression']);
const UNCONDITIONAL_CONTEXTS = new Set(['variable_declarator', 'lexical_declaration', 'variable_declaration', 'expression_statement', 'export_statement', 'statement_block', 'program', 'sequence_expression', ...TRANSPARENT_VALUES]);
const LOOPS = new Set(['for_statement', 'for_in_statement', 'while_statement', 'do_statement']);
const WRAPPERS = new Set(['memo', 'forwardRef']);
const BLOCK_SCOPES = new Set(['statement_block', 'switch_body', 'catch_clause', 'for_statement', 'for_in_statement']);
const DECLARED = new Set(['function_declaration', 'generator_function_declaration', 'class_declaration']);
const NAMES = new Set(['identifier', 'shorthand_property_identifier_pattern']);
const MEMBER_ACCESS = new Set(['member_expression', 'subscript_expression']);
const NAMESPACE = 'namespace';
const UNKNOWN: Roles = new Set([undefined]);

interface Context {
  root: Node;
  scopes: Map<number, Scope>;
  executions: Map<number, Node>;
  globals: Map<string, Binding>;
  propertyWrites: PropertyWrite[];
  written: Set<Binding>;
  byName: Map<string, PropertyWrite[]>;
  resolved: Map<number, Roles>;
  resolving: Set<number>;
  resolvingMembers: Map<string, Set<number>>;
}

function propertyName(node: Node | null): string | undefined {
  if (node?.type === 'string') return getStringValue(node);
  if (node?.type === 'property_identifier') return node.text;
  if (node?.type === 'computed_property_name') return propertyName(node.namedChildren[0] ?? null);
  return undefined;
}

function bindingNames(pattern: Node | null): string[] {
  if (!pattern) return [];
  if (NAMES.has(pattern.type)) return [pattern.text];
  if (pattern.type === 'pair_pattern') return bindingNames(pattern.childForFieldName('value'));
  if (pattern.type === 'assignment_pattern' || pattern.type === 'object_assignment_pattern') return bindingNames(pattern.childForFieldName('left'));
  if (pattern.type === 'required_parameter' || pattern.type === 'optional_parameter') return bindingNames(pattern.childForFieldName('pattern') ?? pattern.childForFieldName('name'));
  if (['object_pattern', 'array_pattern', 'rest_pattern', 'formal_parameters'].includes(pattern.type)) return pattern.namedChildren.flatMap(bindingNames);
  return [];
}

const declare = (scope: Scope, name: string, declaration: Node): void => {
  if (!scope.bindings.has(name)) scope.bindings.set(name, { declaration, writes: [] });
};

function functionScopeOf(scope: Scope): Scope {
  let target = scope;
  while (!target.functionScope && target.parent) target = target.parent;
  return target;
}

function declareImports(node: Node, scope: Scope): void {
  const source = node.childForFieldName('source');
  const react = source?.type === 'string' && getStringValue(source) === 'react';
  const role = react ? NAMESPACE : undefined;
  const clause = node.namedChildren.find((child) => child.type === 'import_clause');
  for (const child of clause?.namedChildren ?? []) {
    if (child.type === 'identifier') scope.bindings.set(child.text, { role, writes: [] });
    if (child.type === 'namespace_import') {
      const name = child.namedChildren.find((part) => part.type === 'identifier');
      if (name) scope.bindings.set(name.text, { role, writes: [] });
    }
    if (child.type !== 'named_imports') continue;
    for (const specifier of child.namedChildren) {
      const original = specifier.childForFieldName('name');
      const name = specifier.childForFieldName('alias') ?? original;
      if (name) scope.bindings.set(name.text, { role: react && WRAPPERS.has(original?.text ?? '') ? original?.text : undefined, writes: [] });
    }
  }
}

function declareIn(node: Node, scope: Scope, functionScope: boolean): void {
  if (functionScope) {
    for (const name of bindingNames(node.childForFieldName('parameters') ?? node.childForFieldName('parameter'))) declare(scope, name, node);
    const name = node.childForFieldName('name');
    if (name && (node.type === 'function_expression' || node.type === 'generator_function')) declare(scope, name.text, node);
  }
  if (node.type === 'catch_clause') for (const name of bindingNames(node.childForFieldName('parameter'))) declare(scope, name, node);
  if (node.type === 'for_in_statement') {
    const kind = node.childForFieldName('kind');
    const target = kind?.text === 'var' ? functionScopeOf(scope) : scope;
    if (kind) for (const name of bindingNames(node.childForFieldName('left'))) declare(target, name, node);
  }
  if (node.type === 'variable_declarator') {
    const target = node.parent?.type === 'variable_declaration' ? functionScopeOf(scope) : scope;
    for (const name of bindingNames(node.childForFieldName('name'))) declare(target, name, node);
  }
  if (node.type === 'import_statement') declareImports(node, scope);
}

function walkScopes(ctx: Context, node: Node, inherited: Scope, inheritedExecution: Node): void {
  if (DECLARED.has(node.type)) {
    const name = node.childForFieldName('name');
    if (name) declare(inherited, name.text, node);
  }
  const functionScope = FUNCTIONS.has(node.type);
  const execution = functionScope ? node : inheritedExecution;
  ctx.executions.set(node.id, execution);
  const scope = node !== ctx.root && (functionScope || BLOCK_SCOPES.has(node.type)) ? { parent: inherited, functionScope, bindings: new Map<string, Binding>() } : inherited;
  ctx.scopes.set(node.id, scope);
  declareIn(node, scope, functionScope);
  const deferredValue = CLASS_FIELDS.has(node.type) && !node.children.some((child) => child.type === 'static') ? node.childForFieldName('value') : null;
  for (const child of node.namedChildren) walkScopes(ctx, child, scope, child.id === deferredValue?.id ? child : execution);
}

function lookup(ctx: Context, name: string, node: Node): Binding | undefined {
  for (let scope = ctx.scopes.get(node.id); scope; scope = scope.parent) {
    const binding = scope.bindings.get(name);
    if (binding) return binding;
  }
  return undefined;
}

function valueBinding(ctx: Context, name: string, node: Node): Binding {
  const local = lookup(ctx, name, node);
  if (local) return local;
  const known = ctx.globals.get(name);
  if (known) return known;
  const made: Binding = { role: name === 'React' ? NAMESPACE : WRAPPERS.has(name) || name === 'require' ? name : undefined, writes: [] };
  ctx.globals.set(name, made);
  return made;
}

function recordName(ctx: Context, target: Node, write: Write): void {
  const binding = valueBinding(ctx, target.text, target);
  if (write.node.type === 'variable_declarator' && binding.declaration?.id === write.node.id) binding.initializer = write;
  else { binding.writes.push(write); ctx.written.add(binding); }
}

function recordWrite(ctx: Context, target: Node | null, write: Write): void {
  if (!target) return;
  if (NAMES.has(target.type)) { recordName(ctx, target, write); return; }
  if (MEMBER_ACCESS.has(target.type)) {
    const object = target.childForFieldName('object');
    if (object) ctx.propertyWrites.push({ ...write, object, property: propertyName(target.childForFieldName('property') ?? target.childForFieldName('index')) });
  } else if (target.type === 'object_pattern') {
    for (const child of target.namedChildren) recordWrite(ctx, child, child.type === 'shorthand_property_identifier_pattern' ? { ...write, members: [...write.members, child.text] } : write);
  } else if (target.type === 'pair_pattern') {
    const property = propertyName(target.childForFieldName('key'));
    recordWrite(ctx, target.childForFieldName('value'), property === undefined ? { ...write, value: undefined } : { ...write, members: [...write.members, property] });
  } else if (target.type === 'assignment_pattern' || target.type === 'object_assignment_pattern') {
    recordWrite(ctx, target.childForFieldName('left'), { ...write, value: undefined });
  } else if (target.type === 'array_pattern' || target.type === 'rest_pattern') {
    for (const child of target.namedChildren) recordWrite(ctx, child, { ...write, value: undefined });
  } else if (TRANSPARENT_VALUES.has(target.type)) {
    recordWrite(ctx, target.namedChildren[0] ?? null, write);
  }
}

function collectWrites(ctx: Context, node: Node): void {
  if (node.type === 'variable_declarator') {
    const value = node.childForFieldName('value');
    if (value) recordWrite(ctx, node.childForFieldName('name'), { node, value, members: [] });
  } else if (['assignment_expression', 'augmented_assignment_expression', 'for_in_statement'].includes(node.type)) {
    recordWrite(ctx, node.childForFieldName('left'), { node, value: node.type === 'assignment_expression' ? node.childForFieldName('right') ?? undefined : undefined, members: [] });
  } else if (node.type === 'update_expression' || (node.type === 'unary_expression' && node.childForFieldName('operator')?.text === 'delete')) {
    recordWrite(ctx, node.childForFieldName('argument'), { node, members: [] });
  }
  for (const child of node.namedChildren) collectWrites(ctx, child);
}

const executionOf = (ctx: Context, node: Node): Node | undefined => ctx.executions.get(node.id);

function inRepeatedRegion(loop: Node, node: Node): boolean {
  const fields = loop.type === 'for_in_statement' ? ['left', 'body'] : ['condition', 'increment', 'body'];
  return fields.some((field) => {
    const region = loop.childForFieldName(field);
    return region !== null && region.startIndex <= node.startIndex && node.endIndex <= region.endIndex;
  });
}

function precedes(ctx: Context, write: Write, read: Node): boolean {
  const own = executionOf(ctx, write.node);
  if (own !== executionOf(ctx, read) || write.node.endIndex <= read.startIndex) return true;
  for (let ancestor: Node | null = write.node; ancestor && executionOf(ctx, ancestor) === own; ancestor = ancestor.parent) {
    if (LOOPS.has(ancestor.type) && inRepeatedRegion(ancestor, read) && (write.node.id === ancestor.id || inRepeatedRegion(ancestor, write.node))) return true;
  }
  return false;
}

function dominates(ctx: Context, write: Write, read: Node): boolean {
  if (executionOf(ctx, write.node) !== executionOf(ctx, read) || write.node.endIndex > read.startIndex) return false;
  const ancestors = new Set<number>();
  for (let ancestor: Node | null = read; ancestor; ancestor = ancestor.parent) ancestors.add(ancestor.id);
  let ancestor = write.node.parent;
  while (ancestor && !ancestors.has(ancestor.id)) {
    if (!UNCONDITIONAL_CONTEXTS.has(ancestor.type)) return false;
    ancestor = ancestor.parent;
  }
  return write.node.type !== 'for_in_statement' && ancestor !== null && UNCONDITIONAL_CONTEXTS.has(ancestor.type);
}

const merge = (before: Roles, after: Roles): Roles => new Set([...before, ...after]);

function selectMember(ctx: Context, roles: Roles, member: string, read: Node): Roles {
  const selected = roles.has(NAMESPACE) ? memberRoles(ctx, member, read) : UNKNOWN;
  return roles.size === 1 ? selected : merge(selected, UNKNOWN);
}

function writtenRoles(ctx: Context, write: Write): Roles {
  let roles = valueRoles(ctx, write.value ?? null);
  for (const member of write.members) roles = selectMember(ctx, roles, member, write.value ?? write.node);
  return roles;
}

function applyWrites(ctx: Context, initial: Roles, writes: Write[], read: Node): Roles {
  let roles = initial;
  let deferred: Roles = new Set();
  for (const write of writes) {
    if (!precedes(ctx, write, read)) continue;
    const written = writtenRoles(ctx, write);
    if (executionOf(ctx, write.node) !== executionOf(ctx, read)) deferred = merge(deferred, written);
    else roles = dominates(ctx, write, read) ? written : merge(roles, written);
  }
  return merge(roles, deferred);
}

function initializerRoles(ctx: Context, initializer: Write, read: Node): Roles {
  let initial = precedes(ctx, initializer, read) ? writtenRoles(ctx, initializer) : UNKNOWN;
  if (executionOf(ctx, initializer.node) === executionOf(ctx, read)) return dominates(ctx, initializer, read) ? initial : merge(initial, UNKNOWN);
  if (initializer.node.parent?.type !== 'variable_declaration') return initial;
  for (let ancestor: Node | null = initializer.node.parent; ancestor && !FUNCTIONS.has(ancestor.type); ancestor = ancestor.parent) {
    if (!UNCONDITIONAL_CONTEXTS.has(ancestor.type)) initial = merge(initial, UNKNOWN);
  }
  return initial;
}

function bindingRoles(ctx: Context, binding: Binding, read: Node): Roles {
  const initial = binding.initializer ? initializerRoles(ctx, binding.initializer, read) : new Set([binding.role]);
  return applyWrites(ctx, initial, binding.writes, read);
}

function memberRoles(ctx: Context, member: string, read: Node): Roles {
  if (!WRAPPERS.has(member)) return UNKNOWN;
  const resolving = ctx.resolvingMembers.get(member) ?? new Set<number>();
  ctx.resolvingMembers.set(member, resolving);
  if (resolving.has(read.id)) return UNKNOWN;
  resolving.add(read.id);
  let roles: Roles = new Set([member]);
  let deferred: Roles = new Set();
  for (const write of ctx.byName.get(member) ?? []) {
    if (!precedes(ctx, write, read)) continue;
    const objects = valueRoles(ctx, write.object);
    if (!objects.has(NAMESPACE)) continue;
    const written = writtenRoles(ctx, write);
    if (executionOf(ctx, write.node) !== executionOf(ctx, read)) deferred = merge(deferred, written);
    else roles = objects.size === 1 && write.property === member && dominates(ctx, write, read) ? written : merge(roles, written);
  }
  resolving.delete(read.id);
  return merge(roles, deferred);
}

function callRoles(ctx: Context, value: Node): Roles {
  const args = value.childForFieldName('arguments')?.namedChildren ?? [];
  const source = args[0];
  const callee = value.childForFieldName('function');
  if (callee?.type !== 'identifier' || callee.text !== 'require' || lookup(ctx, 'require', value) || args.length !== 1) return UNKNOWN;
  if (source?.type !== 'string' || getStringValue(source) !== 'react') return UNKNOWN;
  const loader = valueRoles(ctx, callee);
  return loader.size === 1 && loader.has('require') ? new Set([NAMESPACE]) : UNKNOWN;
}

function rolesOf(ctx: Context, value: Node): Roles {
  if (value.type === 'identifier') return bindingRoles(ctx, valueBinding(ctx, value.text, value), value);
  if (TRANSPARENT_VALUES.has(value.type)) return valueRoles(ctx, value.namedChildren[0] ?? null);
  if (MEMBER_ACCESS.has(value.type)) {
    const member = propertyName(value.childForFieldName('property') ?? value.childForFieldName('index'));
    return member === undefined ? UNKNOWN : selectMember(ctx, valueRoles(ctx, value.childForFieldName('object')), member, value);
  }
  return value.type === 'call_expression' ? callRoles(ctx, value) : UNKNOWN;
}

function valueRoles(ctx: Context, value: Node | null): Roles {
  if (!value || ctx.resolving.has(value.id)) return UNKNOWN;
  const cached = ctx.resolved.get(value.id);
  if (cached) return cached;
  ctx.resolving.add(value.id);
  const roles = rolesOf(ctx, value);
  ctx.resolving.delete(value.id);
  ctx.resolved.set(value.id, roles);
  return roles;
}

const byPosition = (left: Write, right: Write): number => left.node.endIndex - right.node.endIndex;

export interface TypeScriptBindings { isUnbound: (name: string, node: Node) => boolean; isReactWrapper: (callee: Node | null) => boolean }

export function createTypeScriptBindings(root: Node): TypeScriptBindings {
  const ctx: Context = { root, scopes: new Map(), executions: new Map(), globals: new Map(), propertyWrites: [], written: new Set(), byName: new Map([...WRAPPERS].map((member) => [member, []])), resolved: new Map(), resolving: new Set(), resolvingMembers: new Map() };
  walkScopes(ctx, root, { functionScope: true, bindings: new Map() }, root);
  collectWrites(ctx, root);
  for (const binding of ctx.written) binding.writes.sort(byPosition);
  for (const write of ctx.propertyWrites.sort(byPosition)) {
    if (write.property === undefined) for (const writes of ctx.byName.values()) writes.push(write);
    else ctx.byName.get(write.property)?.push(write);
  }
  return {
    isUnbound: (name, node) => !lookup(ctx, name, node),
    isReactWrapper: (callee) => [...valueRoles(ctx, callee)].every((role) => WRAPPERS.has(role ?? '')),
  };
}
