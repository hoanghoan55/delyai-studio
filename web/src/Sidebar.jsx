import { memo, useEffect, useState, useRef } from 'react';
import { setS, selectProject, removeProject, resumeProject, refreshProjects, setView, openCollection, isProjectBusy } from './state.mjs';
import { useShallowSelector } from './storeHooks.mjs';
import { useI18n } from './i18n.mjs';
import { api } from './api.mjs';
import { TOOL_LABEL, isStuck } from './ui.jsx';
import {
  DelyaiMark, IconFolder, IconPlus, IconSearch, IconMore, IconPlay,
  IconClock, IconStar, IconTrash, IconServer
} from './Icons.jsx';

const READY = new Set(['ready']);
const BAD = new Set(['needs_fix', 'needs_qa_fix', 'error']);
const RUNNING = new Set(['running']);
const STATUS = {
  ready: 'sẵn sàng', running: 'đang chạy', needs_fix: 'lỗi bố cục', needs_qa_fix: 'lỗi QA',
  error: 'lỗi', imported: 'đã nhập', created: 'mới', awaiting_input: 'chờ bạn trả lời',
  storyboard: 'đang kịch bản', voice: 'đang giọng đọc', analyze: 'đang phân tích',
  timeline: 'đang dựng nhịp', code: 'đang dựng hình', validate: 'đang kiểm tra', render: 'đang xuất',
};
const QUIET = new Set(['ready', 'imported']);
const FMT_SHORT = f => ({ youtube: '16:9', tiktok: '9:16', instagram: '1:1', square: '1:1' }[f] || '16:9');

function ProjectThumb({ id, index = 0, hasPreview }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [id, hasPreview]);
  const variant = index % 4;
  return (
    <span className={`pthumb pthumb-v${variant}`} aria-hidden="true">
      {hasPreview === true && !failed ? <img src={`/projects/${encodeURIComponent(id)}/preview.jpg`} alt="" loading="lazy" onError={() => setFailed(true)} />
        : <span className="pthumb-fallback"><IconPlay size={12} filled /></span>}
    </span>
  );
}

const STATUS_EN = {
  ready: 'ready', running: 'running', needs_fix: 'layout fix', needs_qa_fix: 'QA fix',
  error: 'error', imported: 'imported', created: 'new', awaiting_input: 'waiting for reply',
  storyboard: 'scripting', voice: 'voicing', analyze: 'analyzing',
  timeline: 'timing', code: 'building', validate: 'checking', render: 'exporting',
};

