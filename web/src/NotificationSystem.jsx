import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useS,
  setS,
  selectProject,
  dismissToast,
  toggleNotificationCenter,
  closeNotificationCenter,
  markNotificationRead,
  markAllNotificationsRead,
  clearNotifications,
} from './state.mjs';
import {
  IconBell,
  IconCheckCircle,
  IconAlertTriangle,
  IconAlertCircle,
  IconInfo,
  IconClose,
} from './Icons.jsx';

function ToneIcon({ tone, size = 14 }) {
  if (tone === 'success') return <IconCheckCircle size={size} />;
  if (tone === 'warning') return <IconAlertTriangle size={size} />;
  if (tone === 'error') return <IconAlertCircle size={size} />;
  return <IconInfo size={size} />;
}

function executeNotificationAction(action) {
  if (!action) return;
  const kind = action.kind || '';
  if (kind === 'open-preview') {
    const pid = action.projectId;
    if (pid && window.__getS?.().id !== pid) selectProject(pid);
    setS({
      tabReq: { tab: 'preview', seq: Date.now() },
      activePanelTab: 'preview',
      view: 'video',
      showProjectsOverview: false,
      showPromptGuide: false,
    });
    return;
  }
  if (kind === 'open-checks') {
    const pid = action.projectId;
    if (pid && window.__getS?.().id !== pid) selectProject(pid);
    setS({
      tabReq: { tab: 'checks', seq: Date.now() },
      activePanelTab: 'checks',
      view: 'video',
      showProjectsOverview: false,
      showPromptGuide: false,
    });
    return;
  }
  if (kind === 'open-project' && action.projectId) {
    selectProject(action.projectId);
    setS({ view: 'video', showProjectsOverview: false, showPromptGuide: false });
  }
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  try {
    return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function ToastCard({ item }) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.durationMs || 4200);
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    remainingRef.current = item.durationMs || 4200;
  }, [item.id, item.durationMs]);

  useEffect(() => {
    if (item.sticky || paused) return undefined;
    startedAtRef.current = Date.now();
    const waitMs = Math.max(400, remainingRef.current);
    const timer = window.setTimeout(() => {
      dismissToast(item.id);
    }, waitMs);
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [item.id, item.sticky, paused]);

  const tone = item.tone || 'info';
  const role = tone === 'error' ? 'alert' : 'status';

  return (
    <div
      className={`pd-toast is-${tone}${paused ? ' is-paused' : ''}`}
      role={role}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className={`pd-toast-icon is-${tone}`} aria-hidden="true">
        <ToneIcon tone={tone} size={15} />
      </span>
      <div className="pd-toast-body">
        <strong className="pd-toast-title">{item.title}</strong>
        {item.detail ? <p className="pd-toast-detail">{item.detail}</p> : null}
        {item.action?.label ? (
          <div className="pd-toast-actions">
            <button
              type="button"
              className="pd-toast-action-btn"
              onClick={() => {
                markNotificationRead(item.id);
                executeNotificationAction(item.action);
                dismissToast(item.id);
              }}
            >
              {item.action.label}
            </button>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="pd-toast-close"
        aria-label="Đóng thông báo"
        title="Đóng"
        onClick={() => dismissToast(item.id)}
      >
        <IconClose size={12} />
      </button>
      {!item.sticky ? (
        <span
          className={`pd-toast-progress is-${tone}`}
          style={{ animationDuration: `${item.durationMs || 4200}ms` }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}

/**
 * Global fixed top-right toast stack across all Studio views and modals.
 */
export function NotificationViewport() {
  const s = useS();
  const toasts = Array.isArray(s.toasts) ? s.toasts : [];
  if (!toasts.length) return null;

  return (
    <div className="pd-toast-stack" aria-label="Thông báo nhanh" aria-live="polite">
      {toasts.map(item => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}

const NOTIF_FILTERS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'unread', label: 'Chưa đọc' },
  { id: 'build', label: 'Dựng & Xuất' },
  { id: 'warn', label: 'Cảnh báo' },
];

/**
 * Compact topbar bell trigger + fixed Notification Center history popover.
 */
export function NotificationBell() {
  const s = useS();
  const isOpen = !!s.notificationCenterOpen;
  const list = Array.isArray(s.notifications) ? s.notifications : [];
  const [filter, setFilter] = useState('all');
  const wrapRef = useRef(null);

  const unreadList = useMemo(() => list.filter(n => !n.read), [list]);
  const unreadCount = unreadList.length;
  const topSeverity = unreadList.some(n => n.tone === 'error')
    ? 'error'
    : unreadList.some(n => n.tone === 'warning')
      ? 'warning'
      : 'info';

  const filtered = useMemo(() => {
    if (filter === 'unread') return list.filter(n => !n.read);
    if (filter === 'build') return list.filter(n => n.category === 'build' || n.category === 'export');
    if (filter === 'warn') return list.filter(n => n.tone === 'warning' || n.tone === 'error');
    return list;
  }, [list, filter]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') closeNotificationCenter();
    };
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        closeNotificationCenter();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onOutside);
    };
  }, [isOpen]);

  return (
    <div className="pd-notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`workspace-pill workspace-update-pill is-idle is-icon-only pd-notif-bell${isOpen ? ' is-open' : ''}`}
        onClick={toggleNotificationCenter}
        aria-label={unreadCount > 0 ? `Trung tâm thông báo (${unreadCount} chưa đọc)` : 'Trung tâm thông báo'}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Trung tâm thông báo'}
      >
        <IconBell size={14} />
        {unreadCount > 0 ? (
          <span className={`pd-notif-badge is-${topSeverity} num`} aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <div className="pd-notif-popover" role="dialog" aria-label="Trung tâm thông báo">
          <div className="pd-notif-head">
            <div className="pd-notif-head-left">
              <strong>Thông báo</strong>
              {unreadCount > 0 ? (
                <span className="pd-notif-unread-pill num">{unreadCount} mới</span>
              ) : null}
            </div>
            <div className="pd-notif-head-actions">
              <button
                type="button"
                className="pd-notif-head-btn"
                disabled={unreadCount === 0}
                onClick={markAllNotificationsRead}
              >
                Đọc hết
              </button>
              <button
                type="button"
                className="pd-notif-head-btn"
                disabled={list.length === 0}
                onClick={clearNotifications}
              >
                Xóa
              </button>
            </div>
          </div>

          <div className="pd-notif-filters" role="tablist" aria-label="Lọc thông báo">
            {NOTIF_FILTERS.map(f => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`pd-notif-filter-btn${filter === f.id ? ' is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="pd-notif-list">
            {filtered.length === 0 ? (
              <div className="pd-notif-empty">
                <IconBell size={20} />
                <strong>{list.length === 0 ? 'Chưa có thông báo nào' : 'Không có thông báo khớp bộ lọc'}</strong>
                <span>Mọi cảnh báo tương thích, tiến độ dựng, QA và xuất MP4 sẽ được lưu tại đây.</span>
              </div>
            ) : filtered.map(item => (
              <div
                key={item.id}
                className={`pd-notif-item is-${item.tone || 'info'}${item.read ? ' is-read' : ' is-unread'}`}
                onClick={() => {
                  if (!item.read) markNotificationRead(item.id);
                }}
              >
                <span className={`pd-notif-item-icon is-${item.tone || 'info'}`} aria-hidden="true">
                  <ToneIcon tone={item.tone || 'info'} size={14} />
                </span>
                <div className="pd-notif-item-main">
                  <div className="pd-notif-item-top">
                    <strong>{item.title}</strong>
                    <span className="pd-notif-item-time num">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                  {item.detail ? <p className="pd-notif-item-detail">{item.detail}</p> : null}
                  {item.action?.label ? (
                    <button
                      type="button"
                      className="pd-notif-item-action"
                      onClick={(e) => {
                        e.stopPropagation();
                        markNotificationRead(item.id);
                        closeNotificationCenter();
                        executeNotificationAction(item.action);
                      }}
                    >
                      {item.action.label}
                    </button>
                  ) : null}
                </div>
                {!item.read ? <i className="pd-notif-unread-dot" aria-label="Chưa đọc" /> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Contextual Composer preflight advisory bar catching template / Brand Kit / credit
 * conflicts before the user sends a prompt or spends Credits.
 */
export function ComposerPreflightBar({
  advisories = [],
  dismissedIds = [],
  onAction,
  onDismiss,
}) {
  const [expanded, setExpanded] = useState(false);
  const dismissedSet = useMemo(() => new Set(dismissedIds || []), [dismissedIds]);
  const visible = useMemo(
    () => (Array.isArray(advisories) ? advisories.filter(item => item && !dismissedSet.has(item.id)) : []),
    [advisories, dismissedSet],
  );

  if (!visible.length) return null;

  const displayed = expanded ? visible : visible.slice(0, 2);
  const hiddenCount = visible.length - displayed.length;

  return (
    <div className="pd-preflight-bar" role="region" aria-label="Kiểm tra tương thích trước khi tạo video">
      {displayed.map(item => (
        <div key={item.id} className={`pd-preflight-item is-${item.severity || 'info'}`} role={item.severity === 'error' ? 'alert' : 'status'}>
          <span className={`pd-preflight-icon is-${item.severity || 'info'}`} aria-hidden="true">
            <ToneIcon tone={item.severity === 'error' ? 'error' : item.severity === 'warning' ? 'warning' : 'info'} size={13} />
          </span>
          <div className="pd-preflight-content">
            <span className="pd-preflight-msg">{item.message}</span>
            {Array.isArray(item.actions) && item.actions.length ? (
              <div className="pd-preflight-actions">
                {item.actions.map(act => (
                  <button
                    key={`${item.id}:${act.kind}`}
                    type="button"
                    className={`pd-preflight-btn${act.primary ? ' is-primary' : ''}`}
                    onClick={() => onAction?.(act, item)}
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {onDismiss && item.severity !== 'error' ? (
            <button
              type="button"
              className="pd-preflight-close"
              aria-label="Ẩn lưu ý này"
              title="Ẩn lưu ý"
              onClick={() => onDismiss(item.id)}
            >
              <IconClose size={11} />
            </button>
          ) : null}
        </div>
      ))}
      {visible.length > 2 ? (
        <button
          type="button"
          className="pd-preflight-more"
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? 'Thu gọn lưu ý' : `+${hiddenCount} lưu ý tương thích khác`}
        </button>
      ) : null}
    </div>
  );
}
