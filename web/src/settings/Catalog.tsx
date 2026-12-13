import { useState, type ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';

export interface CatalogEntry { id: string; icon?: string; name: string; hint: string; popular: boolean; found?: string }

export function Catalog({ title, search, entries, onPick }: { title: string; search: string; entries: CatalogEntry[]; onPick: (id: string) => void }) {
  const t = useT();
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState(false);
  const wanted = filter.trim().toLowerCase();
  const shown = entries.filter((e) => (wanted ? e.name.toLowerCase().includes(wanted) : all || e.popular));
  return (
    <>
      <div className="row"><Text type="label">{title}</Text><span className="spacer" /><input className="tree-search model-search" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={search} aria-label={search} /></div>
      <div className="plugin-list">
        {shown.map((e) => (
          <div key={e.id} className="plugin fixed">
            <ServiceIcon icon={e.icon} name={e.name} />
            <span className="plugin-text"><Text weight="medium">{e.name}</Text><Text type="supporting" color="secondary" maxLines={2}>{e.hint}</Text>{e.found && <span className="catalog-found"><Badge variant="success" label={e.found} /></span>}</span>
            <Button size="sm" label={t.models.connectShort} onClick={() => onPick(e.id)} />
          </div>
        ))}
      </div>
      {!wanted && entries.some((e) => !e.popular) && <div className="row"><Button variant="ghost" size="sm" label={all ? t.models.showPopular : t.models.showAll(entries.length)} onClick={() => setAll(!all)} /></div>}
    </>
  );
}

export function ConnectedHead({ emptyHint, isEmpty }: { emptyHint: string; isEmpty: boolean }) {
  const t = useT();
  return (
    <>
      <Text type="label">{t.models.connected}</Text>
      {isEmpty && <div className="model-empty"><Text weight="semibold">{t.models.none}</Text><Text type="supporting" color="secondary">{emptyHint}</Text></div>}
    </>
  );
}

const DIALOG_WIDTH = 520;
export function ConnectFrame({ name, hint, onClose, children }: { name: string; hint: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.models.connect(name)} subtitle={hint} onOpenChange={onClose} />
      <div className="form-body">{children}</div>
    </Dialog>
  );
}
