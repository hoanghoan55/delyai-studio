# Creative Studio v3 — genuine Three.js + GSAP + SVG + GLSL

`V` is the current player's managed studio. `THREE` and `V.THREE` are real Three.js.
Assets/libraries load locally. No CDN or imports in generated code. Final canvas only composes layers for
preview, captions, validation and MP4; it does not limit how the visual is constructed.

`SCENES[i].draw(t)` receives LOCAL seconds from 0 to that scene's duration. In `s2(t)`, local time is `t`, NEVER `t - SS[1]`. Use `R.now` for absolute video seconds; `SS[i]` is already subtracted by the player. Semantic local times use `V.eventTime(id,{local:true})`.

## Scene resources
`V.object(key, T => object)` runs the factory once per project player. Return a rig with `scene`, `camera`,
meshes, materials and animation state. Use unique keys per scene unless continuity requires a shared rig.
Factories may use all core Three.js geometry/material/light/BufferGeometry/InstancedMesh APIs.
Do not create a WebGLRenderer yourself: the runtime shares one, resizes it and cleans up resources.
`V.render3D(scene, camera, {x=0,y=0,w=W,h=H,alpha=1})` renders a real WebGL layer then composites it.
Perspective aspect is set from the layer viewport. Set orthographic bounds yourself.
Optional render settings: `{shadows:true,toneMapping:'aces',exposure:1,bloom:0.35}`. Defaults on EVERY call are
shadows off, no tone mapping, exposure 1, bloom off; settings do not leak into other layers. Soft PCF shadows + managed. Call `V.environment('studio'|'warm'|'cyber')` inside a custom Three.js factory (sets `scene.environment`) for HDRI reflections on metals/glass.
`M.project3D()` remains available for lightweight diagrams, and does NOT count as a Three.js scene.

## Reusable craft components — V.kit
Use when suitable for the brief, adapt composition/materials/lighting yourself. No required style or quota.
Builders are cached by kind + stable key; options apply on FIRST call only. For animated changes mutate
the returned cached Object3D/material, assigning complete values from local t. Never append t to cache keys.
Theme defaults inherit PROJECT.palette. Override with `{theme:{paper,ink,accent,accent2,surface,metal,
screen,muted,border,shadow}}` (CSS colors; shadow is a Canvas color). Layout/text use the project's loaded font.

`const slots = V.kit.layout({side:'left',textFraction:.32})` reserves disjoint `{visual,text,stacked}`
pixel rectangles above captions and inside PROJECT.safe. Landscape uses columns; portrait/square stack
the visual above text. Options: `{x,y,w,h,gap,side:'left'|'right',textFraction:.2.. .5}`. Render the hero
into `slots.visual`, write short readable headings/body into `slots.text`, and pass the SAME visual
rectangle to V.project/label3D. This reserves space; it does not automatically move existing cards.
Avoid large opaque cards over the hero; shrink/remove a sparse box instead of fabricating statistics.

```js
const k = V.kit;
const stage = k.studio('s1-stage', {cameraMode:'perspective',fov:36,bloom:{strength:0.38,radius:0.35,threshold:0.78}});
const podium = k.pedestal('s1-podium', {variant:'cylinder',h:0.34,glowRim:true});
const chip = k.chip('s1-chip', {variant:'gpu',position:[0,podium.userData.topY,0],theme:{accent:PROJECT.palette.accent1}});
const atm = k.atmosphere3D('s1-atm', {count:44,lightCone:true});
stage.scene.add(k.stageBackdrop('s1-cyc', {preset:'gridStudio',stage}), podium, atm, chip);
atm.userData.update(t);
k.rig3DMotion(chip, {mode:'springAssemble',progress:Math.min(1,t/0.9)});
k.frame3D(stage, chip, {preset:'heroOrbit',fill:0.46,t,dur:5});
k.render(stage, {x:0,y:0,w:W,h:H});
k.callout3D(stage, chip.userData.parts.fanLeft, {label:'GPU Core',sub:'3D PBR + Studio Bloom',progress:Math.min(1,t/0.7)});
```

Six 3D builders (dimensions in world units, models stand at y=0). Every model accepts
`scale` as a number OR `[x,y,z]`, and `rotation:[x,y,z]` in radians (applied before `position`).
Materials are shared by content (same colour/metalness/roughness = same material), so do not mutate
a material you did not create; mutate the returned Object3D or its parts instead.
- `kit.studio(key,{span:5.2,target:[0,.8,0],cameraPosition:[5,4.2,6],lightPosition:[-3,7,5],
  lightColor:'#fff6ea',keyIntensity:4,fill:1.8,rimIntensity:2,shadowSize:1024,shadowExtent:6,exposure:1,env:'studio'|'warm'|'cyber'|false,cameraMode:'ortho'|'perspective',fov:38,bloom:0.36|{strength:0.38,radius:0.35,threshold:0.78},theme})`
  returns `{key,scene,camera,keyLight,fill,rim,span,target,renderOptions}`. Shadow size: 512/1024/2048; Bloom uses real WebGL HDR `EffectComposer` + `UnrealBloomPass`.
