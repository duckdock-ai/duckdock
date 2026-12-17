import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { proposalOf } from '../../../server/src/chat/proposal.shared';
import { api, type ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { ProjectBadge, projectInput } from '../platform/projectBadge';

export function ProposalCard({ line }: { line: ChatLine }) {
  const t = useT();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const proposal = proposalOf(line.text);
  if (!proposal) return null;
  const { items, done } = proposal;
  const resultOf = (i: number) => done?.results[i];
  const doIt = () => {
    setRunning(true); setError('');
    api(`/projects/${line.project_id}/chat/proposals/${line.id}/run`, 'POST').catch((e: Error) => setError(e.message)).finally(() => setRunning(false));
  };
  return (
    <div id={chatLineId(line.id)} className={`proposal-card${done ? ' done' : ''}`}>
      <Text type="supporting" color="secondary">{t.chat.proposal.title(items.length)}</Text>
      <ul className="proposal-items">
        {items.map((item, i) => {
          const result = resultOf(i);
          return (
            <li key={i} className={result && !result.ok ? 'refused' : undefined}>
              <span className="proposal-title"><Text wordBreak="break-word">{item.title}</Text><ProjectBadge id={projectInput(item.input)} home={line.project_id} /></span>
              {item.shown && item.shown !== item.title && <Text type="supporting" color="secondary" maxLines={2} wordBreak="break-word">{item.shown}</Text>}
              {result && !result.ok && <span className="proposal-refused">{t.chat.proposal.refused}: {result.said}</span>}
            </li>
          );
        })}
      </ul>
      <div className="proposal-foot">
        {done ? <Text type="supporting" color="secondary">{done.by ? t.chat.proposal.doneBy(done.by) : t.chat.proposal.done}</Text>
          : <Button variant="primary" size="sm" label={t.chat.proposal.run} isLoading={running} isDisabled={running} onClick={doIt} />}
        {error && <span className="decision-error" role="alert">{error}</span>}
      </div>
    </div>
  );
}
