import { Selector } from '@astryxdesign/core/Selector';
import type { Project } from '../platform/api';
import { useBranches } from '../platform/useBranches';
import { useT } from '../platform/i18n';

interface Shared { label: string; description?: string | undefined; value: string }

export function BranchPick({ shared, project, onChange }: { shared: Shared; project: Project; onChange: (value: string) => void }) {
  const t = useT();
  const { branches, loaded } = useBranches(project.id);
  const others = branches.filter((name) => name !== project.base_branch);
  return (
    <Selector
      {...shared} isLoading={!loaded} hasSearch searchPlaceholder={t.steps.searchList} emptySearchText={t.steps.listEmpty}
      value={shared.value || ''} onChange={(v) => onChange(v ?? '')}
      options={[{ value: '', label: t.steps.baseBranch(project.base_branch) }, ...others.map((name) => ({ value: name, label: name }))]}
    />
  );
}
