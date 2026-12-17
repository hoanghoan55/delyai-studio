import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { chooseProjectDesign, openCollection, refreshProjects, removeProject, resumeProject, selectProject, setS, useS } from './state.mjs';
import { useI18n } from './i18n.mjs';
import { isStuck } from './ui.jsx';
import ProjectVideoIntake from './ProjectVideoIntake.jsx';
import { useDialogFocus } from './useDialogFocus.js';
import {
  IconArrowRight,
  IconChevronLeft,
  IconEdit,
  IconFolder,
  IconPlay,
  IconPlus,
  IconSearch,
  IconStudio,
} from './Icons.jsx';

const STATUS = {
  ready: 'Sẵn sàng', running: 'Đang dựng', awaiting_input: 'Chờ bạn trả lời',
  error: 'Có lỗi', needs_fix: 'Cần sửa hình', needs_qa_fix: 'Cần kiểm tra',
  created: 'Bản nháp', imported: 'Đã nhập',
};
const STATUS_EN = {
  ready: 'Ready', running: 'Building', awaiting_input: 'Awaiting Reply',
  error: 'Error', needs_fix: 'Needs Fix', needs_qa_fix: 'QA Review',
  created: 'Draft', imported: 'Imported',
};
const STATUS_FILTERS = [
  { id: 'all', label: 'Tất cả', labelEn: 'All' },
  { id: 'ready', label: 'Sẵn sàng', labelEn: 'Ready' },
  { id: 'active', label: 'Đang dựng', labelEn: 'Building' },
  { id: 'issue', label: 'Cần sửa', labelEn: 'Issues' },
];
const formatName = value => ({ youtube: '16:9', tiktok: '9:16', instagram: '1:1', square: '1:1' }[value] || value || '16:9');
const dateName = value => value ? new Date(value).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

