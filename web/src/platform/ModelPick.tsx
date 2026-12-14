import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Connection } from './api';
import { useT, type Dict } from './i18n';
import { modelOptions, useModels, type OfferedModel } from './useModels';

export interface Picked { account: string; model: string; effort: string }
const AUTOMATIC = '';
const DIALOG_WIDTH = 480;

export const effortsOf = (models: OfferedModel[] | null, model: string) => (models?.find((x) => (model ? x.id === model : x.standard))?.efforts ?? []);
export const accountName = (t: Dict, connections: Connection[], id: string | null) => connections.find((c) => c.id === id)?.name ?? t.modelRoles.automatic;

interface Props { title: string; subtitle?: string; runtime: string; connections: Connection[]; value: Picked; emptyModel: string; emptyAccount?: string | null; accountHint?: string; withEffort?: boolean; onClose: () => void; onSave: (picked: Picked) => void }
export function ModelPickDialog({ title, subtitle, runtime, connections, value, emptyModel, emptyAccount, accountHint, withEffort, onClose, onSave }: Props) {
  const t = useT();
  const [picked, setPicked] = useState<Picked>(value);
  const models = useModels(runtime, picked.account || null);
  const set = (part: Partial<Picked>) => setPicked((before) => ({ ...before, ...part }));
  const efforts = withEffort ? effortsOf(models, picked.model) : [];
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} padding={4}>
      <DialogHeader title={title} {...(subtitle ? { subtitle } : {})} onOpenChange={onClose} />
      <div className="form-body">
        {emptyAccount !== null && (
          <Selector
            label={t.modelRoles.account} description={accountHint ?? t.modelRoles.accountHint} value={picked.account} onChange={(next) => set({ account: next ?? AUTOMATIC, model: '', effort: '' })}
            options={[{ value: AUTOMATIC, label: emptyAccount ?? t.modelRoles.automatic }, ...connections.filter((c) => c.runtimes.includes(runtime)).map((c) => ({ value: c.id, label: c.ok ? c.name : t.modelRoles.broken(c.name) }))]}
          />
        )}
        {models?.length
          ? <Selector label={t.agents.model} value={picked.model} onChange={(next) => set({ model: next ?? '', effort: '' })} options={modelOptions(models.filter((one) => !one.standard), picked.model, emptyModel)} description={models.find((one) => one.id === picked.model)?.description ?? ''} />
          : <TextInput label={t.agents.model} value={picked.model} onChange={(next) => set({ model: next })} isOptional placeholder={t.agents.modelPlaceholder} description={models ? t.agents.modelManual : t.agents.modelLoading} />}
        {efforts.length > 0 && (
          <Selector label={t.chat.effort} description={t.agents.effortHint} value={picked.effort} onChange={(next) => set({ effort: next ?? '' })} options={[{ value: '', label: t.chat.effortAuto }, ...efforts.map((level) => ({ value: level, label: t.chat.efforts[level] }))]} />
        )}
        {!connections.some((c) => c.runtimes.includes(runtime)) && <Text type="supporting" color="secondary">{t.modelRoles.noAccount}</Text>}
        <div className="row end"><Button variant="ghost" label={t.common.cancel} onClick={onClose} /><Button variant="primary" label={t.common.save} onClick={() => onSave(picked)} /></div>
      </div>
    </Dialog>
  );
}

export function ModelValue({ model, account }: { model: string; account: string | null }) {
  return <span className="role-value"><Text weight="medium">{model}</Text>{account && <Text type="supporting" color="secondary">{account}</Text>}</span>;
}
