import { useEffect, useState } from 'react';
import {
  useS,
  setS,
  closeUserTemplateModal,
  openUserTemplateGallery,
  pickUserTemplate,
  refreshUserTemplates,
} from './state.mjs';
import { api } from './api.mjs';
import { IconTemplate, IconClose, IconCheck, IconSpark, IconTrash, IconAlertTriangle, IconCheckCircle } from './Icons.jsx';
import { analyzeProjectTemplateCompatibility } from '../../src/compatibility.mjs';

const FMT_BADGE = { youtube: '16:9', tiktok: '9:16', square: '1:1', instagram: '1:1' };

export default function UserTemplateModal() {
  const s = useS();
  const isOpen = !!s.userTemplateModalOpen;
  const saveTarget = s.userTemplateSaveTarget;
  const templates = Array.isArray(s.userTemplates) ? s.userTemplates : [];

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(null);
  const [modeMap, setModeMap] = useState({});

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setJustSaved(null);
    if (saveTarget) {
      setName(String(saveTarget.title || '').trim() || 'Khuôn video mới');
      setDescription('');
    }
  }, [isOpen, saveTarget?.projectId, saveTarget?.title]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeUserTemplateModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen) return null;

  const getMode = (tpl) => modeMap[tpl.id] || (tpl.compatibility?.recommendedMode === 'remix' ? 'remix' : 'strict');
  const setMode = (id, m) => setModeMap((prev) => ({ ...prev, [id]: m === 'remix' ? 'remix' : 'strict' }));
  const saveCompat = saveTarget
    ? analyzeProjectTemplateCompatibility({ meta: s.meta, sb: s.storyboard, tl: s.timeline })
    : null;

  const onSaveSubmit = async (e) => {
    e.preventDefault();
    if (!saveTarget?.projectId || saving) return;
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      setError('Vui lòng nhập tên cho khuôn video.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await api.saveUserTemplate({
        projectId: saveTarget.projectId,
        name: cleanName,
        description: String(description || '').trim(),
      });
      await refreshUserTemplates();
      setJustSaved(res?.template || null);
      setS({
        toast: `Đã lưu khuôn "${cleanName}" (${res?.template?.slotCount || 0} ô nội dung).`,
      });
    } catch (err) {
      setError(err?.message || 'Không lưu được khuôn video.');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (tpl) => {
    if (!tpl?.id || deletingId) return;
    if (!window.confirm(`Xóa khuôn "${tpl.name}"? Các video đã tạo trước đó vẫn giữ nguyên.`)) return;
    setDeletingId(tpl.id);
    setError('');
    try {
      await api.deleteUserTemplate(tpl.id);
      if (s.selectedUserTemplate?.id === tpl.id) {
        setS({ selectedUserTemplate: null });
      }
      await refreshUserTemplates();
      setS({ toast: `Đã xóa khuôn "${tpl.name}".` });
    } catch (err) {
      setError(err?.message || 'Không xóa được khuôn video.');
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div
      className="pd-utpl-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pd-utpl-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeUserTemplateModal();
      }}
    >
      <div className="pd-utpl-modal">
        <div className="pd-utpl-modal-hdr">
          <div className="pd-utpl-modal-title-wrap">
            <span className="pd-utpl-modal-icon" aria-hidden="true">
              <IconTemplate size={15} />
            </span>
            <div>
              <h2 id="pd-utpl-modal-title">
                {saveTarget ? 'Lưu video thành Khuôn tái sử dụng' : 'Kho Khuôn Video của bạn'}
              </h2>
              <p className="pd-utpl-modal-sub">
                {saveTarget
                  ? 'Hệ thống tự động tách chữ, số liệu KPI và mô hình 3D thành các ô nội dung để nhân bản hàng loạt video mới.'
                  : 'Chọn một khuôn có sẵn, giữ nguyên khung cảnh 100% hoặc cho AI co giãn linh hoạt cho chủ đề mới.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="pd-utpl-close"
            onClick={closeUserTemplateModal}
            aria-label="Đóng"
          >
            <IconClose size={15} />
          </button>
        </div>

        <div className="pd-utpl-tabs" role="tablist">
          {saveTarget ? (
            <button
              type="button"
              role="tab"
              aria-selected={!justSaved}
              className={`pd-utpl-tab${!justSaved ? ' is-active' : ''}`}
              onClick={() => setJustSaved(null)}
            >
              {s.uiLang === 'en' ? 'Save Current Template' : 'Lưu khuôn hiện tại'}
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            aria-selected={!saveTarget || !!justSaved}
            className={`pd-utpl-tab${(!saveTarget || !!justSaved) ? ' is-active' : ''}`}
            onClick={() => openUserTemplateGallery()}
          >
            {s.uiLang === 'en' ? `Saved Templates (${templates.length})` : `Danh sách khuôn đã lưu (${templates.length})`}
          </button>
        </div>

        {error ? <div className="pd-utpl-error" role="alert">{error}</div> : null}

        {saveTarget && !justSaved ? (
          <form className="pd-utpl-save-form" onSubmit={onSaveSubmit}>
            {saveCompat ? (
              <div className={`pd-inline-callout is-${saveCompat.tier === 'ideal' ? 'success' : 'warning'}`} role="status">
                {saveCompat.tier === 'ideal' ? <IconCheckCircle size={14} /> : <IconAlertTriangle size={14} />}
                <div>
                  <strong>{saveCompat.badgeLabel}</strong>
                  <span>{saveCompat.shortReason}</span>
                </div>
              </div>
            ) : null}
            <label className="pd-utpl-field">
              <span>Tên khuôn video</span>
              <input
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Bản tin Tài chính 5 cảnh / Review SaaS tối giản"
                autoFocus
              />
            </label>
            <label className="pd-utpl-field">
              <span>Ghi chú ngắn (tùy chọn)</span>
              <textarea
                rows={2}
                maxLength={220}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Dùng cho kênh Shorts/YouTube khi cần thay số liệu & tiêu đề nhanh"
              />
            </label>
            <div className="pd-utpl-save-actions">
              <button
                type="button"
                className="pill"
                onClick={closeUserTemplateModal}
                disabled={saving}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="pd-utpl-primary-btn"
                disabled={saving || !name.trim()}
              >
                <IconCheck size={13} />
                <span>{saving ? 'Đang tách cấu trúc khuôn…' : 'Lưu làm khuôn'}</span>
              </button>
            </div>
          </form>
        ) : null}

        {justSaved ? (
          <div className="pd-utpl-saved-box">
            <div className="pd-utpl-saved-head">
              <span className="pd-utpl-saved-badge"><IconCheck size={12} /></span>
              <strong>Đã lưu khuôn "{justSaved.name}" thành công!</strong>
              {justSaved.compatibility?.badgeLabel ? (
                <span className={`pd-utpl-compat-badge is-${justSaved.compatibility.tier === 'ideal' ? 'ideal' : 'remix'}`}>
                  {justSaved.compatibility.badgeLabel}
                </span>
              ) : null}
            </div>
            <p className="pd-utpl-saved-meta num">
              {justSaved.sceneCount} cảnh · {justSaved.slotCount} ô nội dung ({justSaved.textSlotCount} chữ, {justSaved.numberSlotCount} số liệu, {justSaved.modelSlotCount} mô hình 3D) · {FMT_BADGE[justSaved.format] || justSaved.format} · {Math.round(justSaved.duration || 0)}s
            </p>
            {justSaved.compatibility?.shortReason ? (
              <p className="pd-utpl-compat-note">{justSaved.compatibility.shortReason}</p>
            ) : null}
            <div className="pd-utpl-save-actions">
              <button
                type="button"
                className="pill"
                onClick={() => {
                  setJustSaved(null);
                  openUserTemplateGallery();
                }}
              >
                Xem kho khuôn
              </button>
              <button
                type="button"
                className="pd-utpl-primary-btn"
                onClick={() => pickUserTemplate(justSaved, justSaved.compatibility?.recommendedMode || 'strict')}
              >
                <IconSpark size={13} />
                <span>Dùng khuôn này tạo video mới ngay</span>
              </button>
            </div>
          </div>
        ) : null}

        {!saveTarget ? (
          <div className="pd-utpl-list-wrap">
            {s.userTemplatesLoading && templates.length === 0 ? (
              <div className="pd-utpl-empty">Đang tải danh sách khuôn video…</div>
            ) : templates.length === 0 ? (
              <div className="pd-utpl-empty">
                <strong>Chưa có khuôn video nào được lưu.</strong>
                <span>Sau khi dựng xong một video ưng ý, bấm "Lưu làm khuôn" ngay trên thẻ kết quả để tái sử dụng cho hàng loạt chủ đề mới.</span>
              </div>
            ) : (
              <div className="pd-utpl-grid">
                {templates.map((tpl) => {
                  const activeMode = getMode(tpl);
                  const compat = tpl.compatibility || analyzeProjectTemplateCompatibility({
                    meta: { format: tpl.format },
                    sb: tpl.styleName ? { style_name: tpl.styleName } : null,
                  });
                  const previewSlots = Array.isArray(tpl.previewSlots) ? tpl.previewSlots : [];
                  return (
                    <div key={tpl.id} className="pd-utpl-card">
                      <div className="pd-utpl-card-top">
                        <div className="pd-utpl-card-badges">
                          <span className="pd-utpl-pill num">{FMT_BADGE[tpl.format] || tpl.format || '16:9'}</span>
                          <span className="pd-utpl-pill num">{tpl.sceneCount || 0} cảnh</span>
                          <span className="pd-utpl-pill num">{Math.round(tpl.duration || 0)}s</span>
                          <span className="pd-utpl-pill num">{tpl.slotCount || 0} ô</span>
                          <span
                            className={`pd-utpl-compat-badge is-${compat.tier === 'ideal' ? 'ideal' : 'remix'}`}
                            title={compat.shortReason}
                          >
                            {compat.shortBadgeLabel || compat.badgeLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="pd-utpl-del-btn"
                          onClick={() => onDelete(tpl)}
                          disabled={deletingId === tpl.id}
                          title="Xóa khuôn này"
                          aria-label={`Xóa khuôn ${tpl.name}`}
                        >
                          <IconTrash size={13} />
                        </button>
                      </div>
                      <h3 className="pd-utpl-card-name">{tpl.name}</h3>
                      {tpl.description ? <p className="pd-utpl-card-desc">{tpl.description}</p> : null}
                      {compat.tier === 'remix_recommended' && compat.shortReason ? (
                        <p className="pd-utpl-compat-note">{compat.shortReason}</p>
                      ) : null}
                      {previewSlots.length ? (
                        <div className="pd-utpl-slot-chips">
                          {previewSlots.slice(0, 4).map((sl) => (
                            <span key={sl.id} className="pd-utpl-slot-chip" title={`${sl.label}: ${sl.defaultValue}`}>
                              {sl.defaultValue || sl.label}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="pd-utpl-card-foot">
                        <div className="pd-utpl-mode-switch" role="group" aria-label={`Chế độ dùng khuôn ${tpl.name}`}>
                          <button
                            type="button"
                            className={`pd-utpl-mode-btn${activeMode === 'strict' ? ' is-active' : ''}`}
                            onClick={() => setMode(tpl.id, 'strict')}
                            title="Giữ 100% bố cục, hoạt họa & hiệu ứng gốc; AI chỉ thay chữ, số liệu & mô hình 3D"
                          >
                            Giữ khung 100%
                          </button>
                          <button
                            type="button"
                            className={`pd-utpl-mode-btn${activeMode === 'remix' ? ' is-active' : ''}`}
                            onClick={() => setMode(tpl.id, 'remix')}
                            title="Giữ bảng màu, font chữ & nhịp cấu trúc nhưng AI được co giãn thêm cảnh mới"
                          >
                            Co giãn linh hoạt
                          </button>
                        </div>
                        <button
                          type="button"
                          className="pd-utpl-use-btn"
                          onClick={() => pickUserTemplate(tpl, activeMode)}
                        >
                          <IconSpark size={12} />
                          <span>Dùng khuôn</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
