import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ChipPicker, type Pickable } from './ChipPicker';
import { useT } from './i18n';

const NOTE_CHARS = 120;
const kindsOf = (groups: Record<string, string>) => groups;
interface Page { id: string; title: string; kind: string; body: string; status: string }

export function PagePicker({ projectId, value, onChange, isLabelHidden = false }: { projectId: string; value: string[]; onChange: (ids: string[]) => void; isLabelHidden?: boolean }) {
  const t = useT();
  const [items, setItems] = useState<Pickable[]>([]);
  const load = useCallback(() => {
    api<Page[]>(`/projects/${projectId}/memory`)
      .then((pages) => setItems(pages.filter((page) => page.status === 'active').map((page) => ({ id: page.id, title: page.title, note: page.body.replace(/\s+/g, ' ').slice(0, NOTE_CHARS), from: kindsOf(t.memory.groups)[page.kind] ?? page.kind }))))
      .catch(() => setItems([]));
  }, [projectId, t]);
  useEffect(load, [load]);
  return <ChipPicker items={items} value={value} onChange={onChange} onOpen={load} words={t.taskPages} label={t.taskPages.title} hint={t.taskPages.hint} isLabelHidden={isLabelHidden} />;
}
