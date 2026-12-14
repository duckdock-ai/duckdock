import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { CUT_TURN_OUTCOMES, cutTurnOf } from '../../../server/src/chat/cutTurn.shared';
import { api, type ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';

export function CutTurnCard({ line, path, notify }: { line: ChatLine; path: string; notify: (m: string) => void }) {
  const t = useT();
  const cut = cutTurnOf(line.text);
  if (!cut) return null;
  const decide = (action: 'retry' | 'drop') => { api(`${path}/unknown/${cut.input_id}`, 'POST', { action }).catch((e: Error) => notify(e.message)); };
  const decided = line.outcome === CUT_TURN_OUTCOMES.retried ? t.chat.cutRetried : line.outcome === CUT_TURN_OUTCOMES.dropped ? t.chat.cutDropped : null;
  return (
    <div className="chat-cut-turn">
      <Banner
        status={decided ? 'info' : 'warning'}
        title={t.chat.cutTitle}
        description={cut.question ? `${t.chat.cutText} ${t.chat.cutQuestion}` : t.chat.cutText}
        collapsible={false}
      >
        {decided ? <Text type="supporting">{decided}</Text> : (
          <span className="row">
            <Button size="sm" variant="primary" label={t.chat.cutRetry} onClick={() => decide('retry')} />
            <Button size="sm" variant="secondary" label={t.chat.cutDrop} onClick={() => decide('drop')} />
          </span>
        )}
      </Banner>
    </div>
  );
}
