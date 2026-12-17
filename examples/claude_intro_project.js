/* Giới thiệu Claude — 30 s, 128 bpm (1 bar = 1.875 s, 16 bars), 6 cảnh, giọng đọc TTS tiếng Việt.
   VO = các câu thoại {t: giây bắt đầu, d: độ dài, x: lời}. Hình ảnh và SFX bám theo VO. */
const PROJECT={"title":"Giới thiệu Claude","hud":"Giới thiệu Claude","font":"Unbounded","weights":[500,900],"bpm":128,"dur":30,"fps":30};
const INK='#14101F',CORAL='#FF7F57',CORAL2='#F26B43',SAND='#F4EBDD',VIO='#7A5CFF',VIO2='#A590FF',MINT='#37E0B0';
const pal=mkPal([CORAL,VIO,MINT]);
const SS=[0,3.75,9.375,15,20.625,26.25];          // thời điểm bắt đầu mỗi cảnh
const VO=[{"t": 0.75, "d": 1.084, "x": "Xin chào! Mình là Claude,"}, {"t": 2.0, "d": 1.533, "x": "trợ lý AI do Anthropic phát triển."}, {"t": 4.45, "d": 2.799, "x": "Claude có thể trò chuyện tự nhiên, trả lời câu hỏi,"}, {"t": 7.4, "d": 1.8, "x": "và giải thích những chủ đề phức tạp."}, {"t": 9.9, "d": 0.454, "x": "Viết lách,"}, {"t": 11.2, "d": 0.821, "x": "phân tích dữ liệu,"}, {"t": 12.6, "d": 1.115, "x": "và lập trình cùng bạn."}, {"t": 15.5, "d": 1.086, "x": "Được xây dựng để hữu ích,"}, {"t": 17.6, "d": 0.36, "x": "trung thực,"}, {"t": 18.9, "d": 0.604, "x": "và an toàn."}, {"t": 21.0, "d": 0.98, "x": "Dùng Claude trên web,"}, {"t": 22.7, "d": 0.441, "x": "điện thoại,"}, {"t": 23.7, "d": 0.578, "x": "máy tính,"}, {"t": 24.6, "d": 1.579, "x": "và qua API cho nhà phát triển."}, {"t": 27.0, "d": 1.347, "x": "Claude. Hãy cùng bắt đầu nhé!"}];
const nfc=s=>s.normalize('NFC');

/* ---------- helpers ---------- */
function spark(cx,cy,r,rot,col,n=12,wd=.16){ctx.save();ctx.translate(cx,cy);ctx.rotate(rot);ctx.strokeStyle=col;ctx.lineCap='round';ctx.lineWidth=Math.max(.5,r*wd);
  for(let i=0;i<n;i++){const a=i/n*6.2832,l=r*(.62+.38*(((i*7)%5)/4));ctx.beginPath();ctx.moveTo(Math.cos(a)*r*.12,Math.sin(a)*r*.12);ctx.lineTo(Math.cos(a)*l,Math.sin(a)*l);ctx.stroke()}ctx.restore()}
function pill(label,x,y,sz,bgc,fg,p,left=false){if(p<=0)return;label=nfc(label);ctx.font=fnt(sz,900);const w=ctx.measureText(label).width+sz*1.8,h=sz*2.2;
  ctx.save();ctx.translate(left?x+w/2:x,y);ctx.scale(zs(p),zs(p));ctx.fillStyle=bgc;rr(-w/2,-h/2,w,h,h/2);ctx.fill();txt(label,0,0,sz,fg,1,900);ctx.restore()}
function burst(cx,cy,r,p,col,n=10){if(p<=0||p>=1)return;ctx.strokeStyle=col;ctx.lineCap='round';ctx.lineWidth=U*.5*(1-p);
  for(let i=0;i<n;i++){const a=i/n*6.2832+.3,r0=r*(1+.5*E.expo(p)),r1=r0+r*.35*(1-p);ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*r0,cy+Math.sin(a)*r0);ctx.lineTo(cx+Math.cos(a)*r1,cy+Math.sin(a)*r1);ctx.stroke()}}
