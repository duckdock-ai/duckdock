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

interface FieldProps { runtime: string; connections: Connection[]; value: Picked; emptyModel: string; withEffort?: boolean; marks?: Partial<Record<keyof Picked, Record<string, string>>>; onChange: (picked: Picked) => void }
export function ModelPickFields({ runtime, connections, value, emptyModel, withEffort, marks = {}, onChange }: FieldProps) {
  const t = useT();
  const models = useModels(runtime, value.account || null);
  const set = (part: Partial<Picked>) => onChange({ ...value, ...part });
  const efforts = withEffort ? effortsOf(models, value.model) : [];
  return (
    <>
      <div {...marks.account}>
        <Selector
          label={t.modelRoles.account} description={t.modelRoles.accountHint} value={value.account} onChange={(next) => set({ account: next ?? AUTOMATIC, model: '', effort: '' })}
          options={[{ value: AUTOMATIC, label: t.modelRoles.automatic }, ...connections.filter((c) => c.runtimes.includes(runtime)).map((c) => ({ value: c.id, label: c.ok ? c.name : t.modelRoles.broken(c.name) }))]}
        />
      </div>
      <div {...marks.model}>
        {models?.length
          ? <Selector label={t.agents.model} value={value.model} onChange={(next) => set({ model: next ?? '', effort: '' })} options={modelOptions(models.filter((one) => !one.standard), value.model, emptyModel)} description={models.find((one) => one.id === value.model)?.description ?? ''} />
          : <TextInput label={t.agents.model} value={value.model} onChange={(next) => set({ model: next })} isOptional placeholder={t.agents.modelPlaceholder} description={models ? t.agents.modelManual : t.agents.modelLoading} />}
      </div>
      {efforts.length > 0 && (
        <div {...marks.effort}>
          <Selector label={t.chat.effort} description={t.agents.effortHint} value={value.effort} onChange={(next) => set({ effort: next ?? '' })} options={[{ value: '', label: t.chat.effortAuto }, ...efforts.map((level) => ({ value: level, label: t.chat.efforts[level] }))]} />
        </div>
      )}
      {!connections.some((c) => c.runtimes.includes(runtime)) && <Text type="supporting" color="secondary">{t.modelRoles.noAccount}</Text>}
    </>
  );
}

interface Props { title: string; subtitle?: string; runtime: string; connections: Connection[]; value: Picked; emptyModel: string; withEffort?: boolean; onClose: () => void; onSave: (picked: Picked) => void }
export function ModelPickDialog({ title, subtitle, runtime, connections, value, emptyModel, withEffort, onClose, onSave }: Props) {
  const t = useT();
  const [picked, setPicked] = useState<Picked>(value);
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} padding={4}>
      <DialogHeader title={title} {...(subtitle ? { subtitle } : {})} onOpenChange={onClose} />
      <div className="form-body">
        <ModelPickFields runtime={runtime} connections={connections} value={picked} emptyModel={emptyModel} withEffort={withEffort} onChange={setPicked} />
        <div className="row end"><Button variant="ghost" label={t.common.cancel} onClick={onClose} /><Button variant="primary" label={t.common.save} onClick={() => onSave(picked)} /></div>
      </div>
    </Dialog>
  );
}

export function ModelValue({ model, account }: { model: string; account: string | null }) {
  return <span className="role-value"><Text weight="medium">{model}</Text>{account && <Text type="supporting" color="secondary">{account}</Text>}</span>;
}
