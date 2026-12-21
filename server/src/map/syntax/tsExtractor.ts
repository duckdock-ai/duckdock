import type { CallGraphEntry, ClassInfo, ExportInfo, FunctionInfo, ImportInfo, StructuralAnalysis } from '../mapTypes.shared.js';
import { FILE_SCOPE_CALLER, lineOf, rangeOf, traverse, type LanguageExtractor, type TreeSitterNode } from './syntaxNodes.js';
import { collectValueFunctions, extractValueFunctions } from './tsValues.js';
import { commonJsExports, moduleString, requireBindings } from './tsCommonJs.js';
import { createTypeScriptBindings, type TypeScriptBindings } from './tsBindings.js';

const FUNCTION_DECLARATIONS = new Set(['function_declaration', 'generator_function_declaration']);
const CLASS_DECLARATIONS = new Set(['abstract_class_declaration', 'class_declaration']);
const VARIABLE_STATEMENTS = new Set(['lexical_declaration', 'variable_declaration', 'expression_statement']);
const FUNCTION_LIKE = new Set(['function_declaration', 'generator_function_declaration', 'method_definition', 'arrow_function', 'generator_function', 'function_expression']);
const UNNAMED_FUNCTIONS = new Set(['arrow_function', 'function_expression', 'generator_function']);
const INSTANCE_FIELDS = new Set(['public_field_definition', 'field_definition', 'property_definition']);
const CLASS_NODES = new Set(['class_declaration', 'class']);
const PARAMETERS = new Set(['required_parameter', 'optional_parameter']);
const RESTS = new Set(['rest_pattern', 'rest_element']);
const METHODS = new Set(['method_definition', 'abstract_method_signature']);
const PROPERTIES = new Set(['public_field_definition', 'property_definition']);
const NOT_VALUE_EXPORTS = new Set(['generator_function', 'function_declaration', 'class_declaration']);
const CLASS_NAMES = new Set(['type_identifier', 'identifier']);
const DEFAULT = 'default';

interface Out { functions: FunctionInfo[]; classes: ClassInfo[]; imports: ImportInfo[]; exports: ExportInfo[]; exportedNames: Set<string>; bindings: TypeScriptBindings }

function parameterName(child: TreeSitterNode): string | undefined {
  if (PARAMETERS.has(child.type)) {
    const ident = child.childForFieldName('pattern') ?? child.childForFieldName('name');
    return ident ? ident.text : child.children.find((c) => c.type === 'identifier')?.text;
  }
  if (child.type === 'identifier') return child.text;
  if (RESTS.has(child.type)) { const ident = child.children.find((c) => c.type === 'identifier'); return ident ? `...${ident.text}` : undefined; }
  return undefined;
}

function extractParams(paramsNode: TreeSitterNode | null): string[] {
  if (!paramsNode) return [];
  if (paramsNode.type === 'identifier') return [paramsNode.text];
  return paramsNode.children.flatMap((child) => { const name = parameterName(child); return name === undefined ? [] : [name]; });
}

function extractReturnType(node: TreeSitterNode): string | undefined {
  const annotation = node.childForFieldName('return_type');
  if (annotation?.type !== 'type_annotation') return undefined;
  return annotation.text.startsWith(':') ? annotation.text.slice(1).trim() : annotation.text;
}

const specifierName = (spec: TreeSitterNode) => spec.childForFieldName('alias')?.text ?? spec.childForFieldName('name')?.text ?? spec.text;

function extractImportSpecifiers(importClause: TreeSitterNode): string[] {
  const specifiers: string[] = [];
  for (const child of importClause.children) {
    if (child.type === 'named_imports') for (const spec of child.children) { if (spec.type === 'import_specifier') specifiers.push(specifierName(spec)); }
    else if (child.type === 'namespace_import') { const ident = child.children.find((c) => c.type === 'identifier'); if (ident) specifiers.push(`* as ${ident.text}`); }
    else if (child.type === 'identifier') specifiers.push(child.text);
  }
  return specifiers;
}

function extractReexportSpecifiers(exportStatement: TreeSitterNode): string[] {
  const specifiers: string[] = [];
  for (const child of exportStatement.children) {
    if (child.type === 'export_clause') for (const spec of child.children) { if (spec.type === 'export_specifier') specifiers.push(specifierName(spec)); }
    else if (child.type === 'namespace_export') { const ident = child.children.find((c) => c.type === 'identifier' || c.type === 'string'); if (ident) specifiers.push(`* as ${ident.text}`); }
    else if (child.type === '*') specifiers.push('*');
  }
  return specifiers;
}

const nameNodeOf = (node: TreeSitterNode) => node.childForFieldName('name') ?? node.children.find((c) => c.type === 'identifier');

