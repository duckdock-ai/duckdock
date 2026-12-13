export interface Notice {
  id: number; project_id: string; task_id: string | null; subject: string; kind: string; title: string; text: string; created: number;
  read: number | null;
  closed: number | null;
  people: string[];
}
