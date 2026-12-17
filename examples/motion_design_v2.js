/* Original demo for this project. No external images, voice, model or remote assets.
 * One line becomes a curve, geometry, a cube and an interface. */
const PROJECT={title:'Từ ý tưởng đến chuyển động',font:'Geist',bpm:120,dur:16,fps:60,
  safe:{top:.08,bottom:.08,side:.08},ui:[],captions:false,
  motion:{version:2,hud:'none',camera:'locked',material:'blueprint'}};
const SS=[0,2,4,6,8,10,12,14],VO=[];
const BLUE='#3159EB',PAPER='#F2F0E8',INK='#11131B',CYAN='#A6F0DB';
function range(t,a,b){return M.spring(t,a,b-a,24);}
function stroke(points,col,width,close=false){M.geometry(()=>{M.path(points,close);ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke();});}
function grid(t,col){
  ctx.save();ctx.strokeStyle=col;ctx.globalAlpha=.065;ctx.lineWidth=1;
  const pitch=S*.075;ctx.beginPath();
  for(let x=W*.08;x<W*.93;x+=pitch){ctx.moveTo(x,H*.1);ctx.lineTo(x,H*.82);}
  for(let y=H*.1;y<H*.83;y+=pitch){ctx.moveTo(W*.08,y);ctx.lineTo(W*.92,y);}ctx.stroke();ctx.restore();
}
function label(s,x,y,col,align='left'){txt(s,x,y,U*2.25,col,1,600,align);}
function heading(t,a,b,s,col){
  const enter=range(t,a,a+.35),exit=range(t,b-.32,b);
  if(t>=a && t<b)M.maskText(s,W/2,H*.19,U*5.2,col,enter-exit,{weight:700,maxW:W*.8});
}
function cube(t,amount,col){
  const r=S*.16,rot=M.track(t,[{t:6,ry:0,rx:0},{t:6.55,ry:0,rx:0},{t:7.5,ry:.65,rx:-.35},{t:9.6,ry:0,rx:0}]);
  const vertices=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
  const points=vertices.map(v=>M.project3D(v.map((x,i)=>x*r*(i===2?amount:1)),{rx:rot.rx,ry:rot.ry,focal:S*.9,cy:H*.49}));
  const edges=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  for(let i=0;i<edges.length;i++){ctx.save();ctx.globalAlpha=i<4?.35:1;if(i<4)ctx.setLineDash([U*.7,U*.5]);stroke(edges[i].map(k=>points[k]),col,U*.25);ctx.restore();}
}
function all(t){
  const dark=t>=8 && t<14,fg=dark?CYAN:BLUE;
  bg(dark?INK:PAPER);grid(t,fg);
  // Same line persists through the opening; no scene-based reinitialization.
  if(t<6){
    const wave=range(t,1.5,2.3)*(1-range(t,3.2,3.7));
    const curl=range(t,3.55,4.25),poly=range(t,4.5,5.2),shrink=range(t,5.4,6);
    const line=Array.from({length:96},(_,i)=>{const q=i/95;return [(q-.5)*W*.58,Math.sin(q*Math.PI*3)*S*.09*wave];});
    const circle=M.points('circle').map(v=>[v[0]*S*.2,v[1]*S*.2]);
    const hex=M.points('hexagon').map(v=>[v[0]*S*.2,v[1]*S*.2]);
    const square=M.points('square').map(v=>[v[0]*S*.16,v[1]*S*.16]);
    const pts=M.pathMorph(M.pathMorph(M.pathMorph(line,circle,curl),hex,poly),square,shrink).map(v=>[W/2+v[0],H*.49+v[1]]);
    if(t<3.5)M.geometry(()=>M.pencil(pts,{t,color:BLUE,width:U*.32,wobble:U*.035}));else stroke(pts,BLUE,U*.28,curl>.99);
    if(poly>.01){ctx.save();M.path(pts);ctx.clip();M.hatch({x:W/2-S*.24,y:H*.49-S*.24,w:S*.48,h:S*.48,color:BLUE,progress:poly*(1-shrink),spacing:U*1.3});ctx.restore();}
    if(t<3.55){const q=range(t,.5,1);ctx.globalAlpha=q*(1-curl);stroke([[W*.21,H*.65],[W*.79,H*.65]],BLUE,U*.12);
      for(let i=0;i<17;i++)stroke([[W*(.21+i*.58/16),H*.65-U*.6],[W*(.21+i*.58/16),H*.65+U*.6]],BLUE,U*.12);ctx.globalAlpha=1;}
  }
  if(t>=6 && t<10){cube(t,range(t,6,6.55)*(1-range(t,9.2,10)),fg);}
  // A geometric hard-edge material switch; the cube stays at its exact anchor.
  if(t>=7.55 && t<8){
    const p=range(t,7.55,8);ctx.save();ctx.beginPath();ctx.arc(W/2,H*.49,p*Math.hypot(W,H),0,TAU);ctx.clip();bg(INK);grid(t,CYAN);cube(t,1,CYAN);ctx.restore();
  }
  if(t>=10 && t<14){
    const box=M.track(t,[{t:10,w:S*.32,h:S*.32,r:0},{t:10.6,w:W*.64,h:H*.44,r:U*1.5},{t:13.4,w:W*.64,h:H*.44,r:U*1.5},{t:14,w:W*.6,h:U*.25,r:0}]);
    const x=(W-box.w)/2,y=H*.49-box.h/2;
    ctx.save();rr(x,y,box.w,box.h,box.r);ctx.strokeStyle=CYAN;ctx.lineWidth=U*.22;ctx.stroke();ctx.clip();
    const p=range(t,10.6,11.1)*(1-range(t,13.4,13.75));ctx.globalAlpha=p;
    const xx=x+box.w*.08,yy=y+box.h*.18;label('NHỊP ĐIỆU',xx,yy,CYAN);label('120 BPM',x+box.w*.92,yy,CYAN,'right');
    stroke([[xx,yy+U*2.3],[x+box.w*.92,yy+U*2.3]],CYAN,U*.1);
    const values=[.25,.34,.3,.56,.47,.72,.66,.85,.7,.92,.84,.62];
    for(let i=0;i<values.length;i++){
      const q=range(t,11+i*.035,11.45+i*.035),bw=box.w*.042,bh=box.h*.48*values[i]*q,bx=xx+i*box.w*.069,by=y+box.h*.85-bh;
      ctx.save();ctx.beginPath();ctx.rect(bx,by,bw,bh);ctx.clip();M.scanlines({x:bx,y:by,w:bw,h:bh,color:CYAN,pitch:U*.45,brightness:.85});ctx.restore();
      ctx.strokeStyle=CYAN;ctx.lineWidth=U*.1;ctx.strokeRect(bx,by,bw,bh);
    }
    const play=seg(t,11.5,1.8);stroke([[xx+box.w*.76*play,y+box.h*.35],[xx+box.w*.76*play,y+box.h*.9]],'#FFFFFF',U*.2);ctx.restore();
  }
  if(t>=13.5 && t<14){const p=range(t,13.5,14);ctx.save();ctx.beginPath();ctx.rect(0,H*(1-p),W,H*p);ctx.clip();bg(PAPER);stroke([[W*.2,H*.49],[W*.8,H*.49]],BLUE,U*.24);ctx.restore();}
  if(t>=14){
    const p=range(t,14,14.65),end=range(t,15,15.45);
    M.maskText('MOTION',W/2,H*.47,U*15,BLUE,p,{weight:800,maxW:W*.8});
    stroke([[W*.2,H*(.49+.15*p)],[W*.8,H*(.49+.15*p)]],BLUE,U*.24);
    txt('Ý tưởng thành chuyển động.',W/2,H*.73,U*3.1,INK,end,500);
  }
  heading(t,0,2,'BẮT ĐẦU TỪ MỘT NÉT.',BLUE);
  heading(t,2,4,'CHO NÉT MỘT NHỊP.',BLUE);
  heading(t,4,6,'CHO NHỊP MỘT HÌNH.',BLUE);
  heading(t,6,8,'MỞ THÊM CHIỀU SÂU.',BLUE);
  heading(t,8,10,'GIỮ NGUYÊN Ý TƯỞNG.',CYAN);
  heading(t,10,14,'BIẾN HÌNH THÀNH HỆ THỐNG.',CYAN);
  label('MOTION / STUDY 01',W*.08,H*.89,dark?CYAN:INK);
  label('FORM → FUNCTION',W*.92,H*.89,dark?CYAN:INK,'right');
}
function s1(t){all(t+SS[0]);}function s2(t){all(t+SS[1]);}
function s3(t){all(t+SS[2]);}function s4(t){all(t+SS[3]);}
function s5(t){all(t+SS[4]);}function s6(t){all(t+SS[5]);}
function s7(t){all(t+SS[6]);}function s8(t){all(t+SS[7]);}
const SCENES=[s1,s2,s3,s4,s5,s6,s7,s8].map(draw=>({dur:2,draw}));
function score(K){
  K.space(.1);K.setKey(45,'minor');
  const notes=[220,261.63,329.63,293.66];
  for(let b=0;b<8;b++){
    const t=b*2,n=notes[b%4];K.bass(t,n/4,1.4,.12);
    for(let j=0;j<4;j++){K.pluck(t+j*.5,n*(j%2?2:1),.35,.035);if(j===0 || j===2)K.kick(t+j*.5,.045);}
  }
  for(const t of [2,4,6,10,14])K.blip(t,.05);
  K.shimmer(14.6,.08);
}
