import type { Node } from 'web-tree-sitter';
import type { CallGraphEntry, StructuralAnalysis } from '../mapTypes.shared.js';

export type TreeSitterNode = Node;
export const FILE_SCOPE_CALLER = '<file>';

export interface LanguageExtractor {
  languageIds: string[];
  extractStructure: (rootNode: TreeSitterNode) => StructuralAnalysis;
  extractCallGraph: (rootNode: TreeSitterNode) => CallGraphEntry[];
  reparseSource?: (rootNode: TreeSitterNode, content: string) => string | null;
}

export function traverse(node: TreeSitterNode, visitor: (node: TreeSitterNode) => void): void {
  visitor(node);
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child) traverse(child, visitor);
  }
}

export function getStringValue(node: TreeSitterNode): string {
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child && child.type === 'string_fragment') return child.text;
  }
  return node.text.replace(/^['"`]|['"`]$/g, '');
}

export function findChild(node: TreeSitterNode, type: string): TreeSitterNode | null {
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child && child.type === type) return child;
  }
  return null;
}

export function findChildren(node: TreeSitterNode, type: string): TreeSitterNode[] {
  const result: TreeSitterNode[] = [];
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child && child.type === type) result.push(child);
  }
  return result;
}

export const hasChildOfType = (node: TreeSitterNode, type: string): boolean => findChild(node, type) !== null;
export const lineOf = (node: TreeSitterNode): number => node.startPosition.row + 1;
export const rangeOf = (node: TreeSitterNode): [number, number] => [node.startPosition.row + 1, node.endPosition.row + 1];
