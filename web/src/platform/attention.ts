const QUIET_MS = 5000;
const EDITABLE = 'input, textarea, select, [contenteditable="true"]';
let touched = 0;

export const personTouched = () => { touched = Date.now(); };
export const personBusy = (area: string) => Date.now() - touched < QUIET_MS || !!document.activeElement?.closest(area)?.querySelector(`${EDITABLE}:focus`);
