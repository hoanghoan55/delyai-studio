import { useEffect, useRef, useState } from 'react';
import { api, getLastProjectsSync } from './api.mjs';
import { useS, setS, reload, setDraftFor, selectProject, collectionFromUrl, projectFromUrl, openCollection, newVideoDraft, setView, refreshProjects, refreshBrandKits, openBrandKitModal, openSettingsModal, cancelAllActiveJobs, toggleTheme, setAccent, setUiLang, notify } from './state.mjs';
import { useI18n } from './i18n.mjs';
import { ACCEPT_MEDIA, MAX_PROJECT_MEDIA_BYTES, formatFileSize, readMediaFiles, revokeMediaItem } from './media-upload.mjs';
import { SectionErrorBoundary } from './ErrorBoundary.jsx';
import Sidebar from './Sidebar.jsx';
import Chat from './Chat.jsx';
import Panel, { Storyboard, Checks } from './Panel.jsx';
import ProjectWorkspace from './ProjectWorkspace.jsx';
import ProjectOverview from './ProjectOverview.jsx';
import { PromptGuide } from './PromptGuide.jsx';
import StudioInspector from './editor/Inspector.jsx';
import MediaStudioModal from './MediaStudioModal.jsx';
import UserTemplateModal from './UserTemplateModal.jsx';
import BrandKitModal from './BrandKitModal.jsx';
import SettingsModal from './SettingsModal.jsx';
import { NotificationViewport, NotificationBell } from './NotificationSystem.jsx';
import { UploadStatusBar } from './UploadStatusBar.jsx';
import { DelyaiMark, IconStudio, IconFolder, IconPlus, IconTemplate, IconDesign, IconSearch, IconSpark, IconSliders, IconShield, IconBell, IconLibrary, IconFilm, IconFileText, IconBolt, IconUser, IconMonitor, IconMusic, IconCheck } from './Icons.jsx';

function openProjectScene(d, n) {
  const index = n - 1, scene = d?.storyboard?.scenes?.[index];
  setS({ jump: { n, seq: Date.now() }, ...(scene && d?.storyboardHash ? { targetScene: { index, hash: d.storyboardHash, name: scene.name } } : {}) });
}

function WorkflowStoryboard({ s }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!s.id) { setD(null); return; }
    let dead = false;
    api.project(s.id).then(res => { if (!dead) setD(res); }).catch(() => {});
    return () => { dead = true; };
  }, [s.id, s.meta?.versions, s.meta?.lastChange]);
  const openScene = n => openProjectScene(d, n);
  return <div className="studio-workflow-tab-content"><Storyboard s={s} d={d} openScene={openScene} /></div>;
}

