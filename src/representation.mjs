import fs from 'node:fs';
import path from 'node:path';
import { chooseVisualTreatment } from './visual-treatment.mjs';
import { normalizeVisualAssetMetadata } from './visual-asset-metadata.mjs';
import { planMediaShot } from './media-shot-plan.mjs';
import { is2DIllustratedBrief, shouldSkipAutoWebCapture, reprobeProjectMedia } from './research.mjs';
import {
  assessAssetQuality, allowsAutoFetchedMedia, buildMediaDecisions, classifyAssetRole,
  isMandatoryAsset, isReferenceOnlyAsset, planUploadedUsage, sceneMediaFit,
} from './media-policy.mjs';
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase();
const PURE_2D_STYLE_IDS = new Set([
  'cartoon_2d', 'stickman_cartoon', 'story_chronicle', 'flat_vector', 'line_art', 'frame_by_frame',
  'playful_geo', 'bauhaus', 'pixel_art', 'shape_morph', 'liquid_motion',
]);
const AUTO_SEARCH_SKIP_BEATS = new Set(['hook', 'cta', 'memory', 'paradox']);
const isUploadedAsset = a => Boolean(a && Array.isArray(a.tags) && a.tags.includes('uploaded'));
const isBriefUrlAsset = a => Boolean(a && Array.isArray(a.tags) && a.tags.includes('brief-url'));
export const isAutoSearchAsset = a => Boolean(
  a && !isUploadedAsset(a) && !isBriefUrlAsset(a)
  && ((Array.isArray(a.tags) && a.tags.includes('auto-search')) || String(a.id || '').startsWith('research-'))
);
export function isPure2DStyle(sb = {}, brief = '') {
  const guides = Array.isArray(sb?.style_guides) ? sb.style_guides : [];
  if (guides.some(g => PURE_2D_STYLE_IDS.has(String(g || '').trim().toLowerCase()))) return true;
  if (PURE_2D_STYLE_IDS.has(String(sb?.style_id || '').trim().toLowerCase())) return true;
  const styleText = [sb?.style_id, sb?.style_name, sb?.creative?.direction, brief].filter(Boolean).join(' ');
  return is2DIllustratedBrief(styleText);
}
const kinds=['html','video','lottie','d3','three','svg','canvas2d','image','shader'];
const safeFile=s=>typeof s==='string'&&/^[a-zA-Z0-9_./ -]+$/.test(s)&&!s.startsWith('/')&&!s.split('/').some(p=>p==='..'||!p);
/** Only existing contained files are advertised to the model. A manifest adds semantic tags. */
export function readVisualAssets(dir, opts = {}) {
  const root=fs.realpathSync(dir), manifest=path.join(root,'visual-assets.json');let candidates=[];const warnings=[];
  if(fs.existsSync(manifest)){
    try{const parsed=JSON.parse(fs.readFileSync(manifest,'utf8'));candidates=Array.isArray(parsed)?parsed:parsed.assets;if(!Array.isArray(candidates))throw new Error('assets must be an array');}
    catch(e){return {assets:[],warnings:['visual-assets.json: '+e.message]};}
    if(candidates.some(a=>a?.probeFailed)){
      const reprobed=reprobeProjectMedia(root,opts);
      if(Array.isArray(reprobed)&&reprobed.length)candidates=reprobed;
    }
  }else{
    const scan=(folder,depth=0)=>{if(depth>3||candidates.length>=128)return;for(const ent of fs.readdirSync(folder,{withFileTypes:true})){
      if(ent.isSymbolicLink()||ent.name.startsWith('.')||['history','vo','audio-stems','critic','llm'].includes(ent.name))continue;
      const full=path.join(folder,ent.name),file=path.relative(root,full).split(path.sep).join('/');
      if(ent.isDirectory()){if(depth||['media','assets'].includes(ent.name))scan(full,depth+1);continue;}
      if(['out.mp4','preview.jpg','sheet.png'].includes(ent.name))continue;
      const ext=path.extname(file).toLowerCase();let kind=['.mp4','.mov','.m4v','.webm','.mkv'].includes(ext)?'video':['.png','.jpg','.jpeg','.webp','.svg'].includes(ext)?'image':null;
      if(ext==='.json'&&fs.statSync(full).size<2e6){try{const a=JSON.parse(fs.readFileSync(full,'utf8'));if(a.fr&&a.op&&Array.isArray(a.layers))kind='lottie';}catch{}}
      if(kind)candidates.push({id:file.replace(/[^\w-]+/g,'-'),kind,file,tags:[path.basename(file,ext)]});
    }};scan(root);
  }
  const ids=new Set(),assets=[];
  for(const a of candidates.slice(0,128)){
    try{
      if(!a||!safeFile(a.file)||!['video','image','lottie'].includes(a.kind))throw new Error('invalid file/kind');
      const real=fs.realpathSync(path.join(root,a.file));if(!real.startsWith(root+path.sep)||!fs.statSync(real).isFile())throw new Error('file outside project');
      const ext=path.extname(real).toLowerCase();if(a.kind==='video'&&!['.mp4','.mov','.m4v','.webm','.mkv'].includes(ext)||a.kind==='image'&&!['.png','.jpg','.jpeg','.webp','.svg'].includes(ext)||a.kind==='lottie'&&ext!=='.json')throw new Error('file extension does not match kind');
      const id=String(a.id||a.file).slice(0,160);if(ids.has(id))throw new Error('duplicate id');ids.add(id);
      const geometry={};
      for(const key of ['width','height','fps','duration'])if(Number.isFinite(a[key])&&a[key]>0)geometry[key]=a[key];
      const isLogo=a.role==='logo';
      const extra=normalizeVisualAssetMetadata(isLogo?{...a,role:'photo'}:a); warnings.push(...extra.warnings.map(w=>id+': '+w));
      const flags={...(typeof a.usable==='boolean'?{usable:a.usable}:{}),...(a.probeFailed===true?{probeFailed:true}:{})};
      assets.push({id,kind:a.kind,file:a.file,...geometry,...extra.metadata,...(isLogo?{role:'logo'}:{}),...flags,tags:(Array.isArray(a.tags)?a.tags:[]).map(s=>String(s).slice(0,100)).slice(0,16),description:String(a.description||'').slice(0,400)});
    }catch(e){warnings.push('Visual asset '+String(a?.id||a?.file||'?')+': '+e.message);}
  }
  return {assets,warnings};
}
/* Media must be about THIS scene. Two unique whole-word hits between the asset's own metadata and the
   scene's own text (never the video brief, which every scene shares) are required before an asset is
   auto-attached; an explicit assetId from the storyboard still wins. */
