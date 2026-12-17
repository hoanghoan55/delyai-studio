/* Hand-crafted engine demo, not a template injected into generation prompts. No invented offer/address. */
const PROJECT={title:'Một khoảng nghỉ thơm',font:'Geist',bpm:100,dur:15,fps:30,captions:false,
  motion:{version:3,hud:'none',camera:'motivated'},
  renderPlans:[0,1,2].map(()=>({engines:['three','shader','canvas2d','svg'],animation:'GSAP'}))};
const SS=[0,5,10],VO=[];
function setup(V){
  V.svg('seal',`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
    <defs><clipPath id="cut"><circle cx="90" cy="90" r="80"/></clipPath></defs>
    <g clip-path="url(#cut)" fill="none" stroke="#b99064" stroke-width="1.5">
      <circle cx="90" cy="90" r="77"/><circle cx="90" cy="90" r="69"/>
      <path d="M53 92 Q90 42 127 92 Q90 138 53 92Z"/><path d="M57 98 Q90 75 124 82"/>
      <path d="M83 36 Q99 46 86 58 M97 34 Q113 45 100 57"/>
    </g></svg>`);
}
function cafeRig(){return V.object('cafe',T=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,1,.1,100);
  const root=new T.Group();scene.add(root);
  const porcelain=new T.MeshPhysicalMaterial({color:0xe4d6ba,roughness:.24,metalness:.04,clearcoat:.8,clearcoatRoughness:.2});
  const pts=[new T.Vector2(.02,0),new T.Vector2(.58,0),new T.Vector2(.72,.13),new T.Vector2(.83,.7),new T.Vector2(.91,1.1),new T.Vector2(.87,1.14),new T.Vector2(.77,.7),new T.Vector2(.65,.18),new T.Vector2(.03,.16)];
  const cup=new T.Mesh(new T.LatheGeometry(pts,72),porcelain);cup.position.y=-.55;root.add(cup);
  const handle=new T.Mesh(new T.TorusGeometry(.37,.075,16,48,Math.PI*1.6),porcelain);
  handle.position.set(.87,.01,0);handle.rotation.z=-Math.PI*.8;root.add(handle);
  const rim=new T.Mesh(new T.TorusGeometry(.887,.019,16,80),new T.MeshStandardMaterial({color:0xb58b53,roughness:.27,metalness:.7}));
  rim.rotation.x=Math.PI/2;rim.position.y=.57;root.add(rim);
  const coffee=new T.Mesh(new T.CylinderGeometry(.79,.79,.025,64),new T.MeshPhysicalMaterial({color:0x372012,roughness:.15,clearcoat:1}));
  coffee.position.y=.40;root.add(coffee);
  const saucer=new T.Mesh(new T.CylinderGeometry(1.3,1.26,.075,80),porcelain);saucer.position.y=-.61;root.add(saucer);
  const beans=[];const material=new T.MeshStandardMaterial({color:0x633725,roughness:.48});
  for(let i=0;i<18;i++){
    const bean=new T.Mesh(new T.SphereGeometry(.12,16,12),material);bean.scale.set(1,.63,1.45);scene.add(bean);beans.push(bean);
  }
  const key=new T.DirectionalLight(0xffe6be,4);key.position.set(-3,5,4);scene.add(key);
  const edge=new T.DirectionalLight(0xb99162,3);edge.position.set(3,2,-3);scene.add(edge);
  const fill=new T.HemisphereLight(0xf8eddb,0x2c160d,2.4);scene.add(fill);
  const state={yaw:-.55,pitch:.12,zoom:5.7,lift:-.3,explode:0,orbit:0};
  return {scene,camera,root,rim,coffee,saucer,beans,state};
});}
function cafeFrame(T){
  const rig=cafeRig(),state=rig.state;
  V.seek('cafe-choreography',T,tl=>{
    tl.fromTo(state,{yaw:-.65,pitch:.16,zoom:6.8,lift:-.2,explode:0,orbit:0},
      {yaw:.45,pitch:.02,zoom:5.3,lift:0,explode:0,orbit:1,duration:5,ease:'power2.inOut'},0)
      .to(state,{yaw:1.6,pitch:.28,zoom:4.6,explode:1,orbit:2,duration:2,ease:'power3.inOut'},5)
      .to(state,{yaw:2.25,pitch:.06,zoom:5.1,explode:0,orbit:3,duration:2.6,ease:'power2.inOut'},7.4)
      .to(state,{yaw:3.5,pitch:.1,zoom:5.9,lift:0,orbit:4,duration:5,ease:'sine.inOut'},10);
  });
  const field=V.shader('cafe-field',`uniform float uTime; varying vec2 vUv;
    void main(){ vec2 p=vUv; float band=sin(p.x*6.0+p.y*3.0-uTime*.2)*.5+.5;
      vec3 a=vec3(.067,.044,.034), b=vec3(.17,.105,.069);
      float halo=exp(-length((p-vec2(.72,.5))*vec2(1.,.8))*3.1);
      gl_FragColor=vec4(mix(a,b,band*.27+halo*.73),1.); }`);
  V.renderShader(field,T);
  rig.root.rotation.set(state.pitch,state.yaw,0);rig.root.position.y=state.lift;
  rig.rim.position.y=.57+state.explode*.42;rig.coffee.position.y=.4+state.explode*.15;
  rig.saucer.position.y=-.61-state.explode*.3;
  rig.camera.position.set(0,1.35,state.zoom);rig.camera.lookAt(0,.0,0);
  for(let i=0;i<rig.beans.length;i++){
    const a=i*TAU/rig.beans.length+state.orbit*.5;
    const radius=1.75+state.explode*.45;
    rig.beans[i].position.set(Math.cos(a)*radius,Math.sin(a*2)*.22-.7,Math.sin(a)*radius);
    rig.beans[i].rotation.set(a*.4,a,a*.7);rig.beans[i].scale.set(.65,.4,.95);
  }
  const vertical=H>W;
  V.render3D(rig.scene,rig.camera,{x:vertical?0:W*.39,y:vertical?H*.16:0,w:vertical?W:W*.67,h:vertical?H*.62:H});
  V.drawSVG('seal',{x:W*.06,y:H*.075,w:U*9,h:U*9,alpha:.65});
}
function cafeType(t,small,a,b){
  const state=V.object('type-state:'+small,()=>({a:0,y:28}));
  V.seek('type-state-tl:'+small,t,tl=>tl.fromTo(state,{a:0,y:28},{a:1,y:0,duration:.85,ease:'power3.out'},.15));
  const left=W*.075,y=(H>W?H*.14:H*.39)+state.y;
  txt(small,left,y-U*6,U*1.25,'#B99871',state.a,500,'left');
  const size=Math.min(U*6.1,W*.082);
  txt(a,left,y,size,'#F3E9D7',state.a,500,'left');
  txt(b,left,y+size*1.23,size,'#F3E9D7',state.a,500,'left');
  txt('CÀ PHÊ / MỘT KHOẢNG NGHỈ',left,H*.83,U*1.25,'#B99871',.7,500,'left');
}
function s1(t){cafeFrame(t);cafeType(t,'01 / ĐỔI NHỊP','GIỮA NGÀY,','THỞ MỘT CHÚT.');}
function s2(t){cafeFrame(t+5);cafeType(t,'02 / CHẬM LẠI','MỘT LY.','MỘT KHOẢNG NGHỈ.');}
function s3(t){cafeFrame(t+10);cafeType(t,'03 / HẸN GẶP','QUÁN MỚI.','GHÉ THỬ TUẦN NÀY.');}
const SCENES=[{dur:5,draw:s1},{dur:5,draw:s2},{dur:5,draw:s3}];
function score(K){
  K.space(.16);
  const notes=[110,130.81,164.81,146.83];
  for(let i=0;i<12;i++){const t=i*1.2;K.pluck(t,notes[i%4],.95,.045);if(i%2===0)K.bass(t,notes[i%4]/2,1.05,.07);}
}
