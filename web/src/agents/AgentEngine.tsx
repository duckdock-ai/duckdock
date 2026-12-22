import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { command, type Agent, type Connection, type LeadPlace, type Runtime } from '../platform/api';
import { useT } from '../platform/i18n';
import { followedLead, ModelPickFields, type Picked } from '../platform/ModelPick';
import { SettingRow } from '../platform/SettingRows';
import { fieldMark } from '../platform/drafts';

type Engine = Pick<Agent, 'runtime' | 'connection_id' | 'model' | 'effort'>;
interface Props<F extends Engine> { form: F; setForm: (change: (f: F) => F) => void; connections: Connection[]; runtimes: Runtime[]; notify: (m: string) => void }

export function AgentModelFields<F extends Engine>({ form, setForm, connections, lead, notify }: Omit<Props<F>, 'runtimes'> & { lead: LeadPlace | null | undefined }) {
  const t = useT();
  const followed = followedLead(lead, { ...form, model: '' });
  const place = (connection_id: string) => command<{ runtime: string | null }>('agent.engine', { connection_id, runtime: form.runtime })
    .then(({ runtime }) => { if (runtime) setForm((f) => ({ ...f, runtime })); })
    .catch((e: Error) => notify(e.message));
  const pick = (picked: Picked) => {
    setForm((f) => ({ ...f, connection_id: picked.account || null, model: picked.model, effort: picked.effort }));
    if (form.runtime && picked.account && picked.account !== form.connection_id) void place(picked.account);
  };
  return (
    <ModelPickFields
      runtime={null} listFor={form.runtime} connections={connections} withEffort accountHint={t.agents.accountHint}
      emptyModel={followed?.model ? t.agents.sameAsLead(followed.model) : t.agents.modelDefault} emptyAccount={followed ? t.agents.sameAsLead(followed.connection) : undefined}
      marks={{ account: fieldMark('connection_id'), model: fieldMark('model'), effort: fieldMark('effort') }}
      value={{ account: form.connection_id ?? '', model: form.model, effort: form.effort }}
      onChange={pick}
    />
  );
}

export function EngineRow<F extends Engine>({ form, setForm, connections, runtimes }: Omit<Props<F>, 'notify'>) {
  const t = useT();
  const installed = runtimes.filter((r) => r.available || r.id === form.runtime);
  const choose = (runtime: string) => setForm((f) => {
    const keeps = !runtime || !f.connection_id || connections.find((c) => c.id === f.connection_id)?.runtimes.includes(runtime);
    return keeps ? { ...f, runtime } : { ...f, runtime, connection_id: null, model: '', effort: '' };
  });
  const current = runtimes.find((r) => r.id === form.runtime);
  return (
    <SettingRow label={t.agents.runtime} hint={current && !current.available ? t.agents.runtimeGone : t.agents.runtimeAbout[form.runtime]}>
      <div {...fieldMark('runtime')}><Selector label={t.agents.runtime} isLabelHidden value={form.runtime} onChange={(v) => v !== null && choose(v)} options={[{ value: '', label: t.agents.followsModel }, ...installed.map((r) => ({ value: r.id, label: r.available ? r.label : t.agents.notInstalled(r.label) }))]} /></div>
    </SettingRow>
  );
}

export function EnginesMissing({ runtimes, notify }: { runtimes: Runtime[]; notify: (m: string) => void }) {
  const t = useT();
  const missing = runtimes.filter((r) => !r.available && r.install);
  if (!missing.length) return null;
  const copy = (line: string) => void navigator.clipboard.writeText(line).then(() => notify(t.agents.installCopied));
  return (
    <section className="engines-missing" aria-label={t.agents.missingTitle}>
      <Text type="label" color="secondary">{t.agents.missingTitle}</Text>
      {missing.map((r) => (
        <div key={r.id} className="engine-missing">
          <span className="grow">
            <b>{r.label}</b>
            <Text type="supporting" color="secondary">{t.agents.runtimeMissing[r.id] ?? t.agents.runtimeAbout[r.id]}</Text>
            <code>{r.install}</code>
          </span>
          <Button size="sm" variant="secondary" label={t.common.copy} onClick={() => copy(r.install)} />
        </div>
      ))}
    </section>
  );
}