/* phụ đề bám theo giọng đọc (T = thời gian tuyệt đối) */
function cap(T){let c=null;for(const v of VO)if(T>=v.t-.04)c=v;if(!c)return;const e=c.t+c.d+.3;if(T>e)return;
  const a=Math.min(seg(T,c.t-.04,.12),1-seg(T,e-.15,.15)),s=nfc(c.x),sz=fit(s,Math.min(U*3.2,W*.032),W*.84,500);ctx.font=fnt(sz,500);
  const w=ctx.measureText(s).width,y=H*.915+(1-E.out(seg(T,c.t-.04,.2)))*U*1.2;
  ctx.globalAlpha=a*.85;ctx.fillStyle=INK;rr(W/2-w/2-sz*1.1,y-sz*1.15,w+sz*2.2,sz*2.3,sz*1.15);ctx.fill();ctx.globalAlpha=1;txt(s,W/2,y,sz,SAND,a,500)}
const R1=rnd(5),DOTS=Array.from({length:34},(_,i)=>({x:R1(),y:R1(),v:.02+R1()*.05,z:.25+R1()*.7,c:[MINT,VIO2,CORAL][i%3]}));
const R2=rnd(9),BL=Array.from({length:6},()=>({x:R1(),y:R2(),r:.1+R2()*.16,p:R2()*6}));

/* ---------- 1 · Xin chào (0 – 3.75) ---------- */
function s1(t){
  bg(INK);
  const e=R.energy(R.now);   // nền thở theo LỜI ĐỌC (0..1), không theo beat — R.energy trả 0 khi không có energy.json
  DOTS.forEach(o=>{const y=((o.y-t*o.v)%1+1)%1;ctx.globalAlpha=(.55+e*.3)*E.out(seg(t,.1,.6));ctx.fillStyle=o.c;ctx.beginPath();ctx.arc(o.x*W,y*H,U*o.z*(1+e*.3),0,7);ctx.fill();ctx.globalAlpha=1});
  for(let i=0;i<5;i++){const p=(t*.4+i/5)%1;ctx.strokeStyle=`rgba(255,127,87,${.32*(1-p)})`;ctx.lineWidth=U*.3;ctx.beginPath();ctx.arc(W/2,H*.33,p*Math.hypot(W,H)*.45,0,7);ctx.stroke()}
  const sp=E.back(seg(t,.25,.6));if(sp>0)spark(W/2,H*.33,S*.13*sp,t*.5+(1-sp)*2,CORAL);
  pill('Xin chào!',W/2,H*.11,U*2.8,SAND,INK,E.back(seg(t,VO[0].t,.5)));
  const wob=t>1.5?Math.sin((t-1.5)*9)*Math.exp(-(t-1.5)*2)*.03:0;
  [1,0].forEach(sh=>lay('CLAUDE',W*.17,W*.86,(c,x,i,z)=>{
    const p=seg(t,.35+i*.08,.85),y=H*.6-(1-E.elastic(p))*H*.75,r=(1-E.out(p))*(i%2?1:-1)*.9+wob*(i%2?1:-1);
    if(sh)L(c,x+U*.9,y+U*.9,r,1,'rgba(255,127,87,.9)');else L(c,x,y,r,1,SAND)}));
  const b=E.expo(seg(t,VO[1].t,.6));ctx.fillStyle=CORAL;ctx.fillRect(W/2-W*.15*b,H*.735,W*.3*b,U*1.4);
  txt('by Anthropic',W/2,H*.8,U*2.8,SAND,seg(t,VO[1].t+.3,.4),500);
  cap(t+SS[0]);
}