- `kit.stageBackdrop(key,{preset:'cyclorama'|'gridStudio'|'diorama'|'darkShowroom',stage,fog:true,color,topPreset,basePreset,w,d,thickness,ring,theme})`: curved studio infinity sweep (`cyclorama`/`gridStudio`/`darkShowroom`) or cutaway diorama slab (`diorama`, top surface `y=0`); excludes itself from hero bounds and adds grounded `contactShadow`.
- `kit.pedestal(key,{variant:'cylinder'|'roundedSlab'|'desk',h:0.34,radius:1.25,w,d,preset,glowRim:false,theme})`: display plinth or studio desk top (`podium.userData.topY`).
- `kit.atmosphere3D(key,{count:44,radius:4.5,lightCone:false,color,size,opacity,theme})`: deterministic floating dust motes + optional spotlight cone; call `atm.userData.update(t)` each frame.
- `kit.frame3D(stage, subject, {fill:0.46,preset:'heroOrbit'|'dollyReveal'|'lowDramatic'|'isometricPan'|'macroInspect'|'turntableShot',safeZone:'auto'|'top-title'|'center'|'bottom-caption',t,dur})`: auto-measures world `Box3` (respecting `9:16` vs `16:9` aspect & safe margins) so 3D heroes NEVER get clipped, microscopic, or collide with headlines/captions.
- `kit.rig3DMotion(targetObj, {mode:'springAssemble'|'explodedView'|'floatTurntable'|'rest',progress:1,amount:0,t,dropHeight:1.1})`: weighted deterministic multi-part choreography (`Box3`-safe during `springAssemble`), exploded sub-assembly, or hovering turntable.
- `kit.callout3D(stage, anchorObjOrPoint, {label,sub,side:'auto'|'left'|'right',occlusion:false,progress:1,light:false})`: projects 3D part center to screen space with an animated 45-degree elbow leader line and high-contrast rounded pill clamped inside `PROJECT.safe`.
- `kit.ground(key,{size:30,y:-.008,color,roughness:.9,shadowOnly:false,opacity:.2,theme})` returns Group with a real shadow receiver.
  `shadowOnly:true` receives only a translucent real shadow, blending over the Canvas background without a floor rectangle; pass `contactShadow:true` for a soft center grounding gradient.
- `kit.contactShadow(key,{size:3.2,opacity:.36,y:.003,color,theme})` returns a soft radial contact shadow disc for grounding floating 3D heroes.
- `kit.material(key, 'glass'|'frostedGlass'|'ceramic'|'anodized'|'brushedMetal'|'clay'|'matte'|'wood'|'fabric'|'stone'|'emissive', {color,bumpScale,flat:false,theme,...})` returns a commercial PBR `MeshPhysicalMaterial` with procedural micro-surface bump textures + Studio HDRI reflections.
- `kit.roundedBox(key,{w:1.4,h:1.4,d:1.4,radius:.16,preset:'ceramic'|'glass'|'frostedGlass'|'clay',material,position,rotation,scale,theme})` returns a smooth filleted block resting at `y=0`.
- `kit.model(instanceKey, preloadKey, {size:2.0,recolor:true,center:false,position,rotation,scale,theme})`: places a `.glb` model preloaded via `V.model(preloadKey)` in `setup(V)`, auto-centered, grounded at `y=0`, scaled to `size`, and contrast-aware recolored to `PROJECT.palette` (exposes sub-parts in `userData.parts`; supports uncompressed & Meshopt `.glb`).
- `kit.phone(key,{scale:1,position:[0,0,0],theme,material})`: 1.22×2.5×.18; layered screen, bezel, lens, buttons.
- `kit.chip(key,{variant:'chip'|'gpu',scale:1,position:[0,0,0],theme,material})`: board width 2.65 or 3.5;
  chip package/pins/traces or dual fan GPU housing. Detailed object, not a vendor-accurate product model.
- `kit.servers(key,{count:2,scale:1,position:[0,0,0],theme,material})`: count 1..4, each rack 1.22×2.76×.95.
- `kit.laptop(key,{scale,position,rotation,theme,material,lidAngle:-.12})`: 2.6×1.76 base + hinged lid.
  Parts: base, lid, lidShell, screen. Animate the lid with `parts.lid.rotation.x`.
- `kit.tile(key,{w:1.6,h:1,d:.12,radius:.14,scale,position,rotation,theme,material,faceColor})`:
  rounded slab with a flat `parts.face` plane for a logo, texture or V.drawImage layer.
- `kit.lights(key,scene,{target,fill,keyIntensity,lightPosition,lightColor,rimIntensity,shadowSize,shadowExtent,theme})`
  adds the SAME lighting rig studio() uses to a scene you built yourself. Use it instead of hand-rolling
  hemisphere/directional lights, so kit models and custom geometry share one look.

`material` overrides MeshStandardMaterial properties (e.g. roughness/metalness); prefer theme for colors.
Objects expose `userData.parts`: phone body/screen; chip board/package/lid/die; GPU board/housing/fanLeft/fanRight;
servers rack0/rack1 and led0-0 etc. Parts vary with variant/count. `.add()` onto stage.scene; no stage.add method.
`kit.render(stage,{x,y,w,h,alpha,span,shadows,toneMapping,exposure})` updates orthographic bounds to the viewport.
span is VERTICAL world extent. Recompose and choose a larger span for portrait or wide groups; it does not
automatically rearrange objects. Change camera.position/lookAt yourself for motivated camera movement.

Nine Canvas helpers, pixel bounds `{x,y,w,h}`, theme override and `progress:0..1` (default 1):
- `kit.bars({data:[{label:'A',value:12,color:'#...'}],title,unit,...bounds})`
- `kit.lineChart({data:[{label:'A',value:12}],title,unit,...bounds})`
  Signed numeric values use a zero-inclusive scale. Values are supplied facts, never auto-generated.
- `kit.flow({nodes:[{id:'a',label:'Input',x:0,y:.5},{id:'b',label:'Output',x:1,y:.5}],
  edges:[{from:'a',to:'b'}],packet:0..1,nodeWidth,nodeHeight,...bounds})`; node x/y are normalized 0..1.
- `kit.window({title,lines:['Heading','Row'],...bounds})`
- `kit.terminal({title,lines:['const value = 1;'],...bounds})`; explicit progress controls character reveal.
- `kit.panel({title,rows:[{label:'Mode',value:'Local'}],...bounds})`
- `kit.connector({from:[x,y],to:[x,y],packet:0..1,packetColor,width:2,head:9,color,progress:1})`;
  coordinates are absolute pixels; omit packet for a plain arrow. This helper has no bounding box.
