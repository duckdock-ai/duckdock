import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api } from './api';
import { useT } from './i18n';

const CHECKER = 'checker';
export const MODEL_CHECKER_MARK = 'model_checker';
interface ToolState { ready: boolean; lacking: { lack: string; text: string }[]; checker: string; version: string; java: number | null }

export function ModelTool() {
  const t = useT();
  const [tool, setTool] = useState<ToolState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const read = useCallback(() => { api<ToolState>('/models/tool').then(setTool).catch((e: Error) => setFailed(e.message)); }, []);
  useEffect(read, [read]);
  const install = () => {
    setBusy(true);
    setFailed('');
    api<ToolState>('/models/install', 'POST').then(setTool).catch((e: Error) => setFailed(e.message)).finally(() => setBusy(false));
  };
  if (!tool) return failed ? <Text type="supporting" color="secondary">{failed}</Text> : null;
  const missing = tool.lacking.some((one) => one.lack === CHECKER);
  return (
    <div className="step-tool" role="status">
      {tool.ready && <Text type="supporting" color="secondary">{t.steps.modelTool.ready(tool.checker, tool.version, tool.java ?? 0)}</Text>}
      {tool.lacking.map((one) => <Text key={one.lack} type="supporting" color="secondary">{one.lack === CHECKER ? t.steps.modelTool.missing(tool.checker, tool.version) : one.text}</Text>)}
      {missing && <div className="row"><Button variant="secondary" size="sm" label={busy ? t.steps.modelTool.installing : t.steps.modelTool.install(tool.checker)} isDisabled={busy} onClick={install} /></div>}
      {failed && <Text type="supporting" color="secondary">{failed}</Text>}
    </div>
  );
}
