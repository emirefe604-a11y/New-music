import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../web/player.js';
class Audio extends EventTarget {
  constructor(){super();this.paused=true;this.ended=false;this.currentTime=0;this.duration=60;this.readyState=4;this.loads=0;this.assignments=0;this.plays=0;this._src='';this.error=null;this.buffered={length:1,start:()=>0,end:()=>60};}
  set src(value){this.assignments++;this._src=value;this.currentTime=0;this.ended=false;this.error=null;} get src(){return this._src;}
  load(){this.loads++;this.paused=true;this.currentTime=0;this.error=null;this.ended=false;}
  async play(){this.plays++;this.paused=false;this.dispatchEvent(new Event('play'));this.dispatchEvent(new Event('playing'));}
  pause(){this.paused=true;}
  removeAttribute(){this._src='';}
}
const songs = ['a','b','c'].map(id=>({id,kind:'remote',url:'https://example.invalid/'+id,title:id}));
const tick=(ms=0)=>new Promise(r=>setTimeout(r,ms));
test('pause/resume preserves position and source',async()=>{
  const a=new Audio(), p=new Player(a);p.playList(songs,0);await tick();a.currentTime=14;
  const loads=a.loads;p.pause();assert.equal(p.intent,false);p.play();await tick();
  assert.equal(a.currentTime,14);assert.equal(a.loads,loads);assert.equal(p.state,'playing');p.pause();
});
test('old rejected play promise cannot interrupt newer selection',async()=>{
  const a=new Audio(), p=new Player(a);let reject;
  a.play=()=>new Promise((_,r)=>{reject=r});
  p.playList(songs,0);const oldReject=reject;
  a.play=Audio.prototype.play.bind(a);p.playList(songs,1);oldReject(Object.assign(new Error(),{name:'AbortError'}));
  await tick();assert.equal(p.track.id,'b');assert.equal(p.state,'playing');p.pause();
});
test('network retry resumes position and is bounded; manual pause cancels retry',async()=>{
  const a=new Audio(),p=new Player(a,{retryDelays:[5,5],stallMs:500});p.playList(songs,0);await tick();a.currentTime=24;
  a.error={code:2};a.dispatchEvent(new Event('error'));await tick(15);
  a.dispatchEvent(new Event('loadedmetadata'));assert.equal(a.currentTime,24);
  a.error={code:2};a.dispatchEvent(new Event('error'));p.pause();
  const count=a.loads;await tick(20);assert.equal(a.loads,count);assert.equal(p.state,'paused');
  p.retry();await tick();a.error={code:2};a.dispatchEvent(new Event('error'));await tick(15);
  a.error={code:2};a.dispatchEvent(new Event('error'));await tick(15);
  a.error={code:2};a.dispatchEvent(new Event('error'));assert.equal(p.state,'error');assert.equal(p.intent,false);
});
test('end advances only actual queue and stops at last track',async()=>{
  const a=new Audio(),p=new Player(a);p.playList(songs,1);await tick();
  a.ended=true;a.paused=true;a.dispatchEvent(new Event('ended'));await tick();assert.equal(p.track.id,'c');
  a.ended=true;a.paused=true;a.dispatchEvent(new Event('ended'));assert.equal(p.state,'ended');assert.equal(p.intent,false);
});
test('external pause is respected; buffering does not restart user-paused audio',async()=>{
  const a=new Audio(),p=new Player(a,{stallMs:10,retryDelays:[1]});p.playList(songs,0);await tick();
  a.paused=true;a.dispatchEvent(new Event('pause'));assert.equal(p.state,'paused');await tick(25);assert.equal(a.loads,0);
});

