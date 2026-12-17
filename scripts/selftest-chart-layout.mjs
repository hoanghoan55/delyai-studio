import assert from 'node:assert/strict';
import {layoutChart} from '../web/chart-layout.js';
const measureText=(s,size)=>[...String(s)].length*size*.55;
for(const [w,h] of [[960,540],[540,960],[540,540]])for(const type of ['bar','line','area','donut']) {
  const spec={type,orientation:'horizontal',takeaway:'Một thông điệp',source:'Dữ liệu minh họa',unit:'ms',data:[{label:'Một nhãn tiếng Việt tương đối dài',value:4},{label:'B',value:0}]};
  const out=layoutChart(spec,{x:0,y:0,w,h,shortEdge:540,measureText});
  assert.ok(out.plotRect.w>0&&out.plotRect.h>0);
  for(const l of out.labels)assert.ok(l.x>=0&&l.y>=0&&l.x+l.w<=w+.1&&l.y+l.h<=h+.1,JSON.stringify(l));
}

// Regression 1: Compact horizontal bar card (Screenshot 1 - "4 nguyên tố hóa học")
const compactHoriz=layoutChart({
  type:'bar',orientation:'horizontal',
  takeaway:'4 nguyên tố hóa học · 4 vai trò',
  unit:'Số hiệu (Z)',source:'Bảng tuần hoàn hóa học',
  data:[{label:'Hydrogen',value:1},{label:'Carbon',value:6},{label:'Neon',value:10},{label:'Argon',value:18}],
},{x:40,y:320,w:680,h:145,shortEdge:720,measureText});
assert.ok(compactHoriz.plotRect.h>=42,`Compact horizontal chart plotRect.h collapsed: ${compactHoriz.plotRect.h}`);
const horizAxisLabels=compactHoriz.labels.filter(l=>l.role==='axis');
assert.equal(horizAxisLabels.length,4);
for(let i=1;i<horizAxisLabels.length;i++){
  assert.ok(horizAxisLabels[i].y-horizAxisLabels[i-1].y>=8,`Horizontal axis labels overlapped: ${JSON.stringify(horizAxisLabels)}`);
}

// Regression 2: Narrow vertical bar card with 2-letter chemical symbols (Screenshot 2 - "Neon (Ne)")
const narrowVert=layoutChart({
  type:'bar',orientation:'vertical',
  takeaway:'Neon (Ne)',
  unit:'Z',source:'Bảng tuần hoàn',
  data:[{label:'H',value:1},{label:'C',value:6},{label:'Ne',value:10},{label:'Ar',value:18}],
},{x:20,y:120,w:175,h:190,shortEdge:720,measureText});
assert.ok(narrowVert.plotRect.h>=55,`Narrow vertical chart plotRect.h too small: ${narrowVert.plotRect.h}`);
const vertAxisTexts=narrowVert.labels.filter(l=>l.role==='axis').map(l=>l.text);
assert.deepEqual(vertAxisTexts,['H','C','Ne','Ar'],`Short 2-char labels must never truncate to ellipsis: ${JSON.stringify(vertAxisTexts)}`);

// Regression 3: Compact 3-pillar vertical bar card (Screenshot 3 - "Cân bằng 3 trụ cột")
const compactVert=layoutChart({
  type:'bar',orientation:'vertical',
  takeaway:'Cân bằng 3 trụ cột cho quy trình',
  unit:'Trụ cột minh họa',source:'Minh họa vai trò Gemini 4',
  data:[{label:'Nền tảng',value:4},{label:'Hiệu quả',value:4},{label:'Ổn định',value:4}],
},{x:40,y:280,w:720,h:140,shortEdge:720,measureText});
assert.ok(compactVert.plotRect.h>=40,`Compact 3-pillar chart plotRect.h collapsed: ${compactVert.plotRect.h}`);
const titleLabel=compactVert.labels.find(l=>l.role==='takeaway');
assert.ok(titleLabel&&!titleLabel.text.endsWith('…'),`Fitted takeaway title should not truncate: ${titleLabel?.text}`);

console.log('Chart layout bounds, compact card regressions, Vietnamese labels and three aspect ratios passed');
