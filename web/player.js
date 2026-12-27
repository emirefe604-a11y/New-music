// One audible HTMLAudioElement at a time. A single optional standby is reused.
export class Player {
  constructor(audio, {
    onState = () => {}, onTrack = () => {}, onProgress = () => {}, onQueue = () => {},
    onAudioChange = () => {}, createStandby = null, allowPreload = () => true,
    isOnline = () => globalThis.navigator?.onLine !== false,
    resolveTrack = track => track,
    startupMs = 8000, stallMs = 14000, maxLoadMs = 32000, retryDelays = [250, 850, 2000]
  } = {}) {
    Object.assign(this, {audio,onState,onTrack,onProgress,onQueue,onAudioChange,createStandby,allowPreload,isOnline,resolveTrack,startupMs,stallMs,maxLoadMs,retryDelays});
    this.queue=[]; this.index=-1; this.track=null; this.intent=false;
    this.state='idle'; this.message=''; this.reportedIntent=false; this.generation=0;
    this.retries=0; this.formatRetries=0; this.resumeAt=0; this.lastPosition=0;
    this.source=''; this.objectUrl=''; this.retryTimer=null; this.stallTimer=null;
    this.repeat=0; this.shuffle=false; this.shuffleHistory=[]; this.shuffleRemaining=[];
    this.lastProgressAt=0; this.standby=null; this.prepared=null; this.preloadFailed=null;
    this.bound=new WeakSet(); this.hasPlayed=false; this.lastActivity=0; this.attemptStarted=0;
    this.lastBufferEnd=0; this.lastReadyState=0; this.waitingOnline=false; this.pendingPlay=null;
    this.swappedFrom=null; this.healthyPosition=0; this.lastPreloadCheck=0; this.stallStarted=0;
    this.bind(audio);
    this.online=()=> {
      if (!this.intent || !this.waitingOnline || !this.isOnline()) return;
      this.waitingOnline=false;
      this.restart(this.resumeAt || this.lastPosition || 0);
    };
    globalThis.addEventListener?.('online',this.online);
  }
  bind(audio) {
    if(this.bound.has(audio))return;
    this.bound.add(audio);
    const on=(name,handler)=>audio.addEventListener(name,()=>{if(audio===this.audio)handler();});
    on('playing',()=>{
      if(!this.intent||audio.paused||!this.track)return;
      this.clearTimers();this.waitingOnline=false;this.hasPlayed=true;this.stallStarted=0;this.swappedFrom=null;
      this.lastPosition=this.position();this.healthyPosition=this.lastPosition;
      this.setState('playing','Çalıyor');this.progress(true);this.maybePrepare();
    });
    on('play',()=>{if(this.intent && this.state!=='playing')this.setState('loading','Yükleniyor…');});
    on('pause',()=>{
      if(!audio.paused||!this.track||audio.ended)return;
      if(this.state==='playing'||(this.state==='buffering'&&!this.waitingOnline))this.pause();
    });
    on('waiting',()=>{
      if(!this.intent||audio.paused||this.waitingOnline)return;
      if(!this.stallStarted)this.stallStarted=Date.now();
      this.dropPrepared();
      if(this.track?.kind!=='local'&&!this.isOnline()){this.recover('Bağlantı kesildi.',2);return;}
      this.setState('buffering','Arabelleğe alınıyor…');this.watchStall();
    });
    on('stalled',()=>{
      if(this.intent && audio.readyState<3 && !this.waitingOnline){
        if(!this.stallStarted)this.stallStarted=Date.now();
        this.dropPrepared();this.setState('buffering','Bağlantı bekleniyor…');this.watchStall();
      }
    });
    on('progress',()=>{this.noteActivity();if(this.state==='playing')this.maybePrepare();});
    on('loadedmetadata',()=>{this.noteActivity();this.applyResume();this.progress(true);});
    on('loadeddata',()=>{this.noteActivity();this.applyResume();});
    on('canplay',()=>{this.noteActivity();this.applyResume();});
    on('durationchange',()=>this.progress(true));
    on('timeupdate',()=>{
      const position=this.position();
      if(position>this.lastPosition+0.08){
        this.lastActivity=Date.now();this.lastPosition=position;
        if(this.state==='buffering'&&!audio.paused&&this.intent&&audio.readyState>=3){
          this.clearTimers();this.hasPlayed=true;this.healthyPosition=position;this.stallStarted=0;
          this.setState('playing','Çalıyor');
        }
        if(this.state==='playing'&&position-this.healthyPosition>=25){
          this.retries=0;this.formatRetries=0;this.healthyPosition=position;
        }
      }
      this.progress();this.maybePrepare();
    });
    on('seeked',()=>{this.lastPosition=this.position();this.healthyPosition=this.lastPosition;this.progress(true);});
    on('error',()=>{
      if(!this.track||!audio.error||!this.intent)return;
      this.handleError(audio.error.code);
    });
    // Errors from a quiet standby never affect the audible player.
    audio.addEventListener('error',()=>{
      if(audio===this.audio||this.prepared?.element!==audio||!audio.error)return;
      this.preloadFailed=this.prepared.track.id;this.dropPrepared();
    });
    on('ended',()=>{
      if(!this.intent||!audio.ended)return;
      if(this.repeat===1){this.seek(0);this.intent=false;this.play();}
      else this.next(true);
    });
  }
  setState(state,message=''){
    if(state===this.state&&message===this.message&&this.reportedIntent===this.intent)return;
    this.state=state;this.message=message;this.reportedIntent=this.intent;this.onState(state,message);
  }
  clearTimers(){
    clearTimeout(this.retryTimer);clearTimeout(this.stallTimer);
    this.retryTimer=this.stallTimer=null;
  }
  position(){
    if(this.resumeAt>0)return this.resumeAt;
    if(this.audio.readyState===0)return this.lastPosition;
    return Number.isFinite(this.audio.currentTime)?Math.max(0,this.audio.currentTime):this.lastPosition;
  }
  sourceFor(track){
    if(track?.kind==='local'&&track.blob){const url=URL.createObjectURL(track.blob);return {source:url,objectUrl:url};}
    return {source:track?.url||'',objectUrl:''};
  }
  release(element,objectUrl=''){
    if(element){
      element.pause();element.removeAttribute('src');
      // Explicit load is needed when clearing an element, NOT after setting src.
      element.load();
    }
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  }
  dropPrepared(){
    const prepared=this.prepared;this.prepared=null;
    if(prepared)this.release(prepared.element,prepared.objectUrl);
  }
  bufferedEnd(audio=this.audio){
    try {
      const ranges=audio.buffered,position=audio.currentTime||0;
      for(let i=0;i<ranges.length;i++){
        if(ranges.start(i)<=position+0.25&&ranges.end(i)>=position)return ranges.end(i);
      }
    }catch{}
    return 0;
  }
  noteActivity(){
    const end=this.bufferedEnd(),ready=this.audio.readyState||0;
    if(end>this.lastBufferEnd+0.1||ready>this.lastReadyState){
      this.lastActivity=Date.now();this.lastBufferEnd=end;this.lastReadyState=ready;
    }else if(end===0&&ready===0&&this.audio.networkState===2){
      // Partial header transfer can emit progress before TimeRanges are available.
      this.lastActivity=Date.now();
    }
  }
  applyResume(){
    if(this.resumeAt<=0||!Number.isFinite(this.audio.duration))return;
    try{
      this.audio.currentTime=Math.min(this.resumeAt,Math.max(0,this.audio.duration-0.05));
      this.lastPosition=this.audio.currentTime;this.resumeAt=0;
    }catch{}
  }
  upcomingIndex(){
    if(!this.queue.length||this.repeat===1)return -1;
    if(this.shuffle&&this.queue.length>1){
      this.prepareShuffle(true);
      return this.shuffleRemaining.at(-1)??-1;
    }
    const next=this.index+1;
    return next<this.queue.length?next:this.repeat===2?0:-1;
  }
  maybePrepare(){
    if(!this.createStandby||!this.intent||this.state!=='playing'||this.audio.paused||!this.track||this.audio.readyState<3)return;
    const now=Date.now();
    if(now-this.lastPreloadCheck<1500)return;
    this.lastPreloadCheck=now;
    const next=this.upcomingIndex(),track=this.queue[next];
    if(!track||track.id===this.track.id||track.id===this.preloadFailed)return;
    if(this.prepared?.track===track)return;
    if(!this.allowPreload(track))return;
    // A network standby can only start when current playback already has headroom.
    if(track.kind!=='local'&&this.track.kind!=='local'){
      if(!this.isOnline())return;
      const end=this.bufferedEnd(),left=this.audio.duration-this.position();
      const fullyBuffered=Number.isFinite(left)&&left>0&&end>=this.audio.duration-0.3;
      if(end-this.position()<18&&!fullyBuffered)return;
    }
    if(track.kind!=='local'&&!this.isOnline())return;
    this.dropPrepared();
    try{
      const element=this.standby||(this.standby=this.createStandby());
      if(!element||element===this.audio)return;
      this.bind(element);
      const media=this.sourceFor(track);
      if(!media.source)return;
      this.prepared={track,element,...media};
      element.preload='auto';element.src=media.source;
    }catch{
      this.preloadFailed=track.id;this.dropPrepared();
    }
  }
  playList(queue,index=0,autoPlay=true,position=0){
    if(!queue[index])return;
    this.queue=[...queue];this.shuffleHistory=[];this.shuffleRemaining=[];
    this.select(index,autoPlay,position);
  }
  select(index,autoPlay=true,position=0){
    const track=this.queue[index];if(!track)return;
    this.clearTimers();this.generation++;this.pendingPlay=null;this.intent=false;this.waitingOnline=false;
    const old=this.audio,oldObjectUrl=this.objectUrl;
    this.track=track;this.index=index;this.retries=0;this.formatRetries=0;this.hasPlayed=false;
    this.lastPosition=Math.max(0,Number(position)||0);this.resumeAt=this.lastPosition;
    this.healthyPosition=this.lastPosition;this.lastPreloadCheck=0;this.preloadFailed=null;this.stallStarted=0;
    this.swappedFrom=null;
    this.setState('loading','Yükleniyor…');old.pause();
    const prepared=this.prepared;
    const canAdopt=autoPlay&&prepared?.track===track&&!prepared.element.error;
    if(canAdopt){
      this.prepared=null;this.audio=prepared.element;this.standby=old;
      this.swappedFrom=old;this.source=prepared.source;this.objectUrl=prepared.objectUrl;
      this.onAudioChange(this.audio);
      this.release(old,oldObjectUrl);
    }else{
      this.dropPrepared();
      let media;try{media=this.sourceFor(track);}catch{media={source:'',objectUrl:''};}
      this.source=media.source;this.objectUrl=media.objectUrl;
      old.preload=autoPlay?'auto':'metadata';
      if(this.source)old.src=this.source;
      else this.release(old);
      if(oldObjectUrl)URL.revokeObjectURL(oldObjectUrl);
    }
    if(!this.source){this.onTrack(track);this.setState('error','Ses kaynağı bulunamadı.');this.progress(true);return;}
    // play() starts the native request immediately; no redundant audio.load() abort.
    if(autoPlay)this.play();
    else this.setState('paused','Duraklatıldı');
    this.onTrack(track);this.onQueue(this.queue,this.index);this.progress(true);
  }
  async play(){
    if(!this.track||!this.source)return;
    if(this.intent&&(this.pendingPlay||this.retryTimer||this.waitingOnline||(!this.audio.paused&&this.state==='playing')))return;
    this.clearTimers();this.intent=true;
    if(this.audio.error){this.retries=0;this.formatRetries=0;return this.restart(this.position());}
    if(this.audio.ended)this.seek(0);
    return this.beginPlayback();
  }
  async beginPlayback(){
    if(!this.intent||!this.source)return;
    const audio=this.audio;
    if(this.track?.kind!=='local'&&!this.isOnline()&&audio.readyState<2){
      this.waitingOnline=true;this.pendingPlay=null;
      this.setState('buffering','İnternet bağlantısı bekleniyor…');return;
    }
    const generation=++this.generation;
    this.pendingPlay=generation;this.attemptStarted=Date.now();this.lastActivity=this.attemptStarted;this.stallStarted=0;
    this.lastBufferEnd=this.bufferedEnd();this.lastReadyState=audio.readyState||0;
    audio.preload='auto';
    this.setState('loading','Yükleniyor…');this.applyResume();this.watchStall();
    try{
      await audio.play();
      if(generation!==this.generation||!this.intent||audio!==this.audio)return;
      if(!audio.paused&&audio.readyState>=3){
        this.clearTimers();this.hasPlayed=true;this.swappedFrom=null;this.setState('playing','Çalıyor');
      }
    }catch(error){
      if(generation!==this.generation||!this.intent||audio!==this.audio)return;
      if(error?.name==='NotAllowedError'){
        if(this.swappedFrom){
          // A browser may allow automatic playback only on the original element.
          const original=this.swappedFrom;this.swappedFrom=null;
          this.audio=original;this.standby=audio;this.onAudioChange(original);
          this.release(audio);original.preload='auto';original.src=this.source;
          this.clearTimers();this.beginPlayback();
        }else{
          this.intent=false;this.clearTimers();this.setState('paused','Devam etmek için çal düğmesine dokun.');
        }
      }else if(error?.name==='AbortError')this.recover('Oynatma kesildi.',1);
      else if(error?.name==='NotSupportedError')this.handleError(audio.error?.code||4);
      else this.handleError(audio.error?.code||2);
    }finally{
      if(this.pendingPlay===generation)this.pendingPlay=null;
    }
  }
  pause(){
    this.intent=false;this.generation++;this.pendingPlay=null;this.waitingOnline=false;this.clearTimers();
    this.dropPrepared();this.audio.pause();if(this.track)this.setState('paused','Duraklatıldı');
    this.progress(true);
  }
  toggle(){
    if(this.intent)this.pause();
    else if(this.state==='error')this.retry();
    else this.play();
  }
  seek(position){
    const duration=this.audio.duration;
    if(!Number.isFinite(position)||!Number.isFinite(duration)||duration<=0)return;
    const next=Math.max(0,Math.min(position,duration));
    try{this.audio.currentTime=next;this.lastPosition=next;this.healthyPosition=next;this.resumeAt=0;}catch{}
    this.progress(true);
  }
  progress(force=false){
    const now=Date.now();
    if(!force&&now-this.lastProgressAt<250)return;
    this.lastProgressAt=now;this.onProgress(this.position(),this.audio.duration);
  }
  watchStall(){
    if(this.stallTimer||this.retryTimer||this.waitingOnline||!this.intent)return;
    const generation=this.generation;
    const interval=this.hasPlayed?this.stallMs:this.startupMs;
    this.stallTimer=setTimeout(()=>{
      this.stallTimer=null;
      if(!this.intent||generation!==this.generation||this.waitingOnline)return;
      if(this.state==='playing'&&!this.audio.paused&&this.audio.readyState>=3)return;
      const now=Date.now(),elapsed=now-(this.hasPlayed&&this.stallStarted?this.stallStarted:this.attemptStarted);
      if(now-this.lastActivity<interval&&elapsed<this.maxLoadMs){this.watchStall();return;}
      this.recover('Bağlantı zaman aşımına uğradı.',2);
    },interval);
  }
  handleError(code){
    if(!this.intent||this.retryTimer||this.waitingOnline)return;
    if(this.track?.kind!=='local'&&!this.isOnline()){this.recover('Bağlantı kesildi.',2);return;}
    if(code===1||code===2)this.recover(code===1?'Oynatma kesildi.':'Bağlantı kesildi.',code);
    else if(code===3||code===4){
      if(this.track?.kind!=='local'&&this.formatRetries<1){this.formatRetries++;this.recover('Ses kaynağı yeniden kontrol ediliyor.',code);}
      else this.fail(code===3?'Ses dosyası bozuk veya çözümlenemiyor.':'Ses biçimi desteklenmiyor veya bağlantı erişilemiyor.');
    }else this.recover('Ses dosyası açılamadı.',2);
  }
  fail(message){
    this.resumeAt=this.position()||this.lastPosition||0;
    this.intent=false;this.generation++;this.pendingPlay=null;this.waitingOnline=false;this.clearTimers();
    this.dropPrepared();this.audio.pause();this.setState('error',message+' Yeniden deneyebilirsin.');
  }
  recover(message,code){
    if(!this.intent||this.retryTimer||this.waitingOnline)return;
    this.clearTimers();this.dropPrepared();
    const position=this.position()||this.lastPosition||0;this.resumeAt=position;this.lastPosition=position;
    if(this.track?.kind==='local'&&(code===3||code===4||this.retries>=1)){this.fail(message);return;}
    if(this.track?.kind!=='local'&&!this.isOnline()){
      this.generation++;this.pendingPlay=null;this.waitingOnline=true;
      this.setState('buffering','İnternet bağlantısı bekleniyor…');this.audio.pause();return;
    }
    if(this.retries>=this.retryDelays.length){this.fail(message);return;}
    const attempt=++this.retries,generation=++this.generation;
    this.pendingPlay=null;this.setState('loading','Bağlantı yeniden deneniyor ('+attempt+'/'+this.retryDelays.length+')…');
    this.audio.pause();
    this.retryTimer=setTimeout(()=>{
      this.retryTimer=null;
      if(!this.intent||generation!==this.generation)return;
      if(this.track?.kind!=='local'&&!this.isOnline()){
        this.waitingOnline=true;this.retries--;this.setState('buffering','İnternet bağlantısı bekleniyor…');return;
      }
      this.restart(this.resumeAt);
    },this.retryDelays[attempt-1]);
  }
  restart(position){
    if(!this.intent||!this.source)return;
    this.clearTimers();this.waitingOnline=false;this.pendingPlay=null;this.generation++;this.hasPlayed=false;
    this.resumeAt=Math.max(0,position||0);this.lastPosition=this.resumeAt;
    // A catalog refresh may already contain a newer authorized URL for this record.
    const current=this.resolveTrack(this.track);
    if(current?.id===this.track.id&&current.kind==='remote'&&current.url&&current.url!==this.source){
      this.track=current;this.queue[this.index]=current;this.source=current.url;
    }
    this.audio.preload='auto';
    if(this.audio.src===this.source)this.audio.load();else this.audio.src=this.source;
    return this.beginPlayback();
  }
  retry(){
    if(!this.track||!this.source)return;
    this.retries=0;this.formatRetries=0;this.intent=true;this.restart(this.position());
  }
  setShuffle(enabled){
    this.shuffle=enabled;this.shuffleHistory=[];this.shuffleRemaining=[];this.dropPrepared();this.lastPreloadCheck=0;this.maybePrepare();
  }
  setRepeat(mode){
    this.repeat=[0,1,2].includes(mode)?mode:0;this.dropPrepared();this.lastPreloadCheck=0;this.maybePrepare();
  }
  prepareShuffle(natural){
    if(!this.shuffleRemaining.length&&(this.shuffleHistory.length===0||this.repeat===2||!natural)){
      this.shuffleRemaining=this.queue.map((_,i)=>i).filter(i=>i!==this.index);
      for(let i=this.shuffleRemaining.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));[this.shuffleRemaining[i],this.shuffleRemaining[j]]=[this.shuffleRemaining[j],this.shuffleRemaining[i]];
      }
    }
  }
  next(natural=false){
    if(!this.queue.length)return;
    let next=this.index+1;
    if(this.shuffle&&this.queue.length>1){
      this.prepareShuffle(natural);
      if(this.shuffleRemaining.length){this.shuffleHistory.push(this.index);next=this.shuffleRemaining.pop();}
      else next=this.queue.length;
    }
    if(next>=this.queue.length){
      if(natural&&this.repeat!==2){
        this.intent=false;this.generation++;this.pendingPlay=null;this.clearTimers();this.dropPrepared();this.setState('ended','Sıranın sonu');this.progress(true);return;
      }
      next=0;
    }
    if(next===this.index&&this.source){this.seek(0);this.intent=false;this.play();return;}
    this.select(next,true);
  }
  prev(){
    if(!this.track)return;
    if(this.position()>3){this.seek(0);return;}
    if(this.shuffle&&this.shuffleHistory.length){
      const previous=this.shuffleHistory.pop();this.shuffleRemaining.push(this.index);this.select(previous,true);return;
    }
    if(this.queue.length===1){this.seek(0);return;}
    this.select((this.index-1+this.queue.length)%this.queue.length,true);
  }
  dispose(){
    this.pause();this.release(this.audio,this.objectUrl);this.objectUrl='';
    globalThis.removeEventListener?.('online',this.online);
  }
}
