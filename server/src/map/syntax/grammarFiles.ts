import parserCore from 'web-tree-sitter/web-tree-sitter.wasm' with { type: 'file' };
import typescriptGrammar from 'tree-sitter-typescript/tree-sitter-typescript.wasm' with { type: 'file' };
import tsxGrammar from 'tree-sitter-typescript/tree-sitter-tsx.wasm' with { type: 'file' };
import javascriptGrammar from 'tree-sitter-javascript/tree-sitter-javascript.wasm' with { type: 'file' };

export const PARSER_CORE = parserCore;
export const GRAMMAR_FILES: Record<string, string> = {
  'tree-sitter-typescript/tree-sitter-typescript.wasm': typescriptGrammar,
  'tree-sitter-typescript/tree-sitter-tsx.wasm': tsxGrammar,
  'tree-sitter-javascript/tree-sitter-javascript.wasm': javascriptGrammar,
};
