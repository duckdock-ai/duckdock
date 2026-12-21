import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { SelectableCardGroup } from '@astryxdesign/core/SelectableCardGroup';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { command, type AskShown, type PermissionRule, type Project, type UnaskedShown } from '../platform/api';
import { AskList, askHeadline, choiceLabel, usePermissionsNow } from '../platform/AskCard';
import { Banner } from '@astryxdesign/core/Banner';
import { agoText, useAgo } from '../platform/PullRow';
import { SettingDisclosure, SettingGroup, SettingRow } from '../platform/SettingRows';
import { useT, type Dict } from '../platform/i18n';
import { PERMISSION_TEMPLATES } from '../../../server/src/shapes/permissionTemplates.shared';

const KINDS = ['command', 'edit', 'host', 'page', 'search', 'tool', 'app'] as const;
const EFFECTS = ['ask', 'deny', 'allow'] as const;
const SCOPES = ['project', 'person', 'workspace'] as const;
const PLACES = ['any', 'inside', 'outside'] as const;
const TONES = { allow: 'green', ask: 'blue', deny: 'red' } as const;

const word = (words: Record<string, string>, key: string) => Object.entries(words).find(([one]) => one === key)?.[1] ?? key;
const options = (keys: readonly string[], words: Record<string, string>) => keys.map((value) => ({ value, label: word(words, value) }));

function ruleHint(t: Dict, rule: PermissionRule, now: number): string {
  const origin = rule.origin === 'answer' ? t.permissions.byAnswer(rule.by) : rule.origin === 'set' ? t.permissions.byPerson(rule.by) : '';
  const used = rule.last_used ? t.permissions.lastUsed(agoText(rule.last_used, now, t)) : rule.origin === 'template' ? '' : t.permissions.neverUsed;
  return [word(t.permissions.kinds, rule.kind), word(t.permissions.places, rule.place), word(t.permissions.scopes, rule.scope), origin, used, rule.risk].filter(Boolean).join(' · ');
}

