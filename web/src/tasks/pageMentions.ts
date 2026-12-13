import { useEffect, useMemo, useState } from 'react';
import { pageLink } from '../../../server/src/knowledge/links.shared';
import type { Mentions } from '../knowledge/KnowledgeEditor';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';

const MENTIONS_SHOWN = 8;
interface Page { id: string; title: string; kind: string; status: string }

export function usePageMentions(projectId: string): Mentions {
  const t = useT();
  const [pages, setPages] = useState<Page[]>([]);
  useEffect(() => {
    let alive = true;
    api<Page[]>(`/projects/${projectId}/memory`).then((read) => { if (alive) setPages(read.filter((page) => page.status === 'active')); }).catch(() => undefined);
    return () => { alive = false; };
  }, [projectId]);
  return useMemo(() => {
    const groups: Record<string, string> = t.memory.groups;
    return { find: (query) => pages.filter((page) => page.title.toLowerCase().includes(query.toLowerCase())).slice(0, MENTIONS_SHOWN).map((page) => ({ title: page.title, group: groups[page.kind] ?? page.kind, href: pageLink(projectId, page.id) })) };
  }, [pages, projectId, t]);
}
