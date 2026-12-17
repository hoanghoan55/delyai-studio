import { localURL, normalizeLocalMediaPath, dimensions, drawSurface } from './studio-media-utils.js';
function waitMedia(video,event,signal,action) {
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);video.removeEventListener(event,done);video.removeEventListener('error',error);signal.removeEventListener('abort',abort);};
    const done=()=>{cleanup();resolve();}, error=()=>{cleanup();reject(new Error('Video decode/seek failed: '+(video.error?.message || event)));}, abort=()=>{cleanup();reject(new Error('Video disposed'));};
    const timer=setTimeout(()=>{cleanup();reject(new Error('Video '+event+' timed out'));},event==='loadeddata'?180000:30000);
    video.addEventListener(event,done,{once:true});video.addEventListener('error',error,{once:true});signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();else try{action?.();}catch(e){cleanup();reject(e);}
  });
}
export class VideoLayers {
  constructor(studio) { this.studio=studio;this.layers=new Map();this.collecting=false;this.liveMode=false;this.liveUsed=new Set();this.prevLiveUsed=new Set();this.abort=new AbortController(); }
  _snapshotLastFrame(layer, source) {
    if(!layer||!source)return;
    const w=layer.width||source.videoWidth||source.width||0;
    const h=layer.height||source.videoHeight||source.height||0;
    if(!(w>0&&h>0))return;
    try{
      if(!layer.lastFrameCanvas)layer.lastFrameCanvas=document.createElement('canvas');
      const lc=layer.lastFrameCanvas;
      if(lc.width!==w)lc.width=w;
      if(lc.height!==h)lc.height=h;
      lc.getContext('2d').drawImage(source,0,0,w,h);
      layer.lastSnapshotAt=typeof performance!=='undefined'?performance.now():Date.now();
    }catch{}
  }
  register(key,file) {
    if(this.layers.has(key))throw new Error('Duplicate video key: '+key);
    const rawInput=file&&typeof file==='object'&&typeof file.file==='string'?file.file:String(file||'').trim();
    const cleanFile=normalizeLocalMediaPath(rawInput,this.studio.opts.assetBase);
    localURL(this.studio.opts.assetBase,cleanFile);
    const video=document.createElement('video');
    const project=/^\/projects\/([a-zA-Z0-9_-]+)$/.exec(this.studio.opts.assetBase)?.[1];
    const buildUrls=(targetFile)=>{
      const source=localURL(this.studio.opts.assetBase,targetFile);
      const normTarget=normalizeLocalMediaPath(targetFile,this.studio.opts.assetBase);
      const proxy=project?'/media-video/'+project+'/'+normTarget.split('/').map(encodeURIComponent).join('/'):null;
      const url=!video.canPlayType('video/mp4; codecs="avc1.42E01E"')&&!/\.webm$/i.test(normTarget)&&proxy?proxy:source;
      return {proxy,url};
    };
    video.muted=true;video.preload='auto';video.playsInline=true;
    const layer={key,file:cleanFile,video,cache:new Map(),pool:[],requests:new Map(),duration:0,width:0,height:0,fallbackCanvas:null,lastFrameCanvas:null,lastSnapshotAt:0,lastSeekDoneAt:0,failed:false,error:null,liveSeeking:false,liveSeekTimer:null};this.layers.set(key,layer);
    const loadPath=async(targetFile)=>{
      const {proxy,url}=buildUrls(targetFile);
      try{await waitMedia(video,'loadeddata',this.abort.signal,()=>{video.src=url;video.load();});}
      catch(e){if(url===proxy||!proxy||this.abort.signal.aborted)throw e;await waitMedia(video,'loadeddata',this.abort.signal,()=>{video.src=proxy;video.load();});}
    };
    const job=(async()=>{
      try{
        try{await loadPath(cleanFile);}
        catch(firstErr){
          if(this.abort.signal.aborted)throw firstErr;
          const mapped=await this.studio.resolveAssetFallback?.(rawInput,'video');
          if(mapped&&mapped!==cleanFile){
            await loadPath(mapped);
            layer.file=mapped;
          }else{
            throw firstErr;
          }
        }
        dimensions(video.videoWidth,video.videoHeight);
        if(!(Number.isFinite(video.duration)&&video.duration>0))throw new Error('Video requires finite duration: '+key);
        Object.assign(layer,{duration:video.duration,width:video.videoWidth,height:video.videoHeight});
        if(this.liveMode&&video.readyState>=2)this._snapshotLastFrame(layer,video);
      }catch(err){
        if(this.abort.signal.aborted)throw err;
        console.warn('[Studio] Missing project video, using fallback surface: '+cleanFile);
        const reason=String(err?.message||'Không tải được video');
        this.studio.recordMissingMedia?.({key,file:cleanFile,kind:'video',reason});
        const fc=document.createElement('canvas');fc.width=960;fc.height=540;
        const fctx=fc.getContext('2d');
        fctx.fillStyle='#0f172a';fctx.fillRect(0,0,960,540);
        fctx.fillStyle='#1e293b';fctx.fillRect(40,36,880,468);
        fctx.fillStyle='#38bdf8';fctx.fillRect(80,110,320,8);
        Object.assign(layer,{duration:6,width:960,height:540,fallbackCanvas:fc,failed:true,error:reason});
      }
    })();job.catch(()=>{});this.studio.jobs.push(job);
  }
  sourceTime(layer,o) {
    const t=o.t,begin=o.in ?? 0,end=o.out ?? layer.duration,rate=o.rate ?? 1;
    if(![t,begin,end,rate].every(Number.isFinite)||begin<0||begin>=layer.duration||end<=begin||rate<0||rate>16)throw new Error('Invalid video t/in/out/rate');
    let safeEnd=end;
    if(end>layer.duration){
      safeEnd=layer.duration;
      if(!layer.clampedOutWarned){layer.clampedOutWarned=true;console.warn('[Studio] Clamped video out ('+end+') to duration ('+layer.duration+') for '+layer.key);}
    }
    const elapsed=Math.max(0,t)*rate, span=Math.max(1e-4,safeEnd-begin);
    return Math.min(safeEnd-1e-6,begin+(o.loop ? elapsed%span : Math.min(elapsed,span-1e-6)));
  }
  setLiveMode(on) {
    this.liveMode=!!on;
    this.liveUsed.clear();
    this.prevLiveUsed.clear();
    if(!this.liveMode){
      for(const r of this.layers.values()){
        if(r.liveSeekTimer){clearTimeout(r.liveSeekTimer);r.liveSeekTimer=null;}
        r.liveSeeking=false;
        if(!r.video.paused)r.video.pause();
      }
    }
  }
  beginLiveFrame() { this.liveUsed.clear(); }
  endLiveFrame() {
    for(const [k,r] of this.layers.entries()){
      if(r.fallbackCanvas)continue;
      if(!this.liveUsed.has(k)&&!r.video.paused)r.video.pause();
    }
    this.prevLiveUsed=new Set(this.liveUsed);
  }
  begin() { this.collecting=true;for(const r of this.layers.values())r.requests.clear(); }
  end() { this.collecting=false; }
  draw(key,o) {
    const r=this.layers.get(key);if(!r?.duration)throw new Error('Video not prepared: '+key);
    const t=this.sourceTime(r,o), stamp=t.toFixed(6);
    if(this.collecting){r.requests.set(stamp,t);if(r.requests.size>4)throw new Error('At most four timestamps per video per frame');}
    this.studio.used('video');
    if(r.fallbackCanvas){drawSurface(this.studio.R,r.fallbackCanvas,{...o,fit:o.fit??'contain'});return;}
    if(this.liveMode&&!this.collecting){
      const isFirstDrawInFrame=!this.liveUsed.has(key);
      const justEnteredClip=isFirstDrawInFrame&&!this.prevLiveUsed.has(key);
      this.liveUsed.add(key);
      const video=r.video;
      const now=typeof performance!=='undefined'?performance.now():Date.now();
      if(isFirstDrawInFrame){
        const rawRate=o.rate==null?1:Number(o.rate);
        const rate=Math.max(0.25,Math.min(4,rawRate||1));
        const end=Math.min(r.duration,Number.isFinite(o.out)?o.out:r.duration);
        const pausedClip=rawRate<=0.01||(!o.loop&&t>=end-0.04);
        const curT=Number(video.currentTime)||0;
        const signedDrift=t-curT;
        const drift=Math.abs(signedDrift);
        const sinceLastSeek=now-(r.lastSeekDoneAt||0);
        const needHardSeek=pausedClip
          ? (drift>0.08&&sinceLastSeek>220)
          : ((justEnteredClip&&drift>0.12)||(drift>0.85&&sinceLastSeek>650));

        if(needHardSeek&&!r.liveSeeking){
          if(video.readyState>=2&&!video.seeking&&video.videoWidth>0){
            this._snapshotLastFrame(r,video);
          }
          r.liveSeeking=true;
          const seekLead=pausedClip?0:0.045*rate;
          const seekTarget=Math.min(r.duration-1e-6,Math.max(0,t+seekLead));
          const done=()=>{
            r.liveSeeking=false;
            r.lastSeekDoneAt=typeof performance!=='undefined'?performance.now():Date.now();
            if(r.liveSeekTimer){clearTimeout(r.liveSeekTimer);r.liveSeekTimer=null;}
            video.removeEventListener('seeked',done);
            video.removeEventListener('error',done);
            if(!pausedClip&&this.liveMode&&this.liveUsed.has(key)&&video.paused){
              video.play?.()?.catch?.(()=>{});
            }
          };
          if(r.liveSeekTimer)clearTimeout(r.liveSeekTimer);
          r.liveSeekTimer=setTimeout(done,800);
          video.addEventListener('seeked',done,{once:true});
          video.addEventListener('error',done,{once:true});
          try{video.currentTime=seekTarget;}catch{done();}
        }else if(!pausedClip&&!r.liveSeeking){
          // Smooth PLL playbackRate sync: nudge playback speed ±22% to eliminate drift without seeking/flushing decoder
          const pllFactor=drift>0.045?Math.max(0.78,Math.min(1.24,1+signedDrift*0.72)):1;
          const targetRate=Math.max(0.25,Math.min(4,rate*pllFactor));
          if(Math.abs((video.playbackRate||1)-targetRate)>0.025){
            try{video.playbackRate=targetRate;}catch{}
          }
        }

        if(pausedClip){
          if(!video.paused)video.pause();
        }else if(video.paused&&!r.liveSeeking){
          video.play?.()?.catch?.(()=>{});
        }
      }

      if(video.readyState>=2&&!video.seeking&&!r.liveSeeking&&video.videoWidth>0&&video.videoHeight>0){
        drawSurface(this.studio.R,video,{...o,fit:o.fit??'contain'});
        if(isFirstDrawInFrame&&now-(r.lastSnapshotAt||0)>110){
          this._snapshotLastFrame(r,video);
        }
        return;
      }
      const holdFrame=r.lastFrameCanvas||r.cache.get(stamp)||(video.readyState>=2&&video.videoWidth>0?video:null)||r.cache.values().next().value;
      if(holdFrame)drawSurface(this.studio.R,holdFrame,{...o,fit:o.fit??'contain'});
      return;
    }
    const image=r.cache.get(stamp);
    if(!image){if(this.collecting)return;throw new Error('Video frame not prepared: use await player.drawFrame(t)');}
    drawSurface(this.studio.R,image,{...o,fit:o.fit??'contain'});
  }
  async prepareFrame() {
    for(const r of this.layers.values()){
      if(r.fallbackCanvas)continue;
      const ordered=[...r.requests.entries()].sort((a,b)=>a[1]-b[1]);
      for(const [key,t] of ordered){
        if(r.cache.has(key))continue;
        const video=r.video, target=Math.min(r.duration-1e-6,t+1e-7);
        if(Math.abs(video.currentTime-target)>1e-8)await waitMedia(video,'seeked',this.abort.signal,()=>{video.currentTime=target;});
        if(video.readyState<2)await waitMedia(video,'loadeddata',this.abort.signal);
        if(this.abort.signal.aborted)throw new Error('Video disposed');
        // Reuse evicted or pooled offscreen canvases (max 4 per layer) to avoid per-frame DOM/VRAM churn.
        let canvas=null;
        if(r.cache.size>=4){
          const old=[...r.cache.keys()].find(k=>!r.requests.has(k));
          if(old!==undefined){canvas=r.cache.get(old);r.cache.delete(old);}
        }
        if(!canvas)canvas=r.pool.pop()||document.createElement('canvas');
        if(canvas.width!==r.width)canvas.width=r.width;
        if(canvas.height!==r.height)canvas.height=r.height;
        canvas.getContext('2d').drawImage(video,0,0);
        r.cache.set(key,canvas);
        if(this.liveMode)this._snapshotLastFrame(r,canvas);
      }
    }
  }
  dispose() {
    this.abort.abort();this.liveMode=false;this.liveUsed.clear();this.prevLiveUsed.clear();
    for(const r of this.layers.values()){
      if(r.liveSeekTimer){clearTimeout(r.liveSeekTimer);r.liveSeekTimer=null;}
      r.video.pause();r.video.removeAttribute('src');r.video.load();
      if(r.lastFrameCanvas)r.lastFrameCanvas.width=r.lastFrameCanvas.height=0;
      for(const c of r.cache.values())c.width=c.height=0;
      for(const c of r.pool)c.width=c.height=0;
      r.cache.clear();r.pool.length=0;r.requests.clear();
    }
    this.layers.clear();
  }
}