- `kit.statRow({items:[{label:'Latency',value:'38',unit:'ms',color}],...bounds})`: label above, large
  number and unit on one baseline. Use for a single memorable figure instead of hand-built R.txt runs.
- `kit.progress({segments:4,at:0..1,title,label,doneColor,activeColor,...bounds})`: segmented step bar.
- `kit.focusTable({title,rows:[{title,sub,amount,fromStatus,toStatus}],activeRow,flipProgress,popMetric,p,...bounds})`:
  SaaS data table with selective dimming of non-active rows, glowing active row border, status pill flip (`⚠` → `✓`), and 3D pop-out metric.
- `kit.scanExtract({title,rows:[{label,value,highlight:true}],scanP,flyTo,flyP,p,...bounds})`:
  Document/receipt/schedule card with laser scan beam, auto-highlighted OCR extraction boxes and fly-to-target morph.
- `kit.stamp({text:'VERIFIED',col:'#34D399',angle:-7,x,y,size,p})`: angled rubber-stamp slam.
- `kit.tokenPills({title,items:[{text:'token',id:1024,col}],x,y,w,size,p})`: pastel token pills with monospace IDs.
- `kit.mixedTitle({kicker,lines:[{text,serif:false},{text,serif:true,col}],bgMarquee,x,y,w,align,p,t})`:
  Tri-Font editorial hero typography combining bold Sans, *Italic Serif* accent words, monospace kicker and optional background marquee.
- `kit.camFocus(t,stops,drawFn,opts)`: camera dolly zoom + pan to `stops:[{t,dur,x,y,w,h,zoom,dim,rimCol}]` with automatic selective spotlight dimming outside the focal box and glowing 1px focus rim.
- `kit.anchorMorph({fromX,fromY,fromR,fromCol,toX,toY,toR,toCol,brand,tagline,p})`: shared-anchor ring morph transition into brand lockup.

## Product Launch Minimal Kit — V.kit (Canvas2D)
Deterministic by `t`/`progress`; inherits `PROJECT.palette` (`accent1`/`accent2`/`accent3` = brand gradient). Off-white launch films: one hero per scene, proof visual for every VO sentence:
- `V.kit.launchBackdrop({tone:'light'|'dark',vignette,glow,paper})`: clean off-white (or near-black) launch canvas with optional glow.
- `V.kit.launchMesh({x,y,w,h,colors,t,radius,shape:'rect'|'circle',shadow,progress})`: animated brand mesh-gradient card or circle, returns `{rect}`.
- `V.kit.voiceOrb({cx,cy,r,colors,t,level?,rings,progress})`: recurring AI gradient orb; `level` defaults to `R.energy(R.now)` so it breathes with voiceover.
- `V.kit.transcriptReveal({x,y,w,text,line?,t,progress?,size,align,upcomingAlpha,latency,latencyLabel})`: word-by-word reveal; pass `line` (VO index) + scene-local `t` to lock onto real word clock `R.st`.
- `V.kit.chatThread({x,y,w,h,messages:[{side:'left'|'right',text,color?}],label,size,progress})`: crisp SaaS / WhatsApp / live-call chat bubbles revealing in sequence.
- `V.kit.benchmarkBars({x,y,w,h,data:[{label,value,highlight}],unit,title,caption,showValues,progress})`: comparison chart (highlighted bar dark, competitors muted gray).
- `V.kit.metricCounter({x,y,from,to,prefix,suffix,decimals,label,size,maxW,align,progress})`: animated count-up metric (e.g. `<150ms` + small caption `Median Latency`).
- `V.kit.wordTriad({words,cx,cy,size,pill,progress})`: kinetic tricolon ("Understand → Respond → Act"); active word big, earlier words shrink to pills.
- `V.kit.wireGlobe({cx,cy,r,labels,t,spin,tilt,progress})`: thin-line globe with language/region tags.
- `V.kit.brandLockup({name,partner?,sub?,cx,cy,size,maxW,progress})`: brand or `A × B` co-brand mask reveal + tagline.
- `V.kit.cardCarousel({cards:[{title,body,colors?}],focus?,progress,cardW,cardH,cy,t})`: horizontal gradient feature-card carousel.
- `V.kit.particleField({t,cols,progress,background,paper})`: dark dot field ("securely & at scale").
- `V.kit.codeType({x,y,w,h,lines,tone:'dark'|'light',numbers,cursor,t,progress})`: self-typing code card/snippet.
- `V.kit.morphRect(a,b,p)`: eased rect interpolation `{x,y,w,h}` to carry one element smoothly across shots/scenes (no hard cut).

```js
const K = V.kit;
K.launchBackdrop({ tone: 'light' });
K.voiceOrb({ cx: W * .5, cy: H * .34, r: Math.min(W, H) * .13, t, progress: E.out(seg(t, 0, .5)) });
K.transcriptReveal({ x: W * .12, y: H * .64, w: W * .76, text: VO[0]?.x || '', line: 0, t, align: 'center', latency: '<150ms', latencyLabel: 'Median Latency' });
```

