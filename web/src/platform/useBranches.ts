import { useEffect, useState } from 'react';
import { api } from './api';

export function useBranches(projectId: string): { branches: string[]; loaded: boolean } {
  const [branches, setBranches] = useState<string[] | null>(null);
  useEffect(() => { api<{ branches: string[] }>(`/projects/${projectId}/branches`).then((got) => setBranches(got.branches)).catch(() => setBranches([])); }, [projectId]);
  return { branches: branches ?? [], loaded: branches !== null };
}
