import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ModelProperties as Properties, PropertySource } from '../../../server/src/agents/modelProperties.shared';
import { useT, type Dict } from '../platform/i18n';
import { runLocal } from './localHooks';
import { tokensOf } from './LocalModels';

type Notify = (m: string) => void;
type Change = { window?: number | null; tools?: boolean | null; images?: boolean | null };

const sourceText = (t: Dict, source: PropertySource) => t.models.properties.sources[source];

function WindowRow({ one, onChange }: { one: Properties; onChange: (change: Change) => void }) {
  const t = useT();
  const words = t.models.properties;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(one.window.value));
  const assumed = one.window.source === 'assumed';
  const save = () => { const value = Number(draft); if (Number.isInteger(value) && value > 0) { onChange({ window: value }); setEditing(false); } };
  if (editing) {
    return (
      <span className="row local-property">
        <span className="grow"><TextInput label={words.windowInput} description={words.windowInputHint} value={draft} onChange={setDraft} /></span>
        <Button size="sm" variant="ghost" label={t.common.cancel} onClick={() => setEditing(false)} />
        <Button size="sm" variant="primary" label={t.common.save} onClick={save} />
      </span>
    );
  }
  return (
    <span className="row local-property">
      <Text>{words.window}</Text>
      <Text weight="medium">{assumed ? words.assumedWindow(tokensOf(t, one.window.value)) : tokensOf(t, one.window.value)}</Text>
      <span className="grow"><Text type="supporting" color={assumed ? 'accent' : 'secondary'}>{assumed ? words.setIt : sourceText(t, one.window.source)}</Text></span>
      {one.window.source === 'user' && <Button size="sm" variant="ghost" label={words.reset} onClick={() => onChange({ window: null })} />}
      <Button size="sm" variant={assumed ? 'secondary' : 'ghost'} label={words.set} onClick={() => { setDraft(String(one.window.value)); setEditing(true); }} />
    </span>
  );
}

function FlagRow({ label, value, source, onChange }: { label: string; value: boolean; source: PropertySource; onChange: (value: boolean | null) => void }) {
  const t = useT();
  const words = t.models.properties;
  return (
    <span className="row local-property">
      <span className="grow"><Switch label={label} value={value} onChange={onChange} /></span>
      <Text type="supporting" color="secondary">{source === 'assumed' ? words.assumedFlag(value ? words.yes : words.no) : sourceText(t, source)}</Text>
      {source === 'user' && <Button size="sm" variant="ghost" label={words.reset} onClick={() => onChange(null)} />}
    </span>
  );
}

function FixedWindow({ one }: { one: Properties }) {
  const t = useT();
  return <span className="row local-property"><Text>{t.models.properties.window}</Text><Text weight="medium">{tokensOf(t, one.window.value)}</Text><span className="grow"><Text type="supporting" color="secondary">{sourceText(t, one.window.source)}</Text></span></span>;
}

function OneModel({ id, one, many, fixedWindow, notify, onSaved }: { id: string; one: Properties; many: boolean; fixedWindow: boolean; notify: Notify; onSaved: (one: Properties) => void }) {
  const t = useT();
  const words = t.models.properties;
  const change = (patch: Change) => { runLocal<Properties>('connection.model_property_set', { id, model: one.model, ...patch }).then(onSaved).catch((e: Error) => notify(e.message)); };
  return (
    <div className="local-properties" aria-label={words.titleOf(one.model)}>
      <Text weight="semibold" maxLines={1}>{many ? words.titleOf(one.model) : words.title}</Text>
      {fixedWindow ? <FixedWindow one={one} /> : <WindowRow key={`${one.window.value}-${one.window.source}`} one={one} onChange={change} />}
      <FlagRow label={words.tools} value={one.tools.value} source={one.tools.source} onChange={(tools) => change({ tools })} />
      <FlagRow label={words.images} value={one.images.value} source={one.images.source} onChange={(images) => change({ images })} />
    </div>
  );
}

export function ModelPropertiesBlock({ id, models, fixedWindow = false, notify }: { id: string; models: string; fixedWindow?: boolean; notify: Notify }) {
  const t = useT();
  const [all, setAll] = useState<Properties[] | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let alive = true;
    runLocal<Properties[]>('connection.model_properties', { id }).then((list) => { if (alive) setAll(list); }).catch((e: Error) => { if (alive) setFailed(e.message); });
    return () => { alive = false; };
  }, [id, models]);
  if (failed) return <Text type="supporting" color="secondary">{failed}</Text>;
  if (!all) return <Text type="supporting" color="secondary">{t.common.loading}</Text>;
  const saved = (one: Properties) => setAll((list) => (list ?? []).map((was) => (was.model === one.model ? one : was)));
  return <>{all.map((one) => <OneModel key={one.model} id={id} one={one} many={all.length > 1} fixedWindow={fixedWindow} notify={notify} onSaved={saved} />)}</>;
}
