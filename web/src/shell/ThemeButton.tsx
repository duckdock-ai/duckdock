import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { chooseTheme, useDark } from '../platform/theme';

export function ThemeButton() {
  const t = useT();
  const dark = useDark();
  const label = dark ? t.settings.toLight : t.settings.toDark;
  return (
    <button type="button" aria-label={label} onClick={() => chooseTheme(dark ? 'light' : 'dark')}>
      <NavIcon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}
