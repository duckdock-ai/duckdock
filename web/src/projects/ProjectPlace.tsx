import { Selector } from '@astryxdesign/core/Selector';
import { api, LOCAL_PLACE, type PlaceShown, type Project } from '../platform/api';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

export const placeOptions = (places: PlaceShown[]) => places.map((place) => ({ value: place.id, label: place.name }));

export function ProjectPlace({ project, places, notify }: { project: Project; places: PlaceShown[]; notify: (m: string) => void }) {
  const t = useT();
  const choose = (id: string | null) => api(`/projects/${project.id}`, 'PATCH', { place_id: id && id !== LOCAL_PLACE ? id : null }).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup>
      <SettingRow mark="place_id" label={t.places.whereAgentsWork} hint={t.places.whereAgentsWorkHint}>
        <Selector label={t.places.whereAgentsWork} isLabelHidden value={project.place_id ?? LOCAL_PLACE} options={placeOptions(places)} onChange={(v) => { void choose(v); }} />
      </SettingRow>
    </SettingGroup>
  );
}