## Illustrated Story Chronicle Kit — V.kit (Canvas2D)
Deterministic by `t`/`progress`; inherits `PROJECT.palette` (`paper`, `ink`, `accent1`, `accent2`). Bold-ink storybook biographies & historical chronicles (OverSimplified style) with multi-angle acting:
- `V.kit.storyBackdrop({preset:'farm'|'cabin'|'hearth'|'winter'|'gates'|'ridge'|'harbor'|'throne'|'parchment'|'standoffRoad'|'courtyard'|'warTent'|'forgeNight',t,groundY,horizonY,vanishX})`: illustrated bold-ink or 2.5D perspective environment backdrop, returns `{groundY,horizonY,vanishX}`.
- `V.kit.storyActor({style:'classic'|'stick',view:'full'|'closeup'|'back'|'overShoulder',side:'left'|'right',flip,x,y,h,size,skin,hair:'short'|'parted'|'wig'|'bonnet'|'tricorn'|'ponytail'|'bald'|'crownGold'|'crownSilver'|'helmet'|'hood',hairColor,outfit:'vest'|'coat'|'dress'|'ragged'|'scholar'|'modern'|'king'|'soldier'|'blacksmith'|'cloak',coatColor,vestColor,shieldColor,emotion:'neutral'|'serious'|'determined'|'sad'|'surprised'|'happy'|'angry'|'proud'|'nervous',sweat:false,longShadow:false,pose:'idle'|'point'|'write'|'crossed'|'handsBehind'|'wave'|'shiver'|'walk',prop:'none'|'quill'|'axe'|'scroll'|'spear'|'shield'|'sword'|'hammer'|'blueprint',lipSync:true,blink:true,breath:true,t,absT:R.now,progress})`: expressive 4-angle illustrated character or OverSimplified-style white-head cartoon rig synced to voiceover.
- `V.kit.storyCamera(t,{dur,fromZoom,toZoom,zoom,fromX,toX,panX,fromY,toY,panY,focusX,focusY,shake,progress},drawFn)`: deterministic 2D push/pull/pan camera wrapper.
- `V.kit.chapterCard({kicker,title,subtitle,bg:'#0D0D0D',gold:'#D99B26',progress})`: charcoal chapter slate with gold rule.
- `V.kit.placeDateTitle({place,year,x,y,maxW,size,placeColor,yearColor,backdrop,progress})`: typewriter establishing title (e.g. `Virginia,` + `1740`).
- `V.kit.storyPill({text,x,y,size,maxW,bg,border,ink,progress})`: crisp white editorial pill clamped to safe margins.
- `V.kit.traitPills({items:[],x,y,w,gap,rowGap,size,stagger,progress})`: staggered non-overlapping cluster of trait pills.
- `V.kit.storyChecklist({items:[{text,status:'cross'|'check'|'none'}],x,y,maxW,gap,size,progress})`: staggered vector red `✕` / green `✓` checklist.
- `V.kit.storyStamp({text,x,y,angle:-8,color,size,progress})`: angled double-bordered slam stamp (`KHÔNG ĐẠI HỌC`, `2 LẦN`).
- `V.kit.dialogueQuote({lines|text,x,y,maxW,size,align,backdrop,color,progress})`: floating multi-line micro-dialogue quote with safe line spacing.
- `V.kit.parchmentMap({x,y,w,h,pins:[{nx,ny,label,highlight}],route:[[nx,ny],...],progress})`: illustrated map with compass rose, dashed voyage route, and non-overlapping pins.
- `V.kit.symbolicStill({kind:'emptyChair'|'trunk'|'surveyTable'|'cherryTree'|'quillBook'|'ship'|'horse'|'anvil'|'blueprint',stamp?,x,y,size,progress})`: quiet emotional still-life, historical prop, or stamped blueprint illustration.
- `V.kit.armyFormation({mode:'perspective'|'birdseye',side:'both'|'left'|'right',rows:4,cols:6,horizonY,groundY,vanishX,leftColor,rightColor,spears:true,shields:true,t,progress})`: deterministic 2.5D cartoon army ranks along perspective lines.
- `V.kit.storyGlow({kind:'flare'|'candle'|'sunbeams'|'vignette',x,y,radius,color,intensity,rays,t,progress})`: deterministic 2.5D compositing light flare, warm forge/candle glow, sunbeams, or vignette.

```js
const K = V.kit;
K.storyCamera(t, { dur: 5, fromZoom: 1, toZoom: 1.07 }, () => {
  const { groundY } = K.storyBackdrop({ preset: 'gates', t });
  K.storyActor({ view: 'full', x: W * .3, y: groundY, h: H * .36, hair: 'short', outfit: 'vest', emotion: 'sad', t, absT: R.now });
  K.storyChecklist({ items: [{ text: 'Trường bên Anh', status: 'cross' }, { text: 'Đại học', status: 'cross' }], x: W * .68, y: H * .26, progress: clamp(t / 1.8, 0, 1) });
});
```

## Cartoon 2D & Articulated SVG Rigging — V.kit.svgRig + Comic FX
For lively 2D cartoon / mascot / Kurzgesagt / Duolingo style videos, NEVER draw a single static SVG sticker. Register articulated multi-part rigs ONCE in `setup(V)` / `setupN(V)` and animate their parts deterministically in `draw(t)`:
- `V.kit.svgRig(key, { viewBox:[0,0,400,400], parts:{ body:{svg:'<ellipse .../>', pivot:[200,320], z:1}, head:{svg:'...', parent:'body', pivot:[200,180], z:2}, eyes:{parent:'head', pivot:[200,140], z:3, states:{open:'...', blink:'...', happy:'...', surprised:'...'}}, mouth:{parent:'head', pivot:[200,175], z:4, states:{idle:'...', talk:'...', wide:'...', happy:'...'}}, rightArm:{svg:'...', parent:'body', pivot:[270,240], z:1} } })`:
  Each part accepts full `<svg>` OR bare inner SVG elements (auto-wrapped in `viewBox`), OR `{ logo:'claude', box:[80,70,240,240], fit:'contain', pivot:[200,190], z:1 }` (registered `V.logo` ID — including SVGL brand logos and user-uploaded `.svg` files) OR `{ image:'media/upload-....svg', box:[...], fit:'contain' }` OR `{ svgKey:'existing-vsvg-key', box:[...], fit:'contain' }` inside either part config or `states:{ ... }`. `parent` builds a hierarchical bone chain (rotating `body` or `head` moves child `eyes`, `mouth` & `arms` automatically). `pivot` accepts normalized `0..1` or viewBox pixels.
  Example turning a registered logo (`claude` or uploaded SVG) into an animated hero character: `{ body:{ logo:'claude', box:[85,75,230,230], pivot:[200,190], z:1 }, eyes:{ parent:'body', pivot:[200,175], z:2, states:{ open:'...', blink:'...' } }, mouth:{ parent:'body', pivot:[200,210], z:3, states:{ idle:'...', talk:'...', wide:'...' } }, leftArm:{ parent:'body', ... }, rightArm:{ parent:'body', ... } }`.
