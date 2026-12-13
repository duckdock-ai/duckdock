import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { branchWebUrl, commitWebUrl } from '../../../server/src/projects/webAddress.shared';
import { deliveredOf, type Delivered } from '../../../server/src/platform/merge.shared';
import { api, type Project, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

const SHORT_SHA = 7;

function Delivery({ delivered, remote }: { delivered: Delivered; remote: string | null }) {
  const t = useT();
  const web = remote ? commitWebUrl(remote, delivered.after) : null;
  const sha = delivered.after.slice(0, SHORT_SHA);
  const added = delivered.files.reduce((n, f) => n + (f.added ?? 0), 0);
  const removed = delivered.files.reduce((n, f) => n + (f.removed ?? 0), 0);
  const parts = [t.task.mergedInto(delivered.into), t.steps.choices.merge_method?.[delivered.method] ?? delivered.method, t.task.mergedFiles(delivered.files.length), `+${added} −${removed}`, t.task.cleanups[delivered.cleanup]];
  return (
    <div className="branch-delivered">
      <NavIcon name="check" />
      <Text type="supporting">{parts.join(' · ')}</Text>
      {web ? <a className="branch-sha" href={web} target="_blank" rel="noreferrer">{sha}</a> : <code className="branch-sha">{sha}</code>}
    </div>
  );
}

const remotes = new Map<string, Promise<string | null>>();
const remoteOf = (projectId: string) => {
  const known = remotes.get(projectId) ?? api<{ remote: { url: string } | null }>(`/projects/${projectId}/repository`).then((facts) => facts.remote?.url ?? null).catch(() => null);
  remotes.set(projectId, known);
  return known;
};

export function BranchFact({ task, project, notify }: { task: Task; project: Project; notify: (m: string) => void }) {
  const t = useT();
  const [remote, setRemote] = useState<string | null>(null);
  useEffect(() => { void remoteOf(project.id).then(setRemote); }, [project.id]);
  if (!task.branch) return null;
  const branch = task.branch;
  const delivered = deliveredOf(task.delivered);
  const web = remote ? branchWebUrl(remote, branch) : null;
  const copy = () => void navigator.clipboard.writeText(branch).then(() => notify(t.task.branchCopied));
  return (
    <div className="branch-fact">
      <div className="branch-line">
        <span className="branch-chip" title={branch}><NavIcon name="branch" /><code>{branch}</code></span>
        <button type="button" className="icon-btn tip" aria-label={t.task.branchCopy} onClick={copy}><NavIcon name="copy" /></button>
        {web && <a className="icon-btn tip" href={web} target="_blank" rel="noreferrer" aria-label={t.task.branchOpen(new URL(web).hostname)}><NavIcon name="link" /></a>}
      </div>
      <Text type="supporting" color="secondary">{t.task.branchFrom(project.base_branch)}</Text>
      {delivered && delivered.after !== delivered.before && <Delivery delivered={delivered} remote={remote} />}
      {task.worktree && <code className="branch-path" title={t.task.worktreeTitle}>{task.worktree}</code>}
    </div>
  );
}
