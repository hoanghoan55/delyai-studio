import { recordVisualDiagnostics } from './visual-diagnostics.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=p=>Math.max(0,Math.min(1,p));
const color=(s,d)=>/^#[\da-f]{3,8}$/i.test(s||'')?s:d;
const BODY_FONT=58;
const UI_TYPE_ALIASES={browser:'browser',web:'browser',website:'browser',page:'browser',landing:'browser',url:'browser',app:'app',dashboard:'app',workspace:'app',window:'app',panel:'app',card:'app',chat:'app',code:'code',editor:'code',ide:'code',json:'code',snippet:'code',terminal:'terminal',cli:'terminal',shell:'terminal',console:'terminal',bash:'terminal',cmd:'terminal'};
export function createUIKit(V, theme) {
  const frames=new Map();
  function ui(key,rawSpec={}) {
    if(frames.has(key)&&!V.hotReloading)throw new Error('Duplicate UI key: '+key);
    const sObj=(rawSpec&&typeof rawSpec==='object')?rawSpec:{};
    const rawType=String(sObj.type||'').trim().toLowerCase();
    const inferredType=UI_TYPE_ALIASES[rawType]||(sObj.lines?'code':(sObj.url||/browser|web|site/i.test(String(key))?'browser':'app'));
    const normLines=Array.isArray(sObj.lines)?sObj.lines.slice(0,12):(typeof sObj.lines==='string'?sObj.lines.split(/\r?\n/).slice(0,12):undefined);
    const normSections=Array.isArray(sObj.sections)?sObj.sections.slice(0,4).map(sec=>typeof sec==='string'?{heading:sec,body:''}:{heading:sec?.heading??sec?.title??'',body:sec?.body??sec?.text??''}):undefined;
    const spec={...sObj,type:inferredType,...(normLines!==undefined?{lines:normLines}:{}),...(normSections!==undefined?{sections:normSections}:{})};
    if(!['browser','app','code','terminal'].includes(spec.type))throw new Error('UI type must be browser/app/code/terminal');
    if(spec.lines&&(!Array.isArray(spec.lines)||spec.lines.length>12))throw new Error('UI accepts at most 12 lines; split the shot');
    if(spec.sections&&(!Array.isArray(spec.sections)||spec.sections.length>4))throw new Error('UI accepts at most 4 sections');
    const c=theme(spec),ink=color(c.ink,'#172133'),paper=color(c.paper,'#f2f0e8'),accent=color(c.accent,'#297c77'),muted=color(c.muted,ink);
    const views={};
    for(const [shape,width,maxHeight] of [['wide',1920,1080],['tall',1080,1920],['square',1080,1080]]) {
      const height=Math.min(maxHeight,['code','terminal'].includes(spec.type)?76+128+72+(spec.lines||[]).length*86+(spec.result?220:0):shape==='tall'?1320:maxHeight);
      const pad=64,header=76,lineH=86,content={x:pad,y:header+pad,w:width-pad*2,h:height-header-pad*2};
      const lines=(spec.lines||[]).map(String),sections=spec.sections||[];
      let body='';
      if(spec.type==='code'||spec.type==='terminal') body=`<div class="file">${esc(spec.type==='code'?'SOURCE · EXAMPLE':'COMMAND · EXAMPLE')}</div><div class="lines">${lines.map((l,i)=>`<div class="line"><span class="number">${String(i+1).padStart(2,'0')}</span><span>${esc(l)}</span></div>`).join('')}</div>${spec.result?`<div class="result">${esc(spec.result)}</div>`:''}`;
      else if(spec.type==='browser') body=`<div class="eyebrow">${esc(spec.subtitle||'OVERVIEW')}</div><h1>${esc(spec.heading||spec.title)}</h1><p>${esc(spec.body||'')}</p><div class="rule"></div><div class="detail">${esc(spec.detail||'')}</div>`;
      else body=`<div class="eyebrow">${esc(spec.subtitle||'WORKSPACE')}</div><h1>${esc(spec.heading||spec.title)}</h1><div class="sections">${sections.map((s,i)=>`<section><span class="step">${String(i+1).padStart(2,'0')}</span><h2>${esc(s.heading)}</h2><p>${esc(s.body)}</p></section>`).join('')}</div>`;
      const html=`<main><header><span class="dots"><i class="d1"></i><i class="d2"></i><i class="d3"></i></span><span class="title">${esc(spec.title||'')}</span>${spec.type==='browser'&&spec.url?`<span class="address">${esc(spec.url)}</span>`:''}</header><article>${body}</article></main>`;
      const css=`main{width:${width}px;height:${height}px;background:${paper};color:${ink};border:2px solid ${ink};border-radius:26px;overflow:hidden;font-family:inherit;box-sizing:border-box}header{height:${header}px;border-bottom:1px solid ${ink};display:flex;align-items:center;padding:0 40px;gap:24px;font-size:28px}.dots{display:flex;gap:12px;align-items:center}.dots i{width:18px;height:18px;border-radius:99px;display:inline-block}.d1{background:#ff5f56}.d2{background:#ffbd2e}.d3{background:#27c93f}.title{font-weight:700;letter-spacing:-.01em}.address{margin-left:auto;font-size:24px;max-width:58%;overflow:hidden;white-space:nowrap;padding:8px 22px;border-radius:99px;border:1px solid ${ink};opacity:.85}article{padding:${pad}px}.eyebrow,.file{display:inline-block;font-size:26px;font-weight:700;letter-spacing:2.5px;color:${accent};margin-bottom:28px;padding:6px 18px;border-radius:99px;border:1px solid ${accent}}h1{font-size:${shape==='wide'?96:78}px;line-height:1.12;margin:0 0 32px;font-weight:800;letter-spacing:-.02em;overflow-wrap:anywhere}p{font-size:${BODY_FONT}px;line-height:1.45;margin:0;overflow-wrap:anywhere}.rule{height:4px;width:140px;background:${accent};border-radius:4px;margin:44px 0}.detail{font-size:42px;line-height:1.5;color:${muted}}.line{height:${lineH}px;font-size:${BODY_FONT}px;line-height:${lineH}px;display:flex;gap:28px;white-space:pre;align-items:center}.number{font-size:30px;min-width:44px;opacity:.42;font-family:ui-monospace,monospace}.result{margin-top:36px;border-left:6px solid ${accent};padding:22px 28px;border-radius:0 16px 16px 0;font-size:42px;line-height:1.4}.sections{display:grid;grid-template-columns:${shape==='wide'?'1fr 1fr':'1fr'};gap:28px}section{border:1.5px solid ${ink};border-radius:20px;padding:28px}.step{display:inline-block;font-size:26px;font-weight:700;color:${accent};padding:4px 14px;border-radius:99px;border:1px solid ${accent}}h2{font-size:44px;margin:16px 0 12px;font-weight:750}section p{font-size:46px;opacity:.88}`;
      const id='ui:'+key+':'+shape;V.html(id,{html,css,width,height});
      views[shape]={id,width,height,content,lineH,lines,sections};
    }
    frames.set(key,{spec,views});
  }
  function drawUI(key,o={}) {
    const entry=frames.get(key);if(!entry)throw new Error('Unknown UI frame: '+key);
    const R=V.R,c=R.ctx,x=o.x??0,y=o.y??0,w=o.w??R.W,h=o.h??R.H,p=clamp(o.progress??1);
    if(![x,y,w,h,p].every(Number.isFinite)||w<=0||h<=0)throw new Error('Invalid UI bounds/progress');
    const gap=Math.min(w,h)*.025,rail=o.callout?Math.min(h*.14,Math.min(w,h)*.15):0;
    const box={x,y:y+(o.callout?.side==='top'?rail+gap:0),w,h:h-(rail?rail+gap:0)};
    const ratio=box.w/box.h,view=entry.views[ratio>1.6?'wide':ratio<.8?'tall':'square'];
    const scale=Math.min(box.w/view.width,box.h/view.height),ox=box.x+(box.w-view.width*scale)/2,oy=box.y+(box.h-view.height*scale)/2+(1-p)*Math.min(w,h)*.025;
    const map=r=>({x:ox+r.x*scale,y:oy+r.y*scale,w:r.w*scale,h:r.h*scale});
    const contentRect=map(view.content),diagnostics=[];let focusRect=null,calloutRect=null;
    V.drawHTML(view.id,{x:ox,y:oy,w:view.width*scale,h:view.height*scale,alpha:p,fit:'contain'});V.used('kit:ui');
    const alpha=c.globalAlpha*p;
    c.save();try {
      c.globalAlpha=alpha;const themeColor=theme(entry.spec);
      if(o.focus&&view.lines.length) {
        const index=o.focus.line;
        if(!Number.isInteger(index)||index<0||index>=view.lines.length)throw new Error('UI focus line outside snippet');
        focusRect=map({x:view.content.x-14,y:view.content.y+60+index*view.lineH,w:view.content.w+28,h:view.lineH});
        c.strokeStyle=themeColor.accent;c.lineWidth=Math.max(1,4*scale);c.globalAlpha*=clamp(o.focus.progress??1);
        c.strokeRect(focusRect.x,focusRect.y,focusRect.w,focusRect.h);c.globalAlpha=alpha;
      }
      const mainFont=BODY_FONT*scale,minFont=28*Math.min(R.W,R.H)/1080;
      if(mainFont<minFont)diagnostics.push({code:'visual-small-text',key,rect:contentRect,message:'UI text is too small in this viewport; enlarge the panel or split content.'});
      if(view.lines.some(l=>l.length*29>view.content.w)||view.lines.length*view.lineH+60+(entry.spec.result?180:0)>view.content.h)
        diagnostics.push({code:'ui-content-overflow',key,rect:contentRect,message:'Snippet exceeds the readable region; split into shorter states.'});
      if(o.callout&&rail>0) {
        calloutRect={x,y:o.callout.side==='top'?y:y+h-rail,w,h:rail};
        const font=Math.min(rail*.48,Math.min(R.W,R.H)*.035);
        const text=String(o.callout.text||'');c.font=`600 ${font}px "${V.projectData?.font||'sans-serif'}"`;
        if(c.measureText(text).width>w)diagnostics.push({code:'ui-content-overflow',key,rect:calloutRect,message:'Callout is too long; shorten the annotation.'});
        else R.txt(text,x+w/2,calloutRect.y+rail/2,font,themeColor.ink,alpha,600,'center');
      }
    } finally {c.restore();}
    recordVisualDiagnostics(V,diagnostics);return {contentRect,focusRect,calloutRect,diagnostics};
  }
  return {ui,drawUI};
}