/* ---------- 2 · Trò chuyện (3.75 – 9.375) ---------- */
const ANS=['Lỗ đen là vùng không gian có lực hấp dẫn','mạnh đến mức ánh sáng cũng không thoát ra được.'],CHIPS=[['Khoa học',SAND,INK],['Lịch sử',CORAL,INK],['Công nghệ',MINT,INK],['Nghệ thuật',INK,SAND]];
function s2(t){
  bg(VIO);
  BL.forEach(o=>{const x=(o.x+Math.sin(t*.4+o.p)*.05)*W,y=(o.y+Math.cos(t*.35+o.p)*.05)*H;ctx.fillStyle='rgba(255,255,255,.07)';ctx.beginPath();ctx.arc(x,y,o.r*S,0,7);ctx.fill()});
  pill('Trò chuyện',W*.07,H*.1,U*2.8,SAND,INK,E.back(seg(t,.1,.5)),true);
  const x1=W*.18,x2=W*.82;
  /* người dùng */
  const q=nfc('Lỗ đen là gì vậy?'),qs=U*3.6;ctx.font=fnt(qs,500);const qw=ctx.measureText(q).width+qs*2,qh=qs*2.3,qp=E.back(seg(t,.5,.45));
  if(qp>0){ctx.save();ctx.translate(x2,H*.31);ctx.scale(zs(qp),zs(qp));ctx.fillStyle=SAND;rr(-qw,-qh/2,qw,qh,qh*.4);ctx.fill();txt(q,-qw/2,0,qs,INK,1,500);ctx.restore()}
  /* đang gõ */
  const ta=seg(t,1,.2)*(1-seg(t,2.1,.15));
  if(ta>0){const bw=U*13,bh=U*6.5,yy=H*.55;ctx.globalAlpha=ta;ctx.fillStyle=INK;rr(x1+U*5,yy-bh/2,bw,bh,bh/2);ctx.fill();
    for(let i=0;i<3;i++){ctx.fillStyle=SAND;ctx.beginPath();ctx.arc(x1+U*5+bw*(.28+.22*i),yy-Math.abs(Math.sin(t*7-i*.8))*U*.9,U*.8,0,7);ctx.fill()}ctx.globalAlpha=1}
  /* Claude trả lời */
  const ap=E.back(seg(t,2.15,.45));
  if(ap>0){const bw=W*.68,bh=U*16,yy=H*.55;ctx.save();ctx.translate(x1,yy);ctx.scale(zs(ap),zs(ap));
    ctx.fillStyle=INK;ctx.beginPath();ctx.arc(0,0,U*3.8,0,7);ctx.fill();spark(0,0,U*2.6,t*1.5,CORAL,10);
    ctx.fillStyle=INK;rr(U*5,-bh/2,bw,bh,bh*.28);ctx.fill();
    const n1=ANS[0].length,n2=ANS[1].length,k=Math.floor(seg(t,2.45,2.6)*(n1+n2));
    txt(nfc(ANS[0]).slice(0,Math.min(k,n1)),U*8,-U*3.2,U*3.3,SAND,1,500,'left');txt(nfc(ANS[1]).slice(0,Math.max(0,k-n1)),U*8,U*3.2,U*3.3,SAND,1,500,'left');ctx.restore()}
  /* chủ đề */
  const cs=U*2.6;ctx.font=fnt(cs,900);const cw=CHIPS.map(c=>ctx.measureText(nfc(c[0])).width+cs*2),gap=cs*.8,tot=cw.reduce((a,b)=>a+b+gap,-gap);let cx=W/2-tot/2;
  CHIPS.forEach((c,i)=>{const p=E.back(seg(t,3.4+i*.18,.45)),y=H*.76;if(p>0){ctx.save();ctx.translate(cx+cw[i]/2,y);ctx.scale(zs(p),zs(p));ctx.fillStyle=c[1];rr(-cw[i]/2,-cs*1.1,cw[i],cs*2.2,cs*1.1);ctx.fill();txt(nfc(c[0]),0,0,cs,c[2],1,900);ctx.restore()}cx+=cw[i]+gap});
  cap(t+SS[1]);
}

