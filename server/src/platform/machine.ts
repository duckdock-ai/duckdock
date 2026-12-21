import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { arch, cpus, freemem, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { KIB, MIB } from './units.js';

const DEFAULT_PAGE_BYTES = 4096;
const PROBE_TIMEOUT_MS = 10_000;
const PROBE_OUTPUT_BYTES = 262_144;
const NVIDIA_QUERY = ['--query-gpu=memory.total,memory.free,name,pci.device_id', '--format=csv,noheader,nounits'];
const NVIDIA_VENDOR = 0x10de;
const AMD_VENDOR = 0x1002;
const INTEL_VENDOR = 0x8086;
const APPLE_VENDOR = 0x106b;
const DRM_FOLDER = '/sys/class/drm';
const DRM_CARD = /^card\d+$/;
const WSL_NVIDIA_SMI = '/usr/lib/wsl/lib/nvidia-smi';
const WINDOWS_ADAPTERS = 'Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.PNPDeviceID)|$($_.AdapterRAM)|$($_.Name)" }';
const PCI_VENDOR = /VEN_([0-9A-F]{4})/i;
const unreadable = (): null => null;
const notAVendor = (): number => NaN;

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
export interface GpuFacts { vendor: GpuVendor; name: string; memory_bytes: number | null; free_bytes: number | null }
export interface MachineFacts { system: NodeJS.Platform; arch: string; processor: string; ram_total_bytes: number; ram_available_bytes: number; gpus: GpuFacts[] }

const vendorOf = (id: number): GpuVendor => (id === NVIDIA_VENDOR ? 'nvidia' : id === AMD_VENDOR ? 'amd' : id === INTEL_VENDOR ? 'intel' : id === APPLE_VENDOR ? 'apple' : 'other');

function output(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => execFile(file, args, { timeout: PROBE_TIMEOUT_MS, maxBuffer: PROBE_OUTPUT_BYTES, windowsHide: true }, (err, stdout) => resolve(err ? null : stdout)));
}

