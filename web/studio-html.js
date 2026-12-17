import { localURL, normalizeLocalMediaPath, dimensions, base64, imageFromURL, drawSurface } from './studio-media-utils.js';
const TAGS = new Set('div span main section article header footer aside nav h1 h2 h3 h4 h5 h6 p strong em b i small br hr ul ol li pre code blockquote table thead tbody tfoot tr th td img label figure figcaption'.split(' '));
function checkCSS(css) {
  if (typeof css !== 'string' || css.length > 100000 || /\\|@import|@font-face|url\s*\(|(?:animation|transition)\s*(?:-[\w-]+)?\s*:/i.test(css))
    throw new Error('HTML CSS must be self-contained and static; use t/GSAP for animation');
}
export class HTMLLayers {
  constructor(studio) { this.studio = studio; this.layers = new Map(); this.fonts = new Map(); this.disposed = false; this.abort = new AbortController(); }
  register(key, { html, css = '', width = 960, height = 540, font } = {}) {
    if (this.layers.has(key)) {
      if (this.studio?.hotReloading) return;
      throw new Error('Duplicate HTML key: ' + key);
    }
    dimensions(width,height); checkCSS(css);
    if (typeof html !== 'string' || html.length > 250000) throw new Error('Invalid HTML markup');
    const doc = new DOMParser().parseFromString(html,'text/html');
    if (doc.head.children.length) throw new Error('HTML styles belong in the css option');
    for (const el of doc.body.querySelectorAll('*')) {
      if (!TAGS.has(el.localName)) throw new Error('Unsupported HTML element: ' + el.localName);
      for (const a of [...el.attributes]) {
        if (!['class','id','style','title','alt','src','colspan','rowspan'].includes(a.name)) throw new Error('Unsupported HTML attribute: ' + a.name);
        if (a.name === 'style') checkCSS(a.value);
        if (a.name === 'src' && el.localName !== 'img') throw new Error('Only local HTML images may have src');
      }
    }
    const layer = { image:null, width,height }; this.layers.set(key,layer);
    const job = this.prepare(layer,doc,css,font || this.studio.projectData?.font || 'sans-serif');
    job.catch(()=>{}); this.studio.jobs.push(job);
  }
  async fontCSS(font) {
    if (!this.fonts.has(font)) this.fonts.set(font,(async()=>{
      const root=this.studio.opts.fontsBase || '/assets/fonts';
      const response=await fetch(root+'/fonts.json',{signal:this.abort.signal});
      if (!response.ok) return '';
      const entry=(await response.json())[font]; if (!entry) return '';
      const r=await fetch(localURL(root,entry.file),{signal:this.abort.signal}); if (!r.ok) throw new Error('HTML font missing: '+font);
      const data=base64(new Uint8Array(await r.arrayBuffer()));
      return `@font-face{font-family:${JSON.stringify(font)};src:url(data:font/woff2;base64,${data});font-weight:${entry.weight || '100 900'};}`;
    })());
    return this.fonts.get(font);
  }
  async prepare(layer,doc,css,font) {
    for (const img of doc.body.querySelectorAll('img')) {
      const rawAttr=String(img.getAttribute('src') || '').trim();
      if (!rawAttr) throw new Error('Media path must be a relative file inside this project');
      if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(rawAttr)) continue;
      let targetFile=normalizeLocalMediaPath(rawAttr,this.studio.opts.assetBase);
      let url=localURL(this.studio.opts.assetBase,targetFile);
      let r=await fetch(url,{signal:this.abort.signal});
      if (!r.ok && this.studio.resolveAssetFallback) {
        const mapped=await this.studio.resolveAssetFallback(rawAttr,'image');
        if (mapped && mapped !== targetFile) {
          targetFile=mapped;
          url=localURL(this.studio.opts.assetBase,targetFile);
          r=await fetch(url,{signal:this.abort.signal});
        }
      }
      if (!r.ok) throw new Error('HTML image missing: '+rawAttr);
      const type=(r.headers.get('content-type') || '').split(';')[0];
      if (!['image/png','image/jpeg','image/webp','image/gif'].includes(type)) throw new Error('HTML images require PNG/JPEG/WebP/GIF');
      img.setAttribute('src',`data:${type};base64,${base64(new Uint8Array(await r.arrayBuffer()))}`);
    }
    const fonts=await this.fontCSS(font), xml=new XMLSerializer();
    const root=doc.createElement('div');root.setAttribute('xmlns','http://www.w3.org/1999/xhtml');
    root.setAttribute('style',`width:${layer.width}px;height:${layer.height}px;overflow:hidden`);
    const style=doc.createElement('style');style.textContent=fonts+`*{box-sizing:border-box}body{margin:0}div,main,section{min-width:0} :root{font-family:${JSON.stringify(font)},sans-serif} `+css;
    root.append(style,...doc.body.childNodes);
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${layer.width}" height="${layer.height}"><foreignObject width="100%" height="100%">${xml.serializeToString(root)}</foreignObject></svg>`;
    const image=await imageFromURL('data:image/svg+xml;base64,'+base64(new TextEncoder().encode(svg)));
    if (!this.disposed) layer.image=image;
  }
  draw(key,o) { const layer=this.layers.get(key);if (!layer?.image) throw new Error('HTML not prepared: '+key);drawSurface(this.studio.R,layer.image,o);this.studio.used('html'); }
  dispose() { this.disposed=true;this.abort.abort();this.layers.clear();this.fonts.clear(); }
}
