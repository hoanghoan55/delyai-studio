## Family: ui
### Reusable HTML/UI presentation
For browser/app/code/terminal treatments, build the base panel with V.kit.ui and V.kit.drawUI. Follow render_plan.representation.treatment while keeping the project's palette/font/safe zones. Do not rebuild a full fixed-pixel website shell with custom V.html when these four variants express the scene. Use short prepared states and timeline highlights for actions; an app section can represent a task/form result without simulating live inputs. Custom V.html remains available for a layout the kit cannot express: explain that specific need in a code comment, obey the HTML sandbox, and size its drawn rectangle relative to W/H. Library examples are illustrative structure, not claims or fixed content. A real website should use verified screenshot/video assets when available; an invented panel is an illustration, not recorded evidence.
Register static states ONCE in setup(V), e.g.:
```js
V.kit.ui('s1-browser',{type:'browser',title:'Product overview',url:'example.com',heading:'One clear promise',body:'Explain this specific scene.',detail:'Verified detail or explicitly illustrative content'});
V.kit.ui('s2-app',{type:'app',title:'Workspace',sections:[{heading:'Create a task',body:'One visible action'},{heading:'Review',body:'Show the next state'}]});
V.kit.ui('s3-code',{type:'code',title:'Example',lines:['const result = compute(input);','show(result);']});
V.kit.ui('s4-terminal',{type:'terminal',title:'Terminal',lines:['npm install example'],result:'Illustrative result — use verified commands/results for real tutorials.'});
```
Draw the relevant key inside each scene:
```js
const p=Math.max(0,Math.min(1,t/.4));
V.kit.drawUI('s3-code',{x:W*.06,y:H*.16,w:W*.88,h:H*.56,progress:p,focus:{line:0,progress:p},callout:{text:'Short annotation',side:'bottom'}});
```
Code/terminal max 12 short lines, app max 4 sections. Split long snippets into prepared states; do not shrink whole web pages into portrait frames. Reserve subtitle space. Callouts stay outside the content region. All scene placement uses W/H fractions or a uniform design-space transform, never raw 1920/1080 coordinates in a differently sized viewport. Static HTML is flattened; CSS animations, DOM interaction and timers do not animate its internals. For event-driven highlights, use a REAL existing event id: progress is 0 while t < V.eventTime(id,{local:true}), otherwise clamp(V.eventElapsed(id,t)/.4). Pass progress directly to drawUI; do not hide the entire panel behind an additional animated opacity state. Keep the final state visible until scene end. Do not change audio event times or regenerate narration for visual fixes.

## Family: chart
### D3 with an editorial hierarchy
Use V.chart once during setup and V.drawChart during draw. Supported types: bar, line, area, donut. Data must come from cited facts or be explicitly labelled illustrative; never invent statistics. No data means use a qualitative diagram. Preserve supplied ordering and values; no automatic date interpolation. A bar axis includes zero. Donut accepts nonnegative values, shows their actual total and does not assume percentages.
```js
V.chart('s1-cost',{type:'bar',orientation:'horizontal',data:[{label:'A',value:10},{label:'B',value:6}],unit:'Illustrative units',takeaway:'B uses fewer units',source:'Illustrative dataset',emphasis:[1]});
V.chart('s2-trend',{type:'line',data:[{label:'Q1',value:2},{label:'Q2',value:5}],unit:'Illustrative units',takeaway:'A rising trend',source:'Illustrative dataset',emphasis:[1]});
V.chart('s3-scale',{type:'area',data:[{label:'Q1',value:2},{label:'Q2',value:5}],unit:'Illustrative units',takeaway:'Scale changes over time',source:'Illustrative dataset'});
V.chart('s4-share',{type:'donut',data:[{label:'A',value:6},{label:'B',value:4}],unit:'Illustrative units',takeaway:'Two contributions',source:'Illustrative dataset'});
// In the appropriate scene, use its own chart key and locked duration:
V.drawChart('s1-cost',{x:W*.06,y:H*.14,w:W*.88,h:H*.6,progress:Math.max(0,Math.min(1,t/.7))});
```
One takeaway per chart. Prefer horizontal bars for long names. Keep source and unit outside the plot. Typography/colours follow shared design. Diagnostics are warnings to improve composition; do not modify data, voice or video duration to silence them.

