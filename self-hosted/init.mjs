import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const config = [
  'FLOWTIME_MCP_TOKEN=' + randomBytes(32).toString('hex'),
  'FLOWTIME_MODE=demo',
  'TZ=Asia/Shanghai',
  'FLOWTIME_CACHE_SECONDS=300',
  'FLOWTIME_DAV_URL=https://dav.jianguoyun.com/dav/FlowTime/flowtime-sync-v1.json',
  'FLOWTIME_DAV_USER=',
  'FLOWTIME_DAV_PASSWORD=',
  ''
];
try {
  writeFileSync(new URL('.env', import.meta.url), config.join('\n'), { flag: 'wx', mode: 0o600 });
  console.log('Created self-hosted/.env in demo mode. Keep it private.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Kept existing self-hosted/.env unchanged.');
}