/* ---------- 3 · Viết · Phân tích · Lập trình (9.375 – 15) ---------- */
function s3(t){
  bg(SAND);
  for(let i=0;i<14;i++)for(let j=0;j<8;j++){const x=((i/14+t*.015)%1)*W,y=((j/8+t*.02)%1)*H;ctx.fillStyle='rgba(20,16,31,.09)';ctx.beginPath();ctx.arc(x,y,U*(.35+R.energy(R.now)*.3),0,7);ctx.fill()}
  pill('Làm việc cùng bạn',W*.07,H*.1,U*2.8,INK,SAND,E.back(seg(t,.15,.5)),true);
  const m=W*.07,gap=U*3,cw=(W-2*m-2*gap)/3,ch=H*.56,y0=H*.2+ch/2,pt=[VO[4].t,VO[5].t,VO[6].t].map(v=>v-SS[2]),bgc=[CORAL,VIO,INK],lab=['Viết lách','Phân tích','Lập trình'];
  for(let i=0;i<3;i++){
    const p=E.back(seg(t,pt[i],.55));if(p<=0)continue;const cx=m+cw/2+i*(cw+gap),cy=y0+(p>=1?Math.sin(t*1.6+i*1.3)*U*.5:0),a=pt[i];
    ctx.save();ctx.translate(cx,cy);ctx.scale(zs(p),zs(p));ctx.fillStyle=bgc[i];rr(-cw/2,-ch/2,cw,ch,U*3);ctx.fill();
    ctx.save();ctx.beginPath();rr(-cw/2,-ch/2,cw,ch,U*3);ctx.clip();
    if(i==0){const ws=[.78,.62,.74,.5,.68,.35];ws.forEach((w,j)=>{const g=E.out(seg(t,a+.35+j*.15,.5));ctx.fillStyle=SAND;rr(-cw*.38,-ch*.34+j*ch*.075,cw*.76*w*g,ch*.032,ch*.016);ctx.fill()});
      if(Math.sin(t*9)>0&&t>a+1.3){ctx.fillStyle=INK;ctx.fillRect(-cw*.38+cw*.76*.35+U*.8,-ch*.34+5*ch*.075-ch*.01,U*.7,ch*.05)}}
    if(i==1){const vs=[.35,.55,.45,.8,1],bw=cw*.1;vs.forEach((v,j)=>{const g=E.elastic(seg(t,a+.3+j*.08,.9)),h=ch*.4*v*g;ctx.fillStyle=j==4?MINT:SAND;rr(-cw*.36+j*cw*.15,ch*.15-h,bw,h,bw*.3);ctx.fill()});
      ctx.strokeStyle=MINT;ctx.lineWidth=U*.5;ctx.lineCap='round';ctx.beginPath();const k=seg(t,a+.7,.9)*4;for(let j=0;j<5;j++){if(j>k)break;const f=Math.min(1,k-j+1),px=-cw*.36+j*cw*.15+bw/2,py=ch*.15-ch*.4*vs[j]-U*2.2,qx=j?-cw*.36+(j-1)*cw*.15+bw/2:px,qy=j?ch*.15-ch*.4*vs[j-1]-U*2.2:py;j?ctx.lineTo(qx+(px-qx)*f,qy+(py-qy)*f):ctx.moveTo(px,py)}ctx.stroke()}
    if(i==2){const gp=E.back(seg(t,a+.3,.5));if(gp>0)txt('</>',0,-ch*.27,Math.min(cw*.2,U*10)*gp,MINT,1,900);
      const rows=[[0,[.2,.3]],[1,[.25,.15,.2]],[1,[.3,.2]],[2,[.2,.25]],[0,[.15]]],cl=[CORAL,VIO2,MINT,SAND];
      rows.forEach((r,j)=>{let x=-cw*.36+r[0]*cw*.08;const g=E.out(seg(t,a+.5+j*.12,.4));r[1].forEach((w,q)=>{ctx.fillStyle=cl[(j+q)%4];rr(x,-ch*.1+j*ch*.07,cw*w*g,ch*.03,ch*.015);ctx.fill();x+=cw*w+cw*.03})})}
    ctx.restore();
    const ls=fit(nfc(lab[i]),cw*.13,cw*.84,900);txt(nfc(lab[i]),0,ch*.37,ls,i==0?INK:SAND,1,900);ctx.restore();
  }
  cap(t+SS[2]);
}

