import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createApp } from './server.mjs';

const demo = process.argv[2] === '--demo';
const token = demo ? randomBytes(32).toString('hex') : process.env.FLOWTIME_MCP_TOKEN;
const app = demo && createApp({ FLOWTIME_MODE: 'demo', FLOWTIME_MCP_TOKEN: token }).listen(0, '127.0.0.1');
if (app) await once(app, 'listening');
const port = app ? app.address().port : 8787;
const client = new Client({ name: 'flowtime-check', version: '0.1.0' });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + port + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } }
  }));
  const { tools } = await client.listTools();
  console.log(tools.map(t => t.name).join(', '));
  const result = await client.callTool({ name: 'get_today_schedule', arguments: {} });
  if (result.isError) throw new Error('Snapshot unavailable');
  const { source, today, timeZone, updatedAt, total, tasks } = result.structuredContent;
  console.log({ source, today, timeZone, updatedAt, total });
  if (source === 'demo') console.log(tasks);
} catch {
  console.error('检查失败。请确认服务已启动、令牌一致且同步文件可读。');
  process.exitCode = 1;
} finally {
  if (app) app.close();
  await client.close();
}
