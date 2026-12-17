/* Scientific visual composition: spatial strands, SVG structure and restrained explanatory type. */
const PROJECT={title:'DNA — hai mạch, một cấu trúc',font:'Geist',bpm:90,dur:12,fps:30,captions:false,
  motion:{version:3,hud:'none'},renderPlans:[{engines:['three','svg','shader'],animation:'GSAP'},{engines:['three','svg','shader'],animation:'GSAP'}]};
const SS=[0,6],VO=[];
function setup(V){V.svg('base-pairs',`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
  <g fill="none" stroke-width="2"><path stroke="#63dab9" d="M10 20H95L115 40L95 60H10"/>
  <path stroke="#baadff" d="M230 20H145L125 40L145 60H230"/><path stroke="#e7f5fc" stroke-dasharray="3 5" d="M118 28V52"/></g></svg>`);}
function dnaFrame(T){
  const rig=V.object('dna',D=>{
    const scene=new D.Scene(),camera=new D.PerspectiveCamera(38,1,.1,50),group=new D.Group();scene.add(group);
    const a=new D.MeshStandardMaterial({color:0x63dab9,metalness:.25,roughness:.3});
    const b=new D.MeshStandardMaterial({color:0xbaadff,metalness:.25,roughness:.3});
    const links=new D.MeshStandardMaterial({color:0xddebf4,roughness:.6});
    const dots=[],bars=[];
    for(let i=0;i<34;i++){
      const pair=[new D.Mesh(new D.SphereGeometry(.095,16,12),a),new D.Mesh(new D.SphereGeometry(.095,16,12),b)];
      pair.forEach(x=>group.add(x));dots.push(pair);
      const link=new D.Mesh(new D.CylinderGeometry(.022,.022,1,12),links);group.add(link);bars.push(link);
    }
    scene.add(new D.AmbientLight(0xb7e9ff,1.7));const light=new D.DirectionalLight(0xffffff,3);light.position.set(2,4,5);scene.add(light);
    const back=new D.DirectionalLight(0x4444ff,3);back.position.set(-4,2,-4);scene.add(back);
    const state={turn:-.5,spread:0,z:8};return {scene,camera,group,dots,bars,state};
  });
  V.seek('dna-choreography',T,tl=>tl.fromTo(rig.state,{turn:-.5,spread:0,z:8},{turn:1.3,spread:0,z:6.4,duration:6,ease:'sine.inOut'},0)
    .to(rig.state,{turn:2.2,spread:.6,z:7,duration:2,ease:'power2.inOut'},6)
    .to(rig.state,{turn:3.4,spread:0,z:7.5,duration:4,ease:'sine.inOut'},8));
  const field=V.shader('dna-field',`uniform float uTime;varying vec2 vUv;void main(){vec2 p=vUv;
    float f=exp(-length((p-vec2(.66,.5))*vec2(1.,.7))*4.);
    gl_FragColor=vec4(vec3(.014,.026,.047)+f*vec3(.012,.045,.071),1.);}`);V.renderShader(field,T);
  for(let i=0;i<34;i++){
    const a=i*.34,y=(i-16.5)*.12,r=.75+rig.state.spread;
    const x=Math.cos(a)*r,z=Math.sin(a)*r;
    rig.dots[i][0].position.set(x,y,z);rig.dots[i][1].position.set(-x,y,-z);
    rig.bars[i].position.set(0,y,0);rig.bars[i].scale.y=2*r;
    rig.bars[i].quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(x,0,z).normalize());
  }
  rig.group.rotation.y=rig.state.turn;rig.camera.position.set(0,.25,rig.state.z);rig.camera.lookAt(0,0,0);
  V.render3D(rig.scene,rig.camera,{x:W*.34,w:W*.67,h:H});
  V.drawSVG('base-pairs',{x:W*.075,y:H*.66,w:U*25,h:U*8.33,alpha:.85});
  const local=T%6,p=E.out(seg(local,.18,.75));
  txt(T<6?'CẤU TRÚC / DNA':'HAI MẠCH / BỔ SUNG',W*.075,H*.24,U*1.5,'#63DAB9',p,500,'left');
  txt(T<6?'HAI MẠCH.':'XOẮN KÉP.',W*.075,H*.37,Math.min(U*6.7,W*.082),'#E7F5FC',p,500,'left');
  txt(T<6?'MỘT CẤU TRÚC.':'CẶP BAZƠ.',W*.075,H*.49,Math.min(U*5,W*.061),'#BAADFF',p,500,'left');
}
function s1(t){dnaFrame(t);}function s2(t){dnaFrame(t+6);}
const SCENES=[{dur:6,draw:s1},{dur:6,draw:s2}];
function score(K){K.space(.2);for(let i=0;i<8;i++)K.pluck(i*1.45,[130.81,196,164.81,261.63][i%4],1,.045);}