/* ---------- 4 · Hữu ích · Trung thực · An toàn (15 – 20.625) ---------- */
function s4(t){
  bg(INK);
  for(let i=0;i<5;i++){const p=(t*.25+i/5)%1;ctx.strokeStyle=`rgba(244,235,221,${.07*(1-p)})`;ctx.lineWidth=U*.3;ctx.beginPath();ctx.arc(W/2,H*.5,p*Math.hypot(W,H)*.5,0,7);ctx.stroke()}
  lay('Được xây dựng để',W*.05,W*.7,(c,x,i,z)=>{const p=E.out(seg(t,VO[7].t-SS[3]+i*.03,.4));L(c,x,H*.15+(1-p)*z*.5,0,1,SAND,null,p)},500);
  const R=S*.17,cy=H*.5,xs=[W*.2,W*.5,W*.8],cols=[CORAL,MINT,VIO2],lab=['Hữu ích','Trung thực','An toàn'],pt=[VO[7].t+.55,VO[8].t,VO[9].t+.05].map(v=>v-SS[3]);
  for(let i=0;i<3;i++){
    const p=E.back(seg(t,pt[i]-.1,.4));if(p<=0)continue;const cx=xs[i],f=E.out(seg(t,pt[i],.9)),a=pt[i];
    ctx.save();ctx.translate(cx,cy);ctx.scale(zs(p),zs(p));
    ctx.strokeStyle='rgba(244,235,221,.14)';ctx.lineWidth=U*1.8;ctx.beginPath();ctx.arc(0,0,R,0,7);ctx.stroke();
    ctx.strokeStyle=cols[i];ctx.lineCap='round';ctx.beginPath();ctx.arc(0,0,R,-Math.PI/2,-Math.PI/2+6.2832*f*.999);ctx.stroke();
    const ia=E.out(seg(t,a+.35,.4)),r=R*.5;ctx.globalAlpha=ia;ctx.strokeStyle=cols[i];ctx.lineWidth=U*1.5;ctx.lineJoin='round';ctx.beginPath();
    if(i==0){ctx.moveTo(-r*.8,r*.05);ctx.lineTo(-r*.25,r*.6);ctx.lineTo(r*.85,-r*.6)}
    if(i==1){ctx.moveTo(0,-r*.8);ctx.lineTo(0,r*.8);ctx.moveTo(-r*.9,-r*.45);ctx.lineTo(r*.9,-r*.45);ctx.moveTo(-r*.9,-r*.45);ctx.lineTo(-r*1.1,r*.15);ctx.lineTo(-r*.7,r*.15);ctx.closePath();ctx.moveTo(r*.9,-r*.45);ctx.lineTo(r*1.1,r*.15);ctx.lineTo(r*.7,r*.15);ctx.closePath();ctx.moveTo(-r*.5,r*.8);ctx.lineTo(r*.5,r*.8)}
    if(i==2){ctx.moveTo(0,-r*.95);ctx.lineTo(r*.75,-r*.6);ctx.lineTo(r*.75,r*.1);ctx.quadraticCurveTo(r*.7,r*.7,0,r*.98);ctx.quadraticCurveTo(-r*.7,r*.7,-r*.75,r*.1);ctx.lineTo(-r*.75,-r*.6);ctx.closePath()}
    ctx.stroke();ctx.globalAlpha=1;
    const ls=fit(nfc(lab[i]),U*3.4,R*2.2,900);txt(nfc(lab[i]),0,R+U*6,ls,SAND,E.out(seg(t,a+.2,.4)),900);ctx.restore();
    burst(cx,cy,R,seg(t,a+.85,.5),cols[i]);
  }
  cap(t+SS[3]);
}

