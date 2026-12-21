import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import type { LocalCatalog, LocalServer, LocalServerModel } from '../../../server/src/local/local.shared';
import type { Connection } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { runLocal } from './localHooks';
import { tokensOf } from './LocalModels';
import { ModelPropertiesBlock } from './ModelProperties';
import { TuneButton } from './Models';

type Notify = (m: string) => void;
const COMPUTER_ICON = 'computer';
const AUTO = 'auto';
const BACKEND_NAMES: Record<string, string> = { metal: 'Metal', cuda: 'CUDA 13', cuda12: 'CUDA 12', vulkan: 'Vulkan', hip: 'ROCm', cpu: 'CPU' };
const DOT = { off: 'neutral', starting: 'warning', running: 'success', failed: 'error' } as const;
const RESIDENT = new Set(['loaded', 'ready']);
interface Checked { engine: string | null; models: number; server: string; server_error: string; reply: string | null; replied: boolean }

const nameOf = (catalog: LocalCatalog | null, id: string) => catalog?.models.find((row) => row.id === id)?.name ?? id;

function modelLine(t: Dict, model: LocalServerModel, isDefault: boolean): string {
  const words = t.models.local.here;
  const memory = RESIDENT.has(model.state) ? [words.inMemory, model.spilled ? words.partRam : words.allGpu] : [model.state === 'loading' ? words.loading : words.notInMemory];
  return [...memory, words.context(tokensOf(t, model.window)), ...(isDefault ? [words.defaultChats] : [])].join(' · ');
}

function checkLine(t: Dict, checked: Checked): string {
  const words = t.models.local.here.checks;
  if (!checked.engine) return words.noEngine;
  if (!checked.models) return words.noModel;
  if (checked.server !== 'running') return words.notRunning(checked.server_error);
  return checked.replied ? words.replied(checked.reply ?? '') : words.noReply;
}

function WindowChoice({ model, notify }: { model: LocalServerModel; notify: Notify }) {
  const t = useT();
  const words = t.models.local.here;
  const choose = (value: string | null) => { void runLocal('local.window_set', { model_id: model.id, window: value === AUTO || value === null ? null : Number(value) }).catch((e: Error) => notify(e.message)); };
  const options = [{ value: AUTO, label: words.windowAuto(tokensOf(t, model.window)) }, ...model.steps.map((step) => ({ value: String(step), label: tokensOf(t, step) }))];
  return <Selector label={words.windowLabel} description={words.windowHint} options={options} value={model.chosen ? String(model.chosen) : AUTO} onChange={choose} />;
}

export function EngineRow({ server, notify }: { server: LocalServer; notify: Notify }) {
  const t = useT();
  const words = t.models.local.here;
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const check = () => { setChecking(true); runLocal<Checked>('local.check').then(setChecked).catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const turn = (name: string) => { void runLocal(name).catch((e: Error) => notify(e.message)); };
  const [build = server.release, backend = ''] = (server.engine ?? server.release).split(' ');
  const engine = [build, BACKEND_NAMES[backend] ?? backend].filter(Boolean).join(' · ');
  return (
    <section className="model-row local-model" aria-label={words.engine(engine)}>
      <div className="model-row-head">
        <span className="plugin-text"><Text weight="semibold" maxLines={1}>{words.engine(engine)}</Text><Text type="supporting" color="secondary" maxLines={2}>{server.status === 'running' && server.base_url ? words.engineLine(server.base_url.replace(/^https?:\/\//, '').replace(/\/v1$/, '')) : words.statuses[server.status]}</Text></span>
        <StatusDot variant={DOT[server.status]} isPulsing={server.status === 'starting'} label={words.statuses[server.status]} />
        <Button size="sm" label={words.check} isLoading={checking} isDisabled={checking} onClick={check} />
        {server.status === 'running' || server.status === 'starting' ? <Button size="sm" variant="ghost" label={words.turnOff} onClick={() => turn('local.stop')} /> : <Button size="sm" variant="primary" label={words.turnOn} onClick={() => turn('local.start')} />}
      </div>
      {server.status === 'failed' && <div className="model-row-note"><Text type="supporting" wordBreak="break-word">{words.failed(server.error)}</Text></div>}
      {checked && <div className={`model-result ${checked.replied ? 'ok' : 'failed'}`} role="status"><Text weight="semibold">{checked.replied ? words.checks.passed : words.checks.failed}</Text><Text type="supporting" color="secondary" wordBreak="break-word" maxLines={3}>{checkLine(t, checked)}</Text></div>}
    </section>
  );
}

function Loading({ percent }: { percent: number | null }) {
  const t = useT();
  const words = t.models.local.here;
  return <div className="local-job"><ProgressBar label={words.loading} isLabelHidden value={percent ?? 0} isIndeterminate={percent === null} /><Text type="supporting" color="secondary">{percent === null ? words.loading : words.loadingAt(percent)}</Text></div>;
}

export function ThisComputerRow({ connection, server, catalog, chatModel, notify }: { connection: Connection; server: LocalServer; catalog: LocalCatalog | null; chatModel: string; notify: Notify }) {
  const t = useT();
  const words = t.models.local.here;
  const [open, setOpen] = useState(false);
  const model = server.models.find((one) => one.id === chatModel) ?? server.models.find((one) => !one.refused);
  const loading = model ? server.loading[model.id] : undefined;
  const title = model ? words.title(nameOf(catalog, model.id)) : words.name;
  const unload = () => { if (model) void runLocal('local.unload', { model_id: model.id }).catch((e: Error) => notify(e.message)); };
  const state = server.status === 'running' ? (loading ? words.loadingShort : model && RESIDENT.has(model.state) ? words.working : words.resting) : words.statuses[server.status];
  return (
    <section className="model-row local-model" aria-label={title}>
      <div className="model-row-head">
        <button type="button" className="model-row-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ServiceIcon icon={COMPUTER_ICON} name={words.name} />
          <span className="plugin-text"><Text weight="semibold" maxLines={1}>{title}</Text><Text type="supporting" color="secondary" maxLines={1}>{model ? modelLine(t, model, model.id === chatModel) : connection.base_url}</Text></span>
        </button>
        <StatusDot variant={server.status === 'running' ? (connection.ok ? 'success' : 'warning') : DOT[server.status]} isPulsing={!!loading} label={state} />
        <Text weight="medium">{state}</Text>
        {model && RESIDENT.has(model.state) && <Button size="sm" label={words.unload} onClick={unload} />}
        <TuneButton open={open} onToggle={() => setOpen(!open)} />
      </div>
      {loading && <div className="model-row-note"><Loading percent={loading.percent} /></div>}
      {open && (
        <div className="form-body model-row-edit">
          {model && <WindowChoice model={model} notify={notify} />}
          <ModelPropertiesBlock id={connection.id} models={connection.models} fixedWindow notify={notify} />
        </div>
      )}
    </section>
  );
}
