import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const REPOSITORY = 'ggml-org/llama.cpp';
const LOCK = resolve(import.meta.dirname, '..', 'server', 'src', 'local', 'engineLock.json');
const RELEASE_AGE_DAYS = 14;
const DAY_MS = 86_400_000;
const JSON_INDENT = 2;
const SHA256 = /^[0-9a-f]{64}$/;
const LIBGOMP: Record<string, string> = {
  'linux-x64': 'https://archive.ubuntu.com/ubuntu/pool/main/g/gcc-12/libgomp1_12-20220319-1ubuntu1_amd64.deb',
  'linux-arm64': 'https://ports.ubuntu.com/ubuntu-ports/pool/main/g/gcc-12/libgomp1_12-20220319-1ubuntu1_arm64.deb',
};
const VC_RUNTIME: Record<string, string> = {
  'win32-x64': 'https://download.visualstudio.microsoft.com/download/pr/3984a6ef-2ffc-4c07-962e-bf9e9b862819/24a1c8dba0376d9b008ac2ba430d13c06664fc6f163511fd7866485030e289af/Microsoft.VC.14.51.CRT.Redist.X64.base.vsix',
  'win32-arm64': 'https://download.visualstudio.microsoft.com/download/pr/3984a6ef-2ffc-4c07-962e-bf9e9b862819/4090d939c83e50ba36a3023bd46c7ea622082fadd88a42bd0a9bba445ff710c8/Microsoft.VC.14.51.CRT.Redist.ARM64.base.vsix',
};
const BACKENDS: Record<string, Record<string, string[]>> = {
  metal: { 'darwin-arm64': ['macos-arm64'], 'darwin-x64': ['macos-x64'] },
  cpu: { 'darwin-arm64': ['macos-arm64'], 'darwin-x64': ['macos-x64'], 'linux-x64': ['ubuntu-x64'], 'linux-arm64': ['ubuntu-arm64'], 'win32-x64': ['win-cpu-x64'], 'win32-arm64': ['win-cpu-arm64'] },
  cuda: { 'linux-x64': ['ubuntu-cuda-13.5-x64', 'cudart:ubuntu-cuda-13.5-x64'], 'linux-arm64': ['ubuntu-cuda-13.5-arm64', 'cudart:ubuntu-cuda-13.5-arm64'], 'win32-x64': ['win-cuda-13.5-x64', 'cudart:win-cuda-13.5-x64'], 'win32-arm64': ['win-cuda-13.5-arm64', 'cudart:win-cuda-13.5-arm64'] },
  cuda12: { 'linux-x64': ['ubuntu-cuda-12.8-x64', 'cudart:ubuntu-cuda-12.8-x64'], 'win32-x64': ['win-cuda-12.4-x64', 'cudart:win-cuda-12.4-x64'] },
  vulkan: { 'linux-x64': ['ubuntu-vulkan-x64'], 'linux-arm64': ['ubuntu-vulkan-arm64'], 'win32-x64': ['win-vulkan-x64'], 'win32-arm64': ['win-vulkan-arm64'] },
  hip: { 'linux-x64': ['ubuntu-rocm-10.0-x64'], 'win32-x64': ['win-rocm-10.0-x64'] },
};
const DRIVERS = {
  cuda: { toolkit: '13.5', native: ['8.6', '8.9', '10.3', '12.0', '12.1'], oldest: '7.5' },
  cuda12: { 'linux-x64': '12.8', 'win32-x64': '12.4' },
};

const release = z.object({ tag_name: z.string(), published_at: z.string(), assets: z.array(z.object({ name: z.string(), browser_download_url: z.string(), digest: z.string().nullable().optional() })) });

function refuse(message: string): never {
  process.stderr.write(`local-engine-pin: ${message}\n`);
  process.exit(1);
}

async function hashOf(url: string): Promise<string> {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) refuse(`${url} answered ${answer.status}`);
  const hasher = new Bun.CryptoHasher('sha256');
  for await (const chunk of answer.body) hasher.update(chunk);
  return hasher.digest('hex');
}

const assetName = (tag: string, infix: string, target: string): string => {
  const zip = target.startsWith('win32');
  if (!infix.startsWith('cudart:')) return `llama-${tag}-bin-${infix}.${zip ? 'zip' : 'tar.gz'}`;
  const name = infix.slice('cudart:'.length);
  return zip ? `cudart-llama-bin-${name}.zip` : `cudart-llama-${tag}-bin-${name}.tar.gz`;
};

async function main() {
  const tag = process.argv[2] ?? refuse('give the release tag, for example b12969');
  const answer = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/tags/${tag}`, { headers: { accept: 'application/vnd.github+json' } });
  const found = release.parse(await answer.json());
  if (Date.now() - Date.parse(found.published_at) < RELEASE_AGE_DAYS * DAY_MS) refuse(`${tag} is younger than ${RELEASE_AGE_DAYS} days`);
  const assets = new Map(found.assets.map((asset) => [asset.name, asset]));
  const extras = new Map<string, string>();
  for (const url of [...Object.values(LIBGOMP), ...Object.values(VC_RUNTIME)]) extras.set(url, await hashOf(url));
  const backends: Record<string, Record<string, { url: string; sha256: string }[]>> = {};
  for (const [backend, targets] of Object.entries(BACKENDS)) {
    backends[backend] = {};
    for (const [target, infixes] of Object.entries(targets)) {
      const files = infixes.map((infix) => {
        const asset = assets.get(assetName(tag, infix, target)) ?? refuse(`${tag} has no ${assetName(tag, infix, target)}`);
        const sha256 = (asset.digest ?? '').replace(/^sha256:/, '');
        if (!SHA256.test(sha256)) refuse(`${asset.name} has no sha256 digest`);
        return { url: asset.browser_download_url, sha256 };
      });
      const runtime = LIBGOMP[target] ?? VC_RUNTIME[target];
      if (runtime && backend !== 'metal' && !target.startsWith('darwin')) files.push({ url: runtime, sha256: extras.get(runtime) ?? refuse(`no hash for ${runtime}`) });
      const lockTarget = backends[backend];
      if (lockTarget) lockTarget[target] = files;
    }
  }
  writeFileSync(LOCK, `${JSON.stringify({ tag, published: found.published_at.slice(0, 10), drivers: DRIVERS, backends }, null, JSON_INDENT)}\n`);
  process.stdout.write(`local-engine-pin: ${tag} written to ${LOCK}\n`);
}

await main();
