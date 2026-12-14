export interface Opening { read: number; written: number }
export interface Pulse { started: number; tokens: number; input: number; cacheRead?: number; cacheWrite?: number; cacheWriteHour?: number; opening?: Opening; thinking: number | null; thought: number }
