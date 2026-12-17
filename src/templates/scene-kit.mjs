const safe = x => JSON.stringify(String(x ?? '').slice(0, 480));

function lineText(value, x, y, maxWidth, size, color = 'DK.tokens.paper', align = 'left') {
  return `R.ctx.save();R.ctx.fillStyle=${color};R.ctx.textAlign=${JSON.stringify(align)};R.ctx.font='700 '+${size}+'px "'+PROJECT.font+'"';R.ctx.fillText(${safe(value)},${x},${y},${maxWidth});R.ctx.restore();`;
}

function hook(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  return `function s${i + 1}(t){const w=R.W,h=R.H,p=Math.min(1,t/.55);bg(DK.tokens.ink);R.ctx.fillStyle=DK.tokens.accent1;R.ctx.globalAlpha=.12;R.ctx.beginPath();R.ctx.arc(w*.78,h*.4,h*.32,0,Math.PI*2);R.ctx.fill();R.ctx.globalAlpha=1;DK.badge('OPEN SOURCE',{x:w*.08,y:h*.13,w:w*.25,h:h*.07,alpha:p});${lineText(title,'w*.08','h*.48','w*.78','Math.min(w*.095,112)','DK.tokens.paper')}${lineText(scene.templateProps?.subhead || scene.visual,'w*.08','h*.62','w*.72','Math.min(w*.035,42)','DK.tokens.accent3')}R.ctx.fillStyle=DK.tokens.accent2;R.ctx.fillRect(w*.08,h*.76,w*.18*p,h*.012);}`;
}

function problem(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  return `function s${i + 1}(t){const w=R.W,h=R.H;bg('#F5F7FA');DK.heading(${safe(title)},{x:w*.08,y:h*.2,w:w*.78,size:Math.min(w*.07,78),color:DK.tokens.ink});DK.panel({x:w*.08,y:h*.3,w:w*.84,h:h*.4,color:'#101927'});${lineText(scene.templateProps?.subhead || scene.visual,'w*.13','h*.42','w*.7','Math.min(w*.042,46)','DK.tokens.paper')}${lineText('THE PROBLEM','w*.13','h*.62','w*.5','Math.min(w*.026,28)','DK.tokens.accent2')}`;
}

function proof(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  const stat = scene.templateProps?.stat || '';
  return `function s${i + 1}(t){const w=R.W,h=R.H;bg(DK.tokens.ink);${lineText(title,'w*.08','h*.2','w*.82','Math.min(w*.065,70)','DK.tokens.paper')}${stat ? `DK.stat(${safe(stat)},${safe(scene.templateProps?.label || scene.visual)},{x:w*.08,y:h*.43,w:w*.78,size:Math.min(w*.12,130)});` : `DK.panel({x:w*.08,y:h*.32,w:w*.84,h:h*.45,color:'#192638'});${lineText(scene.visual,'w*.14','h*.51','w*.7','Math.min(w*.048,52)','DK.tokens.accent1')}`}}`;
}

function use(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  const steps = scene.templateProps?.steps || [];
  return `function s${i + 1}(t){const w=R.W,h=R.H;bg('#EDF2F7');DK.heading(${safe(title)},{x:w*.07,y:h*.14,w:w*.84,size:Math.min(w*.06,66),color:DK.tokens.ink});DK.panel({x:w*.07,y:h*.24,w:w*.86,h:h*.58,color:'#101927'});${steps.slice(0, 3).map((step, n) => `DK.badge(${safe(String(n + 1).padStart(2, '0'))},{x:w*.12,y:h*${.34 + n * .13},w:w*.085,h:h*.065,alpha:1});${lineText(step,'w*.23',`h*${.39 + n * .13}`,'w*.6','Math.min(w*.033,38)','DK.tokens.paper')}`).join('')} }`;
}

