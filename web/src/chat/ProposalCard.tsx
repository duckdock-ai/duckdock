import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Text } from '@astryxdesign/core/Text';
import { proposalOf, type ProposalItem, type ProposalResult } from '../../../server/src/chat/proposal.shared';
import { api, type ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { ProjectBadge, projectInput } from '../platform/projectBadge';

function ProposalRow({ item, result, open, kept, onKeep, home }: { item: ProposalItem; result: ProposalResult | undefined; open: boolean; kept: boolean; onKeep: (on: boolean) => void; home: string }) {
  const t = useT();
  const refused = !!result && !result.ok && !result.skipped;
  const leftOut = !!result?.skipped || (open && !kept);
  return (
    <li className={refused ? 'refused' : leftOut ? 'left-out' : undefined}>
      <span className="proposal-title">
        {open && <CheckboxInput label={t.chat.proposal.keep(item.title)} isLabelHidden value={kept} onChange={onKeep} />}
        <Text wordBreak="break-word">{item.title}</Text><ProjectBadge id={projectInput(item.input)} home={home} />
      </span>
      {item.shown && item.shown !== item.title && <Text type="supporting" color="secondary" maxLines={2} wordBreak="break-word">{item.shown}</Text>}
      {result?.skipped && <Text type="supporting" color="secondary">{t.chat.proposal.leftOut}</Text>}
      {refused && <span className="proposal-refused">{t.chat.proposal.refused}: {result.said}</span>}
    </li>
  );
}

export function ProposalCard({ line }: { line: ChatLine }) {
  const t = useT();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [skip, setSkip] = useState<number[]>([]);
  const proposal = proposalOf(line.text);
  if (!proposal) return null;
  const { items, done } = proposal;
  const several = items.length > 1;
  const keptCount = items.length - skip.length;
  const doIt = () => {
    setRunning(true); setError('');
    api(`/projects/${line.project_id}/chat/proposals/${line.id}/run`, 'POST', { skip }).catch((e: Error) => setError(e.message)).finally(() => setRunning(false));
  };
  return (
    <div id={chatLineId(line.id)} className={`proposal-card${done ? ' done' : ''}`}>
      <Text type="supporting" color="secondary">{t.chat.proposal.title(items.length)}</Text>
      <ul className="proposal-items">
        {items.map((item, i) => <ProposalRow key={i} item={item} result={done?.results[i]} open={!done && several} kept={!skip.includes(i)} onKeep={(on) => setSkip(on ? skip.filter((x) => x !== i) : [...skip, i])} home={line.project_id} />)}
      </ul>
      <div className="proposal-foot">
        {done ? <Text type="supporting" color="secondary">{done.by ? t.chat.proposal.doneBy(done.by) : t.chat.proposal.done}</Text>
          : <Button variant="primary" size="sm" label={skip.length ? t.chat.proposal.runSome(keptCount) : t.chat.proposal.run} isLoading={running} isDisabled={running || !keptCount} onClick={doIt} />}
        {error && <span className="decision-error" role="alert">{error}</span>}
      </div>
    </div>
  );
}