function RuleRow({ rule, focus, notify }: { rule: PermissionRule; focus: string | null; notify: (m: string) => void }) {
  const t = useT();
  const now = useAgo();
  const [busy, setBusy] = useState(false);
  const revoke = () => { setBusy(true); command('permission.rule_revoke', { id: rule.id }).then(() => notify(t.permissions.revoked), (e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  return (
    <SettingRow label={rule.pattern} hint={ruleHint(t, rule, now)} isFocused={rule.id === focus}>
      <span className="perm-rule-end">
        <Badge variant={TONES[rule.effect]} label={word(t.permissions.effects, rule.effect)} />
        <Button size="sm" variant="ghost" label={t.permissions.revoke} isLoading={busy} onClick={revoke} />
      </span>
    </SettingRow>
  );
}

function AnswerRow({ ask, revoked }: { ask: AskShown; revoked: boolean }) {
  const t = useT();
  const now = useAgo();
  const said = ask.status === 'withdrawn' ? t.permissions.withdrawn : t.permissions.answeredBy(ask.answered_by, choiceLabel(t, ask, ask.choice ?? ''));
  const hint = [askHeadline(t, ask), said, ask.answered_at ? agoText(ask.answered_at, now, t) : '', ask.note, revoked ? t.permissions.revoked : ''].filter(Boolean).join(' · ');
  return <SettingRow label={ask.subject} hint={hint}><span className="perm-rule-end"><Badge variant={ask.choice === 'refuse' || ask.choice === 'stop' ? 'red' : 'gray'} label={ask.status === 'withdrawn' ? t.permissions.unanswered : choiceLabel(t, ask, ask.choice ?? ask.status)} /></span></SettingRow>;
}

const URL_TAIL = 24;
const seenText = (ask: UnaskedShown): string => { const said = ask.seen.url ?? ask.seen.query; return typeof said === 'string' && said ? said : ask.subject; };
function UnaskedRow({ ask, notify }: { ask: UnaskedShown; notify: (m: string) => void }) {
  const t = useT();
  const now = useAgo();
  const [busy, setBusy] = useState(false);
  const askNext = () => {
    setBusy(true);
    command('permission.rule_set', { kind: ask.kind, pattern: ask.subject, effect: 'ask', scope: 'project', scope_id: ask.project_id }).then(() => notify(t.permissions.askingNow), (e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const hint = [word(t.permissions.kinds, ask.kind), ask.agent, agoText(ask.asked_at, now, t), t.permissions.byRule(ask.reason.text)].filter(Boolean).join(' · ');
  const seen = seenText(ask);
  const cut = Math.max(0, seen.length - URL_TAIL);
  return (
    <div className="perm-unasked-row">
      <div className="perm-unasked-text">
        <span className="perm-url" title={seen}><span className="perm-url-start">{seen.slice(0, cut)}</span><span className="perm-url-end">{seen.slice(cut)}</span></span>
        <Text type="supporting" color="secondary">{hint}</Text>
      </div>
      <Button size="sm" variant="ghost" label={t.permissions.askNextTime} isLoading={busy} onClick={askNext} />
    </div>
  );
}

function PresetChoice({ project, current, notify }: { project: Project; current: string; notify: (m: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const pick = (chosen: string) => {
    if (chosen === current) return;
    setBusy(true);
    command('permission.template_apply', { project_id: project.id, template: chosen }).then(() => notify(t.permissions.applied(word(t.permissions.templates, chosen))), (e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <div className="set-free perm-presets">
      <SelectableCardGroup label={t.permissions.template} description={t.permissions.templateHint} value={current || null} onChange={pick} isDisabled={busy} controlClassName="perm-preset-cards">
        {PERMISSION_TEMPLATES.map((preset) => (
          <SelectableCard key={preset} value={preset} label={word(t.permissions.templates, preset)} padding={3} width="100%" height="100%">
            <span className="perm-preset">
              <Text weight="semibold">{word(t.permissions.templates, preset)}</Text>
              <Text type="supporting" color="secondary">{word(t.permissions.presetSays, preset)}</Text>
            </span>
          </SelectableCard>
        ))}
      </SelectableCardGroup>
    </div>
  );
}

function NewRule({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const [kind, setKind] = useState<string>('command');
  const [pattern, setPattern] = useState('');
  const [effect, setEffect] = useState<string>('ask');
  const [scope, setScope] = useState<string>('project');
  const [place, setPlace] = useState<string>('any');
  const [busy, setBusy] = useState(false);
  const add = () => {
    setBusy(true);
    command('permission.rule_set', { kind, pattern: pattern.trim(), effect, scope, scope_id: scope === 'project' ? project.id : '', place })
      .then(() => { setPattern(''); notify(t.permissions.added); }, (e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <SettingDisclosure title={t.permissions.add} hint={t.permissions.patternHint}>
      <SettingRow label={t.permissions.kind}><Selector label={t.permissions.kind} isLabelHidden options={options(KINDS, t.permissions.kinds)} value={kind} onChange={(v) => setKind(v ?? kind)} /></SettingRow>
      <SettingRow label={t.permissions.pattern}><TextInput label={t.permissions.pattern} isLabelHidden value={pattern} onChange={setPattern} /></SettingRow>
      <SettingRow label={t.permissions.effect}><Selector label={t.permissions.effect} isLabelHidden options={options(EFFECTS, t.permissions.effects)} value={effect} onChange={(v) => setEffect(v ?? effect)} /></SettingRow>
      <SettingRow label={t.permissions.scope}><Selector label={t.permissions.scope} isLabelHidden options={options(SCOPES, t.permissions.scopes)} value={scope} onChange={(v) => setScope(v ?? scope)} /></SettingRow>
      <SettingRow label={t.permissions.place}><Selector label={t.permissions.place} isLabelHidden options={options(PLACES, t.permissions.places)} value={place} onChange={(v) => setPlace(v ?? place)} /></SettingRow>
      <div className="perm-add"><Button variant="primary" size="sm" label={t.permissions.save} isLoading={busy} isDisabled={!pattern.trim()} onClick={add} /></div>
    </SettingDisclosure>
  );
}

export function PermissionsPanel({ project, focus, notify }: { project: Project | undefined; focus: string | null; notify: (m: string) => void }) {
  const t = useT();
  const { list, failed } = usePermissionsNow(project?.id ?? null);
  if (!list) return failed ? <Banner status="error" title={t.permissions.notLoaded} description={failed} /> : <div className="perm-empty"><Text color="secondary">{t.common.loading}</Text></div>;
  const fromTemplate = list.rules.filter((rule) => rule.origin === 'template');
  const own = list.rules.filter((rule) => rule.origin !== 'template');
  const live = new Set(list.rules.map((rule) => rule.ask_id).filter(Boolean));
  return (
    <>
      <SettingGroup title={t.permissions.open}>
        {list.open.length ? <div className="set-free"><AskList asks={list.open} notify={notify} /></div> : <div className="perm-empty"><Text color="secondary">{t.permissions.openEmpty}</Text></div>}
      </SettingGroup>
      {project && <SettingGroup title={t.permissions.presetTitle}><PresetChoice project={project} current={list.template} notify={notify} /></SettingGroup>}
      <SettingDisclosure title={t.permissions.customize} hint={t.permissions.customizeHint} isOpen={list.rules.some((rule) => rule.id === focus)}>
        {own.map((rule) => <RuleRow key={rule.id} rule={rule} focus={focus} notify={notify} />)}
        {fromTemplate.length > 0 && <div className="perm-empty"><Text type="label" color="secondary">{t.permissions.fromTemplate(word(t.permissions.templates, list.template), fromTemplate.length)}</Text></div>}
        {fromTemplate.map((rule) => <RuleRow key={rule.id} rule={rule} focus={focus} notify={notify} />)}
      </SettingDisclosure>
      {project && <NewRule project={project} notify={notify} />}
      <SettingGroup title={t.permissions.unasked} hint={t.permissions.unaskedHint}>
        {list.unasked.length ? <div className="perm-unasked">{list.unasked.map((ask) => <UnaskedRow key={ask.id} ask={ask} notify={notify} />)}</div> : <div className="perm-empty"><Text color="secondary">{t.permissions.unaskedEmpty}</Text></div>}
      </SettingGroup>
      <SettingGroup title={t.permissions.answered}>
        {list.answered.length ? list.answered.map((ask) => <AnswerRow key={ask.id} ask={ask} revoked={!!ask.rule_id && ask.choice !== 'once' && !live.has(ask.id)} />) : <div className="perm-empty"><Text color="secondary">{t.permissions.answeredEmpty}</Text></div>}
      </SettingGroup>
    </>
  );
}