## Family: media
### Real image and footage presentation
Use files listed in visualAssets. Preserve sourceId/sourceURL/credit. Register assets via V.image/V.video in setup, then call V.kit.drawMedia. Never download media inside draw(t). Never present generated UI as a genuine capture. Use representation.mediaShot in/out/rate/fit and its warnings; do not blindly loop a short clip for a longer shot.
```js
// setup, only for verified files actually present in this project:
V.image('s1-photo','media/photo.png');
V.video('s2-demo','media/demo.webm');
// image scene (with device/3D frame, blur backdrop & interactive focus/popout/callout/cameraZoom):
V.kit.drawMedia('s1-photo',{kind:'image',role:'photo',x:W*.06,y:H*.14,w:W*.88,h:H*.6,treatment:'editorial',frameStyle:'perspective-3d',fit:'cover',motion:'gentle',progress:Math.max(0,Math.min(1,t/3)),focalPoint:{x:.5,y:.5},title:'One short observation',credit:'Provided source'});
// interactive screenshot scene inside macOS browser frame (spotlight + popout magnifier, cursor, or cameraZoom — IMAGES ONLY):
V.kit.drawMedia('s1-screen',{kind:'image',role:'screenshot',x:W*.06,y:H*.14,w:W*.88,h:H*.6,treatment:'editorial',frameStyle:'device-browser',chromeUrl:'demo.app',backdrop:'blur',fit:'contain',t:t,progress:Math.max(0,Math.min(1,t/1.2)),focus:{rect:{x:.12,y:.18,w:.42,h:.24},label:'Key feature',popout:true,zoom:1.35},spotlight:true,title:'Interactive inspection'});
// multi-step choreography panning smoothly across multiple anchors on an IMAGE:
V.kit.drawMedia('s1-walk',{kind:'image',role:'screenshot',x:W*.06,y:H*.14,w:W*.88,h:H*.6,frameStyle:'device-browser',fit:'contain',t:t,interaction:{steps:[{from:.35,to:2.1,mode:'camera-zoom',rect:{x:.08,y:.15,w:.38,h:.26},zoom:1.45,callout:'Overview'},{from:2.2,to:4.3,mode:'cursor-click',rect:{x:.64,y:.68,w:.22,h:.12},zoom:1.3,callout:'Export',eventId:'e_cta'}]}});
// video scene: CLEAN PLAYBACK ONLY (NO interaction/focus/spotlight/popout/cursor/callout overlays so clip info stays 100% readable; summarize video content via VO + outside title rail):
V.kit.drawMedia('s2-demo',{kind:'video',role:'screen-recording',x:W*.06,y:H*.14,w:W*.88,h:H*.6,t:t,in:0,out:4.5,rate:1.5,loop:false,preserveAudio:false,audioDb:-6,fit:'contain',frameStyle:'device-browser',backdrop:'blur',treatment:'editorial',title:'Summary outside frame'});
// before/after interactive slider comparing two images or videos:
V.kit.compareMedia('s1-before','s1-after',{x:W*.08,y:H*.16,w:W*.84,h:H*.58,progress:Math.min(1,t/2),labelBefore:'Trước',labelAfter:'Sau'});
```
Screenshot/screen-recording defaults to contain; do not stretch. Supported `frameStyle` values: `'device-browser'`, `'device-phone'`, `'perspective-3d'`. Pass `backdrop:'blur'` (or let auto-backdrop activate when aspect mismatches inside contain) so wide 16:9 demos look rich on 9:16 portrait canvases. Interaction options (`interaction`, `focus`, `spotlight`, `popout`, `cursor`, `callout`, `cameraZoom`) are supported strictly for **images** (`kind: 'image'`) — never layer interactive overlays onto **videos** (`kind: 'video'`); let videos play cleanly and present factual details via narration (VO) and external title strips. Photo gentle motion is bounded to 1.00–1.06 and is disabled for screenshots/videos. comparison = `compareMedia` or two drawMedia calls with separate rectangles. Text occupies a separate rail; never cover the subject. outputScale defaults to 1 because output is drawn at its actual pixel size; set it only when auditing a smaller preview for a larger export.
Do not place fake cursors or click highlights on videos; runtime disables overlay interactions on video clips so in-clip information is never obscured.

Hero rule: when a scene has verified media, the media is the protagonist. Give it the planned heroRect (>= 55% of the frame), keep the planned frameStyle (tall pages use device-phone, wide screens device-browser). For images, put callouts/focus/popouts inside `V.kit.drawMedia` rather than custom overlapping cards; for videos, keep the viewport clean and unobstructed and state in-video details outside the video rectangle. Never replace real media/comparisons with empty dark boxes containing triangle "play" icons. If a scene presents summary cards after a demo clip, fade out drawMedia before revealing the cards.
