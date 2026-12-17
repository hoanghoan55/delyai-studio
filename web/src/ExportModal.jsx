import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { setS } from './state.mjs';
import { DelyaiMark, IconFilm, IconFolder, IconCheck, IconPlay, IconDownload, IconMonitor, IconUser, IconShield, IconBolt } from './Icons.jsx';

function formatExportDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${m} m ${rem} s`;
  }
  return `${sec} s`;
}

function formatResolutionLabel(size, dims) {
  if (size === '720p' || dims?.h === 720 || dims?.w === 720) return '720P';
  return '1080P';
}

export default function ExportModal({
  open,
  phase,
  mode,
  s,
  d,
  size,
  quality,
  pct = 0,
  statusText = '',
  errorText = '',
  result = null,
  canForce = false,
  onCancel,
  onForceRender,
  onOpenMp4,
  onOpenFolder,
  onClose,
}) {
  const [imgErr, setImgErr] = useState(false);
  const [downloadTriggered, setDownloadTriggered] = useState(false);

  useEffect(() => {
    setImgErr(false);
    setDownloadTriggered(false);
  }, [s?.id, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && phase !== 'exporting') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, phase, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const isExporting = phase === 'exporting';
  const isDone = phase === 'done';
  const isError = phase === 'error' || phase === 'cancelled';

  const meta = d?.meta || s?.meta || {};
  const videoName = meta.title || d?.storyboard?.title || s?.id || 'Video';
  const durSec = meta.durationDrift?.got || d?.timeline?.dur || meta.duration || s?.duration || 15;
  const formatKey = meta.format || s?.format || 'youtube';
  const defaultDims = formatKey === 'tiktok'
    ? { w: 1080, h: 1920 }
    : (formatKey === 'square' || formatKey === 'instagram')
      ? { w: 1080, h: 1080 }
      : { w: 1920, h: 1080 };

  const fps = mode === 'gpu'
    ? (quality === 'draft' ? 30 : 60)
    : (meta.render?.fps || (quality === 'draft' ? 30 : 60));

  const resLabel = formatResolutionLabel(size, {
    w: result?.width || meta.render?.width || defaultDims.w,
    h: result?.height || meta.render?.height || defaultDims.h,
  });

  const realBytes = result?.size || (isDone ? meta.render?.size : 0) || 0;
  const estMb = Math.max(4, Math.round(durSec * (resLabel === '720P' ? 0.9 : 1.7) * (fps >= 60 ? 1.25 : 1)));
  const sizeText = realBytes > 0
    ? `${(realBytes / (1024 * 1024)).toFixed(1)} MB`
    : `${estMb}M (Ước tính)`;

  const ext = result?.ext || 'mp4';
  const codec = ext === 'webm' ? 'VP9 / WebM' : 'H.264';
  const safePct = isDone ? 100 : Math.max(0, Math.min(99.9, Number(pct || 0) * 100));
  const pctLabel = `${safePct.toFixed(1)}%`;

  const previewUrl = s?.id
    ? `/projects/${encodeURIComponent(s.id)}/preview.jpg?v=${encodeURIComponent((meta.validation?.at || meta.render?.at || '').replace(/\D/g, ''))}`
    : '';
  const playUrl = isDone
    ? (result?.blobUrl || (s?.id && (d?.hasVideo || s?.hasVideo) ? `/projects/${encodeURIComponent(s.id)}/out.mp4?v=${encodeURIComponent((meta.render?.at || Date.now()).toString())}` : ''))
    : '';

  const isEn = s?.uiLang === 'en';
  const heading = isDone
    ? (isEn ? 'Export Complete' : 'Xuất video hoàn tất')
    : isError
      ? (phase === 'cancelled' ? (isEn ? 'Export Cancelled' : 'Đã dừng xuất video') : (isEn ? 'Export Failed' : 'Xuất video chưa thành công'))
      : 'Exporting';

  const trialUpsellBanner = null;

  const rows = [
    [isEn ? 'Video Title' : 'Tên video', videoName],
    [isEn ? 'Duration' : 'Thời lượng', formatExportDuration(durSec)],
    [isEn ? 'File Size' : 'Dung lượng', sizeText],
    [isEn ? 'Resolution' : 'Độ phân giải', resLabel],
    [isEn ? 'Quality' : 'Chất lượng', quality === 'studio' ? (isEn ? 'High (Studio)' : 'Cao (Studio)') : (isEn ? 'Recommended' : 'Khuyến nghị')],
    [isEn ? 'Format' : 'Định dạng', ext.toUpperCase()],
    [isEn ? 'Frame Rate' : 'Tốc độ khung hình', `${fps} fps`],
  ];

  return createPortal(
    <div
      className="export-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Export video"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose?.();
      }}
    >
      <div className="export-modal-card">
        <div className="export-modal-header">
          <h2 className="export-modal-title">Export</h2>
          <button
            type="button"
            className="export-modal-close"
            onClick={onClose}
            aria-label={isExporting ? 'Thu nhỏ cửa sổ Export' : 'Đóng cửa sổ Export'}
            title={isExporting ? 'Thu nhỏ (quá trình xuất vẫn chạy nền)' : 'Đóng'}
          >
            x
          </button>
        </div>

        <>
            <div className="export-modal-body">
              <div className="export-modal-preview">
                {playUrl ? (
                  <video
                    src={playUrl}
                    poster={!imgErr && previewUrl ? previewUrl : undefined}
                    controls
                    playsInline
                    className="export-modal-media"
                  />
                ) : (!imgErr && previewUrl) ? (
                  <img
                    src={previewUrl}
                    alt={videoName}
                    className="export-modal-media"
                    onError={() => setImgErr(true)}
                  />
                ) : (
                  <div className="export-modal-media-placeholder">
                    <IconPlay size={28} />
                    <span>{videoName}</span>
                  </div>
                )}
                {!playUrl ? (
                  <div className="export-modal-preview-badge">
                    {mode === 'gpu' ? 'Xuất nhanh trên máy' : 'Xuất trên đám mây'}
                  </div>
                ) : null}
              </div>

              <div className="export-modal-info">
                <div className={`export-modal-status-head is-${phase}`}>
                  {isDone ? <IconCheck size={16} /> : null}
                  <span>{heading}</span>
                </div>

                <div className="export-modal-rows">
                  {rows.map(([label, val]) => (
                    <div className="export-modal-row" key={label}>
                      <span className="export-modal-label">{label}:</span>
                      <span className="export-modal-val" title={String(val)}>{val}</span>
                    </div>
                  ))}
                </div>

                {errorText ? (
                  <div className="export-modal-error" role="alert">{errorText}</div>
                ) : statusText ? (
                  <div className="export-modal-substatus mono">{statusText}</div>
                ) : null}
              </div>
            </div>

            {trialUpsellBanner}

            <div className="export-modal-footer">
              <div className="export-modal-progress-wrap">
                <span className="export-modal-pct mono">{pctLabel}</span>
                <div
                  className="export-modal-pbar"
                  role="progressbar"
                  aria-label="Tiến độ xuất video"
                  aria-valuenow={Math.round(safePct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`export-modal-pbar-fill${isDone ? ' is-done' : isError ? ' is-err' : ''}`}
                    style={{ width: `${Math.max(isExporting ? 2 : 0, safePct)}%` }}
                  />
                </div>
              </div>

              <div className="export-modal-actions">
                {isExporting ? (
                  <button type="button" className="export-modal-btn secondary" onClick={onCancel}>
                    Cancel
                  </button>
                ) : isDone ? (
                  <>
                    <button type="button" className="export-modal-btn primary" onClick={onOpenMp4}>
                      <IconFilm size={14} />
                      <span>Mở file MP4</span>
                    </button>
                    {onOpenFolder ? (
                      <button type="button" className="export-modal-btn secondary" onClick={onOpenFolder}>
                        <IconFolder size={14} />
                        <span>Mở thư mục</span>
                      </button>
                    ) : null}
                    <button type="button" className="export-modal-btn secondary" onClick={onClose}>
                      Đóng
                    </button>
                  </>
                ) : (
                  <>
                    {canForce && onForceRender ? (
                      <button type="button" className="export-modal-btn primary" onClick={onForceRender}>
                        Vẫn xuất MP4
                      </button>
                    ) : null}
                    <button type="button" className="export-modal-btn secondary" onClick={onClose}>
                      Đóng
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
      </div>
    </div>,
    document.body
  );
}