function extractFunction(node: TreeSitterNode, out: Out, anonymousName?: string): void {
  const name = nameNodeOf(node)?.text ?? anonymousName;
  if (!name) return;
  const params = extractParams(node.childForFieldName('parameters') ?? node.children.find((c) => c.type === 'formal_parameters') ?? null);
  const returnType = extractReturnType(node);
  out.functions.push({ name, lineRange: rangeOf(node), params, ...(returnType !== undefined ? { returnType } : {}) });
}

function extractClass(node: TreeSitterNode, out: Out, anonymousName?: string): void {
  const name = node.children.find((c) => CLASS_NAMES.has(c.type))?.text ?? anonymousName;
  if (!name) return;
  const methods: string[] = [];
  const properties: string[] = [];
  for (const member of node.children.find((c) => c.type === 'class_body')?.children ?? []) {
    const named = member.children.find((c) => c.type === 'property_identifier');
    if (named && METHODS.has(member.type)) methods.push(named.text);
    else if (named && PROPERTIES.has(member.type)) properties.push(named.text);
  }
  out.classes.push({ name, lineRange: rangeOf(node), methods, properties });
}

function extractVariableDeclarations(node: TreeSitterNode, out: Out): void {
  for (const { name, node: fnNode, rangeNode } of extractValueFunctions(node, out.bindings)) {
    const params = extractParams(fnNode.childForFieldName('parameters') ?? fnNode.childForFieldName('parameter') ?? fnNode.children.find((c) => c.type === 'formal_parameters') ?? null);
    const returnType = extractReturnType(fnNode);
    out.functions.push({ name, lineRange: rangeOf(rangeNode), params, ...(returnType !== undefined ? { returnType } : {}) });
  }
}

function extractImport(node: TreeSitterNode, out: Out): void {
  const required = node.children.find((c) => c.type === 'import_require_clause');
  if (required) {
    const source = required.children.find((c) => c.type === 'string');
    const name = required.children.find((c) => c.type === 'identifier');
    if (source) out.imports.push({ source: moduleString(source), specifiers: name ? [name.text] : [], lineNumber: lineOf(node), isRequire: true });
    return;
  }
  const sourceNode = node.children.find((c) => c.type === 'string');
  if (!sourceNode) return;
  const importClause = node.children.find((c) => c.type === 'import_clause');
  out.imports.push({ source: moduleString(sourceNode), specifiers: importClause ? extractImportSpecifiers(importClause) : [], lineNumber: lineOf(node) });
}

function addExport(out: Out, name: string, lineNumber: number, isDefault?: boolean): void {
  if (out.exportedNames.has(name)) return;
  out.exports.push({ name, lineNumber, ...(isDefault !== undefined ? { isDefault } : {}) });
  out.exportedNames.add(name);
}

function exportFunction(node: TreeSitterNode, child: TreeSitterNode, out: Out, isDefault: boolean): void {
  extractFunction(child, out, child.type === 'generator_function' && isDefault ? DEFAULT : undefined);
  const nameNode = nameNodeOf(child);
  if (nameNode) addExport(out, nameNode.text, lineOf(node), isDefault);
  else if (isDefault) addExport(out, DEFAULT, lineOf(node), true);
}

function exportClass(node: TreeSitterNode, child: TreeSitterNode, out: Out, isDefault: boolean): void {
  extractClass(child, out);
  const nameNode = child.children.find((c) => CLASS_NAMES.has(c.type));
  if (nameNode && !out.exportedNames.has(nameNode.text)) addExport(out, isDefault ? DEFAULT : nameNode.text, lineOf(node), isDefault);
}

function exportChild(node: TreeSitterNode, child: TreeSitterNode, out: Out, isDefault: boolean): void {
  if (FUNCTION_DECLARATIONS.has(child.type) || child.type === 'generator_function') exportFunction(node, child, out, isDefault);
  else if (CLASS_DECLARATIONS.has(child.type)) exportClass(node, child, out, isDefault);
  else if (child.type === 'lexical_declaration' || child.type === 'variable_declaration') {
    extractVariableDeclarations(child, out);
    for (const declarator of child.children) {
      const nameNode = declarator.type === 'variable_declarator' ? declarator.childForFieldName('name') : null;
      if (nameNode) addExport(out, nameNode.text, lineOf(node));
    }
  } else if (child.type === 'export_clause') {
    for (const spec of child.children) if (spec.type === 'export_specifier') addExport(out, specifierName(spec), lineOf(node));
  }
}

