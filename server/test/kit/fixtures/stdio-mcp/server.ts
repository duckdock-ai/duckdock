import { Server } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

const server = new Server({ name: 'where', version: '1' }, { capabilities: { tools: {} } });
server.setRequestHandler('tools/list', () => ({ tools: [{ name: 'folder', description: 'The folder the server runs in', inputSchema: { type: 'object', properties: {} } }] }));
server.setRequestHandler('tools/call', () => ({ content: [{ type: 'text', text: process.cwd() }] }));
await server.connect(new StdioServerTransport());
