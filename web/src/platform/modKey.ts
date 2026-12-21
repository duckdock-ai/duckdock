export const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
export const withMod = (key: string) => `${MOD_KEY}+${key}`;
