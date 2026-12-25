import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '../theme/duckdock.css';
import './styles/index.css';
import { createRoot } from 'react-dom/client';
import { Themed } from './platform/theme';
import { DesktopChrome } from './platform/desktop';
import { App } from './shell/App';
import { QueryClientProvider } from '@tanstack/react-query';
import { lists } from './platform/lists';
import { present } from '../../server/src/platform/present.shared';
import { registerBuiltInViewers } from './platform/viewers';

registerBuiltInViewers();

createRoot(present(document.getElementById('root'), 'the #root element')).render(
  <QueryClientProvider client={lists}>
    <Themed>
      <DesktopChrome />
      <App />
    </Themed>
  </QueryClientProvider>,
);
