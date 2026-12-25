import { useEffect, useRef, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { APP_PROTOCOL, withPolicy, type ShownApp } from '../../../server/src/agents/mcpApps.shared';
import { useT } from './i18n';
import { useDark } from './theme';

const MIN_HEIGHT_PX = 120;
const MAX_HEIGHT_PX = 720;
const START_HEIGHT_PX = 320;
const NOT_FOUND = -32601;
const WEB = /^https?:\/\//i;
const JSON_RPC = '2.0';

interface Said { jsonrpc?: string; id?: string | number; method?: string; params?: Record<string, unknown> }
const isSaid = (data: unknown): data is Said => typeof data === 'object' && data !== null && 'method' in data && typeof data.method === 'string';
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function useDocument(src: string): { html: string | null; failed: boolean } {
  const [got, setGot] = useState<{ src: string; html: string | null; failed: boolean }>({ src: '', html: null, failed: false });
  useEffect(() => {
    let alive = true;
    fetch(src, { credentials: 'same-origin' }).then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then((html) => { if (alive) setGot({ src, html, failed: false }); }, () => { if (alive) setGot({ src, html: null, failed: true }); });
    return () => { alive = false; };
  }, [src]);
  return got.src === src ? got : { html: null, failed: false };
}

function useBridge(frame: React.RefObject<HTMLIFrameElement | null>, app: ShownApp, setHeight: (px: number) => void) {
  const dark = useDark();
  useEffect(() => {
    const post = (message: object) => frame.current?.contentWindow?.postMessage({ jsonrpc: JSON_RPC, ...message }, '*');
    const answer = (id: Said['id'], result: object) => { if (id !== undefined) post({ id, result }); };
    const heard = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !isSaid(e.data)) return;
      const { id, method, params = {} } = e.data;
      if (method === 'ui/initialize') return answer(id, { protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : APP_PROTOCOL, hostCapabilities: { openLinks: {} }, hostInfo: { name: 'DuckDock', version: '1' }, hostContext: { theme: dark ? 'dark' : 'light', displayMode: 'inline' } });
      if (method === 'ui/notifications/initialized') { post({ method: 'ui/notifications/tool-input', params: { arguments: app.input ?? {} } }); post({ method: 'ui/notifications/tool-result', params: app.result ?? { content: [] } }); return undefined; }
      if (method === 'ui/notifications/size-changed') { const px = numberOf(params.height); if (px !== null) setHeight(Math.min(MAX_HEIGHT_PX, Math.max(MIN_HEIGHT_PX, Math.ceil(px)))); return undefined; }
      if (method === 'ui/open-link') { const url = typeof params.url === 'string' && WEB.test(params.url) ? params.url : ''; if (url) window.open(url, '_blank', 'noopener,noreferrer'); return answer(id, {}); }
      if (method === 'ping') return answer(id, {});
      if (id !== undefined) post({ id, error: { code: NOT_FOUND, message: `${method} is not offered by this host` } });
      return undefined;
    };
    window.addEventListener('message', heard);
    return () => window.removeEventListener('message', heard);
  }, [frame, app, dark, setHeight]);
}

export function McpAppView({ app, name }: { app: ShownApp; name: string }) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(START_HEIGHT_PX);
  const { html, failed } = useDocument(app.src);
  useBridge(frame, app, setHeight);
  if (failed) return <div className="app-view failed"><Text type="supporting" color="secondary">{t.appView.failed}</Text></div>;
  if (html === null) return <div className="app-view loading" style={{ height }}><Text type="supporting" color="secondary">{t.common.loading}</Text></div>;
  return (
    <figure className="app-view">
      <iframe ref={frame} title={t.appView.title(name)} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={withPolicy(html, app.csp)} style={{ height }} />
      <figcaption><Text type="supporting" color="secondary" maxLines={1}>{t.appView.from(app.uri)}</Text></figcaption>
    </figure>
  );
}
