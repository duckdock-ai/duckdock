import { basename, dirname, join, posix, sep } from 'node:path';
import { workingCopy, type RulesFiles } from '../agents/adapters/projectRules.js';
import { m } from '../platform/i18n.js';

export const AGENT_GUIDES = join('docs', 'agents');
export const WORKER_GUIDE = 'worker.md';
export const GLOSSARY = 'GLOSSARY.md';
export const ADR_FOLDER = join('docs', 'adr');
const ADR_FILE = /^\d{3,}-[\w.-]+\.md$/;
const MAX_ADRS = 40;
const HEADING = /^#\s+(.+)$/m;
const STATUS = /^status\s*:\s*(.+)$/im;

export const guideName = (agentName: string) => `${agentName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')}.md`;

function guideOf(root: string, file: string, files: RulesFiles): string {
  const path = join(AGENT_GUIDES, file);
  const text = files.text(root, join(root, path))?.trim();
  return text ? m().guideFrom(path, text) : '';
}

export function workerGuides(root: string, agentName: string, files: RulesFiles = workingCopy): string {
  const own = guideName(agentName);
  return [guideOf(root, WORKER_GUIDE, files), own === WORKER_GUIDE ? '' : guideOf(root, own, files)].filter(Boolean).join('\n\n');
}

export function glossaryBrief(root: string, files: RulesFiles = workingCopy): string {
  const text = files.text(root, join(root, GLOSSARY))?.trim();
  return text ? m().glossaryFrom(GLOSSARY, text) : '';
}

export function adrBrief(root: string, files: RulesFiles = workingCopy): string {
  const folder = join(root, ADR_FOLDER);
  const lines = files.names(root, folder).filter((file) => ADR_FILE.test(file)).sort().slice(-MAX_ADRS).map((file) => {
    const text = files.text(root, join(folder, file)) ?? '';
    const title = HEADING.exec(text)?.[1]?.trim() ?? file;
    const status = STATUS.exec(text)?.[1]?.trim();
    return `- ${join(ADR_FOLDER, file)}: ${title}${status ? ` (${status})` : ''}`;
  });
  return lines.length ? m().adrsFrom(lines.join('\n')) : '';
}

const nameIn = (path: string, folder: string): string | null => (dirname(path) === folder.split(sep).join(posix.sep) ? basename(path) : null);
export const isGuidePath = (path: string): boolean => path === GLOSSARY || nameIn(path, AGENT_GUIDES) !== null || ADR_FILE.test(nameIn(path, ADR_FOLDER) ?? '');
export const projectGuides = (root: string, agentName: string, files: RulesFiles = workingCopy): string[] => [workerGuides(root, agentName, files), glossaryBrief(root, files), adrBrief(root, files)];
