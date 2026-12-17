export function frameMedia({sourceWidth:sw,sourceHeight:sh,x=0,y=0,w,h,fit='contain',focalPoint={x:.5,y:.5},focalRect=null,zoom=1,outputScale=1}) {
  if(![sw,sh,x,y,w,h,zoom,outputScale,focalPoint.x,focalPoint.y].every(Number.isFinite)||Math.min(sw,sh,w,h,outputScale)<=0||zoom<1||zoom>1.06||!['contain','cover'].includes(fit))throw new Error('Invalid media framing');
  if(focalRect&&(!['x','y','w','h'].every(k=>Number.isFinite(focalRect[k]))||focalRect.x<0||focalRect.y<0||focalRect.w<=0||focalRect.h<=0||focalRect.x+focalRect.w>1.000001||focalRect.y+focalRect.h>1.000001))throw new Error('Invalid media focal rectangle');
  const diagnostics=[],rect={x,y,w,h};let sourceRect={x:0,y:0,w:sw,h:sh},destinationRect=rect;
  if(fit==='cover') {
    const scale=Math.max(w/sw,h/sh)*zoom,cw=w/scale,ch=h/scale;
    sourceRect={x:Math.max(0,Math.min(sw-cw,focalPoint.x*sw-cw/2)),y:Math.max(0,Math.min(sh-ch,focalPoint.y*sh-ch/2)),w:cw,h:ch};
    const r=focalRect;
    if(r&&(sourceRect.x>r.x*sw+.001||sourceRect.y>r.y*sh+.001||sourceRect.x+cw<(r.x+r.w)*sw-.001||sourceRect.y+ch<(r.y+r.h)*sh-.001)) {
      const fallback=frameMedia({sourceWidth:sw,sourceHeight:sh,x,y,w,h,fit:'contain',outputScale});
      return {...fallback,diagnostics:[{code:'media-focus-crop',rect,message:'Cover would hide the declared subject; using contain.'},...fallback.diagnostics]};
    }
  } else {const scale=Math.min(w/sw,h/sh);destinationRect={x:x+(w-sw*scale)/2,y:y+(h-sh*scale)/2,w:sw*scale,h:sh*scale};}
  if(Math.max(destinationRect.w/sourceRect.w,destinationRect.h/sourceRect.h)*outputScale>1.5)diagnostics.push({code:'media-upscale',rect:destinationRect,message:'Effective source resolution is below this output size; use a higher-resolution asset or a smaller viewport.'});
  return {sourceRect,destinationRect,diagnostics};
}