function compare(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  const props = scene.templateProps || {};
  const left = (props.leftPoints || []).slice(0, 3), right = (props.rightPoints || []).slice(0, 3);
  const lines = Array.from({ length: Math.max(left.length, right.length, 1) }, (_, n) => {
    const landscapeY = .49 + n * .105, portraitIndex = n < 2 ? n : -1;
    const portraitLeft = portraitIndex < 0 ? '' : lineText(left[n] || 'Chưa có dữ kiện','w*.11',`h*${.36 + portraitIndex * .065}`,'w*.72','Math.min(w*.045,16)','DK.tokens.paper');
    const portraitRight = portraitIndex < 0 ? '' : lineText(right[n] || 'Chưa có dữ kiện','w*.11',`h*${.64 + portraitIndex * .065}`,'w*.72','Math.min(w*.045,16)','DK.tokens.paper');
    return `if(portrait){${portraitLeft}${portraitRight}}else{${lineText(left[n] || 'Chưa có dữ kiện','w*.105',`h*${landscapeY}`,'w*.34','Math.min(w*.026,30)','DK.tokens.paper')}${lineText(right[n] || 'Chưa có dữ kiện','w*.55',`h*${landscapeY}`,'w*.34','Math.min(w*.026,30)','DK.tokens.paper')}}`;
  }).join('');
  const verdict = props.verdict ? `DK.badge(${safe(props.verdict)},{x:portrait?w*.08:w*.24,y:portrait?h*.84:h*.83,w:portrait?w*.84:w*.52,h:portrait?h*.07:h*.075,alpha:1});` : '';
  return `function s${i + 1}(t){const w=R.W,h=R.H,portrait=h>w;bg('#F5F7FA');DK.heading(${safe(title)},{x:w*.07,y:portrait?h*.1:h*.14,w:w*.86,size:Math.min(w*.06,68),color:DK.tokens.ink});DK.panel({x:w*.07,y:portrait?h*.25:h*.3,w:portrait?w*.86:w*.42,h:portrait?h*.25:h*.47,color:'#101927'});DK.panel({x:portrait?w*.07:w*.51,y:portrait?h*.53:h*.3,w:portrait?w*.86:w*.42,h:portrait?h*.25:h*.47,color:'#101927'});if(portrait){${lineText(props.leftLabel || 'Lựa chọn A','w*.11','h*.30','w*.72','Math.min(w*.05,18)','DK.tokens.accent1')}${lineText(props.rightLabel || 'Lựa chọn B','w*.11','h*.58','w*.72','Math.min(w*.05,18)','DK.tokens.accent2')}}else{${lineText(props.leftLabel || 'Lựa chọn A','w*.105','h*.405','w*.34','Math.min(w*.034,38)','DK.tokens.accent1')}${lineText(props.rightLabel || 'Lựa chọn B','w*.55','h*.405','w*.34','Math.min(w*.034,38)','DK.tokens.accent2')}}${lines}${verdict}}`;
}

function close(scene, i) {
  const title = scene.templateProps?.headline || scene.name;
  const cta = scene.templateProps?.cta || '';
  return `function s${i + 1}(t){const w=R.W,h=R.H;bg(DK.tokens.ink);${lineText(title,'w*.1','h*.4','w*.8','Math.min(w*.085,92)','DK.tokens.paper','center')}${lineText(cta,'w*.12','h*.57','w*.76','Math.min(w*.04,44)','DK.tokens.accent1','center')}DK.badge('EXPLORE THE PROJECT',{x:w*.34,y:h*.72,w:w*.32,h:h*.075,alpha:1});}`;
}

const draw = { hook, problem, proof, use, compare, close };

export function compileTemplateScenes(storyboard, timeline, template) {
  if (!Array.isArray(storyboard?.scenes) || storyboard.scenes.length !== timeline?.scenes?.length) throw new Error('Template và timeline không khớp số cảnh');
  const allowed = new Set(template.sceneTypes), functions = [];
  storyboard.scenes.forEach((scene, i) => {
    const type = scene.templateType;
    if (!allowed.has(type) || !draw[type]) throw new Error(`Mẫu ${template.id} không hỗ trợ loại cảnh ${String(type)}`);
    functions.push(draw[type](scene, i));
  });
  const scenes = timeline.scenes.map((scene, i) => `{dur:${Number(scene.dur)},draw:s${i + 1}}`).join(',');
  return `${functions.join('\n')}\nconst SCENES=[${scenes}];\nfunction score(K){}`;
}
