import { IconCheck, IconClose, IconUpload } from './Icons.jsx';

function IconAlertTriangle({ size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 3.2 2.4 16.4h15.2L10 3.2Z" />
      <path d="M10 8.2v4.2M10 14.3h.01" />
    </svg>
  );
}

const FILE_STATE_LABEL = {
  pending: 'Chờ',
  uploading: 'Đang tải',
  done: 'Xong',
  error: 'Lỗi',
};

export function UploadStatusBar({ status, onDismiss, className = '' }) {
  if (!status) return null;
  const phase = status.phase || 'uploading';
  const files = Array.isArray(status.files) ? status.files : [];
  const totalCount = Number(status.totalCount ?? files.length) || 0;
  const doneCount = Number(status.doneCount ?? files.filter(f => f.status === 'done').length) || 0;
  const pct = Number.isFinite(Number(status.pct))
    ? Math.max(0, Math.min(100, Math.round(Number(status.pct))))
    : null;
  const isActive = phase === 'reading' || phase === 'uploading' || phase === 'processing';
  const isIndeterminate = phase === 'reading' || phase === 'processing';
  const canDismiss = (phase === 'done' || phase === 'error') && typeof onDismiss === 'function';

  let subText = '';
  if (phase === 'error' && status.error) subText = status.error;
  else if (phase === 'reading') subText = 'Đang kiểm tra kích thước & chuẩn bị bản xem trước';
  else if (phase === 'processing') subText = 'Máy chủ đang lưu trữ và phân tích dữ liệu tệp';

  return (
    <div
      className={`pd-upload-status is-${phase}${className ? ` ${className}` : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="pd-upload-status-head">
        <span className="pd-upload-status-icon" aria-hidden="true">
          {isActive ? (
            <span className="vp-spinner" />
          ) : phase === 'done' ? (
            <IconCheck size={13} />
          ) : phase === 'error' ? (
            <IconAlertTriangle size={14} />
          ) : (
            <IconUpload size={13} />
          )}
        </span>
        <div className="pd-upload-status-copy">
          <div className="pd-upload-status-title">{status.label || 'Đang tải tư liệu…'}</div>
          {subText ? <div className="pd-upload-status-sub" title={subText}>{subText}</div> : null}
        </div>
        <div className="pd-upload-status-meta">
          {totalCount > 1 ? (
            <span className="pd-upload-status-count num">{`${Math.min(doneCount, totalCount)}/${totalCount} tệp`}</span>
          ) : null}
          {pct != null && phase !== 'error' ? (
            <span className="pd-upload-status-pct num">{pct}%</span>
          ) : null}
          {canDismiss ? (
            <button
              type="button"
              className="pd-upload-status-close"
              aria-label="Đóng thông báo tải tệp"
              title="Đóng"
              onClick={onDismiss}
            >
              <IconClose size={12} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="pd-upload-status-track" aria-hidden="true">
        <div
          className={`pd-upload-status-fill${isIndeterminate ? ' is-indeterminate' : ''}`}
          style={!isIndeterminate && pct != null ? { width: `${pct}%` } : undefined}
        />
      </div>

      {files.length > 1 ? (
        <div className="pd-upload-file-list">
          {files.map((f, idx) => {
            const st = f?.status || 'pending';
            const badge = st === 'uploading' && Number.isFinite(Number(f.pct))
              ? `${Math.max(0, Math.min(100, Math.round(Number(f.pct))))}%`
              : (FILE_STATE_LABEL[st] || 'Chờ');
            return (
              <span key={f?.id || `${f?.name || 'f'}-${idx}`} className={`pd-upload-file-pill is-${st}`} title={f?.name || ''}>
                <span className="pd-upload-file-dot" aria-hidden="true" />
                <span className="pd-upload-file-name">{f?.name || `Tệp ${idx + 1}`}</span>
                <span className="pd-upload-file-state num">
                  {st === 'done' ? <IconCheck size={10} /> : badge}
                </span>
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
