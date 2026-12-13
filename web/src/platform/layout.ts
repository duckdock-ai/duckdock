export const LAYOUT_KEY = 'duckdock.layout';
export const panelHidden = () => localStorage.getItem(LAYOUT_KEY) === 'chat';
