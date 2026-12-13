import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Duck } from '../platform/Duck';
import { useT } from '../platform/i18n';

const MARK = 72;

export function BootScreen() {
  const t = useT();
  return (
    <div className="boot" role="status" aria-live="polite">
      <Duck size={MARK} className="boot-mark" />
      <h1 className="boot-title">DuckDock</h1>
      <span className="boot-bar" aria-hidden="true"><span /></span>
      <VisuallyHidden>{t.app.booting}</VisuallyHidden>
    </div>
  );
}
