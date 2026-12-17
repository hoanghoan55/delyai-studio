import assert from 'node:assert/strict';
import {frameMedia} from '../web/media-framing.js';
for(const [w,h] of [[960,540],[540,960],[540,540]])for(const fit of ['contain','cover']) {
  const f=frameMedia({sourceWidth:1600,sourceHeight:900,x:0,y:0,w,h,fit});
  const s=f.sourceRect,d=f.destinationRect;assert.ok(Math.abs(d.w/s.w-d.h/s.h)<1e-9);
  assert.ok(s.x>=0&&s.y>=0&&s.x+s.w<=1600+.001&&s.y+s.h<=900+.001);
  assert.ok(d.x>=0&&d.y>=0&&d.x+d.w<=w+.001&&d.y+d.h<=h+.001);
}
const focus=frameMedia({sourceWidth:1600,sourceHeight:900,w:540,h:960,fit:'cover',focalRect:{x:.1,y:.1,w:.8,h:.8}});
assert.ok(focus.diagnostics.some(d=>d.code==='media-focus-crop'));assert.equal(focus.sourceRect.w,1600);
assert.ok(frameMedia({sourceWidth:320,sourceHeight:180,w:1920,h:1080}).diagnostics.some(d=>d.code==='media-upscale'));
assert.equal(frameMedia({sourceWidth:2560,sourceHeight:1440,w:1920,h:1080}).diagnostics.length,0);
assert.throws(()=>frameMedia({sourceWidth:1,sourceHeight:1,w:NaN,h:20}));
console.log('Media aspect, focal preservation and effective output resolution passed');
