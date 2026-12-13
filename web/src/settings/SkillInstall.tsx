import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

type FindingKind = 'threat' | 'link' | 'binary' | 'large' | 'many';
type Threat = 'injection' | 'concealed' | 'secrets' | 'destructive' | 'hidden';
type State = 'new' | 'update' | 'edited' | 'taken' | 'unnamed';
interface Finding { file: string; kind: FindingKind; threat?: Threat }
export interface Unmet { kind: 'bin' | 'env' | 'os'; name: string }
interface Candidate { name: string; description: string; folder: string; files: { path: string }[]; findings: Finding[]; unmet: Unmet[]; state: State }
interface Inspection { id: string; source: string; ref: string; path: string; commit: string; skills: Candidate[] }

const DIALOG_WIDTH = 680;
const COMMIT_SHOWN = 8;
const FINDINGS_SHOWN = 6;
const fits = (skill: Candidate) => !skill.findings.length && skill.state !== 'taken' && skill.state !== 'unnamed';
export const unmetText = (t: Dict, unmet: Unmet[]) => unmet.map((need) => t.skillInstall.needs[need.kind](need.name)).join(' · ');

function CandidateRow({ skill, picked, onPick }: { skill: Candidate; picked: boolean; onPick: (on: boolean) => void }) {
  const t = useT();
  const words = t.skillInstall;
  const said = (finding: Finding) => `${finding.file} — ${finding.kind === 'threat' && finding.threat ? words.threats[finding.threat] : words.findings[finding.kind]}`;
  return (
    <div className={`install-row${fits(skill) ? '' : ' refused'}`}>
      <CheckboxInput label={words.pick(skill.name)} isLabelHidden isDisabled={!fits(skill)} value={picked && fits(skill)} onChange={onPick} />
      <div className="install-text">
        <div className="row install-name">
          <Text weight="medium">{skill.name || skill.folder}</Text>
          <Badge variant={fits(skill) ? (skill.state === 'edited' ? 'yellow' : 'neutral') : 'red'} label={fits(skill) ? words.states[skill.state] : skill.findings.length ? words.unsafe : words.states[skill.state]} />
          <Text type="supporting" color="secondary">{words.files(skill.files.length)}</Text>
        </div>
        {skill.description && <Text type="supporting" color="secondary" maxLines={2}>{skill.description}</Text>}
        {skill.findings.slice(0, FINDINGS_SHOWN).map((finding, i) => <small key={i} className="note-error">{said(finding)}</small>)}
        {skill.findings.length > FINDINGS_SHOWN && <small className="note-error">{words.more(skill.findings.length - FINDINGS_SHOWN)}</small>}
        {skill.state === 'edited' && fits(skill) && <small className="note-warning">{words.editedHint}</small>}
        {skill.unmet.length > 0 && <small className="note-warning">{words.notReady(unmetText(t, skill.unmet))}</small>}
      </div>
    </div>
  );
}

function Report({ report, onDone, onBack, notify }: { report: Inspection; onDone: (names: string[]) => void; onBack: () => void; notify: (m: string) => void }) {
  const t = useT();
  const words = t.skillInstall;
  const [picked, setPicked] = useState<string[]>(report.skills.filter((skill) => fits(skill) && skill.state !== 'edited').map((skill) => skill.name));
  const [busy, setBusy] = useState(false);
  const refused = report.skills.filter((skill) => !fits(skill)).length;
  const overwrite = report.skills.some((skill) => skill.state === 'edited' && picked.includes(skill.name));
  const install = () => {
    setBusy(true);
    api<{ installed: string[] }>('/skills/install', 'POST', { id: report.id, names: picked, overwrite }).then((made) => onDone(made.installed)).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <>
      <div className="install-source">
        <Text type="supporting" color="secondary">{words.from}</Text><Text type="supporting" wordBreak="break-word">{report.source}{report.path ? ` · ${report.path}` : ''}</Text>
        {report.commit && <><Text type="supporting" color="secondary">{words.version}</Text><Text type="supporting">{report.ref ? `${report.ref} · ` : ''}{report.commit.slice(0, COMMIT_SHOWN)}</Text></>}
        <Text type="supporting" color="secondary">{words.checked}</Text><Text type="supporting">{refused ? words.someRefused(report.skills.length, refused) : words.allClean(report.skills.length)}</Text>
      </div>
      <div className="install-list">
        {report.skills.map((skill) => <CandidateRow key={skill.folder} skill={skill} picked={picked.includes(skill.name)} onPick={(on) => setPicked((now) => (on ? [...now, skill.name] : now.filter((name) => name !== skill.name)))} />)}
      </div>
      <div className="row end">
        <Button variant="ghost" label={words.back} onClick={onBack} />
        <Button variant="primary" label={words.install(picked.length)} isLoading={busy} isDisabled={busy || !picked.length} onClick={install} />
      </div>
    </>
  );
}

export function InstallDialog({ onClose, onDone, notify }: { onClose: () => void; onDone: (names: string[]) => void; notify: (m: string) => void }) {
  const t = useT();
  const words = t.skillInstall;
  const [source, setSource] = useState('');
  const [path, setPath] = useState('');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Inspection | null>(null);
  const drop = () => { if (report) api(`/skills/quarantine/${report.id}`, 'DELETE').catch(() => {}); };
  const inspect = () => {
    setBusy(true);
    api<Inspection>('/skills/inspect', 'POST', { source, path, ref }).then(setReport).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const close = () => { drop(); onClose(); };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={words.title} subtitle={report ? words.reportHint : words.hint} onOpenChange={close} />
      <div className="form-body">
        {report
          ? <Report report={report} onDone={onDone} onBack={() => { drop(); setReport(null); }} notify={notify} />
          : (
            <>
              <TextInput label={words.source} description={words.sourceHint} value={source} onChange={setSource} placeholder="https://github.com/owner/repository" />
              <div className="row install-more">
                <TextInput label={words.path} description={words.pathHint} value={path} onChange={setPath} placeholder="skills/release-notes" />
                <TextInput label={words.ref} description={words.refHint} value={ref} onChange={setRef} placeholder="main" />
              </div>
              <div className="row end"><Button variant="ghost" label={t.common.cancel} onClick={close} /><Button variant="primary" label={busy ? words.checking : words.check} isLoading={busy} isDisabled={busy || !source.trim()} onClick={inspect} /></div>
            </>
          )}
      </div>
    </Dialog>
  );
}
