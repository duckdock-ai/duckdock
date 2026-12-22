import { dlopen, FFIType, ptr, type Pointer } from 'bun:ffi';

const EXTENDED_LIMITS = 9;
const LIMITS_BYTES = 144;
const LIMIT_FLAGS_AT = 16;
const KILL_ON_JOB_CLOSE = 0x2000;
const SET_QUOTA = 0x0100;
const TERMINATE = 0x0001;
const NOT_INHERITED = 0;

const symbols = {
  CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  SetInformationJobObject: { args: [FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
  AssignProcessToJobObject: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
} as const;
type Kernel = ReturnType<typeof dlopen<typeof symbols>>['symbols'];

let kernel: Kernel | null = null;
let job: Pointer | null | undefined;

function madeJob(k: Kernel): Pointer | null {
  const made = k.CreateJobObjectW(null, null);
  if (!made || typeof made === 'bigint') return null;
  const limits = Buffer.alloc(LIMITS_BYTES);
  limits.writeUInt32LE(KILL_ON_JOB_CLOSE, LIMIT_FLAGS_AT);
  if (k.SetInformationJobObject(made, EXTENDED_LIMITS, ptr(limits), LIMITS_BYTES)) return made;
  k.CloseHandle(made);
  return null;
}

export function endsWithServer(pid: number | undefined): boolean {
  if (process.platform !== 'win32' || !pid) return false;
  kernel ??= dlopen('kernel32.dll', symbols).symbols;
  if (job === undefined) job = madeJob(kernel);
  if (!job) return false;
  const handle = kernel.OpenProcess(SET_QUOTA | TERMINATE, NOT_INHERITED, pid);
  if (!handle) return false;
  try { return kernel.AssignProcessToJobObject(job, handle) !== 0; } finally { kernel.CloseHandle(handle); }
}
