import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useS, setS, send, reload, buildTtsSelectionPayload, setLiveCodeEnabled, dismissBuildNotice } from './state.mjs';
import { useShallowSelector } from './storeHooks.mjs';
import { api } from './api.mjs';
import ExportModal from './ExportModal.jsx';
import { useExportController } from './useExportController.mjs';
import { durationReadout, durationSource, fmtSec, approxSec } from './ui.jsx';
import {
  DelyaiMark, IconPlay, IconPause, IconSkipStart, IconStepBack, IconStepForward, IconSkipEnd,
  IconVolume, IconMusic, IconMic, IconSafeArea, IconMaximize, IconZoomIn, IconZoomOut,
  IconUndo, IconRedo, IconGrid, IconMore, IconEdit, IconClose, IconArrowRight,
  IconPointer, IconHand, IconCut, IconDuplicate, IconSpark, IconFilm, IconFolder,
  IconMonitor, IconPhone, IconSquare, IconAspect, IconCheck, IconClock, IconBolt
} from './Icons.jsx';
import { AGENT_TEAM, AgentMascot, pickAgentForStageIdx } from './AgentMascots.jsx';
import { AgentPresenceBar, AgentCursorsOverlay } from './AgentCursorsLayer.jsx';
import { deriveRealAgentActivity } from './agentCursorsEngine.mjs';
import { shouldRenderLiveCodeCanvas } from './tokenStreamFormat.mjs';

/* DIMS theo format (index.html:210 + config.formats data-driven): w/h/aspect cho canvas + stage */
const DIMS = { youtube: { w: 1280, h: 720, aspect: '16/9' }, tiktok: { w: 720, h: 1280, aspect: '9/16' }, square: { w: 900, h: 900, aspect: '1/1' }, instagram: { w: 900, h: 900, aspect: '1/1' } };
const HAS_CODE = ['ready', 'needs_fix', 'needs_qa_fix', 'imported', 'code', 'ok', 'unreviewed', 'needs_review', 'awaiting_input', 'done', 'progress'];
function resolveStageCodeState(s, d) {
  const m = s?.meta;
  const generatedCode = !!(
    s?.hasCode
    || d?.hasCode
    || (m && (
      ['ready', 'needs_fix', 'needs_qa_fix', 'imported', 'code', 'ok', 'unreviewed', 'needs_review', 'done', 'progress'].includes(m.status)
      || (HAS_CODE.includes(m.status) && m.awaiting?.reason !== 'story_approval')
      || !!m.sceneManifestV1
      || (m.codeChunks != null && m.codeChunks >= 0)
      || !!m.templateCompiledAt
      || !!m.sceneManifestCompiledAt
      || Number(m.versions) > 0
    ))
  );
  const isAwaitingStoryApproval = m?.awaiting?.reason === 'story_approval' && !generatedCode;
  return { hasCode: generatedCode, isAwaitingStoryApproval };
}
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const fmtTC = (t, fps) => {
  const f = Math.max(1, Math.round(fps || 30)), x = Math.max(0, t || 0);
  return [Math.floor(x / 60), Math.floor(x % 60), Math.floor((x - Math.floor(x)) * f)].map(n => String(n).padStart(2, '0')).join(':');
};
const fmtMS = t => {
  const x = Math.max(0, t || 0);
  const mm = String(Math.floor(x / 60)).padStart(2, '0');
  const ss = String(Math.floor(x % 60)).padStart(2, '0');
  const cs = String(Math.floor((x - Math.floor(x)) * 100)).padStart(2, '0');
  return `${mm}:${ss}.${cs}`;
};
const TABS = [['preview', 'Xem trước'], ['storyboard', 'Kịch bản'], ['checks', 'Kiểm tra']];

const EMPTY_ARR = [];

function formatStudioError(err) {
  if (!err) return '';
  const str = String(err);
  if (str.includes('404')) return '';
  if (str.includes('ReferenceError') || str.includes('TypeError') || str.includes('SyntaxError')) {
    return 'Phát hiện điểm cần tối ưu trong hiệu ứng hoạt họa. Bạn có thể bấm "Thử nạp lại" hoặc gửi yêu cầu để AI tinh chỉnh.';
  }
  if (str.includes('Failed to fetch') || str.includes('NetworkError')) {
    return 'Mất kết nối tạm thời. Vui lòng bấm thử nạp lại.';
  }
  return str.length > 90 ? str.slice(0, 85) + '…' : str;
}

export default function Panel() {
  const s = useS();
  const panelRef = useRef(null);
  const [tab, setTab] = useState('preview');
  const [d, setD] = useState(null);
  const [editorSnapshot, setEditorSnapshot] = useState(null);
  const [quality, setQuality] = useState(s.exportQuality || 'smooth');
  const [size, setSize] = useState(s.exportSize || 'auto');
  const [safe, setSafe] = useState(false);
  const [cursorsOn, setCursorsOn] = useState(() => {
    try { return localStorage.getItem('delyai:studio-cursors') !== '0'; }
    catch { return true; }
  });
  const [focusedAgent, setFocusedAgent] = useState(null);
  const [stagePlaying, setStagePlaying] = useState(false);
  const [stageZoom, setStageZoom] = useState(100);
  const [timelineZoomPct, setTimelineZoomPct] = useState(100);
  const [speechError, setSpeechError] = useState('');
  const [dataError, setDataError] = useState('');
  const [retry, setRetry] = useState(0);
  const speechNeedsRepair = d?.storyboard?.creative?.planningVersion === 4
    && Array.isArray(d?.storyboard?.scenes)
    && d.storyboard.scenes.some(scene => Array.isArray(scene?.lines) && scene.lines.some(line => line?.say !== line?.text));

  useEffect(() => { if (s.exportSize && s.exportSize !== size) setSize(s.exportSize); }, [s.exportSize]);
  useEffect(() => { if (s.exportQuality && s.exportQuality !== quality) setQuality(s.exportQuality); }, [s.exportQuality]);
  const setSyncedSize = next => { setSize(next); setS({ exportSize: next }); };
  const setSyncedQuality = next => { setQuality(next); setS({ exportQuality: next }); };

  const openScene = n => {
    const index = Math.max(0, n - 1);
    const scene = d?.storyboard?.scenes?.[index] || d?.timeline?.scenes?.[index];
    const rawName = String(scene?.name || scene?.title || '').trim();
    setS({
      jump: { n, seq: Date.now() },
      targetScene: {
        index,
        hash: d?.storyboardHash || '',
        name: rawName || `Cảnh ${n}`,
      },
    });
    setTab('preview');
  };

  useEffect(() => {
    if (!s.tabReq) return;
    setTab(s.tabReq.tab);
    setS({ tabReq: null, activePanelTab: s.tabReq.tab });
  }, [s.tabReq?.seq]);

  useEffect(() => {
    if (s.activePanelTab !== tab) setS({ activePanelTab: tab });
  }, [tab]);

  useEffect(() => {
    api.config().then(c => {
      (c.formats || []).forEach(f => { DIMS[f.key] = { w: f.w, h: f.h, aspect: f.aspect || '16/9' }; });
      setS({ formats: c.formats });
    }).catch(error => setS({ configError: error.message || 'Không tải được cấu hình xuất.' }));
  }, []);

  useEffect(() => {
    if (!s.id) { setD(null); return; }
    let dead = false;
    api.project(s.id).then(x => { if (!dead) { setD(x); setDataError(''); } })
      .catch(error => { if (!dead) setDataError(error.message || 'Không tải được dữ liệu video.'); });
    return () => { dead = true; };
  }, [s.id, s.meta, s.hasVideo, s.hasPreview, retry]);

  useEffect(() => {
    setEditorSnapshot(null);
    if (!s.id || s.studioEditorUI === false) return;
    let dead = false;
    api.editor(s.id).then(snapshot => { if (!dead) setEditorSnapshot(snapshot); }).catch(() => { if (!dead) setEditorSnapshot(null); });
    return () => { dead = true; };
  }, [s.id, s.studioEditorUI, s.meta?.editorRevision]);

  const aspectLabel = s.format === 'tiktok' ? '9:16' : (s.format === 'instagram' || s.format === 'square') ? '1:1' : '16:9';
  const resLabel = aspectLabel === '9:16' ? '1080 × 1920' : aspectLabel === '1:1' ? '1080 × 1080' : '1920 × 1080';
  const { hasCode: hasCodeRoot, isAwaitingStoryApproval: isAwaitingApprovalRoot } = resolveStageCodeState(s, d);
  const hasStoryDataRoot = !!(d?.storyboard || d?.creativeBrief || d?.narrative || isAwaitingApprovalRoot || s.meta?.storyboard);
  const isApprovalStateRoot = !hasCodeRoot && hasStoryDataRoot && !s.busy;

  const fitTimelineView = () => {
    setStageZoom(100);
    setTimelineZoomPct(100);
    const scroller = document.querySelector('.studio-timeline-scroll');
    if (scroller) scroller.scrollLeft = 0;
  };

  const toggleCursors = () => {
    setCursorsOn(v => {
      const next = !v;
      try { localStorage.setItem('delyai:studio-cursors', next ? '1' : '0'); } catch {}
      if (!next) setFocusedAgent(null);
      return next;
    });
  };
  const toggleFocusAgent = id => setFocusedAgent(prev => (prev === id ? null : id));
  const panelBpm = Math.round(Number(
    d?.timeline?.audioPlan?.bpm
    || d?.meta?.customVo?.rhythm?.bpm
    || s.meta?.customVo?.rhythm?.bpm
    || s.customVo?.rhythm?.bpm
    || s.timeline?.bpm
    || 120
  ) || 120);

  const sfxEventCount = useMemo(
    () => (d?.timeline?.audioPlan?.events || []).filter(e => e?.bus === 'sfx').length,
    [d?.timeline?.audioPlan?.events],
  );
  const agentActivity = useMemo(() => deriveRealAgentActivity({
    busy: !!s.busy,
    live: s.live,
    streamSteps: s.streamSteps,
    actions: s.actions,
    liveCodePreview: s.liveCodePreview,
    renderPct: s.renderPct,
    renderTxt: s.renderTxt,
    bgReviewRunning: s.meta?.reviewBackground?.status === 'running',
    customVoUploading: !!s.customVoUploading,
    customVoUploadPct: s.customVoUploadPct,
    bgmUploading: !!s.bgmUploading,
    bgmUploadPct: s.bgmUploadPct,
    bpm: panelBpm,
    hasCode: hasCodeRoot,
    sceneCount: d?.timeline?.scenes?.length || d?.storyboard?.scenes?.length || 0,
    voCount: d?.timeline?.vo?.length || 0,
    sfxCount: sfxEventCount,
    critiqueProblems: s.meta?.critique?.problems || EMPTY_ARR,
    validationOk: s.meta?.validation?.ok,
    focusedAgent,
  }), [
    s.busy, s.live, s.streamSteps, s.actions, s.liveCodePreview, s.renderPct, s.renderTxt,
    s.meta?.reviewBackground?.status, s.customVoUploading, s.customVoUploadPct,
    s.bgmUploading, s.bgmUploadPct, panelBpm, hasCodeRoot,
    d?.timeline?.scenes?.length, d?.storyboard?.scenes?.length, d?.timeline?.vo?.length,
    sfxEventCount, s.meta?.critique?.problems, s.meta?.validation?.ok, focusedAgent,
  ]);

  return (<section className="panel" ref={panelRef} id="panel" tabIndex={-1} aria-label="Khung video và kiểm tra">
    {s.streamError ? <div className="inline-error" role="status">{s.streamError}</div> : null}
    {dataError ? <div className="inline-error" role="alert">Không tải được chi tiết video. <button onClick={() => setRetry(n => n + 1)}>Thử lại</button></div> : null}
    {s.configError ? <div className="inline-error" role="alert">Không tải được cấu hình xuất. <button onClick={() => setS({ bootstrapRetry: s.bootstrapRetry + 1 })}>Thử lại</button></div> : null}

    <div className="studio-viewport-head">
      <div className="studio-preview-head-left">
        <span className="studio-preview-head-title">
          {isApprovalStateRoot
            ? (s.uiLang === 'en' ? 'Storyboard' : 'Kịch bản phân cảnh')
            : (s.uiLang === 'en' ? 'Preview' : 'Xem trước')}
        </span>
        <span className="pd-res-tag mono num">{resLabel}</span>
        {isApprovalStateRoot ? <span className="story-dash-chip" style={{ marginLeft: 4 }}>{s.uiLang === 'en' ? 'Awaiting Approval' : 'Chờ duyệt'}</span> : null}
      </div>
      <div className="studio-viewport-tools">
        <button
          type="button"
          className={'studio-vp-btn pd-cursors-btn' + (cursorsOn ? ' active' : '') + (cursorsOn && agentActivity.isLive ? ' is-live' : '')}
          aria-pressed={cursorsOn}
          onClick={toggleCursors}
          title={s.uiLang === 'en' ? 'Live AI agent cursors on the stage' : 'Con trỏ AI chạy theo tiến trình thực tế (tự hiện khi AI đang dựng; bấm chip bên trái để kiểm tra từng vai trò)'}
        >
          <IconPointer size={13} />
          <span>{s.uiLang === 'en' ? 'AI Cursors' : 'Trỏ AI'}</span>
          {cursorsOn && agentActivity.isLive ? <i className="pd-cursors-live-dot" aria-hidden="true" /> : null}
        </button>
        {(() => {
          const liveCodeOn = s.liveCodeEnabled !== false;
          const liveCodeBusy = liveCodeOn && s.busy && Boolean(s.liveCodePreview);
          return (
            <button
              type="button"
              className={'studio-vp-btn pd-livecode-btn' + (liveCodeOn ? ' active' : '') + (liveCodeBusy ? ' is-live' : '')}
              aria-pressed={liveCodeOn}
              onClick={() => setLiveCodeEnabled(!liveCodeOn)}
              title={liveCodeOn
                ? 'Live Code đang BẬT: xem trước khung hình trong lúc AI viết code (bấm để tắt cho máy yếu)'
                : 'Live Code đang TẮT (chế độ nhẹ máy): không dựng canvas khi AI đang viết code — chỉ phát sau khi dựng xong'}
            >
              <IconBolt size={13} />
              <span>Live Code</span>
              {liveCodeBusy ? <i className="pd-cursors-live-dot" aria-hidden="true" /> : null}
            </button>
          );
        })()}
        <button
          type="button"
          className={'studio-vp-btn pd-safe-btn' + (safe ? ' active' : '')}
          aria-pressed={safe}
          onClick={() => setSafe(v => !v)}
          title="Bật/tắt khung an toàn (Safe Zone)"
        >
          <IconSafeArea size={13} />
          <span>Safe Zone</span>
        </button>
        <div className="studio-aspect-btn-group" role="group" aria-label="Tỉ lệ khung hình">
          <button
            type="button"
            className={'studio-aspect-btn' + (aspectLabel === '16:9' ? ' active' : '')}
            onClick={() => setS({ format: 'youtube' })}
            title="Tỉ lệ ngang 16:9 (YouTube)"
            aria-label="Tỉ lệ ngang 16:9"
          >
            <IconAspect size={13} />
            <span className="studio-aspect-text num">16:9</span>
          </button>
          <button
            type="button"
            className={'studio-aspect-btn' + (aspectLabel === '9:16' ? ' active' : '')}
            onClick={() => setS({ format: 'tiktok' })}
            title="Tỉ lệ dọc 9:16 (TikTok, Shorts)"
            aria-label="Tỉ lệ dọc 9:16"
          >
            <IconPhone size={13} />
            <span className="studio-aspect-text num">9:16</span>
          </button>
          <button
            type="button"
            className={'studio-aspect-btn' + (aspectLabel === '1:1' ? ' active' : '')}
            onClick={() => setS({ format: 'instagram' })}
            title="Tỉ lệ vuông 1:1 (Instagram)"
            aria-label="Tỉ lệ vuông 1:1"
          >
            <IconSquare size={13} />
            <span className="studio-aspect-text num">1:1</span>
          </button>
        </div>
        {s.id && (s.hasCode || s.hasVideo) && !s.busy ? (
          <button
            type="button"
            className="editorial-render-cta preview-export-btn"
            onClick={() => window.dispatchEvent(new CustomEvent('motion:trigger-render', { detail: { mode: 'gpu' } }))}
            title={s.uiLang === 'en' ? 'Export MP4 video now' : 'Xuất video MP4 ngay'}
          >
            <span>{s.uiLang === 'en' ? 'Export MP4' : 'Xuất MP4'}</span>
          </button>
        ) : null}
        {typeof window !== 'undefined' && window.motionDesktop?.isDesktopApp ? (
          <button
            type="button"
            className="workspace-pill desktop-folder-pill preview-folder-btn"
            onClick={async () => {
              try {
                if (window.motionDesktop?.openProjectFolder) {
                  const res = await window.motionDesktop.openProjectFolder({
                    projectId: s.id || '',
                    title: s.meta?.title || '',
                    exportFile: s.meta?.render?.exportFile || '',
                  });
                  setS({ toast: `Đã mở thư mục video: ${res.opened}` });
                  return;
                }
                const res = s.id ? await api.openProjectFolder(s.id) : await api.openProjectsFolder();
                setS({ toast: `Đã mở thư mục video: ${res.opened}` });
              } catch (err) {
                setS({ toast: err.message });
              }
            }}
            title="Mở thư mục chứa file MP4 trên máy tính (Windows Explorer)"
          >
            <IconFolder size={13} />
            <span>Thư mục MP4</span>
          </button>
        ) : null}
        <button
          type="button"
          className="studio-vp-btn studio-vp-zoom num"
          onClick={() => setStageZoom(z => z === 100 ? 85 : z === 85 ? 115 : 100)}
          title="Đổi mức thu phóng khung xem trước (100% · 85% · 115%)"
          aria-label={`Thu phóng ${stageZoom}%`}
        >
          {stageZoom}%
        </button>
        <button type="button" className="studio-vp-btn" title="Toàn màn hình (F)" aria-label="Toàn màn hình" onClick={() => {
          const el = document.querySelector('.stage-wrap');
          if (!el) return;
          document.fullscreenElement ? document.exitFullscreen?.() : el.requestFullscreen?.();
        }}><IconMaximize size={13} /></button>
      </div>
    </div>

    {speechNeedsRepair ? <div className="warnbox">
      Voice cũ đang dùng hướng dẫn đọc thay cho lời kịch bản. Cần tạo và đo lại voice trước khi dựng tiếp.
      <button disabled={s.busy} onClick={async () => {
        setSpeechError(''); try { await api.resume(s.id, 'tts', buildTtsSelectionPayload()); } catch (e) { setSpeechError(e.message); }
      }}>Tạo lại voice và tiếp tục</button>
      {speechError ? <div>{speechError}</div> : null}
    </div> : null}

    {tab === 'preview' || tab === 'canvas' ? (<div role="tabpanel" id="panel-content-preview" aria-labelledby="panel-tab-preview" className="pd-panel-preview-wrap">
      <Stage
        d={d}
        editorSnapshot={editorSnapshot}
        setEditorSnapshot={setEditorSnapshot}
        openScene={openScene}
        safe={safe}
        cursorsOn={cursorsOn}
        agentActivity={agentActivity}
        focusedAgent={focusedAgent}
        onToggleFocusAgent={toggleFocusAgent}
        onPlayingChange={setStagePlaying}
        stageZoom={stageZoom}
        timelineZoomPct={timelineZoomPct}
        onFitTimeline={fitTimelineView}
      />
      {s.aud === 'client' ? <ClientBar s={s} /> : isApprovalStateRoot ? null : <div className="studio-panel-extras">
        <ExportBar s={s} d={d} size={size} quality={quality} />
        <div className="studio-panel-drawers">
          <details className="preview-settings"><summary>Thông số & chất lượng xuất</summary>
            <Settings s={s} d={d} size={size} setSize={setSyncedSize} quality={quality} setQuality={setSyncedQuality} />
          </details>
        </div>
      </div>}
    </div>) : null}
    {tab === 'storyboard' ? <div role="tabpanel" id="panel-content-storyboard" aria-labelledby="panel-tab-storyboard"><Storyboard s={s} d={d} openScene={openScene} /></div> : null}
    {tab === 'assets' || tab === 'checks' ? <div role="tabpanel" id="panel-content-checks" aria-labelledby="panel-tab-checks"><Checks s={s} d={d} openScene={openScene} /></div> : null}
    {(tab === 'preview' || tab === 'canvas') && !isApprovalStateRoot ? (
      <AgentCursorsOverlay
        containerRef={panelRef}
        enabled={cursorsOn}
        paused={stagePlaying}
        activity={agentActivity}
        focusedAgent={focusedAgent}
      />
    ) : null}
  </section>);
}

