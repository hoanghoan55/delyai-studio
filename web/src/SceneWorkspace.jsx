import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { useS, reload, refreshProjects, selectProject, setView } from './state.mjs';
import './scene-workspace.css';
import SceneFields from './SceneFields.jsx';
import { VieNeuVoiceOptions, VoicePreviewMiniBtn } from './VoicePicker.jsx';

const names={title:'Tiêu đề',product:'Sản phẩm','problem-solution':'Vấn đề & giải pháp',comparison:'So sánh',statistic:'Số liệu',steps:'Các bước','media-caption':'Ảnh & chú thích',closing:'Kết thúc'};
const labels={headline:'Tiêu đề',subhead:'Dòng phụ',body:'Mô tả',problem:'Vấn đề',solution:'Giải pháp',left:'Nội dung bên trái',right:'Nội dung bên phải',value:'Giá trị',detail:'Diễn giải',items:'Các bước · mỗi dòng một mục',caption:'Chú thích',cta:'Lời kêu gọi',assetId:'Ảnh đã duyệt'};
const REEL_SKILLS=['logoBurst','kineticWord','wordSwap','bigStat','easingLines','shapeMorph','patternField','pointCloud3D','productHero','productFlow','commentCard','speedrampCurve','beforeAfterSplit','bwTwistZoom','tutorialFrame','outroLockup'];
const REEL_BG_KEYS=['dark','accent','paper','electric','pop'];
const requestKey=()=>crypto.randomUUID();

