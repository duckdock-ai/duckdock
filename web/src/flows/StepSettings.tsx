import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { ERROR_OUTCOME, MAX_ANSWER_HOURS, ON_FAIL, type OnFail } from '../../../server/src/shapes/outcomes.shared';
import { byHuman } from '../../../server/src/shapes/performers.shared';
import { MAX_STEP_MINUTES, MAX_TRIES, MAX_WAIT_SECONDS, type StepPolicy } from '../../../server/src/shapes/pipeline.shared';
import { LOCAL_PLACE, statusesOf, stepType, type PlaceShown, type Project } from '../platform/api';
import { useT } from '../platform/i18n';
import type { StageData } from './Flow';

const RETRY_TRIES = 3;
const MIN_RETRY_TRIES = 2;
const RETRY_WAIT_SECONDS = 30;

interface Props { data: StageData; project?: Project | undefined; places?: PlaceShown[]; set: (f: Partial<StageData>) => void }

function Retry({ policy, set }: { policy: StepPolicy; set: (change: StepPolicy) => void }) {
  const t = useT();
  const tries = policy.tries ?? 1;
  const on = tries > 1;
  return (
    <div className="ndv-setting-group">
      <Switch label={t.flow.ndv.retry} description={t.steps.failureHint} labelPosition="start" labelSpacing="spread" width="100%" value={on} onChange={(next) => set(next ? { tries: RETRY_TRIES, wait_seconds: RETRY_WAIT_SECONDS } : { tries: undefined, wait_seconds: undefined })} />
      {on && (
        <div className="ndv-nested">
          <NumberInput label={t.steps.tries} description={t.steps.triesHint} value={tries} min={MIN_RETRY_TRIES} max={MAX_TRIES} isIntegerOnly onChange={(v) => set({ tries: v ?? MIN_RETRY_TRIES })} />
          <NumberInput label={t.steps.wait} value={policy.wait_seconds ?? 0} min={0} max={MAX_WAIT_SECONDS} isIntegerOnly onChange={(v) => set({ wait_seconds: v || undefined })} />
        </div>
      )}
    </div>
  );
}

function Failure({ data, set }: Pick<Props, 'data'> & { set: (change: StepPolicy) => void }) {
  const t = useT();
  const policy = data.policy ?? {};
  const type = stepType(data.kind);
  return (
    <>
      <Retry policy={policy} set={set} />
      <Selector
        label={t.steps.onFail} description={t.steps.onFailHint} value={policy.on_fail ?? 'stop'}
        options={[{ value: 'stop', label: t.steps.onFailStop }, { value: 'pass', label: t.steps.onFailPass }, { value: ERROR_OUTCOME, label: t.steps.onFailError }]}
        onChange={(v) => set({ on_fail: ON_FAIL.find((one): one is OnFail => one === v && one !== 'stop') })}
      />
      {type?.timed && <NumberInput label={t.steps.timeout} description={t.steps.timeoutHint} value={policy.timeout_minutes ?? 0} min={0} max={MAX_STEP_MINUTES} isIntegerOnly onChange={(v) => set({ timeout_minutes: v || undefined })} />}
      <Switch label={t.steps.alone} description={t.steps.aloneHint} labelPosition="start" labelSpacing="spread" width="100%" value={policy.alone === true} onChange={(on) => set({ alone: on || undefined })} />
    </>
  );
}

function Status({ data, project, set }: Pick<Props, 'data' | 'set'> & { project: Project }) {
  const t = useT();
  return (
    <Selector
      label={t.steps.status} description={t.steps.statusHint(project.name)} value={data.status ?? ''}
      options={[{ value: '', label: t.steps.statusByState }, ...statusesOf(project).map((x) => ({ value: x.id, label: x.name }))]}
      onChange={(v) => set({ status: v || undefined })}
    />
  );
}

function StepPlace({ data, places, set }: Pick<Props, 'data' | 'set'> & { places: PlaceShown[] }) {
  const t = useT();
  return (
    <Selector
      label={t.places.stepPlace} description={t.places.stepPlaceHint} value={data.place ?? ''}
      options={[{ value: '', label: t.places.asChosen }, ...places.filter((one) => one.id !== LOCAL_PLACE).map((one) => ({ value: one.id, label: one.name }))]}
      onChange={(v) => set({ place: v || undefined })}
    />
  );
}

export function StepSettings({ data, project, places = [], set }: Props) {
  const t = useT();
  const type = stepType(data.kind);
  const policy = data.policy ?? {};
  const setPolicy = (change: StepPolicy) => { const next = { ...policy, ...change }; set({ policy: Object.values(next).some((v) => v !== undefined) ? next : undefined }); };
  const human = byHuman(type);
  return (
    <div className="ndv-fields">
      <Text type="supporting" color="secondary">{t.flow.ndv.settingsAbout}</Text>
      {human && <NumberInput label={t.steps.answerHours} description={t.steps.answerHint} value={policy.answer_hours ?? 0} min={0} max={MAX_ANSWER_HOURS} isIntegerOnly onChange={(v) => setPolicy({ answer_hours: v || undefined })} />}
      {!human && <Failure data={data} set={setPolicy} />}
      {project && <Status data={data} project={project} set={set} />}
      {places.length > 1 && <StepPlace data={data} places={places} set={set} />}
    </div>
  );
}
