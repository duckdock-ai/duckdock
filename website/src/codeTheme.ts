import type { PrismTheme } from 'prism-react-renderer';

const INK = '#15102b';
const PAPER = '#fbf8f3';
const DIM = '#aaa4c0';
const LILAC = '#d9ccff';
const MINT = '#8fe0c2';
const SKY = '#8ec9f7';
const ORANGE = '#ffb43c';
const PEACH = '#ffd9b8';
const BUTTER = '#ffe9a8';

export const codeTheme: PrismTheme = {
  plain: { color: PAPER, backgroundColor: INK },
  styles: [
    { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: DIM } },
    { types: ['punctuation', 'operator'], style: { color: DIM } },
    { types: ['keyword', 'atrule', 'important', 'selector'], style: { color: LILAC } },
    { types: ['string', 'char', 'attr-value', 'inserted', 'regex'], style: { color: MINT } },
    { types: ['number', 'boolean', 'constant', 'symbol', 'deleted'], style: { color: ORANGE } },
    { types: ['function', 'builtin', 'class-name'], style: { color: SKY } },
    { types: ['property', 'attr-name', 'tag', 'variable'], style: { color: PEACH } },
    { types: ['parameter'], style: { color: BUTTER } },
  ],
};