export function meminfoBytes(text: string): { total: number; available: number } | null {
  const field = (name: string) => { const kb = text.match(new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm'))?.[1]; return kb === undefined ? null : Number(kb) * KIB; };
  const total = field('MemTotal');
  const available = field('MemAvailable') ?? field('MemFree');
  if (total === null || total <= 0 || available === null || available < 0 || available > total) return null;
  return { total, available };
}

export function vmStatBytes(text: string): number | null {
  const pageSize = Number(text.match(/page size of (\d+) bytes/)?.[1] ?? DEFAULT_PAGE_BYTES);
  const pages = (name: string) => Number(text.match(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
  const free = (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * pageSize;
  return free > 0 ? free : null;
}

export function nvidiaSmiGpus(text: string): GpuFacts[] {
  return text.split('\n').map((line) => line.split(',').map((cell) => cell.trim())).flatMap((cells) => {
    const [total, free, name] = cells;
    const memory = Number(total);
    if (!name || !Number.isFinite(memory) || memory <= 0) return [];
    const left = Number(free);
    return [{ vendor: 'nvidia' as const, name, memory_bytes: memory * MIB, free_bytes: Number.isFinite(left) ? left * MIB : null }];
  });
}

export function windowsAdapters(text: string): GpuFacts[] {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    const [device = '', memory = '', ...name] = line.split('|');
    const vendor = PCI_VENDOR.exec(device)?.[1];
    if (!vendor) return [];
    const bytes = Number(memory);
    return [{ vendor: vendorOf(parseInt(vendor, 16)), name: name.join('|').trim(), memory_bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : null, free_bytes: null }];
  });
}

async function availableOnLinux(): Promise<number | null> {
  const text = await readFile('/proc/meminfo', 'utf8').catch(unreadable);
  return text === null ? null : meminfoBytes(text)?.available ?? null;
}

async function availableOnMac(): Promise<number | null> {
  const text = await output('vm_stat', []);
  return text === null ? null : vmStatBytes(text);
}

export async function availableMemory(): Promise<number> {
  const found = platform() === 'linux' ? await availableOnLinux() : platform() === 'darwin' ? await availableOnMac() : null;
  return found ?? freemem();
}

function nvidiaSmiPath(): string {
  if (platform() === 'win32') {
    const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe');
    const legacy = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe');
    return [system, legacy].find((path) => existsSync(path)) ?? 'nvidia-smi';
  }
  return platform() === 'linux' && existsSync(WSL_NVIDIA_SMI) ? WSL_NVIDIA_SMI : 'nvidia-smi';
}

async function nvidiaGpus(): Promise<GpuFacts[]> {
  const text = (await output('nvidia-smi', NVIDIA_QUERY)) ?? (await output(nvidiaSmiPath(), NVIDIA_QUERY));
  return text === null ? [] : nvidiaSmiGpus(text);
}

async function linuxDrmGpus(): Promise<GpuFacts[]> {
  const cards = existsSync(DRM_FOLDER) ? readdirSync(DRM_FOLDER).filter((name) => DRM_CARD.test(name)) : [];
  const vendors = await Promise.all(cards.map((card) => readFile(join(DRM_FOLDER, card, 'device', 'vendor'), 'utf8').then((text) => parseInt(text.trim(), 16)).catch(notAVendor)));
  return vendors.filter((id) => Number.isFinite(id) && id !== NVIDIA_VENDOR).map((id) => ({ vendor: vendorOf(id), name: '', memory_bytes: null, free_bytes: null }));
}

async function otherGpus(system: NodeJS.Platform): Promise<GpuFacts[]> {
  if (system === 'linux') return linuxDrmGpus();
  if (system !== 'win32') return [];
  const text = await output('powershell', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_ADAPTERS]);
  return text === null ? [] : windowsAdapters(text).filter((gpu) => gpu.vendor !== 'nvidia');
}

async function processorName(system: NodeJS.Platform): Promise<string> {
  const named = system === 'darwin' ? (await output('sysctl', ['-n', 'machdep.cpu.brand_string']))?.trim() : '';
  return named || cpus()[0]?.model.trim() || '';
}

export async function machineFacts(): Promise<MachineFacts> {
  const system = platform();
  const linux = system === 'linux' ? meminfoBytes((await readFile('/proc/meminfo', 'utf8').catch(unreadable)) ?? '') : null;
  const [nvidia, other, processor, available] = await Promise.all([system === 'darwin' ? [] : nvidiaGpus(), otherGpus(system), processorName(system), linux ? linux.available : availableMemory()]);
  const apple: GpuFacts[] = system === 'darwin' && arch() === 'arm64' ? [{ vendor: 'apple', name: processor, memory_bytes: null, free_bytes: null }] : [];
  return { system, arch: arch(), processor, ram_total_bytes: linux?.total ?? totalmem(), ram_available_bytes: available, gpus: [...nvidia, ...apple, ...other] };
}

const COMPUTE_QUERY = ['--query-gpu=compute_cap', '--format=csv,noheader'];
const COMPUTE_CAP = /^\d+\.\d+$/;
export interface NvidiaDriver { cuda: string | null; compute: string[] }

export const driverCuda = (text: string): string | null => text.match(/CUDA Version:\s*(\d+\.\d+)/)?.[1] ?? null;
export const computeCaps = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => COMPUTE_CAP.test(line));

export async function nvidiaDriver(): Promise<NvidiaDriver | null> {
  const smi = platform() === 'darwin' ? null : nvidiaSmiPath();
  if (!smi) return null;
  const header = (await output('nvidia-smi', [])) ?? (await output(smi, []));
  if (header === null) return null;
  const caps = (await output('nvidia-smi', COMPUTE_QUERY)) ?? (await output(smi, COMPUTE_QUERY)) ?? '';
  return { cuda: driverCuda(header), compute: computeCaps(caps) };
}
