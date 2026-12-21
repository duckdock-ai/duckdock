import { z } from 'zod';

const treeSitterConfig = z.object({ wasmPackage: z.string(), wasmFile: z.string(), extraGrammars: z.record(z.string(), z.string()).optional() });
const filePatterns = z.object({ entryPoints: z.array(z.string()), barrels: z.array(z.string()), tests: z.array(z.string()), config: z.array(z.string()) });
export const languageConfig = z.object({
  id: z.string().min(1),
  displayName: z.string().min(1),
  extensions: z.array(z.string()),
  filenames: z.array(z.string()).optional(),
  treeSitter: treeSitterConfig.optional(),
  concepts: z.array(z.string()),
  filePatterns,
});
export type LanguageConfig = z.infer<typeof languageConfig>;

export const typescriptConfig = {
  id: 'typescript',
  displayName: 'TypeScript',
  extensions: ['.ts', '.tsx', '.mts', '.cts'],
  treeSitter: { wasmPackage: 'tree-sitter-typescript', wasmFile: 'tree-sitter-typescript.wasm', extraGrammars: { '.tsx': 'tree-sitter-tsx.wasm' } },
  concepts: ['generics', 'type guards', 'discriminated unions', 'utility types', 'decorators', 'enums', 'interfaces', 'type inference', 'mapped types', 'conditional types', 'template literal types'],
  filePatterns: { entryPoints: ['src/index.ts', 'src/main.ts', 'src/App.tsx', 'index.ts'], barrels: ['index.ts'], tests: ['*.test.ts', '*.spec.ts', '*.test.tsx'], config: ['tsconfig.json'] },
} satisfies LanguageConfig;

export const javascriptConfig = {
  id: 'javascript',
  displayName: 'JavaScript',
  extensions: ['.js', '.jsx', '.mjs', '.cjs'],
  treeSitter: { wasmPackage: 'tree-sitter-javascript', wasmFile: 'tree-sitter-javascript.wasm' },
  concepts: ['closures', 'prototypes', 'promises', 'async/await', 'event loop', 'destructuring', 'spread operator', 'proxies', 'generators', 'modules (ESM/CJS)'],
  filePatterns: { entryPoints: ['index.js', 'src/index.js', 'main.js'], barrels: ['index.js'], tests: ['*.test.js', '*.spec.js'], config: ['package.json', 'jsconfig.json'] },
} satisfies LanguageConfig;

export const LANGUAGES: LanguageConfig[] = [typescriptConfig, javascriptConfig];
