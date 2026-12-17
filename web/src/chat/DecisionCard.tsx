import { useState } from 'react';
import { Markdown } from '@astryxdesign/core/Markdown';
import { Text } from '@astryxdesign/core/Text';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { api, decisionOf, type ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { showTaskThread } from '../platform/taskTab';

export function DecisionCard({ line, inTask = false }: { line: ChatLine; inTask?: boolean }) {
  const t = useT();
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState('');
  const decision = decisionOf(line);
  if (!decision) return null;
  const pick = (option: number) => {
    setSending(option); setError('');
    api(`/projects/${line.project_id}/chat/decide`, 'POST', { message_id: line.id, option })
      .catch((e: Error) => setError(e.message)).finally(() => setSending(null));
  };
  const decided = decision.chosen !== null || decision.outdated === true;
  return (
    <div className={`ask decision${decided ? ' decided' : ''}`}>
      <div className="decision-head"><span className="chip">{decision.outdated ? t.chat.decisionOutdated : t.chat.decision}</span>{!inTask && <button type="button" className="link" onClick={() => showTaskThread(line.project_id, decision.task_id)}>{t.chat.decisionTask}</button>}</div>
      <Markdown density="compact" components={MARKDOWN_PARTS}>{decision.summary}</Markdown>
      {decision.options.map((o, i) => (
        <button type="button" key={i} className={`ask-option${decision.chosen === i ? ' on' : ''}`} disabled={decided || sending !== null} onClick={() => pick(i)}>
          <span className="ask-mark" aria-hidden="true">{i + 1}</span>
          <span><b>{o.label}{i === 0 && !decided ? <em className="decision-first">{t.chat.decisionAdvised}</em> : null}</b><small>{t.chat.decisionActions[o.action] ?? o.action}{o.comment ? `: ${o.comment}` : ''}</small></span>
        </button>
      ))}
      {error && !decision.outdated && <span className="decision-error" role="alert">{error}</span>}
      {decision.outdated && <Text type="supporting" color="secondary">{t.chat.decisionOutdatedHint}</Text>}
      {decided && decision.result && <Text type="supporting" color="secondary">{decision.result}</Text>}
    </div>
  );
}