/* ---------- 5 · Mọi nơi bạn cần (20.625 – 26.25) ---------- */
function s5(t){
  bg(CORAL);
  ctx.fillStyle=CORAL2;for(let i=-3;i<14;i++){const x=((i*W/9+t*U*3)%(W*1.6))-W*.3;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+W*.07,0);ctx.lineTo(x+W*.07-H*.4,H);ctx.lineTo(x-H*.4,H);ctx.closePath();ctx.fill()}
  lay('Mọi nơi bạn cần',W*.07,W*.8,(c,x,i,z)=>{const p=E.out(seg(t,VO[10].t-SS[4]+i*.03,.4));L(c,x,H*.16+(1-p)*z*.5,0,1,INK,null,p)},900);
  const cw=W*.19,ch=H*.42,cy0=H*.55,pt=[VO[10].t+.6,VO[11].t+.05,VO[12].t+.05,VO[13].t+.4].map(v=>v-SS[4]),lab=['Web','Điện thoại','Máy tính','API'];
  for(let i=0;i<4;i++){
    const p=E.back(seg(t,pt[i],.55));if(p<=0)continue;const cx=W*(.135+i*.243),cy=cy0+(p>=1?Math.sin(t*1.7+i*1.1)*U*.6:0),a=pt[i],iw=cw*.62,g=E.out(seg(t,a+.25,.5));
    ctx.save();ctx.translate(cx,cy);ctx.scale(zs(p),zs(p));
    ctx.fillStyle='rgba(20,16,31,.25)';rr(-cw/2+U*.8,-ch/2+U*.8,cw,ch,U*3);ctx.fill();ctx.fillStyle=SAND;rr(-cw/2,-ch/2,cw,ch,U*3);ctx.fill();
    ctx.strokeStyle=INK;ctx.fillStyle=INK;ctx.lineWidth=U*.7;ctx.lineJoin='round';ctx.lineCap='round';ctx.save();ctx.translate(0,-ch*.08);ctx.globalAlpha=g;
    if(i==0){const h=iw*.7;rr(-iw/2,-h/2,iw,h,U*1.2);ctx.stroke();ctx.beginPath();ctx.moveTo(-iw/2,-h/2+h*.2);ctx.lineTo(iw/2,-h/2+h*.2);ctx.stroke();[0,1,2].forEach(k=>{ctx.fillStyle=[CORAL,MINT,VIO][k];ctx.beginPath();ctx.arc(-iw/2+iw*.08+k*iw*.07,-h/2+h*.1,U*.5,0,7);ctx.fill()});
      ctx.fillStyle=VIO;rr(-iw*.4,-h*.18,iw*.8,h*.28,U*.6);ctx.fill();ctx.fillStyle=INK;rr(-iw*.4,h*.2,iw*.5,h*.1,U*.4);ctx.fill();rr(-iw*.4,h*.35,iw*.3,h*.08,U*.4);ctx.fill()}
    if(i==1){const w=iw*.55,h=iw*.95;rr(-w/2,-h/2,w,h,U*2);ctx.stroke();ctx.fillStyle=MINT;rr(-w*.38,-h*.38,w*.76,h*.5,U*.8);ctx.fill();ctx.fillStyle=INK;rr(-w*.3,h*.2,w*.6,h*.07,U*.35);ctx.fill();rr(-w*.18,h*.35,w*.36,h*.05,U*.3);ctx.fill();ctx.beginPath();ctx.moveTo(-w*.12,-h*.45);ctx.lineTo(w*.12,-h*.45);ctx.stroke()}
    if(i==2){const w=iw,h=iw*.62;rr(-w/2,-h/2-iw*.05,w,h,U*1.2);ctx.stroke();ctx.fillStyle=CORAL;rr(-w*.4,-h*.38-iw*.05,w*.8,h*.7,U*.6);ctx.fill();ctx.beginPath();ctx.moveTo(-w*.6,h*.5);ctx.lineTo(w*.6,h*.5);ctx.stroke();ctx.fillStyle=INK;rr(-w*.15,h*.5-iw*.05,w*.3,U*.8,U*.3);ctx.fill()}
    if(i==3){txt('{ }',0,0,iw*.62,INK,g,900);ctx.fillStyle=VIO;ctx.beginPath();ctx.arc(0,iw*.4,U*.9,0,7);ctx.fill()}
    ctx.restore();
    const ls=fit(nfc(lab[i]),U*3.1,cw*.84,900);txt(nfc(lab[i]),0,ch*.34,ls,INK,1,900);ctx.restore();
    burst(cx,cy,cw*.42,seg(t,a+.1,.5),INK,8);
  }
  cap(t+SS[4]);
}

/* ---------- 6 · Finale (26.25 – 30) ---------- */
const R3=rnd(7),PT=Array.from({length:80},(_,i)=>({a:R3()*6.283,d:.7+R3()*.5,c:[SAND,CORAL,MINT,VIO2][i%4],z:.4+R3()*1.2,dl:R3()*.25}));
function s6(t){
  bg(INK);
  const cx=W/2,cy=H*.31,hit=VO[14].t-SS[5];
  const gr=ctx.createRadialGradient(cx,cy,0,cx,cy,S*.9);gr.addColorStop(0,`rgba(255,127,87,${.28*E.out(seg(t,hit,.8))})`);gr.addColorStop(1,'rgba(20,16,31,0)');ctx.fillStyle=gr;ctx.fillRect(0,0,W,H);
  PT.forEach(o=>{const s0=seg(t,o.dl*.4,hit*.85),p=E.io(s0),p0=E.io(Math.max(0,s0-.07)),D=Math.hypot(W,H)*o.d*.6;
    const x=cx+Math.cos(o.a)*D*(1-p),y=cy+Math.sin(o.a)*D*(1-p),x0=cx+Math.cos(o.a)*D*(1-p0),y0=cy+Math.sin(o.a)*D*(1-p0);
    ctx.globalAlpha=clamp(1-(t-hit)*6);ctx.strokeStyle=o.c;ctx.lineWidth=U*o.z*.6;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x,y);ctx.stroke()});
  ctx.globalAlpha=1;
  const rp=seg(t,hit,.8);if(rp>0&&rp<1){ctx.strokeStyle=SAND;ctx.lineWidth=(1-rp)*U*2.4;ctx.beginPath();ctx.arc(cx,cy,S*.9*E.expo(rp),0,7);ctx.stroke()}
  const sp=E.back(seg(t,hit,.6));if(sp>0)spark(cx,cy,S*.14*sp,t*.6+(1-sp)*2.5,CORAL);
  lay('CLAUDE',W*.15,W*.78,(c,x,i)=>{const s=E.elastic(seg(t,hit+.05+i*.06,.6));L(c,x,H*.6,(1-s)*(i%2?.5:-.5),s,SAND)});
  pill('claude.ai',W/2,H*.77,U*3.6,CORAL,INK,E.back(seg(t,2.1,.5)));
  cap(t+SS[5]);
}