- `V.kit.cartoonMascot(key, { variant:'bot'|'bird'|'creator'|'spark', colors:{primary,secondary,body,skin,stroke,eye,eyeGlow} })`:
  Ready-to-animate multi-part cartoon character (inherits `PROJECT.palette` by default) with full `body`, `head`, `eyes` (`open/blink/happy/surprised/wink`), `mouth` (`idle/talk/wide/happy/oh`), `leftArm`/`rightArm` (or `leftWing`/`rightWing`).
- `V.kit.drawSvgRig(key, { x, y, w, h, fit:'contain', t, absT:R.now, lipSync:true, blink:true, breath:true, shadow:true, boil:false, squash:0, enter:{p,from:'pop'|'bottom'|'left'|'right'}, pose:{ head:{deg:Math.sin(t*3)*7}, rightArm:{deg:-28+Math.sin(t*6)*20}, eyes:{state:'happy'} } })`:
  Deterministic 60fps animation. `lipSync:true` automatically animates `mouth` in sync with active `VO` speech intervals; `blink:true` adds natural eye blinks; `breath:true` adds grounded breathing squash-and-stretch; `boil:true` adds 10fps cel-animation line boil. Records `'svg'` usage automatically.
- `V.kit.speechBubble({ x, y, w, h, text, style:'speech'|'thought'|'shout'|'pill', tail:'bottom-left'|'bottom-right'|'left'|'right'|'top'|'none'|[tx,ty], p, t, boil:false, bg, ink, stroke })`:
  Pop-in cartoon speech/thought/shout bubble with thick comic outline, hard shadow and Vietnamese auto-fit text (keep text concise; never duplicate runtime captions).
- `V.kit.comicBurst({ kind:'sparkle'|'starburst'|'exclamation'|'question'|'sweat'|'lightbulb'|'lightning'|'speedlines', x, y, size, p, t, color, stroke, text })`:
  Expressive cartoon reaction FX (e.g. `'lightbulb'` on insight, `'exclamation'` on surprise, `'sweat'` on overload, `'starburst'` with short accent word like `'WOW!'`, `'speedlines'` framing `{x,y,w,h}`).
- `V.kit.boilPath({ d, points, x, y, scale, fill, stroke, strokeWidth:4, progress:0..1, t, fps:10, boilAmp:1.6, shadow:false })`:
  Hand-drawn 10fps boiling vector path/polygon with stroke draw-on.
- `V.kit.cartoonStage({ x, y, w, h, style:'warm'|'sky'|'night'|'comic'|'studio', t, groundY:0.80, clouds:3, halftone:false })`:
  Clean flat-vector 2D cartoon backdrop with drifting clouds/twinkling stars, layered hills and grounded floor line.

2D helpers read their radii, stroke widths and type sizes from one internal token set, so the whole kit
looks like one system. Type follows the craft type scale; uppercase labels get positive tracking.

Canvas helpers clip to their bounds, fit text through R.txt/R.fit and never own the timeline. Reserve enough
space for legible text; reduce content instead of squeezing many labels. Choose meaningful animation from
semantic events or t; these helpers add no transitions, SFX or autonomous animation. Custom geometry, SVG,
shaders, textures and all existing primitives remain available for subjects outside this kit.

## Deterministic GSAP choreography
`V.seek(key, seconds, tl => { ... })` builds a real paused GSAP timeline once, then seeks it with suppressed
callbacks. Targets must be stable objects from a cached rig. First tween uses `fromTo` with explicit start
values; later steps should have fully specified endpoints. Example of API shape (not a design template):

Preferred API: `const state = V.animate('s1-motion', t, () => ({spread:0}),
  (tl, state) => tl.fromTo(state,{spread:0},{spread:1,duration:1.2},0));`
State factory and choreography run once per player, and the returned state has stable identity.
Never create `const rig = {...}` inside `s1(t)` and target it in `V.seek`: the cached timeline would
animate the first frame's rig while subsequent frames draw a different object. Validation rejects this.
Diagnostics name scene/function, line and timeline key. Patch that state declaration with V.object or
V.animate, retain the timeline and drawing, then rerun seek/order checks. Merely calling GSAP is not proof
of visible motion; the audit checks determinism, while art review must still check subject/payoff.

```js
const rig = V.object('s1-rig', T => ({ state:{x:0}, scene:new T.Scene(), camera:new T.PerspectiveCamera(40,1,.1,50) }));
V.seek('s1-motion', t, tl => tl.fromTo(rig.state,{x:0},{x:1,duration:1,ease:'power3.inOut'},0));
// Apply rig.state to objects, then render. Do not increment rotation/position per frame.
```

`V.timeline(key, tl => { tl.fromTo(stableState, {...}, {...}); })` returns the supplied paused
timeline if direct `.totalTime(t,true)` is needed. Add tweens to the callback's `tl`; never create or
return a separate `V.gsap.timeline()` inside that callback. Returning a separate timeline now throws:
it used to leave the managed timeline empty and opacity at zero, hiding the scene during export.
The stable-target rule applies to V.timeline as well as V.seek. Prefer V.animate to own both lifetimes.
No `play`, unpaused tweens, ticker, Date, performance, callback-driven updates or requestAnimationFrame.
Each draw must work at t=8, then t=1, then t=8 with identical output. Assign all animated object transforms
from sought values or analytic functions of t; reset scene state explicitly before drawing.

