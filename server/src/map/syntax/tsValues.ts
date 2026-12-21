import { getStringValue, type TreeSitterNode as Node } from './syntaxNodes.js';
import { commonJsExportName } from './tsCommonJs.js';
import { createTypeScriptBindings, type TypeScriptBindings } from './tsBindings.js';

const VALUE_FUNCTIONS = new Set(['arrow_function', 'function_expression', 'function', 'generator_function', 'method_definition']);
const TRANSPARENT_VALUES = new Set(['parenthesized_expression', 'as_expression', 'satisfies_expression', 'non_null_expression']);
const KEYS = new Set(['property_identifier', 'identifier', 'string', 'number']);
const CONTAINERS = new Set(['object', 'array']);
const DECLARATIONS = new Set(['lexical_declaration', 'variable_declaration', 'expression_statement']);
const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/;

export interface ValueFunction { name: string; node: Node; rangeNode: Node; declarator: Node }
interface Pending { node: Node; path: string; bound: boolean }

function objectChildren(node: Node, path: string): Pending[] {
  const children: Pending[] = [];
  for (const field of node.namedChildren) {
    const key = field.childForFieldName('key') ?? field.childForFieldName('name');
    if (!key || !KEYS.has(key.type)) continue;
    const property = key.type === 'string' ? getStringValue(key) : key.text;
    const suffix = PLAIN_NAME.test(property) ? `${path ? '.' : ''}${property}` : `[${JSON.stringify(property)}]`;
    const child = field.type === 'method_definition' ? field : field.childForFieldName('value');
    if (child) children.push({ node: child, path: path + suffix, bound: false });
  }
  return children;
}

function arrayChildren(node: Node, path: string): Pending[] {
  const children: Pending[] = [];
  let index = 0;
  for (const child of node.children) {
    if (child.type === ',') index++;
    else if (child.isNamed && child.type !== 'comment') children.push({ node: child, path: `${path}[${index}]`, bound: false });
  }
  return children;
}

function callChildren(node: Node, at: Pending, bindings: TypeScriptBindings): Pending[] {
  const component = node.type === 'call_expression' && bindings.isReactWrapper(node.childForFieldName('function'));
  const args = node.childForFieldName('arguments')?.namedChildren.filter((child) => child.type !== 'comment') ?? [];
  return args.map((arg, index) => {
    const aliasesBinding = at.bound && component && index === 0;
    const container = args.length === 1 && CONTAINERS.has(arg.type);
    return { node: arg, path: aliasesBinding || container ? at.path : `${at.path}.arguments[${index}]`, bound: aliasesBinding };
  });
}

function childrenOf(at: Pending, bindings: TypeScriptBindings): Pending[] {
  const { node, path, bound } = at;
  if (TRANSPARENT_VALUES.has(node.type)) { const expression = node.namedChildren[0]; return expression ? [{ node: expression, path, bound }] : []; }
  if (node.type === 'object') return objectChildren(node, path);
  if (node.type === 'array') return arrayChildren(node, path);
  if (node.type === 'call_expression' || node.type === 'new_expression') return callChildren(node, at, bindings);
  return [];
}

function nameOf(declarator: Node, defaultValue: Node | null, bindings: TypeScriptBindings): { name: string | undefined; value: Node | null; assignment: boolean } {
  const assignment = declarator.type === 'assignment_expression';
  const binding = declarator.childForFieldName(assignment ? 'left' : 'name');
  const name = defaultValue ? 'default' : assignment ? commonJsExportName(binding, bindings) : binding?.type === 'identifier' ? binding.text : undefined;
  return { name, value: defaultValue ?? declarator.childForFieldName(assignment ? 'right' : 'value'), assignment };
}

export function extractValueFunctions(declaration: Node, bindings: TypeScriptBindings): ValueFunction[] {
  const functions: ValueFunction[] = [];
  const defaultValue = declaration.type === 'export_statement' ? declaration.childForFieldName('value') : null;
  for (const declarator of defaultValue ? [declaration] : declaration.namedChildren) {
    if (!defaultValue && declarator.type !== 'assignment_expression' && declarator.type !== 'variable_declarator') continue;
    const { name, value, assignment } = nameOf(declarator, defaultValue, bindings);
    if (name === undefined || !value) continue;
    const pending: Pending[] = [{ node: value, path: assignment && name === 'default' && value.type === 'object' ? '' : name, bound: true }];
    for (let at = pending.pop(); at; at = pending.pop()) {
      if (VALUE_FUNCTIONS.has(at.node.type)) { functions.push({ name: at.path, node: at.node, rangeNode: at.bound ? declaration : at.node, declarator }); continue; }
      pending.push(...childrenOf(at, bindings).reverse());
    }
  }
  return functions;
}

export function collectValueFunctions(root: Node): Map<number, ValueFunction> {
  const values = new Map<number, ValueFunction>();
  const bindings = createTypeScriptBindings(root);
  for (const statement of root.namedChildren) {
    if (statement.type === 'export_statement' && statement.childForFieldName('value')) {
      for (const value of extractValueFunctions(statement, bindings)) values.set(value.node.id, value);
      continue;
    }
    const declarations = statement.type === 'export_statement' ? statement.namedChildren : [statement];
    for (const declaration of declarations) {
      if (!DECLARATIONS.has(declaration.type)) continue;
      for (const value of extractValueFunctions(declaration, bindings)) values.set(value.node.id, value);
    }
  }
  return values;
}
