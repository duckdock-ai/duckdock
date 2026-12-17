import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Text } from '@astryxdesign/core/Text';
import { Duck } from '../platform/Duck';
import { useT } from '../platform/i18n';

const MARK = 56;
const START_COMMAND = 'duckdock server start';

export function ServerUnreachable({ onRetry }: { onRetry: () => Promise<void> }) {
  const t = useT().app.unreachable;
  const [trying, setTrying] = useState(false);
  const retry = () => { setTrying(true); void onRetry().finally(() => setTrying(false)); };
  return (
    <div className="center">
      <main className="entrance machine-entrance" role="alert">
        <header className="machine-head">
          <Duck size={MARK} />
          <h1 className="machine-title">{t.title}</h1>
          <Text color="secondary">{t.line(window.location.host)}</Text>
        </header>
        <div className="machine-step">
          <Text type="supporting" color="secondary">{t.how}</Text>
          <Text>{t.desktop}</Text>
          <Text>{t.command}</Text>
          <Code>{START_COMMAND}</Code>
        </div>
        <div className="machine-step">
          <Button variant="primary" size="lg" label={t.retry} isLoading={trying} onClick={retry} />
        </div>
      </main>
    </div>
  );
}
