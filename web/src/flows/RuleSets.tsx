import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { SettingGroup } from '../platform/SettingRows';
import { checksLine, draftOf, RuleForm, ruleLine, type Offered, type RuleShown } from './Rules';

interface SetShown { id: string; name: string; about: string; shipped: string; rules: RuleShown[] }
interface Props { project: Project; state: State; offered: Offered[]; notify: (m: string) => void; onUsed: () => void }

function SetRules({ set, state, offered, notify, onChanged }: { set: SetShown; state: State; offered: Offered[]; notify: (m: string) => void; onChanged: () => void }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const locked = !!set.shipped;
  const owner = { set_id: set.id };
  return (
    <div className="rule-set-rules">
      {locked && <Text type="supporting" color="secondary">{t.rules.shippedLocked}</Text>}
      {set.rules.map((rule) => locked
        ? (
          <div key={rule.id} className="rule-set-rule">
            <Text type="supporting">{`${rule.position + 1}. ${rule.name} — ${ruleLine(t, rule)}`}</Text>
            {rule.checks.length > 0 && <Text type="supporting" color="secondary">{t.rules.checksAre(rule.combine === 'any' ? t.rules.combines.any : t.rules.combines.all, checksLine(rule.checks))}</Text>}
          </div>
        )
        : <RuleForm key={`${rule.id}-${rule.position}`} owner={owner} state={state} offered={offered} from={draftOf(rule)} notify={notify} onDone={onChanged} />)}
      {!locked && (adding
        ? <RuleForm owner={owner} state={state} offered={offered} from={{ name: t.rules.firstName, event: 'task.waits', checks: '[]', combine: 'all', command: '', input: {}, decides: false, position: set.rules.length, off: false }} notify={notify} onDone={() => { setAdding(false); onChanged(); }} />
        : <div><Button size="sm" variant="secondary" label={t.rules.add} onClick={() => setAdding(true)} /></div>)}
    </div>
  );
}

export function RuleSets({ project, state, offered, notify, onUsed }: Props) {
  const t = useT();
  const [sets, setSets] = useState<SetShown[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const fail = (e: Error) => notify(e.message);
  const load = useCallback(() => { api<{ output: SetShown[] }>('/commands/rule_set.list', 'POST', {}).then((r) => setSets(r.output)).catch((e: Error) => notify(e.message)); }, [notify]);
  useEffect(() => { load(); }, [load]);
  const copy = (set: SetShown) => api<{ output: SetShown }>('/commands/rule_set.copy', 'POST', { id: set.id }).then((r) => { notify(t.rules.copied(r.output.name)); setOpen(r.output.id); load(); }).catch(fail);
  const use = async (set: SetShown) => { if (await ask(t.rules.useConfirm(set.name, project.name), t.rules.use)) api('/commands/rule_set.apply', 'POST', { set_id: set.id, project_id: project.id }).then(() => { notify(t.rules.used(set.name)); onUsed(); }).catch(fail); };
  const remove = async (set: SetShown) => { if (await ask(t.rules.removeSetConfirm(set.name), t.rules.removeSet)) api('/commands/rule_set.remove', 'POST', { id: set.id }).then(load).catch(fail); };
  const make = () => api<{ output: SetShown }>('/commands/rule_set.save', 'POST', { name: name.trim() }).then((r) => { setName(''); setOpen(r.output.id); load(); }).catch(fail);
  return (
    <SettingGroup title={t.rules.setsTitle} hint={t.rules.setsHint}>
      <div className="set-free rule-sets">
        {sets.map((set) => (
          <div key={set.id} className="rule-set">
            <div className="row rule-set-head">
              <div className="rule-set-title">
                <Text weight="medium">{set.name}</Text>
                <Text type="supporting" color="secondary">{[set.shipped ? t.rules.shipped : t.rules.own, t.rules.count(set.rules.length), set.about].filter(Boolean).join(' · ')}</Text>
              </div>
              <Button size="sm" variant="ghost" label={open === set.id ? t.rules.hide : set.shipped ? t.rules.view : t.rules.edit} onClick={() => setOpen(open === set.id ? null : set.id)} />
              <Button size="sm" variant="ghost" label={t.rules.copy} onClick={() => { void copy(set); }} />
              {!set.shipped && <Button size="sm" variant="ghost" label={t.rules.removeSet} onClick={() => { void remove(set); }} />}
              <Button size="sm" variant="secondary" label={t.rules.use} isDisabled={!set.rules.length} onClick={() => { void use(set); }} />
            </div>
            {open === set.id && <SetRules set={set} state={state} offered={offered} notify={notify} onChanged={load} />}
          </div>
        ))}
        <div className="row">
          <TextInput label={t.rules.newSet} isLabelHidden placeholder={t.rules.newSet} value={name} onChange={setName} />
          <Button size="sm" label={t.rules.makeSet} isDisabled={!name.trim()} onClick={() => { void make(); }} />
        </div>
      </div>
    </SettingGroup>
  );
}