function WorkflowAssets({ s, onUseAsset }) {
  const [d, setD] = useState(null);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [err, setErr] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [editingAsset, setEditingAsset] = useState(null);
  const fileRef = useRef(null);
  const doneTimerRef = useRef(null);
  const activeProjectRef = useRef(s.id);
  activeProjectRef.current = s.id;
  const uploading = Boolean(uploadStatus && !['done', 'error'].includes(uploadStatus.phase));

  useEffect(() => () => {
    if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
  }, []);

  useEffect(() => {
    if (doneTimerRef.current) { clearTimeout(doneTimerRef.current); doneTimerRef.current = null; }
    setUploadStatus(null);
    setErr('');
    if (!s.id) { setD(null); return; }
    let dead = false;
    api.project(s.id).then(res => {
      if (dead) return;
      setD(res);
      setS({
        ...(Array.isArray(res?.visualAssets) ? { visualAssets: res.visualAssets } : {}),
        ...(Array.isArray(res?.documents) ? { documents: res.documents } : {}),
      });
    }).catch(() => {});
    return () => { dead = true; };
  }, [s.id, s.meta?.versions, s.meta?.lastChange]);

  const assets = Array.isArray(s.visualAssets) && s.visualAssets.length
    ? s.visualAssets
    : (Array.isArray(d?.visualAssets) ? d.visualAssets : []);
  const assetUsageById = new Map((Array.isArray(d?.visualAssets) ? d.visualAssets : []).map(x => [x?.id, x]));
  const documents = Array.isArray(s.documents) && s.documents.length
    ? s.documents
    : (Array.isArray(d?.documents) ? d.documents : []);

  const uploadFiles = async fileList => {
    const projectId = s.id;
    const incoming = Array.from(fileList || []);
    if (!projectId || !incoming.length) return;
    if (doneTimerRef.current) { clearTimeout(doneTimerRef.current); doneTimerRef.current = null; }
    setErr('');
    setUploadStatus({
      phase: 'reading',
      pct: 0,
      doneCount: 0,
      totalCount: incoming.length,
      currentName: incoming[0]?.name || '',
      label: `Đang đọc ${incoming.length} tệp…`,
    });
    let fileStates = [];
    let lastPct = 0;
    try {
      const { items, errors } = await readMediaFiles(incoming, {
        existingCount: 0,
        maxBytes: MAX_PROJECT_MEDIA_BYTES,
        skipBase64AboveBytes: 2 * 1024 * 1024,
        onProgress: p => {
          if (activeProjectRef.current !== projectId) return;
          setUploadStatus({
            phase: 'reading',
            pct: p.pct,
            doneCount: p.done,
            totalCount: p.total,
            currentName: p.currentName,
            label: p.total > 1
              ? `Đang đọc tệp (${p.done}/${p.total}): ${p.currentName}`
              : `Đang đọc "${p.currentName}"…`,
          });
        },
      });
      if (activeProjectRef.current !== projectId) return;
      if (!items.length) {
        if (errors.length) {
          setUploadStatus({
            phase: 'error',
            pct: 0,
            doneCount: 0,
            totalCount: incoming.length,
            label: 'Không thể đọc tệp đã chọn',
            error: errors[0],
          });
        } else {
          setUploadStatus(null);
        }
        return;
      }
      if (errors.length) setErr(errors[0]);

      let lastRes = null;
      const small = [];
      const smallIndices = [];
      const large = [];
      fileStates = items.map((a, idx) => ({
        id: a.id || `${a.name}-${idx}`,
        name: a.name || `Tệp ${idx + 1}`,
        kind: a.kind || 'image',
        status: 'pending',
        pct: 0,
      }));
      items.forEach((a, idx) => {
        if (a.data) { small.push(a); smallIndices.push(idx); }
        else if (a.rawFile) large.push({ item: a, index: idx });
      });
      const totalFiles = fileStates.length;
      const publish = patch => {
        if (activeProjectRef.current !== projectId) return;
        const files = fileStates.map(f => ({ ...f }));
        setUploadStatus({
          doneCount: files.filter(f => f.status === 'done').length,
          totalCount: totalFiles,
          files,
          ...patch,
        });
      };

      if (small.length) {
        for (const idx of smallIndices) fileStates[idx].status = 'uploading';
        const smallShare = totalFiles ? Math.round((small.length / totalFiles) * 100) : 100;
        publish({
          phase: 'uploading',
          pct: 0,
          currentName: fileStates[smallIndices[0]]?.name || '',
          label: totalFiles === 1 ? `Đang tải "${fileStates[0].name}"…` : `Đang tải ${small.length} tệp lên máy chủ…`,
        });
        lastRes = await api.uploadProjectMedia(
          projectId,
          small.map(a => ({ name: a.name, kind: a.kind, mime: a.mime, width: a.width, height: a.height, duration: a.duration, sizeBytes: a.sizeBytes, data: a.data })),
          {
            onProgress: p => {
              const filePct = Math.min(95, Math.round(p.pct * 95));
              for (const idx of smallIndices) fileStates[idx].pct = filePct;
              lastPct = large.length ? Math.round(p.pct * Math.max(5, smallShare)) : filePct;
              publish({
                phase: 'uploading',
                pct: lastPct,
                currentName: fileStates[smallIndices[0]]?.name || '',
                label: totalFiles === 1 ? `Đang tải "${fileStates[0].name}"…` : `Đang tải ${small.length} tệp lên máy chủ…`,
              });
            },
            onUploadComplete: () => {
              for (const idx of smallIndices) { fileStates[idx].status = 'done'; fileStates[idx].pct = 100; }
              lastPct = large.length ? smallShare : 100;
              publish({
                phase: large.length ? 'uploading' : 'processing',
                pct: lastPct,
                currentName: large.length ? large[0].item.name : '',
                label: large.length ? `Đang chuẩn bị tải "${large[0].item.name}"…` : 'Đang lưu và phân tích tư liệu…',
              });
            },
          },
        );
        for (const idx of smallIndices) { fileStates[idx].status = 'done'; fileStates[idx].pct = 100; }
      }

      const baseDone = small.length;
      for (let idx = 0; idx < large.length; idx++) {
        const { item, index: fileIdx } = large[idx];
        fileStates[fileIdx].status = 'uploading';
        fileStates[fileIdx].pct = 0;
        lastPct = Math.round(((baseDone + idx) / totalFiles) * 100);
        publish({
          phase: 'uploading',
          pct: lastPct,
          currentName: item.name,
          label: `Đang tải "${item.name}"…`,
        });
        lastRes = await api.uploadProjectMediaRaw(projectId, item, {
          onProgress: p => {
            const filePct = Math.round(p.pct * 100);
            fileStates[fileIdx].pct = filePct;
            lastPct = Math.min(99, Math.round(((baseDone + idx + p.pct) / totalFiles) * 100));
            publish({
              phase: 'uploading',
              pct: lastPct,
              currentName: item.name,
              label: `Đang tải "${item.name}"…`,
            });
          },
        });
        fileStates[fileIdx].status = 'done';
        fileStates[fileIdx].pct = 100;
      }

      items.forEach(revokeMediaItem);
      if (activeProjectRef.current !== projectId) return;
      publish({
        phase: 'processing',
        pct: 100,
        currentName: '',
        label: 'Đang đồng bộ danh sách tư liệu…',
      });
      await reload(projectId);
      if (activeProjectRef.current !== projectId) return;

      const docCount = items.filter(x => x.kind === 'document').length;
      const mediaCount = items.length - docCount;
      const labelParts = [];
      if (mediaCount) labelParts.push(`${mediaCount} ảnh/video`);
      if (docCount) labelParts.push(`${docCount} tài liệu`);
      const doneLabel = `Đã thêm ${labelParts.join(' và ') || `${items.length} tệp`} vào dự án`;
      setS({
        ...(Array.isArray(lastRes?.assets) ? { visualAssets: lastRes.assets } : {}),
        ...(Array.isArray(lastRes?.documents) ? { documents: lastRes.documents } : {}),
        toast: doneLabel,
      });
      if (!errors.length && Array.isArray(lastRes?.warnings) && lastRes.warnings.length) {
        setErr(lastRes.warnings[0]);
      }
      publish({ phase: 'done', pct: 100, currentName: '', label: doneLabel });
      doneTimerRef.current = setTimeout(() => {
        doneTimerRef.current = null;
        setUploadStatus(prev => (prev?.phase === 'done' ? null : prev));
      }, 2600);
    } catch (e) {
      if (activeProjectRef.current !== projectId) return;
      let marked = false;
      for (const f of fileStates) {
        if (f.status === 'uploading') { f.status = 'error'; marked = true; }
      }
      if (!marked && fileStates.length) fileStates[0].status = 'error';
      const errMsg = e?.message || 'Tải tệp lên thất bại.';
      setUploadStatus({
        phase: 'error',
        pct: lastPct,
        doneCount: fileStates.filter(f => f.status === 'done').length,
        totalCount: fileStates.length || incoming.length,
        files: fileStates,
        label: 'Tải tư liệu lên thất bại',
        error: errMsg,
      });
    }
  };

  const removeAsset = async assetId => {
    if (!s.id || !assetId || deletingId) return;
    setDeletingId(assetId);
    setErr('');
    try {
      const res = await api.deleteProjectMedia(s.id, assetId);
      if (Array.isArray(res?.assets)) setS({ visualAssets: res.assets, toast: 'Đã xóa tư liệu' });
      await reload(s.id);
    } catch (e) {
      setErr(e?.message || 'Không xóa được tư liệu.');
    } finally {
      setDeletingId('');
    }
  };

  const removeDocument = async docId => {
    if (!s.id || !docId || deletingId) return;
    setDeletingId(docId);
    setErr('');
    try {
      const res = await api.deleteProjectDocument(s.id, docId);
      if (Array.isArray(res?.documents)) setS({ documents: res.documents, toast: 'Đã xóa tài liệu' });
      await reload(s.id);
    } catch (e) {
      setErr(e?.message || 'Không xóa được tài liệu.');
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div className="studio-workflow-tab-content studio-assets-panel">
      <div className="studio-assets-head">
        <div>
          <div className="studio-assets-title">Ảnh, Video &amp; Tài liệu dự án ({assets.length + documents.length})</div>
          <div className="studio-assets-sub">Ảnh/video nhúng vào cảnh và tài liệu (PDF, MD, TXT, DOCX, CSV, JSON) để AI trích dẫn thông tin chuẩn xác.</div>
        </div>
        {s.id ? (
          <button type="button" className="chip studio-assets-upload-btn" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? 'Đang tải…' : '+ Thêm tệp / tài liệu'}
          </button>
        ) : null}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT_MEDIA}
        multiple
        hidden
        onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; uploadFiles(files); }}
      />

      {!s.id ? (
        <div className="studio-assets-empty">
          Chưa có dự án đang mở. Hãy đính kèm ảnh, video hoặc tài liệu ở khung Chat để tạo dự án mới hoặc mở một dự án có sẵn.
        </div>
      ) : (
        <>
          <div
            className={'studio-assets-dropzone' + (dragOver ? ' is-dragover' : '')}
            onDragOver={e => { if (e.dataTransfer?.types?.includes?.('Files')) { e.preventDefault(); setDragOver(true); } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
            onDrop={e => { e.preventDefault(); setDragOver(false); uploadFiles(Array.from(e.dataTransfer?.files || [])); }}
            onClick={() => !uploading && fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !uploading) { e.preventDefault(); fileRef.current?.click(); } }}
          >
            {uploading
              ? 'Đang tải tệp lên máy chủ…'
              : 'Kéo thả ảnh, video hoặc tài liệu (PNG, JPG, WebP, SVG, MP4, WebM, MOV, PDF, MD, TXT, DOCX, CSV, JSON)'}
          </div>

          <UploadStatusBar status={uploadStatus} onDismiss={() => setUploadStatus(null)} />

          {err ? <div className="send-err" role="alert">{err}</div> : null}

          {documents.length ? (
            <div className="studio-docs-section">
              <div className="studio-docs-heading">Tài liệu nguồn ({documents.length})</div>
              <div className="studio-doc-list">
                {documents.map(doc => {
                  const docSrc = doc.file ? `/projects/${encodeURIComponent(s.id)}/${String(doc.file).split('/').map(encodeURIComponent).join('/')}` : '';
                  const docFmt = String(doc.format || 'doc').toUpperCase();
                  const metaLine = [
                    doc.pages ? `${doc.pages} trang` : null,
                    doc.wordCount != null ? `${doc.wordCount} từ` : null,
                    Array.isArray(doc.quotes) ? `${doc.quotes.length} ý trích xuất` : null,
                    doc.sizeBytes ? formatFileSize(doc.sizeBytes) : null,
                  ].filter(Boolean).join(' · ');
                  return (
                    <div key={doc.id} className="studio-doc-card">
                      <div className="studio-doc-head">
                        <span className="studio-doc-badge">{docFmt}</span>
                        {docSrc ? (
                          <a href={docSrc} target="_blank" rel="noreferrer" className="studio-doc-title" title={doc.name}>{doc.title || doc.name}</a>
                        ) : (
                          <span className="studio-doc-title" title={doc.name}>{doc.title || doc.name}</span>
                        )}
                      </div>
                      <div className="studio-doc-meta">
                        <span>{metaLine || doc.name}</span>
                        {doc.truncated ? <span className="studio-asset-tag">Giới hạn 120K ký tự</span> : null}
                      </div>
                      <div className="studio-asset-badges">
                        <span
                          className="studio-asset-badge is-ref"
                          title="AI trích xuất văn bản & số liệu từ tài liệu này vào kịch bản (không chèn làm hình nền khung hình)"
                        >Trích nội dung vào kịch bản</span>
                      </div>
                      {Array.isArray(doc.warnings) && doc.warnings.length ? (
                        <div className="studio-doc-warn">{doc.warnings[0]}</div>
                      ) : null}
                      {doc.excerpt ? (
                        <div className="studio-doc-excerpt" title={doc.excerpt}>{doc.excerpt}</div>
                      ) : null}
                      <div className="studio-doc-actions">
                        <button type="button" className="chip" onClick={() => onUseAsset?.({ ...doc, kind: 'document' })}>Dùng chat</button>
                        <button
                          type="button"
                          className="chip studio-asset-del"
                          disabled={deletingId === doc.id}
                          onClick={() => removeDocument(doc.id)}
                        >
                          {deletingId === doc.id ? 'Đang xóa…' : 'Xóa'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {assets.length ? (
            <div className="studio-asset-grid">
              {assets.map(a => {
                const rawSrc = `/projects/${encodeURIComponent(s.id)}/${String(a.file || '').split('/').map(encodeURIComponent).join('/')}`;
                const proxyVideoSrc = `/media-video/${encodeURIComponent(s.id)}/${String(a.file || '').split('/').map(encodeURIComponent).join('/')}`;
                const isUploaded = Array.isArray(a.tags) && a.tags.includes('uploaded');
                const anchorCount = Array.isArray(a.anchors) ? a.anchors.length : 0;
                const summaryLine = a.userNote || a.vision?.summary || '';
                const uInfo = assetUsageById.get(a.id);
                const usedInScenes = Array.isArray(a.usedInScenes) ? a.usedInScenes : (Array.isArray(uInfo?.usedInScenes) ? uInfo.usedInScenes : []);
                const usedInCode = typeof a.usedInCode === 'boolean' ? a.usedInCode : Boolean(uInfo?.usedInCode);
                const md = a.mediaDecision || null;
                const statusBadge = usedInScenes.length > 0
                  ? { cls: 'is-used', label: `Đang dùng · Cảnh ${usedInScenes.join(', ')}`, title: md?.reason || 'Tư liệu này đang được gắn vào cảnh trong kịch bản' }
                  : usedInCode
                    ? { cls: 'is-used', label: 'Đang dùng trong video', title: 'Tư liệu này đang được nhúng trực tiếp trong mã dựng video' }
                    : md?.decision === 'skipped'
                      ? { cls: 'is-muted', label: 'Đã bỏ qua', title: md.reason || 'Chính sách media đã loại tệp này khỏi video' }
                    : md?.decision === 'reference'
                      ? { cls: 'is-ref', label: 'Chỉ tham khảo', title: md.reason || 'Tệp được giữ làm tham khảo, không đưa vào khung hình' }
                    : (a.usable === false || a.probeFailed)
                      ? { cls: 'is-muted', label: 'Bỏ qua (lỗi / bị che)', title: 'Tệp lỗi hoặc Vision phát hiện ảnh bị che/đăng nhập nên đã tự loại bỏ' }
                      : a.role === 'logo'
                        ? { cls: 'is-ai', label: 'Logo thương hiệu', title: 'Logo được nhận diện để gắn qua hệ thống logo/rig' }
                        : isUploaded
                          ? { cls: 'is-warn', label: 'Chưa nhúng vào cảnh', title: md?.reason || 'Tư liệu bạn tải lên chưa xuất hiện trong bản dựng hiện tại — bấm Chỉnh & Ghim hoặc Dùng chat để gắn vào cảnh' }
                          : { cls: 'is-ref', label: 'Nguồn tham khảo (AI tự chụp)', title: 'Ảnh/video hệ thống tự thu thập từ web để tham khảo; các style vẽ 2D/3D có chọn lọc nên có thể không chèn vào khung hình' };
                return (
                  <div key={a.id} className="studio-asset-card">
                    <div className="studio-asset-media">
                      {a.kind === 'video' ? (
                        <video
                          src={rawSrc}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          onError={e => {
                            if (e.currentTarget.dataset.proxyTried) return;
                            e.currentTarget.dataset.proxyTried = '1';
                            e.currentTarget.src = proxyVideoSrc;
                          }}
                        />
                      ) : (
                        <img src={rawSrc} alt={a.id} loading="lazy" onClick={() => setEditingAsset(a)} style={{ cursor: 'pointer' }} />
                      )}
                      <span className="studio-asset-kind">{a.kind === 'video' ? 'VIDEO' : 'ẢNH'}</span>
                    </div>
                    <div className="studio-asset-body">
                      <div className="studio-asset-id" title={`${a.id} · ${a.file}`}>{a.title || a.name || a.anchors?.[0]?.label || a.id}</div>
                      <div className="studio-asset-meta">
                        <span>{a.width || '?'}×{a.height || '?'}</span>
                        {a.kind === 'video' && a.duration ? <span> · {Math.round(a.duration * 10) / 10}s</span> : null}
                        {isUploaded ? <span className="studio-asset-tag">Tải lên</span> : null}
                      </div>
                      <div className="studio-asset-badges">
                        <span className={`studio-asset-badge ${statusBadge.cls}`} title={statusBadge.title}>{statusBadge.label}</span>
                        {anchorCount ? <span className="studio-asset-badge is-accent">Ghim {anchorCount}</span> : null}
                        {a.preferredTreatment ? <span className="studio-asset-badge">{a.preferredTreatment}</span> : null}
                        {a.kind === 'video' && a.clipRange ? (
                          <span className="studio-asset-badge mono">{a.clipRange.in}-{a.clipRange.out}s · {a.clipRange.rate || 1}x{a.clipRange.preserveAudio ? ' · Audio' : ''}</span>
                        ) : null}
                        {a.vision?.summary ? <span className="studio-asset-badge is-ai">Vision</span> : null}
                      </div>
                      {summaryLine ? (
                        <div className="studio-asset-summary" title={summaryLine}>{summaryLine}</div>
                      ) : null}
                      <div className="studio-asset-actions">
                        <button type="button" className="chip studio-asset-edit" onClick={() => setEditingAsset(a)}>Chỉnh &amp; Ghim</button>
                        <button type="button" className="chip" onClick={() => onUseAsset?.(a)}>Dùng chat</button>
                        <button
                          type="button"
                          className="chip studio-asset-del"
                          disabled={deletingId === a.id}
                          onClick={() => removeAsset(a.id)}
                        >
                          {deletingId === a.id ? 'Đang xóa…' : 'Xóa'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="studio-assets-empty">Dự án này chưa có ảnh hoặc video nào.</div>
          )}
          {editingAsset && s.id ? (
            <MediaStudioModal
              projectId={s.id}
              asset={editingAsset}
              assets={assets}
              hasCode={!!s.hasCode}
              busy={!!s.busy}
              onSaved={(nextAssets, savedAsset, usedInScenes = []) => {
                const sceneNote = Array.isArray(usedInScenes) && usedInScenes.length ? ` (đã đồng bộ cảnh ${usedInScenes.join(', ')})` : '';
                if (Array.isArray(nextAssets)) setS({ visualAssets: nextAssets, toast: `Đã lưu tư liệu ${savedAsset?.id || ''}${sceneNote}` });
                if (savedAsset) setEditingAsset(savedAsset);
                setD(prev => prev ? { ...prev, visualAssets: nextAssets || prev.visualAssets } : prev);
              }}
              onApplied={async () => {
                setS({ busy: true, live: 'Đang dựng lại video với cấu hình tư liệu mới…', toast: 'Đang áp dụng cấu hình tư liệu vào video…' });
                await reload(s.id);
              }}
              onClose={() => setEditingAsset(null)}
            />
          ) : null}
        </>
      )}

      <details className="studio-assets-checks" open={!s.id || assets.length === 0}>
        <summary>Kiểm tra kỹ thuật &amp; QA</summary>
        <Checks s={s} d={d} openScene={n => openProjectScene(d, n)} />
      </details>
    </div>
  );
}

export default function App() {
  const s = useS();
  const [sheet, setSheet] = useState(false);   /* panel dạng bottom sheet trên điện thoại */
  const [mobilePane, setMobilePane] = useState('video');
  const [rightTab, setRightTab] = useState('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [studioLibraryTab, setStudioLibraryTab] = useState('projects');
  const bootAutoRetryRef = useRef(0);
  const [layoutWidths, setLayoutWidths] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('motion-agent:studio-layout') || '{}');
      const rail = Number(saved.rail), canvas = Number(saved.canvas);
      const maxCanvas = typeof window !== 'undefined' ? Math.max(420, window.innerWidth - 560) : 960;
      return {
        rail: Math.max(200, Math.min(360, !rail || rail === 240 ? 280 : rail)),
        canvas: Math.max(320, Math.min(maxCanvas, Number.isFinite(canvas) && canvas > 0 ? canvas : 560)),
      };
    }
    catch { return { rail: 280, canvas: 560 }; }
  });
  const persistLayoutWidths = next => {
    try { localStorage.setItem('motion-agent:studio-layout', JSON.stringify(next)); } catch {}
  };
  const beginResize = (which, event) => {
    event.preventDefault();
    const startX = event.clientX, startValue = layoutWidths[which], direction = which === 'rail' ? 1 : -1;
    const min = which === 'rail' ? 200 : 320;
    const max = which === 'rail'
      ? 360
      : Math.max(380, (typeof window !== 'undefined' ? window.innerWidth : 1440) - layoutWidths.rail - 280);
    let latest = layoutWidths;
    const move = next => setLayoutWidths(current => {
      latest = { ...current, [which]: Math.max(min, Math.min(max, startValue + (next.clientX - startX) * direction)) };
      return latest;
    });
    const finish = () => {
      persistLayoutWidths(latest);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', finish, { once: true }); window.addEventListener('pointercancel', finish, { once: true });
  };
  const resizeByKey = (which, event) => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const signed = event.key === 'ArrowRight' ? 14 : -14, delta = which === 'rail' ? signed : -signed;
    const min = which === 'rail' ? 200 : 320;
    const max = which === 'rail'
      ? 360
      : Math.max(380, (typeof window !== 'undefined' ? window.innerWidth : 1440) - layoutWidths.rail - 280);
    setLayoutWidths(current => {
      const next = { ...current, [which]: Math.max(min, Math.min(max, current[which] + delta)) };
      persistLayoutWidths(next);
      return next;
    });
  };
  const navigateLibrary = tab => {
    setStudioLibraryTab(tab);
    setS({ showProjectsOverview: false });
    if (window.matchMedia('(max-width: 1100px)').matches) setMobilePane('library');
  };
  const focusStudioSearch = () => {
    if (s.showProjectsOverview) {
      setS({ showProjectsOverview: false });
      setView('video');
    }
    if (window.matchMedia('(max-width: 1100px)').matches) navigateLibrary('projects');
    requestAnimationFrame(() => document.querySelector('.app-studio-editor .sidebar .rail-filter input')?.focus());
  };
  useEffect(() => { setSheet(false); setMobilePane(s.studioEditorUI ? 'video' : 'chat'); }, [s.id, s.studioEditorUI]);
  useEffect(() => {
    const onSearchShortcut = event => {
      if (!s.studioEditorUI || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      focusStudioSearch();
    };
    window.addEventListener('keydown', onSearchShortcut);
    return () => window.removeEventListener('keydown', onSearchShortcut);
  }, [s.studioEditorUI, s.showProjectsOverview, s.view]);
  /* Boot: config -> formats + default language; projects cho Sidebar */
  useEffect(() => {
    let disposed = false;
    let autoRetryTimer = null;
    const scheduleAutoRetry = () => {
      if (disposed || autoRetryTimer) return;
      const idx = bootAutoRetryRef.current;
      const delays = [1500, 2500, 4000, 6000];
      if (idx >= delays.length) return;
      bootAutoRetryRef.current = idx + 1;
      autoRetryTimer = setTimeout(() => {
        if (!disposed) {
          setS({ bootstrapRetry: (window.__getS?.().bootstrapRetry || 0) + 1 });
        }
      }, delays[idx]);
    };

    setS({ collectionsLoading: true, projectsLoading: true, templatesLoading: true, collectionsError: '', collectionsErrorStatus: 0, projectsError: '', projectsErrorStatus: 0, templateLoadError: false, configError: '' });
    api.collections().then(collections => {
      if (disposed) return;
      setS({ collections, collectionsLoading: false, collectionsError: '', collectionsErrorStatus: 0 });
      const cid = collectionFromUrl();
      const design = new URLSearchParams(location.search).get('design');
      const view = new URLSearchParams(location.search).get('view');
      if (!projectFromUrl() && cid && collections.some(c => c.id === cid)) {
        if (view === 'projects') openCollection(cid, { designVersion: design === 'new' ? '' : design ? Number(design) : undefined });
        else newVideoDraft(cid, design === 'new' ? null : design ? Number(design) : undefined);
      }
      else if (!projectFromUrl()) setS({ view: view === 'projects' ? 'projects' : 'video' });
    }).catch(error => {
      if (disposed) return;
      setS({ collectionsLoading: false, collectionsError: error.message || 'Không tải được project.', collectionsErrorStatus: Number(error?.status || 0) });
      if (!error?.status || error.status >= 500 || error.status === 429) scheduleAutoRetry();
    });
    api.templates().then(templates => { if (!disposed) setS({ templates, templatesLoading: false, templateLoadError: false }); })
      .catch(() => { if (!disposed) setS({ templatesLoading: false, templateLoadError: true }); });
    api.userTemplates().then(r => { if (!disposed && Array.isArray(r?.templates)) setS({ userTemplates: r.templates }); })
      .catch(() => {});
    refreshBrandKits().catch(() => {});
    api.config().then(c => { if (!disposed) setS({ formats: c.formats, fonts: c.fonts || [], language: c.language === 'en' ? 'en' : 'vi', sceneEditScopedEnabled: !!c.sceneEditScopedEnabled, studioEditorUI: c.studioEditorUI !== false, studioManualEdit: !!c.studioManualEdit, ttsProviders: c.ttsProviders || [], ttsProvider: c.ttsProvider || null, ttsVoices: c.ttsVoices || [], defaultTtsVoice: c.defaultTtsVoice || 'Hải Đăng', ...(c.bgmLibrary ? { bgmLibrary: c.bgmLibrary } : {}), byokConfigured: c.byokConfigured !== false, llmModel: c.model || '', appVersion: c.version || '', buildId: c.buildId || '', cloudUpdateAvailable: false, cloudUpdateBuildId: '', ...(c.cloudSync ? { projectsSyncing: !!(c.cloudSync.enabled && c.cloudSync.status === 'syncing'), projectsSyncProgress: c.cloudSync } : {}) }); })
      .catch(error => { if (!disposed) setS({ configError: error.message || 'Không tải được cấu hình.' }); });
    api.projects().then(projects => {
      if (disposed) return;
      bootAutoRetryRef.current = 0;
      const hdr = getLastProjectsSync?.();
      const hdrSyncPatch = hdr?.status === 'syncing'
        ? { projectsSyncing: true, projectsSyncProgress: { ...(window.__getS?.().projectsSyncProgress || {}), status: hdr.status, totalRemote: hdr.totalRemote, syncedProjects: hdr.syncedProjects } }
        : {};
      setS({ projects, projectsLoading: false, projectsError: '', projectsErrorStatus: 0, ...hdrSyncPatch });
      const pid = projectFromUrl() || (() => { try { return sessionStorage.getItem('ma_last_project_id'); } catch { return null; } })();
      if (pid && (projects || []).some(x => x.id === pid)) {
        selectProject(pid);
        try { sessionStorage.removeItem('ma_last_project_id'); } catch { /* ignore */ }
      }
    }).catch(error => {
      if (disposed) return;
      setS({ projectsLoading: false, projectsError: error.message || 'Không tải được danh sách video.', projectsErrorStatus: Number(error?.status || 0) });
      if (!error?.status || error.status >= 500 || error.status === 429) scheduleAutoRetry();
    });
    return () => {
      disposed = true;
      if (autoRetryTimer) clearTimeout(autoRetryTimer);
    };
  }, [s.bootstrapRetry]);

  useEffect(() => {
    if (!s.projectsSyncing) return;
    let disposed = false;
    let timer = null;
    let attempts = 0;
    let lastRevision = window.__getS?.().projectsSyncProgress?.revision ?? -1;
    let lastSynced = window.__getS?.().projectsSyncProgress?.syncedProjects ?? -1;
    const tick = async () => {
      if (disposed) return;
      attempts++;
      try {
        const c = await api.config();
        if (disposed || !c) return;
        const cs = c.cloudSync || null;
        const stillSyncing = !!(cs?.enabled && cs.status === 'syncing');
        const progressed = Boolean(cs && (cs.revision !== lastRevision || cs.syncedProjects !== lastSynced));
        if (cs) {
          lastRevision = cs.revision;
          lastSynced = cs.syncedProjects;
        }
        setS({
          projectsSyncing: stillSyncing,
          ...(cs ? { projectsSyncProgress: cs } : {}),
        });
        if (!stillSyncing || progressed) {
          const refreshed = await refreshProjects({ skipAuth: true });
          if (disposed) return;
          if (!window.__getS?.().id) {
            const pid = projectFromUrl() || (() => { try { return sessionStorage.getItem('ma_last_project_id'); } catch { return null; } })();
            if (pid && (refreshed?.projects || []).some(x => x.id === pid)) {
              selectProject(pid);
              try { sessionStorage.removeItem('ma_last_project_id'); } catch { /* ignore */ }
            }
          }
        }
        if (!stillSyncing || attempts >= 30) {
          if (stillSyncing) setS({ projectsSyncing: false });
          if (!stillSyncing) {
            try { sessionStorage.removeItem('ma_last_project_id'); } catch { /* ignore */ }
          }
          if (timer) { clearInterval(timer); timer = null; }
        }
      } catch {
        if (attempts >= 30) {
          setS({ projectsSyncing: false });
          if (timer) { clearInterval(timer); timer = null; }
        }
      }
    };
    timer = setInterval(tick, 2000);
    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
    };
  }, [s.projectsSyncing]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.motionDesktop?.onUpdateStatus) return;
    window.motionDesktop.getUpdateState?.().then((st) => {
      if (st) setS({ nativeUpdateStatus: st });
    }).catch(() => {});
    const off = window.motionDesktop.onUpdateStatus((st) => {
      if (st) setS({ nativeUpdateStatus: st });
    });
    return () => { if (typeof off === 'function') off(); };
  }, []);

  useEffect(() => {
    if (!s.buildId) return;
    let disposed = false;
    const checkCloudUpdate = () => {
      if (disposed) return;
      api.config().then((c) => {
        if (disposed || !c?.buildId) return;
        const curBuildId = window.__getS?.().buildId || s.buildId;
        if (c.cloudSync?.enabled && c.cloudSync.status === 'syncing') {
          setS({ projectsSyncing: true, projectsSyncProgress: c.cloudSync });
        }
        if (curBuildId && c.buildId !== curBuildId) {
          const alreadyFlagged = Boolean(window.__getS?.().cloudUpdateAvailable);
          setS({
            cloudUpdateAvailable: true,
            cloudUpdateBuildId: c.buildId,
            ...(c.version ? { appVersion: c.version } : {}),
          });
          if (!alreadyFlagged) {
            notify({
              tone: 'info',
              category: 'system',
              title: 'Đã có phiên bản Studio mới',
              detail: 'Bấm nút "Cập nhật phiên bản mới" trên thanh tiêu đề để tải bản mới nhất.',
              dedupeKey: `cloud-update:${c.buildId}`,
              durationMs: 7000,
            });
          }
        }
      }).catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkCloudUpdate();
    };
    const timer = setInterval(checkCloudUpdate, 20000);
    window.addEventListener('focus', checkCloudUpdate);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', checkCloudUpdate);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [s.buildId]);

  const studioMode = s.studioEditorUI !== false;
  const guide = s.view === 'guide' || !!s.showPromptGuide;
  const projects = !guide && s.view === 'projects' && (!studioMode || s.showProjectsOverview);

  const applyGuidePrompt = ({ prompt, format, duration, stylePreset, ttsProviderSel, scriptGenre, captionStyle }) => {
    const draftKey = s.id || (s.collectionId ? `collection:${s.collectionId}` : '_new');
    const isMuted = ttsProviderSel === 'none';
    const nextCapStyle = captionStyle !== undefined ? captionStyle : (isMuted ? 'off' : '');
    setS({
      showPromptGuide: false,
      showProjectsOverview: false,
      view: 'video',
      ...(format ? { format } : {}),
      ...(duration ? { duration } : {}),
      stylePreset: stylePreset ?? '',
      ttsProviderSel: ttsProviderSel ?? '',
      scriptGenre: scriptGenre ?? '',
      captionStyle: nextCapStyle,
      captions: nextCapStyle !== 'off',
      autoPilot: true,
      toast: 'Đã điền mẫu Prompt chuẩn vào Studio!',
    });
    setDraftFor(draftKey, prompt);
    setRightTab('plan');
    requestAnimationFrame(() => {
      const el = document.getElementById('msg');
      if (el) {
        el.focus();
        try {
          el.setSelectionRange(prompt.length, prompt.length);
        } catch {
          /* ignore */
        }
      }
    });
  };

  const backFromGuide = () => {
    setS({ showPromptGuide: false, showProjectsOverview: false });
    setView('video');
    requestAnimationFrame(() => document.getElementById('msg')?.focus());
  };

  const { isEn, tx } = useI18n();
  const theme = s.theme === 'dark' ? 'dark' : 'light';
  const accent = s.accent || 'minimal';
  return (<div className={'app' + (sheet ? ' sheet-open' : '') + (projects ? ' app-editorial-studio app-projects' : '') + (guide ? ' app-editorial-studio app-guide' : '') + (studioMode && !projects && !guide ? ` app-studio-editor app-editorial-studio studio-mobile-${mobilePane}${sidebarOpen ? ' is-sidebar-open' : ''}` : '') + (s.meta?.awaiting && !s.hasPreview ? ' app-awaiting' : '')} data-aud={s.aud} data-theme={theme} data-accent={accent} style={studioMode ? { '--studio-rail-width': `${layoutWidths.rail}px`, '--studio-canvas-width': `${layoutWidths.canvas}px` } : undefined}>
    {studioMode ? <StudioTopbar s={s} libraryTab={studioLibraryTab} onLibraryTab={navigateLibrary} onSearch={focusStudioSearch} onToggleSidebar={() => setSidebarOpen(v => !v)} /> : null}
    {guide ? (
      <SectionErrorBoundary name="Hướng dẫn viết Prompt">
        <PromptGuide onApplyPrompt={applyGuidePrompt} onBackToStudio={backFromGuide} />
      </SectionErrorBoundary>
    ) : <>
    <SectionErrorBoundary name="Thư viện dự án">
      <Sidebar studioLibraryTab={studioLibraryTab} onStudioLibraryTabChange={setStudioLibraryTab} />
    </SectionErrorBoundary>
    {studioMode && !projects && sidebarOpen ? (
      <button type="button" className="editorial-sidebar-backdrop" aria-label="Đóng danh sách dự án" onClick={() => setSidebarOpen(false)} />
    ) : null}
    {projects ? <ProjectOverview /> : <>
    <SectionErrorBoundary name="Thanh tiêu đề dự án">
      <ProjectWorkspace key={s.collectionId || '_none'} />
    </SectionErrorBoundary>
    {studioMode ? (() => {
      const activeStageTab = s.activePanelTab || 'preview';
      const assetCount = Array.isArray(s.visualAssets) ? s.visualAssets.length : 0;
      const qaProblemCount = Array.isArray(s.meta?.critique?.problems) ? s.meta.critique.problems.length : 0;
      const startFreshVideo = () => {
        selectProject(null);
        setSidebarOpen(false);
        setRightTab('plan');
        setS({ tabReq: { tab: 'preview', seq: Date.now() }, activePanelTab: 'preview' });
        requestAnimationFrame(() => document.getElementById('msg')?.focus());
      };
      return (
        <aside className="editorial-tool-rail" aria-label={tx('Thanh công cụ nhanh', 'Quick tools')}>
          <div className="editorial-rail-group">
            <button
              type="button"
              className={'editorial-rail-item is-folder' + (sidebarOpen ? ' active' : '')}
              onClick={() => setSidebarOpen(v => !v)}
              title={tx('Mở hoặc đóng danh sách dự án & video đã tạo', 'Toggle projects & videos list')}
              aria-label={tx('Dự án', 'Projects')}
              aria-pressed={sidebarOpen}
            >
              <span className="editorial-rail-icon"><IconFolder size={16} /></span>
              <span className="editorial-rail-label">{tx('Dự án', 'Projects')}</span>
            </button>
            <button
              type="button"
              className="editorial-rail-item is-new"
              onClick={startFreshVideo}
              title={tx('Tạo một video mới ngay', 'Create a new video')}
              aria-label={tx('Tạo mới', 'New')}
            >
              <span className="editorial-rail-icon"><IconPlus size={16} /></span>
              <span className="editorial-rail-label">{tx('Tạo mới', 'New')}</span>
            </button>
          </div>

          <span className="editorial-rail-divider" aria-hidden="true" />

          <div className="editorial-rail-group">
            <button
              type="button"
              className={'editorial-rail-item' + ((rightTab === 'plan' || rightTab === 'chat') ? ' active' : '')}
              onClick={() => { setRightTab('plan'); requestAnimationFrame(() => document.getElementById('msg')?.focus()); }}
              title={tx('Trò chuyện cùng đội ngũ AI & Lập kế hoạch', 'Chat with AI & Plan')}
              aria-label="Chat AI"
            >
              <span className="editorial-rail-icon"><IconSpark size={16} /></span>
              <span className="editorial-rail-label">{tx('Chat AI', 'AI Chat')}</span>
            </button>
            <button
              type="button"
              className={'editorial-rail-item' + (rightTab === 'storyboard' ? ' active' : '')}
              onClick={() => setRightTab('storyboard')}
              title={tx('Xem kịch bản & danh sách phân cảnh', 'View script & scene list')}
              aria-label={tx('Kịch bản', 'Script')}
            >
              <span className="editorial-rail-icon"><IconFileText size={16} /></span>
              <span className="editorial-rail-label">{tx('Kịch bản', 'Script')}</span>
            </button>
            <button
              type="button"
              className={'editorial-rail-item' + (rightTab === 'assets' ? ' active' : '')}
              onClick={() => setRightTab('assets')}
              title={tx('Quản lý ảnh, video demo & tư liệu dự án', 'Manage images, clips & project assets')}
              aria-label={tx('Tư liệu', 'Assets')}
            >
              <span className="editorial-rail-icon">
                <IconFilm size={16} />
                {assetCount > 0 ? <em className="editorial-rail-badge num">{assetCount}</em> : null}
              </span>
              <span className="editorial-rail-label">{tx('Tư liệu', 'Assets')}</span>
            </button>
            <button
              type="button"
              className={'editorial-rail-item' + ((rightTab === 'config' || rightTab === 'inspector') ? ' active' : '')}
              onClick={() => setRightTab('config')}
              title={tx('Chỉnh sửa chữ, giọng đọc & thuộc tính cảnh', 'Edit text, voice & scene properties')}
              aria-label={tx('Cấu hình', 'Config')}
            >
              <span className="editorial-rail-icon"><IconSliders size={16} /></span>
              <span className="editorial-rail-label">{tx('Cấu hình', 'Config')}</span>
            </button>
            <button
              type="button"
              className={'editorial-rail-item' + (s.brandKitModalOpen ? ' active' : (s.selectedBrandKit?.id ? ' has-brandkit' : ''))}
              onClick={openBrandKitModal}
              title={s.selectedBrandKit?.name
                ? tx(`Brand Kit đang bật: ${s.selectedBrandKit.name}`, `Active Brand Kit: ${s.selectedBrandKit.name}`)
                : tx('Thiết lập Brand Kit: văn phong thương hiệu, mascot & màu mặc định', 'Configure Brand Kit: voice DNA, mascot & brand colors')}
              aria-label="Brand Kit"
              aria-pressed={!!s.brandKitModalOpen}
            >
              <span className="editorial-rail-icon">
                <IconShield size={16} />
                {s.selectedBrandKit?.id ? <i className="editorial-rail-dot is-active-brand" aria-hidden="true" /> : null}
              </span>
              <span className="editorial-rail-label">Brand Kit</span>
            </button>
          </div>

          <span className="editorial-rail-spacer" />
          <span className="editorial-rail-divider" aria-hidden="true" />

          <div className="editorial-rail-group">
            <button
              type="button"
              className={'editorial-rail-item' + (activeStageTab === 'preview' ? ' active' : '')}
              onClick={() => setS({ tabReq: { tab: 'preview', seq: Date.now() }, activePanelTab: 'preview' })}
              title={tx('Chuyển khung bên phải về trình Xem trước video', 'Switch stage to video Preview')}
              aria-label={tx('Xem trước', 'Preview')}
            >
              <span className="editorial-rail-icon"><IconMonitor size={16} /></span>
              <span className="editorial-rail-label">{tx('Xem', 'Preview')}</span>
            </button>
            <button
              type="button"
              className={'editorial-rail-item' + (activeStageTab === 'checks' ? ' active' : '')}
              onClick={() => setS({ tabReq: { tab: 'checks', seq: Date.now() }, activePanelTab: 'checks' })}
              title={tx('Mở bảng Kiểm tra chất lượng (QA) & xuất bản', 'Open QA checks & export report')}
              aria-label={tx('Kiểm tra', 'Checks')}
            >
              <span className="editorial-rail-icon">
                <IconCheck size={16} />
                {qaProblemCount > 0 ? <i className="editorial-rail-dot is-warn" aria-hidden="true" /> : null}
              </span>
              <span className="editorial-rail-label">{tx('Kiểm tra', 'Checks')}</span>
            </button>
          </div>
        </aside>
      );
    })() : null}
    <SectionErrorBoundary name="Khung xem video & timeline">
      <Panel />
    </SectionErrorBoundary>
    {studioMode ? <><div className="studio-resizer studio-resizer-rail" role="separator" aria-label="Đổi chiều rộng thư viện" aria-orientation="vertical" aria-valuemin="200" aria-valuemax="360" aria-valuenow={Math.round(layoutWidths.rail)} tabIndex={0} title="Kéo để đổi chiều rộng thư viện" onPointerDown={event => beginResize('rail', event)} onKeyDown={event => resizeByKey('rail', event)} />
      <div className="studio-resizer studio-resizer-dock" role="separator" aria-label="Đổi chiều rộng khung Preview" aria-orientation="vertical" aria-valuemin="320" aria-valuemax="1200" aria-valuenow={Math.round(layoutWidths.canvas)} tabIndex={0} title="Kéo trái/phải để điều chỉnh chiều rộng khung Preview" onPointerDown={event => beginResize('canvas', event)} onKeyDown={event => resizeByKey('canvas', event)} /></> : null}
    {studioMode ? <section className="studio-right-dock" aria-label="Khu vực làm việc và Trợ lý AI">
      <div className="studio-dock-header">
        <div className="studio-dock-tabs" role="tablist" aria-label="Khu vực làm việc">
          <button
            type="button"
            role="tab"
            aria-selected={rightTab === 'plan' || rightTab === 'chat'}
            aria-label="Phân tích & Kế hoạch"
            className={(rightTab === 'plan' || rightTab === 'chat') ? 'active' : ''}
            onClick={() => setRightTab('plan')}
            title="Phân tích & Kế hoạch"
          >
            <span className="tab-badge-dollar">$</span>
            <span>{tx('Kế hoạch', 'Plan')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightTab === 'storyboard'}
            className={rightTab === 'storyboard' ? 'active' : ''}
            onClick={() => setRightTab('storyboard')}
            title={tx('Kịch bản phân cảnh', 'Storyboard')}
          >
            <IconFilm size={14} />
            <span>{tx('Kịch bản', 'Script')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightTab === 'assets'}
            className={rightTab === 'assets' ? 'active' : ''}
            onClick={() => setRightTab('assets')}
            title={tx('Tư liệu & Assets', 'Media & Assets')}
          >
            <IconFileText size={14} />
            <span>Assets</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightTab === 'config' || rightTab === 'inspector'}
            className={(rightTab === 'config' || rightTab === 'inspector') ? 'active' : ''}
            onClick={() => setRightTab('config')}
            title={tx('Cấu hình & Thuộc tính', 'Settings & Inspector')}
          >
            <IconSliders size={14} />
            <span>{tx('Cấu hình', 'Config')}</span>
          </button>
        </div>
      </div>
      <div className="studio-chat-slot">
        <SectionErrorBoundary name="Khu vực làm việc">
          {(rightTab === 'config' || rightTab === 'inspector') ? (
            <StudioInspector />
          ) : rightTab === 'storyboard' ? (
            <WorkflowStoryboard s={s} />
          ) : rightTab === 'assets' ? (
            <WorkflowAssets
              s={s}
              onUseAsset={asset => {
                const draftKey = s.id || (s.collectionId ? `collection:${s.collectionId}` : '_new');
                const cur = ((s.drafts || {})[draftKey] || '').trim();
                let hint;
                if (asset.kind === 'document') {
                  hint = `Sử dụng nội dung tài liệu "${asset.name || asset.title}" (${asset.id})`;
                } else {
                  const extras = [];
                  if (asset.userNote) extras.push(asset.userNote);
                  if (asset.preferredTreatment) extras.push(`khung ${asset.preferredTreatment}`);
                  if (asset.kind === 'video' && asset.clipRange) extras.push(`đoạn ${asset.clipRange.in}-${asset.clipRange.out}s ${asset.clipRange.rate || 1}x${asset.clipRange.preserveAudio ? ' (giữ âm thanh gốc)' : ''}`);
                  hint = `Sử dụng ${asset.kind === 'video' ? 'video' : 'ảnh'} "${asset.id}" (${asset.file})${extras.length ? ` [${extras.join(' · ')}]` : ''}`;
                }
                setDraftFor(draftKey, cur ? `${cur}\n${hint}` : `${hint}: `);
                setRightTab('plan');
                setTimeout(() => document.getElementById('msg')?.focus(), 30);
              }}
            />
          ) : (
            <Chat onOpenPreview={() => { setSheet(true); setMobilePane('video'); setTimeout(() => { const panel = document.getElementById('panel'); panel?.scrollIntoView({ block: 'nearest' }); panel?.focus(); }, 0); }} />
          )}
        </SectionErrorBoundary>
      </div>
    </section> : <SectionErrorBoundary name="Khung hội thoại AI"><Chat onOpenPreview={() => { setSheet(true); setMobilePane('video'); setTimeout(() => { const panel = document.getElementById('panel'); panel?.scrollIntoView({ block: 'nearest' }); panel?.focus(); }, 0); }} /></SectionErrorBoundary>}
    {(s.id || s.collectionId || studioMode) ? <nav className="mobile-work-tabs" aria-label="Khu vực làm việc">
      {(studioMode ? ['library','video','chat'] : ['video','content','chat']).map((pane, i) => <button key={pane} aria-pressed={mobilePane === pane} onClick={() => {
        setMobilePane(pane);
        if (pane === 'chat') setSheet(false);
        else if (pane === 'video') setSheet(true);
      }}>{(studioMode ? ['Dự án','Video','Trợ lý AI'] : ['Video','Nội dung','Chat'])[i]}</button>)}
    </nav> : null}
    <button className="ptoggle" aria-expanded={sheet} aria-controls="panel"
      aria-label={sheet ? 'Đóng khung xem trước' : 'Mở khung xem trước'}
      onClick={() => setSheet(v => !v)}>{sheet ? 'Đóng' : 'Xem trước'}</button>
    {sheet ? <button className="pback" aria-label="Đóng khung xem trước" onClick={() => setSheet(false)} /> : null}
    </>}
    </>}
    <UserTemplateModal />
    <BrandKitModal />
    <SettingsModal />
    <NotificationViewport />
  </div>);
}

function DesktopStatusBar({ s }) {
  const [hw, setHw] = useState(null);
  const isElectron = typeof window !== 'undefined' && !!window.motionDesktop?.isDesktopApp;
  const electronVer = isElectron ? window.motionDesktop?.versions?.electron : null;

  useEffect(() => {
    api.desktopInfo().then(setHw).catch(() => {});
  }, []);

  const openOutput = async () => {
    try {
      if (isElectron && window.motionDesktop?.openProjectFolder) {
        const res = await window.motionDesktop.openProjectFolder({
          projectId: s.id || '',
          title: s.meta?.title || '',
          exportFile: s.meta?.render?.exportFile || '',
        });
        setS({ toast: `Đã mở thư mục video: ${res.opened}` });
        return;
      }
      if (s.id) {
        const res = await api.openProjectFolder(s.id);
        setS({ toast: `Đã mở thư mục video: ${res.opened}` });
      } else {
        const res = await api.openProjectsFolder();
        setS({ toast: `Đã mở thư mục video: ${res.opened}` });
      }
    } catch (err) {
      setS({ toast: err.message });
    }
  };

  return (
    <footer className="desktop-statusbar" aria-label="Thanh trạng thái Studio">
      <div className="desktop-status-left">
        <span className="desktop-status-badge">
          <span className="desktop-status-dot" />
          <span>{isElectron ? 'DELYAI STUDIO DESKTOP' : 'DELYAI STUDIO'}</span>
        </span>
        <span className="desktop-status-item" title="Xuất MP4 trực tiếp trên máy tính của bạn, không cần chờ hàng đợi">
          <IconBolt size={12} />
          <span>Xuất video tức thì: <strong>Sẵn sàng</strong></span>
        </span>
      </div>
      <div className="desktop-status-right">
        <button
          type="button"
          className="desktop-status-folder-btn"
          onClick={openOutput}
          title="Mở thư mục lưu file MP4 trên máy tính"
        >
          <IconFolder size={12} />
          <span>{s.id ? 'Thư mục dự án' : 'Mở thư mục Output'}</span>
        </button>
        <span className="desktop-status-shortcuts mono">
          Space: Phát/Dừng · Ctrl+K: Tìm · F: Toàn màn hình
        </span>
      </div>
    </footer>
  );
}

export function StudioTopbar({ s, libraryTab, onLibraryTab }) {
  const isElectron = typeof window !== 'undefined' && !!window.motionDesktop?.isDesktopApp;
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isElectron) return;
    window.motionDesktop?.getWindowState?.().then((st) => {
      if (st) setMaximized(!!st.maximized);
    }).catch(() => {});
    const off = window.motionDesktop?.onWindowStateChange?.((st) => {
      if (st) setMaximized(!!st.maximized);
    });
    return () => { if (typeof off === 'function') off(); };
  }, [isElectron]);

  const openStudio = () => {
    onLibraryTab?.('projects');
    setS({ showProjectsOverview: false, showPromptGuide: false });
    setView('video');
  };
  const openProjects = () => {
    setS({ showProjectsOverview: true, showPromptGuide: false, view: 'projects' });
  };
  const openGuide = () => {
    setS({ showProjectsOverview: false, showPromptGuide: true, view: 'guide' });
  };
  const openAIHub = () => {
    openStudio();
    requestAnimationFrame(() => document.getElementById('msg')?.focus());
  };
  const openLibrary = () => {
    openStudio();
    onLibraryTab?.('projects');
  };

  const active = (s.showPromptGuide || s.view === 'guide') ? 'guide'
    : s.showProjectsOverview ? 'projects'
    : 'studio';

  const isDark = s.theme === 'dark';
  const accent = s.accent || 'minimal';

  const checkManualUpdates = async () => {
    if (s.updatingApp || s.checkingUpdates) return;
    setS({ checkingUpdates: true });
    let hasUpdate = false;
    try {
      const cfg = await api.config().catch(() => null);
      const curBuildId = s.buildId || '';
      if (cfg?.buildId && curBuildId && cfg.buildId !== curBuildId) {
        hasUpdate = true;
        setS({
          cloudUpdateAvailable: true,
          cloudUpdateBuildId: cfg.buildId,
          ...(cfg.version ? { appVersion: cfg.version } : {}),
        });
      }
      if (isElectron && window.motionDesktop?.checkForUpdates) {
        const res = await window.motionDesktop.checkForUpdates().catch(() => null);
        if (res?.state) {
          setS({ nativeUpdateStatus: res.state });
          if (['available', 'downloaded', 'downloading'].includes(res.state.status)) {
            hasUpdate = true;
          }
        }
      }
      setS({
        toast: hasUpdate
          ? 'Đã có phiên bản mới! Bấm nút "Cập nhật" trên thanh tiêu đề để tải và khởi động lại.'
          : 'Bạn đang dùng phiên bản mới nhất.',
      });
    } finally {
      setS({ checkingUpdates: false });
    }
  };

  const applyUpdateAndRestart = async () => {
    if (s.updatingApp) return;
    if (s.busy && !window.confirm('Agent đang chạy dở tiến trình dựng video. Nếu cập nhật và khởi động lại ngay bây giờ, bước đang chạy có thể bị ngắt (bạn sẽ cần bấm "Chạy tiếp" sau khi mở lại). Bạn có muốn tiếp tục không?')) {
      return;
    }
    try { sessionStorage.setItem('ma_last_project_id', s.id || ''); } catch { /* ignore */ }

    const nativeStatus = s.nativeUpdateStatus?.status;
    if (isElectron && ['available', 'downloaded'].includes(nativeStatus)) {
      const res = await (window.motionDesktop?.startUpdate
        ? window.motionDesktop.startUpdate()
        : window.motionDesktop?.installUpdate?.());
      if (res && res.ok === false && res.reason === 'up-to-date') {
        setS({ toast: 'Bạn đang dùng phiên bản mới nhất.' });
      }
      return;
    }

    if (!s.cloudUpdateAvailable) {
      await checkManualUpdates();
      return;
    }

    setS({
      updatingApp: true,
      toast: 'Đang cập nhật phiên bản mới và khởi động lại ứng dụng...',
    });

    // Đợi backend sẵn sàng và khôi phục dự án từ Cloud nếu máy chủ vừa deploy lại
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        const res = await fetch(`/api/config?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const cfg = await res.json().catch(() => null);
          const cs = cfg?.cloudSync;
          if (!cs?.enabled || cs.status !== 'syncing' || attempt >= 12) break;
          setS({
            toast: cs.totalRemote > 0
              ? `Đang đồng bộ lại dự án sau khi cập nhật (${cs.syncedProjects || 0}/${cs.totalRemote})...`
              : 'Đang đồng bộ lại dự án từ máy chủ sau khi cập nhật...',
          });
        }
      } catch { /* retry while backend warms up */ }
      await new Promise((r) => setTimeout(r, 1500));
    }

    try {
      if (typeof window !== 'undefined' && window.caches?.keys) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch { /* ignore */ }

    if (isElectron && window.motionDesktop?.restartApp) {
      await window.motionDesktop.restartApp();
    } else if (isElectron && window.motionDesktop?.reloadApp) {
      await window.motionDesktop.reloadApp();
    } else {
      window.location.reload();
    }
  };

  const isEn = s.uiLang === 'en';
  const tx = (vi, en) => (isEn ? en : vi);

  return <header className={`studio-globalbar${isElectron ? ' is-electron-titlebar' : ''}`} aria-label={tx('Điều hướng Studio', 'Studio Navigation')}>
    <div className="pd-top-left">
      <button type="button" className="studio-global-brand" onClick={openStudio} aria-label="Motion Agent Studio">
        <DelyaiMark size={26} />
        <span><strong>Delyai Studio</strong><small>{isElectron ? 'Desktop Studio' : 'AI Motion'}</small></span>
      </button>
      <span className="editorial-top-pill">{s.busy ? tx('Đang dựng', 'Building') : 'OSS'}</span>
    </div>
    <nav className="studio-global-nav" aria-label={tx('Khu vực Studio', 'Studio Views')}>
      <button type="button" className={active === 'studio' ? 'active' : ''} aria-current={active === 'studio' ? 'page' : undefined} onClick={openStudio}><IconStudio size={14} /><span>Studio</span></button>
      <button type="button" className={active === 'projects' ? 'active' : ''} aria-current={active === 'projects' ? 'page' : undefined} onClick={openProjects}><IconFolder size={14} /><span>Projects</span></button>
      <button type="button" className={active === 'guide' ? 'active' : ''} aria-current={active === 'guide' ? 'page' : undefined} onClick={openGuide} title={tx('Hướng dẫn viết Prompt chuẩn để tạo video đẹp nhất', 'Prompt guide & examples for better AI videos')}><IconFileText size={14} /><span>{tx('Hướng dẫn', 'Guide')}</span></button>
    </nav>
    <div className="studio-global-right">
      <button
        type="button"
        className={`byok-top-btn${s.byokConfigured === false ? ' is-missing' : ''}`}
        onClick={openSettingsModal}
        title={s.llmModel ? `API Key & Model (${s.llmModel})` : tx('Cài đặt API Key (BYOK)', 'API Key Settings (BYOK)')}
      >
        <span className={`byok-top-dot${s.byokConfigured === false ? ' is-warn' : ''}`} aria-hidden="true" />
        <span>{s.byokConfigured === false ? tx('Cài API Key', 'Set API Key') : 'API Key'}</span>
      </button>

      <div className="pd-mode-switch pd-seg-mode" role="group" aria-label={tx('Ngôn ngữ giao diện', 'Interface language')}>
        <button
          type="button"
          className={!isEn ? 'active' : ''}
          aria-pressed={!isEn}
          onClick={() => setUiLang('vi')}
          title="Giao diện Tiếng Việt"
        >
          VI
        </button>
        <button
          type="button"
          className={isEn ? 'active' : ''}
          aria-pressed={isEn}
          onClick={() => setUiLang('en')}
          title="English Interface"
        >
          EN
        </button>
      </div>

      <div className="pd-mode-switch pd-seg-mode" role="group" aria-label={tx('Chế độ giao diện', 'Theme mode')}>
        <button
          type="button"
          className={!isDark ? 'active' : ''}
          aria-pressed={!isDark}
          onClick={() => toggleTheme('light')}
          title={tx('Chuyển sang giao diện Sáng tối giản', 'Switch to Light theme')}
        >
          {tx('Sáng', 'Light')}
        </button>
        <button
          type="button"
          className={isDark ? 'active' : ''}
          aria-pressed={isDark}
          onClick={() => toggleTheme('dark')}
          title={tx('Chuyển sang giao diện Đen thuần (Pure Dark)', 'Switch to Dark theme')}
        >
          {tx('Tối', 'Dark')}
        </button>
      </div>

      <div className="pd-theme-dots" role="group" aria-label="Màu nhấn giao diện">
        {[
          { id: 'minimal', label: 'Tím oải hương' },
          { id: 'mono', label: 'Đơn sắc tinh gọn' },
          { id: 'sage', label: 'Xanh ngọc dịu' },
          { id: 'rose', label: 'Hồng phấn mềm' },
        ].map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`pd-dot is-${preset.id}${accent === preset.id ? ' active' : ''}`}
            aria-label={preset.label}
            aria-pressed={accent === preset.id}
            title={`Màu nhấn: ${preset.label}`}
            onClick={() => setAccent(preset.id)}
          />
        ))}
      </div>

      {s.updatingApp || (isElectron && s.nativeUpdateStatus?.status === 'installing') ? (
        <button
          type="button"
          className="workspace-pill workspace-update-pill is-downloading"
          disabled
          title="Cập nhật hoàn tất — đang khởi động lại ứng dụng..."
        >
          <span className="workspace-update-dot is-loading" aria-hidden="true" />
          <span>Đang khởi động lại...</span>
        </button>
      ) : isElectron && (s.nativeUpdateStatus?.status === 'available' || s.nativeUpdateStatus?.status === 'downloaded') ? (
        <button
          type="button"
          className="workspace-pill workspace-update-pill is-ready"
          onClick={applyUpdateAndRestart}
          title={`Đã có phiên bản v${s.nativeUpdateStatus.availableVersion || 'mới'}. Bấm để tải/cài đặt và khởi động lại ngay.`}
        >
          <span className="workspace-update-dot" aria-hidden="true" />
          <span>Cập nhật v{s.nativeUpdateStatus.availableVersion || 'mới'}</span>
        </button>
      ) : isElectron && s.nativeUpdateStatus?.status === 'downloading' ? (
        <span
          className="workspace-pill workspace-update-pill is-downloading"
          title="Đang tải bản cập nhật — ứng dụng sẽ tự khởi động lại khi xong"
        >
          <span className="workspace-update-dot is-loading" aria-hidden="true" />
          <span>Đang cập nhật {Math.round(s.nativeUpdateStatus.percent || 0)}%</span>
        </span>
      ) : s.cloudUpdateAvailable ? (
        <button
          type="button"
          className="workspace-pill workspace-update-pill is-ready"
          onClick={applyUpdateAndRestart}
          title="Đã có phiên bản mới từ máy chủ. Bấm để cập nhật và khởi động lại ngay."
        >
          <span className="workspace-update-dot" aria-hidden="true" />
          <span>Cập nhật phiên bản mới</span>
        </button>
      ) : (
        <button
          type="button"
          className={`workspace-pill workspace-update-pill is-idle is-icon-only${s.checkingUpdates ? ' is-downloading' : ''}`}
          disabled={!!s.checkingUpdates}
          onClick={checkManualUpdates}
          title="Kiểm tra phiên bản cập nhật mới"
          aria-label="Kiểm tra phiên bản cập nhật"
        >
          <svg className="workspace-update-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
            <path d="M16 16h5v5" />
          </svg>
        </button>
      )}

      <NotificationBell />

      {isElectron ? (
        <div className="electron-window-controls" aria-label="Điều khiển cửa sổ ứng dụng">
          <button
            type="button"
            className="electron-win-btn"
            onClick={() => window.motionDesktop?.minimize?.()}
            title="Thu nhỏ xuống Taskbar"
            aria-label="Thu nhỏ"
          >
            ─
          </button>
          <button
            type="button"
            className="electron-win-btn"
            onClick={() => window.motionDesktop?.toggleMaximize?.()}
            title={maximized ? 'Khôi phục kích thước' : 'Phóng to toàn màn hình'}
            aria-label="Phóng to"
          >
            {maximized ? '❐' : '□'}
          </button>
          <button
            type="button"
            className="electron-win-btn is-close"
            onClick={() => {
              try { cancelAllActiveJobs(); } catch { /* ignore */ }
              window.motionDesktop?.close?.();
            }}
            title="Đóng ứng dụng"
            aria-label="Đóng"
          >
            x
          </button>
        </div>
      ) : null}
    </div>
  </header>;
}
