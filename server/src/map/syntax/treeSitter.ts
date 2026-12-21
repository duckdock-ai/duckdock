import { extname } from 'node:path';
import { Language, Parser } from 'web-tree-sitter';
import type { CallGraphEntry, StructuralAnalysis } from '../mapTypes.shared.js';
import { LANGUAGES, type LanguageConfig } from './languages.js';
import type { LanguageExtractor } from './syntaxNodes.js';
import { typeScriptExtractor } from './tsExtractor.js';
import { GRAMMAR_FILES, PARSER_CORE } from './grammarFiles.js';

const EXTRACTORS: LanguageExtractor[] = [typeScriptExtractor];
const LINE_BREAK = /\r\n|\r|\n/;

interface Grammar { language: Language; parser: Parser; extractor: LanguageExtractor; config: LanguageConfig }
export interface FileAnalysis { language: string; structure: StructuralAnalysis; callGraph: CallGraphEntry[] }
export const SYNTAX_GRAMMAR_VERSION = LANGUAGES.map((config) => `${config.id}:${config.treeSitter?.wasmPackage ?? ''}`).join(',');

const grammars = new Map<string, Grammar>();
let ready: Promise<void> | null = null;

const extractorFor = (id: string) => EXTRACTORS.find((extractor) => extractor.languageIds.includes(id));

async function loadGrammar(config: LanguageConfig, file: string, extension: string): Promise<void> {
  const extractor = extractorFor(config.id);
  const grammar = config.treeSitter ? GRAMMAR_FILES[`${config.treeSitter.wasmPackage}/${file}`] : undefined;
  if (!grammar || !extractor) return;
  const language = await Language.load(grammar);
  const parser = new Parser();
  parser.setLanguage(language);
  grammars.set(extension, { language, parser, extractor, config });
}

async function loadAll(): Promise<void> {
  await Parser.init({ locateFile: () => PARSER_CORE });
  const loads: Promise<void>[] = [];
  for (const config of LANGUAGES) {
    if (!config.treeSitter) continue;
    const extra = config.treeSitter.extraGrammars ?? {};
    for (const extension of config.extensions) loads.push(loadGrammar(config, extra[extension] ?? config.treeSitter.wasmFile, extension));
  }
  await Promise.all(loads);
}

export function startSyntax(): Promise<void> {
  ready ??= loadAll();
  return ready;
}

export const syntaxLanguageOf = (filePath: string): string | null => grammars.get(extname(filePath).toLowerCase())?.config.id ?? null;
export const hasSyntax = (filePath: string): boolean => LANGUAGES.some((config) => config.treeSitter && extractorFor(config.id) && config.extensions.includes(extname(filePath).toLowerCase()));

function parseSource(grammar: Grammar, content: string): ReturnType<Parser['parse']> {
  const tree = grammar.parser.parse(content);
  if (!tree || tree.rootNode.hasError || !grammar.extractor.reparseSource) return tree;
  const rewritten = grammar.extractor.reparseSource(tree.rootNode, content);
  if (rewritten === null) return tree;
  const originalLines = content.split(LINE_BREAK);
  const rewrittenLines = rewritten.split(LINE_BREAK);
  if (rewritten.length !== content.length || rewrittenLines.length !== originalLines.length || rewrittenLines.some((line, index) => line.length !== originalLines[index]?.length)) {
    tree.delete();
    throw new Error('Grammar normalization must preserve source positions');
  }
  tree.delete();
  const reparsed = grammar.parser.parse(rewritten);
  if (!reparsed) throw new Error('Grammar normalization produced no syntax tree');
  if (reparsed.rootNode.hasError) { reparsed.delete(); throw new SyntaxError('Grammar normalization produced syntax errors'); }
  return reparsed;
}

export function analyzeFileFull(filePath: string, content: string): FileAnalysis | null {
  const grammar = grammars.get(extname(filePath).toLowerCase());
  if (!grammar) return null;
  const tree = parseSource(grammar, content);
  if (!tree) return null;
  try {
    return { language: grammar.config.id, structure: grammar.extractor.extractStructure(tree.rootNode), callGraph: grammar.extractor.extractCallGraph(tree.rootNode) };
  } finally {
    tree.delete();
  }
}
