import type { AskReason } from '../flows/askReason.shared.js';

export interface ChatQuestion {
  id: string;
  questions: { question: string; header: string; multiSelect: boolean; options: { label: string; description: string }[] }[];
  reason?: AskReason & { project_id: string };
}
