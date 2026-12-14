import { useEffect, useState } from 'react';
import { api, type Skill } from './api';
import { ChipPicker, parseList } from './ChipPicker';
import { useT } from './i18n';

let cache: Promise<Skill[]> | null = null;
const load = (refresh = false) => { if (!cache || refresh) cache = api<Skill[]>('/skills').catch(() => []); return cache; };

export const parseSkills = parseList;

function useSkillList(): [Skill[], (all: Skill[]) => void] {
  const [all, setAll] = useState<Skill[]>([]);
  useEffect(() => { let on = true; void load().then((l) => { if (on) setAll(l); }); return () => { on = false; }; }, []);
  return [all, setAll];
}

export const useOfferedSkills = (chosen: string[]): Skill[] => useSkillList()[0].filter((s) => s.enabled || chosen.includes(s.name));

export function SkillPicker({ value, onChange, label, hint, isLabelHidden = false }: { value: string[]; onChange: (names: string[]) => void; label: string; hint?: string; isLabelHidden?: boolean }) {
  const t = useT();
  const [all, setAll] = useSkillList();
  const items = all
    .filter((s) => s.enabled || value.includes(s.name))
    .map((s) => ({ id: s.name, title: s.name, note: s.description, from: s.scope === 'plugin' ? s.origin : t.skills.source[s.scope] }));
  return <ChipPicker items={items} value={value} onChange={onChange} onOpen={() => { void load(true).then(setAll); }} words={t.skills} label={label} hint={hint} isLabelHidden={isLabelHidden} />;
}
