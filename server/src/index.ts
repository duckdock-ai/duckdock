import { MAX_REQUEST_BYTES } from './fields/uploads.shared.js';
import { NEWER_DATA_EXIT, NewerData, openDatabase } from './db.js';
import { keepLog } from './admin/logfile.js';
import { LOOPBACK, askedPort, listensOn, localUrl } from './platform/http.js';
import { m } from './platform/i18n.js';
import { DUCKDOCK_HOME } from './platform/home.js';
import { PORT_TAKEN_EXIT, forgetListening, noteListening } from './platform/listening.js';
import { stopOnSignals, stopServer, whenServerStops } from './platform/serverStop.js';
import { buildApp, startServices } from './server.js';

const NO_IDLE_TIMEOUT = 0;
const PORT_UNAVAILABLE = new Set(['EADDRINUSE', 'EACCES']);

keepLog();
stopOnSignals();
try { openDatabase(); } catch (e) {
  if (!(e instanceof NewerData)) throw e;
  console.error(e.message);
  await stopServer(NEWER_DATA_EXIT);
}
const app = buildApp();
await startServices();
forgetListening(DUCKDOCK_HOME);
async function listen(): Promise<Bun.Server<undefined>> {
  try {
    return Bun.serve({ fetch: app.fetch, port: askedPort(), hostname: LOOPBACK, idleTimeout: NO_IDLE_TIMEOUT, maxRequestBodySize: MAX_REQUEST_BYTES });
  } catch (e) {
    if (!(e instanceof Error && 'code' in e && typeof e.code === 'string' && PORT_UNAVAILABLE.has(e.code))) throw e;
    console.error(m().portTaken(askedPort()));
    return stopServer(PORT_TAKEN_EXIT);
  }
}
const listener = await listen();
whenServerStops(() => listener.stop(true));
listensOn(listener.port ?? askedPort());
noteListening(DUCKDOCK_HOME, listener.port ?? askedPort());
console.log(`duckdock server: ${localUrl()}`);
