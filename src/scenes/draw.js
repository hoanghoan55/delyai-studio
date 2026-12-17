/* Trusted component renderer. Frozen with each runtime package; props are data only. */
function drawScene(s, theme, t) {
  const c=R.ctx,w=R.W,h=R.H,unit=Math.min(w,h),portrait=h>w;
  c.save();try {c.fillStyle=theme.background;c.fillRect(0,0,w,h);
  const side=PROJECT.safe.side+.025,top=PROJECT.safe.top+.045;
  const x=w*side,y=h*top,bw=w*(1-side*2),bottom=h*(1-PROJECT.safe.bottom-.14),bh=bottom-y;
  const ease=1-Math.pow(1-Math.min(1,Math.max(0,t)/.65),3),amount=({low:.25,normal:.5,high:.8})[s.motion.intensity];
  const reveal=s.motion.preset==='still'?1:ease;
  c.globalAlpha=reveal;c.translate(s.motion.preset==='pan'?(1-ease)*unit*.035*amount:0,s.motion.preset==='reveal'?(1-ease)*unit*.045*amount:0);
  const base=Math.max(18,unit*.031),titleSize=unit*(s.variant==='spotlight'?.078:.064);
  function textField(text) {
    function find(value,path){if(value===text)return path;if(Array.isArray(value)){for(let i=0;i<value.length;i++){const found=find(value[i],path+'['+i+']');if(found)return found;}}else if(value&&typeof value==='object'){for(const [key,item] of Object.entries(value)){const found=find(item,path?path+'.'+key:key);if(found)return found;}}return null;}
    return find(s.props,'props')||(text===s.props.value+(s.props.unit?' '+s.props.unit:'')?'props.value':'props');
  }
  function lines(text,maxWidth,size,weight=500) {
    c.font=weight+' '+size+'px "'+PROJECT.font+'",system-ui,sans-serif';const out=[];let row='';
    for(const word of String(text).normalize('NFC').split(/\s+/)) {
      if(c.measureText(word).width>maxWidth) throw new Error('TEXT_OVERFLOW: '+s.id+'.'+textField(text)+' — từ quá dài');
      const next=row?row+' '+word:word;if(c.measureText(next).width>maxWidth){out.push(row);row=word;}else row=next;
    }
    if(row)out.push(row);return out;
  }
  function block(text,bx,by,width,size,color=theme.foreground,weight=500,maxHeight=Infinity,align='left') {
    if(!text)return 0;const rows=lines(text,width,size,weight),step=size*1.32;
    if(rows.length*step>maxHeight+.01)throw new Error('TEXT_OVERFLOW: '+s.id+'.'+textField(text)+' — giảm nội dung hoặc đổi bố cục');
    c.fillStyle=color;c.textAlign=align;c.textBaseline='top';rows.forEach((row,i)=>c.fillText(row,bx+(align==='center'?width/2:0),by+i*step));return rows.length*step;
  }
  const p=s.props,type=s.component.id,spot=s.variant==='spotlight';
  c.fillStyle=theme.accent;c.fillRect(x,y,bw*(spot?.32:.14),Math.max(2,unit*.005));
  let cy=y+unit*.04;
  if(lines(p.headline,bw,titleSize,800).length>3)throw new Error('CONTENT_OVERFLOW: '+s.id+'.props.headline — tiêu đề tối đa 3 dòng');
  const titleHeight=block(p.headline,x,cy,bw,titleSize,theme.foreground,800,bh*(type==='title'||type==='closing'?.52:.55));
  cy+=titleHeight+unit*.035;if(p.badge)cy+=block(p.badge,x,cy,bw,base*.8,theme.accent,700,bottom-cy)+unit*.025;
  if(type==='title'||type==='closing') {
    cy+=block(p.subhead,x,cy,bw*.9,base,theme.muted,500,bottom-cy);
    if(p.cta)block(p.cta,x,cy+unit*.04,bw,base,theme.accent,700,bottom-cy-unit*.04);
  } else if(type==='statistic') {
    const size=unit*.125;cy+=block(p.value+(p.unit?' '+p.unit:''),x,cy,bw,size,theme.accent,800,(bottom-cy)*.65)+unit*.025;
    block(p.label,x,cy,bw,base,theme.muted,500,bottom-cy);
  } else if(type==='steps') {
    const rowGap=unit*.025;
    for(let i=0;i<p.items.length;i++) {const num=String(i+1).padStart(2,'0');block(num,x,cy,unit*.085,base,theme.accent,700);const sh=block(p.items[i],x+unit*.11,cy,bw-unit*.11,base,theme.foreground,500,bottom-cy);cy+=Math.max(sh,base*1.32)+rowGap;if(cy-rowGap>bottom)throw new Error('TEXT_OVERFLOW: '+s.id);}
  } else if(type==='comparison'||type==='problem-solution') {
    const rows=type==='comparison'?s.props.rows:[{label:'',left:p.problem,right:p.solution}];
    const gap=unit*.035,stack=portrait||spot,cw=stack?bw:(bw-gap)/2;
    if(type==='comparison')cy+=block(p.leftLabel+' / '+p.rightLabel,x,cy,bw,base*.85,theme.muted,700,base*3)+unit*.025;
    for(const row of rows){if(row.label)cy+=block(row.label,x,cy,bw,base*.8,theme.muted,500,bottom-cy)+unit*.012;
      const ah=block(row.left,x,cy,cw,base,theme.foreground,500,stack?(bottom-cy-gap)/2:bottom-cy);
      if(stack){cy+=ah+gap;cy+=block(row.right,x,cy,cw,base,theme.accent,700,bottom-cy)+gap;}else{const sh=block(row.right,x+cw+gap,cy,cw,base,theme.accent,700,bottom-cy);cy+=Math.max(ah,sh)+gap;}
    }
  } else if(type==='product'||type==='media-caption') {
    if(p.benefits){for(const item of p.benefits)cy+=block(item,x,cy,bw,base,theme.muted,500,bottom-cy)+unit*.018;}
    if(p.assetId){const caption=p.caption?lines(p.caption,bw,base*.85).length*base*.85*1.32+unit*.025:0;const ih=bottom-cy-caption;if(ih<unit*.12)throw new Error('TEXT_OVERFLOW: '+s.id);R.V.kit.drawMedia(p.assetId,{kind:'image',x,y:cy,w:bw,h:ih,fit:'contain'});cy+=ih+unit*.025;}
    block(p.caption,x,cy,bw,base*.85,theme.muted,500,bottom-cy);
  }
  } finally {c.restore();}
}