function processExportStatement(node: TreeSitterNode, out: Out): void {
  const value = node.childForFieldName('value');
  if (value && !NOT_VALUE_EXPORTS.has(value.type)) {
    extractVariableDeclarations(node, out);
    if (value.type === 'class') extractClass(value, out, DEFAULT);
    addExport(out, DEFAULT, lineOf(node), true);
  }
  const sourceNode = node.childForFieldName('source');
  if (sourceNode) out.imports.push({ source: moduleString(sourceNode), specifiers: extractReexportSpecifiers(node), lineNumber: lineOf(node) });
  const isDefault = node.children.some((c) => c.type === 'default');
  for (const child of node.children) exportChild(node, child, out, isDefault);
}

function processTopLevelNode(node: TreeSitterNode, out: Out): void {
  if (FUNCTION_DECLARATIONS.has(node.type)) extractFunction(node, out);
  else if (CLASS_DECLARATIONS.has(node.type)) extractClass(node, out);
  else if (VARIABLE_STATEMENTS.has(node.type)) extractVariableDeclarations(node, out);
  else if (node.type === 'import_statement') extractImport(node, out);
  else if (node.type === 'export_statement') processExportStatement(node, out);
}

function dynamicImport(node: TreeSitterNode, out: Out): void {
  if (node.type !== 'call_expression') return;
  const callee = node.childForFieldName('function');
  const isRequire = callee?.type === 'identifier' && callee.text === 'require' && out.bindings.isUnbound('require', callee);
  const isDynamic = callee?.type === 'import';
  if (!isRequire && !isDynamic) return;
  const argument = node.childForFieldName('arguments')?.namedChildren.find((child) => child.type !== 'comment');
  if (argument?.type !== 'string') return;
  out.imports.push({ source: moduleString(argument), specifiers: isRequire ? requireBindings(node) : [], lineNumber: lineOf(node), ...(isRequire ? { isRequire: true } : { isDynamic: true }) });
}

export function extractTypeScriptStructure(rootNode: TreeSitterNode): StructuralAnalysis {
  const out: Out = { functions: [], classes: [], imports: [], exports: [], exportedNames: new Set(), bindings: createTypeScriptBindings(rootNode) };
  for (const node of rootNode.children) processTopLevelNode(node, out);
  traverse(rootNode, (node) => {
    for (const exported of commonJsExports(node, out.bindings)) addExport(out, exported.name, exported.lineNumber, exported.isDefault);
    dynamicImport(node, out);
  });
  return { functions: out.functions, classes: out.classes, imports: out.imports, exports: out.exports };
}

function functionName(node: TreeSitterNode, valueName: string | undefined): string | undefined {
  if (valueName) return valueName;
  if (FUNCTION_DECLARATIONS.has(node.type)) return nameNodeOf(node)?.text;
  if (node.type === 'method_definition') return node.children.find((c) => c.type === 'property_identifier')?.text;
  if (!UNNAMED_FUNCTIONS.has(node.type)) return undefined;
  const parent = node.parent;
  if (parent?.type === 'variable_declarator') return parent.childForFieldName('name')?.text;
  if (node.type === 'generator_function' && parent?.type === 'export_statement' && parent.children.some((child) => child.type === DEFAULT)) return DEFAULT;
  return undefined;
}

export function extractTypeScriptCallGraph(rootNode: TreeSitterNode): CallGraphEntry[] {
  const entries: CallGraphEntry[] = [];
  const stack: string[] = [];
  const values = collectValueFunctions(rootNode);
  const walk = (node: TreeSitterNode): void => {
    if (INSTANCE_FIELDS.has(node.type) && !node.children.some((child) => child.type === 'static')) {
      const value = node.childForFieldName('value');
      let declaration = node.parent;
      while (declaration && !CLASS_NODES.has(declaration.type)) declaration = declaration.parent;
      const className = declaration?.childForFieldName('name')?.text ?? `<class@${lineOf(node)}>`;
      for (const child of node.namedChildren) {
        const initializer = child.id === value?.id;
        if (initializer) stack.push(`${className}.<instance_initializer>`);
        walk(child);
        if (initializer) stack.pop();
      }
      return;
    }
    const pushed = FUNCTION_LIKE.has(node.type);
    if (pushed) stack.push(functionName(node, values.get(node.id)?.name) ?? `<anonymous@${lineOf(node)}:${node.startPosition.column + 1}>`);
    const callee = node.type === 'call_expression' ? node.childForFieldName('function') : null;
    if (callee) entries.push({ caller: stack[stack.length - 1] ?? FILE_SCOPE_CALLER, callee: callee.text, lineNumber: lineOf(node) });
    for (const child of node.children) walk(child);
    if (pushed) stack.pop();
  };
  walk(rootNode);
  return entries;
}

export const typeScriptExtractor: LanguageExtractor = { languageIds: ['typescript', 'javascript'], extractStructure: extractTypeScriptStructure, extractCallGraph: extractTypeScriptCallGraph };
