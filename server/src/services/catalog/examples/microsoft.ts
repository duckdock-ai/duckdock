import type { Examples } from './shape.js';

const file = 'F1';
const BOOK = '/v1.0/me/drive/items/F1/workbook';
const CELLS = `${BOOK}/worksheets/Sheet1/range(address='A1%3AB2')`;
const cells = { address: 'Sheet1!A1:B2', values: [['Add promo codes', 'open']], text: [['Add promo codes', 'open']] };
const rows = '[["Add promo codes", "done"]]';
const sent = { values: [['Add promo codes', 'done']] };
const at = { file, sheet: 'Sheet1', address: 'A1:B2' };

export const excelExamples: Examples = {
  actions: {
    used: { values: { file, sheet: 'Sheet1' }, sends: { path: `${BOOK}/worksheets/Sheet1/usedRange` }, answer: cells },
    read: { values: at, sends: { path: CELLS }, answer: cells },
    clear: { values: at, sends: { path: `${CELLS}/clear`, body: { applyTo: 'All' } } },
    sheet: { values: { file, name: 'Report' }, sends: { path: `${BOOK}/worksheets/add`, body: { name: 'Report' } }, answer: { id: '{00000000-0001-0000-0100-000000000000}', name: 'Report' } },
    write: { values: { ...at, rows }, sends: { path: CELLS, body: sent }, answer: cells },
    row: { values: { file, table: 'Table1', rows }, sends: { path: `${BOOK}/tables/Table1/rows/add`, body: sent }, answer: { index: 3, ...sent } },
    rows: { values: { file, table: 'Table1' }, sends: { path: `${BOOK}/tables/Table1/rows` }, answer: { value: [{ index: 0, ...sent }] } },
    columns: { values: { file, table: 'Table1' }, sends: { path: `${BOOK}/tables/Table1/columns` }, answer: { value: [{ name: 'Title', values: [['Title'], ['Add promo codes']] }] } },
  },
  lists: {
    workbooks: { asks: "/v1.0/me/drive/root/search(q='.xlsx OR .xlsm')?$select=id,name&$top=200", answer: { value: [{ id: file, name: 'Plan.xlsx' }] }, options: [{ value: file, label: 'Plan.xlsx' }] },
    sheets: { values: { file }, asks: `${BOOK}/worksheets`, answer: { value: [{ id: '{00000000-0001-0000-0000-000000000000}', name: 'Sheet1' }] }, options: [{ value: 'Sheet1', label: 'Sheet1' }] },
    tables: { values: { file }, asks: `${BOOK}/tables`, answer: { value: [{ id: '1', name: 'Table1' }] }, options: [{ value: 'Table1', label: 'Table1' }] },
  },
};

const ITEM = '/v1.0/me/drive/items/F1';
const held = { id: file, name: 'Plan.docx', webUrl: 'https://acme-my.sharepoint.com/personal/mona/Documents/Plan.docx', lastModifiedDateTime: '2026-12-10T09:30:00Z', lastModifiedBy: { user: { displayName: 'Mona' } } };

export const filesExamples: Examples = {
  actions: {
    read: { values: { file }, sends: { path: ITEM }, answer: held },
    share: { values: { file, access: 'view', audience: 'organization' }, sends: { path: `${ITEM}/createLink`, body: { type: 'view', scope: 'organization' } }, answer: { id: 'perm-1', link: { type: 'view', scope: 'organization', webUrl: 'https://acme-my.sharepoint.com/:w:/g/personal/mona/abc' } } },
    folder: { values: { name: 'Reports' }, sends: { path: '/v1.0/me/drive/root/children', body: { name: 'Reports', folder: {} } }, answer: { ...held, id: 'D1', name: 'Reports' } },
    rename: { values: { file, name: 'Plan v2.docx' }, sends: { path: ITEM, body: { name: 'Plan v2.docx' } }, answer: { ...held, name: 'Plan v2.docx' } },
    move: { values: { file, folder: 'D1' }, sends: { path: ITEM, body: { parentReference: { id: 'D1' } } }, answer: held },
    copy: { values: { file, folder: 'D1', name: 'Plan copy.docx' }, sends: { path: `${ITEM}/copy`, body: { parentReference: { id: 'D1' }, name: 'Plan copy.docx' } } },
    children: { values: { file: 'D1' }, sends: { path: '/v1.0/me/drive/items/D1/children' }, answer: { value: [held] } },
    delete: { values: { file }, sends: { path: ITEM } },
  },
  lists: { items: { asks: '/v1.0/me/drive/root/children?$select=id,name&$top=200', answer: { value: [{ id: file, name: 'Plan.docx' }] }, options: [{ value: file, label: 'Plan.docx' }] } },
  events: { file: { asks: '/v1.0/me/drive/root/children?$top=50', answer: { value: [held] }, keys: [file] } },
};