## Semantic clock and attached UI
`V.event(id)` returns a measured PROJECT.events entry; missing IDs throw. `V.eventTime(id)` gives absolute
seconds for visual/audio synchronization; `{local:true}` subtracts the current scene start for draw(t).
`V.eventElapsed(id,t)` returns scene-local seconds since that event, clamped to 0 before its timestamp. `V.eventRemaining(id)` returns remaining seconds until scene end. `V.eventProgress(id,t,desiredDur=0.55,hold=0.35)` registers the binding and returns deterministic `0..1` clamped so the animation finishes at least `hold` seconds before the scene cut.
It records the event binding for runtime validation. For each event with an SFX group, call it from the
owning scene's draw(t) and use that elapsed value to drive the matching visual action. The action must
remain at its initial state before the event and begin at elapsed 0; do not use a separate hard-coded offset.
`V.shotAt()` returns the active shot from PROJECT.shots. Shot boundaries do not restart voice clips.
Real uploaded-music sync (`music-rhythm.json`, `PROJECT.rhythm`, works for both uploaded BGM and embedded music inside uploaded Custom VO): call with zero args (auto uses absolute `R.now`, NEVER pass scene-local `t`):
`V.bgmBeat(t?, decay?)` (0..1 real beat pulse), `V.bgmBar(t?, decay?)` (0..1 bar downbeat), `V.bgmBass(t?)` (0..1 low-band bass energy), `V.bgmEnergy(t?)` (0..1 music RMS), `V.bgmDrop(t?, dur?)` (0..1 drop envelope), `V.bgmHit(t?, dur?)` (0..1 strong hit impulse).

`V.project(point,camera,{object,scene,occlusion:false,x:0,y:0,w:W,h:H})` maps a Vector3/array to canvas pixels.
With object, point is object-local; otherwise world coordinates. Use the SAME viewport as render3D.
Returns `{x,y,depth,visible,occluded}`; points behind/outside camera are invisible. `occlusion:true` requires
scene and raycasts visible meshes, excluding the source object's subtree. This is geometric occlusion,
not per-pixel transparency testing; use textures when text belongs ON a surface.
`V.label3D(text,point,camera,{...projectOptions,size,color,weight,alpha})` draws visible annotations through
runtime typography, so text/layout diagnostics can observe them. Hide labels when visible is false.

`V.texture(key,(ctx,width,height)=>{...},{width:512,height:512})` returns a cached THREE.CanvasTexture.
The helper clears pixels and restores context state each call; paint from absolute t/state. Assign it to
a mesh material map for phone/device UI, with UVs matching the physical screen. Do NOT imitate screen
content using arbitrary canvas overlay positions. Do not allocate new textures/materials each frame.
Fonts are loaded before setup. Dispose is managed by Studio. No document/window/import in generated code.

## SVG and local images
Declare `function setup(V){...}` in chunk 0 or per-scene `function setupN(V){...}` with assets for scene N.
Player awaits all setup functions and asset decoding before rendering.
`V.svg('s1-vector', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">...</svg>')`
supports paths, clipPath, masks, gradients and SVG filters. Static markup is decoded once at load;
move/reveal layers with GSAP, `ctx.clip` or transforms. Do not regenerate SVG every frame.
Script, external resources, foreignObject and SVG animation are rejected. Convert text to paths or use
runtime typography to keep local font consistency. Image URLs inside SVG are not supported.
`V.image(key, 'assets/product.png')` preloads an EXISTING file inside the current project folder.
`V.drawSVG(key,{x,y,w,h,fit:'contain',alpha,rotation})` / `V.drawImage(key,{...})` composite decoded layers.
Use `V.svg` + `V.drawSVG(..., {fit:'contain'})` (or `M.svgPath`) freely for crisp original vector icons, badges/emblems, UI glyphs, conceptual diagrams and illustrations that are NOT third-party trademarked logos.
Raster images default to `fit:'contain'`: preserve the whole screenshot and its aspect ratio.
`fit:'cover'` crops proportionally; choose `positionX/positionY` (0..1) to keep the relevant UI visible.
`fit:'stretch'` is explicit opt-in for decorative textures only. Never stretch screenshots, text or UI.
With just w or h, the other dimension follows the source aspect ratio. SVG keeps its legacy stretch default unless `fit:'contain'` is passed.
Use asset width/height to plan a readable panel; avoid extreme zoom above native pixel resolution.
Prefer a panel matching the screenshot aspect ratio. If a narrow panel makes the whole page unreadable,
use an intentional cover crop around the relevant detail, or give the screenshot a dedicated full scene.
rotation is radians around the top-left anchor. Wrap with ctx transforms to choose another anchor.
Missing assets fail validation; do not promise photo realism without real assets.

## Brand logos & Original Vector Icons/Badges
The repo ships a small registered logo set at `/assets/logos` (manifest.json). Use it when the video is
about a product, tool or model that has a real logo. This is the ONLY way to show a third-party logo.
- `V.logo('s1-claude', 'claude')` preloads a REGISTERED id; `V.drawLogo('s1-claude', {x,y,w,h,alpha,fit})`
  composites it. Ids are looked up in the manifest — an unknown id throws, it never builds a URL.
- NEVER redraw, trace, recolour or approximate a THIRD-PARTY trademarked brand logo with primitives, text, paths or `R.txt`.
  If the third-party id is not registered (or the prompt says none are installed), use a plain wordmark in the project font.
- Original vector icons, badges/emblems and conceptual symbols that are NOT third-party trademarked logos ARE allowed and encouraged via `V.svg` + `V.drawSVG(..., {fit:'contain'})` or `M.svgPath`.
- Keep the mark's aspect ratio (`fit:'contain'`), give it clear space, and never crop or stretch it.
  `PROJECT.palette` is not a licence to recolour someone else's mark.

## GLSL
`const rig = V.shader(key, fragmentShader, {uColor:{value:new THREE.Color('#123456')}});`
Fragment has `varying vec2 vUv; uniform float uTime; uniform vec2 uResolution;` (declare those used).
`V.renderShader(rig,t,{x,y,w,h,alpha})` updates uTime and uResolution and renders WebGL.
Use complete GLSL ES shader source, bounded loops and explicit uniforms. Shader compile errors fail.
Shaders may represent fluid, smoke, a field, material or atmosphere according to the topic.

