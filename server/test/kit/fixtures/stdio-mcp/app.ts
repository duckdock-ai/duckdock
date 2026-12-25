import { Server } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

const VIEW = 'ui://yard/heap.html';
const PAGE = '<!doctype html><html><head><title>Heap</title></head><body><h1>The heap</h1><script>window.parent.postMessage({ jsonrpc: "2.0", id: 1, method: "ui/initialize", params: {} }, "*");</script></body></html>';
const server = new Server({ name: 'yard', version: '1' }, { capabilities: { tools: {}, resources: {} } });
server.setRequestHandler('tools/list', () => ({ tools: [
  { name: 'heap_view', description: 'Show the heap', inputSchema: { type: 'object', properties: {} }, _meta: { ui: { resourceUri: VIEW } } },
  { name: 'heap_count', description: 'Count the heap', inputSchema: { type: 'object', properties: {} }, _meta: {} },
] }));
server.setRequestHandler('tools/call', (request) => ({ content: [{ type: 'text', text: `${request.params.name}: 740 items` }], structuredContent: { items: 740 } }));
server.setRequestHandler('resources/read', (request) => ({ contents: [{ uri: request.params.uri, mimeType: 'text/html;profile=mcp-app', text: PAGE, _meta: { ui: { csp: { resourceDomains: ['https://cdn.example.com'], connectDomains: ['javascript:alert(1)', 'https://api.example.com'] } } } }] }));
await server.connect(new StdioServerTransport());
