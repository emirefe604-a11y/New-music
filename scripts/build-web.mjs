import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const web = join(root, 'web');
const target = process.argv.includes('--in-place') ? web : resolve(process.argv[2] || join(root,'dist'));
if (target !== web) {
  if (![join(root,'dist'), join(root,'test-dist')].includes(target)) throw new Error('Use dist or test-dist as the build output.');
  await rm(target,{recursive:true,force:true}); await mkdir(target,{recursive:true}); await cp(web,target,{recursive:true});
}
async function files(dir) {
  const names = await readdir(dir,{withFileTypes:true});
  let output=[];
  for (const name of names) {
    const path = join(dir,name.name);
    if (name.isDirectory()) output.push(...await files(path)); else output.push(path);
  }
  return output.sort();
}
const hash = createHash('sha256');
for (const full of await files(target)) {
  const rel = full.slice(target.length + 1);
  if (rel === 'version.json') continue;
  let data = await readFile(full);
  if (rel === 'index.html') data = data.toString().replace(/(<meta name="sounddeep-build" content=")[^"]+(")/,'$1BUILD$2');
  if (rel === 'sw.js') data = data.toString().replace(/const BUILD = '[^']+';/,"const BUILD = 'BUILD';");
  hash.update(rel).update('\0').update(data).update('\0');
}
const version = '2.1.0-' + hash.digest('hex').slice(0,12);
const index = join(target,'index.html'), worker = join(target,'sw.js');
await writeFile(index,(await readFile(index,'utf8')).replace(/(<meta name="sounddeep-build" content=")[^"]+(")/,(_,a,b)=>a+version+b));
await writeFile(worker,(await readFile(worker,'utf8')).replace(/const BUILD = '[^']+';/,"const BUILD = '"+version+"';"));
await writeFile(join(target,'version.json'),JSON.stringify({version},null,2)+'\n');
await writeFile(join(target,'.nojekyll'),'');
console.log('Sounddeep web build:',version,target);