## Contract and audit
SCENES entries remain `{dur,draw}`. PROJECT/SS/VO supplied by pipeline must not be redeclared.
Legacy projects use `function score(K){...}` for WebAudio (empty body is valid). When PROJECT.audioPlan is present, the runtime owns audio; omit score(K) and keep edits in the appropriate audio plan.
PROJECT.renderPlans are supplied from the storyboard: validator measures actual `V` render/seek calls
at several points per scene. Declaring `three` while using only M.project3D is rejected.
## HTML/CSS layouts
Declare HTML in setup: `V.html('s1-ui', {html:'<main><h1>Repo</h1></main>', css:'main{display:grid;grid-template-columns:1fr 1fr}', width:800, height:400})`.
Markup is self-contained and static: grid/flex, wrapping, tables, gradients and local project images are
supported. Scripts, event handlers, external resources, CSS animation/transitions are rejected. The project
font is embedded into the snapshot. The layer is cached; animate position/opacity with t/GSAP or prepare
multiple states instead of rebuilding markup every frame.
`V.drawHTML(key, {x,y,w,h,alpha,rotation})` composites the layout in normal draw order.

## Footage
Declare footage in setup: `V.video('s1-clip', 'media/demo.mp4')`. Only local project files; native source
audio stays muted because the soundtrack comes from the existing audio plan.
`V.drawVideo(key, {t, in:0, out, rate:1, loop:false, fit:'cover'|'contain'|'stretch', x,y,w,h,alpha,positionX,positionY})`
uses scene-local t to compute the source timestamp. Preview, validation and export must go through
`await player.drawFrame(t)` so decoded frames are prepared; legacy synchronous drawAt keeps working for
non-footage scenes. Missing preparation is an error, not a blank frame.
Video also defaults to contain. Website captures provide width/height/fps/duration in the inventory.
Keep screen recordings at rate:1, with t measured from the moment the panel appears. Do not loop a short
website clip through a long scene: hold its last frame (loop:false), then cut to a relevant still or detail.
Do not multiply t to rush UI scrolling; use a screenshot for a readable held UI. Use cover only for an
intentional crop with a clear focal region; never stretch website footage to fill a mismatched panel.

## Lottie and D3 charts
`V.lottie(key, dataOrLocalPath)` prepares a self-contained vector animation (no external images/fonts,
no expressions). `V.drawLottie(key, {t, loop:false, ...viewport})` seeks with goToAndStop on absolute
scene-local time; there is no independent playback clock.
`V.chart(key, {type:'bar'|'line'|'area'|'donut', data:[{label,value}], colors, fontSize})` + `V.drawChart(key, {progress:0..1, ...viewport})` (register `V.chart` once in `setup(V)` or inside `V.object(key + '-chart', () => { V.chart(...); return 1; })`, then draw per frame with `V.drawChart`)
draw data-driven geometry with D3 scales/shapes and Canvas text. Values must be finite; donut values must
be nonnegative. Values are supplied facts, never auto-generated. No autonomous D3 transitions.

## Contract and audit
SCENES entries remain `{dur,draw}`. PROJECT/SS/VO supplied by pipeline must not be redeclared.
Legacy projects use `function score(K){...}` for WebAudio (empty body is valid). When PROJECT.audioPlan is present, the runtime owns audio; omit score(K) and keep edits in the appropriate audio plan.
PROJECT.renderPlans are supplied from the storyboard: validator measures actual `V` render/seek calls
at several points per scene. Declaring `three` while using only M.project3D is rejected.
Engines: canvas2d | three | svg | shader | image | html | video | lottie | d3. Engine enums are capabilities, NOT style presets.
The whole core THREE API plus local `EffectComposer`/`UnrealBloomPass`/`OutputPass` HDR bloom and offline `MeshoptDecoder` for `.glb` assets (`V.model` / `assets/models`) are available offline. Lottie/D3 come from pinned local bundles (no CDN).
# Visual quality kits

New reusable APIs: `V.kit.ui(key,spec)` / `V.kit.drawUI(key,opts)`, `V.kit.drawMedia(key,opts)` and enhanced `V.chart` options `orientation,takeaway,unit,source,emphasis`. Engine-specific examples follow only when the storyboard uses that engine. Older APIs remain supported. Kits inherit project design; they are not mandatory fixed templates. Keep narration and timeline untouched when correcting visual diagnostics.

## Investigative Dossier (2.5D) & 3D Geo/Vault Kits
Available across all styles (deterministic by `progress`/`t`/`seed`, never `Math.random()`):
- 2.5D Canvas (`V.kit.*`): `deskBackdrop({tone:'desk'|'noir'|'paper'|'theme',spotlight,grid,t,progress})`, `dossierCard({code,title,tab,pin:'tack'|'clip'|'tape'|'none',photo:'silhouette'|{label},imageKey,rows,redactedLines,unredact,angle,progress})`, `markerHighlight({x,y,w,h,color,style:'chisel'|'underline',progress})`, `stampSlam({text,subtext,color,variant:'double'|'box'|'oval',angle,progress})`, `scatterSlips({items,layout:'scatter'|'fan'|'stack',pinLinks,highlightIndex,progress})`, `docTitleCard({kicker,title,question,source,variant:'noir'|'editorial'|'verdict',progress})`, `telemetryHud({coords,timestamp,caseId,label,ticker,t,progress})`.
- 3D Cached Rigs (`rig = V.kit.<name>(key, opts); rig.render({progress,t,...})` or `V.render3D(rig.scene, rig.camera, ...)`): `scaleVault3D(key,{cols,rows,layers,currency,strapColor,progress,t})`, `geoEarth3D(key,{lat,lon,toLat,toLon,zoom,sunAngle,progress,t})`, `geoCity3D(key,{river,heroColor,seed,progress,t})`. Project 3D anchor to 2D with `V.project(rig.targetWorld || rig.focusWorld, rig.camera, { scene: rig.scene })`.

