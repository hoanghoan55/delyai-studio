import { useState } from 'react';
import { api } from './api.mjs';
import { refreshProjects, selectProject, setDraftFor, setS, send, useS } from './state.mjs';
import { useDialogFocus } from './useDialogFocus.js';

export default function TemplateIntake({ template, onClose = () => {}, inline = false }) {
  const s = useS();
  const [collection, setCollection] = useState('new'), [projectName, setProjectName] = useState(''), [request, setRequest] = useState(''), [values, setValues] = useState({}), [duration, setDuration] = useState(template.durationRange.max), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const [format, setFormat] = useState(template.formats[0] || 'youtube');
  const dialogRef = useDialogFocus(!inline, onClose);
  const collections = s.collections || [];
  const durationOptions = [30, 45, 60, 90].filter(n => n >= template.durationRange.min && n <= template.durationRange.max);
  const templateInputs = Object.fromEntries(template.inputs.filter(field => String(values[field.id] || '').trim()).map(field => [field.id, String(values[field.id]).trim()]));
  const submit = async e => {
    e.preventDefault(); if (saving) return;
    const missing = template.inputs.find(field => field.required && !String(values[field.id] || '').trim());
    if (missing) { setError(`Cần điền: ${missing.label}`); return; }
    const missingGroup = (template.requiresOneOf || []).find(group => !group.some(id => String(values[id] || '').trim()));
    if (missingGroup) { setError(`Cần điền ít nhất một mục: ${missingGroup.map(id => template.inputs.find(field => field.id === id)?.label || id).join(' hoặc ')}`); return; }
    if (!request.trim()) { setError('Viết yêu cầu ngắn cho video, ví dụ: giới thiệu cho lập trình viên trong 60 giây.'); return; }
    setSaving(true); setError('');
    try {
      let collectionId = collection;
      if (collectionId === 'new') {
        const p = await api.createCollection(projectName.trim() || template.title);
        collectionId = p.id;
      }
      const brief = request.trim();
      const created = await api.createCollectionVideo(collectionId, { brief, duration, format, templateRef: { id: template.id, version: template.version }, templateInputs });
      await refreshProjects();
      selectProject(created.id);
      setS({ duration, format, toast: 'Đã tạo bản nháp theo mẫu. Gửi yêu cầu để bắt đầu dựng.' });
      setDraftFor(created.id, brief);
      const sent = await send(brief);
      if (sent) setDraftFor(created.id, '');
      else setS({ toast: 'Đã tạo bản nháp; yêu cầu vẫn còn trong ô chat để bạn thử gửi lại.' });
      onClose();
    } catch (e) { setError(e.message || 'Không tạo được video'); }
    finally { setSaving(false); }
  };
  const form = <form ref={dialogRef} role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : 'true'} tabIndex={inline ? undefined : -1} className={'template-intake' + (inline ? ' template-intake-inline' : '')} onSubmit={submit} aria-labelledby="template-intake-title">
      {!inline ? <button type="button" className="template-close" aria-label="Đóng biểu mẫu" disabled={saving} onClick={onClose}>×</button> : null}
      <p className="template-version">Dùng mẫu v{template.version}</p>
      <h2 id="template-intake-title">Tạo video mới</h2>
      <p className="muted">Dùng mẫu này làm cấu trúc và thiết kế cho video mới.</p>
      <label>Project<select value={collection} onChange={e => setCollection(e.target.value)}><option value="new">＋ Tạo project mới</option>{collections.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {collection === 'new' ? <label>Tên project<input maxLength={120} value={projectName} onChange={e => setProjectName(e.target.value)} placeholder={template.title} /></label> : null}
      <label>Yêu cầu video<textarea value={request} onChange={e => setRequest(e.target.value)} maxLength={1000} placeholder="Nêu góc tiếp cận, thông tin cần làm rõ và điều người xem nên nhớ." /></label>
      <div className="template-form-grid">
        {template.inputs.map(field => <label key={field.id}>{field.label}{field.multiline
          ? <textarea required={field.required} value={values[field.id] || ''} onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))} maxLength={field.maxLength} placeholder={field.placeholder || ''} />
          : <input required={field.required} value={values[field.id] || ''} onChange={e => setValues(v => ({ ...v, [field.id]: e.target.value }))} maxLength={field.maxLength} placeholder={field.placeholder || ''} />}</label>)}
      </div>
      <label>Thời lượng<select value={duration} onChange={e => setDuration(+e.target.value)}>{durationOptions.map(n => <option key={n} value={n}>{n} giây</option>)}</select></label>
      <label>Tỷ lệ khung<select value={format} onChange={e => setFormat(e.target.value)}>{template.formats.map(f => <option key={f} value={f}>{f === 'youtube' ? 'YouTube 16:9' : f === 'tiktok' ? 'Dọc 9:16' : 'Vuông 1:1'}</option>)}</select></label>
      {error ? <div role="alert" className="template-error">{error}</div> : null}
      <div className="template-intake-actions">{!inline ? <button type="button" className="chip" disabled={saving} onClick={onClose}>Hủy</button> : null}<button className="pink-btn" disabled={saving}>{saving ? 'Đang tạo…' : 'Tạo video từ mẫu'}</button></div>
      <small>Khi bấm tạo, agent bắt đầu dựng video theo mẫu; các bước model/TTS có thể phát sinh chi phí.</small>
    </form>;
  return inline ? form : <div className="template-backdrop" onMouseDown={e => e.target === e.currentTarget && !saving && onClose()}>{form}</div>;
}
