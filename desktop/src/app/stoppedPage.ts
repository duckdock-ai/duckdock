import { BRIDGE_NAME, TITLE_STRIP_HEIGHT } from './bridge.js';
import type { DesktopText } from './i18n.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

const STYLE = `
:root { color-scheme: light dark; --bg: #f1f1f1; --card: #ffffff; --fg: #1a1a1a; --muted: #5f5f5f; --line: #dedede; --log: #f6f6f6; --accent: #1a1a1a; --on-accent: #ffffff; }
@media (prefers-color-scheme: dark) { :root { --bg: #141414; --card: #1c1c1c; --fg: #fafafa; --muted: #a3a3a3; --line: #2e2e2e; --log: #111111; --accent: #fafafa; --on-accent: #141414; } }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
.strip { position: fixed; inset: 0 0 auto 0; height: ${TITLE_STRIP_HEIGHT}px; -webkit-app-region: drag; }
main { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: ${TITLE_STRIP_HEIGHT}px 24px 24px; }
.card { width: min(640px, 100%); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 28px; }
h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; }
p { margin: 0 0 20px; color: var(--muted); }
.actions { display: flex; gap: 8px; margin-bottom: 24px; }
button { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--fg); cursor: pointer; }
button.primary { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
button:disabled { opacity: 0.6; cursor: default; }
h2 { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
pre { margin: 0; max-height: 280px; overflow: auto; padding: 12px; border-radius: 8px; background: var(--log); border: 1px solid var(--line); font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
`;

const script = (restarting: string) => `
const desk = window[${JSON.stringify(BRIDGE_NAME)}];
const restart = document.getElementById('restart');
const openLog = document.getElementById('open-log');
restart.addEventListener('click', () => { restart.disabled = true; restart.textContent = ${JSON.stringify(restarting)}; void desk.server.restart(); });
openLog.addEventListener('click', () => void desk.server.openLog());
`;

export function stoppedPage(text: DesktopText, log: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>DuckDock</title><style>${STYLE}</style></head><body>
<div class="strip"></div>
<main><section class="card">
<h1>${escape(text.serverStoppedTitle)}</h1>
<p>${escape(text.serverStoppedDetail)}</p>
<div class="actions"><button id="restart" class="primary">${escape(text.restartServer)}</button><button id="open-log">${escape(text.openLog)}</button></div>
<h2>${escape(text.serverLogTail)}</h2>
<pre>${escape(log.trim() || text.serverLogEmpty)}</pre>
</section></main>
<script>${script(text.restartingServer)}</script>
</body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}
