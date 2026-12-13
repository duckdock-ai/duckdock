import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { LOAD_FAILED, NO_REGISTER, usePluginPage, type PageProps } from './registry';
import { PluginGuard } from '../platform/slots';

export function PluginPage({ plugin, page }: { plugin: string; page: PageProps }) {
  const t = useT();
  const { page: Shown, failure } = usePluginPage(plugin);
  if (Shown) return <PluginGuard plugin={plugin}><Shown {...page} /></PluginGuard>;
  if (failure) return <div className="plugin-page-note" role="alert"><Text color="secondary">{failure === LOAD_FAILED ? t.plugins.loadFailed : failure === NO_REGISTER ? t.plugins.noRegister : failure}</Text></div>;
  return <div className="plugin-page-note"><Text color="secondary">{t.common.loading}</Text></div>;
}
