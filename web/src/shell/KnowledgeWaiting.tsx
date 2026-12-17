import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { ask } from '../platform/confirm';
import { SnoozeMenu } from '../platform/snoozes';
import { useT } from '../platform/i18n';
import { useMemoryList, type ListedPage } from '../platform/memoryList';
import { showPage } from '../platform/route';
import { SourceLine } from '../knowledge/PageSource';
import { ReturnPage } from '../knowledge/ReturnPage';
import { waitsConfirmation } from '../../../server/src/knowledge/pageSource.shared';

export const useWaitingPages = (projectId: string): ListedPage[] => (useMemoryList(projectId) ?? []).filter(waitsConfirmation).sort((a, b) => b.updated - a.updated);

export function KnowledgeWaiting({ projectId, pages, notify }: { projectId: string; pages: ListedPage[]; notify: (m: string) => void }) {
  const t = useT();
  if (!pages.length) return null;
  const confirm = (page: ListedPage) => { api(`/memory/${page.id}/confirm`, 'POST').catch((e: Error) => notify(e.message)); };
  const discard = async (page: ListedPage) => {
    if (await ask(t.memory.discardAsk(page.title), t.memory.discard)) api(`/memory/${page.id}/discard`, 'POST').catch((e: Error) => notify(e.message));
  };
  return (
    <section className="mine-part" aria-label={t.mine.knowledge}>
      <header><Text weight="semibold">{t.mine.knowledge}</Text><Text color="secondary" hasTabularNumbers>{pages.length}</Text></header>
      <Text type="supporting" color="secondary">{t.mine.knowledgeHint}</Text>
      <ul className="mine-knowledge">
        {pages.map((page) => (
          <li key={page.id}>
            <span className="mine-knowledge-text">
              <button type="button" className="mine-knowledge-title" onClick={() => showPage(projectId, page.id)}><Text weight="medium" maxLines={1}>{page.title}</Text></button>
              {page.source && <Text type="supporting" color="secondary"><SourceLine projectId={projectId} source={page.source} notify={notify} /></Text>}
            </span>
            <span className="mine-knowledge-acts">
              <Button size="sm" variant="secondary" label={t.memory.confirm} onClick={() => confirm(page)} />
              <ReturnPage projectId={projectId} page={page} notify={notify} />
              <Button size="sm" variant="ghost" label={t.memory.discard} onClick={() => { void discard(page); }} />
              <SnoozeMenu target={{ kind: 'page', id: page.id }} notify={notify} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
