import { localURL, dimensions, drawSurface } from './studio-media-utils.js';
function validateLottie(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Lottie data must be an object');
  dimensions(data.w, data.h);
  if (!(data.fr > 0 && data.fr <= 120 && data.op > data.ip && (data.op - data.ip) / data.fr <= 600 && Array.isArray(data.layers))) throw new Error('Invalid Lottie timing/layers');
  if (data.assets?.some(a => a.p || a.u) || data.fonts?.list?.some(f => f.fPath)) throw new Error('Lottie requires self-contained vectors; external images/fonts are unsupported');
  const scan = x => { if (!x || typeof x !== 'object') return; for (const [k, v] of Object.entries(x)) { if (k === 'x' && typeof v === 'string') throw new Error('Lottie expressions are unsupported'); scan(v); } };
  scan(data);
  return data;
}
export class LottieLayers {
  constructor(studio,lottie) { this.studio=studio;this.lottie=lottie;this.layers=new Map();this.abort=new AbortController(); }
  register(key,source) {
    if(this.layers.has(key))throw new Error('Duplicate Lottie key: '+key);
    // Inline animations validate synchronously so a bad spec fails at authoring time, not mid-render.
    if(typeof source!=='string')validateLottie(source);
    const resource={animation:null,canvas:null,error:null};this.layers.set(key,resource);
    const job=(async()=>{
      let data;
      if(typeof source==='string'){const r=await fetch(localURL(this.studio.opts.assetBase,source),{signal:this.abort.signal});if(!r.ok)throw new Error('Missing Lottie asset: '+source);data=await r.json();}
      else data=JSON.parse(JSON.stringify(source));
      validateLottie(data);
      if(this.abort.signal.aborted)throw new Error('Lottie disposed');
      const canvas=document.createElement('canvas');canvas.width=data.w;canvas.height=data.h;resource.canvas=canvas;
      const animation=this.lottie.loadAnimation({renderer:'canvas',autoplay:false,loop:false,animationData:data,rendererSettings:{context:canvas.getContext('2d'),clearCanvas:true}});
      resource.animation=animation;
      animation.addEventListener('renderFrameError',e=>{resource.error=new Error('Lottie frame render failed: '+(e.nativeError?.message||e.message||key));});
      await new Promise((resolve,reject)=>{
        const cleanup=()=>{clearTimeout(timer);animation.removeEventListener('DOMLoaded',ready);animation.removeEventListener('data_failed',failed);this.abort.signal.removeEventListener('abort',failed);};
        const ready=()=>{cleanup();resolve();},failed=()=>{cleanup();reject(new Error('Lottie load failed/disposed: '+key));};
        const timer=setTimeout(failed,15000);animation.addEventListener('DOMLoaded',ready);animation.addEventListener('data_failed',failed);this.abort.signal.addEventListener('abort',failed,{once:true});if(animation.isLoaded)ready();
      });
      animation.setSubframe(true);animation.pause();Object.assign(resource,{fps:data.fr,frames:data.op-data.ip});
    })();job.catch(e=>{resource.error=e;});this.studio.jobs.push(job);
  }
  draw(key,o) {
    const r=this.layers.get(key);if(!r)throw new Error('Lottie not prepared: '+key);
    if(r.error)throw r.error;
    if(!r.fps)throw new Error('Lottie not prepared: '+key);
    if(!Number.isFinite(o.t))throw new Error('Lottie t must be finite scene-local seconds');
    const frame=Math.max(0,o.t)*r.fps;
    r.animation.goToAndStop(o.loop?frame%r.frames:Math.min(frame,r.frames-1e-4),true);
    if(r.error)throw r.error;
    drawSurface(this.studio.R,r.canvas,o);this.studio.used('lottie');
  }
  dispose(){this.abort.abort();for(const r of this.layers.values()){r.animation?.destroy();if(r.canvas)r.canvas.width=r.canvas.height=0;}this.layers.clear();}
}
