import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { renderVideoOnClient } from './client-render.mjs';
import { setS, notify } from './state.mjs';

function isDesktopAppNow() {
  return typeof window !== 'undefined' && Boolean(window.motionDesktop?.isDesktopApp);
}

export function useExportController({ s, d = null, size = 'auto', quality = 'smooth' }) {
  const [localRendering, setLocalRendering] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [exportPhase, setExportPhase] = useState('idle');
  const [exportMode, setExportMode] = useState('gpu');
  const [exportError, setExportError] = useState('');
  const [exportResult, setExportResult] = useState(null);
  const [exportCanForce, setExportCanForce] = useState(false);
  const localAbortRef = useRef(null);
  const renderPrevAtRef = useRef('');
  const renderSeenBusyRef = useRef(false);

  const meta = d?.meta || s.meta;
  const hasVideo = !!(d?.hasVideo ?? s.hasVideo);
  const lawLeft = meta?.validation?.lawLeft || 0;

  useEffect(() => {
    setModalOpen(false);
    setExportPhase('idle');
    setExportError('');
    setExportResult(null);
    setExportCanForce(false);
    renderSeenBusyRef.current = false;
  }, [s.id]);

  useEffect(() => {
    if (exportPhase !== 'exporting' || exportMode !== 'ffmpeg') return;
    if (s.busy || (s.renderPct != null && s.renderPct < 1)) {
      renderSeenBusyRef.current = true;
    }
    if (s.renderPct >= 1) {
      setExportPhase('done');
      notify({
        tone: 'success',
        category: 'export',
        title: 'Đã xuất MP4 trên đám mây hoàn tất',
        detail: meta?.title || s.id,
        projectId: s.id,
        dedupeKey: `cloud-export-done:${s.id}`,
        action: { label: 'Mở dự án', kind: 'open-project', projectId: s.id },
      });
      return;
    }
    if (renderSeenBusyRef.current && !s.busy) {
      const t = window.setTimeout(() => {
        const curAt = meta?.render?.at || '';
        const errLike = /lỗi|dừng|hủy|failed|error/i.test(s.renderTxt || '');
        if ((curAt && curAt !== renderPrevAtRef.current) || s.renderPct >= 1 || (hasVideo && !errLike)) {
          setExportPhase('done');
          notify({
            tone: 'success',
            category: 'export',
            title: 'Đã xuất MP4 trên đám mây hoàn tất',
            detail: meta?.title || s.id,
            projectId: s.id,
            dedupeKey: `cloud-export-done:${s.id}`,
            action: { label: 'Mở dự án', kind: 'open-project', projectId: s.id },
          });
        } else {
          const msg = meta?.error || s.renderTxt || 'Quá trình xuất MP4 chưa hoàn tất.';
          setExportPhase('error');
          setExportError(msg);
          notify({
            tone: 'error',
            category: 'export',
            title: 'Xuất video đám mây thất bại',
            detail: msg,
            projectId: s.id,
            durationMs: 7000,
          });
        }
      }, 320);
      return () => window.clearTimeout(t);
    }
  }, [exportPhase, exportMode, s.busy, s.renderPct, s.renderTxt, hasVideo, meta?.render?.at, meta?.error]);

  const go = async (force = false) => {
    if (!s.id || s.busy || localRendering) return;
    renderPrevAtRef.current = meta?.render?.at || '';
    renderSeenBusyRef.current = false;
    setModalOpen(true);
    setExportPhase('exporting');
    setExportMode('ffmpeg');
    setExportError('');
    setExportResult(null);
    setExportCanForce(false);
    setS({ renderPct: 0, renderTxt: 'Đang chuẩn bị xuất video MP4 (FFmpeg)…' });
    try {
      await api.render(s.id, size, force, quality);
    } catch (e) {
      if (!force && lawLeft > 0 && /lỗi chất lượng|lỗi bố cục|còn \d+ lỗi/i.test(e.message)) {
        try {
          await api.render(s.id, size, true, quality);
          return;
        } catch (err) {
          setExportPhase('error');
          setExportError(err.message);
          setExportCanForce(/cảnh|lỗi|vượt|khung/i.test(err.message || ''));
          setS({ toast: err.message, renderPct: undefined, renderTxt: '' });
          return;
        }
      }
      setExportPhase('error');
      setExportError(e.message);
      setExportCanForce(/cảnh|lỗi|vượt|khung/i.test(e.message || ''));
      setS({ toast: e.message, renderPct: undefined, renderTxt: '' });
    }
  };

  const goClientGpu = async () => {
    if (!s.id || s.busy || localRendering) return;
    const ctrl = new AbortController();
    localAbortRef.current = ctrl;
    setLocalRendering(true);
    setModalOpen(true);
    setExportPhase('exporting');
    setExportMode('gpu');
    setExportError('');
    setExportResult(null);
    setExportCanForce(false);
    const targetSize = size === 'auto' ? '1080p' : size;
    const targetFps = quality === 'draft' ? 30 : 60;
    let lastPct = 0;
    setS({ renderPct: 0.01, renderTxt: '⚡ Đang khởi tạo trình xuất video (WebCodecs)…' });
    try {
      const res = await renderVideoOnClient({
        projectId: s.id,
        format: meta?.format || s.format || 'youtube',
        size: targetSize,
        fps: targetFps,
        watermark: false,
        title: meta?.title || s.id,
        signal: ctrl.signal,
        onProgress: ({ pct, text }) => {
          if (Number.isFinite(pct)) lastPct = pct;
          setS({ renderPct: pct, renderTxt: text });
        },
      });
      setExportResult(res);
      setExportPhase('done');
      const nowIso = new Date().toISOString();
      setS({
        hasVideo: true,
        renderPct: 1,
        renderTxt: `✅ Đã xuất xong: ${res.fileName}`,
        chat: [
          ...(s.chat || []),
          {
            role: 'agent',
            kind: 'exported_video',
            text: `Đã xuất video hoàn tất (${res.width}×${res.height} · ${(res.size / (1024 * 1024)).toFixed(1)} MB).`,
            localUrl: res.blobUrl,
            localFileName: res.fileName,
            render: { width: res.width, height: res.height, fps: targetFps, size: res.size, at: nowIso },
            at: nowIso,
          },
          {
            role: 'agent',
            kind: 'session_break',
            text: 'Đã kết thúc video này · Sẵn sàng tạo video tiếp theo',
            collectionId: s.collectionId || s.id,
            sourceVideoId: s.id,
            at: nowIso,
          },
        ],
      });
      notify({
        tone: 'success',
        category: 'export',
        title: `Đã xuất MP4 hoàn tất`,
        detail: `${res.fileName} (${res.width}×${res.height})`,
        projectId: s.id,
        dedupeKey: `export-done:${s.id}:${res.fileName}`,
        action: { label: 'Mở dự án', kind: 'open-project', projectId: s.id },
      });
    } catch (err) {
      const cancelled = err?.name === 'AbortError' || /hủy|dừng|abort/i.test(err?.message || '');
      const scenePrefix = !cancelled && Number.isInteger(err?.scene)
        ? `Cảnh ${err.scene}${Number.isFinite(err?.sceneT) ? ` (tại ${Number(err.sceneT).toFixed(2)}s)` : ''}: `
        : '';
      const stopSuffix = !cancelled && lastPct > 0.05 && lastPct < 1
        ? ` (dừng ở ${Math.round(lastPct * 100)}%)`
        : '';
      const errMsg = cancelled
        ? (err?.message || 'Đã hủy xuất trên máy.')
        : `${scenePrefix}${err?.message || 'Xuất video gặp lỗi.'}${stopSuffix}`;
      setExportPhase(cancelled ? 'cancelled' : 'error');
      setExportError(errMsg);
      setS({
        renderPct: undefined,
        renderTxt: errMsg,
      });
      notify({
        tone: cancelled ? 'warning' : 'error',
        category: 'export',
        title: cancelled ? 'Đã hủy xuất video' : 'Xuất video MP4 thất bại',
        detail: errMsg,
        projectId: s.id,
        durationMs: 7000,
      });
    } finally {
      setLocalRendering(false);
      localAbortRef.current = null;
    }
  };

  const cancelExport = async () => {
    if (localRendering && localAbortRef.current) {
      localAbortRef.current.abort();
      return;
    }
    try {
      await api.cancel(s.id);
      setExportPhase('cancelled');
      setExportError('Đã dừng xuất video.');
      setS({ renderPct: undefined, renderTxt: 'Đã dừng xuất video.' });
    } catch (error) {
      setExportPhase('error');
      setExportError(error.message || 'Không dừng được bước xuất.');
      setS({ renderTxt: error.message || 'Không dừng được bước xuất.' });
    }
  };

  const openMp4 = async () => {
    if (!s.id) return;
    try {
      if (exportMode === 'gpu' && exportResult?.fileName && window.motionDesktop?.openProjectMp4) {
        const res = await window.motionDesktop.openProjectMp4({ filePath: exportResult.fileName });
        if (res?.ok) return;
      }
      if (exportMode === 'gpu' && exportResult?.blobUrl) {
        window.open(exportResult.blobUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      if (window.motionDesktop?.openProjectMp4) {
        const res = await window.motionDesktop.openProjectMp4({
          projectId: s.id,
          title: meta?.title || '',
          exportFile: meta?.render?.exportFile || '',
        });
        if (res?.ok) return;
      }
      const res = await api.openProjectMp4(s.id);
      setS({ toast: `Đang mở file MP4: ${res.opened}` });
    } catch (err) {
      if (hasVideo) {
        window.open(`/projects/${encodeURIComponent(s.id)}/out.mp4`, '_blank', 'noopener,noreferrer');
      } else {
        setS({ toast: err.message });
      }
    }
  };

  const openFolder = async () => {
    if (!s.id) return;
    try {
      if (exportMode === 'gpu' && exportResult?.fileName && window.motionDesktop?.openProjectFolder) {
        const res = await window.motionDesktop.openProjectFolder({ filePath: exportResult.fileName });
        setS({ toast: `Đã mở thư mục: ${res.opened}` });
        return;
      }
      if (window.motionDesktop?.openProjectFolder) {
        const res = await window.motionDesktop.openProjectFolder({
          projectId: s.id,
          title: meta?.title || '',
          exportFile: meta?.render?.exportFile || '',
        });
        setS({ toast: `Đã mở thư mục: ${res.opened}` });
        return;
      }
      const res = await api.openProjectFolder(s.id);
      setS({ toast: `Đã mở thư mục: ${res.opened}` });
    } catch (err) {
      setS({ toast: err.message });
    }
  };

  const saveAsNative = async () => {
    if (!s.id || !window.motionDesktop?.exportProjectMp4) return;
    try {
      const res = await window.motionDesktop.exportProjectMp4({
        projectId: s.id,
        title: meta?.title || s.id,
      });
      if (res?.saved) {
        setS({ toast: `Đã lưu MP4 tại: ${res.filePath}` });
      }
    } catch (err) {
      setS({ toast: err.message });
    }
  };

  const openActiveExportModal = () => {
    if (exportPhase === 'idle' && (s.renderPct != null || localRendering)) {
      renderSeenBusyRef.current = !!s.busy;
      setExportMode(localRendering ? 'gpu' : 'ffmpeg');
      setExportPhase(s.renderPct >= 1 ? 'done' : 'exporting');
    }
    setModalOpen(true);
  };

  return {
    localRendering,
    modalOpen,
    setModalOpen,
    openActiveExportModal,
    exportPhase,
    exportMode,
    exportError,
    exportResult,
    exportCanForce,
    go,
    goClientGpu,
    cancelExport,
    openMp4,
    openFolder,
    saveAsNative,
  };
}
