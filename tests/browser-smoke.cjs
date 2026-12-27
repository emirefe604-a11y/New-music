// Actual browser integration test with generated SILENT WAV data only.
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
function silentWav(seconds=25){
  const rate=8000,frames=seconds*rate,b=Buffer.alloc(44+frames*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);
  b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(frames*2,40);return b;
}
const wav=silentWav();let failures=0,requests=0;
const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  if(route==='/music/catalog.json'){
    res.setHeader('Content-Type','application/json');
    res.setHeader('Cache-Control','no-store');
    return res.end(JSON.stringify({tracks:[{id:'network-fixture',title:'Bağlantı denemesi',artist:'Sentetik',audioUrl:'./network.wav'}]}));
  }
  if(route==='/music/network.wav'){
    requests++;
    if(failures++===0){res.writeHead(503,{'Cache-Control':'no-store'});return res.end('Temporary test failure');}
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    let start=0,end=wav.length-1;
    if(range){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));}
    if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+wav.length});return res.end();}
    const headers={'Content-Type':'audio/wav','Cache-Control':'no-store','Accept-Ranges':'bytes','Content-Length':end-start+1};
    if(range){headers['Content-Range']='bytes '+start+'-'+end+'/'+wav.length;res.writeHead(206,headers);}
    else res.writeHead(200,headers);
    return res.end(wav.subarray(start,end+1));
  }
  if(!route.startsWith('/music/')){res.writeHead(404);return res.end();}
  const relative=route.slice('/music/'.length)||'index.html',file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  res.setHeader('Cache-Control','no-store');res.end(fs.readFileSync(file));
});
(async()=>{
  let browser;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    // Observe native play calls, including a detached standby, without changing playback.
    await page.addInitScript(()=>{
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){window.__sounddeepCurrent=this;return play.apply(this,args);};
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/music/');
    await page.locator('.track').filter({hasText:'Bağlantı denemesi'}).click();
    await page.waitForFunction(()=>window.__sounddeepCurrent&&!window.__sounddeepCurrent.paused&&window.__sounddeepCurrent.currentTime>0.2,{},{timeout:20000});
    assert.ok(requests>=2,'transient server failure must be recovered');
    await page.locator('#fileInput').setInputFiles([
      {name:'YerelTest - Bir.wav',mimeType:'audio/wav',buffer:wav},
      {name:'YerelTest - Iki.wav',mimeType:'audio/wav',buffer:wav}
    ]);
    await page.locator('#searchInput').fill('yereltest');
    await page.waitForFunction(()=>document.querySelectorAll('.track').length===2);
    await page.locator('.track').filter({hasText:'Bir'}).click();
    await page.waitForFunction(()=>window.__sounddeepCurrent&&!window.__sounddeepCurrent.paused&&window.__sounddeepCurrent.currentTime>0.2);
    const source=await page.evaluate(()=>window.__sounddeepCurrent.src);
    await page.locator('#miniPlayBtn').click();await page.waitForFunction(()=>window.__sounddeepCurrent.paused);
    const paused=await page.evaluate(()=>window.__sounddeepCurrent.currentTime);
    await page.locator('#miniPlayBtn').click();
    await page.waitForFunction(()=>!window.__sounddeepCurrent.paused);
    assert.equal(await page.evaluate(()=>window.__sounddeepCurrent.src),source);
    assert.ok(await page.evaluate(()=>window.__sounddeepCurrent.currentTime)>=paused-0.02);
    await page.locator('#searchInput').fill('bulunmaz');
    await page.waitForFunction(()=>document.querySelectorAll('.track').length===0);
    assert.equal(await page.evaluate(()=>window.__sounddeepCurrent.paused),false);
    await page.locator('#miniNextBtn').click();
    await page.waitForFunction(()=>document.querySelector('#miniTitle').textContent==='Iki'&&!window.__sounddeepCurrent.paused&&window.__sounddeepCurrent.currentTime>0.1);
    assert.deepEqual(errors,[]);
    console.log('Browser: initial transient server error, local import, pause/resume, queue isolation and next track OK.');
  }finally{if(browser)await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
