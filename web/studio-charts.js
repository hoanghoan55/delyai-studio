import { scaleLinear,scaleBand } from 'd3-scale';
import { line,area,pie,arc,curveMonotoneX } from 'd3-shape';
import { drawChartPresentation } from './chart-presentation.js';
export class ChartLayers {
  constructor(studio) { this.studio=studio;this.charts=new Map(); }
  register(key,spec={}) {
    if(!['bar','line','area','donut'].includes(spec.type)||!Array.isArray(spec.data)||!spec.data.length||spec.data.length>500)throw new Error('Chart requires bar/line/area/donut and 1..500 data points');
    const data=spec.data.map((d,i)=>typeof d==='number'?{label:String(i+1),value:d}:{label:String(d.label??i+1),value:d.value});
    if(data.some(d=>!Number.isFinite(d.value))||spec.type==='donut'&&data.some(d=>d.value<0))throw new Error('Chart values must be finite; donut values must be nonnegative');
    if(spec.orientation!=null&&!['horizontal','vertical'].includes(spec.orientation))throw new Error('Chart orientation must be horizontal/vertical');
    if(spec.fontSize!=null&&(!Number.isFinite(spec.fontSize)||spec.fontSize<=0))throw new Error('Invalid chart font size');
    if(spec.emphasis!=null&&(!Array.isArray(spec.emphasis)||spec.emphasis.some(i=>!Number.isInteger(i)||i<0||i>=data.length)))throw new Error('Chart emphasis must reference valid data indices');
    this.charts.set(key,{...spec,data});
  }
  draw(key,o={}) {
    const s=this.charts.get(key);if(!s)throw new Error('Unknown chart: '+key);
    if(s.takeaway||s.unit||s.source||s.orientation||s.emphasis)return drawChartPresentation(this.studio,key,s,o);
    const {R}=this.studio,c=R.ctx,x=o.x??0,y=o.y??0,w=o.w??R.W,h=o.h??R.H,p=o.progress??1;
    if(![x,y,w,h,p].every(Number.isFinite)||w<=0||h<=0)throw new Error('Invalid chart viewport/progress');
    const progress=Math.max(0,Math.min(1,p)),fontSize=s.fontSize??Math.max(8,Math.min(22,w*.035,h*.09)),pad=Math.min(fontSize*2.4,h*.24,w*.18);
    const palette=s.colors||[R.__P?.palette?.accent1||'#38bdf8','#6366f1','#2dd4bf','#f59e0b'];
    c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();c.globalAlpha*=o.alpha??1;
    try {
      if(s.type==='donut'){
        const radius=Math.max(1,Math.min(w,h)*.42),segments=pie().sort(null).value(d=>d.value)(s.data);
        c.translate(w/2,h/2);const shape=arc().innerRadius(radius*.62).outerRadius(radius).padAngle(.025).context(c);
        segments.forEach((d,i)=>{c.beginPath();shape({...d,endAngle:d.startAngle+(d.endAngle-d.startAngle)*progress});c.fillStyle=palette[i%palette.length];c.fill();});
      }else{
        const low=Math.min(0,...s.data.map(d=>d.value)),high=Math.max(0,...s.data.map(d=>d.value));
        const plotTop=pad*.55,plotBot=Math.max(plotTop+12,h-pad);
        const Y=scaleLinear().domain(low===high?[low-1,high+1]:[low,high]).nice().range([plotBot,plotTop]);
        const X=scaleBand().domain(s.data.map((_,i)=>i)).range([pad,Math.max(pad+12,w-pad*.35)]).padding(.24);
        c.strokeStyle=s.gridColor||'rgba(148,163,184,.25)';c.lineWidth=1;
        const maxTicks=Math.max(2,Math.min(4,Math.floor((plotBot-plotTop)/Math.max(14,fontSize*1.8))));
        let lastY=null;
        for(const tick of Y.ticks(maxTicks)){
          const yy=Y(tick);
          if(lastY!==null&&Math.abs(yy-lastY)<fontSize*1.1)continue;
          lastY=yy;
          c.beginPath();c.moveTo(pad,yy);c.lineTo(w-pad*.35,yy);c.stroke();
          R.txt(String(Math.round(tick*100)/100),pad-fontSize*.4,yy,fontSize*.78,s.textColor||'#cbd5e1',1,500,'right');
        }
        const points=s.data.map((d,i)=>[X(i)+X.bandwidth()/2,Y(d.value*progress)]);
        if(s.type==='bar')s.data.forEach((d,i)=>{
          const yy=Y(d.value*progress),zero=Y(0),bh=Math.max(.5,Math.abs(zero-yy)),bw=X.bandwidth(),rad=Math.min(4,bw*.25,bh*.25);
          c.fillStyle=palette[i%palette.length];
          if(typeof c.roundRect==='function'&&rad>=1){c.beginPath();c.roundRect(X(i),Math.min(zero,yy),bw,bh,rad);c.fill();}
          else c.fillRect(X(i),Math.min(zero,yy),bw,bh);
        });
        else{c.beginPath();if(s.type==='area'){area().x(d=>d[0]).y0(Y(0)).y1(d=>d[1]).curve(curveMonotoneX).context(c)(points);c.fillStyle=s.fillColor||palette[0]+'44';c.fill();c.beginPath();}
          line().curve(curveMonotoneX).context(c)(points);c.strokeStyle=palette[0];c.lineWidth=3;c.stroke();}
        // Dense series keep a readable subset of labels; geometry still uses every value.
        const stride=Math.max(1,Math.ceil(s.data.length/8));
        const slotW=((w-pad*1.35)/Math.max(1,s.data.length))*stride*.92;
        s.data.forEach((d,i)=>{if(i%stride===0)R.txt(d.label,X(i)+X.bandwidth()/2,h-pad*.45,R.fit(String(d.label),fontSize*.78,Math.max(12,slotW),500),s.textColor||'#cbd5e1',1,500,'center');});
      }
    }finally{c.restore();}this.studio.used('d3');
  }
  dispose(){this.charts.clear();}
}
