const [mode, pids] = [process.argv[2], process.argv[3]];
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
await Bun.write(`${pids}/${process.pid}`, '');
if (mode === 'signal') process.kill(process.pid, 'SIGKILL');
Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('{}') });