const SCENES=[
  {dur:3.75,hud:SAND,wipe:CORAL,draw:s1},{dur:5.625,hud:SAND,wipe:CORAL,draw:s2},{dur:5.625,hud:INK,wipe:MINT,draw:s3},
  {dur:5.625,hud:SAND,wipe:MINT,draw:s4},{dur:5.625,hud:INK,wipe:SAND,draw:s5},{dur:3.75,hud:SAND,wipe:SAND,draw:s6}];

/* ---------- âm nhạc + SFX (giây tuyệt đối) ---------- */
function score(K){
  const {osc,nz,kick,hat,clap,bass,pluck,crash,boom,whoosh,blip,stab,space,dip,BT}=K,BAR=BT*4;
  space(.18);   // không gian chung của bus SFX: video công nghệ .06, sử thi .3, 0 là tắt
  const roots=[55,43.65,65.41,49],ch=[[220,261.63,329.63,440],[174.61,220,261.63,349.23],[261.63,329.63,392,523.25],[196,246.94,293.66,392]],pat=[0,1,2,3,2,1,2,3];
  const pent=[523.25,587.33,659.25,783.99,880,1046.5],A=(i,l)=>SS[i]+l;
  const pop=(t,f=700,v=.16)=>{osc('sine',f*.6,f*1.5,t,.002,.1,v*.8,.2);blip(t+.02,f*1.5,v*.6,.14)};
  const thud=(t,f=230,v=.45)=>{osc('sine',f,f*.3,t,.002,.13,v);blip(t,f*2.2,.1,.08)};
  const tick=(t,f=3800,v=.05)=>nz(t,.001,.018,'bandpass',f,f,v,3);
  const chime=(t,v=.13)=>[523.25,659.25,783.99,1046.5].forEach((f,i)=>blip(t+i*.05,f,v,.5));
  /* --- cảnh 1: xin chào --- */
  boom(0,1);nz(0,.002,.8,'highpass',3000,3000,.18,1,.3);osc('sawtooth',55,55,0,1.2,1.6,.15,.2,300);
  dip(.16);whoosh(0,.3,.25);boom(.28,.6,.4);[0,1,2,3,4].forEach(i=>blip(.3+i*.07,pent[i]*1.5,.08,.2,(i-2)*.4));
  pop(.6,800);for(let i=0;i<6;i++)thud(.54+i*.08,250-i*10);
  whoosh(VO[1].t,.4,.22);blip(2.1,1760,.07,.6);
  for(let k=0;k<4;k++)kick(BAR+k*BT,.5);
  /* --- chuyển cảnh --- */
  [3.75,9.375,15,20.625,26.25].forEach(b=>{whoosh(b-.5,.5,.16);dip(b-.12);crash(b,.2)});   // ranh giới = hơi gió + chũm, KHÔNG boom (boom chỉ cho cú đập hình & chốt cuối)
  /* --- lưới nhịp --- */
  for(let k=0;k*BT<30;k++){
    const t=k*BT,bar=Math.floor(k/4),rt=roots[bar%4],cn=ch[bar%4],sec=t<BAR?-1:t<3.75?0:t<9.375?1:t<15?2:t<20.625?3:t<26.25?4:5;
    if(sec<=0)continue;
    if(sec==1){kick(t,.9);hat(t+BT/2,.12);bass(t,rt,BT*.45,.4);bass(t+BT/2,rt*2,BT*.4,.3);for(let j=0;j<2;j++)pluck(t+j*BT/2,cn[pat[(k*2+j)%8]],.06)}
    if(sec==2||sec==4){kick(t,1);if(k%2==1)clap(t,.5);hat(t+BT/2,.14);hat(t+BT/4,.06);hat(t+BT*.75,.06);bass(t,rt,BT*.45,.42);bass(t+BT/2,rt*2,BT*.4,.3);for(let j=0;j<4;j++)pluck(t+j*BT/4,cn[pat[(k*4+j)%8]]*2,.08)}
    if(sec==3){if(k%2==0)kick(t,.75);hat(t+BT/2,.1);bass(t,rt,BT*.95,.35);pluck(t+BT/2,cn[pat[k%8]],.06);if(k%4==0)stab(t,BAR*.95,.05)}
    if(sec==5&&t>=VO[14].t-1e-6){kick(t,.95);if(k%2==1)clap(t,.45);hat(t+BT/2,.12);bass(t,rt,BT*.95,.4)}
  }
  /* --- cảnh 2: trò chuyện --- */
  pop(A(1,.29),750);pop(A(1,.67),600);
  for(let i=0;i<4;i++)blip(A(1,1.05+i*.25),480+i*70,.06,.1);
  pop(A(1,2.32),900,.18);[659.25,783.99,987.77].forEach((f,i)=>blip(A(1,2.34+i*.05),f,.1,.3));
  for(let i=0;i<43;i++)tick(A(1,2.45+i*.0605),3500+(i%3)*400,.04);
  for(let i=0;i<4;i++)pop(A(1,3.4+i*.18+.17),pent[i]*.8,.13);
  /* --- cảnh 3: 3 thẻ --- */
  [4,5,6].forEach((vi,i)=>{const a=VO[vi].t;whoosh(a-.15,.2,.18);boom(a+.1,.5,.2);pop(a+.2,500+i*150,.15);chime(a+.25,.07)});
  {const a=VO[4].t;for(let j=0;j<6;j++)blip(a+.35+j*.15+.1,600+j*60,.07,.08)}
  {const a=VO[5].t;for(let j=0;j<5;j++)thud(a+.3+j*.08+.19,300+j*50,.3);osc('sawtooth',300,1500,a+.7,.9,.1,.04,.4,2200)}
  {const a=VO[6].t;pop(a+.3+.1,1100,.12);for(let j=0;j<5;j++)tick(a+.5+j*.12+.1,4200,.07)}
  /* --- cảnh 4: 3 vòng --- */
  [VO[7].t+.55,VO[8].t,VO[9].t+.05].forEach((p,i)=>{pop(p+.05,420+i*120,.16);osc('sawtooth',300,1200,p,.9,.1,.05,.4,2000);chime(p+.9,.12);boom(p+.85,.4,.3)});
  /* --- cảnh 5: 4 thiết bị --- */
  whoosh(A(4,.1),.3,.2);[VO[10].t+.6,VO[11].t+.05,VO[12].t+.05,VO[13].t+.4].forEach((p,i)=>{whoosh(p-.1,.2,.14);pop(p+.2,pent[i]*.9,.17);thud(p+.2,200+i*30,.3)});
  nz(25.3,.85,.03,'bandpass',300,3000,.12,2);
  /* --- cảnh 6: finale --- */
  nz(26.3,.85,.03,'bandpass',300,6000,.4,2);osc('sawtooth',150,1400,26.3,.85,.05,.08,.3,3000);
  for(let j=0;j<10;j++)nz(VO[14].t-.45+j*.045,.001,.05,'bandpass',2000,2000,.1+.03*j,1);
  const h=VO[14].t;boom(h,1.1,1.1);crash(h,.5);stab(h,1.6,.12);kick(h,1);bass(h,55,2.5,.4);
  [261.63,329.63,392,523.25,659.25,783.99].forEach((f,i)=>{blip(h+.05+i*.06+.135,f,.15,.3);osc('sine',200,80,h+.05+i*.06+.135,.002,.1,.25)});
  pop(A(5,2.27),1200,.16);[0,2,4,7,9,12,14].forEach((s,i)=>blip(A(5,2.3+i*.055),1046.5*Math.pow(2,s/12),.09,.5));
  stab(28.125,1.6,.1);
}
