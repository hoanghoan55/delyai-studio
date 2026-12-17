import { useEffect, useMemo, useState } from 'react';
import { useS, setS, reload } from '../state.mjs';
import { api } from '../api.mjs';

export default function StudioInspector() {
  const s = useS();
  const [doc, setDoc] = useState(null);
  const [editor, setEditor] = useState(null);
  const [draft, setDraft] = useState({});
  const [selectedElementId, setSelectedElementId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiQuote, setAiQuote] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [approvedConflicts, setApprovedConflicts] = useState([]);
  useEffect(() => {
    if (!s.id) { setDoc(null); setEditor(null); setError(''); return; }
    let active = true;
    Promise.all([api.project(s.id), api.editor(s.id)]).then(([value, snapshot]) => { if (active) { setDoc(value); setEditor(snapshot); setSelectedElementId(null); setError(''); } })
      .catch(reason => { if (active) setError(reason.message || 'Không tải được dữ liệu cảnh.'); });
    return () => { active = false; };
  }, [s.id, s.meta, s.hasPreview, s.hasCode]);

  const scenes = doc?.storyboard?.scenes || [];
  const target = Number.isInteger(s.targetScene?.index) ? s.targetScene.index : 0;
  const selected = scenes[target] || null;
  const editorScene = editor?.scenes?.[target] || null;
  const element = editorScene?.elements?.find(item => item.id === selectedElementId) || editorScene?.elements?.[0] || null;
  const draftKey = element && editorScene ? `${s.id}:${editorScene.id}:${element.id}` : '';
  const audioKey = s.id ? `${s.id}:audio` : '';
  const values = useMemo(() => ({ ...(element?.values || {}), ...(draftKey ? draft[draftKey] || {} : {}) }), [element, draft, draftKey]);
  const editable = !!s.studioManualEdit && !!element?.editableFields?.length && !!(editor?.capabilities?.text || editor?.capabilities?.color || editor?.capabilities?.image);
  const canEditAudio = !!s.studioManualEdit && !!editor?.capabilities?.audioGain;
  const legacy = editor?.adapter === 'legacy';
  const sceneEngine = editor?.adapter === 'scenes-v1';
  const openScene = (scene, index) => {
    setSelectedElementId(null);
    setS({ targetScene: { index, hash: doc?.storyboardHash, name: scene.name }, tabReq: { tab: 'preview', seq: Date.now() } });
  };
  const update = (field, value) => setDraft(prev => ({ ...prev, [draftKey]: { ...(prev[draftKey] || {}), [field]: value } }));
  const save = async () => {
    if ((!editable && !canEditAudio) || saving) return;
    setSaving(true); setError('');
    try {
      const commands = [];
      const pending = draft[draftKey];
      if (editable && pending && Object.keys(pending).length) commands.push(element.type === 'image'
        ? { type: 'replace_image', sceneId: editorScene.id, elementId: element.id, assetId: pending.assetId }
        : { type: 'set_element', sceneId: editorScene.id, elementId: element.id, values: pending });
      for (const [bus, gain] of Object.entries(draft[audioKey] || {})) commands.push({ type: 'set_audio_gain', bus, gain });
      if (!commands.length) return;
      const result = await api.editorCommands(s.id, { expectedRevision: editor.revision, mutationId: crypto.randomUUID(), commands });
      setEditor(result); setDraft(previous => { const next = { ...previous }; delete next[draftKey]; delete next[audioKey]; return next; }); setS({ toast: 'Đã lưu chỉnh sửa. Bản xuất MP4 hiện cần dựng lại.' }); await reload(s.id);
    } catch (reason) { setError(reason.message || 'Không lưu được chỉnh sửa.'); }
    finally { setSaving(false); }
  };
  const history = async direction => {
    if (!editor || saving) return;
    setSaving(true); setError('');
    try {
      const result = await api.editorHistory(s.id, { expectedRevision: editor.revision, mutationId: crypto.randomUUID(), direction });
      setEditor(result); setS({ toast: direction === 'undo' ? 'Đã hoàn tác.' : 'Đã làm lại.', meta: { ...s.meta, status: 'code', render: null } }); await reload(s.id);
    } catch (reason) { setError(reason.message || 'Không cập nhật được lịch sử.'); }
    finally { setSaving(false); }
  };
  const clearProtection = async () => {
    if (!editor || saving || !confirm('Gỡ bảo vệ tất cả thuộc tính đã sửa tay? Lượt dựng lại từ storyboard có thể gọi AI và TTS, đồng thời thay đổi nội dung video.')) return;
    setSaving(true); setError('');
    try {
      const result = await api.editorClearProtection(s.id, { expectedRevision: editor.revision, mutationId: crypto.randomUUID(), clearAll: true });
      setEditor(result); setS({ toast: 'Đã gỡ bảo vệ các thuộc tính sửa tay.' }); await reload(s.id);
    } catch (reason) { setError(reason.message || 'Không gỡ được bảo vệ.'); }
    finally { setSaving(false); }
  };
  const uploadImage = async event => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || uploading) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 1024 * 1024) { setError('Chọn PNG/JPEG không quá 1 MiB.'); return; }
    setUploading(true); setError('');
    try {
      const bitmap = await createImageBitmap(file);
      const validSize = bitmap.width <= 8192 && bitmap.height <= 8192 && bitmap.width * bitmap.height <= 25000000;
      bitmap.close();
      if (!validSize) throw new Error('Ảnh vượt giới hạn 8192px hoặc 25 megapixel.');
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('Không đọc được file ảnh.')); reader.readAsDataURL(file); });
      const asset = await api.editorAsset(s.id, { data: dataUrl });
      setEditor(current => ({ ...current, availableAssets: [...(current?.availableAssets || []).filter(item => item.id !== asset.id), asset] }));
      update('assetId', asset.id);
    } catch (reason) { setError(reason.message || 'Không tải được ảnh.'); }
    finally { setUploading(false); }
  };
  const updateAudio = (bus, gain) => setDraft(previous => ({ ...previous, [audioKey]: { ...(previous[audioKey] || {}), [bus]: gain } }));
  const quoteAI = async () => {
    if (!editor || !aiInstruction.trim() || saving) return;
    setSaving(true); setError(''); setProposal(null); setApprovedConflicts([]);
    try { setAiQuote(await api.editorProposal(s.id, { instruction: aiInstruction, expectedRevision: editor.revision, scope: editorScene ? { sceneId: editorScene.id } : {} })); }
    catch (reason) { setError(reason.message || 'Không ước tính được đề xuất.'); }
    finally { setSaving(false); }
  };
  const createAIProposal = async () => {
    if (!editor || !aiQuote || !aiQuote.budget?.fits || saving) return;
    if (!confirm('Tạo đề xuất chỉnh sửa bằng AI cho nội dung đang chọn?')) return;
    setSaving(true); setError('');
    try { const result = await api.editorProposal(s.id, { instruction: aiInstruction, expectedRevision: editor.revision, scope: editorScene ? { sceneId: editorScene.id } : {}, confirmBudget: true }); setProposal(result); setAiQuote(null); }
    catch (reason) { setError(reason.message || 'Không tạo được đề xuất.'); }
    finally { setSaving(false); }
  };
  const applyAIProposal = async () => {
    if (!proposal || saving) return;
    setSaving(true); setError('');
    try { const result = await api.editorApplyProposal(s.id, proposal.proposalId, { expectedRevision: editor.revision, mutationId: crypto.randomUUID(), overrideManualFields: approvedConflicts }); setEditor(result); setProposal(null); setApprovedConflicts([]); setS({ toast: 'Đã áp dụng đề xuất AI. Bản xuất MP4 hiện cần dựng lại.' }); await reload(s.id); }
    catch (reason) { setError(reason.message || 'Không áp dụng được đề xuất.'); }
    finally { setSaving(false); }
  };

  return <aside className="studio-inspector" aria-label="Thuộc tính cảnh">
    <header><span className="studio-inspector-kicker">THUỘC TÍNH</span><h2>{selected?.name || 'Video'}</h2></header>
    {!s.id ? <div className="studio-inspector-empty">Tạo hoặc mở video để xem thông tin cảnh.</div>
      : error ? <div className="inline-error" role="alert">{error}</div>
      : <>
        <section className="studio-property-group"><h3>Trạng thái</h3><dl>
          <div><dt>Định dạng</dt><dd>{s.format === 'tiktok' ? 'Dọc 9:16' : s.format === 'square' ? 'Vuông 1:1' : 'Ngang 16:9'}</dd></div>
          <div><dt>Thời lượng</dt><dd>{doc?.meta?.duration || s.duration || '—'} giây</dd></div>
          <div><dt>Cảnh</dt><dd>{scenes.length || '—'}</dd></div>
          <div><dt>Bản MP4</dt><dd>{editor?.export?.status === 'current' ? 'Mới nhất' : 'Cần xuất lại'}</dd></div>
        </dl></section>
        <section className="studio-property-group"><h3>Cảnh trong video</h3>
          {scenes.length ? <ol className="studio-scene-list">{scenes.map((scene, index) => <li key={scene.id || `${index}-${scene.name}`}>
            <button type="button" className={target === index ? 'selected' : ''} onClick={() => openScene(scene, index)}><span>{String(index + 1).padStart(2, '0')}</span><strong>{scene.name || scene.title || `Cảnh ${index + 1}`}</strong></button>
          </li>)}</ol> : <p className="studio-inspector-empty">Kịch bản cảnh chưa sẵn sàng.</p>}
        </section>
        {editor?.adapter === 'manifest-v1' ? <section className="studio-property-group"><h3>Lớp trong cảnh</h3>
          {editorScene?.elements?.length ? <div className="studio-element-list">{editorScene.elements.map(layer => <button type="button" key={layer.id} className={(element?.id === layer.id ? 'selected' : '') + (!layer.editableFields?.length ? ' readonly' : '')} onClick={() => setSelectedElementId(layer.id)}><span>{layer.type === 'text' ? 'Văn bản' : layer.type === 'shape' ? 'Hình' : layer.type}{layer.protectedFields?.length ? ' · đã khóa' : ''}</span><strong>{layer.id}</strong></button>)}</div> : <p className="studio-inspector-empty">Cảnh này chưa có lớp dữ liệu được hỗ trợ.</p>}
          {element?.editableFields?.length ? <div className="studio-fields">
            {element.editableFields.includes('text') ? <label>Chữ hiển thị<textarea value={values.text || ''} maxLength={500} onChange={event => update('text', event.target.value)} disabled={!editable} /></label> : null}
            {element.editableFields.includes('color') ? <label>Màu<input type="text" value={values.color || '#ffffff'} pattern="(#[0-9a-fA-F]{3,8}|white|black|transparent)" onChange={event => update('color', event.target.value)} disabled={!editable} /></label> : null}
            {element.editableFields.includes('size') ? <label>Cỡ chữ<input type="number" min="0.015" max="0.16" step="0.005" value={values.size ?? 0.05} onChange={event => update('size', Number(event.target.value))} disabled={!editable} /></label> : null}
            {element.editableFields.includes('weight') ? <label>Độ đậm<select value={values.weight ?? 600} onChange={event => update('weight', Number(event.target.value))} disabled={!editable}>{[400,500,600,700,800,900].map(weight => <option key={weight} value={weight}>{weight}</option>)}</select></label> : null}
            {element.editableFields.includes('align') ? <label>Canh lề<select value={values.align || 'left'} onChange={event => update('align', event.target.value)} disabled={!editable}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option></select></label> : null}
            {element.editableFields.includes('font') ? <label>Font<select value={values.font || s.fonts?.[0] || 'Unbounded'} onChange={event => update('font', event.target.value)} disabled={!editable}>{(s.fonts?.length ? s.fonts : ['Unbounded']).map(font => <option key={font} value={font}>{font}</option>)}</select></label> : null}
            {element.type === 'image' ? <div className="studio-image-edit"><label>Ảnh trong project<input type="file" accept="image/png,image/jpeg" onChange={uploadImage} disabled={!editable || uploading || saving} /></label>
              {uploading ? <small>Đang kiểm tra và tải ảnh…</small> : null}
              {values.assetId ? (() => { const asset = editor.availableAssets?.find(item => item.id === values.assetId); return asset ? <div className="studio-image-current"><img src={`/projects/${encodeURIComponent(s.id)}/${asset.file}`} alt="Ảnh đang chọn" /><small>{asset.width} × {asset.height}</small></div> : <small>Asset đã lưu: {values.assetId}</small>; })() : <small>Chưa chọn ảnh.</small>}
              {editor.availableAssets?.length ? <label>Ảnh đã tải<select value={values.assetId || ''} onChange={event => update('assetId', event.target.value)} disabled={!editable || uploading || saving}><option value="">Chọn asset</option>{editor.availableAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.width}×{asset.height} · {asset.id.slice(-8)}</option>)}</select></label> : null}
            </div> : null}
            <button type="button" className="studio-save-edit" onClick={save} disabled={!editable || saving || !draft[draftKey] || !Object.keys(draft[draftKey]).length}>{saving ? 'Đang lưu…' : 'Lưu thuộc tính'}</button>
          </div> : <p className="studio-inspector-empty">Lớp này chỉ xem được.</p>}
          {editor.capabilities.text || editor.capabilities.color || editor.capabilities.image || editor.capabilities.audioGain ? <div className="studio-history-controls"><button type="button" onClick={() => history('undo')} disabled={!editor.history?.canUndo || saving}>Hoàn tác</button><button type="button" onClick={() => history('redo')} disabled={!editor.history?.canRedo || saving}>Làm lại</button><span>Bản {editor.revision}</span></div> : null}
        </section> : null}
        {editor?.capabilities?.audioGain ? <section className="studio-property-group"><h3>Âm lượng</h3><div className="studio-fields">
          {[['music','Nhạc'],['vo','Lời đọc'],['sfx','Hiệu ứng']].filter(([bus]) => editor.capabilities.audioBuses?.[bus]).map(([bus,label]) => <label key={bus}>{label} · {Math.round((draft[audioKey]?.[bus] ?? editor.audioSettings?.[bus] ?? 1) * 100)}%<input aria-label={`Âm lượng ${label}`} type="range" min="0" max="2" step="0.05" value={draft[audioKey]?.[bus] ?? editor.audioSettings?.[bus] ?? 1} onChange={event => updateAudio(bus, Number(event.target.value))} disabled={!canEditAudio || saving} /></label>)}
          <button type="button" className="studio-save-edit" onClick={save} disabled={!canEditAudio || saving || !Object.keys(draft[audioKey] || {}).length}>{saving ? 'Đang lưu…' : 'Lưu âm lượng'}</button>
        </div><p className="studio-inspector-empty">Thay đổi âm lượng không tạo lại lời đọc.</p></section> : null}
        {s.studioManualEdit && editor?.adapter === 'manifest-v1' ? <section className="studio-property-group"><h3>Đề xuất chỉnh sửa bằng AI</h3>
          <div className="studio-fields"><label>Mô tả thay đổi<textarea aria-label="Yêu cầu AI chỉnh cảnh" maxLength={1200} value={aiInstruction} onChange={event => { setAiInstruction(event.target.value); setAiQuote(null); setProposal(null); }} placeholder="Ví dụ: làm tiêu đề ngắn hơn và tăng tương phản" disabled={saving} /></label>
            <button type="button" className="studio-save-edit" onClick={quoteAI} disabled={saving || !aiInstruction.trim()}>Kiểm tra đề xuất AI</button>
            {aiQuote ? <div className="studio-proposal-card"><p>{aiQuote.budget?.fits ? 'Yêu cầu sẵn sàng tạo đề xuất.' : 'Yêu cầu vượt giới hạn chỉnh sửa hiện có.'}</p><button type="button" onClick={createAIProposal} disabled={saving || !aiQuote.budget?.fits}>Tạo đề xuất</button></div> : null}
            {proposal ? <div className="studio-proposal-card"><strong>Đề xuất từ AI</strong><ul>{proposal.diff.map((command, index) => <li key={index}>{command.type === 'set_element' ? `${command.sceneId} · ${command.elementId}: ${Object.entries(command.values || {}).map(([key,value]) => `${key} = ${String(value).slice(0,100)}`).join(', ')}` : command.type === 'replace_image' ? `${command.sceneId} · ${command.elementId}: thay ảnh` : `${command.bus}: ${command.gain}`}</li>)}</ul>
              {proposal.protectedConflicts.map(item => { const key = `${item.sceneId}/${item.elementId}/${item.field}`; return <label className="studio-proposal-approval" key={key}><input type="checkbox" checked={approvedConflicts.includes(key)} onChange={event => setApprovedConflicts(current => event.target.checked ? [...current, key] : current.filter(value => value !== key))} /> Cho phép ghi đè giá trị sửa tay {item.sceneId}/{item.elementId}/{item.field}</label>; })}
              <button type="button" onClick={applyAIProposal} disabled={saving || approvedConflicts.length !== proposal.protectedConflicts.length}>Áp dụng đề xuất</button></div> : null}
          </div><p className="studio-inspector-empty">AI chỉ tạo bản đề xuất. Bạn duyệt thay đổi trước khi ghi vào project.</p></section> : null}
        {error ? <div className="inline-error" role="alert">{error}</div> : null}
        <section className="studio-capability-note" role="status">
          <strong>{editable ? 'Sửa tay không gọi AI hoặc TTS' : legacy ? 'Video này đang ở chế độ chỉ đọc' : sceneEngine ? 'Editor cho engine này chưa được nối' : 'Các lớp chưa đủ điều kiện sửa tay'}</strong>
          <p>{editable
            ? 'Chỉnh chữ, màu và kiểu chữ lưu thành revision mới, không gọi AI/TTS. Các field được bảo vệ; yêu cầu AI sửa code chưa hỗ trợ trên manifest. Dựng lại storyboard/giọng đọc cần gỡ bảo vệ và có thể tính phí.'
            : legacy ? 'Video code tự do vẫn xem và xuất được. Hãy dùng Chat nếu muốn yêu cầu AI chỉnh nội dung.'
              : sceneEngine ? 'Video này dùng SceneStore riêng. Studio chưa có adapter để gửi lệnh chỉnh sửa an toàn.'
              : editor?.readonlyReason || 'Bật sửa tay sau khi renderer xác nhận toàn bộ manifest.'}</p>
        </section>
        {(editor?.scenes || []).some(scene => scene.elements?.some(layer => layer.protectedFields?.length)) ? <button type="button" className="studio-clear-protection" onClick={clearProtection} disabled={saving}>Gỡ bảo vệ để dựng lại storyboard</button> : null}
      </>}
  </aside>;
}
