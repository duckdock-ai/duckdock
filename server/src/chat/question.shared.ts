export interface ChatQuestion {
  id: string;
  questions: { question: string; header: string; multiSelect: boolean; options: { label: string; description: string }[] }[];
}
