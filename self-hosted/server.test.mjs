import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from './server.mjs';
import { createSource, project } from './source.mjs';

process.env.TZ = 'Asia/Shanghai';
const env = { FLOWTIME_MODE: 'demo', FLOWTIME_MCP_TOKEN: randomBytes(32).toString('hex') };
const dav = { ...env, FLOWTIME_MODE: 'webdav', FLOWTIME_DAV_USER: 'demo',
  FLOWTIME_DAV_PASSWORD: 'example', FLOWTIME_DAV_URL: 'https://dav.example.org/FlowTime/flowtime-sync-v1.json' };
const stamp = '2026-01-16T17:00:00.000Z';
const base = { title: '评审', durationMinutes: 20, isCompleted: false, listName: '计划',
  notes: 'PRIVATE', location: { name: 'PRIVATE' }, id: 'PRIVATE' };
const data = { schemaVersion: 1, updatedAt: stamp, deviceName: 'PRIVATE', tasks: [
  { ...base, dayKey: '2026-01-17', day: stamp, start: stamp },
  { ...base, title: '删除', deletedAt: stamp },
  { ...base, title: '待办', day: null, start: null },
  { ...base, title: '完成', day: stamp, isCompleted: true }
] };

async function service(t, config = env, request) {
  const server = createApp(config, request).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = new URL('http://127.0.0.1:' + server.address().port + '/mcp');
  const auth = { Authorization: 'Bearer ' + env.FLOWTIME_MCP_TOKEN };
  const client = new Client({ name: 'test', version: '1' });
  t.after(async () => {
    await client.close();
    server.closeAllConnections();
    server.close();
  });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: auth } }));
  return { client, url, auth, call: (name, args = {}) => client.callTool({ name, arguments: args }) };
}

test('demo MCP protocol and bounded read-only tool list', async t => {
  const { client, call } = await service(t, env, () => assert.fail('no network in demo'));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(),
    ['get_capabilities', 'get_inbox', 'get_today_schedule', 'list_tasks', 'search_tasks']);
  assert.ok(tools.every(t => t.annotations.readOnlyHint));
  const { today, source } = (await call('get_capabilities')).structuredContent;
  assert.equal(source, 'demo');
  const schedule = (await call('get_today_schedule')).structuredContent;
  assert.equal(schedule.tasks[0].start, '14:00');
  assert.equal(schedule.total, 1);
  const list = (await call('list_tasks', { day: today, includeCompleted: true, limit: 1, offset: 1 })).structuredContent;
  assert.equal(list.total, 2);
  assert.equal(list.tasks.length, 1);
  assert.equal((await call('get_inbox')).structuredContent.tasks[0].title, '预约体检');
  assert.equal((await call('search_tasks', { query: '评审' })).structuredContent.total, 1);
  assert.ok((await call('list_tasks', { day: '2026-02-30' })).isError);
  assert.ok((await call('get_inbox', { url: dav.FLOWTIME_DAV_URL })).isError);
});

test('reject missing or incorrect token and browser origins', async t => {
  const { url, auth } = await service(t);
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer ' + 'x'.repeat(64) } })).status, 401);
  assert.equal((await fetch(url, { headers: { ...auth, Origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(url, { headers: auth, method: 'DELETE' })).status, 405);
  assert.throws(() => createApp({ ...env, FLOWTIME_MCP_TOKEN: '' }));
});

test('read Apple and Windows dates, drop deleted records and sensitive fields', () => {
  const projected = project(data);
  assert.equal(projected.tasks.length, 3);
  assert.doesNotMatch(JSON.stringify(projected), /PRIVATE|删除/);
  assert.equal(projected.tasks.find(t => t.title === '评审').start, '01:00');
  assert.equal(projected.tasks.find(t => t.completed).day, '2026-01-17');
  assert.equal(projected.tasks.find(t => t.title === '待办').day, null);
  const windows = { ...base, dayKey: '2026-01-16', day: stamp, start: null };
  assert.equal(project({ ...data, tasks: [windows] }).tasks[0].day, windows.dayKey);
  assert.throws(() => project({ ...data, schemaVersion: 2 }));
});

test('WebDAV only uses GET, coalesces reads and validates ETag on expiry', async () => {
  let time = 0;
  const requests = [];
  const read = createSource(dav, async (url, options) => {
    requests.push({ url, ...options });
    if (requests.length === 1) return Response.json(data, { headers: { etag: '"demo"' } });
    return new Response(null, { status: 304 });
  }, () => time);
  const [result] = await Promise.all([read(), read()]);
  time = 299999;
  assert.deepEqual(await read(), result);
  assert.equal(requests.length, 1);
  time++;
  assert.deepEqual(await read(), result);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers['if-none-match'], '"demo"');
  for (const req of requests) {
    assert.equal(req.url.href, dav.FLOWTIME_DAV_URL);
    assert.equal(req.method, 'GET');
    assert.equal(req.redirect, 'error');
    assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('demo:example').toString('base64'));
  }
});

test('WebDAV through MCP handles errors without exposing credentials or file contents', async t => {
  let count = 0;
  const { call } = await service(t, dav, () => { count++; throw new Error('PRIVATE'); });
  assert.equal((await call('get_capabilities')).structuredContent.source, 'webdav');
  assert.equal(count, 0);
  for (const tool of ['get_today_schedule', 'get_inbox']) {
    const response = await call(tool);
    assert.ok(response.isError);
    assert.doesNotMatch(JSON.stringify(response), /PRIVATE|example/);
  }
  assert.equal(count, 1);
});

test('WebDAV through MCP reads snapshot without forwarding unrelated fields', async t => {
  const { call } = await service(t, dav, () => Response.json(data));
  const result = await call('list_tasks', { day: '2026-01-17' });
  assert.equal(result.structuredContent.total, 1);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|删除/);
  assert.equal((await call('get_inbox')).structuredContent.total, 1);
});

test('reject insecure URLs, oversized responses and failed refreshes', async () => {
  for (const u of ['http://example.org/flowtime-sync-v1.json', 'https://a:b@example.org/flowtime-sync-v1.json',
    'https://example.org/', 'https://example.org/flowtime-sync-v1.json?secret=1']) {
    assert.throws(() => createSource({ ...dav, FLOWTIME_DAV_URL: u }));
  }
  const large = createSource(dav, () => Response.json(data, { headers: { 'content-length': '20000000' } }));
  await assert.rejects(large());
  let time = 0;
  const read = createSource(dav, () => time ? new Response(null, { status: 401 }) : Response.json(data), () => time);
  await read();
  time = 301000;
  await assert.rejects(read());
  await assert.rejects(read());
});
