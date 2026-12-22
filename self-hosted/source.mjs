import { z } from 'zod';

const maxBytes = 16 * 1024 * 1024;
const pad = n => String(n).padStart(2, '0');
export const localDay = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-');
const localTime = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const timestamp = z.iso.datetime({ offset: true });
const snapshot = z.object({
  schemaVersion: z.literal(1),
  updatedAt: timestamp,
  tasks: z.array(z.object({
    deletedAt: z.string().nullish(),
    title: z.string(),
    listName: z.string().nullish(),
    dayKey: z.iso.date().nullish(),
    day: timestamp.nullish(),
    start: timestamp.nullish(),
    durationMinutes: z.number().int().nonnegative(),
    isCompleted: z.boolean()
  }))
});

// Keep only fields intended for the assistant. Never cache the original file.
export function project(data) {
  const { updatedAt, tasks } = snapshot.parse(data);
  return {
    updatedAt,
    tasks: tasks.filter(t => !t.deletedAt).map(t => {
      const start = t.start ? new Date(t.start) : null;
      const date = t.day || t.start;
      return {
        title: t.title, list: t.listName || '收件箱',
        day: t.dayKey ?? (date ? localDay(new Date(date)) : null),
        start: start ? localTime(start) : null,
        durationMinutes: t.durationMinutes, completed: t.isCompleted
      };
    }).sort((a, b) => ((a.day ?? '') + (a.start ?? '~')).localeCompare(
      (b.day ?? '') + (b.start ?? '~')))
  };
}

function demo() {
  const now = new Date();
  const dayKey = localDay(now);
  const start = new Date(dayKey + 'T14:00:00').toISOString();
  const task = { listName: '工作', durationMinutes: 45, isCompleted: false };
  return project({ schemaVersion: 1, updatedAt: now.toISOString(), tasks: [
    { ...task, title: '准备项目评审', dayKey, start },
    { ...task, title: '整理会议记录', dayKey, durationMinutes: 15, isCompleted: true },
    { ...task, title: '预约体检', listName: '生活', durationMinutes: 10 }
  ] });
}

async function readLimited(response) {
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error('Snapshot too large');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error('Snapshot too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createSource(env, request = fetch, now = Date.now) {
  if (env.FLOWTIME_MODE === 'demo') return demo;
  if (env.FLOWTIME_MODE !== 'webdav') throw new Error('Set FLOWTIME_MODE to demo or webdav');
  const { FLOWTIME_DAV_URL: url, FLOWTIME_DAV_USER: user, FLOWTIME_DAV_PASSWORD: password } = env;
  const target = URL.canParse(url) && new URL(url);
  if (!target || target.protocol !== 'https:' || target.username || target.password ||
      target.search || target.hash || !target.pathname.endsWith('/flowtime-sync-v1.json') ||
      !user || user.includes(':') || !password) {
    throw new Error('Check HTTPS file URL and WebDAV credentials');
  }
  const authorization = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  const ttl = Number(env.FLOWTIME_CACHE_SECONDS ?? 300);
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 86400) throw new Error('Invalid cache TTL');
  let cache, etag, pending, retryAt = 0;
  async function load() {
    const headers = { authorization };
    if (etag && cache) headers['if-none-match'] = etag;
    const res = await request(target, {
      method: 'GET', redirect: 'error', headers, signal: AbortSignal.timeout(15000)
    });
    if (res.status === 304 && cache && etag) return cache;
    if (res.status !== 200) {
      await res.body?.cancel();
      throw new Error('Cannot fetch snapshot');
    }
    const next = project(await readLimited(res));
    etag = res.headers.get('etag');
    return next;
  }
  return async () => {
    if (pending) return pending;
    if (now() < retryAt) {
      if (!cache) throw new Error('Waiting to retry');
      return cache;
    }
    pending = load().then(value => {
      cache = value;
      retryAt = now() + ttl * 1000;
      return cache;
    }).catch(() => {
      cache = etag = undefined;
      retryAt = now() + 60000;
      throw new Error('Check WebDAV and sync file');
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
