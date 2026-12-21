export const SECOND_MS = 1000;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const KIB = 1024;
export const MIB = 1_048_576;
export const PERCENT = 100;
export const GIB = MIB * KIB;
export interface SizeWords { bytes: (amount: string) => string; kb: (amount: string) => string; mb: (amount: string) => string; gb: (amount: string) => string }
export const sizeText = (words: SizeWords, bytes: number) => (bytes >= GIB ? words.gb((bytes / GIB).toFixed(1)) : bytes >= MIB ? words.mb(String(Math.round(bytes / MIB))) : bytes >= KIB ? words.kb(String(Math.round(bytes / KIB))) : words.bytes(String(bytes)));
