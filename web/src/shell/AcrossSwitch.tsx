import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { setAcross, useAcross, type AcrossView } from '../platform/across';
import { useT } from '../platform/i18n';

const ALL = 'all';
const HERE = 'here';

export function AcrossSwitch({ view }: { view: AcrossView }) {
  const t = useT();
  const across = useAcross(view);
  return (
    <SegmentedControl label={t.across.scope} size="sm" value={across ? ALL : HERE} onChange={(v) => setAcross(view, v === ALL)}>
      <SegmentedControlItem value={HERE} label={t.across.here} />
      <SegmentedControlItem value={ALL} label={t.across.all} />
    </SegmentedControl>
  );
}
