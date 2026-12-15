import type { Connection } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { nameOf, useOffered } from '../settings/Models';

export function ModelChips({ connections }: { connections: Connection[] }) {
  const t = useT();
  const [offered] = useOffered();
  const providerOf = (c: Connection) => { const spec = offered?.find((p) => p.id === c.provider); return spec ? nameOf(t, spec) : ''; };
  return (
    <>
      {connections.map((c) => {
        const provider = providerOf(c);
        return (
          <span key={c.id} className="intro-chip ok">
            <NavIcon name="model" />{c.name}
            {provider && provider !== c.name && <span className="intro-chip-note">{provider}</span>}
          </span>
        );
      })}
    </>
  );
}
