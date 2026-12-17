import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { useS, setS, openCollection, chooseDesign, refreshProjects, setView, selectProject } from './state.mjs';
import { durationReadout } from './ui.jsx';
import ExportModal from './ExportModal.jsx';
import { useExportController } from './useExportController.mjs';
import {
  IconChevronLeft, IconEdit, IconCloudCheck, IconDownload, IconFilm, IconAspect,
  IconShare, IconSpark, IconBolt, IconUser
} from './Icons.jsx';

const HAS_CODE = ['ready', 'needs_fix', 'needs_qa_fix', 'imported', 'code', 'ok', 'unreviewed', 'needs_review', 'awaiting_input', 'done', 'progress'];
const statusLabel = s => s.busy ? 'Đang dựng…' : s.meta?.awaiting?.question ? 'Chờ bạn trả lời' : s.meta?.status === 'error' ? 'Có lỗi cần xem' : s.id ? 'Đã lưu' : 'Project mới';

export default function ProjectWorkspace() {
  const s = useS();
  const [savingRename, setSavingRename] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  const project = s.collections?.find(p => p.id === s.collectionId);
  const designs = project?.designs || [];
  const displayProject = project?.name || 'Project';
  const projectItem = s.projects?.find(p => p.id === s.id);
  const displayVideo = s.meta?.title || projectItem?.title || projectItem?.brief?.slice(0, 48) || (s.chat?.find(m => m.role === 'user')?.text || '').slice(0, 48) || (s.id ? s.id.replace(/^\d{8}-\d{6}-/, '') : 'Giới thiệu Delyai Studio');
  const prevVideoId = (s.meta?.branchedFrom && s.meta.branchedFrom !== s.id)
    ? s.meta.branchedFrom
    : (s.lastVideoId && s.lastVideoId !== s.id ? s.lastVideoId : null);

  const rename = async event => {
    event.preventDefault();
    if (!name.trim() || savingRename || !s.collectionId) return;
    setSavingRename(true);
    try {
      await api.renameCollection(s.collectionId, name.trim());
      await refreshProjects();
      setRenaming(false);
    } catch (error) {
      setS({ toast: error.message });
    } finally {
      setSavingRename(false);
    }
  };

  const dur = durationReadout(s.meta);
  const secVal = dur.got || s.meta?.duration || s.duration || 30;
  const frameVal = Math.round(secVal * 30);
  const hasCode = !!s.hasCode || (!!s.meta && (
    HAS_CODE.includes(s.meta.status)
    || s.meta.status === 'code'
    || !!s.meta.sceneManifestV1
    || (s.meta.codeChunks != null && s.meta.codeChunks >= 0)
    || !!s.meta.templateCompiledAt
    || !!s.meta.sceneManifestCompiledAt
    || Number(s.meta.versions) > 0
  ));
  const effectiveSize = s.exportSize || 'auto';
  const effectiveQuality = s.exportQuality || 'smooth';
  const exportDetail = {
    meta: s.meta,
    storyboard: s.storyboard,
    timeline: s.timeline,
    hasCode,
    hasVideo: s.hasVideo,
    hasPreview: s.hasPreview,
  };
  const exp = useExportController({
    s,
    d: exportDetail,
    size: effectiveSize,
    quality: effectiveQuality,
  });

  const expRef = useRef(exp);
  expRef.current = exp;
  useEffect(() => {
    const onTriggerRender = (ev) => {
      if (document.querySelector('.desktop-export-bar')) return;
      const mode = ev?.detail?.mode === 'ffmpeg' ? 'ffmpeg' : 'gpu';
      if (mode === 'ffmpeg') expRef.current.go(false);
      else expRef.current.goClientGpu();
    };
    window.addEventListener('motion:trigger-render', onTriggerRender);
    return () => window.removeEventListener('motion:trigger-render', onTriggerRender);
  }, []);

  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.motionDesktop?.isDesktopApp);
  const isRenderingNow = exp.localRendering || exp.exportPhase === 'exporting' || (s.busy && s.renderPct != null && s.renderPct < 1);

  const triggerExport = async () => {
    if (!isDesktopApp) {
      await exp.goClientGpu();
      return;
    }
    if (!s.id) {
      document.getElementById('msg')?.focus();
      return;
    }
    if (isRenderingNow) {
      exp.openActiveExportModal();
      return;
    }
    if (!hasCode || s.busy) return;
    await exp.goClientGpu();
  };

  const handleShare = () => {
    if (s.id && s.hasVideo) {
      navigator.clipboard?.writeText(window.location.origin + `/projects/${s.id}/out.mp4`);
      setS({ toast: 'Đã sao chép liên kết video vào clipboard!' });
    } else {
      navigator.clipboard?.writeText(window.location.href);
      setS({ toast: 'Đã sao chép liên kết dự án vào clipboard!' });
    }
  };

  return (
    <header className="project-workspace studio-subbar" aria-label="Điều hướng project và video">
      <div className="workspace-main-line">
        {/* Left: Back chevron + Project title with edit pencil + Save status */}
        <div className="workspace-left-group">
          <button
            type="button"
            className="workspace-back-icon"
            onClick={() => selectProject(null)}
            title="Quay lại danh sách"
            aria-label="Quay lại danh sách"
          >
            <IconChevronLeft size={16} />
          </button>

          <div className="workspace-crumb" title={s.collectionId ? `${displayProject} / ${displayVideo}` : displayVideo}>
            {s.collectionId && s.id ? (
              <>
                <button type="button" className="workspace-back" onClick={() => openCollection(s.collectionId)} title="Quay lại project">{displayProject}</button>
                <i aria-hidden="true">/</i>
              </>
            ) : null}
            <h1>{displayVideo}</h1>
            <button
              type="button"
              className="workspace-edit-btn"
              onClick={() => { setName(s.collectionId ? displayProject : displayVideo); setRenaming(v => !v); }}
              title={s.collectionId ? "Đổi tên project" : "Đổi tên video"}
              aria-label={s.collectionId ? "Sửa nhanh tên project" : "Sửa nhanh tên video"}
            >
              <IconEdit size={13} />
            </button>
            <small className={s.busy ? 'workspace-status is-busy' : s.meta?.status === 'error' ? 'workspace-status is-err' : 'workspace-status'}>
              <IconCloudCheck size={13} />
              <span>{s.id ? 'Saved' : statusLabel(s)}</span>
            </small>
          </div>
          {prevVideoId ? (
            <button
              type="button"
              className="workspace-pill"
              onClick={() => { selectProject(prevVideoId); setS({ tabReq: { tab: 'preview', seq: Date.now() } }); }}
              title="Quay lại màn hình Preview của video trước"
            >
              <span>Preview video trước</span>
            </button>
          ) : null}
        </div>

        {/* Center/Right metadata controls (Export Resolution) */}
        <div className="workspace-meta-pills" aria-label="Thông số độ phân giải xuất video">
          <label className="workspace-pill workspace-pill-select" title="Độ phân giải xuất">
            <IconAspect size={13} />
            <select
              aria-label="Độ phân giải xuất"
              value={s.exportSize || 'auto'}
              onChange={e => setS({ exportSize: e.target.value })}
            >
              <option value="auto">FHD (1080p)</option>
              <option value="1080p">FHD (1080p)</option>
              <option value="720p">HD (720p)</option>
            </select>
          </label>
        </div>

        {/* Right action buttons: Share, Export */}
        <div className="workspace-actions">
          <button
            type="button"
            className="workspace-action-btn workspace-share-action"
            onClick={handleShare}
            title="Chia sẻ video hoặc dự án"
          >
            <IconShare size={14} />
            <span>Share</span>
          </button>

          {/* Export button with neon yellow accent */}
          <button
            type="button"
            className="workspace-export-btn"
            onClick={triggerExport}
            disabled={s.id ? ((!hasCode && !isRenderingNow) || (s.busy && !isRenderingNow)) : false}
            title={s.id ? (isRenderingNow ? 'Mở cửa sổ tiến trình xuất video' : 'Xuất video MP4') : 'Tạo video mới'}
          >
            <IconDownload size={14} />
            <span>{s.id ? (s.renderPct != null && s.renderPct < 1 ? `Export ${Math.round(s.renderPct * 100)}%` : 'Export 1080p') : 'Export'}</span>
          </button>
        </div>
      </div>
      <ExportModal
        open={exp.modalOpen}
        phase={exp.exportPhase}
        mode={exp.exportMode}
        s={s}
        d={exportDetail}
        size={effectiveSize}
        quality={effectiveQuality}
        pct={s.renderPct || 0}
        statusText={s.renderTxt || ''}
        errorText={exp.exportError}
        result={exp.exportResult}
        canForce={exp.exportCanForce}
        onCancel={exp.cancelExport}
        onForceRender={() => exp.go(true)}
        onOpenMp4={exp.openMp4}
        onOpenFolder={exp.openFolder}
        onClose={() => exp.setModalOpen(false)}
      />
    </header>
  );
}