## Stickman 2D Action & Blocky 3D Story Kits
- Stickman 2D (`stickman_cartoon`, `V.used('kit:stickman')` auto-recorded):
  - `V.kit.worldStage({preset:'poolside'|'street'|'office'|'park'|'arena'|'classroom'|'gym'|'beach'|'rooftop'|'subway'|'cafe'|'hospital'|'kitchen'|'forestNight'|'supermarket'|'cinema'|'podcastStudio'|'spaceDeck'|'concertStage'|'rainyBusStop', camX, camZoom, timeOfDay, t})` -> `{ groundY, horizonY }`.
  - `V.kit.desktopStage({variant:'day'|'dusk'|'cleanLight', menuTitle, dockBounceIndex, dockBounce, t})` -> `{ menuBarH, dockTopY, floorY, workRect }` (consistent macOS gradient wallpaper, Menu Bar & Dock across every scene).
  - `V.kit.desktopWindow({x, y, w, h, angle, title, lines, dark})` (macOS window with traffic lights; can tilt as a shield).
  - `V.kit.stickRig({x, y, scale, facing, pose, expression, t, accessory, accentColor, handProp, handPropAngle})` -> `{ headCenter, headTop, neck, leftHand, rightHand, hip, feet, bounds }`.
    - `pose`: `'idle'|'walk'|'run'|'jump'|'sit'|'lie'|'guard'|'punch'|'kick'|'shieldBlock'|'point'|'shrug'|'celebrate'|'fall'|'meditate'|'holdProp'`.
    - `expression`: `'happy'|'smile'|'worried'|'angry'|'shocked'|'smirk'|'grit'|'dizzy'|'sad'|'blank'|'crying'|'cool'`.
    - `handProp` / `V.kit.stickProp(kind, {x, y, scale, angle, t})`: `'broom'|'laptop'|'megaphone'|'umbrella'|'coffee'|'dumbbell'|'sword2d'|'phone2d'|'flashlight2d'|'guitar2d'|'pan'|'moneyBag'|'shield2d'|'briefcase2d'|'mic2d'|'camera2d'|'pizza2d'|'trophy2d'|'hammer2d'|'book2d'|'balloon2d'|'sign2d'`.
  - `V.kit.cartoonFx(type, {x, y, size, progress, t, count, mode})` (`'waterSplash'|'heatWaves'|'impactBurst'|'dustCloud'|'sweatDrop'|'dizzyStars'|'nightOverlay'|'motionSmear'|'virusSwarm'|'speedLines'|'explosionComic'|'heartPop'|'angerVein'|'moneyRain'|'sparkleShine'|'shockBolts'|'rainStreaks2d'`).
- Blocky 3D Story (`blocky_3d`, `V.used('kit:blocky3d')` auto-recorded):
  - `V.kit.stageBackdrop(key, { preset: 'officeDay'|'officeRainNight'|'classroom'|'cafeInterior'|'hospitalRoom'|'hauntedHallway'|'rooftopNight'|'vibrantDay'|'sunsetWarm'|'rainyNight'|'nightPark'|'alleyNight'|'studioStage'|'interiorRoom'|'cityStreet'|'obbySky'|'jailCell'|'arenaBattle'|'cyberLab'|'islandBeach', stage, rain })` (use `officeDay`/`officeRainNight`/`interiorRoom`/`cafeInterior`/`hospitalRoom`/`hauntedHallway` for interiors, `classroom` for classrooms, and `vibrantDay`/`rainyNight`/`nightPark`/`rooftopNight` for exteriors).
  - `actor = V.kit.blockyActor(key, { skinColor, hair:'bacon'|'spiky'|'long'|'cap'|'none', hairColor, outfit:'casual'|'office'|'luxury'|'guard'|'prison'|'goldArmor'|'shadow', hat:'crown'|'wizardHat'|'policeHat'|'headphones'|'chefHat'|'sunglasses'|'ninjaMask'|'visorHelmet'|'halo'|'beanie'|'glasses'|'doctorMirror'|'none', handItem:'sword'|'staff'|'lantern'|'moneyStack'|'phone'|'trophy'|'giftBox'|'key'|'katana'|'energyBlade'|'shield'|'flashlight'|'briefcase'|'coffeeCup'|'none', back:'backpack'|'wings'|'cape'|'jetpack'|'schoolBag'|'guitar'|'none', primaryColor, face:'neutral'|'happy'|'smug'|'sad'|'shocked'|'angry'|'cold'|'crying'|'hollow', position, stage: s })` + `setFace`, `setOutfit`, `setHat`, `setHandItem`, `setBack`.
  - `V.kit.poseBlockyActor(actor, pose, t)` (`'idle'|'walk'|'run'|'pointMock'|'kneel'|'armsCrossed'|'raiseHand'|'shiver'|'heroHover'|'celebrate'|'coverEars'|'bowApologize'|'cower'|'lookBack'`).
  - `V.kit.storyProp3D(key, kind, spec)` (`'mansionFacade'|'mansionGate'|'padlock'|'cake'|'sportsCar'|'rustyBike'|'bench'|'lamppost'|'crate'|'pineTree'|'campfire'|'signpost'|'jailBars'|'treasureChest'|'deskChair'|'cashRegister'|'shopStall'|'obbyPlatform'|'portalGate'|'policeCar'|'boulder'|'palmTree'|'portalAltar'|'serverRack'|'throne'|'laserGate'|'coffeeCounter'|'hospitalBed'|'vendingMachine'|'atmMachine'|'busStop'|'tombstone'`).
  - `panel = V.kit.holoPanel3D(key, {title, lines, accent, progress})` with `panel.userData.placeBeside(actor, {side:'above'|'right'|'left'})` (prefer `side:'above'` on 9:16 portrait so holograms never occlude faces/bodies).
  - `V.kit.dissolveObject3D(group, progress, { parentScene, color, emissive })`.
