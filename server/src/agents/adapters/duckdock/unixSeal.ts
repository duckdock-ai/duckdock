import { dlopen, FFIType, ptr } from 'bun:ffi';

interface Arch { audit: number; socket: number; seccomp: number; libc: string }
const ARCHES: Record<string, Arch> = {
  x64: { audit: 0xc000003e, socket: 41, seccomp: 317, libc: 'x86_64' },
  arm64: { audit: 0xc00000b7, socket: 198, seccomp: 277, libc: 'aarch64' },
};
const IO_URING_SETUP = 425;
const X32_SYSCALLS = 0x40000000;
const AF_UNIX = 1;
const LOAD_WORD = 0x20;
const JUMP_EQUAL = 0x15;
const JUMP_AT_LEAST = 0x35;
const RETURN = 0x06;
const ALLOW = 0x7fff0000;
const REFUSE = 0x00050001;
const SYSCALL_AT = 0;
const ARCH_AT = 4;
const FIRST_ARGUMENT_AT = 16;
const INSTRUCTION_BYTES = 8;
const JUMP_TRUE_AT = 2;
const JUMP_FALSE_AT = 3;
const VALUE_AT = 4;
const NO_NEW_PRIVILEGES = 38;
const SET_FILTER = 1;
const ALL_THREADS = 1;
const ON = 1n;
const OFF = 0n;

type Instruction = [code: number, jumpTrue: number, jumpFalse: number, value: number];
const NEXT = 'next';
const REFUSED = 'refused';
const ALLOWED = 'allowed';
type Target = typeof NEXT | typeof REFUSED | typeof ALLOWED;
type Step = [code: number, whenTrue: Target, whenFalse: Target, value: number];

function unixSocketFilter(arch: Arch): Instruction[] {
  const steps: Step[] = [
    [LOAD_WORD, NEXT, NEXT, ARCH_AT],
    [JUMP_EQUAL, NEXT, REFUSED, arch.audit],
    [LOAD_WORD, NEXT, NEXT, SYSCALL_AT],
    [JUMP_AT_LEAST, REFUSED, NEXT, X32_SYSCALLS],
    [JUMP_EQUAL, REFUSED, NEXT, IO_URING_SETUP],
    [JUMP_EQUAL, NEXT, ALLOWED, arch.socket],
    [LOAD_WORD, NEXT, NEXT, FIRST_ARGUMENT_AT],
    [JUMP_EQUAL, REFUSED, ALLOWED, AF_UNIX],
  ];
  const ends: Record<Target, number> = { [NEXT]: 0, [REFUSED]: steps.length, [ALLOWED]: steps.length + 1 };
  const jump = (target: Target, from: number) => (target === NEXT ? 0 : ends[target] - from - 1);
  return [
    ...steps.map(([code, whenTrue, whenFalse, value], i): Instruction => [code, jump(whenTrue, i), jump(whenFalse, i), value]),
    [RETURN, 0, 0, REFUSE],
    [RETURN, 0, 0, ALLOW],
  ];
}

function encoded(program: Instruction[]): Uint8Array {
  const bytes = new Uint8Array(program.length * INSTRUCTION_BYTES);
  const view = new DataView(bytes.buffer);
  program.forEach(([code, jumpTrue, jumpFalse, value], i) => {
    const at = i * INSTRUCTION_BYTES;
    view.setUint16(at, code, true);
    view.setUint8(at + JUMP_TRUE_AT, jumpTrue);
    view.setUint8(at + JUMP_FALSE_AT, jumpFalse);
    view.setUint32(at + VALUE_AT, value >>> 0, true);
  });
  return bytes;
}

const LIBC_CALLS = {
  prctl: { args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.i32 },
  syscall: { args: [FFIType.i64, FFIType.i64, FFIType.i64, FFIType.ptr], returns: FFIType.i64 },
} as const;
function libcOf(arch: Arch) {
  for (const name of ['libc.so.6', `libc.musl-${arch.libc}.so.1`]) {
    try { return dlopen(name, LIBC_CALLS).symbols; } catch { continue; }
  }
  throw new Error('the C library of this machine could not be loaded to close unix sockets');
}

export function sealUnixSockets(): void {
  const arch = ARCHES[process.arch];
  if (!arch) throw new Error(`unix sockets cannot be closed on ${process.arch}`);
  const program = unixSocketFilter(arch);
  const filter = encoded(program);
  const header = new BigUint64Array(2);
  new DataView(header.buffer).setUint16(0, program.length, true);
  header[1] = BigInt(ptr(filter));
  const libc = libcOf(arch);
  if (libc.prctl(NO_NEW_PRIVILEGES, ON, OFF, OFF, OFF) !== 0) throw new Error('no_new_privs could not be set');
  if (libc.syscall(BigInt(arch.seccomp), BigInt(SET_FILTER), BigInt(ALL_THREADS), ptr(header)) !== OFF) throw new Error('the filter that closes unix sockets could not be applied');
}
