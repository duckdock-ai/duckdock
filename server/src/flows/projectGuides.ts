import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readable } from '../agents/adapters/projectRules.js';
import { m } from '../platform/i18n.js';

export const AGENT_GUIDES = join('docs', 'agents');
export const WORKER_GUIDE = 'worker.md';
export const GLOSSARY = 'GLOSSARY.md';
export const ADR_FOLDER = join('docs', 'adr');
const ADR_FILE = /^\d{3,}-[\w.-]+\.md$/;
const MAX_ADRS = 40;
const HEADING = /^#\s+(.+)$/m;
const STATUS = /^(?:status|статус)\s*:\s*(.+)$/im;

export const guideName = (agentName: string) => `${agentName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')}.md`;

function guideOf(root: string, file: string): string {
  const path = join(AGENT_GUIDES, file);
  const text = readable(root, join(root, path))?.trim();
  return text ? m().guideFrom(path, text) : '';
}

export function workerGuides(root: string, agentName: string): string {
  const own = guideName(agentName);
  return [guideOf(root, WORKER_GUIDE), own === WORKER_GUIDE ? '' : guideOf(root, own)].filter(Boolean).join('\n\n');
}

export function glossaryBrief(root: string): string {
  const text = readable(root, join(root, GLOSSARY))?.trim();
  return text ? m().glossaryFrom(GLOSSARY, text) : '';
}

export function adrBrief(root: string): string {
  const folder = join(root, ADR_FOLDER);
  if (!existsSync(folder)) return '';
  const lines = readdirSync(folder).filter((file) => ADR_FILE.test(file)).sort().slice(-MAX_ADRS).map((file) => {
    const text = readable(root, join(folder, file)) ?? '';
    const title = HEADING.exec(text)?.[1]?.trim() ?? file;
    const status = STATUS.exec(text)?.[1]?.trim();
    return `- ${join(ADR_FOLDER, file)}: ${title}${status ? ` (${status})` : ''}`;
  });
  return lines.length ? m().adrsFrom(lines.join('\n')) : '';
}

export const projectGuides = (root: string, agentName: string): string[] => [workerGuides(root, agentName), glossaryBrief(root), adrBrief(root)];
