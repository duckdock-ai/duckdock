import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, type KnowledgeProposal } from '../platform/api';
import { useT } from '../platform/i18n';
import { diffLines } from '../platform/diffLines';
import { DiagramView } from '../knowledge/Diagram';
import { NO_PLACES } from '../knowledge/useDiagram';

const STATUS_COLOR: Record<KnowledgeProposal['status'], string> = { open: 'blue', accepted: 'green', rejected: 'gray' };
const STALE_COLOR = 'orange';
const DIAGRAM_KIND = 'diagram';

export function TaskKnowledge({ taskId, projectId, stamp, notify }: { taskId: string; projectId: string; stamp: string; notify: (m: string) => void }) {
  const t = useT();
  const [list, setList] = useState<KnowledgeProposal[] | null>(null);
  useEffect(() => {
    let live = true;
    api<KnowledgeProposal[]>(`/tasks/${taskId}/proposals`).then((got) => { if (live) setList(got); }).catch((e: Error) => notify(e.message));
    return () => { live = false; };
  }, [taskId, stamp, notify]);
  const decide = (p: KnowledgeProposal, verb: 'accept' | 'reject', force = false) =>
    api<KnowledgeProposal>(`/proposals/${p.id}/${verb}`, 'POST', { force }).then((got) => setList((now) => now?.map((x) => (x.id === got.id ? got : x)) ?? null)).catch((e: Error) => notify(e.message));
  if (list === null) return <div className="task-knowledge"><Text color="secondary">{t.common.loading}</Text></div>;
  if (!list.length) return <div className="task-knowledge"><Text color="secondary">{t.proposals.none}</Text></div>;
  return (
    <div className="task-knowledge">
      {list.some((p) => p.status === 'open') && <Text type="supporting" color="secondary">{t.proposals.lands}</Text>}
      {list.map((p) => (
        <section key={p.id} className={`proposal proposal-${p.status}`}>
          <header>
            <span className={`chip chip-${p.stale ? STALE_COLOR : STATUS_COLOR[p.status]}`}>{p.stale ? t.proposals.stale : t.proposals.status[p.status]}</span>
            {p.memory_id || p.status === 'accepted'
              ? <a className="proposal-page" href={`/p/${projectId}/memory?page=${p.memory_id ?? p.id}`}>{p.title}</a>
              : <Text weight="semibold">{p.title}</Text>}
            <Text type="supporting" color="secondary">{p.memory_id ? t.proposals.edits : t.proposals.fresh} · {p.author}</Text>
            <span className="spacer" />
            {p.status === 'open' && <Button size="sm" variant="ghost" label={t.proposals.reject} onClick={() => void decide(p, 'reject')} />}
            {p.status === 'open' && <Button size="sm" label={p.stale ? t.proposals.acceptOver : t.proposals.accept} onClick={() => void decide(p, 'accept', p.stale)} />}
          </header>
          {p.reason && <Text type="supporting">{p.reason}</Text>}
          {p.stale && <Text type="supporting" color="secondary">{t.proposals.staleHint}</Text>}
          {p.kind === DIAGRAM_KIND && <div className="proposal-diagram"><DiagramView page={{ id: p.id, body: p.body, layout: NO_PLACES }} notify={notify} /></div>}
          <div className="memory-diff"><pre>{diffLines(p.current, p.body).filter((c, i, all) => c.sign !== ' ' || all[i - 1]?.sign !== ' ' || all[i + 1]?.sign !== ' ').map((c, i) => <span key={i} className={c.sign === '+' ? 'add' : c.sign === '-' ? 'del' : ''}>{c.sign} {c.text}{'\n'}</span>)}</pre></div>
        </section>
      ))}
    </div>
  );
}
