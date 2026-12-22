const port = Number(process.argv[2]);
Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('ok') });