const Sidebar = memo(function Sidebar({ studioLibraryTab, onStudioLibraryTabChange } = {}) {
  const { isEn, tx } = useI18n();
  const s = useShallowSelector(st => ({
    id: st.id,
    projects: st.projects,
    projectsLoading: st.projectsLoading,
    projectsError: st.projectsError,
    projectsErrorStatus: st.projectsErrorStatus,
    projectsSyncing: st.projectsSyncing,
    projectsSyncProgress: st.projectsSyncProgress,
    bootstrapRetry: st.bootstrapRetry,
    busy: st.busy,
  }));
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeSection, setActiveSection] = useState('all');
  const [menuProjectId, setMenuProjectId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const menuRef = useRef(null);

  const create = async e => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const p = await api.createCollection(name.trim());
      await refreshProjects();
      openCollection(p.id);
      setName('');
      setCreating(false);
      setOpen(false);
    } catch (e) {
      setS({ toast: e.message });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!menuProjectId) return;
    const onDown = e => { if (!menuRef.current?.contains(e.target)) setMenuProjectId(null); };
    const onKey = e => { if (e.key === 'Escape') setMenuProjectId(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuProjectId]);

  const all = s.projects || [];
  const usable = all.filter(p => p.id);
  const broken = all.length - usable.length;

  const needle = q.trim().toLowerCase();
  const filteredProjects = usable.filter(p => {
    if (needle && !String(p.title || p.brief || p.id || '').toLowerCase().includes(needle)) return false;
    if (activeSection === 'starred') return !!p.starred;
    if (activeSection === 'trash') return p.status === 'error';
    return true;
  });

  const startNewInStudio = () => {
    selectProject(null);
    setOpen(false);
    setView('video');
    requestAnimationFrame(() => {
      const msg = document.getElementById('msg');
      if (msg) msg.focus();
    });
  };

  const handleDelete = async (p, e) => {
    e.stopPropagation();
    setMenuProjectId(null);
    const vName = p.title || p.brief?.slice(0, 48) || p.id;
    if (!confirm(tx(`Xóa dự án "${vName}"? MP4 và dữ liệu sẽ bị xóa.`, `Delete project "${vName}"? Its MP4 and files will be removed.`))) return;
    try {
      await removeProject(p.id);
      setS({ toast: tx(`Đã xóa "${vName}".`, `Deleted "${vName}".`) });
    } catch (err) {
      setS({ toast: err.message || tx('Không thể xóa dự án.', 'Failed to delete project.') });
    }
  };

  const handleResume = async (p, e) => {
    e.stopPropagation();
    setMenuProjectId(null);
    try {
      const r = await resumeProject(p.id);
      setS({ toast: 'Chạy tiếp từ bước: ' + r.from, busy: true, live: 'Đang chạy tiếp từ bước ' + r.from });
    } catch (err) {
      setS({ toast: err.message || 'Không chạy tiếp được.' });
    }
  };

  const projectTone = p => {
    if (QUIET.has(p.status)) return 'quiet';
    if (RUNNING.has(p.status) || p.running) return 'run';
    if (BAD.has(p.status)) return 'err';
    return 'mid';
  };

  return (<>
    <button className="mtoggle" aria-expanded={open} aria-controls="sidebar"
      aria-label={open ? 'Đóng danh sách dự án' : 'Mở danh sách dự án'}
      onClick={() => setOpen(!open)}>{open ? 'Đóng' : 'Menu'}</button>
    {open ? <button className="mback" aria-label="Đóng danh sách dự án" onClick={() => setOpen(false)} /> : null}

    <aside className={'sidebar' + (open ? ' open' : '')} id="sidebar">
      <div className="studio-sidebar-top">
        <button type="button" className="studio-new-project-btn" onClick={startNewInStudio}>
          <IconPlus size={16} />
          <span>{tx('Video mới', 'New Video')}</span>
        </button>
        <button type="button" className="studio-sub-new-btn" onClick={() => setCreating(v => !v)}>
          {tx('＋ Project mới', '+ New Project')}
        </button>
      </div>
      {creating ? (
        <form className="collection-create" onSubmit={create}>
          <label>{tx('Tên project', 'Project name')}<input autoFocus aria-label={tx('Tên project', 'Project name')} maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder={tx('Ví dụ: Giải thích công nghệ', 'e.g. Tech Explainer Series')} /></label>
          <button className="pink-btn sm" disabled={!name.trim() || saving}>{saving ? tx('Đang tạo…', 'Creating...') : tx('Tạo project', 'Create project')}</button>
          <button type="button" className="chip" onClick={() => setCreating(false)}>{tx('Hủy', 'Cancel')}</button>
        </form>
      ) : null}

      <nav className="studio-nav-links" aria-label={tx('Bộ lọc dự án', 'Project filters')}>
        <button
          type="button"
          className={'studio-nav-link' + (activeSection === 'all' ? ' active' : '')}
          onClick={() => setActiveSection('all')}
        >
          <span className="studio-nav-link-left">
            <IconFolder size={15} />
            <span>{tx('Tất cả video', 'All Videos')}</span>
          </span>
          <span className="studio-nav-link-count num">{usable.length}</span>
        </button>

        <button
          type="button"
          className={'studio-nav-link' + (activeSection === 'recent' ? ' active' : '')}
          onClick={() => setActiveSection('recent')}
        >
          <span className="studio-nav-link-left">
            <IconClock size={15} />
            <span>{tx('Gần đây', 'Recent')}</span>
          </span>
          <span className="studio-nav-link-count num">{Math.min(12, usable.length)}</span>
        </button>

        <button
          type="button"
          className={'studio-nav-link' + (activeSection === 'starred' ? ' active' : '')}
          onClick={() => setActiveSection('starred')}
        >
          <span className="studio-nav-link-left">
            <IconStar size={15} />
            <span>{tx('Yêu thích', 'Starred')}</span>
          </span>
          <span className="studio-nav-link-count num">{usable.filter(p => p.starred).length}</span>
        </button>

        <button
          type="button"
          className={'studio-nav-link' + (activeSection === 'trash' ? ' active' : '')}
          onClick={() => setActiveSection('trash')}
        >
          <span className="studio-nav-link-left">
            <IconTrash size={15} />
            <span>{tx('Lỗi / Thùng rác', 'Errors / Trash')}</span>
          </span>
          <span className="studio-nav-link-count num">{broken}</span>
        </button>
      </nav>

      <div className="studio-sidebar-section-head">
        <span>{tx('VIDEO GẦN ĐÂY', 'RECENT VIDEOS')}</span>
        <button
          type="button"
          className="studio-sidebar-section-plus"
          onClick={startNewInStudio}
          title={tx('Tạo dự án mới', 'Create new video')}
          aria-label={tx('Tạo dự án mới', 'Create new video')}
        >
          <IconPlus size={14} />
        </button>
      </div>

      <div className="studio-sidebar-search">
        <IconSearch size={14} />
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={tx('Tìm dự án...', 'Search projects...')}
          aria-label={tx('Tìm dự án', 'Search projects')}
        />
        {q ? <button type="button" onClick={() => setQ('')} aria-label={tx('Xóa từ khóa', 'Clear search')}>×</button> : null}
      </div>

      <div className="plist">
        {s.projectsError ? (
          <div className="inline-error" role="alert">
            {tx('Không tải được danh sách.', 'Failed to load list.')} <button type="button" onClick={() => setS({ bootstrapRetry: s.bootstrapRetry + 1 })}>{tx('Thử lại', 'Retry')}</button>
          </div>
        ) : null}

        {/* Nhóm theo ngày */}
        <div className="pgroup groupByDay">
          <div className="pday" data-createdAt>{new Date().toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</div>
          {filteredProjects.map((p, idx) => {
            const isSelected = p.id === s.id;
            const isBusy = isProjectBusy(p.id) || !!p.running;
            const dur = +(p.render?.seconds || p.durationDrift?.got || p.duration || 30);
            const durText = `${Math.round(dur)}s`;
            const fmtText = FMT_SHORT(p.format);
            const vName = p.title || p.brief?.slice(0, 48) || p.id;
            const menuOpen = menuProjectId === p.id;
            const st = p.status;
            const tone = projectTone(p);
            const viLabel = STATUS[st] || st || 'mới';
            const label = isEn ? (STATUS_EN[st] || st || 'new') : viLabel;
            const dotLabel = !QUIET.has(tone) ? label : '';

            return (
              <div key={p.id} className="prow">
                <button
                  type="button"
                  className={'pitem' + (isSelected ? ' active' : '') + (isBusy ? ' is-running' : '')}
                  onClick={() => {
                    selectProject(p.id);
                    setOpen(false);
                  }}
                  title={vName}
                >
                  <ProjectThumb id={p.id} index={idx} hasPreview={p.hasPreview} />
                  <div className="studio-project-card-info">
                    <span className="ptitle">{vName}</span>
                    <span className={`dot ${tone}`}>{dotLabel}</span>
                  </div>
                </button>
                {isStuck(st) && tone === 'mid' ? (
                  <button
                    type="button"
                    className="presume"
                    onClick={e => handleResume(p, e)}
                    title={tx('Chạy tiếp dự án này từ bước còn dở', 'Resume from last completed step')}
                    aria-label={tx('Chạy tiếp dự án này từ bước còn dở', 'Resume from last completed step')}
                  >
                    ▶
                  </button>
                ) : null}
                <button
                  type="button"
                  className="prm"
                  onClick={e => handleDelete(p, e)}
                  title={tx('Xóa dự án này', 'Delete this project')}
                  aria-label={tx('Xóa dự án này', 'Delete this project')}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>

        {!filteredProjects.length ? (
          <div className="studio-empty-list">
            {s.projectsLoading ? tx('Đang tải dự án...', 'Loading projects...')
              : needle ? tx(`Không dự án nào khớp "${q}".`, `No projects match "${q}".`)
              : tx('Chưa có dự án nào. Bấm "Video mới" để tạo.', 'No projects yet. Click "New Video" to start.')}
          </div>
        ) : null}
      </div>
    </aside>
  </>);
});

export default Sidebar;
