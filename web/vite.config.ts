import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const port = Number(process.env.DUCKDOCK_WEB_PORT ?? 4401);
const host = process.env.DUCKDOCK_HOST ?? '127.0.0.1';
const allowedHosts = (process.env.DUCKDOCK_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean);
const server = { target: `http://127.0.0.1:${process.env.DUCKDOCK_PORT ?? 4400}`, changeOrigin: false };
const proxy = { '/api': server, '/hooks': server, '/v1': server };

const COMPILER_MARK = 'MODULE_LEVEL_DIRECTIVE';
const fromPackages = (id: string | undefined) => !!id && id.includes('node_modules');

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      onLog(level, log, pass) { if (!(log.code === COMPILER_MARK && fromPackages(log.id))) pass(level, log); },
      output: { codeSplitting: { groups: [
        { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
        { name: 'astryx', test: /node_modules\/@astryxdesign\// },
        { name: 'canvas', test: /node_modules\/(@xyflow|d3-[a-z]+)\// },
      ] } },
    },
  },
  server: { host, port, proxy, allowedHosts },
  preview: { host, port, proxy, allowedHosts },
});
