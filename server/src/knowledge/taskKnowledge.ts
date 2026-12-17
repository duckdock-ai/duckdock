import { z } from 'zod';
import type { Task } from '../db.js';
import { readJson } from '../platform/stored.js';
import { taskFamilyRefs } from './history.js';
import { linkedPages } from './links.shared.js';
import { attachedPages, memoryBriefFor } from './memory.js';

const pageIds = z.array(z.string());
export const taskPages = (task: Pick<Task, 'pages' | 'description'>): string[] => [...new Set([...readJson(task.pages, pageIds, []), ...linkedPages(task.description)])];

export async function taskKnowledge(projectId: string, task: Task, pages: string[], standards: string[]): Promise<string[]> {
  return [attachedPages(pages), await memoryBriefFor(projectId, `${task.title}\n${task.description}`, [...pages, ...standards, ...taskFamilyRefs(task.id)])];
}
