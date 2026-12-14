import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

interface Suggested { prepare: string; check: string; from: string }
interface Facts {
  remote: { url: string; host: string } | null;
  default_branch: string;
  ahead: number | null;
  behind: number | null;
  suggested: Suggested | null;
  workspace: 'repo' | 'folder' | 'own';
  rules_cut: { file: string; kb: number; read_kb: number }[];
}
export interface RepositoryDraft { branch: string; prepare: string; check: string }

function Fact({ name, children, action }: { name: string; children: ReactNode; action?: ReactNode }) {
  return <li><small>{name}</small><span>{children}</span>{action}</li>;
}

export function RepositoryFacts({ project, draft, branches, onTake }: { project: Project; draft: RepositoryDraft; branches: string[]; onTake: (patch: Partial<RepositoryDraft>) => void }) {
  const t = useT();
  const words = t.repository;
  const [facts, setFacts] = useState<Facts | null>(null);
  useEffect(() => { api<Facts>(`/projects/${project.id}/repository`).then(setFacts).catch(() => setFacts(null)); }, [project.id, project.base_branch]);
  const suggested = facts?.suggested;
  const take = (patch: Partial<RepositoryDraft>) => <Button variant="secondary" size="sm" label={words.take} onClick={() => onTake(patch)} />;
  return (
    <section className="repo-facts">
      <Text type="label">{t.settings.repository}</Text>
      <ul>
        <Fact name={words.folder}><code>{project.repo_path}</code>{facts && words.kinds[facts.workspace] && <em>{words.kinds[facts.workspace]}</em>}</Fact>
        {facts?.workspace === 'repo' && <Fact name={words.remote}>{facts.remote ? <><code>{facts.remote.url}</code>{facts.ahead !== null && facts.behind !== null && <em>{words.apart(facts.ahead, facts.behind)}</em>}</> : <em>{words.noRemote}</em>}</Fact>}
        {facts && facts.default_branch !== draft.branch && <Fact name={words.defaultBranch} action={branches.includes(facts.default_branch) ? take({ branch: facts.default_branch }) : undefined}><code>{facts.default_branch}</code><em>{words.baseIs(draft.branch)}</em></Fact>}
        {suggested?.prepare && suggested.prepare !== draft.prepare && <Fact name={words.prepare(suggested.from)} action={take({ prepare: suggested.prepare })}><code>{suggested.prepare}</code></Fact>}
        {facts?.rules_cut.map((cut) => <Fact key={cut.file} name={words.instructions}><code>{cut.file}</code><em>{words.rulesCut(cut.kb, cut.read_kb)}</em></Fact>)}
        {suggested?.check && suggested.check !== draft.check && <Fact name={words.check(suggested.from)} action={take({ check: suggested.check })}><code>{suggested.check}</code></Fact>}
      </ul>
    </section>
  );
}
