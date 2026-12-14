import { ChatSystemMessage } from '@astryxdesign/core/Chat';
import { savedOf } from '../../../server/src/chat/saved.shared';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import type { ListedPage } from '../platform/memoryList';
import { showPage } from '../platform/route';
import { chatLineId } from '../platform/chatPlace';

export function SavedLine({ line, pages }: { line: ChatLine; pages: ListedPage[] | null }) {
  const t = useT();
  const saved = savedOf(line.text);
  if (!saved) return null;
  const words = t.chat.saved;
  const now = (page: { id: string; title: string }): Pick<ListedPage, 'title' | 'confirmed'> | undefined => (pages ? pages.find((x) => x.id === page.id) : { title: page.title, confirmed: 1 });
  const waits = saved.pages.some((page) => now(page)?.confirmed === 0);
  return (
    <ChatSystemMessage id={chatLineId(line.id)}>
      <span className="saved-line">
        <span>{words[saved.by]}{waits ? ` ${words.needs}` : ''}:</span>
        {saved.notes.length > 0 && <span className="saved-notes">{words.aboutYou} {saved.notes.join('; ')}</span>}
        {saved.pages.map((page) => {
          const found = now(page);
          if (!found) return <s key={page.id} className="saved-gone">{page.title}</s>;
          return (
            <button key={page.id} type="button" className="link" title={found.confirmed ? undefined : t.memory.unconfirmed} onClick={() => showPage(line.project_id, page.id)}>
              {found.title}{!found.confirmed && <span className="tree-unconfirmed" aria-hidden="true" />}
            </button>
          );
        })}
        {saved.tokens > 0 && <span className="saved-cost">· {words.tokens(saved.tokens)}</span>}
      </span>
    </ChatSystemMessage>
  );
}
