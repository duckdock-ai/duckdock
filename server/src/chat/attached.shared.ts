export const ATTACHED_SEP = '--';
export const MAX_ATTACHED = 6;
export const MAX_ATTACHED_BYTES = 5_242_880;
export const PICTURE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const PICTURE_NAME = /^[\w-]+\.(png|jpg|webp|gif)$/;
const ATTACHED_NAME = /^[\w-]+--[\w][\w.-]*$/;
const UNSAFE = /[^\w.-]+/g;

export const isPictureName = (name: string) => PICTURE_NAME.test(name);
export const isAttachedName = (name: string) => isPictureName(name) || (ATTACHED_NAME.test(name) && !name.includes('..'));
export const shownName = (stored: string) => (stored.includes(ATTACHED_SEP) ? stored.slice(stored.indexOf(ATTACHED_SEP) + ATTACHED_SEP.length) : stored);
export const safeName = (name: string) => name.replace(UNSAFE, '_').replace(/^[._-]+/, '') || 'file';
export const isPictureType = (type: string) => type in PICTURE_TYPES;
