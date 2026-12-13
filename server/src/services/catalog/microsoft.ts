import { worded, type ActionField, type ProductSpec, type ServiceSpec } from '../services.shared.js';
import { app, bearer, out } from './fields.js';

const GRAPH = 'https://graph.microsoft.com';
const ACCOUNT = 'microsoft';
const SIGN_IN = 'https://login.microsoftonline.com/common/oauth2/v2.0';

export const microsoft: ServiceSpec = {
  id: ACCOUNT, category: 'docs', about: { en: 'Outlook mail, calendar, OneDrive and Teams', ru: 'Почта Outlook, календарь, OneDrive и Teams' }, name: 'Microsoft 365', popular: true, site: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', fields: app, auth: bearer,
  test: { method: 'GET', url: `${GRAPH}/v1.0/me`, account: 'userPrincipalName' },
  oauth: { authUrl: `${SIGN_IN}/authorize`, tokenUrl: `${SIGN_IN}/token`, scope: 'openid offline_access User.Read', ask: { response_mode: 'query', prompt: 'select_account' }, fields: app, apps: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade' },
};

const workbook: ActionField = { id: 'file', required: true, list: 'workbooks', words: worded({ label: 'Workbook', hint: 'An Excel file in OneDrive' }, { label: 'Книга', hint: 'Файл Excel в OneDrive' }) };
const sheet: ActionField = { id: 'sheet', required: true, list: 'sheets', words: worded({ label: 'Sheet' }, { label: 'Лист' }) };
const table: ActionField = { id: 'table', required: true, list: 'tables', words: worded({ label: 'Table' }, { label: 'Таблица' }) };
const address: ActionField = { id: 'address', required: true, words: worded({ label: 'Cells', example: 'A1:C10' }, { label: 'Ячейки', example: 'A1:C10' }) };
const rows: ActionField = { id: 'rows', required: true, long: true, json: true, words: worded({ label: 'Rows', hint: 'A list of rows, each a list of cell values', example: '[["{{task.title}}", "done"]]' }, { label: 'Строки', hint: 'Список строк, каждая — список значений ячеек', example: '[["{{task.title}}", "готово"]]' }) };
const SHEET = '/v1.0/me/drive/items/{file}/workbook/worksheets/{sheet}';
const RANGE = `${SHEET}/range(address='{address}')`;
const TABLE = '/v1.0/me/drive/items/{file}/workbook/tables/{table}';
const SHEETS = worded('Sheets', 'Листы');
const TABLES = worded('Tables', 'Таблицы');
const named: ActionField = { id: 'name', required: true, words: worded({ label: 'Name' }, { label: 'Имя' }) };
const CELLS = [out('values', 'Values', 'Значения'), out('text', 'Text of the cells', 'Текст ячеек'), out('address', 'Cells', 'Ячейки')];

export const excel: ProductSpec = {
  id: 'microsoft.excel', account: ACCOUNT, name: 'Excel', base: GRAPH, scopes: ['Files.ReadWrite'],
  lists: [
    { id: 'workbooks', path: "/v1.0/me/drive/root/search(q='.xlsx OR .xlsm')?$select=id,name&$top=200", items: 'value', value: 'id', label: 'name' },
    { id: 'sheets', path: '/v1.0/me/drive/items/{file}/workbook/worksheets', items: 'value', value: 'name', label: 'name', needs: ['file'] },
    { id: 'tables', path: '/v1.0/me/drive/items/{file}/workbook/tables', items: 'value', value: 'name', label: 'name', needs: ['file'] },
  ],
  actions: [
    { id: 'used', name: worded('Read all filled cells of a sheet', 'Прочитать все заполненные ячейки листа'), group: SHEETS, outputs: CELLS, method: 'GET', path: `${SHEET}/usedRange`, fields: [workbook, sheet] },
    { id: 'read', name: worded('Read cells', 'Прочитать ячейки'), group: SHEETS, outputs: CELLS, method: 'GET', path: RANGE, fields: [workbook, sheet, address] },
    { id: 'clear', name: worded('Clear cells', 'Очистить ячейки'), group: SHEETS, method: 'POST', path: `${RANGE}/clear`, body: '{"applyTo":"All"}', fields: [workbook, sheet, address] },
    { id: 'sheet', name: worded('Add a sheet', 'Добавить лист'), group: SHEETS, outputs: [out('name', 'Sheet', 'Лист'), out('id', 'Sheet id', 'Id листа')], method: 'POST', path: '/v1.0/me/drive/items/{file}/workbook/worksheets/add', body: '{"name":"{name}"}', fields: [workbook, named] },
    { id: 'write', name: worded('Write cells', 'Записать ячейки'), group: SHEETS, outputs: CELLS, method: 'PATCH', path: RANGE, body: '{"values":"{rows}"}', fields: [workbook, sheet, address, rows] },
    { id: 'row', name: worded('Add rows to a table', 'Добавить строки в таблицу'), group: TABLES, outputs: [out('index', 'Row index', 'Номер строки')], method: 'POST', path: `${TABLE}/rows/add`, body: '{"values":"{rows}"}', fields: [workbook, table, rows] },
    { id: 'rows', name: worded('Read the rows of a table', 'Прочитать строки таблицы'), group: TABLES, outputs: [out('value.0.values', 'First row', 'Первая строка')], method: 'GET', path: `${TABLE}/rows`, fields: [workbook, table] },
    { id: 'columns', name: worded('Read the columns of a table', 'Прочитать столбцы таблицы'), group: TABLES, outputs: [out('value.0.name', 'First column', 'Первый столбец')], method: 'GET', path: `${TABLE}/columns`, fields: [workbook, table] },
  ],
};

const item: ActionField = { id: 'file', required: true, list: 'items', words: worded({ label: 'File or folder', hint: 'In the top folder of OneDrive; any other by its id' }, { label: 'Файл или папка', hint: 'В корневой папке OneDrive; любой другой — по его id' }) };
const access: ActionField = { id: 'access', required: true, words: worded({ label: 'The link lets' }, { label: 'По ссылке можно' }), choices: [{ value: 'view', words: worded('Read', 'Читать') }, { value: 'edit', words: worded('Edit', 'Редактировать') }] };
const audience: ActionField = { id: 'audience', words: worded({ label: 'Who can open it' }, { label: 'Кто может открыть' }), choices: [{ value: 'organization', words: worded('People of the organization', 'Люди организации') }, { value: 'anonymous', words: worded('Anyone with the link', 'Любой, у кого есть ссылка') }] };
const folder: ActionField = { id: 'folder', required: true, list: 'items', words: worded({ label: 'Folder' }, { label: 'Папка' }) };
const ITEM = '/v1.0/me/drive/items/{file}';
const FILE = [out('name', 'Name', 'Имя'), out('webUrl', 'Link', 'Ссылка'), out('lastModifiedDateTime', 'Changed at', 'Изменён'), out('lastModifiedBy.user.displayName', 'Changed by', 'Кем изменён'), out('id', 'File id', 'Id файла')];

export const files: ProductSpec = {
  id: 'microsoft.files', account: ACCOUNT, name: 'OneDrive: Word, PowerPoint and other files', base: GRAPH, scopes: ['Files.ReadWrite.All'],
  lists: [{ id: 'items', path: '/v1.0/me/drive/root/children?$select=id,name&$top=200', items: 'value', value: 'id', label: 'name' }],
  events: [{ id: 'file', name: worded('New file in the top folder', 'Новый файл в корневой папке'), path: '/v1.0/me/drive/root/children?$top=50', items: 'value', key: 'id', fields: [], outputs: FILE }],
  actions: [
    { id: 'read', name: worded('Read what a file is', 'Прочитать сведения о файле'), outputs: FILE, method: 'GET', path: ITEM, fields: [item] },
    { id: 'share', name: worded('Make a link to a file', 'Сделать ссылку на файл'), outputs: [out('link.webUrl', 'Link', 'Ссылка')], method: 'POST', path: '/v1.0/me/drive/items/{file}/createLink', body: '{"type":"{access}","scope":"{audience}"}', fields: [item, access, audience] },
    { id: 'folder', name: worded('Create a folder', 'Создать папку'), outputs: FILE, method: 'POST', path: '/v1.0/me/drive/root/children', body: '{"name":"{name}","folder":{}}', fields: [named] },
    { id: 'rename', name: worded('Rename a file', 'Переименовать файл'), outputs: FILE, method: 'PATCH', path: ITEM, body: '{"name":"{name}"}', fields: [item, named] },
    { id: 'move', name: worded('Move a file to a folder', 'Перенести файл в папку'), outputs: FILE, method: 'PATCH', path: ITEM, body: '{"parentReference":{"id":"{folder}"}}', fields: [item, folder] },
    { id: 'copy', name: worded('Copy a file to a folder', 'Скопировать файл в папку'), method: 'POST', path: `${ITEM}/copy`, body: '{"parentReference":{"id":"{folder}"},"name":"{name}"}', fields: [item, folder, { ...named, required: false }] },
    { id: 'children', name: worded('List what a folder holds', 'Перечислить содержимое папки'), outputs: [out('value.0.name', 'First name', 'Первое имя'), out('value.0.webUrl', 'First link', 'Первая ссылка')], method: 'GET', path: `${ITEM}/children`, fields: [item] },
    { id: 'delete', name: worded('Delete a file', 'Удалить файл'), method: 'DELETE', path: ITEM, fields: [item] },
  ],
};
