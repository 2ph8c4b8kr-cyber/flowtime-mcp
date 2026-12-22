import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
const lock=JSON.parse(readFileSync('package-lock.json','utf8'));
console.log('Bun runtime https://github.com/oven-sh/bun/tree/bun-v'+lock.packages['node_modules/bun'].version);
console.log(readFileSync('scripts/BUN-LICENSE.md','utf8'));
for(const [name,dep] of Object.entries(lock.packages)){
  if(!name || dep.dev)continue;
  console.log('\n'+name+' '+dep.version+' '+dep.license);
  const file=readdirSync(name).find(x=>/^licen[sc]e(\.txt|\.md)?$/i.test(x));
  if(file)console.log(readFileSync(join(name,file),'utf8'));
}
