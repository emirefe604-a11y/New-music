import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../web/sw.js', import.meta.url),'utf8');
const version = JSON.parse(await readFile(new URL('../web/version.json',import.meta.url),'utf8')).version;
const scope = 'https://example.github.io/music/';
const scopedKey = 'sounddeep-shell-' + version + '-' + encodeURIComponent('/music/');
function fixture() {
  const callbacks = {}, stores = new Map();
  let skipped = 0, claimed = 0, network = 0;
  const self = {
    registration:{scope}, addEventListener:(name,cb)=>callbacks[name]=cb,
    skipWaiting:async()=>{skipped++}, clients:{claim:async()=>{claimed++}}
  };
  const caches = {
    async open(name){
      if (!stores.has(name)) stores.set(name,new Map());
      const map=stores.get(name);
      return {
        addAll:async requests=>{for(const req of requests) map.set(req.url,new Response(req.url));},
        match:async request=>map.get(typeof request==='string'?request:request.url)
      };
    },
    keys:async()=>[...stores.keys()], delete:async name=>stores.delete(name)
  };
  vm.runInNewContext(source,{self,caches,URL,Request,Response,Set,encodeURIComponent,fetch:async()=>{network++;return new Response('network');}});
  return {callbacks,stores,caches,get skipped(){return skipped},get claimed(){return claimed},get network(){return network}};
}
async function event(fixture,name,extra={}){
  let pending;
  fixture.callbacks[name]({...extra,waitUntil:p=>{pending=p}});
  await pending;
}
function request(fixture,url,{mode='cors',destination='',range=false}={}){
  let pending;
  fixture.callbacks.fetch({request:{method:'GET',url,mode,destination,headers:{has:key=>key==='Range'&&range}},respondWith:p=>{pending=p}});
  return pending;
}
test('worker installs atomically under Pages subpath, does not auto activate',async()=>{
  const f=fixture();await event(f,'install');
  assert.equal(f.skipped,0);assert.ok(f.stores.has(scopedKey));
  assert.ok(f.stores.get(scopedKey).has(scope+'index.html'));
  assert.equal(f.stores.get(scopedKey).has(scope+'catalog.json'),false);
  assert.equal(f.stores.get(scopedKey).has(scope+'version.json'),false);
  const response=await request(f,scope,{mode:'navigate'});assert.equal(await response.text(),scope+'index.html');
  assert.equal(f.network,0);
});
test('explicit update activation and cache cleanup only for own scope',async()=>{
  const f=fixture();await event(f,'install');
  const old='sounddeep-shell-old-'+encodeURIComponent('/music/');
  const unrelated='sounddeep-shell-old-'+encodeURIComponent('/elsewhere/');
  await f.caches.open(old);await f.caches.open(unrelated);await f.caches.open('other');
  await event(f,'message',{data:{type:'SKIP_WAITING'}});assert.equal(f.skipped,1);
  await event(f,'activate');assert.equal(f.claimed,1);assert.ok(!f.stores.has(old));assert.ok(f.stores.has(unrelated));assert.ok(f.stores.has(scopedKey));
  let response;await event(f,'message',{data:{type:'GET_BUILD'},ports:[{postMessage:v=>{response=v}}]});assert.equal(response.version,version);
});
test('worker never intercepts audio, Range, catalog, version or another origin',async()=>{
  const f=fixture();await event(f,'install');
  assert.equal(request(f,scope+'assets/icon-512.png',{range:true}),undefined);
  assert.equal(request(f,scope+'song.wav',{destination:'audio'}),undefined);
  assert.equal(request(f,scope+'catalog.json'),undefined);
  assert.equal(request(f,scope+'version.json'),undefined);
  assert.equal(request(f,'https://another.invalid/app.js'),undefined);
  assert.equal(await (await request(f,scope+'app.js')).text(),scope+'app.js');
});
