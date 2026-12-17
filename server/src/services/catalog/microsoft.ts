import { worded, type ActionField, type ProductSpec, type ServiceSpec } from '../services.shared.js';
import { app, bearer, out } from './fields.js';

const GRAPH = 'https://graph.microsoft.com';
const ACCOUNT = 'microsoft';
const SIGN_IN = 'https://login.microsoftonline.com/common/oauth2/v2.0';

export const microsoft: ServiceSpec = {
  id: ACCOUNT, category: 'docs', about: { en: 'Outlook mail, calendar, OneDrive and Teams' }, name: 'Microsoft 365', popular: true, site: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', fields: app, auth: bearer,
  test: { method: 'GET', url: `${GRAPH}/v1.0/me`, account: 'userPrincipalName' },
  oauth: { authUrl: `${SIGN_IN}/authorize`, tokenUrl: `${SIGN_IN}/token`, scope: 'openid offline_access User.Read', ask: { response_mode: 'query', prompt: 'select_account' }, fields: app, apps: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade' },
};

const workbook: ActionField = { id: 'file', required: true, list: 'workbooks', words: worded({ label: 'Workbook', hint: 'An Excel file in OneDrive' }) };
const sheet: ActionField = { id: 'sheet', required: true, list: 'sheets', words: worded({ label: 'Sheet' }) };
const table: ActionField = { id: 'table', required: true, list: 'tables', words: worded({ label: 'Table' }) };
const address: ActionField = { id: 'address', required: true, words: worded({ label: 'Cells', example: 'A1:C10' }) };
const rows: ActionField = { id: 'rows', required: true, long: true, json: true, words: worded({ label: 'Rows', hint: 'A list of rows, each a list of cell values', example: '[["{{task.title}}", "done"]]' }) };
const SHEET = '/v1.0/me/drive/items/{file}/workbook/worksheets/{sheet}';
const RANGE = `${SHEET}/range(address='{address}')`;
const TABLE = '/v1.0/me/drive/items/{file}/workbook/tables/{table}';
const SHEETS = worded('Sheets');
const TABLES = worded('Tables');
const named: ActionField = { id: 'name', required: true, words: worded({ label: 'Name' }) };
const CELLS = [out('values', 'Values'), out('text', 'Text of the cells'), out('address', 'Cells')];

export const excel: ProductSpec = {
  id: 'microsoft.excel', account: ACCOUNT, name: 'Excel', base: GRAPH, scopes: ['Files.ReadWrite'],
  lists: [
    { id: 'workbooks', path: "/v1.0/me/drive/root/search(q='.xlsx OR .xlsm')?$select=id,name&$top=200", items: 'value', value: 'id', label: 'name' },
    { id: 'sheets', path: '/v1.0/me/drive/items/{file}/workbook/worksheets', items: 'value', value: 'name', label: 'name', needs: ['file'] },
    { id: 'tables', path: '/v1.0/me/drive/items/{file}/workbook/tables', items: 'value', value: 'name', label: 'name', needs: ['file'] },
  ],
  actions: [
    { id: 'used', name: worded('Read all filled cells of a sheet'), group: SHEETS, outputs: CELLS, method: 'GET', path: `${SHEET}/usedRange`, fields: [workbook, sheet] },
    { id: 'read', name: worded('Read cells'), group: SHEETS, outputs: CELLS, method: 'GET', path: RANGE, fields: [workbook, sheet, address] },
    { id: 'clear', name: worded('Clear cells'), group: SHEETS, method: 'POST', path: `${RANGE}/clear`, body: '{"applyTo":"All"}', fields: [workbook, sheet, address] },
    { id: 'sheet', name: worded('Add a sheet'), group: SHEETS, outputs: [out('name', 'Sheet'), out('id', 'Sheet id')], method: 'POST', path: '/v1.0/me/drive/items/{file}/workbook/worksheets/add', body: '{"name":"{name}"}', fields: [workbook, named] },
    { id: 'write', name: worded('Write cells'), group: SHEETS, outputs: CELLS, method: 'PATCH', path: RANGE, body: '{"values":"{rows}"}', fields: [workbook, sheet, address, rows] },
    { id: 'row', name: worded('Add rows to a table'), group: TABLES, outputs: [out('index', 'Row index')], method: 'POST', path: `${TABLE}/rows/add`, body: '{"values":"{rows}"}', fields: [workbook, table, rows] },
    { id: 'rows', name: worded('Read the rows of a table'), group: TABLES, outputs: [out('value.0.values', 'First row')], method: 'GET', path: `${TABLE}/rows`, fields: [workbook, table] },
    { id: 'columns', name: worded('Read the columns of a table'), group: TABLES, outputs: [out('value.0.name', 'First column')], method: 'GET', path: `${TABLE}/columns`, fields: [workbook, table] },
  ],
};

const item: ActionField = { id: 'file', required: true, list: 'items', words: worded({ label: 'File or folder', hint: 'In the top folder of OneDrive; any other by its id' }) };
const access: ActionField = { id: 'access', required: true, words: worded({ label: 'The link lets' }), choices: [{ value: 'view', words: worded('Read') }, { value: 'edit', words: worded('Edit') }] };
const audience: ActionField = { id: 'audience', words: worded({ label: 'Who can open it' }), choices: [{ value: 'organization', words: worded('People of the organization') }, { value: 'anonymous', words: worded('Anyone with the link') }] };
const folder: ActionField = { id: 'folder', required: true, list: 'items', words: worded({ label: 'Folder' }) };
const ITEM = '/v1.0/me/drive/items/{file}';
const FILE = [out('name', 'Name'), out('webUrl', 'Link'), out('lastModifiedDateTime', 'Changed at'), out('lastModifiedBy.user.displayName', 'Changed by'), out('id', 'File id')];

export const files: ProductSpec = {
  id: 'microsoft.files', account: ACCOUNT, name: 'OneDrive: Word, PowerPoint and other files', base: GRAPH, scopes: ['Files.ReadWrite.All'],
  lists: [{ id: 'items', path: '/v1.0/me/drive/root/children?$select=id,name&$top=200', items: 'value', value: 'id', label: 'name' }],
  events: [{ id: 'file', name: worded('New file in the top folder'), path: '/v1.0/me/drive/root/children?$top=50', items: 'value', key: 'id', fields: [], outputs: FILE }],
  actions: [
    { id: 'read', name: worded('Read what a file is'), outputs: FILE, method: 'GET', path: ITEM, fields: [item] },
    { id: 'share', name: worded('Make a link to a file'), outputs: [out('link.webUrl', 'Link')], method: 'POST', path: '/v1.0/me/drive/items/{file}/createLink', body: '{"type":"{access}","scope":"{audience}"}', fields: [item, access, audience] },
    { id: 'folder', name: worded('Create a folder'), outputs: FILE, method: 'POST', path: '/v1.0/me/drive/root/children', body: '{"name":"{name}","folder":{}}', fields: [named] },
    { id: 'rename', name: worded('Rename a file'), outputs: FILE, method: 'PATCH', path: ITEM, body: '{"name":"{name}"}', fields: [item, named] },
    { id: 'move', name: worded('Move a file to a folder'), outputs: FILE, method: 'PATCH', path: ITEM, body: '{"parentReference":{"id":"{folder}"}}', fields: [item, folder] },
    { id: 'copy', name: worded('Copy a file to a folder'), method: 'POST', path: `${ITEM}/copy`, body: '{"parentReference":{"id":"{folder}"},"name":"{name}"}', fields: [item, folder, { ...named, required: false }] },
    { id: 'children', name: worded('List what a folder holds'), outputs: [out('value.0.name', 'First name'), out('value.0.webUrl', 'First link')], method: 'GET', path: `${ITEM}/children`, fields: [item] },
    { id: 'delete', name: worded('Delete a file'), method: 'DELETE', path: ITEM, fields: [item] },
  ],
};
