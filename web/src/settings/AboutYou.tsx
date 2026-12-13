import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';

const OFF = 0;
const OFTEN = 5;
const USUAL = 10;
const SELDOM = 20;
const RARE = 40;
const PACES = [OFF, OFTEN, USUAL, SELDOM, RARE];
const PACE_KEY = 'chat_memory_interval';
const PACE_WIDTH = 280;
interface Notes { notes: string[]; limit: number }

export function AboutYou({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const words = t.aboutYou;
  const [kept, setKept] = useState<Notes | null>(null);
  const [draft, setDraft] = useState('');
  const [pace, setPace] = useState<number | null>(null);
  const load = useCallback(() => api<Notes>('/person/notes').then(setKept).catch(() => setKept({ notes: [], limit: 0 })), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { api<{ value: string }[]>(`/config?key=${PACE_KEY}`).then((found) => setPace(Number(found[0]?.value ?? 0))).catch(() => {}); }, []);
  const change = (work: Promise<unknown>) => work.then(load).catch((e: Error) => notify(e.message));
  const add = (e: FormEvent) => {
    e.preventDefault();
    const note = draft.trim();
    if (note) void change(api('/person/notes', 'POST', { note }).then(() => setDraft('')));
  };
  const repace = (value: string | null) => {
    const next = Number(value ?? 0);
    setPace(next);
    api(`/config/${PACE_KEY}`, 'PUT', { value: String(next) }).catch((e: Error) => notify(e.message));
  };
  const used = kept?.notes.join('\n').length ?? 0;
  return (
    <section className="about-you">
      <header>
        <Text weight="semibold">{words.title}</Text>
        <Text type="supporting" color="secondary">{words.subtitle}</Text>
      </header>
      {kept && kept.notes.length === 0 && <p className="about-you-none">{words.none}</p>}
      {kept && kept.notes.length > 0 && (
        <ul className="about-you-notes">
          {kept.notes.map((note) => (
            <li key={note}>
              <span>{note}</span>
              <Button variant="ghost" size="sm" label={words.forget} onClick={() => void change(api('/person/notes', 'DELETE', { note }))} />
            </li>
          ))}
        </ul>
      )}
      <form className="about-you-add" onSubmit={add}>
        <TextInput label={words.add} isLabelHidden placeholder={words.addHint} value={draft} onChange={setDraft} />
        <Button type="submit" label={words.remember} isDisabled={!draft.trim()} />
      </form>
      {kept && kept.limit > 0 && <Text type="supporting" color="secondary">{words.used(used, kept.limit)}</Text>}
      {pace !== null && (
        <Selector label={words.pace} description={words.paceHint} width={PACE_WIDTH} value={String(pace)} onChange={repace}
          options={[...new Set([...PACES, pace])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n ? words.every(n) : words.byHand }))} />
      )}
    </section>
  );
}