export const MIN_MEDIA_SCORE=2, MIN_AUTO_SEARCH_SCORE=3, MAX_AUTO_ASSET_SCENES=2, MAX_AUTO_SEARCH_SCENES=1;
export const isEligibleVisualAsset=a=>Boolean(a&&a.usable!==false&&!a.probeFailed&&a.role!=='logo');
const MEDIA_STOP=new Set([
  'uploaded','the','and','for','with','cua','cho','nay','khi','mot','cac','nhung','trong','duoc',
  'video','image','anh','png','jpg','jpeg','webp','screenshot','capture','auto','search','brief','url','website',
  'github','repo','repository','trang','giao','dien','man','hinh','san','pham','tinh','nang','ung','dung',
  'cong','cu','tool','tools','app','apps','web','mobile','demo','shorts','youtube','tiktok','reels',
  'free','mien','phi','dong','lam','tao','noi','dung','huong','dan','gioi','thieu','review','code','file','files',
  'star','stars','fork','forks','project','projects','du','an','online','kiem','tien','html','page','landing',
]);
const words=s=>new Set(fold(s).split(/[^a-z0-9]+/).filter(w=>w.length>2&&!MEDIA_STOP.has(w)));
const baseSourceKey = a => fold(a?.sourceURL || String(a?.id || '').replace(/-(?:image|video)$/i, '') || a?.file || '');
const assetMetaWords = a => {
  const segLabels = Array.isArray(a?.segments) ? a.segments.map(s => `${s.label || ''} ${s.action || ''}`) : [];
  const pool = [a?.id, a?.userNote, a?.vision?.summary, a?.vision?.subject, a?.description, (isBriefUrlAsset(a) ? a.sourceURL : ''), ...segLabels, ...(a?.tags || [])].filter(Boolean);
  return words(pool.join(' '));
};
export function chooseRepresentation(plan={}, {text='',sceneText=null,assets=[],aspect=16/9,shotDuration=5,usage=null,maxUses=Infinity,pure2D=false,hasBriefUrl=false,beat=''}={}) {
  const source=fold([plan.contentType,plan.focalEntity,plan.construction,plan.visibleEvent,text].join(' '));
  const sceneWords=words([plan.contentType,plan.focalEntity,plan.construction,plan.visibleEvent,sceneText??text].join(' '));
  const hint=typeof plan.representation==='string'?{kind:plan.representation}:plan.representation||{};
  const declared=Array.isArray(plan.engines)?plan.engines.filter(e=>kinds.includes(e)):[];
  const procedural=/\b(procedural|sin\b|sine|wave|waveform|am thanh|song am|particle|toan hoc|hinh hoc|canvas)\b/i.test(source);
  const ui=!pure2D&&!procedural&&(/\b(ui|github|readme|website|dashboard|saas|terminal|code|giao dien|man hinh|ung dung|van ban|text)\b/.test(source)||/https?:\/\//.test(source));
  const moving=/\b(thao tac|cuon|scroll|click|demo|walkthrough|quay man hinh|screen recording)\b/.test(source);
  const allowForStyle = a => {
    if (!isEligibleVisualAsset(a)) return false;
    // Media Policy: a file the user marked "chỉ tham khảo" or one with a hard quality defect never reaches a scene
    // on its own (a "bắt buộc" file always can).
    if (!isMandatoryAsset(a) && (isReferenceOnlyAsset(a) || assessAssetQuality(a, { aspect }).severity === 'hard')) return false;
    if (!pure2D) return true;
    // Pure 2D drawn/cartoon videos must NEVER pull in auto-captured webpage demos; only user uploads or explicit brief URLs.
    if (isUploadedAsset(a)) return true;
    if (hasBriefUrl && isBriefUrlAsset(a)) return true;
    return false;
  };
  const eligible = assets.filter(allowForStyle);
  const wordSourceSets = new Map();
  const distinctSources = new Set();
  for (const a of eligible) {
    const srcKey = baseSourceKey(a);
    distinctSources.add(srcKey);
    for (const w of assetMetaWords(a)) {
      let set = wordSourceSets.get(w);
      if (!set) { set = new Set(); wordSourceSets.set(w, set); }
      set.add(srcKey);
    }
  }
  const hasMultipleSources = distinctSources.size >= 2;
  const distinctiveWordsFor = a => {
    const set = new Set();
    for (const w of assetMetaWords(a)) {
      if (!hasMultipleSources || (wordSourceSets.get(w)?.size || 0) === 1) set.add(w);
    }
    return set;
  };
  const beatKey = fold(beat);
  const autoMediaAllowedHere = allowsAutoFetchedMedia({ beat, contentType: plan.contentType });
  const pick=target=>{
    if(hint.assetId){
      const exact = eligible.find(a=>(!target||a.kind===target)&&a.id===hint.assetId) || eligible.find(a=>a.id===hint.assetId);
      if (exact && !(isAutoSearchAsset(exact) && !autoMediaAllowedHere)) {
        const autoSearch = isAutoSearchAsset(exact);
        const cap = autoSearch ? Math.min(maxUses, MAX_AUTO_SEARCH_SCENES) : maxUses;
        const underCap = !usage || (usage.get(exact.id) || 0) < cap;
        let conflictingSubject = false;
        if (hasMultipleSources && sceneWords.size > 0) {
          const ownDist = distinctiveWordsFor(exact);
          const hitsOwn = [...ownDist].some(w => sceneWords.has(w));
          const hitsOther = eligible.some(other => baseSourceKey(other) !== baseSourceKey(exact) && [...distinctiveWordsFor(other)].some(w => sceneWords.has(w)));
          if (!hitsOwn && hitsOther) conflictingSubject = true;
        }
        if (underCap && !conflictingSubject) return exact;
      }
    }
    const distinctiveHitSources = new Set();
    if (hasMultipleSources) {
      for (const a of eligible) {
        const srcKey = baseSourceKey(a);
        for (const w of distinctiveWordsFor(a)) {
          if (sceneWords.has(w)) { distinctiveHitSources.add(srcKey); break; }
        }
      }
    }
    const scored=eligible.filter(a=>{
      if(a.kind!==target)return false;
      const autoSearch = isAutoSearchAsset(a);
      if (autoSearch && (AUTO_SEARCH_SKIP_BEATS.has(beatKey) || !autoMediaAllowedHere)) return false;
      const cap = autoSearch ? Math.min(maxUses, MAX_AUTO_SEARCH_SCENES) : maxUses;
      if (usage && (usage.get(a.id) || 0) >= cap) return false;
      return true;
    }).map(a=>{
      const allMeta = assetMetaWords(a);
      const autoSearch = isAutoSearchAsset(a);
      const srcKey = baseSourceKey(a);
      let weightedScore = 0;
      let distinctiveHits = 0;
      let sharedHits = 0;
      for (const w of allMeta) {
        if (!sceneWords.has(w)) continue;
        const df = wordSourceSets.get(w)?.size || 1;
        if (!hasMultipleSources || df === 1) {
          weightedScore += 1;
          distinctiveHits++;
        } else {
          weightedScore += autoSearch ? 0.35 : 0.7;
          sharedHits++;
        }
      }
      const minNeed = autoSearch ? MIN_AUTO_SEARCH_SCORE : MIN_MEDIA_SCORE;
      // Never cross-attach asset A via shared boilerplate when scene uniquely names asset B.
      const conflicting = distinctiveHitSources.size > 0 && !distinctiveHitSources.has(srcKey) && distinctiveHits === 0;
      const hasEnoughSignal = !hasMultipleSources || distinctiveHits >= 1 || (!autoSearch && sharedHits >= 3);
      const passes = weightedScore >= minNeed && !conflicting && hasEnoughSignal;
      const fit=a.width&&a.height?Math.min(aspect/(a.width/a.height),(a.width/a.height)/aspect):0;
      return {a,score:weightedScore,distinctiveHits,passes,fit};
    }).filter(x=>x.passes).sort((a,b)=>b.distinctiveHits-a.distinctiveHits||b.score-a.score||b.fit-a.fit)[0]?.a;
    if(scored)return scored;
    /* Only when the plan itself asked for this media kind and exactly one uploaded candidate exists. */
    const asked=hint.kind===target||declared.includes(target);
    const uploads=eligible.filter(a=>a.kind===target&&isUploadedAsset(a));
    return asked&&uploads.length===1&&(!usage||(usage.get(uploads[0].id)||0)<maxUses)?uploads[0]:undefined;
  };
  const sceneSource = fold([plan.contentType, plan.focalEntity, plan.construction, plan.visibleEvent, sceneText ?? text].join(' '));
  let kind=kinds.includes(hint.kind)?hint.kind:declared.find(e=>e!=='canvas2d');
  if(!kind){
    const isNoirOrStamp = /\b(doctitlecard|stampslam|dossiercard|scatterslips|title card|moc do|phan quyet|khep lai|ket lai|cau hoi mo|noir)\b/.test(sceneSource);
    const explicitChart = /\b(chart|bieu do|thi phan)\b/.test(sceneSource);
    if(pure2D)kind='svg';
    else if(plan.contentType==='data' || (/\b(data|chart|bieu do|thong ke|so lieu|thi phan)\b/.test(sceneSource) && (!isNoirOrStamp || explicitChart)))kind='d3';
    else if(ui)kind=moving&&pick('video')?'video':pick('image')?'image':'html';
    else if(/\b(footage|real-world|canh quay|doi thuc|du lich|mon an|phong canh)\b/.test(source))kind='video';
    else if(/\b(lottie|nhan vat 2d|icon dong)\b/.test(source))kind='lottie';
    else kind='canvas2d';
  }
  if(kind==='html'&&ui&&!hint.kind&&!declared.includes('html')){
    kind=moving&&pick('video')?'video':pick('image')?'image':'html';
  }
  let asset=pick(kind),fallback;
  if (asset && asset.kind !== kind) kind = asset.kind;
  if(['video','lottie','image'].includes(kind)&&!asset){
    fallback={requested:kind,assetId:hint.assetId||null,reason:pure2D
      ? 'Pure 2D drawn style omits auto-captured web demo media; use vector SVG/Canvas2D illustration.'
      : 'No matching local asset; acquire a file or use the fallback illustration.'};
    kind=pure2D?'svg':(ui?'html':'canvas2d');
  }
  const engines=[...new Set([...declared.filter(e=>!['video','lottie','image'].includes(e)||e===kind),kind])];
  let reason=fallback?fallback.reason:kind==='html'?'HTML/CSS for readable UI, code and text layout':kind==='d3'?'D3 scales/shapes for data-driven geometry':asset?'Use verified local '+asset.kind+' asset: '+asset.id:'Preserve the chosen visual construction: '+kind;
  const treatment=chooseVisualTreatment(plan,{kind,asset,aspect});
  if(hint.treatment?.variant&&hint.treatment.variant!==treatment?.variant)reason+='; incompatible treatment replaced by content-appropriate layout';
  const mediaShot=asset?planMediaShot(plan,{asset,shotDuration,aspect,text}):null;
  return {kind,engines,reason,...(treatment?{treatment}:{}),...(mediaShot?{mediaShot}:{}),...(asset?{assetId:asset.id,file:asset.file}:{}),...(fallback?{fallback}:{})};
}
export function planRepresentations(sb,{brief='',assets=[],aspect=16/9,durations=[]}={}) {
  const usage=new Map();
  const pure2D = isPure2DStyle(sb, brief);
  const hasBriefUrl = /https?:\/\//i.test(String(brief || ''));
  const skipAutoSearch = !hasBriefUrl && (pure2D || shouldSkipAutoWebCapture(brief));
  const visibleAssets = pure2D && !hasBriefUrl
    ? assets.filter(a => isUploadedAsset(a))
    : skipAutoSearch
      ? assets.filter(a => !isAutoSearchAsset(a))
      : assets;
  const select=(plan,text,sceneText,shotDuration=5,record=false,beat='')=>{
    const representation=chooseRepresentation(plan,{text,sceneText,assets:visibleAssets,aspect,shotDuration,usage,maxUses:MAX_AUTO_ASSET_SCENES,pure2D,hasBriefUrl,beat});
    if(record&&representation.assetId)usage.set(representation.assetId,(usage.get(representation.assetId)||0)+1);
    return {...plan,engines:representation.engines,representation};
  };
  return {...sb,visualAssets:visibleAssets,scenes:sb.scenes.map((s,i)=>{
    const duration=durations[i]||s.dur||5;
    const text=[s.name,s.visual,brief].join(' ');
    const sceneText=[s.name,s.visual,s.beat,...(s.lines||[]).map(l=>l?.say||l?.text||l?.x)].filter(Boolean).join(' ');
    return {...s,render_plan:select(s.render_plan,text,sceneText,duration,true,s.beat),
      ...(s.shots?.length?{shots:s.shots.map(shot=>({...shot,...select(shot,text,sceneText,Math.max(.1,(shot.to-shot.from)*duration),false,s.beat)}))}:{})};
  })};
}

/**
 * Place user-uploaded photos/videos (`tags` includes 'uploaded', excluding logos) into storyboard scenes
 * according to the Media Policy: by default every usable upload is placed, but a file that is unusable /
 * hard-low-quality / duplicate / marked "chỉ tham khảo" is NOT forced (and the reason is reported through
 * `decisions`), while a file the user marked "bắt buộc" is always placed.
 * Placement prefers scenes that suit the file's role (evidence/product/b-roll) and avoids Hook/CTA/abstract scenes.
 */
export function ensureUploadedAssetsAssigned(sb, { assets = [], aspect = 16 / 9, durations = [] } = {}) {
  const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
  const pool = Array.isArray(assets) ? assets : [];
  const usage = planUploadedUsage(pool, { aspect });
  const finish = (outSb, assigned) => ({
    sb: outSb,
    assigned,
    decisions: buildMediaDecisions({ storyboard: outSb, assets: pool, aspect }),
  });
  const required = pool.filter(a => {
    if (!a || !isUploadedAsset(a) || !['image', 'video'].includes(a.kind) || a.role === 'logo' || a.probeFailed) return false;
    const verdict = usage.get(a.id);
    if (!verdict || verdict.action !== 'use') return false;
    return isEligibleVisualAsset(a) || verdict.mandatory;
  });
  if (!scenes.length || !required.length) return finish(sb, []);

  const nextScenes = scenes.map(sc => ({
    ...sc,
    ...(sc.render_plan ? { render_plan: { ...sc.render_plan } } : {}),
  }));

  const usedAssetIds = new Set();
  const sceneHasAsset = nextScenes.map(sc => {
    const mainId = sc.render_plan?.representation?.assetId;
    if (mainId) usedAssetIds.add(mainId);
    if (Array.isArray(sc.shots)) {
      for (const sh of sc.shots) {
        if (sh?.representation?.assetId) usedAssetIds.add(sh.representation.assetId);
      }
    }
    return Boolean(mainId);
  });

  const missing = required.filter(a => !usedAssetIds.has(a.id));
  if (!missing.length) return finish(sb, []);

  const assigned = [];
  for (const asset of missing) {
    const meta = assetMetaWords(asset);
    const role = usage.get(asset.id)?.role || classifyAssetRole(asset);
    let bestIdx = -1;
    let bestRank = -Infinity;
    for (let i = 0; i < nextScenes.length; i++) {
      if (sceneHasAsset[i]) continue;
      const sc = nextScenes[i];
      const scText = [sc.name, sc.visual, sc.beat, sc.render_plan?.focalEntity, sc.render_plan?.visibleEvent, ...(sc.lines || []).map(l => l?.say || l?.text || l?.x)].filter(Boolean).join(' ');
      const scWords = words(scText);
      let hits = 0;
      for (const w of meta) if (scWords.has(w)) hits++;
      const isMiddle = nextScenes.length >= 3 && i > 0 && i < nextScenes.length - 1;
      const isHook = i === 0;
      const fit = sceneMediaFit(sc, { role, index: i, total: nextScenes.length });
      const rank = hits * 100 + (isMiddle ? 20 : isHook ? 0 : 10) + fit * 15 - i * 0.01;
      if (rank > bestRank) {
        bestRank = rank;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) continue;

    const target = nextScenes[bestIdx];
    const shotDuration = Math.max(0.2, Number(durations[bestIdx]) || Number(target.dur) || 5);
    const scText = [target.name, target.visual, target.beat, ...(target.lines || []).map(l => l?.say || l?.text || l?.x)].filter(Boolean).join(' ');
    const basePlan = target.render_plan || {};
    const treatment = chooseVisualTreatment(basePlan, { kind: asset.kind, asset, aspect });
    const mediaShot = planMediaShot(basePlan, { asset, shotDuration, aspect, text: scText });
    const engines = ['canvas2d', asset.kind];
    target.render_plan = {
      ...basePlan,
      engines,
      representation: {
        kind: asset.kind,
        engines,
        reason: `Auto-assigned required user-uploaded ${asset.kind} asset: ${asset.id}`,
        ...(treatment ? { treatment } : {}),
        ...(mediaShot ? { mediaShot } : {}),
        assetId: asset.id,
        file: asset.file,
      },
    };
    sceneHasAsset[bestIdx] = true;
    usedAssetIds.add(asset.id);
    assigned.push({ assetId: asset.id, kind: asset.kind, file: asset.file, sceneIndex: bestIdx });
  }

  if (!assigned.length) return finish(sb, []);
  const existingVa = Array.isArray(sb.visualAssets) ? sb.visualAssets : [];
  const seenVa = new Set(existingVa.map(a => a?.id).filter(Boolean));
  const mergedVa = [...existingVa];
  for (const a of required) {
    if (!seenVa.has(a.id)) {
      seenVa.add(a.id);
      mergedVa.push(a);
    }
  }
  return finish({ ...sb, scenes: nextScenes, visualAssets: mergedVa }, assigned);
}
