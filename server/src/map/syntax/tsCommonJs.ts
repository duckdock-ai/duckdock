import { createScanner, SyntaxKind } from 'typescript/unstable/ast';
import type { ExportInfo } from '../mapTypes.shared.js';
import type { TreeSitterNode } from './syntaxNodes.js';
import type { TypeScriptBindings } from './tsBindings.js';

const STATIC_NAMES = new Set(['identifier', 'property_identifier', 'shorthand_property_identifier', 'number']);
const MEMBERS = new Set(['member_expression', 'subscript_expression']);
const WRAPPING = new Set(['member_expression', 'subscript_expression', 'parenthesized_expression']);

export function stringLiteralValue(text: string): string | undefined {
  const scanner = createScanner(false, undefined, text);
  return scanner.scan() === SyntaxKind.StringLiteral ? scanner.getTokenValue() : undefined;
}

export function moduleString(node: TreeSitterNode): string {
  const value = stringLiteralValue(node.text);
  if (value === undefined) throw new Error('Expected a module string literal');
  return value;
}

export function staticProperty(node: TreeSitterNode | null): string | undefined {
  if (!node) return undefined;
  if (STATIC_NAMES.has(node.type)) return node.text;
  if (node.type === 'string') return stringLiteralValue(node.text);
  if (node.type === 'computed_property_name') return staticProperty(node.namedChildren.find((child) => child.type === 'string') ?? null);
  return undefined;
}

function member(node: TreeSitterNode | null): { object: TreeSitterNode; property: string } | undefined {
  if (!node || !MEMBERS.has(node.type)) return undefined;
  const object = node.childForFieldName('object');
  const key = node.childForFieldName(node.type === 'member_expression' ? 'property' : 'index');
  const property = node.type === 'subscript_expression' && key?.type !== 'string' ? undefined : staticProperty(key);
  return object && property !== undefined ? { object, property } : undefined;
}

const isName = (node: TreeSitterNode, name: string) => node.type === 'identifier' && node.text === name;

export function commonJsExportName(node: TreeSitterNode | null, bindings?: TypeScriptBindings): string | undefined {
  const target = member(node);
  if (!target) return undefined;
  let base = target.object;
  for (let inner = member(base); inner; inner = member(base)) base = inner.object;
  if (base.type !== 'identifier' || (bindings && !bindings.isUnbound(base.text, base))) return undefined;
  if (isName(target.object, 'module') && target.property === 'exports') return 'default';
  if (isName(target.object, 'exports')) return target.property;
  const outer = member(target.object);
  if (outer && isName(outer.object, 'module') && outer.property === 'exports') return target.property;
  return undefined;
}

export function commonJsExports(node: TreeSitterNode, bindings?: TypeScriptBindings): ExportInfo[] {
  if (node.type !== 'assignment_expression') return [];
  const name = commonJsExportName(node.childForFieldName('left'), bindings);
  const value = node.childForFieldName('right');
  if (name === undefined || !value) return [];
  const lineNumber = node.startPosition.row + 1;
  if (name !== 'default') return [{ name, lineNumber, isDefault: false }];
  if (value.type === 'object') {
    return value.namedChildren.flatMap((property) => {
      const key = property.type === 'shorthand_property_identifier' ? property : property.childForFieldName('key') ?? property.childForFieldName('name');
      const named = staticProperty(key);
      return named === undefined ? [] : [{ name: named, lineNumber: property.startPosition.row + 1, isDefault: false }];
    });
  }
  return [{ name: value.type === 'identifier' ? value.text : 'default', lineNumber, isDefault: true }];
}

function patternNames(pattern: TreeSitterNode, names: string[]): void {
  if (pattern.type === 'identifier' || pattern.type === 'shorthand_property_identifier_pattern') names.push(pattern.text);
  else if (pattern.type === 'pair_pattern') { const value = pattern.childForFieldName('value'); if (value) patternNames(value, names); }
  else if (pattern.type === 'assignment_pattern' || pattern.type === 'object_assignment_pattern') { const left = pattern.childForFieldName('left'); if (left) patternNames(left, names); }
  else if (pattern.type === 'object_pattern' || pattern.type === 'array_pattern' || pattern.type === 'rest_pattern') for (const child of pattern.namedChildren) patternNames(child, names);
}

export function requireBindings(node: TreeSitterNode): string[] {
  let value = node;
  while (value.parent && WRAPPING.has(value.parent.type)) value = value.parent;
  if (value.parent?.type !== 'variable_declarator' || value.parent.childForFieldName('value')?.id !== value.id) return [];
  const binding = value.parent.childForFieldName('name');
  const names: string[] = [];
  if (binding) patternNames(binding, names);
  return names;
}