function StudioGeneratingCanvas({ s, d, dims }) {
  const liveText = s.live || '';
  const acts = s.actions || [];
  const scenes = d?.timeline?.scenes || s.meta?.sceneManifestV1?.scenes || [];
  const durVal = d?.timeline?.duration || s.meta?.duration || s.duration || 30;
  const aspect = dims.aspect || '16/9';

  const lastTool = acts.length ? acts[acts.length - 1]?.tool : '';
  const getStageIdx = () => {
    if (liveText.includes('Render') || liveText.includes('Xuất') || liveText.includes('Hòa âm') || lastTool === 'render_video' || lastTool === 'check_project') return 3;
    if (liveText.includes('hoạt họa') || liveText.includes('chuyển động') || liveText.includes('code') || liveText.includes('lập trình') || lastTool === 'write_code') return 2;
    if (liveText.includes('giọng') || liveText.includes('lồng tiếng') || liveText.includes('nhịp') || lastTool === 'make_voice' || lastTool === 'build_timeline') return 1;
    if (liveText.includes('kịch bản') || liveText.includes('phân cảnh') || liveText.includes('sáng tạo') || lastTool === 'write_storyboard' || lastTool === 'create_brief') return 0;
    if (liveText.includes('Dựng')) return 2;
    return 0;
  };
  const stageIdx = getStageIdx();

  const STAGE_META = [
    { title: 'Kịch bản & Phân cảnh', tone: 'cyan', agentId: 'sunny', action: 'Đang viết kịch bản & chọn góc kể' },
    { title: 'Giọng đọc & Nhịp điệu', tone: 'purple', agentId: 'rumble', action: 'Đang lồng tiếng VieNeu & căn nhịp' },
    { title: 'Dựng chuyển động & Đồ họa', tone: 'lime', agentId: 'blip', action: 'Đang dựng hoạt họa & hiệu ứng từng cảnh' },
    { title: 'Âm thanh & Xuất video', tone: 'emerald', agentId: 'footnote', action: 'Đang hòa âm & kiểm chuẩn chất lượng' },
  ];
  const curStage = STAGE_META[stageIdx];

  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    setElapsedSec(0);
    const timer = setInterval(() => setElapsedSec(v => v + 1), 1000);
    return () => clearInterval(timer);
  }, [s.id, s.busy]);

  const FUN_NOTES = [
    'DelyDir đang chắt lọc câu mở đầu cuốn hút cho 3 giây đầu...',
    'DelyArt đang lắp ghép hình ảnh và vùng an toàn chữ không bị che...',
    'DelySound đang đồng bộ giọng đọc, nhạc nền và hiệu ứng SFX...',
    'DelyCode đang chăm chút từng chuyển động mượt 60 khung hình/giây...',
    'DelyQA đang rà soát màu sắc, tương phản và lỗi hiển thị...',
  ];
  const noteIdx = (stageIdx + Math.floor(elapsedSec / 6)) % FUN_NOTES.length;
  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;

  const primaryHeadline = liveText.replace(/\s*\(\d+%\)/, '').trim() || curStage.title;
  const projectTitle = s.meta?.title || d?.meta?.title || 'Dự án Video AI';

  const progressPct = stageIdx === 3 && Number.isFinite(s.renderPct)
    ? Math.max(76, Math.min(99, Math.round(75 + Math.max(0, Math.min(1, s.renderPct)) * 24)))
    : Math.min(94, Math.max(14, Math.round(((stageIdx + 0.45) / 4) * 100) + Math.min(12, Math.floor(elapsedSec / 8))));

  const crewSlots = [
    { id: 'sunny', name: 'DelyDir', task: 'Đạo diễn', at: 14, stage: 0 },
    { id: 'doodle', name: 'DelyArt', task: 'Hình ảnh', at: 34, stage: 0 },
    { id: 'rumble', name: 'DelySound', task: 'Âm thanh', at: 54, stage: 1 },
    { id: 'blip', name: 'DelyCode', task: 'Hoạt họa', at: 74, stage: 2 },
    { id: 'footnote', name: 'DelyQA', task: 'Kiểm chuẩn', at: 91, stage: 3 },
  ];
  const leadCrewId = stageIdx === 0
    ? ((scenes.length > 0 || /phân cảnh|hình ảnh|storyboard/i.test(liveText)) ? 'doodle' : 'sunny')
    : stageIdx === 1
      ? 'rumble'
      : stageIdx === 2
        ? 'blip'
        : 'footnote';

  return (
    <div className={`studio-generating-canvas stage-tone-${curStage.tone} is-aspect-${aspect.replace('/', '-')}`}>
      <div className="gen-bg-grid" />
      <div className="gen-bg-glow" />

      {/* Top HUD Line */}
      <div className="gen-hud-top">
        <div className="gen-hud-left">
          <span className="gen-live-dot" />
          <strong className="gen-stage-label">{aspect === '9/16' ? curStage.title : `Bước ${stageIdx + 1}/4 · ${curStage.title}`}</strong>
        </div>
        <div className="gen-hud-right">
          <span className="gen-format-pill mono num">{elapsedLabel} · {aspect} · ~{durVal}s</span>
        </div>
      </div>

      {/* Patience Notice Banner */}
      <div className="gen-patience-banner" role="status">
        <IconClock size={14} />
        <span>Quá trình dựng video sẽ mất vài phút, bạn hãy kiên nhẫn chờ đợi nhé</span>
      </div>

      {/* Center Stage: Visualizer + Clear Status */}
      <div className="gen-center-stage">
        {stageIdx === 0 ? (
          scenes.length > 0 ? (
            <div className="gen-scene-strip">
              {scenes.slice(0, 3).map((sc, i) => (
                <div key={i} className={`gen-strip-item ${i === 0 ? 'is-active' : ''}`}>
                  <span className="strip-idx">S0{i + 1}</span>
                  <span className="strip-name">{sc.name || sc.title || `Cảnh ${i + 1}`}</span>
                  <span className="strip-dur num">~{Math.round(sc.duration || sc.dur || 5)}s</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="gen-center-icon-wrap">
              <span className="gen-center-halo" />
              <div className="gen-center-icon is-mascot-center"><AgentMascot id={curStage.agentId} size={34} /></div>
            </div>
          )
        ) : stageIdx === 1 ? (
          <div className="gen-audio-strip">
            {[35, 65, 90, 50, 100, 75, 45, 80, 95, 60, 85, 40].map((h, i) => (
              <span key={i} className="gen-eq-stick" style={{ '--h': `${h}%`, animationDelay: `${i * 0.08}s` }} />
            ))}
          </div>
        ) : stageIdx === 2 ? (
          <div className="gen-code-emblem">
            <div className="gen-cube-mini" />
            <div className="gen-code-snippet">{curStage.action}…</div>
            {s.liveCodeEnabled === false ? (
              <div className="gen-lowpower-note">Chế độ nhẹ máy · Live Code đang tắt</div>
            ) : null}
          </div>
        ) : (() => {
          const pct = Number.isFinite(s.renderPct) ? Math.round(Math.max(0, Math.min(1, s.renderPct)) * 100) : 45;
          return (
            <div className="gen-render-gauge-compact">
              <svg viewBox="0 0 44 44" className="gauge-svg-sm">
                <circle cx="22" cy="22" r="18" className="gauge-bg" />
                <circle cx="22" cy="22" r="18" className="gauge-val" style={{ strokeDashoffset: `${113 - (113 * pct) / 100}` }} />
              </svg>
              <span className="gauge-num-sm num">{`${pct}%`}</span>
            </div>
          );
        })()}

        <div className="gen-text-block">
          <h3 className="gen-headline">{primaryHeadline}</h3>
          <p className="gen-project-ref">{projectTitle}</p>
          <p className="gen-fun-note">{FUN_NOTES[noteIdx]}</p>
        </div>
      </div>

      {/* Bottom Progress Bar with 5 Hopping AI Mascots */}
      <div className="gen-hud-bottom gen-progress-mascot-stage">
        <div className="gen-crew-track" aria-hidden="true">
          {crewSlots.map((member, idx) => {
            const isActive = member.stage === stageIdx;
            const isDone = member.stage < stageIdx;
            const showBubble = member.id === leadCrewId;
            const edgeCls = member.at <= 20 ? ' is-edge-left' : member.at >= 80 ? ' is-edge-right' : '';
            const agent = AGENT_TEAM.find(a => a.id === member.id) || AGENT_TEAM[0];
            return (
              <div
                key={member.id}
                className={`gen-crew-hopper${isActive ? ' is-working' : isDone ? ' is-done' : ' is-waiting'}${edgeCls}`}
                style={{ left: `${member.at}%`, '--hop-delay': `${idx * 0.16}s`, '--agent-col': agent.color }}
              >
                {showBubble ? (
                  <span className="gen-hopper-bubble" style={{ background: agent.color }}>
                    {member.name} · {member.task}
                  </span>
                ) : null}
                <span className="gen-hopper-body">
                  {isActive ? <span className="gen-hopper-sparks"><i /><i /><i /></span> : null}
                  <AgentMascot id={member.id} size={isActive ? 28 : 22} />
                  {isDone ? <span className="gen-hopper-check"><IconCheck size={9} /></span> : null}
                </span>
                <span className="gen-hopper-shadow" />
              </div>
            );
          })}
        </div>
        <div className="gen-progress-bar is-tall">
          <div className="gen-progress-active is-striped" style={{ width: `${progressPct}%` }} />
        </div>
      </div>
    </div>
  );
}

function StoryDashboardCanvas({ s, d, dims, onApprove }) {
  const aspect = dims.aspect || '16/9';
  const durVal = d?.timeline?.duration || s.meta?.duration || s.duration || 30;
  const rawScenes = d?.storyboard?.scenes || d?.timeline?.scenes || s.meta?.sceneManifestV1?.scenes || s.meta?.storyboard?.scenes || [];
  const scenes = rawScenes.length ? rawScenes : [
    { name: 'Mở đầu & Nghịch lý', duration: 7, visual: 'Khởi tạo không gian đồ họa kinetic' },
    { name: 'Cơ chế cốt lõi', duration: 15, visual: 'Diễn giải trực quan hoá luồng dữ liệu' },
    { name: 'Kết luận & Payoff', duration: 8, visual: 'Tổng kết thông điệp đọng lại' }
  ];
  const creative = d?.creativeBrief || d?.storyboard?.creative || s.meta?.creativeBrief || s.meta?.storyboard?.creative || {};
  const narrative = d?.narrative || {};
  const utterances = narrative.utterances || [];
  const uMap = Object.fromEntries(utterances.map(u => [u.id, u.text]));

  const thesis = creative.thesis || narrative.takeaway || s.meta?.brief || 'Dự án Video AI';
  const archetype = creative.archetype ? (creative.archetype === 'visualizer' ? 'Trực quan hóa' : creative.archetype === 'conversational' ? 'Đối thoại' : 'Hướng dẫn') : 'Đạo diễn AI';
  const motif = creative.motif?.subject || '';
  const hookObj = creative.hook?.options?.[creative.hook.chosen ?? 0] || creative.hook?.options?.[0];
  const hookText = hookObj?.text || '';
  const hookType = hookObj?.type || 'Đột phá';
  const engine = (s.meta?.engines || [])[0] || 'canvas2d';
  const engineLabel = engine === 'three' ? 'Three.js 3D' : engine === 'shader' ? 'GLSL Shader' : 'Canvas 2D & GSAP';

  const facts = (d?.research?.facts || []).slice(0, 3);
  const [tab, setTab] = useState('all');
  const [approving, setApproving] = useState(false);

  const handleApproveClick = async () => {
    if (approving) return;
    setApproving(true);
    try {
      if (onApprove) await onApprove();
    } finally {
      setApproving(false);
    }
  };

  const handleFocusChat = () => {
    const el = document.getElementById('msg');
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className={`story-dashboard-canvas is-aspect-${aspect.replace('/', '-')}`}>
      <div className="story-dash-bg-grid" />
      <div className="story-dash-bg-glow" />

      {/* Top Header HUD */}
      <div className="story-dash-header">
        <div className="story-dash-badge">
          <span className="story-dash-pulse-dot" />
          <strong className="story-dash-title">KỊCH BẢN PHÂN CẢNH</strong>
          <span className="story-dash-chip">CHỜ DUYỆT</span>
        </div>
        <div className="story-dash-meta">
          <span className="story-dash-pill mono">{aspect} · ~{durVal}s · {scenes.length} cảnh</span>
          <span className="story-dash-pill engine-pill">{engineLabel}</span>
          <span className="story-dash-pill arch-pill">{archetype}</span>
        </div>
      </div>

      {/* Segment Navigation */}
      <div className="story-dash-nav">
        <button
          type="button"
          className={`story-nav-btn ${tab === 'all' ? 'is-active' : ''}`}
          onClick={() => setTab('all')}
        >
          Tất cả ({scenes.length})
        </button>
        <button
          type="button"
          className={`story-nav-btn ${tab === 'scenes' ? 'is-active' : ''}`}
          onClick={() => setTab('scenes')}
        >
          Phân cảnh ({scenes.length})
        </button>
        <button
          type="button"
          className={`story-nav-btn ${tab === 'concept' ? 'is-active' : ''}`}
          onClick={() => setTab('concept')}
        >
          Ý tưởng &amp; Hook
        </button>
        {facts.length > 0 ? (
          <button
            type="button"
            className={`story-nav-btn ${tab === 'facts' ? 'is-active' : ''}`}
            onClick={() => setTab('facts')}
          >
            Nguồn ({facts.length})
          </button>
        ) : null}
      </div>

      {/* Scrollable Storyboard Content */}
      <div className="story-dash-content custom-scrollbar">
        {/* Creative Concept Card */}
        {tab === 'all' || tab === 'concept' ? (
          <div className="story-card story-core-card">
            <div className="story-core-header">
              <span className="story-badge-label">GÓC TIẾP CẬN SÁNG TẠO</span>
              <div className="story-core-tags">
                <span className="story-dash-tag arch-tag">{archetype}</span>
                <span className="story-dash-tag engine-tag">{engineLabel}</span>
              </div>
            </div>

            <div className="story-thesis-block">
              <span className="story-label-xs">THÔNG ĐIỆP CỐT LÕI</span>
              <p className="story-thesis-text">{thesis}</p>
            </div>

            {motif ? (
              <div className="story-motif-block">
                <span className="story-label-xs">MOTIF HÌNH ẢNH</span>
                <p className="story-motif-text">{motif}</p>
              </div>
            ) : null}

            {hookText ? (
              <div className="story-hook-banner">
                <div className="story-hook-header">
                  <span className="hook-dot" />
                  <span className="story-hook-tag">HOOK MỞ ĐẦU ({hookType.toUpperCase()})</span>
                </div>
                <p className="story-hook-text">"{hookText}"</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Scene Cards Grid */}
        {tab === 'all' || tab === 'scenes' ? (
          <div className="story-scenes-section">
            <div className="story-section-header">
              <span className="story-section-title">PHÂN CẢNH CHI TIẾT ({scenes.length} CẢNH · ~{durVal}S)</span>
            </div>
            <div className="story-scenes-grid">
              {scenes.map((sc, i) => {
                const uText = (sc.utteranceIds || []).map(id => uMap[id]).filter(Boolean).join(' ')
                  || (sc.lines || []).map(l => l.text).join(' ') || '';
                return (
                  <div key={i} className="story-scene-card">
                    <div className="story-scene-card-top">
                      <div className="sc-idx-group">
                        <span className="sc-card-idx">S{String(i + 1).padStart(2, '0')}</span>
                        <strong className="sc-card-name">{sc.name || `Phân đoạn ${i + 1}`}</strong>
                      </div>
                      <span className="sc-card-dur mono">~{Math.round(sc.duration || sc.dur || 5)}s</span>
                    </div>
                    {sc.visual ? (
                      <div className="sc-card-visual">
                        <span className="sc-tag">Hình ảnh:</span>
                        <span>{sc.visual}</span>
                      </div>
                    ) : null}
                    {uText ? (
                      <div className="sc-card-vo">
                        <span className="sc-tag">Lời bình:</span>
                        <span>"{uText}"</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Facts Bar */}
        {facts.length > 0 && (tab === 'all' || tab === 'facts') ? (
          <div className="story-facts-section">
            <div className="story-section-header">
              <span className="story-section-title">THÔNG TIN THAM KHẢO ({facts.length} NGUỒN ĐÃ KIỂM CHỨNG)</span>
            </div>
            <div className="facts-chips-row">
              {facts.map((f, fi) => (
                <div key={fi} className="fact-item-chip" title={f.sourceQuote || f.text}>
                  <span className="fact-dot" />
                  <span className="fact-text">{f.sourceQuote || f.text}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="story-dash-actions">
        <button
          type="button"
          className="btn-approve-story"
          onClick={handleApproveClick}
          disabled={approving || s.busy}
          title="Duyệt kịch bản và tiến hành tạo giọng TTS + dựng video"
        >
          <span className="btn-icon">{approving ? '...' : <IconPlay size={13} filled />}</span>
          <strong>{approving ? 'Đang khởi động…' : 'Duyệt kịch bản & Bắt đầu dựng'}</strong>
        </button>
        <button
          type="button"
          className="btn-revise-story"
          onClick={handleFocusChat}
          title="Nhắn với Agent để đổi góc kể hoặc sửa lời"
        >
          <span className="btn-icon"><IconEdit size={13} /></span>
          <span>Chỉnh sửa kịch bản</span>
        </button>
      </div>
    </div>
  );
}

function pickLiveStaticTime(pl, activeSceneIndex) {
  const startsArr = pl?.starts || [];
  const maxIdx = Math.max(0, startsArr.length - 1);
  const idx = Math.max(0, Math.min(maxIdx, Number.isInteger(activeSceneIndex) ? activeSceneIndex : 0));
  const scStart = startsArr[idx] || 0;
  const scDur = Math.max(0.5, pl?.proj?.SCENES?.[idx]?.dur || 4);
  return Math.max(0, Math.min(pl?.dur || scStart + scDur, scStart + Math.min(scDur * 0.45, Math.max(0.2, scDur - 0.1))));
}

/* ---- Stage: canvas player + transport + multi-track timeline ---- */
function Stage({ d, editorSnapshot, setEditorSnapshot, openScene, safe = false, cursorsOn = true, agentActivity = null, focusedAgent = null, onToggleFocusAgent, onPlayingChange, stageZoom = 100, timelineZoomPct = 100, onFitTimeline }) {
  const s = useS();
  const stageRef = useRef(null), timeTextRef = useRef(null), playheadBadgeRef = useRef(null);
  const cref = useRef(null), wref = useRef(null), pRef = useRef(null), wasPlaying = useRef(false);
  const tRef = useRef(0), curIdxRef = useRef(0), totalDurRef = useRef(15);
  const openSceneRef = useRef(openScene); openSceneRef.current = openScene;
  const [ready, setReady] = useState(false);
  const [perr, setPerr] = useState('');
  const [playing, setPlaying] = useState(false);
  useEffect(() => { onPlayingChange?.(playing); }, [playing]);
  const [curIdx, setCurIdx] = useState(0);
  const [dims, setDims] = useState(DIMS[s.format] || DIMS.youtube);
  const [volume, setVolume] = useState(100);
  const [missingMedia, setMissingMedia] = useState([]);
  const [livePreviewMotion, setLivePreviewMotion] = useState(() => {
    try { return localStorage.getItem('motion-agent:live-preview-motion') === '1'; }
    catch { return false; }
  });
  const livePreviewMotionRef = useRef(livePreviewMotion);
  livePreviewMotionRef.current = livePreviewMotion;
  const toggleLivePreviewMotion = useCallback(() => {
    setLivePreviewMotion(prev => {
      const next = !prev;
      try { localStorage.setItem('motion-agent:live-preview-motion', next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);
  const [timelineHeight, setTimelineHeight] = useState(() => {
    try {
      const v = Number(localStorage.getItem('motion-agent:studio-scene-timeline-h'));
      return Number.isFinite(v) && v >= 112 && v <= 260 ? v : 136;
    } catch { return 136; }
  });
  const persistTimelineHeight = h => {
    try { localStorage.setItem('motion-agent:studio-scene-timeline-h', String(h)); } catch {}
  };
  const beginTimelineResize = event => {
    event.preventDefault();
    const startY = event.clientY;
    const startH = timelineHeight;
    let latestH = startH;
    const maxH = typeof window !== 'undefined' ? Math.max(160, Math.min(260, Math.round(window.innerHeight * 0.42))) : 260;
    const move = next => {
      const delta = startY - next.clientY;
      latestH = Math.max(112, Math.min(maxH, startH + delta));
      setTimelineHeight(latestH);
    };
    const finish = () => {
      persistTimelineHeight(latestH);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish, { once: true });
    window.addEventListener('pointercancel', finish, { once: true });
  };
  const { hasCode, isAwaitingStoryApproval } = resolveStageCodeState(s, d);
  const vert = dims.aspect !== '16/9';
  const liveCodeOn = s.liveCodeEnabled !== false;
  const hasLiveCode = Boolean(liveCodeOn && s.liveCodePreview?.code);
  const shouldMountCanvas = shouldRenderLiveCodeCanvas({ hasCode, busy: s.busy, liveCodeEnabled: liveCodeOn });

  const starts = () => pRef.current?.starts || [];
  const sceneOf = tt => { const a = starts(); let k = 0; for (let i = 0; i < a.length; i++) if (a[i] <= tt + .05) k = i; return k; };

  const syncPlayheadDom = useCallback(nextT => {
    tRef.current = nextT;
    const dur = pRef.current?.dur || totalDurRef.current || 15;
    const pct = Math.max(0, Math.min(100, dur ? (nextT / dur) * 100 : 0));
    if (stageRef.current) stageRef.current.style.setProperty('--playhead-pct', `${pct}%`);
    if (timeTextRef.current) timeTextRef.current.textContent = fmtMS(nextT);
    if (playheadBadgeRef.current) {
      const mm = Math.floor(nextT / 60);
      const ss = String(Math.floor(nextT % 60)).padStart(2, '0');
      playheadBadgeRef.current.textContent = `${mm}:${ss}`;
      playheadBadgeRef.current.style.transform = `translateX(${pct < 3 ? '0' : pct > 97 ? '-100%' : '-50%'})`;
    }
    const nextIdx = sceneOf(nextT);
    if (nextIdx !== curIdxRef.current) {
      curIdxRef.current = nextIdx;
      setCurIdx(nextIdx);
    }
  }, []);

  useEffect(() => {
    setDims(DIMS[s.format] || DIMS.youtube);
    if (!s.id || !shouldMountCanvas) { setReady(false); setPerr(''); syncPlayheadDom(0); return; }
    let dead = false;
    (async () => {
      for (let i = 0; i < 60 && !window.MotionRuntime && !dead; i++) await new Promise(r => setTimeout(r, 100));
      if (dead || !window.MotionRuntime || !cref.current) return;
      const dd = DIMS[s.format] || DIMS.youtube;
      const vTag = `${s.meta?.versions || 0}_${(s.meta?.lastChange || '').replace(/\W/g, '')}_${(s.meta?.validation?.at || '').replace(/\D/g, '') || Date.now()}`;
      const inlineCode = hasLiveCode ? s.liveCodePreview?.code : undefined;
      const pl = new MotionRuntime.Player({
        canvas: cref.current,
        ...(inlineCode ? { code: inlineCode } : { codeUrl: `/projects/${s.id}/project.js?v=${vTag}` }),
        timelineUrl: `/projects/${s.id}/timeline.json?v=${vTag}`,
        assetBase: `/projects/${s.id}`,
        fontsBase: '/assets/fonts',
        width: dd.w,
        height: dd.h,
        volume: volume / 100,
        mute: { music: s.mute.music, vo: s.mute.vo, sfx: !!s.mute.sfx },
      });
      try { await pl.init(); }
      catch (e) {
        if (!dead) {
          if (s.busy || e.message?.includes('404')) {
            setReady(false);
            return;
          }
          const cleanErr = formatStudioError(e.message);
          if (cleanErr) setPerr(cleanErr);
          else setReady(false);
        }
        return;
      }
      if (dead) { pl.unloadPlayer?.(); return; }
      pRef.current = pl;
      const initT = inlineCode && Number.isInteger(s.liveCodePreview?.activeSceneIndex)
        ? pickLiveStaticTime(pl, s.liveCodePreview.activeSceneIndex)
        : Math.min(1, pl.dur / 3);
      pl.t = initT;
      try { await pl.drawFrame(initT); } catch { }
      setMissingMedia(Array.isArray(pl.studio?.missingMedia) ? pl.studio.missingMedia : []);
      syncPlayheadDom(inlineCode ? initT : 0); setReady(true); setPerr('');
      let lastUiTick = 0;
      pl.on((tt, ended) => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (ended || !pl.playing || now - lastUiTick >= 33) {
          lastUiTick = now;
          syncPlayheadDom(tt);
        }
        if (ended) setPlaying(false);
      });
    })();
    return () => { dead = true; try { pRef.current?.pause?.(); pRef.current?.unloadPlayer?.(); } catch { } pRef.current = null; setMissingMedia([]); setReady(false); setPlaying(false); };
  }, [s.id, s.format, shouldMountCanvas, hasLiveCode, s.meta?.versions, s.meta?.lastChange, s.meta?.editorRevision, s.meta?.validation?.at, d?.storyboardHash]);

  useEffect(() => {
    const pl = pRef.current;
    const live = s.liveCodePreview;
    if (!liveCodeOn || !pl || !ready || !live?.code) return;
    const motion = livePreviewMotionRef.current;
    const skipDraw = typeof document !== 'undefined' && document.hidden;
    const opts = motion
      ? { skipDraw }
      : { staticSceneIndex: live.activeSceneIndex, skipDraw };
    pl.hotUpdateCode(live.code, opts).then(ok => {
      if (ok && !livePreviewMotionRef.current && !pl.playing && pRef.current === pl) {
        syncPlayheadDom(pl.t);
      }
    }).catch(() => {});
  }, [liveCodeOn, ready, s.liveCodePreview?.liveRevision, syncPlayheadDom]);

  const timelineVoCount = d?.timeline?.vo?.length || s.meta?.timeline?.vo?.length || 0;
  useEffect(() => {
    const pl = pRef.current;
    if (!pl || !ready || !timelineVoCount) return;
    pl.refreshAudio?.().catch(() => {});
  }, [ready, timelineVoCount, s.meta?.audioReview?.at]);

  useEffect(() => {
    const pl = pRef.current;
    const live = s.liveCodePreview;
    if (!liveCodeOn || !pl || !ready || !s.busy || !live?.code || playing) return;
    if (!livePreviewMotion) {
      const onVis = () => {
        const curPl = pRef.current;
        if (!curPl || curPl.playing || document.hidden) return;
        const targetT = pickLiveStaticTime(curPl, live.activeSceneIndex);
        curPl.t = targetT;
        curPl.previewAt(targetT).catch(() => {});
        syncPlayheadDom(targetT);
      };
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }
    let raf = 0;
    let lastDraw = 0;
    let inFlight = false;
    let stopped = false;
    const startWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = now => {
      if (stopped) return;
      const curPl = pRef.current;
      if (!curPl || curPl.playing) return;
      if (!document.hidden && !inFlight && now - lastDraw >= 250) {
        lastDraw = now;
        const maxIdx = Math.max(0, (curPl.starts?.length || 1) - 1);
        const idx = Math.max(0, Math.min(maxIdx, Number.isInteger(live.activeSceneIndex) ? live.activeSceneIndex : 0));
        const scStart = curPl.starts?.[idx] || 0;
        const scDur = Math.max(1.2, curPl.proj?.SCENES?.[idx]?.dur || 4);
        const elapsed = ((now - startWall) / 1000) % scDur;
        const nextT = scStart + elapsed;
        curPl.t = nextT;
        inFlight = true;
        curPl.previewAt(nextT).catch(() => {}).finally(() => { inFlight = false; });
        syncPlayheadDom(nextT);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { stopped = true; cancelAnimationFrame(raf); };
  }, [ready, s.busy, hasLiveCode, s.liveCodePreview?.activeSceneIndex, playing, livePreviewMotion, syncPlayheadDom]);

  const toggle = async () => {
    const p = pRef.current; if (!p) return;
    if (p.playing) { p.pause(); setPlaying(false); }
    else {
      setPlaying(true);
      try { await p.play(); }
      catch (e) { setPlaying(false); setPerr(formatStudioError(e?.message || 'Không thể phát âm thanh')); }
    }
  };
  const seekTo = useCallback(nextT => {
    const p = pRef.current; if (!p) return;
    const clamped = Math.max(0, Math.min(p.dur || 0, nextT));
    syncPlayheadDom(clamped);
    if (p.playing) {
      p.seek(clamped).catch(e => setPerr(formatStudioError(e.message)));
    } else {
      p.t = clamped;
      p.previewAt(clamped).catch(e => setPerr(formatStudioError(e.message)));
    }
  }, [syncPlayheadDom]);
  const handlePickScene = useCallback(n => openSceneRef.current?.(n), []);
  const gotoScene = n => {
    const p = pRef.current, a = starts(); if (!p || !a.length) return;
    const i = Math.max(0, Math.min(a.length - 1, n));
    seekTo(a[i]);
  };
  const sceneStep = dir => {
    const cur = sceneOf(pRef.current?.t ?? tRef.current), a = starts();
    if (!a.length) return;
    if (dir < 0) gotoScene((pRef.current?.t || 0) - a[cur] > 1 ? cur : cur - 1);
    else gotoScene(cur + 1);
  };
  useEffect(() => {
    const onKey = e => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      const p = pRef.current;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.code === 'ArrowLeft' && p) { e.preventDefault(); seekTo(p.t - 1); }
      else if (e.code === 'ArrowRight' && p) { e.preventDefault(); seekTo(p.t + 1); }
      else if (e.code === 'ArrowUp') { e.preventDefault(); sceneStep(-1); }
      else if (e.code === 'ArrowDown') { e.preventDefault(); sceneStep(1); }
      else if (e.code === 'KeyF' && wref.current) { e.preventDefault(); document.fullscreenElement ? document.exitFullscreen() : wref.current.requestFullscreen?.(); }
    };
    const onPausePreview = () => {
      const p = pRef.current;
      if (p?.playing) {
        p.pause();
        setPlaying(false);
      }
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('motion:pause-preview', onPausePreview);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('motion:pause-preview', onPausePreview);
    };
  }, [s.id, s.format, hasCode]);

  useEffect(() => {
    if (!s.jump || !ready) return;
    gotoScene((s.jump.n || 1) - 1);
    setS({ jump: null });
  }, [s.jump?.seq, ready]);

  const seekInput = e => seekTo(e.target.value / 100);
  const seekDown = () => { const p = pRef.current; wasPlaying.current = !!p?.playing; if (wasPlaying.current) { p.pause(); setPlaying(false); } };
  const seekChange = () => { if (wasPlaying.current) toggle(); wasPlaying.current = false; };

  const toggleMute = async key => {
    const m = key === 'all'
      ? (() => {
        const nextMuted = !(s.mute.music && s.mute.vo);
        return { ...s.mute, music: nextMuted, vo: nextMuted, sfx: nextMuted };
      })()
      : { ...s.mute, [key]: !s.mute[key] };
    setS({ mute: m });
    const p = pRef.current;
    if (p) { p.mute = m; if (p.playing) await p.seek(p.t); }
  };
  const handleVolumeChange = async e => {
    const nextVol = Math.max(0, Math.min(100, Number(e.target.value) || 0));
    setVolume(nextVol);
    const p = pRef.current;
    if (p) p.setVolume?.(nextVol / 100);
    if (nextVol > 0 && s.mute.music && s.mute.vo) {
      const m = { ...s.mute, music: false, vo: false, sfx: false };
      setS({ mute: m });
      if (p) { p.mute = m; if (p.playing) await p.seek(p.t); }
    }
  };

  const totalDur = pRef.current?.dur || d?.timeline?.duration || s.meta?.duration || s.duration || 15;
  totalDurRef.current = totalDur;
  const fps = pRef.current?.fps || d?.timeline?.fps || 30;
  const totalFrames = Math.round(totalDur * fps);
  const playerStarts = ready ? pRef.current?.starts : null;
  const activeStarts = useMemo(
    () => playerStarts || d?.timeline?.scenes?.map(sc => sc.start) || [0],
    [playerStarts, d?.timeline?.scenes]
  );
  const sceneNames = useMemo(
    () => (d?.storyboard?.scenes || []).map(x => x.name || ''),
    [d?.storyboard?.scenes]
  );
  const critiqueProblems = s.meta?.critique?.problems || EMPTY_ARR;
  const critiqueFiles = s.meta?.critique?.files || EMPTY_ARR;
  const timelineVo = d?.timeline?.vo || EMPTY_ARR;
  const sceneLayers = editorSnapshot?.scenes?.[curIdx]?.elements || EMPTY_ARR;

  const handleApproveStory = async () => {
    try {
      const resumeFrom = Array.isArray(d?.storyboard?.scenes) && d.storyboard.scenes.length > 0 ? 'tts' : 'storyboard';
      await api.resume(s.id, resumeFrom, buildTtsSelectionPayload());
      setS(prev => ({ ...prev, busy: true, meta: { ...(prev.meta || {}), awaiting: null, status: 'running' } }));
    } catch (e) {
      setPerr('Không thể bắt đầu dựng: ' + e.message);
    }
  };

  const hasStoryData = !!(d?.storyboard || d?.creativeBrief || d?.narrative || isAwaitingStoryApproval);
  const isStoryApproval = !hasCode && hasStoryData && !s.busy;

  const previewTargeted = Boolean(cursorsOn && agentActivity?.activeTargets?.some(t => t.target === 'preview'));
  const useTopPresenceStrip = dims.aspect !== '9/16';
  const activeBuildNotice = (s.buildNotice && s.buildNotice.projectId === s.id && !s.busy && hasCode && !isStoryApproval)
    ? s.buildNotice
    : null;
  const handleNoticePlay = () => {
    dismissBuildNotice();
    if (!ready) return;
    const p = pRef.current;
    if (p && p.dur && p.t >= p.dur - 0.15) seekTo(0);
    if (!playing) toggle();
  };
  const handleNoticeExport = () => {
    dismissBuildNotice();
    window.dispatchEvent(new CustomEvent('motion:trigger-render', { detail: { mode: 'gpu' } }));
  };

  return (<div ref={stageRef} className={'stage' + (isStoryApproval ? ' stage-story-approval' : '')} style={{ '--studio-timeline-height': `${timelineHeight}px` }}>
    {activeBuildNotice ? (
      <div className={'pd-build-done-banner' + (activeBuildNotice.hasWarn ? ' is-warn' : '')} role="status" aria-live="polite">
        <div className="pd-build-done-main">
          <span className={'pd-build-done-icon' + (activeBuildNotice.hasWarn ? ' is-warn' : '')} aria-hidden="true">
            <IconCheck size={13} />
          </span>
          <div className="pd-build-done-copy">
            <div className="pd-build-done-top">
              <strong>{activeBuildNotice.title}</strong>
              {activeBuildNotice.summary ? <span className="pd-build-done-meta num">{activeBuildNotice.summary}</span> : null}
            </div>
            <span className="pd-build-done-sub">{activeBuildNotice.detail}</span>
          </div>
        </div>
        <div className="pd-build-done-actions">
          {ready ? (
            <button type="button" className="pd-build-done-btn" onClick={handleNoticePlay}>
              <IconPlay size={11} filled />
              <span>Xem trước</span>
            </button>
          ) : null}
          {!s.hasVideo ? (
            <button type="button" className="pd-build-done-btn is-primary" onClick={handleNoticeExport}>
              <IconFilm size={12} />
              <span>Xuất MP4</span>
            </button>
          ) : null}
          <button type="button" className="pd-build-done-close" onClick={dismissBuildNotice} title="Đóng thông báo" aria-label="Đóng thông báo">
            <IconClose size={13} />
          </button>
        </div>
      </div>
    ) : null}
    {cursorsOn && !isStoryApproval && useTopPresenceStrip ? (
      <AgentPresenceBar layout="row" activity={agentActivity} focusedAgent={focusedAgent} onToggleFocus={onToggleFocusAgent} />
    ) : null}
    <div className={'studio-stage-checker' + (isStoryApproval ? ' has-story-approval' : '')}>
      {cursorsOn && !isStoryApproval && !useTopPresenceStrip ? (
        <AgentPresenceBar layout="rail" activity={agentActivity} focusedAgent={focusedAgent} onToggleFocus={onToggleFocusAgent} />
      ) : null}
      <div
        data-cursor-target="preview"
        className={'stage-wrap' + (!s.id ? ' stage-wrap-idle' : '') + (s.id && !hasCode ? ' stage-wrap-waiting' : '') + (dims.aspect !== '16/9' ? ' vert' : '') + (dims.aspect === '9/16' ? ' portrait' : '') + (isStoryApproval ? ' is-story-approval' : '') + (previewTargeted ? ' is-ai-target' : '')}
        style={{
          '--stage-aspect': dims.aspect,
          ...(stageZoom !== 100 ? { transform: `scale(${stageZoom / 100})`, transformOrigin: 'center center' } : {}),
        }}
        ref={wref}
      >
        {shouldMountCanvas ? <canvas ref={cref} width={dims.w} height={dims.h} /> : null}
        {safe && ((shouldMountCanvas && ready) || !s.id) ? (
          <>
            {shouldMountCanvas && ready && vert ? (<><div className="safe-t" /><div className="safe-b" /></>) : null}
            <div className="pd-safe-zone-guide" aria-hidden="true">
              <span className="num">SAFE ZONE · {dims.aspect === '9/16' ? '9:16' : dims.aspect === '1/1' ? '1:1' : '16:9'}</span>
            </div>
          </>
        ) : null}
        {shouldMountCanvas && ready && s.busy ? (
          <div className={'studio-canvas-busy-pill' + (hasLiveCode ? ' is-live-coding-pill' : '')}>
            <span className="busy-pill-hopper"><AgentMascot id="blip" size={18} /></span>
            {hasLiveCode ? (
              <>
                <span>
                  {dims.aspect === '9/16'
                    ? `LIVE CODE · ${String((s.liveCodePreview.activeSceneIndex || 0) + 1).padStart(2, '0')}/${String(s.liveCodePreview.totalScenes || activeStarts.length || 1).padStart(2, '0')}`
                    : `LIVE CODE · Cảnh ${String((s.liveCodePreview.activeSceneIndex || 0) + 1).padStart(2, '0')}/${String(s.liveCodePreview.totalScenes || activeStarts.length || 1).padStart(2, '0')} · ${livePreviewMotion ? 'Xem động' : 'Khung tĩnh nhẹ máy'}`}
                </span>
                <button
                  type="button"
                  className={'live-preview-mode-btn' + (livePreviewMotion ? ' is-motion' : '')}
                  onClick={toggleLivePreviewMotion}
                  aria-pressed={livePreviewMotion}
                  title={livePreviewMotion ? 'Đang xem động (~4fps) — bấm để chuyển về khung tĩnh nhẹ máy' : 'Đang ở chế độ khung tĩnh nhẹ máy — bấm để bật xem trước chuyển động (~4fps)'}
                >
                  {livePreviewMotion ? 'Tắt động' : 'Xem động'}
                </button>
              </>
            ) : (
              <span>{`${s.live || 'Đội ngũ AI đang hoàn thiện video'} · Sẽ mất vài phút, hãy kiên nhẫn chờ đợi`}</span>
            )}
          </div>
        ) : null}
        {s.busy && (!ready || !shouldMountCanvas) ? (
          <StudioGeneratingCanvas s={s} d={d} dims={dims} />
        ) : !hasCode && hasStoryData ? (
          <StoryDashboardCanvas s={s} d={d} dims={dims} onApprove={handleApproveStory} />
        ) : !shouldMountCanvas || (!ready && !perr) ? (
          <div className="studio-idle-canvas">
            <div className="studio-idle-center">
              <div className="studio-idle-logo-pill">
                <i className="pd-idle-badge-dot" aria-hidden="true" />
                <span>Delyai Studio</span>
              </div>
              <h2>AI Video &amp;<br />Motion Design</h2>
              <div className="studio-idle-accent-line" />
              <p>{s.uiLang === 'en' ? 'Create pro motion videos with AI, Code & Animation' : 'Tạo video chuyên nghiệp bằng AI, Code và Motion'}</p>
            </div>
          </div>
        ) : null}
        {shouldMountCanvas && !ready && !perr && !s.busy ? <div className="ph">Đang nạp player…</div> : null}
        {ready && !playing ? <button className="big" onClick={toggle} aria-label="Phát"><span><IconPlay size={22} filled /></span></button> : null}
        {!s.busy && perr ? (
          <div className="ph err">
            <p>{perr}</p>
            <button type="button" className="chip" onClick={() => reload(s.id)}>Thử nạp lại</button>
          </div>
        ) : null}
      </div>
    </div>

    {missingMedia.length ? (
      <div className="warnbox" role="status">
        {`Không nạp được ${missingMedia.length} tư liệu (${missingMedia.slice(0, 3).map(m => m.file).join(', ')}${missingMedia.length > 3 ? '...' : ''}); khung hình đang dùng thẻ thay thế.`}
      </div>
    ) : null}

    <div className="ctrl" data-cursor-target="transport">
      <span className="time mono num">
        <strong ref={timeTextRef}>{fmtMS(tRef.current)}</strong> / {fmtMS(totalDur)} <small>({totalFrames}f)</small>
      </span>
      <div className="studio-transport-center">
        <button type="button" className="studio-tbtn" onClick={() => seekTo(0)} disabled={!ready} title="Về đầu video" aria-label="Về đầu video"><IconSkipStart size={15} /></button>
        <button type="button" className="studio-tbtn" onClick={() => sceneStep(-1)} disabled={!ready} title="Cảnh trước" aria-label="Cảnh trước"><IconStepBack size={15} /></button>
        <button type="button" className="pplay" onClick={toggle} disabled={!ready} aria-label={playing ? 'Tạm dừng' : 'Phát'}>
          {playing ? <IconPause size={16} /> : <IconPlay size={16} filled />}
        </button>
        <button type="button" className="studio-tbtn" onClick={() => sceneStep(1)} disabled={!ready} title="Cảnh sau" aria-label="Cảnh sau"><IconStepForward size={15} /></button>
        <button type="button" className="studio-tbtn" onClick={() => seekTo(totalDur)} disabled={!ready} title="Tới cuối video" aria-label="Tới cuối video"><IconSkipEnd size={15} /></button>
      </div>
      <div className="studio-transport-right">
        <div className="studio-vol-wrap" title="Âm lượng">
          <button type="button" className="studio-tbtn" onClick={() => toggleMute('all')} title={s.mute.music && s.mute.vo ? 'Bật âm thanh' : 'Tắt tiếng'} aria-label="Bật/tắt âm thanh">
            <IconVolume size={15} muted={(s.mute.music && s.mute.vo) || volume === 0} />
          </button>
          <input type="range" min="0" max="100" value={(s.mute.music && s.mute.vo) ? 0 : volume} onChange={handleVolumeChange} aria-label="Âm lượng" />
        </div>
        <button type="button" className="studio-tbtn" title="Toàn màn hình" aria-label="Toàn màn hình" onClick={() => {
          const el = document.querySelector('.stage-wrap');
          if (!el) return;
          document.fullscreenElement ? document.exitFullscreen?.() : el.requestFullscreen?.();
        }}><IconMaximize size={15} /></button>
      </div>
    </div>

    {s.aud !== 'client' && !isStoryApproval ? (
      <div
        className="studio-stage-vsplitter"
        role="separator"
        aria-label="Đổi chiều cao khung Preview"
        aria-orientation="horizontal"
        aria-valuemin={112}
        aria-valuemax={260}
        aria-valuenow={Math.round(timelineHeight)}
        tabIndex={0}
        title="Kéo lên/xuống để điều chỉnh chiều cao Timeline"
        onPointerDown={beginTimelineResize}
        onKeyDown={e => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const maxH = typeof window !== 'undefined' ? Math.max(160, Math.min(260, Math.round(window.innerHeight * 0.42))) : 260;
          const nextH = Math.max(112, Math.min(maxH, timelineHeight + (e.key === 'ArrowUp' ? 16 : -16)));
          setTimelineHeight(nextH);
          persistTimelineHeight(nextH);
        }}
      />
    ) : null}

    {s.aud !== 'client' ? (
      <SceneStrip
        starts={activeStarts}
        total={totalDur}
        current={curIdx}
        timeRef={tRef}
        playheadBadgeRef={playheadBadgeRef}
        fps={fps}
        zoomPct={timelineZoomPct}
        onFitTimeline={onFitTimeline}
        problems={critiqueProblems}
        names={sceneNames}
        voice={timelineVo}
        audioPlan={d?.timeline?.audioPlan || null}
        editorSnapshot={editorSnapshot}
        setEditorSnapshot={setEditorSnapshot}
        id={s.id}
        ready={ready}
        activeTargets={cursorsOn ? (agentActivity?.activeTargets || EMPTY_ARR) : EMPTY_ARR}
        onPick={handlePickScene}
        onSeek={seekTo}
      />
    ) : null}
  </div>);
}

function cleanSceneLabel(raw, idx) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^(?:scene|cảnh|s)\s*\d+\s*[-_:.·\s]*/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return `Cảnh ${idx + 1}`;
  return `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`;
}

/* ---- Single-Track Scene Timeline Editor View ---- */
const SceneStrip = memo(function SceneStrip({
  starts, total, current, timeRef, playheadBadgeRef, fps = 30, zoomPct = 100, onFitTimeline, problems, names,
  voice = [], audioPlan, editorSnapshot, setEditorSnapshot, id, ready, activeTargets = EMPTY_ARR, onPick, onSeek
}) {
  const s = useShallowSelector(st => ({
    liveCodePreview: st.liveCodePreview,
    timelineBpm: st.timeline?.bpm || 0,
    targetScene: st.targetScene,
    uiLang: st.uiLang,
  }));
  const [histBusy, setHistBusy] = useState(false);

  const activeTargetSet = useMemo(
    () => new Set((activeTargets || []).map(t => t?.target).filter(Boolean)),
    [activeTargets],
  );
  const isTrackAiTargeted = useMemo(
    () => (activeTargets || []).some(t => {
      const target = String(t?.target || '');
      return target.startsWith('track-') || target.startsWith('scene:');
    }),
    [activeTargets],
  );

  const a = starts?.length ? starts : [0];
  const tickEvery = total <= 16 ? 4 : total <= 32 ? 4 : total <= 64 ? 8 : 15;
  const ticks = Array.from({ length: Math.floor(total / tickEvery) + 1 }, (_, i) => i * tickEvery);
  const fmtTick = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const initTime = timeRef?.current || 0;
  const initPct = Math.max(0, Math.min(100, total ? initTime / total * 100 : 0));

  const doHistory = async dir => {
    if (!id || !editorSnapshot || histBusy) return;
    setHistBusy(true);
    try {
      const res = await api.editorHistory(id, { expectedRevision: editorSnapshot.revision, mutationId: crypto.randomUUID(), direction: dir });
      setEditorSnapshot?.(res);
      setS({ toast: dir === 'undo' ? 'Đã hoàn tác.' : 'Đã làm lại.' });
    } catch (e) { setS({ toast: e.message || 'Không thể cập nhật lịch sử.' }); }
    finally { setHistBusy(false); }
  };

  const handleRulerClick = event => {
    if (!ready) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const next = Math.round((ratio * total) * 2) / 2;
    onSeek?.(next);
  };

  const focusChatComposer = () => {
    const input = typeof document !== 'undefined' ? document.getElementById('msg') : null;
    if (input) {
      input.focus();
      input.scrollIntoView?.({ block: 'nearest' });
    }
  };

  const livePreview = s.liveCodePreview;
  const selectedSceneIndex = (id && Number.isInteger(s.targetScene?.index) && s.targetScene.index >= 0 && s.targetScene.index < a.length)
    ? s.targetScene.index
    : -1;
  const selectedSceneTitle = selectedSceneIndex >= 0
    ? cleanSceneLabel(names[selectedSceneIndex] || s.targetScene?.name, selectedSceneIndex)
    : '';

  const sceneClips = a.map((st, i) => {
    const dur = Math.max(0.4, (i + 1 < a.length ? a[i + 1] : total) - st);
    const n = (problems || []).filter(p => (+p.scene) - 1 === i).length;
    const fr = Math.round(dur * fps);
    const isSceneReady = Boolean(livePreview?.readyScenes?.includes(i));
    const isSceneCoding = Boolean(livePreview?.codingScenes?.includes(i));
    const isScenePending = Boolean(livePreview && !isSceneReady && !isSceneCoding);
    const isSceneTarget = activeTargetSet.has(`scene:${i}`);
    const isEditTarget = selectedSceneIndex === i;
    const numStr = String(i + 1).padStart(2, '0');
    const shortTitle = cleanSceneLabel(names[i], i);
    const fullTitle = `${numStr} · ${shortTitle}`;
    return (
      <button
        type="button"
        key={i}
        data-scene-idx={i}
        aria-pressed={isEditTarget}
        className={
          'strip-cell pd-scene-card'
          + (n ? ' flagged' : '')
          + (current === i ? ' cur' : '')
          + (isEditTarget ? ' is-edit-target' : '')
          + (isSceneReady ? ' is-live-ready' : '')
          + (isSceneCoding ? ' is-live-coding' : '')
          + (isScenePending ? ' is-live-pending' : '')
          + (isSceneTarget ? ' is-ai-target' : '')
        }
        style={{ flex: `${dur} 1 0%` }}
        onClick={e => { e.stopPropagation(); if (id) onPick(i + 1); }}
        title={`${fullTitle} · ${dur.toFixed(1)}s (${fr}f) · Bấm để chọn và chat AI sửa riêng cảnh này${isSceneCoding ? ' · Đang code trực tiếp' : isSceneReady ? ' · Đã code xong' : ''}${n ? ` · ${n} lưu ý kỹ thuật` : ''}`}
      >
        <span className="pd-scene-card-top">
          <span className="pd-scene-idx num">{numStr}</span>
          <span className="strip-no">{shortTitle}</span>
          {isSceneCoding ? <span className="strip-live-tag is-coding">LIVE</span> : isSceneReady ? <span className="strip-live-tag is-ready"><IconCheck size={10} /></span> : null}
          {n ? <span className="strip-flag num">{n}</span> : null}
          {isEditTarget ? <span className="pd-scene-edit-mark" aria-hidden="true"><IconEdit size={10} /></span> : null}
        </span>
        <span className="pd-scene-card-sub">
          <span className="pd-scene-dur num">{dur.toFixed(1)}s</span>
          {isEditTarget
            ? <span className="pd-scene-state-tag">Sửa</span>
            : (current === i && ready ? <span className="pd-scene-now-dot" aria-hidden="true" /> : null)}
        </span>
      </button>
    );
  });

  const placeholderScenes = [
    { idx: 0, numStr: '01', label: s.uiLang === 'en' ? 'Opening' : 'Mở đầu', cur: true },
    { idx: 1, numStr: '02', label: s.uiLang === 'en' ? 'Main Story' : 'Nội dung chính', cur: false },
    { idx: 2, numStr: '03', label: s.uiLang === 'en' ? 'Outro' : 'Kết thúc', cur: false },
  ];

  const renderedSceneClips = (sceneClips.length > 0 && id) ? sceneClips : placeholderScenes.map(item => (
    <div
      key={`placeholder-${item.idx}`}
      data-scene-idx={item.idx}
      className={'strip-cell pd-scene-card' + (item.cur ? ' cur' : '') + (activeTargetSet.has(`scene:${item.idx}`) ? ' is-ai-target' : '')}
      style={{ flex: '1 1 0%' }}
    >
      <span className="pd-scene-card-top">
        <span className="pd-scene-idx num">{item.numStr}</span>
        <span className="strip-no">{item.label}</span>
      </span>
      <span className="pd-scene-card-sub">
        <span className="pd-scene-dur num">—</span>
      </span>
    </div>
  ));

  const bpmValue = Math.round(Number(audioPlan?.bpm || s.timelineBpm || 0) || 0);
  const statsParts = [
    `${a.length} ${s.uiLang === 'en' ? (a.length === 1 ? 'scene' : 'scenes') : 'cảnh'}`,
    total > 0 ? fmtTick(total) : '',
    voice.length ? `${voice.length} ${s.uiLang === 'en' ? 'lines' : 'thoại'}` : '',
    bpmValue ? `${bpmValue} BPM` : '',
  ].filter(Boolean);

  return (<div className="studio-timeline editorial-timeline pd-scene-timeline" role="group" aria-label={s.uiLang === 'en' ? 'Scene timeline' : 'Timeline phân cảnh'}>
    <div className="pd-tl-hdr">
      <div className="pd-tl-hdr-left">
        <strong className="editorial-timeline-heading">Timeline</strong>
        <span className="pd-tl-stats num">{statsParts.join(' · ')}</span>
      </div>
      <div className="pd-tl-hdr-right">
        <button type="button" className="pd-tl-hist-btn" disabled={!editorSnapshot?.history?.canUndo || histBusy} onClick={() => doHistory('undo')} title={s.uiLang === 'en' ? 'Undo' : 'Hoàn tác'} aria-label={s.uiLang === 'en' ? 'Undo' : 'Hoàn tác'}><IconUndo size={12} /></button>
        <button type="button" className="pd-tl-hist-btn" disabled={!editorSnapshot?.history?.canRedo || histBusy} onClick={() => doHistory('redo')} title={s.uiLang === 'en' ? 'Redo' : 'Làm lại'} aria-label={s.uiLang === 'en' ? 'Redo' : 'Làm lại'}><IconRedo size={12} /></button>
        <button type="button" className="pd-tl-fit-btn" onClick={() => onFitTimeline?.()} title={s.uiLang === 'en' ? 'Fit timeline & preview to 100%' : 'Thu gọn Timeline và khung xem trước về 100%'}>
          {s.uiLang === 'en' ? 'Fit' : 'Vừa khung'}
        </button>
      </div>
    </div>
    <div className="studio-timeline-scroll">
      <div className="studio-timeline-grid" style={{ width: `${zoomPct}%`, minWidth: '640px' }}>
        <div className="studio-timeline-ruler">
          <div className="studio-timeline-label studio-ruler-tools">
            <span className="mono num pd-tl-fps-tag">{fps} FPS</span>
          </div>
          <div className="studio-timeline-lane studio-timeline-scale" onClick={handleRulerClick}>
            {ticks.map(tick => <span key={tick} style={{ left: `${(tick / total) * 100}%` }}>{fmtTick(tick)}</span>)}
            <span
              ref={playheadBadgeRef}
              className="studio-playhead-badge num"
              style={{ left: 'var(--playhead-pct, 0%)', transform: `translateX(${initPct < 3 ? '0' : initPct > 97 ? '-100%' : '-50%'})` }}
            >
              {fmtTick(initTime)}
            </span>
          </div>
        </div>

        <div className={'studio-timeline-row studio-scene-row' + (isTrackAiTargeted ? ' is-ai-target' : '')}>
          <div className="studio-timeline-label">
            <IconFilm size={12} />
            <span className="studio-track-name">{s.uiLang === 'en' ? 'Scenes' : 'Cảnh'}</span>
          </div>
          <div className="studio-timeline-lane" data-cursor-target="track-shots" onClick={handleRulerClick}>
            {renderedSceneClips}
            <i className="studio-timeline-playhead" style={{ left: 'var(--playhead-pct, 0%)' }} aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
    <div className={'pd-tl-guide-bar' + (selectedSceneIndex >= 0 ? ' has-selection' : '')} role="note">
      <div className="pd-tl-guide-left">
        <span className={'pd-tl-guide-icon' + (selectedSceneIndex >= 0 ? ' is-active' : '')} aria-hidden="true">
          <IconEdit size={12} />
        </span>
        {selectedSceneIndex >= 0 ? (
          <span className="pd-tl-guide-text">
            <span className="pd-tl-guide-fixed">{s.uiLang === 'en' ? 'Selected ' : 'Đang chọn '}<strong>{s.uiLang === 'en' ? 'Scene' : 'Cảnh'} {String(selectedSceneIndex + 1).padStart(2, '0')}</strong></span>
            {selectedSceneTitle ? <span className="pd-tl-guide-scene" title={selectedSceneTitle}>· {selectedSceneTitle}</span> : null}
            <span className="pd-tl-guide-fixed">{s.uiLang === 'en' ? ' — message in chat to edit' : '— nhắn khung chat để AI sửa'}</span>
          </span>
        ) : (
          <span className="pd-tl-guide-text">
            {s.uiLang === 'en'
              ? 'Select a scene above, then message in chat to have AI edit that specific scene.'
              : 'Chọn một cảnh ở trên rồi nhắn trong khung chat để AI chỉnh sửa riêng cảnh đó.'}
          </span>
        )}
      </div>
      {selectedSceneIndex >= 0 ? (
        <div className="pd-tl-guide-actions">
          <button type="button" className="pd-tl-guide-btn is-accent" onClick={focusChatComposer}>
            <span>Nhắn sửa</span>
            <IconArrowRight size={11} />
          </button>
          <button
            type="button"
            className="pd-tl-guide-btn"
            onClick={() => setS({ targetScene: null })}
            aria-label="Bỏ chọn cảnh"
            title="Bỏ chọn cảnh đang sửa"
          >
            <IconClose size={11} />
            <span>Bỏ chọn</span>
          </button>
        </div>
      ) : null}
    </div>
  </div>);
});

function TechDrawer({ s, d }) {
  const m = d?.meta || s.meta || {};
  const v = m.validation, dv = m.durationDrift;
  const errs = (v?.errors || []).length + (v?.lawLeft || 0);
  const lufs = Object.values(m.audioReview?.stems || {}).map(x => x.loudness?.lufs).filter(x => x != null)[0];
  const rows = [
    ['Lời đã đo', (() => { const x = durationReadout(m); return x.got ? `${fmtSec(x.got)} / ${x.want ? fmtSec(x.want) : 'chưa rõ mục tiêu'}` : 'chưa đo'; })()],
    ['Thời lượng hình', dv?.got != null ? `${Number(dv.got).toFixed(2)} s (${dv.pct >= 0 ? '+' : ''}${(dv.pct * 100).toFixed(1)}%)` : 'chưa đo'],
    ['Lỗi còn lại', v ? `${errs}` : 'chưa kiểm tra'],
    ['Chất lượng khung hình', `${(m.critique?.problems || []).length} lưu ý`],
    ['Âm lượng lời đọc', lufs != null ? `${lufs} LUFS` : 'chưa đo'],
  ];
  return (<details className="drawer">
    <summary>Thông số video<span className="drawer-hint num">{rows.length} chỉ số</span></summary>
    <div className="drawer-grid">{rows.map(([k, val]) => <div className="drawer-row" key={k}><span>{k}</span><b className="num">{val}</b></div>)}</div>
  </details>);
}

function ClientBar({ s }) {
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState('');
  const submit = async text => {
    if (!text.trim() || sending) return;
    setSending(true);
    try { if (await send(text)) { setNote(''); setDone('Đã ghi yêu cầu của bạn vào hội thoại.'); } }
    finally { setSending(false); }
  };
  return (<div className="client-bar">
    {!note ? <>
      <button className="pink-btn" disabled={sending} onClick={() => submit('Video này đạt, cứ xuất MP4.')}>Duyệt video này</button>
      <button className="chip" disabled={sending} onClick={() => setNote('1')}>Yêu cầu sửa</button>
      <span className="client-note">Chỉ cần xem và trả lời. Mọi thông số kỹ thuật nằm ngoài màn hình này.</span>
    </> : <>
      <textarea autoFocus className="client-ask" rows={2} value={note === '1' ? '' : note}
        onChange={e => setNote(e.target.value)} placeholder="Bạn muốn sửa chỗ nào? Mô tả một câu là đủ." />
      <div className="client-askrow">
        <button className="pink-btn sm" disabled={sending || !note.trim()} onClick={() => submit(`Cần sửa video: ${note.trim()}`)}>{sending ? 'Đang gửi…' : 'Gửi yêu cầu'}</button>
        <button className="chip" onClick={() => setNote('')}>Hủy</button>
      </div>
    </>}
    {done ? <span className="client-done" role="status">{done}</span> : null}
  </div>);
}

function Settings({ s, d, size, setSize, quality, setQuality }) {
  const f = (s.formats || []).find(x => x.key === s.format);
  const dur = durationReadout(s.meta);
  return (<div className="settings">
    <div className="srow"><span>Thời lượng</span>
      <b className="num" title={durationSource(dur) + (dur.got && dur.differs ? ' · người dùng yêu cầu ' + approxSec(dur.want) : '')}>
        {dur.got ? fmtSec(dur.got) + (dur.differs ? ' · yêu cầu ' + approxSec(dur.want) : '') : approxSec((s.meta?.duration ?? s.duration) || 15)}
      </b></div>
    <div className="srow"><span>Nền tảng</span><b>{f?.label || s.format || 'YouTube 16:9'}</b></div>
    <div className="srow"><span>Ngôn ngữ</span><b>{(s.meta?.language ?? s.language) === 'en' ? 'English' : 'Tiếng Việt'}</b></div>
    <div className="srow"><span>Độ phân giải xuất</span>
      <select aria-label="Độ phân giải xuất" value={size} onChange={e => setSize(e.target.value)}>
        <option value="auto">Mặc định</option>
        <option value="720p">720p (nhanh)</option>
        <option value="1080p">1080p</option>
      </select></div>
    <div className="srow"><span>Chuyển động</span>
      <select aria-label="Chất lượng chuyển động" value={quality} onChange={e => setQuality(e.target.value)}>
        <option value="draft">Nhanh · 30 fps</option>
        <option value="smooth">Mượt · 60 fps</option>
        <option value="studio">Studio · 60 fps + motion blur (chậm hơn)</option>
      </select></div>
  </div>);
}

function ExportBar({ s, d, size, quality }) {
  const {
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
  } = useExportController({ s, d, size, quality });
  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.motionDesktop?.isDesktopApp);
  const hasCode = !!s.hasCode || !!d?.hasCode || (!!s.meta && HAS_CODE.includes(s.meta.status));
  const disabled = isDesktopApp ? (s.busy || localRendering || !s.id || !hasCode) : !s.id;
  const lawLeft = s.meta?.validation?.lawLeft || 0;
  const gate = s.renderGate;
  const dv = s.meta?.durationDrift;
  const longOver = gate?.code === 'drift' && +(dv?.pct || 0) > 0;

  const readyToRenderNotice = !s.busy && !localRendering && !s.meta?.awaiting && hasCode && !d?.hasVideo && !s.renderTxt && s.renderPct == null;
  const goRef = useRef({ go, goClientGpu });
  goRef.current = { go, goClientGpu };
  useEffect(() => {
    const onTriggerRender = (ev) => {
      const mode = ev?.detail?.mode === 'ffmpeg' ? 'ffmpeg' : 'gpu';
      if (mode === 'ffmpeg') goRef.current.go(false);
      else goRef.current.goClientGpu();
    };
    window.addEventListener('motion:trigger-render', onTriggerRender);
    return () => window.removeEventListener('motion:trigger-render', onTriggerRender);
  }, []);

  return (<div className="export desktop-export-bar">
    {readyToRenderNotice ? (
      <div className="desktop-render-ready-notice" role="status">
        {isDesktopApp
          ? <>Đã tạo xong các cảnh &amp; sẵn sàng xem trước, hãy kiểm tra Preview rồi bấm nút <b>Xuất MP4</b> bên dưới để render.</>
          : <>Đã tạo xong các cảnh &amp; sẵn sàng xem Preview trên trình duyệt. Hãy tải ứng dụng <b>Delyai Desktop</b> và đăng nhập tài khoản này để render file MP4.</>}
      </div>
    ) : null}
    {s.id ? (
      <div className="desktop-export-actions">
        <button
          className="cta desktop-gpu-export-btn"
          onClick={goClientGpu}
          disabled={disabled}
          title="Xuất MP4 nhanh trực tiếp trên máy tính của bạn"
        >
          {localRendering
            ? 'Đang xuất video trên máy…'
            : `Xuất nhanh bằng máy này (0s chờ) · ${size === 'auto' ? '1080p' : size}`}
        </button>
        <button
          className="chip desktop-ffmpeg-export-btn"
          onClick={() => go(false)}
          disabled={disabled}
          title="Xuất file MP4 trên hệ thống đám mây"
        >
          {s.busy ? 'Chờ AI xong…' : `Xuất đám mây · ${size === 'auto' ? '1920×1080' : size}`}
        </button>
        {d?.hasVideo && window.motionDesktop?.exportProjectMp4 ? (
          <button
            className="chip desktop-open-folder-btn"
            type="button"
            onClick={saveAsNative}
            title="Mở hộp thoại Save As của Windows để lưu file MP4 ra bất kỳ đâu"
          >
            Lưu MP4 ra máy…
          </button>
        ) : null}
        {d?.hasVideo ? (
          <button
            className="chip desktop-open-folder-btn"
            type="button"
            onClick={openMp4}
            title="Mở trực tiếp file video MP4 đã xuất"
          >
            ▶ Mở file MP4
          </button>
        ) : null}
        {!modalOpen && exportPhase === 'exporting' ? (
          <button
            className="chip desktop-open-folder-btn"
            type="button"
            onClick={openActiveExportModal}
            title="Mở lại cửa sổ tiến trình Export"
          >
            Tiến trình Export
          </button>
        ) : null}
        <button
          className="chip desktop-open-folder-btn"
          type="button"
          onClick={openFolder}
          title="Mở thư mục chứa file MP4 trong Windows Explorer"
        >
          Mở thư mục file
        </button>
      </div>
    ) : null}
    {lawLeft > 0 && !disabled ? (<button className="chip" onClick={() => go(true)}
         title="Video vẫn còn lỗi bố cục máy đo được. Xuất sẽ giữ nguyên lỗi đó trên MP4">
      Vẫn xuất · chấp nhận {lawLeft} lỗi bố cục</button>) : null}
    {longOver && !disabled ? (<button className="chip" onClick={() => go(true)} title={gate.msg}>
      Vẫn xuất · chấp nhận video {dv.got}s cho đơn hàng {dv.want}s (+{Math.round(dv.pct * 100)}%)</button>) : null}
    {s.renderTxt ? <div className="rtxt mono">{s.renderTxt}</div> : null}
    {s.renderPct != null && s.renderPct < 1 ? (<div className="render-progress"><div className="pbar" role="progressbar" aria-label="Tiến độ xuất video" aria-valuenow={Math.round(s.renderPct * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: (s.renderPct * 100).toFixed(0) + '%' }} /></div><span className="num">{Math.round(s.renderPct * 100)}%</span><button className="chip" type="button" onClick={cancelExport}>Dừng xuất</button></div>) : null}
    <ExportModal
      open={modalOpen}
      phase={exportPhase}
      mode={exportMode}
      s={s}
      d={d}
      size={size}
      quality={quality}
      pct={s.renderPct || 0}
      statusText={s.renderTxt || ''}
      errorText={exportError}
      result={exportResult}
      canForce={exportCanForce}
      onCancel={cancelExport}
      onForceRender={() => go(true)}
      onOpenMp4={openMp4}
      onOpenFolder={openFolder}
      onClose={() => setModalOpen(false)}
    />
  </div>);
}

function ResearchEvidence({ research, id }) {
  if (!research?.sources?.length && !research?.warnings?.length) return null;
  const media = file => `/projects/${encodeURIComponent(id)}/${String(file).split('/').map(encodeURIComponent).join('/')}`;
  const screenshot = research.assets?.find(a => a.kind === 'image');
  const recording = research.assets?.find(a => a.kind === 'video');
  return <div className="scene">
    <b>Nguồn và tư liệu đã thu thập</b>
    <p className="muted">{research.sources?.length || 0} nguồn · {research.facts?.length || 0} trích dẫn · {research.assets?.length || 0} tệp hình</p>
    <ul>{(research.sources || []).slice(0, 6).map((source, i) => <li key={source.id || i}>
      {/^https?:\/\//i.test(source.url || '') ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || source.url}</a> : source.title || 'Nguồn không có URL'}
      <small className="muted"> · {source.kind}</small>
    </li>)}</ul>
    {(research.facts || []).length ? <details><summary>Xem trích dẫn đã lưu</summary><ol>
      {research.facts.slice(0, 8).map((fact, i) => <li key={fact.id || i}>
        “{fact.sourceQuote}” {/^https?:\/\//i.test(fact.url || '') ? <a href={fact.url} target="_blank" rel="noopener noreferrer">Nguồn</a> : null}
      </li>)}
    </ol></details> : null}
    {screenshot ? <img className="sb-prev" src={media(screenshot.file)} alt={`Ảnh chụp ${screenshot.description || 'trang nguồn'}`} /> : null}
    {recording ? <p><a href={media(recording.file)} target="_blank" rel="noopener noreferrer">Xem clip quay màn hình</a></p> : null}
    {(research.warnings || []).length ? <p className="muted">Chưa đọc được: {research.warnings.slice(0, 3).join('; ')}</p> : null}
  </div>;
}

export function Storyboard({ s, d, openScene }) {
  if (!d?.storyboard) return <><ResearchEvidence research={d?.research} id={s.id} /><p className="muted">{d?.meta?.standalone ? 'Project nhập từ file, chưa có kịch bản/giọng đọc.' : 'Chưa có kịch bản.'}</p></>;
  const sb = d.storyboard, tl = d.timeline;
  let base = 0;
  return (<div className="sb">
    <ResearchEvidence research={d.research} id={s.id} />
    {d.narrative ? <div className="scene"><b>Lời kể liên tục</b><p>{d.narrative.script || 'Không lời. Câu chuyện qua hình và âm thanh.'}</p>
      <p className="muted">Câu hỏi người xem: {d.narrative.viewerQuestion} · Ý mang về: {d.narrative.takeaway}</p>
      {d.narrative.unknowns?.length ? <p>Chưa biết: {d.narrative.unknowns.join('; ')}</p> : null}</div> : null}
    {d.hasPreview ? <img className="sb-prev" src={`/projects/${s.id}/preview.jpg?v=${(s.meta?.validation?.at || '').replace(/\D/g, '')}`} alt="preview" /> : null}
    {sb.creative ? <div className="scene">
      <b>Ý tưởng · {sb.creative.genre}</b>
      <p>{sb.creative.premise || sb.thesis}</p>
      <p>{sb.creative.narrative}</p>
      <p>{sb.creative.direction || sb.design_system}</p>
      {sb.creative.ending ? <p>Kết: {sb.creative.ending}</p> : null}
    </div> : null}
    {sb.scenes.map((sc, k) => {
      const t = tl?.scenes?.[k], voBase = base; base += sc.lines?.length || 0;
      return (<div className="scene" key={k}>
        <button className="scene-h" onClick={() => openScene(k + 1)} title="Mở cảnh này trong trình phát">
          <b>Cảnh {k + 1} · {sc.name}</b>
          {t ? <span className="mono">{t.start.toFixed(2)}s → {(t.start + t.dur).toFixed(2)}s · {['free','editorial'].includes(tl.timing) ? 'timing tự do' : `${Number(t.bars).toFixed(2)} bar`}</span> : null}
        </button>
        <p>{sc.visual}</p>
        {sc.render_plan ? <p className="muted">{sc.render_plan.engines.join(' + ')} · {sc.render_plan.reason}</p> : null}
        {(tl?.shots || []).filter(shot => shot.scene === k).map(shot => <p className="muted" key={shot.id}>
          Shot {shot.id} · {shot.start.toFixed(2)}-{((shot.start + shot.dur)).toFixed(2)}s · {shot.visibleEvent} · Khung nghiệm thu: {shot.acceptanceFrame}
        </p>)}
        <ol>{(sc.lines || []).map((l, i) => { const v = tl?.vo?.[voBase + i]; return (
          <li key={i}>{l.text}{v ? <small className="mono"> t={v.t}s · {v.d}s</small> : null}</li>); })}</ol>
      </div>);
    })}
  </div>);
}

const SCENE_FN_RE = /function s(\d+)\s*\(/g;

function CodePane({ s, d }) {
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!s.id) { setCode(''); return; }
    let dead = false;
    api.projectCode(s.id).then(t => { if (!dead) setCode(t); }).catch(() => { if (!dead) setCode(''); });
    return () => { dead = true; };
  }, [s.id, s.meta]);
  const live = s.busy && s.codeLive;
  const text = live || code;
  const total = d?.timeline?.scenes?.length || 0;
  const done = live ? (() => { const seen = new Set(); for (const m of (s.codeLive || '').matchAll(SCENE_FN_RE)) seen.add(+m[1]); return seen; })() : null;
  return (<>
    {live && total > 0 ? (<div className="sinerail" aria-label="Tiến trình viết cảnh">
      {Array.from({ length: total }, (_, i) => <span key={i} className={'sinedot' + (done?.has(i + 1) ? ' ok' : '')} title={'Cảnh ' + (i + 1)}>s{i + 1}</span>)}
    </div>) : null}
    <pre className={'codepane mono' + (live ? ' live' : '')}>{text || 'Chưa có code.'}</pre>
  </>);
}

const SCENE_RE = /Cảnh (\d+)/;

function CheckLine({ text, cls, openScene }) {
  const n = (SCENE_RE.exec(text) || [])[1];
  return (<div className={cls}>{text}
    {n ? <button className="chip goto" onClick={() => openScene(+n)}>Cảnh {n}</button> : null}
  </div>);
}

export function Checks({ s, d, openScene }) {
  const meta = d?.meta || s.meta;
  const v = meta?.validation;
  const q = meta?.qa;
  const dv = meta?.durationDrift;
  const durationNotice = meta?.timingReview?.durationNotice;
  const acceptedOverrun = dv?.pct > 0 && durationNotice?.want === dv.want && Math.abs((durationNotice?.got ?? 0) - dv.got) < .05 && meta?.timingReview?.status === 'pass';
  const driftBad = dv && Math.abs(dv.pct || 0) > .15 && !acceptedOverrun;
  const errCount = (v?.errors || []).length + (v?.lawLeft || 0);
  const verdict = !v ? 'Chưa kiểm tra'
    : errCount ? `Còn ${errCount} lỗi`
    : v.ok ? 'Sẵn sàng xuất' : 'Chưa đạt kiểm tra kỹ thuật';
  return (<div className="checks">
    <div className={'verdict' + (v?.ok && !errCount ? ' ok' : errCount ? ' err' : '')}>
      <b>{verdict}</b>
      {v?.ok && !errCount ? <span>Bố cục và kỹ thuật đạt. Mỹ thuật, biên tập và âm thanh xem ở thẻ bên dưới.</span> : null}
    </div>
    <details className="tech">
      <summary>Chi tiết kỹ thuật</summary>
      <CodePane s={s} d={d} />
      {meta?.production ? <div className="qa"><div className="k">Trạng thái sản xuất</div>
        <div className="qa-row">{[['technical','Kỹ thuật'],['editorial','Biên tập'],['motion','Chuyển động'],['layout','Bố cục'],['art','Mỹ thuật'],['audio','Âm thanh'],['export','Xuất MP4'],['exportQA','Kiểm chuẩn']].map(([key,label]) => {
          const bgArtRunning = key === 'art' && meta.production[key] === 'unreviewed' && meta.reviewBackground?.status === 'running';
          return <span className="chip" key={key}>{label}: {bgArtRunning ? 'đang kiểm tra nền…' : (({pass:'đạt',fail:'lỗi',needs_review:'cần duyệt',unreviewed:'chưa đánh giá',pending:'chưa tới lượt đo',reviewed_with_issues:'còn vấn đề',reviewed_clear:'không phát hiện vấn đề',measured:'đạt chuẩn',measured_with_issues:'đã đo (có lưu ý)',not_rendered:'chưa xuất được xác minh',rendered:'đã xuất',export_failed:'xuất lỗi'})[meta.production[key]] || meta.production[key])}</span>;
        })}</div>
        {meta.production.reviewReasons?.slice(0, 3).map((reason, i) => <div className="warnbox" key={i}>{reason}</div>)}
      </div> : null}
      {meta?.pacing ? <div className={meta.pacing.ok ? 'qa' : 'warnbox'}>
        Lời thực: {meta.pacing.speech ?? '?'}s · {Math.round((meta.pacing.ratio || 0) * 100)}%
        {meta.pacing.targetRatio != null ? ` / mục tiêu ${Math.round(meta.pacing.targetRatio * 100)}%` : ''}
        {' · '}Khoảng không lời dài nhất: {meta.pacing.maxGap ?? '?'}s · Đuôi: {meta.pacing.tail ?? '?'}s
        <div className="muted">Số đo khoảng lặng; vẫn có thể có nhạc nền và hiệu ứng âm thanh.</div>
      </div> : null}
      {v?.studio ? <div className="qa"><div className="k">Thành phần đồ họa</div>
        <div className="qa-row">{(v.studio.engines || []).map(e => <span className="chip" key={e}>{e === 'three' ? 'Đồ họa 3D' : e === 'gsap' ? 'Chuyển động mượt' : e === 'd3' ? 'Biểu đồ dữ liệu' : e === 'svg' ? 'Minh họa Vector' : e === 'canvas2d' ? 'Đồ họa 2D' : e === 'html' ? 'Giao diện sản phẩm' : e}</span>)}</div>
      </div> : null}
      {meta?.error ? <div className="errbox">{meta.error}</div> : null}
      {!v ? <p className="muted">Chưa kiểm tra.</p> : (<>
        {v.ok ? <div className="okbox">Đạt kiểm tra kỹ thuật: cấu trúc và hiển thị ổn định.</div>
          : (v.errors || []).map((e, i) => <CheckLine key={i} cls="errbox" text={e} openScene={openScene} />)}
        {(v.lawLeft || 0) > 0 && v.ok ? <div className="warnbox">Còn {v.lawLeft} lỗi bố cục chưa sửa được, cổng xuất MP4 đang chặn (bạn có thể nhờ AI sửa tiếp hoặc chọn &quot;Vẫn xuất MP4&quot; khi mở hộp thoại Xuất MP4).</div> : null}
        {(v.warns || []).map((w, i) => <CheckLine key={i} cls="warnbox" text={w} openScene={openScene} />)}
      </>)}
      {dv && dv.want && dv.got ? (<div className={'dbox ' + (driftBad ? 'errbox' : acceptedOverrun ? 'warnbox' : 'okbox')}>
        <b>Thời lượng video:</b> {Number(dv.got).toFixed(2)}s / mục tiêu {dv.want}s ({dv.pct >= 0 ? '+' : ''}{(dv.pct * 100).toFixed(1)}%)
        {acceptedOverrun ? '. Video dài hơn để giữ đủ nội dung và lời đọc; có thể xuất sau khi kiểm tra.'
          : driftBad ? '. Cần kiểm tra lại nhịp thời lượng trước khi xuất.' : '. Đã đo theo nhịp dựng.'}
      </div>) : null}
      {meta?.critique ? (() => {
        const visualCriticScenes = [...new Set((meta.critique.problems || []).filter(p => p && p.severity !== 'info' && (!p.owner || p.owner === 'visual')).map(p => Number(p.scene)).filter(n => n > 0))];
        return (<div className="qa">
          <div className="k">Kiểm tra khung hình ({meta.critique.frames || 0} cảnh{meta.critique.shape ? ' · ' + meta.critique.shape : ''})</div>
          {meta.critique.drift >= .5 ? <div className="warnbox">Mốc thời gian lệch hình thực tế {meta.critique.drift}s.</div> : null}
          {meta.critique.error ? <div className="warnbox">Bỏ qua: {meta.critique.error}</div>
            : (meta.critique.problems || []).length === 0
              ? <div className="okbox">Không nhìn thấy vấn đề nào trên khung hình</div>
              : (meta.critique.problems || []).map((p, i) => (<div className="warnbox" key={i}>
                <b>Cảnh {p.scene} · {p.severity}</b>{': '}{p.problem}{p.suggestion ? <em>{': '}{p.suggestion}</em> : null}
              </div>))}
          {(meta.critique.frames || 0) > 0 && !meta.critique.error ? (<div className="criticframes">
            {(meta.critique.files || Array.from({ length: meta.critique.frames }, (_, i) => ({ file: `critic/s${i + 1}.jpg`, scene: i + 1 }))).map((f, i) => (<a key={i} href={`/projects/${s.id}/${f.file}`} target="_blank" rel="noreferrer" title={f.samples ? f.samples.map(x => `${x.role} ${x.at}s`).join(' · ') : `${f.at ?? ''}s`}>
              <img src={`/projects/${s.id}/${f.file}`} alt={`khung cảnh ${f.scene}`} /></a>))}
          </div>) : null}
          {visualCriticScenes.length > 0 ? (<div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn sm"
              disabled={s.busy}
              onClick={() => {
                setS({ targetScene: null });
                send('Sửa tất cả các cảnh có vấn đề theo kiểm tra chất lượng', { targetScene: null, ...(s.hasVideo ? { editExistingVideo: true } : {}) });
              }}
            >
              Sửa cùng lúc {visualCriticScenes.length} cảnh lỗi
            </button>
            <span className="muted">Chưa chặn xuất.</span>
          </div>) : (meta.critique.problems || []).length ? <div className="muted">Chưa chặn xuất. Nói "sửa theo chấm ảnh" trong chat nếu muốn sửa.</div> : null}
        </div>);
      })() : null}
      {meta?.reviewLoop ? <div className="qa"><div className="k">Review → sửa hình</div>
        {meta.reviewLoop.status} · {meta.reviewLoop.attempts}/2 lượt · nhận {meta.reviewLoop.accepted}
        {meta.reviewLoop.stop ? ` · dừng: ${meta.reviewLoop.stop}` : ''}
        {(meta.reviewLoop.routes || []).map((p, i) => <div className="warnbox" key={i}>{p.owner} · cảnh {p.scene}: {p.problem}</div>)}
      </div> : null}
      {meta?.audioReview ? <div className="qa"><div className="k">Stem âm thanh · {meta.audioReview.status}</div>
        <div className="muted">Đo RMS/peak và khoảng cách lời và nền trước xuất. Chất lượng nhạc và masking cần nghe kiểm tra.</div>
        {meta.audioReview.error ? <div className="warnbox">{meta.audioReview.error}</div> : null}
        {Object.entries(meta.audioReview.stems || {}).map(([name, stem]) => <div key={name}>
          <b>{name}</b> · RMS {stem.metrics?.rms?.toFixed(4)} · peak {stem.metrics?.peak?.toFixed(4)}
          {stem.loudness ? ` · ${stem.loudness.lufs} LUFS` : ' · LUFS chưa đo được'}
          <audio className="stem-player" controls preload="none" src={`/projects/${s.id}/${stem.file}`} />
        </div>)}
        {(meta.audioReview.warnings || []).map((w, i) => <div className="warnbox" key={i}>{w}</div>)}
      </div> : null}
      {q ? (<div className="qa">
        <div className="k">Kiểm tra chất lượng</div>
        {q.ok === true ? <div className="okbox">Đạt QA kỹ thuật (LUFS, khung đen, tĩnh, freeze)</div>
          : q.ok === false ? <CheckLine cls="errbox" text={'QA kỹ thuật chưa đạt: ' + (q.errors || []).join('; ')} openScene={openScene} />
          : <div className="warnbox">QA bỏ qua: {q.note || ''}</div>}
        {q.loudness ? <div className="qa-row"><span className="chip">LUFS {q.loudness.lufs}</span><span className="chip">Đỉnh {q.loudness.peak} dB</span></div> : null}
        {q.warnings && q.warnings.length ? q.warnings.map((w, i) => <CheckLine key={i} cls="warnbox" text={w} openScene={openScene} />) : null}
        {q.sheet ? <img className="sheet" src={`/projects/${s.id}/sheet.png?v=${(meta?.render?.at || '').replace(/\D/g, '')}`} alt="Bảng ảnh kiểm tra các cảnh của video" /> : null}
      </div>) : null}
      {s.log ? (<details className="vlog"><summary>Log validator</summary><pre className="mono">{s.log}</pre></details>) : null}
    </details>
  </div>);
}
