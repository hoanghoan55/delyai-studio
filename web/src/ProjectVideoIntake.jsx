import { useMemo, useState } from 'react';
import { api } from './api.mjs';
import { refreshProjects, selectProject, setDraftFor, setS, send, useS } from './state.mjs';

const DURATIONS = [30, 45, 60, 90, 120];

export default function ProjectVideoIntake({ project: initialProject = null, initialDesignVersion, onClose = () => {} }) {
  const s = useS();
  const defaultVersion = initialDesignVersion === undefined ? initialProject?.designs?.at(-1)?.version : initialDesignVersion;
  const initialDesign = initialProject?.designs?.find(item => item.version === Number(defaultVersion));
  const [collectionId, setCollectionId] = useState(initialProject?.id || 'new');
  const [projectName, setProjectName] = useState('');
  const [designVersion, setDesignVersion] = useState(defaultVersion ?? '');
  const [request, setRequest] = useState('');
  const [audience, setAudience] = useState('');
  const [outcome, setOutcome] = useState('');
  const [duration, setDuration] = useState(90);
  const [format, setFormat] = useState(initialDesign?.defaults?.format || 'youtube');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const collections = s.collections || [];
  const project = initialProject || collections.find(item => item.id === collectionId) || null;
  const designs = project?.designs || [];
  const effectiveDesignVersion = designVersion;
  const selectedDesign = designs.find(item => item.version === Number(effectiveDesignVersion));
  const formats = s.formats?.length ? s.formats : [{ key: 'youtube', label: 'YouTube 16:9' }];
  const tts = selectedDesign?.defaults?.tts;
  const durationOptions = useMemo(() => DURATIONS, []);

  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    const brief = request.trim();
    if (!brief) { setError('Hãy mô tả nội dung video.'); return; }
    setSaving(true); setError('');
    try {
      let targetId = initialProject?.id || collectionId;
      if (targetId === 'new') {
        const createdProject = await api.createCollection(projectName.trim() || brief.slice(0, 48));
        targetId = createdProject.id;
      }
      const created = await api.createCollectionVideo(targetId, {
        brief, briefParts: { subject: brief, audience: audience.trim(), outcome: outcome.trim() },
        duration, format, language: selectedDesign?.defaults?.language || s.language || 'vi',
        designVersion: effectiveDesignVersion ? Number(effectiveDesignVersion) : null,
        ...(tts ? { tts } : {}),
      });
      await refreshProjects();
      selectProject(created.id);
      setS({ duration, format, language: selectedDesign?.defaults?.language || s.language || 'vi',
        ...(!['omnivoice', 'elevenlabs'].includes(tts?.provider || '') && tts?.provider ? { ttsProviderSel: tts.provider } : {}),
        ...(!['omnivoice', 'elevenlabs'].includes(tts?.provider || '') && tts?.voiceId ? { ttsVoiceSel: tts.voiceId } : {}),
        toast: effectiveDesignVersion ? `Đã tạo video theo thiết kế v${effectiveDesignVersion}.` : 'Đã tạo video mới.' });
      setDraftFor(created.id, brief);
      const sent = await send(brief);
      if (sent) setDraftFor(created.id, '');
      else setS({ toast: 'Đã tạo bản nháp; yêu cầu vẫn còn trong ô chat để bạn gửi lại.' });
      onClose();
    } catch (cause) { setError(cause.message || 'Không tạo được video'); }
    finally { setSaving(false); }
  };

  return <form className="template-intake project-video-intake" onSubmit={submit} aria-labelledby="project-intake-title">
    <div className="project-intake-heading">
      <div><p className="template-version">{effectiveDesignVersion ? `Dùng thiết kế chung v${effectiveDesignVersion}` : 'Video mới'}</p>
        <h2 id="project-intake-title">Tạo video mới</h2>
        <p>{effectiveDesignVersion ? `Giữ phong cách của ${project?.name || 'project'}, viết nội dung mới.` : 'Mô tả nội dung để bắt đầu từ brief.'}</p></div>
      <button type="button" className="project-intake-clear" onClick={onClose} disabled={saving}>×</button>
    </div>
    {!initialProject ? <>
      <label>Project<select value={collectionId} onChange={event => {
        const nextId = event.target.value;
        setCollectionId(nextId);
        const nextProject = collections.find(item => item.id === nextId);
        const nextDesign = nextProject?.designs?.at(-1);
        setDesignVersion(nextDesign?.version || '');
        setFormat(nextDesign?.defaults?.format || 'youtube');
      }}><option value="new">＋ Tạo project mới</option>{collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {collectionId === 'new' ? <label>Tên project<input maxLength={120} value={projectName} onChange={event => setProjectName(event.target.value)} placeholder="Ví dụ: Video công nghệ" /></label> : null}
    </> : null}
    {designs.length ? <label>Thiết kế dùng chung<select value={effectiveDesignVersion} onChange={event => {
      const version = event.target.value; setDesignVersion(version);
      const selected = designs.find(item => item.version === Number(version));
      if (selected?.defaults?.format) setFormat(selected.defaults.format);
    }}><option value="">Thiết kế mới</option>{designs.map(item => <option key={item.version} value={item.version}>v{item.version}{item.font ? ` · ${item.font}` : ''}</option>)}</select></label> : null}
    <label>Yêu cầu video<textarea value={request} onChange={event => setRequest(event.target.value)} maxLength={2400} placeholder="Nêu chủ đề, người xem và điều bạn muốn họ nhớ…" /></label>
    <label>Người xem chính <span className="muted">(có thể trả lời trong chat)</span><input value={audience} onChange={event => setAudience(event.target.value)} maxLength={1200} placeholder="Ví dụ: lập trình viên mới học đồ họa" /></label>
    <label>Điều muốn người xem hiểu hoặc làm <span className="muted">(có thể trả lời trong chat)</span><input value={outcome} onChange={event => setOutcome(event.target.value)} maxLength={1200} placeholder="Ví dụ: hiểu GPU xử lý song song và khi nào nên dùng" /></label>
    <div className="project-video-options">
      <label>Thời lượng<select value={duration} onChange={event => setDuration(+event.target.value)}>{durationOptions.map(value => <option key={value} value={value}>{value} giây</option>)}</select></label>
      <label>Tỷ lệ<select value={format} onChange={event => setFormat(event.target.value)}>{formats.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
    </div>
    {error ? <div role="alert" className="template-error">{error}</div> : null}
    <div className="template-intake-actions"><button type="button" className="chip" disabled={saving} onClick={onClose}>Hủy</button>
      <button className="pink-btn" disabled={saving}>{saving ? 'Đang tạo…' : 'Tạo video'}</button></div>
    <small>Nếu brief còn thiếu, agent sẽ hỏi trong chat trước khi dựng. Video dùng thiết kế đã chọn và được lưu riêng trong project.</small>
  </form>;
}