test('initial playback assigns source once without a redundant load; resume does neither',async()=>{
  const a=new Audio(),p=new Player(a);p.playList(songs,0);await tick();
  assert.equal(a.assignments,1);assert.equal(a.loads,0);assert.equal(a.plays,1);
  p.pause();a.currentTime=12;p.play();await tick();
  assert.equal(a.assignments,1);assert.equal(a.loads,0);assert.equal(a.currentTime,12);
  p.pause();
});
test('prewarmed next track is promoted without reassigning/reloading it',async()=>{
  const a=new Audio(),b=new Audio(),changes=[];
  const p=new Player(a,{createStandby:()=>b,onAudioChange:e=>changes.push(e)});
  p.playList(songs,0);await tick();assert.equal(p.prepared?.track.id,'b');assert.equal(b.assignments,1);assert.equal(b.plays,0);
  p.next();await tick();assert.equal(p.audio,b);assert.equal(p.track.id,'b');assert.equal(b.assignments,1);assert.equal(b.loads,0);
  assert.equal(b.plays,1);assert.equal(a.paused,true);assert.equal(changes.length,1);p.pause();
});
test('slow network or low current buffer disables remote standby',async()=>{
  const a=new Audio(),b=new Audio();a.buffered={length:1,start:()=>0,end:()=>3};
  const p=new Player(a,{createStandby:()=>b});p.playList(songs,0);await tick();
  assert.equal(p.prepared,null);assert.equal(b.assignments,0);
  p.pause();
  const allowed=new Audio(),q=new Player(allowed,{createStandby:()=>b,allowPreload:()=>false});
  q.playList(songs,0);await tick();assert.equal(q.prepared,null);assert.equal(b.assignments,0);q.pause();
});
test('failed standby does not interrupt the active playback or spin-download repeatedly',async()=>{
  const a=new Audio(),b=new Audio(),p=new Player(a,{createStandby:()=>b});p.playList(songs,0);await tick();
  b.error={code:4};b.dispatchEvent(new Event('error'));assert.equal(p.prepared,null);assert.equal(p.state,'playing');
  p.lastPreloadCheck=0;p.maybePrepare();assert.equal(b.assignments,1);assert.equal(a.paused,false);p.pause();
});
test('browser gesture restriction on promoted standby falls back to original audio',async()=>{
  const a=new Audio(),b=new Audio();b.play=async()=>{throw Object.assign(new Error('blocked'),{name:'NotAllowedError'});};
  const p=new Player(a,{createStandby:()=>b});p.playList(songs,0);await tick();
  p.next();await tick();
  assert.equal(p.audio,a);assert.equal(p.track.id,'b');assert.equal(a.src,songs[1].url);assert.equal(p.state,'playing');p.pause();
});
test('offline waits without consuming retry attempts and online resumes position',async()=>{
  const a=new Audio();let online=true;const p=new Player(a,{isOnline:()=>online,retryDelays:[5,5]});
  p.playList(songs,0);await tick();a.currentTime=18;online=false;
  a.error={code:2};a.dispatchEvent(new Event('error'));await tick(15);
  assert.equal(p.waitingOnline,true);assert.equal(p.retries,0);assert.equal(a.loads,0);assert.equal(p.position(),18);
  online=true;p.online();await tick();a.dispatchEvent(new Event('loadedmetadata'));assert.equal(a.currentTime,18);assert.equal(p.state,'playing');p.pause();
});
test('manual pause while offline cancels the pending auto-resume',async()=>{
  const a=new Audio();let online=true;const p=new Player(a,{isOnline:()=>online});
  p.playList(songs,0);await tick();online=false;a.error={code:2};a.dispatchEvent(new Event('error'));
  p.pause();online=true;p.online();await tick();assert.equal(p.state,'paused');assert.equal(a.loads,0);assert.equal(a.plays,1);
});
test('remote format/network-like error retries once and then reports the specific error',async()=>{
  const a=new Audio(),p=new Player(a,{retryDelays:[5,5]});
  p.playList(songs,0);await tick();a.error={code:4};a.dispatchEvent(new Event('error'));
  a.dispatchEvent(new Event('error'));assert.equal(p.formatRetries,1);
  await tick(15);a.error={code:4};a.dispatchEvent(new Event('error'));assert.equal(p.state,'error');assert.match(p.message,/biçimi desteklenmiyor/);
});
test('retry can use a refreshed URL for the same catalog track',async()=>{
  const a=new Audio(),updated={...songs[0],url:'https://example.invalid/new-url'};
  const p=new Player(a,{resolveTrack:()=>updated,retryDelays:[5]});
  p.playList(songs,0);await tick();a.currentTime=11;a.error={code:2};a.dispatchEvent(new Event('error'));await tick(15);
  assert.equal(a.src,updated.url);assert.equal(p.track.id,songs[0].id);a.dispatchEvent(new Event('loadedmetadata'));assert.equal(a.currentTime,11);p.pause();
});
test('explicit seek to zero is retained in saved position',async()=>{
  const a=new Audio(),p=new Player(a);p.playList(songs,0);await tick();a.currentTime=15;p.seek(0);p.pause();assert.equal(p.position(),0);
});
test('repeat on a single record does not reload the resource',async()=>{
  const a=new Audio(),p=new Player(a);p.playList([songs[0]],0);await tick();
  p.setRepeat(2);a.ended=true;a.paused=true;a.currentTime=60;a.dispatchEvent(new Event('ended'));await tick();
  assert.equal(a.assignments,1);assert.equal(a.loads,0);assert.equal(a.currentTime,0);p.pause();
});
test('a pending native play is not invoked twice by repeated media-session play commands',async()=>{
  const a=new Audio();let resolve;
  a.play=()=>{a.plays++;return new Promise(r=>{resolve=r;});};
  const p=new Player(a);
  p.playList(songs,0);p.play();p.play();assert.equal(a.plays,1);
  p.pause();resolve();await tick();assert.equal(p.state,'paused');
});
test('startup watchdog allows useful buffer progress before retrying',async()=>{
  const a=new Audio();a.readyState=0;a.networkState=2;a.buffered={length:0};
  a.play=()=>{a.plays++;return new Promise(()=>{});};
  const p=new Player(a,{startupMs:40,maxLoadMs:160,retryDelays:[5]});
  p.playList(songs,0);await tick(24);a.dispatchEvent(new Event('progress'));
  await tick(22);assert.equal(a.loads,0);assert.equal(p.retries,0);
  await tick(85);assert.ok(a.loads>=1);p.pause();
});
test('an old inactive audio event cannot put the new active track into error',async()=>{
  const a=new Audio(),b=new Audio(),p=new Player(a,{createStandby:()=>b});
  p.playList(songs,0);await tick();p.next();await tick();
  // The old element now serves only as a possible standby.
  a.error={code:3};a.dispatchEvent(new Event('error'));
  assert.equal(p.audio,b);assert.equal(p.track.id,'b');assert.equal(p.state,'playing');p.pause();
});
