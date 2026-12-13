import { useEffect, useState } from 'react';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { commandFields } from '../../../server/src/flows/commandFields.shared';
import { ACTION_INPUT, wordsIn, type ActionField } from '../../../server/src/services/services.shared';
import { api, type Project, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { FieldsForm, type FieldWords } from './ActionFields';
import { kindOfParam, manyOfParam } from './paramKinds';
import type { StageData } from './Flow';

interface Offered { name: string; effect: string; description: string; lead: string }
type Settings = Pick<StageData, 'settings'>;
const AREA_MARK = '.';
const CLOSED = 'never';
const ASKS = 'ask';
const REMOVES = 'destructive';

function useOffered(): Offered[] | null {
  const [list, setList] = useState<Offered[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<Offered[]>('/commands').then((all) => { if (alive) setList(all.filter((one) => one.lead !== CLOSED)); }).catch(() => { if (alive) setList([]); });
    return () => { alive = false; };
  }, []);
  return list;
}

function useFields(name: string): ActionField[] | null {
  const [read, setRead] = useState<{ of: string; fields: ActionField[] } | null>(null);
  useEffect(() => {
    if (!name) return undefined;
    let alive = true;
    api<{ output: unknown }>(`/commands/${encodeURIComponent(name)}`).then((shape) => { if (alive) setRead({ of: name, fields: commandFields(shape.output) }); }).catch(() => { if (alive) setRead({ of: name, fields: [] }); });
    return () => { alive = false; };
  }, [name]);
  return read?.of === name ? read.fields : null;
}

const areaOf = (name: string) => name.split(AREA_MARK)[0] ?? name;

interface Props { shared: { label: string; description: string | undefined; value: string }; data: Settings; set: (f: Settings) => void; state: State; project?: Project | undefined }

function commandWords(t: Dict, command: string): FieldWords {
  return (field) => {
    const kind = kindOfParam(command, field.id);
    return { label: kind ? t.flow.params.kinds[kind] ?? field.id : t.flow.params.names[field.id] ?? field.id, hint: wordsIn(field.words, 'en')?.hint, example: undefined };
  };
}

export function CommandPick({ shared, data, set, state, project }: Props) {
  const t = useT();
  const offered = useOffered();
  const picked = offered?.find((one) => one.name === shared.value);
  const read = useFields(picked?.name ?? '');
  const truth: Record<string, string> = t.flow.params.truth;
  const fields = read?.map((field) => (field.json && field.choices ? { ...field, choices: field.choices.map((choice) => ({ value: choice.value, words: { en: truth[choice.value] ?? choice.value } })) } : field)) ?? null;
  const put = (key: string, value: string) => set({ settings: { ...data.settings, [key]: value } });
  const areas = [...new Set((offered ?? []).map((one) => areaOf(one.name)))];
  const options = areas.map((area) => ({ type: 'section' as const, title: area, options: (offered ?? []).filter((one) => areaOf(one.name) === area).map((one) => ({ value: one.name, label: one.name })) }));
  return (
    <>
      <Selector {...shared} isLoading={!offered} hasSearch searchPlaceholder={t.steps.searchList} emptySearchText={t.steps.listEmpty} placeholder={t.steps.pickCommand} value={picked ? shared.value : undefined} options={options} onChange={(v) => put('run', v ?? '')} />
      {picked && <Text type="supporting" color="secondary">{picked.description}</Text>}
      {picked && (picked.effect === REMOVES || picked.lead === ASKS) && <Text type="supporting" color="secondary">{t.steps.commandAsksPerson}</Text>}
      {picked && fields && <FieldsForm fields={fields} service={undefined} product={undefined} data={data} put={(id, v) => put(`${ACTION_INPUT}${id}`, v)} words={commandWords(t, picked.name)} kindOf={(id) => kindOfParam(picked.name, id)} manyOf={manyOfParam} state={state} projectId={project?.id} />}
    </>
  );
}
