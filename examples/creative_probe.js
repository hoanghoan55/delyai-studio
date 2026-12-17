/* Tiny integration fixture. Not used in generation prompts. */
function setup1(V){V.svg('s1-mark','<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="30" cy="30" r="28" fill="none" stroke="#63dab9" stroke-width="2"/></svg>');}
function probe(t){
  const r=V.object('probe',T=>{const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.1,20);camera.position.z=4;
    const mesh=new T.Mesh(new T.TorusKnotGeometry(.55,.14,64,12),new T.MeshNormalMaterial());scene.add(mesh);
    return {scene,camera,mesh,state:{turn:0}};});
  V.seek('probe-motion',t,tl=>tl.fromTo(r.state,{turn:0},{turn:TAU,duration:PROJECT.dur,ease:'none'},0));
  bg('#071525');r.mesh.rotation.y=r.state.turn;r.mesh.rotation.x=.3;
  V.render3D(r.scene,r.camera);V.drawSVG('s1-mark',{x:W*.07,y:H*.07,w:U*8,h:U*8});
}
function s1(t){probe(t);txt('CHUYỂN ĐỘNG',W*.5,H*.78,U*4,'#E7F5FC',1,500);}
function s2(t){probe(t+SS[1]);txt('CÓ KHÔNG GIAN',W*.5,H*.78,U*4,'#E7F5FC',1,500);}
const SCENES=[{dur:SS[1],draw:s1},{dur:PROJECT.dur-SS[1],draw:s2}];
function score(K){K.pluck(.2,220,.4,.04);K.pluck(SS[1]+.2,330,.4,.04);}
