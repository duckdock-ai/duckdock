export interface Sending { key: string; id: string }

const ID_BYTES = 16;
const HEX = 16;
const BYTE_DIGITS = 2;
export const newRequestId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(ID_BYTES)), (byte) => byte.toString(HEX).padStart(BYTE_DIGITS, '0')).join('');

export const sendingOf = (unsent: Sending | null, key: string, newId: () => string): Sending => (unsent?.key === key ? unsent : { key, id: newId() });