function PreviewImage({ src }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  return failed ? null : <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function VideoCard({ video }) {
  const { isEn, tx } = useI18n();
  const player = useRef(null);
  const [hovering, setHovering] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const playable = !!video.production?.artifactExists;
  const title = video.title || video.brief?.slice(0, 80) || video.id;
  const measuredSeconds = +(video.render?.seconds || video.durationDrift?.got || 0);
  const showPreview = video.hasPreview === true;
  const preview = showPreview ? `/projects/${encodeURIComponent(video.id)}/preview.jpg` : '';
  const durLabel = measuredSeconds > 0 ? `${measuredSeconds.toFixed(1)}s` : (video.duration ? `~${video.duration}s` : '—');
  const start = () => {
    if (!playable || !player.current) return;
    player.current.play().then(() => setHovering(true)).catch(() => setHovering(false));
  };
  const stop = () => {
    player.current?.pause();
    if (player.current) player.current.currentTime = 0;
    setHovering(false);
  };
  const remove = async () => {
    try { await removeProject(video.id); } catch (error) { setS({ toast: error.message || 'Không xóa được video.' }); }
  };
  return <article className="overview-video-card">
    <button className="overview-video-image" type="button" onClick={() => selectProject(video.id)}
      onMouseEnter={start} onMouseLeave={stop} onFocus={start} onBlur={stop}
      aria-label={`Mở video ${title}`}>
      <span className="overview-image-fallback">{video.status === 'awaiting_input' ? 'Chờ brief' : 'Delyai Studio'}</span>
      {preview ? <PreviewImage src={preview} /> : null}
      {playable ? <video ref={player} src={`/projects/${encodeURIComponent(video.id)}/out.mp4`} {...(preview ? { poster: preview } : {})} muted loop playsInline preload="none" className={hovering ? 'playing' : ''} /> : null}
      <span className="overview-video-play">
        <IconPlay size={11} filled />
        <span>{hovering ? tx('Đang phát', 'Playing') : tx('Mở video', 'Open video')}</span>
      </span>
      <span className="po-video-badges">
        <span className="num">{formatName(video.format)}</span>
        <span className="num" title={measuredSeconds > 0 ? tx('Thời lượng đo từ bản dựng', 'Measured duration') : tx('Thời lượng yêu cầu', 'Target duration')}>{durLabel}</span>
      </span>
    </button>
    <div className="overview-video-info">
      <strong title={title}>{title}</strong>
      <div className="overview-video-facts">
        <span className={'overview-status overview-status-' + (video.status || 'created')}>{(isEn ? STATUS_EN[video.status] : STATUS[video.status]) || tx('Đang thực hiện', 'In progress')}</span>
        <span className="num">{dateName(video.render?.at || video.createdAt || video.created) || tx('Mới tạo', 'Just now')}</span>
      </div>
      <div className="overview-card-actions">
        <button type="button" onClick={() => selectProject(video.id)}>{tx('Mở trong Studio', 'Open in Studio')}</button>
        {isStuck(video.status) ? <button type="button" onClick={() => resumeProject(video.id).catch(error => setS({ toast: error.message }))}>{tx('Chạy tiếp', 'Resume')}</button> : null}
        {confirming ? (
          <span className="overview-delete-confirm" role="group" aria-label={`Delete ${title}`}>
            <span>{tx('Xóa MP4?', 'Delete MP4?')}</span>
            <button type="button" onClick={remove}>{tx('Xác nhận', 'Confirm')}</button>
            <button type="button" onClick={() => setConfirming(false)}>{tx('Hủy', 'Cancel')}</button>
          </span>
        ) : (
          <button type="button" className="overview-delete" onClick={() => setConfirming(true)} aria-label={`Delete ${title}`}>{tx('Xóa', 'Delete')}</button>
        )}
      </div>
    </div>
  </article>;
}

export default function ProjectOverview() {
  const s = useS();
  const { isEn, tx } = useI18n();
  const collections = s.collections || [];
  const project = collections.find(item => item.id === s.collectionId);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [creating, setCreating] = useState(false), [projectName, setProjectName] = useState(''), [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState(false), [renameValue, setRenameValue] = useState('');
  const designVersion = s.designVersion ?? project?.designs?.at(-1)?.version ?? null;
  const closeIntake = () => setS({ projectIntakeOpen: false });
  const dialogRef = useDialogFocus(!!s.projectIntakeOpen && !!project, closeIntake);

  useEffect(() => {
    setStatusFilter('all');
    setQuery('');
    setRenaming(false);
  }, [s.collectionId]);

  const createProject = async event => {
    event.preventDefault(); if (!projectName.trim() || saving) return;
    setSaving(true);
    try { const next = await api.createCollection(projectName.trim()); await refreshProjects(); openCollection(next.id); setProjectName(''); setCreating(false); }
    catch (error) { setS({ toast: error.message || 'Không tạo được project.' }); }
    finally { setSaving(false); }
  };
  const rename = async event => {
    event.preventDefault(); if (!project || !renameValue.trim() || saving) return;
    setSaving(true);
    try { await api.renameCollection(project.id, renameValue.trim()); await refreshProjects(); setRenaming(false); }
    catch (error) { setS({ toast: error.message || 'Không đổi được tên project.' }); }
    finally { setSaving(false); }
  };

  const openStudioFresh = () => {
    setS({ showProjectsOverview: false, showPromptGuide: false, view: 'video' });
  };

  const all = collections.filter(item => `${item.name} ${(item.videos || []).map(v => v.title || '').join(' ')}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const projectVideos = (project?.videos || [])
    .map(item => (s.projects || []).find(p => p.id === item.id) || item)
    .sort((a, b) => String(b.createdAt || b.created || '').localeCompare(String(a.createdAt || a.created || '')));
  const filteredVideos = projectVideos
    .filter(item => `${item.title || ''} ${item.brief || ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .filter(item => {
      if (statusFilter === 'ready') return item.status === 'ready';
      if (statusFilter === 'active') return item.status === 'running' || item.status === 'awaiting_input' || item.status === 'created';
      if (statusFilter === 'issue') return item.status === 'error' || item.status === 'needs_fix' || item.status === 'needs_qa_fix';
      return true;
    });

  const readyCount = projectVideos.filter(item => item.status === 'ready').length;
  const activeCount = projectVideos.filter(item => item.status === 'running' || item.status === 'awaiting_input').length;
  const latestVideo = projectVideos[0];

  const allProjectsList = (s.projects || []).filter(p => p.id);
  const totalVideoCount = allProjectsList.length || collections.reduce((sum, c) => sum + (c.videos?.length || 0), 0);
  const readyTotalCount = allProjectsList.filter(p => p.status === 'ready').length;

  return <main className="project-overview" aria-label={project ? `Project ${project.name}` : 'Tất cả project'}>
    <div className="overview-shell">
      {s.collectionsError ? (
        <div className="inline-error" role="alert">Không tải được project. Danh sách đang hiển thị là lần cuối tải thành công. <button type="button" onClick={() => setS({ bootstrapRetry: s.bootstrapRetry + 1 })}>Thử lại</button></div>
      ) : null}

      {project ? <>
        <button type="button" className="overview-back" onClick={() => openCollection(null)}>
          <IconChevronLeft size={14} />
          <span>Tất cả project</span>
        </button>

        <header className="po-hero">
          <div className="po-hero-copy">
            <span className="po-kicker">
              <IconFolder size={13} />
              <span>Project</span>
            </span>
            <h1>{project.name}</h1>
            <p className="num">{project.videos?.length || 0} video{project.designs?.length ? ` · ${project.designs.length} phong cách chung` : ''}</p>
          </div>
          <div className="po-hero-actions">
            <button type="button" className="po-btn-secondary" onClick={() => { setRenameValue(project.name); setRenaming(value => !value); }}>
              <IconEdit size={13} />
              <span>Đổi tên</span>
            </button>
            <button className="po-btn-primary" type="button" onClick={() => setS({ projectIntakeOpen: true })}>
              <IconPlus size={14} />
              <span>Tạo video trong project</span>
            </button>
          </div>
        </header>

        {renaming ? (
          <form onSubmit={rename} className="po-create-card overview-rename">
            <label>
              Tên project mới
              <input aria-label="Tên project mới" value={renameValue} onChange={event => setRenameValue(event.target.value)} maxLength={120} autoFocus />
            </label>
            <div className="po-create-actions">
              <button className="po-btn-primary sm" disabled={saving || !renameValue.trim()}>{saving ? 'Đang lưu…' : 'Lưu tên'}</button>
              <button type="button" className="po-btn-secondary sm" onClick={() => setRenaming(false)}>Hủy</button>
            </div>
          </form>
        ) : null}

        <div className="overview-project-tools">
          <label>
            Thiết kế mặc định cho video mới
            <select value={designVersion ?? ''} onChange={event => chooseProjectDesign(event.target.value)}>
              <option value="">Thiết kế mới</option>
              {(project.designs || []).map(design => (
                <option key={design.version} value={design.version}>
                  v{design.version} · {design.font || 'Phong cách Project'}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="overview-project-summary" aria-label="Tình trạng project">
          <div><strong className="num">{readyCount}</strong><span>Video hoàn tất</span></div>
          <div><strong className="num">{activeCount}</strong><span>Đang dựng hoặc chờ brief</span></div>
          <div><strong className="num">{latestVideo ? dateName(latestVideo.render?.at || latestVideo.createdAt || latestVideo.created) : 'Chưa có'}</strong><span>Cập nhật gần nhất</span></div>
        </div>

        <div className="overview-section-head">
          <div className="po-section-left">
            <h2>Video trong project <small className="num">{filteredVideos.length}</small></h2>
            {projectVideos.length ? (
              <div className="po-filter-pills" role="tablist" aria-label="Lọc trạng thái video">
                {STATUS_FILTERS.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === f.id}
                    className={'po-filter-pill' + (statusFilter === f.id ? ' active' : '')}
                    onClick={() => setStatusFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {project.videos?.length ? (
            <label className="po-search-box">
              <IconSearch size={14} />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm video…" aria-label="Tìm video trong project" />
            </label>
          ) : null}
        </div>

        {filteredVideos.length ? (
          <div className="overview-video-grid">{filteredVideos.map(video => <VideoCard key={video.id} video={video} />)}</div>
        ) : (
          <div className="overview-empty">
            <strong>{query || statusFilter !== 'all' ? 'Không tìm thấy video phù hợp' : 'Project chưa có video'}</strong>
            <p>{query || statusFilter !== 'all' ? 'Thử từ khóa khác hoặc chuyển bộ lọc trạng thái về Tất cả.' : 'Tạo video đầu tiên và dùng chung thiết kế này cho các tập tiếp theo.'}</p>
            {!query && statusFilter === 'all' ? (
              <button type="button" className="po-btn-primary sm" onClick={() => setS({ projectIntakeOpen: true })}>
                <IconPlus size={13} />
                <span>Tạo video đầu tiên</span>
              </button>
            ) : null}
          </div>
        )}
      </> : <>
        <header className="po-hero">
          <div className="po-hero-copy">
            <span className="po-kicker">
              <IconFolder size={13} />
              <span>{tx('Không gian dự án · Delyai Studio', 'Workspace · Motion Studio')}</span>
            </span>
            <h1>{tx('Project của tôi', 'My Projects')}</h1>
            <p>{tx('Mỗi project lưu thiết kế đồ họa dùng chung và quản lý nhiều video độc lập.', 'Each project stores a shared visual design system and groups multiple videos.')}</p>
            <div className="po-stat-strip num">
              <span><strong>{collections.length}</strong> {tx('Project', 'Projects')}</span>
              <span><strong>{totalVideoCount}</strong> {tx('Video', 'Videos')}</span>
              <span><strong>{readyTotalCount}</strong> {tx('Sẵn sàng', 'Ready')}</span>
            </div>
          </div>
          <div className="po-hero-actions">
            <button type="button" className="po-btn-secondary" onClick={openStudioFresh}>
              <IconStudio size={14} />
              <span>{tx('Mở Studio', 'Open Studio')}</span>
            </button>
            <button className="po-btn-primary" type="button" onClick={() => setCreating(value => !value)}>
              <IconPlus size={14} />
              <span>{tx('Project mới', 'New Project')}</span>
            </button>
          </div>
        </header>

        {creating ? (
          <form className="po-create-card overview-create" onSubmit={createProject}>
            <label>
              {tx('Tên project', 'Project name')}
              <input autoFocus value={projectName} onChange={event => setProjectName(event.target.value)} maxLength={120} placeholder={tx('Ví dụ: Giải thích công nghệ', 'e.g. Tech Explainers')} />
            </label>
            <div className="po-create-actions">
              <button className="po-btn-primary sm" disabled={saving || !projectName.trim()}>{saving ? tx('Đang tạo…', 'Creating...') : tx('Tạo project', 'Create project')}</button>
              <button type="button" className="po-btn-secondary sm" onClick={() => setCreating(false)}>{tx('Hủy', 'Cancel')}</button>
            </div>
          </form>
        ) : null}

        <div className="overview-section-head">
          <div>
            <h2>{tx('Tất cả project', 'All projects')} <small className="num">{collections.length}</small></h2>
          </div>
          {collections.length ? (
            <label className="po-search-box">
              <IconSearch size={14} />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={tx('Tìm project hoặc video…', 'Search projects or videos...')} aria-label={tx('Tìm project', 'Search projects')} />
            </label>
          ) : null}
        </div>

        {(s.collectionsLoading || s.projectsSyncing) && !all.length ? (
          <div className="overview-collection-grid" aria-label="Đang tải project">
            {[1, 2, 3].map(n => <div className="skeleton-card" key={n}><span className="skeleton-media" /><span className="skeleton-line" /><span className="skeleton-line short" /></div>)}
          </div>
        ) : all.length ? (
          <div className="overview-collection-grid">
            {all.map(item => (
              <button type="button" className="overview-collection-card" key={item.id} onClick={() => openCollection(item.id)}>
                <span className="overview-collection-art">
                  <span>{item.name?.slice(0, 1).toLocaleUpperCase() || 'P'}</span>
                  {(item.videos || []).filter(v => v.hasPreview === true).slice(0, 3).map(video => <PreviewImage key={video.id} src={`/projects/${encodeURIComponent(video.id)}/preview.jpg`} />)}
                  <em className="po-card-count-pill num">{item.videos?.length || 0} video</em>
                </span>
                <span className="overview-collection-copy">
                  <strong>{item.name}</strong>
                  <span className="po-card-foot">
                    <small className="num">{item.videos?.length || 0} video · {item.designs?.length || 0} thiết kế</small>
                    <em className="po-card-open">
                      <span>Mở</span>
                      <IconArrowRight size={12} />
                    </em>
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="overview-empty">
            <strong>{query ? 'Không tìm thấy project' : 'Chưa có project nào'}</strong>
            <p>{query ? 'Thử tên khác.' : 'Tạo project mới để quản lý nhiều video cùng một phong cách thiết kế.'}</p>
            {!query ? (
              <button type="button" className="po-btn-primary sm" onClick={() => setCreating(true)}>
                <IconPlus size={13} />
                <span>Tạo project đầu tiên</span>
              </button>
            ) : null}
          </div>
        )}
      </>}
    </div>

    {s.projectIntakeOpen && project ? (
      <div className="template-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeIntake(); }}>
        <div className="overview-intake-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-label="Tạo video mới trong project" tabIndex={-1}>
          <ProjectVideoIntake key={`${project.id}:${designVersion ?? 'new'}`} project={project} initialDesignVersion={designVersion} onClose={closeIntake} />
        </div>
      </div>
    ) : null}
  </main>;
}