export function ReelBarStripEditor({ projectId, reelPlan, visualAssets = [], busy = false, onUpdated }) {
  const blocks = reelPlan?.blocks || [];
  const [selectedId, setSelectedId] = useState(blocks[0]?.id || 'b1');
  const activeBlock = blocks.find(b => b.id === selectedId) || blocks[0] || null;
  const [text, setText] = useState(activeBlock?.text || '');
  const [sub, setSub] = useState(activeBlock?.sub || '');
  const [bg, setBg] = useState(activeBlock?.bg || 'dark');
  const [skill, setSkill] = useState(activeBlock?.skill || 'kineticWord');
  const [locked, setLocked] = useState(Boolean(activeBlock?.locked));
  const [assetId, setAssetId] = useState(activeBlock?.userMedia?.assetId || activeBlock?.media?.assetId || '');
  const [clipIn, setClipIn] = useState(activeBlock?.userMedia?.in ?? activeBlock?.media?.in ?? '');
  const [clipOut, setClipOut] = useState(activeBlock?.userMedia?.out ?? activeBlock?.media?.out ?? '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!activeBlock) return;
    setText(activeBlock.text || '');
    setSub(activeBlock.sub || '');
    setBg(activeBlock.bg || 'dark');
    setSkill(activeBlock.skill || 'kineticWord');
    setLocked(Boolean(activeBlock.locked));
    setAssetId(activeBlock.userMedia?.assetId || activeBlock.media?.assetId || '');
    setClipIn(activeBlock.userMedia?.in ?? activeBlock.media?.in ?? '');
    setClipOut(activeBlock.userMedia?.out ?? activeBlock.media?.out ?? '');
  }, [activeBlock?.id, reelPlan]);

  if (!blocks.length) return null;
  const isProduct = skill === 'productHero' || skill === 'productFlow';
  const eligibleAssets = (visualAssets || []).filter(a => a && a.usable !== false && !a.probeFailed && a.role !== 'logo');

  const saveBlock = async () => {
    if (!activeBlock || saving || busy) return;
    setSaving(true);
    setErr('');
    try {
      const payload = {
        blockId: activeBlock.id,
        text,
        sub,
        bg,
        skill,
        locked: true,
        ...(isProduct && assetId ? {
          userMedia: {
            assetId,
            ...(clipIn !== '' && Number.isFinite(Number(clipIn)) ? { in: Number(clipIn) } : {}),
            ...(clipOut !== '' && Number.isFinite(Number(clipOut)) ? { out: Number(clipOut) } : {}),
          },
        } : {}),
      };
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/reel-block`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Không lưu được khối Showreel.');
      await onUpdated?.(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="reel-bar-strip" aria-label={`Dải ${reelPlan?.bars || 8} Ô Nhịp Showreel`}>
      <div className="scene-section-title">
        <h2>Dải {reelPlan?.bars || 8} Ô Nhịp Showreel ({reelPlan?.bpm || 128} BPM)</h2>
      </div>
      {err ? <div className="scene-alert" role="alert">{err}</div> : null}
      <div className="reel-bars-row" role="tablist">
        {blocks.map(b => (
          <button
            key={b.id}
            type="button"
            role="tab"
            aria-selected={b.id === activeBlock?.id}
            className={'reel-bar-chip' + (b.id === activeBlock?.id ? ' is-active' : '')}
            onClick={() => setSelectedId(b.id)}
          >
            <span className="num">Ô {b.bar}{b.span > 1 ? `-${b.bar + b.span - 1}` : ''}</span>
            <strong>{b.skill}</strong>
            <small>{b.text || b.chapter || ''} · {b.bg}{b.locked ? ' · Đã khóa' : ''}</small>
          </button>
        ))}
      </div>
      {activeBlock ? (
        <fieldset className="reel-block-editor" disabled={busy || saving}>
          <div className="scene-form-pair">
            <label>Kỹ năng hình
              <select value={skill} onChange={e => setSkill(e.target.value)}>
                {REEL_SKILLS.map(sk => <option key={sk} value={sk}>{sk}</option>)}
              </select>
            </label>
            <label>Màu nền
              <select value={bg} onChange={e => setBg(e.target.value)}>
                {REEL_BG_KEYS.map(k => <option key={k} value={k}>{k} ({reelPlan?.palette?.[k] || k})</option>)}
              </select>
            </label>
          </div>
          <div className="scene-form-pair">
            <label>Chữ chính (≤ 3 từ)
              <input value={text} onChange={e => setText(e.target.value)} placeholder="VD: CLAUDE CODE" />
            </label>
            <label>Chữ phụ (≤ 6 từ)
              <input value={sub} onChange={e => setSub(e.target.value)} placeholder="VD: trợ lý lập trình" />
            </label>
          </div>
          {isProduct ? (
            <div className="reel-product-media-picker">
              <label>Media cho khối sản phẩm
                <select value={assetId} onChange={e => setAssetId(e.target.value)}>
                  <option value="">-- Chọn ảnh / video sản phẩm --</option>
                  {eligibleAssets.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.id} ({a.kind}{a.duration ? ` · ${a.duration}s` : ''})
                    </option>
                  ))}
                </select>
              </label>
              <div className="scene-form-pair">
                <label>Điểm vào in (giây)
                  <input type="number" step="0.1" min="0" value={clipIn} onChange={e => setClipIn(e.target.value)} />
                </label>
                <label>Điểm ra out (giây)
                  <input type="number" step="0.1" min="0.1" value={clipOut} onChange={e => setClipOut(e.target.value)} />
                </label>
              </div>
            </div>
          ) : null}
          <label className="scene-check">
            <input type="checkbox" checked={locked} onChange={e => setLocked(e.target.checked)} />
            Khóa khối này (giữ nguyên khi AI viết lại kế hoạch)
          </label>
          <div className="scene-actions">
            <button type="button" className="scene-primary" onClick={saveBlock}>
              {saving ? 'Đang lưu…' : 'Lưu ô nhịp & Biên dịch lại'}
            </button>
          </div>
        </fieldset>
      ) : null}
    </section>
  );
}

export default function SceneWorkspace(){
  const s=useS(),state=s.sceneState,spec=state?.spec;
  const [catalog,setCatalog]=useState(null),[selected,setSelected]=useState(null),[draft,setDraft]=useState(null),[dirty,setDirty]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[instruction,setInstruction]=useState(''),[proposal,setProposal]=useState(null),[scope,setScope]=useState('video'),[consent,setConsent]=useState(false),[addType,setAddType]=useState('title'),[quality,setQuality]=useState('draft');
  const [quote,setQuote]=useState(null),[editing,setEditing]=useState(false);
  const [source,setSource]=useState({title:'',url:'',excerpt:''});
  const frame=useRef(null),[playhead,setPlayhead]=useState(0),[playing,setPlaying]=useState(false);
  useEffect(()=>{api.sceneCatalog(s.id).then(setCatalog).catch(e=>setError(e.message));},[s.id]);
  useEffect(()=>{if(!spec)return;const id=spec.scenes.some(v=>v.id===selected)?selected:spec.scenes[0].id;setSelected(id);setDraft(structuredClone(spec.scenes.find(v=>v.id===id)));setDirty(false);},[spec?.revision,selected]);
  useEffect(()=>{if(!s.busy)return;const timer=setInterval(()=>reload(s.id),1800);return()=>clearInterval(timer);},[s.busy,s.id]);
  useEffect(()=>{setPlaying(false);setPlayhead(0);},[state?.build?.buildId]);
  if(s.meta?.mode==='reel'||s.reelPlan?.blocks?.length){
    return <main className="scene-workspace" aria-label="Biên tập Showreel theo ô nhịp">
      <header className="scene-top"><div><button className="scene-back" onClick={()=>setView('explore')}>Thư viện</button><h1>{s.meta?.title||'Showreel của bạn'}</h1><p>{s.reelPlan?.blocks?.length||0} khối · {s.reelPlan?.bars||8} ô nhịp · {s.meta?.duration||15} giây</p></div></header>
      <ReelBarStripEditor projectId={s.id} reelPlan={s.reelPlan} visualAssets={s.visualAssets} busy={s.busy} onUpdated={()=>reload(s.id)} />
    </main>;
  }
  if(!spec)return <main className="scene-loading">{s.projectLoadError||'Đang tải dữ liệu cảnh…'}</main>;
  const automatic=s.meta.automatic;
  const busy=pending||s.busy,component=catalog?.components.find(c=>c.id===draft?.component.id),built=state.build&&!state.build.stale,canExport=built&&!dirty;
  const run=async(fn)=>{if(busy)return;setPending(true);setError('');setNotice('');try{const result=await fn();await reload(s.id);await refreshProjects();return result;}catch(e){setError(e.message+(e.details?.errors?' · '+e.details.errors.slice(0,2).join('; '):''));if(e.code==='STALE_REVISION')await reload(s.id);}finally{setPending(false);}};
  const command=commands=>run(()=>api.sceneAction(s.id,'scene-commands',{expectedRevision:spec.revision,commands}));
  const change=(key,value)=>{setDraft(d=>({...d,[key]:value}));setDirty(true);};
  const save=()=>{const commands=[];const old=spec.scenes.find(v=>v.id===draft.id);for(const [key,type,field] of [['props','set_props','values'],['variant','set_variant','variant'],['narration','set_narration','utterances']])if(JSON.stringify(old[key])!==JSON.stringify(draft[key]))commands.push({type,sceneId:draft.id,[field]:key==='props'?Object.fromEntries([...new Set([...Object.keys(old.props),...Object.keys(draft.props)])].map(k=>[k,draft.props[k]??null])):draft[key]});if(JSON.stringify(old.motion)!==JSON.stringify(draft.motion))commands.push({type:'set_motion',sceneId:draft.id,...draft.motion});if(commands.length)return command(commands);};
  const add=()=>{const c=catalog.components.find(c=>c.id===addType),props={};for(const [k,t] of Object.entries(c.props)){if(t.endsWith('?'))continue;if(t==='source'){if(!spec.sources.length){setError('Thêm nguồn số liệu trước khi dùng cảnh này.');return;}props[k]=spec.sources[0].id;continue;}if(t==='comparisonRows'){props[k]=[{label:'Tiêu chí',left:'Nội dung bên trái',right:'Nội dung bên phải'}];continue;}if(t==='asset'){if(!spec.assets.length){setError('Thêm ảnh trước khi dùng loại cảnh này.');return;}props[k]=spec.assets[0].id;continue;}props[k]=(t==='steps'||t==='benefits')?['Bước thứ nhất','Bước thứ hai']:k==='headline'?'Tiêu đề cảnh':k==='value'?'Số liệu có nguồn':'Nội dung của bạn';}return command([{type:'insert_scene',beforeSceneId:null,scene:{id:'s-'+requestKey(),component:{id:c.id,version:c.version,hash:c.hash},variant:c.variants[0],props,narration:[],timing:{targetSeconds:5,leadSeconds:.25,tailSeconds:.35},motion:{preset:'reveal',intensity:'normal'},locks:[]}}]);};
  const move=direction=>{const ids=spec.scenes.map(v=>v.id),i=ids.indexOf(selected),to=i+direction;if(to<0||to>=ids.length)return;[ids[i],ids[to]]=[ids[to],ids[i]];return command([{type:'reorder_scenes',sceneIds:ids}]);};
  const quoteMatches=quote&&quote.revision===spec.revision&&quote.instruction===instruction&&quote.scope===scope&&quote.selected===selected;
  const ask=()=>run(async()=>{const request={expectedRevision:spec.revision,instruction,sceneId:scope==='scene'?selected:null};if(!quoteMatches){const q=await api.sceneAction(s.id,'plan/preflight',request);setQuote({...q,revision:spec.revision,instruction,scope,selected,key:requestKey()});if(q.status==='needs_budget_choice')setError('Ngân sách AI cho video này đã đạt giới hạn. Bạn vẫn có thể sửa trực tiếp bằng biểu mẫu.');return;}const r=await api.sceneAction(s.id,'plan',{...request,idempotencyKey:quote.key});if(r.status==='needs_budget_choice')setError('Ngân sách AI chưa đủ. Bạn vẫn có thể sửa bằng biểu mẫu.');else{setProposal(r);setQuote(null);}});
  const preview=async action=>{try{const p=frame.current?.contentWindow?.__p;if(!p){setError('Bản xem trước đang tải.');return;}if(action==='play'){if(playing){p.pause();setPlaying(false);}else{await p.play();setPlaying(true);}}else {await p.seek(+action);setPlayhead(+action);}}catch(e){setError(e.message);}};
  return <main className="scene-workspace" aria-label="Biên tập video theo cảnh">
    <header className="scene-top"><div><button className="scene-back" onClick={()=>setView('explore')}>Thư viện</button><h1>{s.meta.title||'Video của bạn'}</h1><p>{spec.scenes.length} cảnh · {spec.settings.targetSeconds} giây · Bản lưu {spec.revision}{dirty?' · Có thay đổi chưa lưu':''}</p></div><div className="scene-actions">{busy?<button onClick={()=>api.sceneAction(s.id,'cancel',{}).then(()=>setNotice('Đang dừng tại ranh giới bước hiện tại…')).catch(e=>setError(e.message))}>Dừng tác vụ</button>:null}<button disabled={busy||dirty} onClick={()=>setEditing(v=>!v)}>{editing?'Xem video':'Chỉnh sửa cảnh'}</button><button hidden={!editing} disabled={busy||dirty||!state.previousRevision} onClick={()=>run(()=>api.sceneAction(s.id,'undo',{expectedRevision:spec.revision,revision:state.previousRevision}))}>Hoàn tác</button><button hidden={!editing} disabled={busy||dirty} onClick={()=>run(()=>api.sceneAction(s.id,'build',{expectedRevision:spec.revision,consentTts:consent,idempotencyKey:requestKey()}))}>{s.busy?'Đang xử lý…':'Dựng xem trước'}</button><button hidden={!editing} className="scene-primary" disabled={busy||!canExport} onClick={()=>run(()=>api.sceneAction(s.id,'render',{expectedRevision:spec.revision,buildId:state.build.buildId,quality}))}>Xuất video</button></div></header>
    {error||s.meta.sceneError?.message ? <div className="scene-alert" role="alert">{error||s.meta.sceneError.message}<button onClick={()=>run(()=>api.sceneAction(s.id,'dismiss-error',{}))}>Đã hiểu</button></div>:null}
    {notice?<p role="status">{notice}</p>:null}{state.conversion?<details className="scene-details"><summary>Báo cáo chuyển đổi từ video cũ</summary>{state.conversion.losses.map((v,i)=><p key={i}>{v}</p>)}</details>:null}
    <section className="scene-automatic" aria-label="AI tự tạo video">
      <div><h2>{busy?'AI đang tạo video':automatic?.state==='complete'&&!state.output?.stale?'Video đã sẵn sàng':'Để AI dựng video cho bạn'}</h2>
      <p>{busy?(({planning:'Đang viết nội dung và chọn cảnh',building:'Đang tạo giọng đọc và dựng cảnh',rendering:'Đang xuất MP4'})[automatic?.phase]||'Đang chuẩn bị video…'):'AI tự viết nội dung, chọn bố cục và chuyển động, tạo giọng đọc rồi xuất MP4. Bạn có thể chỉnh từng cảnh sau.'}</p>
      {!busy?<small>Thao tác tạo video có thể tính phí AI/TTS và luôn chịu giới hạn ngân sách hiện có.</small>:null}</div>
      {!busy?<div className="scene-actions"><button className="scene-primary" disabled={dirty} onClick={()=>run(()=>api.sceneAction(s.id,'automatic',{expectedRevision:spec.revision,idempotencyKey:requestKey(),consentTts:true,quality}))}>{automatic?.state==='complete'?'Tạo lại bằng AI':'Tạo video tự động'}</button>
      {automatic?.plannedRevision===spec.revision&&['failed','cancelled','interrupted'].includes(automatic.state)?<button disabled={dirty} onClick={()=>run(()=>api.sceneAction(s.id,'automatic',{expectedRevision:spec.revision,idempotencyKey:requestKey(),consentTts:true,resume:true,quality}))}>Tiếp tục dựng đã lập</button>:null}</div>:<ol className="scene-auto-steps">{[['planning','Nội dung và cảnh'],['building','Giọng đọc và dựng'],['rendering','Xuất video']].map(([phase,label])=><li key={phase} aria-current={automatic?.phase===phase?'step':undefined}>{label}</li>)}</ol>}
    </section>
    <div className={'scene-columns'+(editing?'':' scene-automatic-columns')}>
      <section className="scene-list" aria-label="Danh sách cảnh"><h2>Nội dung video</h2><ol>{spec.scenes.map((v,i)=><li key={v.id}><button aria-pressed={selected===v.id} disabled={dirty||busy} onClick={()=>setSelected(v.id)}><span className="num">{String(i+1).padStart(2,'0')}</span><span><strong>{v.props.headline}</strong><small>{names[v.component.id]} · {v.timing.targetSeconds}s{v.locks.length?' · Đã khoá':''}</small></span></button></li>)}</ol><div className="scene-add"><label>Thêm cảnh<select value={addType} disabled={busy||dirty} onChange={e=>setAddType(e.target.value)}>{catalog?.components.map(c=><option key={c.id} value={c.id}>{names[c.id]}</option>)}</select></label><button disabled={busy||dirty||spec.scenes.length>=24||!catalog} onClick={add}>Thêm vào cuối</button></div></section>
      <section className="scene-editor" aria-label="Nội dung cảnh">
        {draft?<><div className="scene-section-title"><h2>{names[draft.component.id]}</h2><span>{spec.scenes.findIndex(v=>v.id===selected)+1} / {spec.scenes.length}</span></div><fieldset disabled={busy}>
          {component?<SceneFields scene={draft} component={component} spec={spec} onChange={props=>change('props',props)}/>:null}
          <label>Lời đọc · mỗi dòng một câu<textarea rows={4} disabled={draft.locks.includes('narration')} value={draft.narration.map(u=>u.text).join('\n')} onChange={e=>{const rows=e.target.value?e.target.value.split('\n'):[];change('narration',rows.map((text,i)=>({id:draft.narration[i]?.text===text?draft.narration[i].id:'u-'+requestKey(),text})));}}/><small>Để trống để làm cảnh không lời. Sửa chữ trên màn hình không tạo lại lời đọc.</small></label>
          <div className="scene-form-pair"><label>Bố cục<select aria-label="Bố cục" value={draft.variant} disabled={draft.locks.includes('variant')} onChange={e=>change('variant',e.target.value)}>{component?.variants.map(v=><option key={v} value={v}>{v==='editorial'?'Biên tập':'Nhấn mạnh'}</option>)}</select></label><label>Chuyển động<select aria-label="Chuyển động" value={draft.motion.preset} disabled={draft.locks.includes('motion')} onChange={e=>change('motion',{...draft.motion,preset:e.target.value})}><option value="reveal">Xuất hiện</option><option value="pan">Dịch chuyển nhẹ</option><option value="still">Tĩnh</option></select></label></div>
          <div className="scene-actions"><button className="scene-primary" disabled={!dirty} onClick={save}>Lưu cảnh</button><button disabled={!dirty} onClick={()=>{setDraft(structuredClone(spec.scenes.find(v=>v.id===selected)));setDirty(false);}}>Bỏ thay đổi</button></div><small>Lưu cảnh không gọi AI hoặc TTS.</small>
        </fieldset><details className="scene-details"><summary>Thứ tự và khoá nội dung</summary><div className="scene-actions"><button disabled={busy||dirty} onClick={()=>move(-1)}>Lên trước</button><button disabled={busy||dirty} onClick={()=>move(1)}>Xuống sau</button><button disabled={busy||dirty||spec.scenes.length===1||draft.locks.includes('remove')} onClick={()=>command([{type:'remove_scene',sceneId:selected}])}>Xoá cảnh</button></div>{['props','narration','variant','motion','remove','order',...Object.keys(component?.props||{}).map(k=>'props.'+k)].map(k=><label className="scene-check" key={k}><input type="checkbox" checked={draft.locks.includes(k)} disabled={busy||dirty} onChange={e=>command([{type:'set_locks',sceneId:selected,fields:e.target.checked?[...draft.locks,k]:draft.locks.filter(v=>v!==k)}])}/>Khoá {({props:'nội dung',narration:'lời đọc',variant:'bố cục',motion:'chuyển động',remove:'xoá cảnh',order:'thứ tự'})[k]||k.replace('props.','')}</label>)}</details></>:null}
      </section>
      <aside className="scene-preview" aria-label="Xem trước và xuất"><h2>Xem trước</h2>{built?<><div className={'scene-frame scene-frame-'+spec.settings.format}><iframe ref={frame} title="Bản xem trước video" src={state.build.previewUrl} onLoad={()=>{const win=frame.current?.contentWindow;let attempts=0;const ready=setInterval(()=>{if(win?.__ready){clearInterval(ready);win.__p.seek(.8);win.__p.on((t,p)=>{setPlayhead(t);setPlaying(p);});const canvas=win.document.querySelector('canvas');canvas.style.width='100%';canvas.style.height='auto';}else if(win?.__error||attempts++>120){clearInterval(ready);setError(win?.__error||'Không tải được bản xem trước');}},250);}}/></div><div className="scene-playback"><button onClick={()=>preview('play')}>{playing?'Tạm dừng':'Phát thử'}</button><input aria-label="Vị trí xem trước" type="range" min="0" max={spec.settings.targetSeconds} step=".1" value={playhead} onChange={e=>preview(e.target.value)}/><span className="num">{playhead.toFixed(1)}s</span></div></>:<div className="scene-preview-empty"><strong>{state.build?.stale?'Nội dung đã thay đổi':'Chưa có bản xem trước'}</strong><p>{state.build?.stale?'Dựng lại để xem đúng bản lưu hiện tại.':'AI sẽ dựng bản xem trước và xuất video tự động. Bạn không cần chọn từng cảnh.'}</p></div>}
        {state.output?<a className="scene-download" href={state.output.url} download>{state.output.stale?'Tải bản xuất trước':'Tải video MP4'}</a>:null}
        <details className="scene-details"><summary>Thiết lập video</summary><label>Tỉ lệ khung<select disabled={busy||dirty} value={spec.settings.format} onChange={e=>command([{type:'set_settings',values:{format:e.target.value}}])}><option value="youtube">Ngang 16:9</option><option value="tiktok">Dọc 9:16</option><option value="square">Vuông 1:1</option></select></label>{!spec.settings.voice?<label>Thời lượng mục tiêu (giây)<select disabled={busy||dirty} value={[15,30].includes(+spec.settings.targetSeconds)?+spec.settings.targetSeconds:15} onChange={e=>command([{type:'set_settings',values:{targetSeconds:+e.target.value}}])}><option value={15}>15 giây</option><option value={30}>30 giây</option></select></label>:<label>Thời lượng mục tiêu (giây)<input type="number" min="10" max="120" defaultValue={spec.settings.targetSeconds} key={spec.settings.targetSeconds} disabled={busy||dirty} onBlur={e=>{if(+e.target.value!==spec.settings.targetSeconds)command([{type:'set_settings',values:{targetSeconds:+e.target.value}}]);}}/></label>}<label>Phong cách<select disabled={busy||dirty} value={spec.theme.id} onChange={e=>command([{type:'set_theme',themeId:e.target.value,version:1}])}>{catalog?.themes.map(t=><option key={t.id}>{t.id}</option>)}</select></label><label className="scene-check"><input type="checkbox" disabled={busy||dirty} checked={spec.settings.captions} onChange={e=>command([{type:'set_settings',values:{captions:e.target.checked}}])}/>Hiện phụ đề</label><label>Giọng đọc<select value={spec.settings.voice?.provider||''} disabled={busy||dirty} onChange={e=>command([{type:'set_settings',values:{voice:e.target.value?{provider:e.target.value,voiceId:s.ttsVoiceSel||s.defaultTtsVoice||'Hải Đăng',speed:1}:null}}])}><option value="">Chưa chọn · video không lời</option><option value="default">VieNeu (mặc định)</option>{s.ttsProviders?.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>{spec.settings.voice?<><div className="vp-scene-field"><label htmlFor="scene-vieneu-voice">Giọng đọc AI</label><div className="vp-scene-row"><select id="scene-vieneu-voice" value={spec.settings.voice.voiceId} disabled={busy||dirty} onChange={e=>{if(e.target.value!==spec.settings.voice.voiceId){const picked=(s.ttsVoices||[]).find(v=>v.id===e.target.value);command([{type:'set_settings',values:{voice:{...spec.settings.voice,voiceId:e.target.value,...(picked?.provider?{provider:picked.provider}:{})}}}]);}}}><VieNeuVoiceOptions s={s} includeNoTts={false} includeDefault={false} missingVoiceId={spec.settings.voice.voiceId}/></select><VoicePreviewMiniBtn showLabel voiceId={spec.settings.voice.voiceId} defaultVoice={s.defaultTtsVoice||'Hải Đăng'} provider={(s.ttsVoices||[]).find(v=>v.id===spec.settings.voice.voiceId)?.provider||spec.settings.voice.provider||''}/></div></div><label className="scene-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Cho phép tạo các câu giọng đọc mới khi dựng · có thể tính phí TTS</label></>:null}<label>Chất lượng xuất<select value={quality} onChange={e=>setQuality(e.target.value)}><option value="draft">30 fps</option><option value="smooth">60 fps</option><option value="studio">60 fps · lấy mẫu chuyển động</option></select></label></details>
        <details className="scene-details"><summary>Ảnh của video · {spec.assets.length}</summary><label>Thêm ảnh PNG, JPEG hoặc WebP · tối đa 1 MiB<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||dirty} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>1048576){setError('Ảnh tối đa 1 MiB.');return;}const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});run(()=>api.sceneAction(s.id,'assets',{expectedRevision:spec.revision,data}));e.target.value='';}}/></label>{spec.assets.map(a=><img className="scene-asset-thumb" key={a.id} src={'/projects/'+s.id+'/'+a.file} alt={a.id}/>)}</details><details className="scene-details"><summary>Nguồn nội dung · {spec.sources.length}</summary>{spec.sources.map(v=><p key={v.id}><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></p>)}{['title','url','excerpt'].map(k=><label key={k}>{({title:'Tên nguồn',url:'Đường dẫn nguồn',excerpt:'Dữ kiện đã kiểm chứng'})[k]}<input value={source[k]} onChange={e=>setSource(v=>({...v,[k]:e.target.value}))}/></label>)}<button disabled={busy||dirty||!source.title||!source.url||!source.excerpt} onClick={()=>run(async()=>{await api.sceneAction(s.id,'sources',{expectedRevision:spec.revision,...source});setSource({title:'',url:'',excerpt:''});})}>Thêm nguồn</button></details><section className="scene-ai"><h2>Nhờ AI đạo diễn</h2><p>AI đề xuất thay đổi. Bạn xem và áp dụng sau.</p><label>Phạm vi<select disabled={busy||dirty} value={scope} onChange={e=>setScope(e.target.value)}><option value="video">Nội dung toàn video</option><option value="scene">Chỉ cảnh đang chọn</option></select></label><label>Yêu cầu<textarea aria-label="Yêu cầu" rows={3} maxLength={12000} value={instruction} onChange={e=>setInstruction(e.target.value)} placeholder="Ví dụ: rút ngắn lời đọc của cảnh này"/></label><button disabled={busy||dirty||!instruction.trim()||(quoteMatches&&quote.status!=='ready')} onClick={ask}>{quoteMatches?'Tạo đề xuất chỉnh sửa':'Ước tính đề xuất AI'}</button><small>Bạn có thể sửa trực tiếp bằng biểu mẫu bất cứ lúc nào.</small></section>
      </aside>
    </div>
    {proposal?<section className="scene-proposal" aria-label="Xem đề xuất AI"><div><h2>Đề xuất thay đổi</h2><p>Dựa trên bản lưu {proposal.baseRevision}. Nội dung hiện tại được giữ cho tới khi áp dụng.</p><div className="scene-diff"><div><h3>Trước</h3>{[].concat(proposal.before).map(v=><article key={v.id}><strong>{v.props.headline}</strong><p>{Object.values(v.props).filter(x=>typeof x==='string').slice(1).join(' · ')}</p><small>{v.narration.map(u=>u.text).join(' ')}</small></article>)}</div><div><h3>Sau</h3>{[].concat(proposal.after).map(v=><article key={v.id}><strong>{v.props.headline}</strong><p>{Object.values(v.props).filter(x=>typeof x==='string').slice(1).join(' · ')}</p><small>{v.narration.map(u=>u.text).join(' ')}</small></article>)}</div></div><div className="scene-actions"><button disabled={busy||proposal.baseRevision!==spec.revision} className="scene-primary" onClick={()=>run(async()=>{await api.sceneAction(s.id,'proposals/apply',{expectedRevision:spec.revision,proposalId:proposal.proposalId});setProposal(null);})}>Áp dụng đề xuất</button><button disabled={busy} onClick={()=>setProposal(null)}>Bỏ đề xuất</button></div></div></section>:null}
  </main>;
}

export function LegacyWorkspace(){const s=useS(),[conversion,setConversion]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);return <main className="scene-legacy"><button className="scene-back" onClick={()=>setView('explore')}>Thư viện</button><h1>{s.meta.title||s.meta.brief||'Video cũ'}</h1><p>Video này dùng hệ thống dựng trước đây. Chuyển thành bản mới để biên tập bằng cảnh.</p>{s.hasVideo?<video controls src={'/projects/'+s.id+'/out.mp4'}/>:<img alt="Bản xem trước video cũ" src={'/projects/'+s.id+'/preview.jpg'}/>}<div className="scene-actions"><a download href={'/projects/'+s.id+'/project.js'}>Tải code gốc</a>{s.hasVideo?<a download href={'/projects/'+s.id+'/out.mp4'}>Tải MP4 gốc</a>:null}<button disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const r=await api.sceneAction(s.id,'convert',conversion?{confirmedLosses:conversion.confirmationHash}:{});if(r.status==='needs_conversion_confirmation'){setConversion(r);return;}await refreshProjects();selectProject(r.targetVideoId);}catch(e){setError(e.message);}finally{setBusy(false);}}}>{conversion?'Xác nhận tạo bản mới':'Chuyển thành video mới'}</button><button disabled={busy||s.busy} onClick={async()=>{try{await api.render(s.id,'1080p',false,'draft');await reload(s.id);}catch(e){setError(e.message);}}}>Xuất lại video cũ</button></div>{conversion?<section><h2>Nội dung cần duyệt khi chuyển đổi</h2>{[...conversion.losses,...conversion.missingFields].map((v,i)=><p key={i}>{v}</p>)}</section>:null}{error?<p className="scene-alert" role="alert">{error}</p>:null}</main>;}
