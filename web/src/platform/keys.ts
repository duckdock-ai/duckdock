export const MAC_KEYS = /Mac|iPhone|iPad/.test(navigator.platform);

const TYPING_TAGS = ['INPUT', 'TEXTAREA', 'SELECT'];
const OPEN_LAYER = '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]';

export const typingIn = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || TYPING_TAGS.includes(target.tagName));
export const layerOpen = () => [...document.querySelectorAll(OPEN_LAYER)].some((layer) => layer.checkVisibility());

const COMPOSER = '.astryx-chat-composer';
export const inComposer = (target: EventTarget | null) => typingIn(target) && target instanceof Element && target.closest(COMPOSER) !== null;
