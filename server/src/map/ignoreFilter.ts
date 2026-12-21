import ignore from 'ignore';

export const DEFAULT_IGNORE_PATTERNS: string[] = [
  'node_modules/', '.git/', 'vendor/', 'venv/', '.venv/', '__pycache__/',
  'dist/', 'build/', 'out/', 'coverage/', '.next/', '.cache/', '.turbo/', 'target/', 'obj/',
  '*.lock', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
  '*.png', '*.jpg', '*.jpeg', '*.gif', '*.svg', '*.ico', '*.woff', '*.woff2', '*.ttf', '*.eot', '*.mp3', '*.mp4', '*.pdf', '*.zip', '*.tar', '*.gz',
  '*.min.js', '*.min.css', '*.map', '*.generated.*',
  '.idea/', '.vscode/',
  'LICENSE', '.gitignore', '.editorconfig', '.prettierrc', '.eslintrc*', '*.log',
];

export interface IgnoreFilter { isIgnored: (relativePath: string) => boolean }

export function createIgnoreFilter(extraPatterns: string[] = []): IgnoreFilter {
  const ig = ignore();
  ig.add(DEFAULT_IGNORE_PATTERNS);
  if (extraPatterns.length > 0) ig.add(extraPatterns);
  return { isIgnored: (relativePath) => ig.ignores(relativePath) };
}
