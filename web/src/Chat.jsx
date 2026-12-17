import { useEffect, useRef, useState } from 'react';
import { useS, setS, getState, send, resumeProject, setDraftFor, syncDraftSilent, openCollection, reload, chooseDesign, startNewVideoInProject, pickVoiceSelection, pickLanguageSelection, refreshVoices, activeCustomVoForState, pickBgmSelection, pickCaptionsSelection, clearCustomVo, uploadCustomVo, uploadAndSelectBgm, dismissUploadProgress, openSaveUserTemplateModal, openUserTemplateGallery, clearSelectedUserTemplate, setUserTemplateMode, openBrandKitModal, clearSelectedBrandKit, toggleBrandKitOverride } from './state.mjs';
import { useI18n } from './i18n.mjs';
import { api } from './api.mjs';
import { ACCEPT_AUDIO, ACCEPT_COMPOSER_MEDIA, MAX_PROJECT_MEDIA_BYTES, formatFileSize, inferMediaInfo, isAudioFile, probeAudioDuration, readMediaFiles, revokeMediaItem } from './media-upload.mjs';
import { MessageBubble, ActivityBlock, ThinkingBlock, SkillChips, Chip, Spinner, TOOL_LABEL, durationReadout, durationSource, fmtSec, approxSec, isStuck, StudioAnalysisPlanCard, ClaudeThinkingStream, ClaudeCodeCard, ExportedVideoCard, SessionBreakDivider } from './ui.jsx';
import { UploadStatusBar } from './UploadStatusBar.jsx';
import { ComposerPreflightBar } from './NotificationSystem.jsx';
import { IconSpark, IconStudio, IconFileText, IconPalette, IconWand, IconCheck, IconMic, IconMusic, IconCaptions, IconAspect, IconGlobe, IconFilm, IconSend, IconSliders, IconPaperclip, IconPlay, IconPause, IconPlus, IconClose, IconClock, IconArrowUp, IconTemplate, IconDuplicate, IconShield, IconRefresh, IconAlertTriangle } from './Icons.jsx';
import { AGENT_TEAM, AgentMascot, pickAgentForStageIdx } from './AgentMascots.jsx';
import { stopVoicePreview, toggleDirectAudioPreview, useVoicePreviewState } from './VoicePicker.jsx';
import { VoiceStudioTrigger, BgmStudioTrigger, VoTranscriptEditor } from './AudioStudioPicker.jsx';
import { TRACK_LABELS, MOOD_LABEL, resolveSelectedBgmUrl, stopBgmPreview, toggleBgmPreview, useBgmPreviewState } from './BgmPicker.jsx';
import { SCRIPT_GENRES } from '../../src/script-genres.mjs';
import { CAPTION_STYLES } from '../../src/caption-styles.mjs';
import { analyzeProjectTemplateCompatibility, evaluateComposerPreflight } from '../../src/compatibility.mjs';
import { STYLE_PRESET_GROUPS, findStylePreset, normalizeStylePresetValue } from './stylePresets.mjs';
import { CaptionsMenuTrigger, GenreMenuTrigger, SpecsMenuTrigger, StyleMenuTrigger } from './ComposerMenus.jsx';

const pickAllowedDuration = (nextDur) => {
  setS({ duration: nextDur });
  return true;
};

const SUGGEST = [
  '30 giây giới thiệu app học tiếng Anh cho người đi làm',
  'Video 60 giây giải thích Wi-Fi 6 cho người không rành kỹ thuật',
  'Quảng cáo 15 giây cho một quán cà phê mới mở',
];

const DURS = [15, 30, 45, 60, 90, 120];
const REEL_DURS = [15, 30];
const QUICK_DURS = [15, 30, 60, 90];
const FMT_LABEL = f => ({ youtube: '16:9', tiktok: '9:16', instagram: '1:1', square: '1:1' }[f] || f);
const LANG_LABEL = l => l === 'en' ? 'English' : 'Tiếng Việt';
const voiceDropdownValue = s => (
  (s.ttsProviderSel === 'none' || s.meta?.noTts)
    ? 'none'
    : activeCustomVoForState(s)
      ? 'custom-vo'
      : (s.ttsVoiceSel || '')
);
const applyComposerStyleSelection = (val, projectDesigns = []) => {
  if (!val) {
    chooseDesign(null, { preserveUserSelections: true });
    setS({ stylePreset: '' });
    return;
  }
  if (val === 'project:latest') {
    const latest = projectDesigns[projectDesigns.length - 1] || projectDesigns[0];
    if (latest) chooseDesign(latest.version, { preserveUserSelections: true });
    else chooseDesign(null, { preserveUserSelections: true });
    setS({ stylePreset: val });
    return;
  }
  if (val.startsWith('project:')) {
    const v = Number(val.slice('project:'.length));
    if (Number.isFinite(v)) chooseDesign(v, { preserveUserSelections: true });
    setS({ stylePreset: val });
    return;
  }
  if (val.startsWith('preset:')) {
    chooseDesign(null, { preserveUserSelections: true });
    setS({ stylePreset: val });
  }
};

const AI_ACTIONS = [
  { id: 'idea', label: 'Tạo video từ ý tưởng', icon: IconStudio, prompt: 'Tạo video giới thiệu ý tưởng: ' },
  { id: 'script', label: 'Viết kịch bản với AI', icon: IconFileText, prompt: 'Viết kịch bản video 30 giây về ' },
  { id: 'style', label: 'Gợi ý phong cách', icon: IconPalette, prompt: 'Gợi ý phong cách hình ảnh và chuyển động cho chủ đề ' },
  { id: 'optimize', label: 'Tối ưu nội dung', icon: IconWand, prompt: 'Tối ưu lời bình ngắn gọn, rõ ý cho video ' },
];

function TechReportCard({ s }) {
  const m = s.meta || {};
  if (!s.id || (!m.validation && !m.audioReview && !m.durationDrift && !m.timingReview && !s.hasPreview && !s.hasVideo)) return null;

  const v = m.validation, dv = m.durationDrift;
  const hardErrs = (v?.errors || []).length;
  const lawErrs = v?.lawLeft || 0;
  const lufs = Object.values(m.audioReview?.stems || {}).map(x => x.loudness?.lufs).filter(x => x != null)[0];
  const d = durationReadout(m);
  const problems = (m.critique?.problems || []).length;
  const prod = m.production || {};

  const statusTone = hardErrs ? 'err' : (lawErrs ? 'warn' : (v?.ok ? 'ok' : 'info'));
  const statusLabel = hardErrs ? `${hardErrs} lưu ý kỹ thuật` : (lawErrs ? `${lawErrs} lưu ý bố cục` : (v?.ok ? 'Đạt chuẩn' : 'Đang xử lý'));

  return (
    <details className="studio-tech-report">
      <summary className="studio-tech-summary">
        <div className="studio-tech-summary-left">
          <span className="studio-tech-icon"><IconSliders size={13} /></span>
          <span className="studio-tech-title-text">Kiểm tra chất lượng</span>
          <span className={'studio-tech-badge ' + statusTone}>{statusLabel}</span>
          {lufs != null ? <span className="studio-tech-meta-pill num">{lufs} LUFS</span> : null}
        </div>
        <span className="studio-tech-arrow" aria-hidden="true">▾</span>
      </summary>
      <div className="studio-tech-grid">
        <div className="studio-tech-item">
          <span className="studio-tech-label">Thời lượng thoại</span>
          <b className="num">{d.got ? `${fmtSec(d.got)} / ${d.want ? fmtSec(d.want) : 'chưa rõ'}` : 'Chưa đo'}</b>
        </div>
        <div className="studio-tech-item">
          <span className="studio-tech-label">Độ lệch hình</span>
          <b className="num">{dv?.got != null ? `${Number(dv.got).toFixed(2)}s (${dv.pct >= 0 ? '+' : ''}${(dv.pct * 100).toFixed(1)}%)` : 'Chưa đo'}</b>
        </div>
        <div className="studio-tech-item">
          <span className="studio-tech-label">Kiểm tra lỗi</span>
          <b className={'num ' + (hardErrs ? 'txt-err' : (lawErrs ? 'txt-warn' : 'txt-ok'))}>
            {v ? (hardErrs ? `${hardErrs} lỗi kỹ thuật` : (lawErrs ? `${lawErrs} lưu ý bố cục` : '0 lỗi')) : 'Chưa kiểm tra'}
          </b>
        </div>
        <div className="studio-tech-item">
          <span className="studio-tech-label">Chất lượng hình ảnh</span>
          <b className="num">{!m.critique ? (m.reviewBackground?.status === 'running' ? 'Đang chấm hình nền…' : 'Chưa đánh giá') : problems ? `${problems} lưu ý` : 'Chuẩn'}</b>
        </div>
        <div className="studio-tech-item">
          <span className="studio-tech-label">Âm lượng lời đọc</span>
          <b className="num">{lufs != null ? `${lufs} LUFS` : 'Chưa đo'}</b>
        </div>
      </div>
      {prod.technical || prod.editorial || prod.motion || prod.layout || prod.art || prod.audio ? (
        <div className="studio-tech-stages">
          <div className="studio-tech-subhead">Đánh giá từng phần:</div>
          <div className="studio-tech-chips">
            {(() => {
              const PROD_LABEL = {
                pass: 'Đạt', fail: 'Chưa đạt', needs_review: 'Cần duyệt',
                unreviewed: 'Chưa đánh giá', pending: 'Chưa tới lượt',
                reviewed_with_issues: 'Còn vấn đề', reviewed_clear: 'Ổn định',
                measured: 'Đạt chuẩn', measured_with_issues: 'Đã đo (có lưu ý)',
                rendered: 'Đã xuất', export_failed: 'Xuất lỗi', not_rendered: 'Chưa xuất',
              };
              const prodTone = st => (st === 'pass' || st === 'reviewed_clear' || st === 'measured') ? 'pass' : (st === 'fail' || st === 'export_failed') ? 'fail' : (st === 'reviewed_with_issues' || st === 'needs_review' || st === 'measured_with_issues') ? 'warn' : 'pending';
              return [['technical','Kỹ thuật'],['editorial','Biên tập'],['motion','Chuyển động'],['layout','Bố cục'],['art','Mỹ thuật'],['audio','Âm thanh']].map(([key, label]) => {
                if (!prod[key]) return null;
                const bgArtRunning = key === 'art' && prod[key] === 'unreviewed' && m.reviewBackground?.status === 'running';
                return (
                  <span className={`studio-qa-chip ${prodTone(prod[key])}`} key={key}>
                    {label}: {bgArtRunning ? 'Đang chấm hình nền…' : (PROD_LABEL[prod[key]] || prod[key])}
                  </span>
                );
              });
            })()}
          </div>
        </div>
      ) : null}
      {!s.busy && (lawErrs > 0 || problems > 0) ? (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setS({ targetScene: null });
              send('Sửa tất cả các cảnh có vấn đề theo kiểm tra chất lượng', { targetScene: null, ...(s.hasVideo ? { editExistingVideo: true } : {}) });
            }}
          >
            Sửa cùng lúc các cảnh có vấn đề
          </button>
        </div>
      ) : null}
    </details>
  );
}

function RenderReadyBanner({ s, openPreview }) {
  if (s.busy || s.meta?.awaiting || s.hasVideo) return null;
  if (!(s.hasCode || s.meta?.validation?.ok || s.meta?.status === 'ready')) return null;
  const lawLeft = s.meta?.validation?.lawLeft || 0;
  const tplCompat = analyzeProjectTemplateCompatibility({ meta: s.meta, sb: s.storyboard, tl: s.timeline });
  const trigger = (mode) => {
    openPreview();
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('motion:trigger-render', { detail: { mode } })), 60);
  };
  return (
    <div className="done-render-ready-banner" role="status">
      <div className="done-render-ready-head">
        <span className="done-render-ready-badge" aria-hidden="true"><IconCheck size={11} /></span>
        <strong>
          {lawLeft > 0
            ? `Đã dựng xong · Còn ${lawLeft} lưu ý bố cục`
            : 'Đã dựng xong toàn bộ cảnh · Sẵn sàng xuất MP4'}
        </strong>
      </div>
      <span className="done-render-ready-text">
        {lawLeft > 0
          ? 'Bạn có thể chọn một cảnh ở Timeline để AI chỉnh sửa hoặc bấm Xuất MP4 ngay.'
          : 'Xem trước Preview, chọn một cảnh trên Timeline để AI sửa riêng, hoặc bấm Xuất MP4 khi sẵn sàng.'}
      </span>
      <div className="done-render-ready-btns">
        <button
          type="button"
          className="done-action-btn primary"
          onClick={() => trigger('gpu')}
          title="Xuất MP4 nhanh trực tiếp trên máy của bạn"
        >
          <IconFilm size={12} />
          <span>Xuất MP4 (Máy này)</span>
        </button>
        <button
          type="button"
          className="done-action-btn"
          onClick={() => trigger('ffmpeg')}
          title="Xuất MP4 trên hệ thống đám mây"
        >
          <span>Xuất đám mây</span>
        </button>
        <button
          type="button"
          className="done-action-btn"
          disabled={s.busy || !tplCompat.canSave}
          onClick={() => openSaveUserTemplateModal(s.id, s.meta?.title || s.storyboard?.title || '')}
          title={!tplCompat.canSave ? tplCompat.shortReason : (tplCompat.tier === 'remix_recommended' ? tplCompat.shortReason : 'Lưu toàn bộ bố cục và chuyển động của video này làm khuôn để nhân bản nhanh')}
        >
          <IconTemplate size={12} />
          <span>{tplCompat.canSave ? 'Lưu làm khuôn' : 'Không hợp khuôn'}</span>
        </button>
      </div>
    </div>
  );
}

function resolveTelemetryMeta(s) {
  const bpm = Math.round(Number(
    s?.timeline?.audioPlan?.bpm
    || s?.meta?.customVo?.rhythm?.bpm
    || s?.customVoDraft?.rhythm?.bpm
    || s?.timeline?.bpm
    || 0,
  ) || 0);
  const durationSec = Number(s?.timeline?.duration || s?.meta?.duration || s?.duration || 0) || 0;
  return { bpm, durationSec };
}

function StudioUnifiedResultCard({ s, onRetry, onOpenPreview }) {
  if (!s.id || (!s.hasVideo && !s.hasPreview && !s.hasCode)) return null;
  const { bpm, durationSec } = resolveTelemetryMeta(s);
  const acts = s.actions || [];
  const steps = s.streamSteps || [];
  const total = acts.reduce((a, x) => a + (+x.ms || 0), 0) || steps.reduce((a, x) => a + (+x.durationSec || 0) * 1000, 0);
  const errs = acts.filter(x => x.ok === false).length;
  const failedSteps = steps.filter(st => st.status === 'error').length;
  const pendingReason = s.meta?.editBudget?.pending?.reason;
  const pendingFailed = pendingReason === 'edit_failed' || pendingReason === 'no_change';
  const errCount = Math.max(errs, failedSteps);
  const hasFailure = errCount > 0 || pendingFailed || s.meta?.status === 'error';
  const durationText = total >= 60000 
    ? `${Math.floor(total / 60000)} phút ${Math.round((total % 60000) / 1000)} giây` 
    : `${Math.max(1, Math.round(total / 1000))} giây`;
  const titleText = pendingFailed
    ? 'Chỉnh sửa chưa áp dụng (đã giữ bản cũ)'
    : errCount > 0
      ? `Hoàn tất (${errCount} bước lỗi)`
      : total >= 1000
        ? `Hoàn tất sau ${durationText}`
        : 'Đã sẵn sàng';
  const d = durationReadout(s.meta);
  const res = s.meta?.render?.width ? `${s.meta.render.width}×${s.meta.render.height}` : null;
  const tplCompat = analyzeProjectTemplateCompatibility({ meta: s.meta, sb: s.storyboard, tl: s.timeline });
  const again = () => openCollection(s.collectionId, { create: true });
  const openPreview = () => {
    setS({ tabReq: { tab: 'preview', seq: Date.now() } });
    onOpenPreview?.();
  };

  return (
    <div className="studio-unified-result-card">
      <div className="studio-result-top-line">
        <div className="studio-result-status-group">
          <span className={'studio-result-check-badge' + (hasFailure ? ' is-warn' : '')}>
            {hasFailure ? '!' : <IconCheck size={12} />}
          </span>
          <strong>{titleText}</strong>
        </div>
        <div className="studio-result-actions">
          {s.hasVideo ? (
            <a className="studio-download-mp4-btn" href={`/projects/${s.id}/out.mp4`} download={`${s.id}.mp4`}>
              <IconFilm size={12} /> Tải MP4
            </a>
          ) : null}
          {(s.hasVideo || s.hasCode) ? (
            <button type="button" className="pill sm" onClick={openPreview}>Xem trước</button>
          ) : null}
          {(s.hasVideo || s.hasCode) ? (
            <button
              type="button"
              className="pill sm"
              onClick={() => openSaveUserTemplateModal(s.id, s.meta?.title || s.storyboard?.title || '')}
              disabled={s.busy || !tplCompat.canSave}
              title={!tplCompat.canSave ? tplCompat.shortReason : (tplCompat.tier === 'remix_recommended' ? tplCompat.shortReason : 'Lưu bố cục video này làm khuôn để thay nội dung mới lần sau')}
            >
              {tplCompat.canSave ? 'Lưu làm khuôn' : 'Không hợp khuôn'}
            </button>
          ) : null}
          <button type="button" className="pill sm" onClick={again} disabled={s.busy}>Tạo bản khác</button>
        </div>
      </div>

      <div className="studio-result-meta-row">
        {d.got ? <Chip title={durationSource(d)}>{fmtSec(d.got)}</Chip> : null}
        <Chip>{FMT_LABEL(s.format)}</Chip>
        {res ? <Chip>{res}</Chip> : null}
      </div>

      <RenderReadyBanner s={s} openPreview={openPreview} />

      <TechReportCard s={s} />

      {(s.hasVideo && !(s.chat || []).some(c => c.kind === 'exported_video')) ? (
        <>
          <ExportedVideoCard m={{ videoProjectId: s.id, render: s.meta?.render }} fallbackId={s.id} />
          <SessionBreakDivider
            m={{
              text: 'Đã kết thúc video này · Sẵn sàng tạo video tiếp theo',
              collectionId: s.collectionId || s.id,
              sourceVideoId: s.id,
            }}
            s={s}
          />
        </>
      ) : null}

      {(s.streamSteps && s.streamSteps.length > 0) || s.think || s.codeLive ? (
        <ClaudeThinkingStream
          steps={s.streamSteps}
          text={s.think}
          codeLive={s.codeLive}
          streamChars={s.streamChars}
          projectId={s.id}
          bpm={bpm}
          durationSec={durationSec}
          isStreaming={false}
          actions={acts}
          onRetry={onRetry}
        />
      ) : acts.length > 0 ? (
        <details className="studio-acts-details">
          <summary className="studio-acts-summary">
            <span>Chi tiết {acts.length} bước xử lý ({durationText})</span>
            <span className="act-arrow">▾</span>
          </summary>
          <ActivityBlock actions={acts} onRetry={onRetry} />
          {s.log ? <pre className="mono act-log">{s.log}</pre> : null}
        </details>
      ) : null}
    </div>
  );
}

function ResultCard({ s, onOpenPreview }) {
  if (!s.id || (!s.hasVideo && !s.hasPreview && !s.hasCode)) return null;
  const title = s.meta?.title || (s.chat.find(m => m.role === 'user')?.text || '').slice(0, 60) || s.id;
  const res = s.meta?.render?.width ? `${s.meta.render.width}×${s.meta.render.height}` : null;
  const d = durationReadout(s.meta);
  const again = () => openCollection(s.collectionId, { create: true });
  return (<div className="result">
    <div className="rtitle">{title}</div>
    <div className="rmeta">
      {d.got ? <Chip title={durationSource(d) + (d.differs ? ' · người dùng yêu cầu ' + d.want + 's' : '')}>{fmtSec(d.got)}</Chip>
        : d.want ? <Chip title={durationSource(d)}>~{d.want}s</Chip> : null}
      {d.differs ? <Chip title="số người dùng nêu khi đặt video">yêu cầu {approxSec(d.want)}</Chip> : null}
      <Chip>{FMT_LABEL(s.format)}</Chip>
      {res ? <Chip>{res}</Chip> : null}
    </div>
    <div className="racts">
      {s.hasVideo ? <a className="pink-btn sm" href={`/projects/${s.id}/out.mp4`} download={`${s.id}.mp4`}>Tải MP4</a> : null}
      <button className="pill" onClick={() => { const el = document.getElementById('msg'); el?.focus(); }}>Chỉnh sửa</button>
      {(s.hasVideo || s.hasCode) ? <button className="pill" onClick={() => { setS({ tabReq: { tab: 'preview', seq: Date.now() } }); onOpenPreview?.(); }}>Xem trước</button> : null}
      <button className="pill" onClick={again} disabled={s.busy}>Tạo bản khác</button>
    </div>
  </div>);
}

function QaFix({ s }) {
  if (!s.meta?.qa || s.meta.qa.ok !== false || s.busy) return null;
  const fix = () => {
    const count = (s.meta.qa.errors || []).length;
    send(`Hãy xem kết quả kiểm tra hiện tại và sửa ${count || 'các'} lỗi ảnh hưởng đến video.`);
  };
  return <button className="chip qa-fix" onClick={fix}>Sửa theo QA</button>;
}

const FROM_LABEL = { storyboard: 'viết kịch bản', tts: 'đọc giọng', code: 'dựng hình', validate: 'kiểm tra chất lượng' };
function ResumeGo({ s }) {
  const [wait, setWait] = useState(false);
  if (s.busy || !s.id || (!isStuck(s.meta?.status) && !s.meta?.interrupted)) return null;
  const from = s.meta?.interrupted?.from || (isStuck(s.meta?.status) ? s.meta?.status : null);
  return <button className="chip resume" disabled={wait} aria-label="Chạy tiếp từ bước còn dở"
    title="Hệ thống tự chọn điểm nối theo dữ liệu đã có trên đĩa, không dựng lại bước đã xong"
    onClick={async () => { setWait(true); try { await resumeProject(s.id); } finally { setWait(false); } }}>
    Chạy tiếp{from ? ` từ bước ${FROM_LABEL[from] || from}` : ''}</button>;
}

function Awaiting({ q }) {
  return (<div className="await-card">
    <div className="await-h">Agent đang chờ bạn</div>
    <div className="await-q">{q}</div>
    <button className="chip" onClick={() => document.getElementById('msg')?.focus()}>Trả lời</button>
  </div>);
}

function StudioLivePipelineCard({ s, retry, tokLive }) {
  const [stopping, setStopping] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!s.busy) { setStopping(false); setElapsedSec(0); return; }
    setElapsedSec(0);
    const timer = setInterval(() => setElapsedSec(v => v + 1), 1000);
    return () => clearInterval(timer);
  }, [s.busy, s.id]);
  const stopLive = async () => {
    if (!s.id || stopping) return;
    setStopping(true);
    try { await api.cancel(s.id); }
    catch (e) { setS({ sendError: e.message }); setStopping(false); }
  };
  const acts = s.actions || [];
  const lastTool = acts.length ? acts[acts.length - 1]?.tool : '';
  const liveText = s.live || '';

  const getStageIdx = () => {
    if (liveText.includes('Render') || liveText.includes('Xuất') || liveText.includes('Hòa âm') || lastTool === 'render_video' || lastTool === 'check_project') return 3;
    if (liveText.includes('hoạt họa') || liveText.includes('chuyển động') || liveText.includes('code') || liveText.includes('lập trình') || lastTool === 'write_code') return 2;
    if (liveText.includes('giọng') || liveText.includes('lồng tiếng') || liveText.includes('nhịp') || lastTool === 'make_voice' || lastTool === 'build_timeline') return 1;
    if (liveText.includes('kịch bản') || liveText.includes('phân cảnh') || liveText.includes('sáng tạo') || lastTool === 'write_storyboard' || lastTool === 'create_brief') return 0;
    if (liveText.includes('Dựng')) return 2;
    return 0;
  };
  const activeIdx = getStageIdx();

  const stages = [
    { label: 'Kịch bản', agentId: 'sunny' },
    { label: 'Giọng đọc', agentId: 'rumble' },
    { label: 'Dựng Canvas', agentId: 'blip' },
    { label: 'Âm thanh & Xuất', agentId: 'footnote' },
  ];

  const activeAgent = pickAgentForStageIdx(activeIdx);
  const { bpm, durationSec } = resolveTelemetryMeta(s);
  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;

  return (
    <div className="msg agent live studio-live-card">
      <div className="agent-msg-top">
        <span className="agent-mascot-wrap live-pulse is-hopping"><AgentMascot id={activeAgent.id} size={22} /></span>
        <strong className="agent-name" style={{ color: activeAgent.color }}>{activeAgent.name}</strong>
        <span
          className="agent-role-pill"
          style={{ background: activeAgent.bg, color: activeAgent.color, borderColor: activeAgent.color }}
        >
          {activeAgent.role}
        </span>
        <span className="live-badge-glow num">Đang xử lý · {elapsedLabel}</span>
        {s.id ? (
          <button
            type="button"
            className="chip sm stop-inline-btn"
            disabled={stopping}
            onClick={stopLive}
          >
            {stopping ? 'Đang dừng…' : 'Dừng'}
          </button>
        ) : null}
      </div>

      {s.streamError ? (
        <div className="live-patience-notice is-warn" role="alert">
          <IconClock size={13} />
          <span>{s.streamError}</span>
        </div>
      ) : null}

      <div className="studio-live-mini-pipeline has-hoppers" role="progressbar" aria-label="Tiến trình xử lý">
        {stages.map((stg, idx) => {
          const state = idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending';
          return (
            <div key={idx} className={`mini-pipeline-step is-${state}`}>
              <span className={`mini-step-mascot is-${state}`} aria-hidden="true">
                <AgentMascot id={stg.agentId} size={state === 'active' ? 18 : 14} />
              </span>
              <span className="step-pip" />
              <span className="step-label">{stg.label}</span>
            </div>
          );
        })}
      </div>

      <ClaudeThinkingStream
        steps={s.streamSteps}
        text={s.think}
        codeLive={s.codeLive}
        streamChars={s.streamChars}
        projectId={s.id}
        isStreaming={s.busy}
        elapsedSec={elapsedSec}
        tokLive={tokLive}
        activeAgent={activeAgent}
        bpm={bpm}
        durationSec={durationSec}
        liveStage={s.live}
        actions={s.actions}
        onRetry={retry}
      />
      {(!s.streamSteps || s.streamSteps.length === 0) ? (
        <ActivityBlock actions={s.actions} onRetry={retry} />
      ) : null}
    </div>
  );
}

function DoneTurn({ s, onRetry, onOpenPreview }) {
  const acts = s.actions || [];
  const steps = s.streamSteps || [];
  if (s.busy || (!acts.length && !steps.length)) return null;
  const { bpm, durationSec } = resolveTelemetryMeta(s);
  const total = acts.reduce((a, x) => a + (+x.ms || 0), 0) || steps.reduce((a, x) => a + (+x.durationSec || 0) * 1000, 0);
  const errs = acts.filter(x => x.ok === false).length + steps.filter(x => x.status === 'error').length;
  const durationText = total >= 60000 
    ? `${Math.floor(total / 60000)} phút ${Math.round((total % 60000) / 1000)} giây` 
    : `${Math.max(1, Math.round(total / 1000))} giây`;

  const openPreview = () => {
    setS({ tabReq: { tab: 'preview', seq: Date.now() } });
    onOpenPreview?.();
  };
  const focusMsg = () => document.getElementById('msg')?.focus();

  return (
    <div className="studio-done-turn-card">
      <div className="studio-done-header">
        <div className="studio-done-status">
          <span className={`done-badge ${errs ? 'has-err' : 'success'}`}>
            {errs ? '!' : <IconCheck size={12} />}
          </span>
          <span className="done-text">
            {errs ? `Hoàn tất với ${errs} bước lỗi` : `Hoàn tất sau ${durationText}`}
          </span>
        </div>
        <RenderReadyBanner s={s} openPreview={openPreview} />
        <div className="done-quick-actions">
          {(s.hasVideo || s.hasCode || s.hasPreview) ? (
            <button type="button" className="done-action-btn primary" onClick={openPreview} title="Xem trước video ngay">
              <IconPlay size={12} filled />
              <span>Xem trước</span>
            </button>
          ) : null}
          <button type="button" className="done-action-btn" onClick={focusMsg} title="Nhập yêu cầu chỉnh sửa tiếp theo">
            <IconSpark size={12} />
            <span>Chỉnh sửa tiếp</span>
          </button>
        </div>
      </div>
      {steps.length > 0 ? (
        <ClaudeThinkingStream
          steps={steps}
          text={s.think}
          codeLive={s.codeLive}
          streamChars={s.streamChars}
          projectId={s.id}
          bpm={bpm}
          durationSec={durationSec}
          isStreaming={false}
          actions={acts}
          onRetry={onRetry}
        />
      ) : (
        <details className="act-done">
          <summary className="act-done-summary">
            <span>Xem chi tiết {acts.length} bước xử lý</span>
            <span className="act-done-arrow">▾</span>
          </summary>
          <ActivityBlock actions={acts} onRetry={onRetry} />
          {s.log ? <pre className="mono act-log">{s.log}</pre> : null}
        </details>
      )}
    </div>
  );
}

const STARTER_GOAL_TABS = [
  { id: 'recommended', label: 'Gợi ý nhanh', labelEn: 'Quick Picks' },
  { id: 'knowledge', label: 'Kiến thức & Tin', labelEn: 'Knowledge & News' },
  { id: 'sales', label: 'App & Sản phẩm', labelEn: 'App & Product' },
  { id: 'story', label: 'Kể chuyện', labelEn: 'Storytelling' },
  { id: 'visual', label: 'Không lời', labelEn: 'No Voice' },
];

const STARTER_EN = {
  explainer_chart: {
    title: 'Knowledge Explainer & Charts',
    desc: 'Turn tech, finance, or science data into clear visual charts and comparisons.',
    inputHint: '1 topic or question',
    prompt: 'Create a clear visual explainer video with data charts about: ',
  },
  saas_launch: {
    title: 'App / Website / AI Product Launch',
    desc: 'Showcase real UI, 3 key features, and crisp minimal metrics.',
    inputHint: 'Product name + UI screenshots/clips',
    prompt: 'Create a sleek minimal product launch video highlighting 3 key features and real UI for: ',
  },
  cartoon_mascot: {
    title: '2D Cartoon & Lip-Sync Mascot',
    desc: 'Expressive SVG character with lip-sync voiceover, speech bubbles, and lively motion.',
    inputHint: '1 tip or short concept',
    prompt: 'Create a lively 2D Cartoon SVG video with a lip-syncing mascot character explaining: ',
  },
  motion_novoice_15s: {
    title: '15s Kinetic Motion (Music + Bold Type)',
    desc: 'Pure visuals and beat-synced SFX for intros, promos, and teasers.',
    inputHint: '3-4 keywords or short tagline',
    prompt: 'Create a 15-second no-voice Motion Graphics reel (music + beat-synced SFX + bold kinetic typography) introducing: ',
  },
  news_link: {
    title: 'News Brief from Article Link',
    desc: 'AI reads an article URL, pulls key figures, and turns it into a punchy news reel.',
    inputHint: 'Paste an article URL',
    prompt: 'Create a fast-paced news brief video extracting 3 key takeaways from this article: https://',
  },
  investigative_dossier: {
    title: 'Investigative Dossier & Deep Dive',
    desc: 'Geo maps, highlighted case files, data timelines, and narrative hooks.',
    inputHint: 'Case, deal, or mystery topic',
    prompt: 'Create an investigative documentary video (maps, dossier files, and key figures) about: ',
  },
  parable_twist: {
    title: 'Historical Story / Plot-Twist Short',
    desc: 'Open with a surprising dilemma, build tension, and land a memorable final twist.',
    inputHint: 'Historical figure or paradox',
    prompt: 'Create a suspenseful short story with a memorable twist at the end about: ',
  },
};

const ONE_CLICK_STARTER_TEMPLATES = [
  {
    id: 'explainer_chart',
    category: 'knowledge',
    featured: true,
    badge: 'Phổ biến',
    icon: 'spark',
    brandKitMode: 'compatible',
    title: 'Giải thích kiến thức & Biểu đồ',
    desc: 'Biến số liệu kinh tế, công nghệ, khoa học thành biểu đồ trực quan dễ hiểu.',
    inputHint: '1 chủ đề hoặc câu hỏi',
    format: 'tiktok',
    duration: 30,
    ttsProviderSel: '',
    stylePreset: 'preset:data_viz',
    scriptGenre: 'explainer',
    captionStyle: '',
    prompt: 'Làm video giải thích dễ hiểu kèm biểu đồ so sánh trực quan về chủ đề: ',
  },
  {
    id: 'saas_launch',
    category: 'sales',
    featured: true,
    badge: 'App · SaaS',
    icon: 'studio',
    brandKitMode: 'compatible',
    title: 'Giới thiệu App / Website / Công cụ AI',
    desc: 'Trình diễn giao diện thật, 3 tính năng ăn tiền và số đo tối giản sang trọng.',
    inputHint: 'Tên sản phẩm + ảnh/clip giao diện',
    format: 'youtube',
    duration: 30,
    ttsProviderSel: '',
    stylePreset: 'preset:launch_minimal',
    scriptGenre: 'product_launch',
    captionStyle: '',
    prompt: 'Làm video giới thiệu & ra mắt sản phẩm tối giản hiện đại (làm nổi bật 3 tính năng chính và giao diện thật) cho: ',
  },
  {
    id: 'cartoon_mascot',
    category: 'story',
    featured: true,
    badge: 'Hoạt hình 2D',
    icon: 'palette',
    brandKitMode: 'own_character',
    title: 'Hoạt hình 2D & Nhân vật dẫn chuyện',
    desc: 'Nhân vật SVG nhép miệng khớp giọng đọc, bong bóng thoại và hiệu ứng sinh động.',
    inputHint: '1 mẹo hay hoặc khái niệm ngắn',
    format: 'tiktok',
    duration: 30,
    ttsProviderSel: '',
    stylePreset: 'preset:cartoon_2d',
    scriptGenre: 'explainer',
    captionStyle: '',
    prompt: 'Làm video hoạt hình 2D (Cartoon SVG) sinh động có nhân vật mascot dẫn chuyện, nhép miệng khớp giọng đọc, biểu cảm vui nhộn kèm bong bóng thoại giải thích chủ đề: ',
  },
  {
    id: 'motion_novoice_15s',
    category: 'visual',
    featured: true,
    badge: 'Không lời',
    icon: 'music',
    brandKitMode: 'compatible',
    title: 'Motion nhanh 15s (Nhạc + Chữ lớn)',
    desc: 'Thuần thị giác & SFX đập khớp nhịp nhạc — phù hợp intro, promo, khai trương.',
    inputHint: '3–4 từ khóa hoặc thông điệp ngắn',
    format: 'tiktok',
    duration: 15,
    ttsProviderSel: 'none',
    stylePreset: 'preset:shape_morph',
    scriptGenre: '',
    captionStyle: 'off',
    prompt: 'Làm video Motion Graphics 15 giây KHÔNG CẦN giọng đọc (chỉ nhạc nền + hiệu ứng âm thanh đồng bộ chuyển động chữ lớn sắc nét) giới thiệu: ',
  },
  {
    id: 'news_link',
    category: 'knowledge',
    featured: false,
    badge: 'Tin nhanh',
    icon: 'globe',
    brandKitMode: 'compatible',
    title: 'Điểm tin nóng từ Link bài báo',
    desc: 'AI tự đọc bài VnExpress, GenK, TechCrunch → trích dẫn số liệu & dựng bản tin.',
    inputHint: 'Dán 1 đường link bài báo',
    format: 'tiktok',
    duration: 45,
    ttsProviderSel: '',
    stylePreset: 'preset:sticker_explainer',
    scriptGenre: 'news_brief',
    captionStyle: '',
    prompt: 'Làm video điểm tin nhanh từ bài báo này (tự trích dẫn 3 số liệu chính và bình luận sắc bén): https://',
  },
  {
    id: 'investigative_dossier',
    category: 'story',
    featured: false,
    badge: 'Phân tích sâu',
    icon: 'file',
    brandKitMode: 'own_character',
    title: 'Hồ sơ Điều tra & Bóc tách sự kiện',
    desc: 'Bản đồ địa lý, bàn hồ sơ đánh dấu bút dạ quang, đối chiếu số liệu & câu hỏi mở.',
    inputHint: 'Tên vụ việc, thương vụ hoặc bí mật',
    format: 'youtube',
    duration: 60,
    ttsProviderSel: '',
    stylePreset: 'preset:investigative_dossier',
    scriptGenre: 'investigative',
    captionStyle: '',
    prompt: 'Làm video tài liệu điều tra bóc tách dữ kiện (bản đồ, hồ sơ và con số nổi bật) về vụ việc: ',
  },
  {
    id: 'parable_twist',
    category: 'story',
    featured: false,
    badge: 'Shorts cuốn',
    icon: 'film',
    brandKitMode: 'own_character',
    title: 'Kể chuyện lịch sử / Nghịch lý bẻ lái',
    desc: 'Mở đầu bằng thế kẹt bất ngờ, tăng kịch tính rồi lật kèo cuốn hút ở giây cuối.',
    inputHint: 'Nhân vật lịch sử hoặc ý tưởng nghịch lý',
    format: 'tiktok',
    duration: 45,
    ttsProviderSel: '',
    stylePreset: 'preset:story_chronicle',
    scriptGenre: 'parable_twist',
    captionStyle: 'shorts_pop',
    prompt: 'Kể câu chuyện cuốn hút theo mạch mở đầu bất ngờ và cú bẻ lái đắt giá về: ',
  },
  {
    id: 'motion_showcase_30s',
    category: 'visual',
    featured: false,
    badge: 'Không lời',
    icon: 'wand',
    brandKitMode: 'compatible',
    title: 'Showcase đồ họa ngang 30s (YouTube)',
    desc: 'Video ngang 16:9 thuần hiệu ứng chữ đa tầng & SFX điện ảnh cho thương hiệu.',
    inputHint: 'Tên thương hiệu + 3–5 ý nổi bật',
    format: 'youtube',
    duration: 30,
    ttsProviderSel: 'none',
    stylePreset: 'preset:shape_morph',
    scriptGenre: '',
    captionStyle: 'off',
    prompt: 'Làm video Motion Graphics ngang 16:9 dài 30 giây KHÔNG CẦN giọng đọc (tập trung chuyển động điện ảnh, chữ đa tầng và SFX theo nhịp nhạc) cho: ',
  },
];

function renderStarterIcon(iconKey) {
  switch (iconKey) {
    case 'palette': return <IconPalette size={14} />;
    case 'music': return <IconMusic size={14} />;
    case 'globe': return <IconGlobe size={14} />;
    case 'studio': return <IconStudio size={14} />;
    case 'file': return <IconFileText size={14} />;
    case 'film': return <IconFilm size={14} />;
    case 'wand': return <IconWand size={14} />;
    case 'spark':
    default:
      return <IconSpark size={14} />;
  }
}

function StudioSetupPanel({ s }) {
  const { isEn, tx } = useI18n();
  const key = s.collectionId ? `collection:${s.collectionId}` : '_new';
  const [activeCat, setActiveCat] = useState('recommended');
  const [selectedTplId, setSelectedTplId] = useState(null);

  useEffect(() => {
    if (s.selectedUserTemplate?.id) {
      setSelectedTplId(null);
    }
  }, [s.selectedUserTemplate?.id]);

  const applyStarterTemplate = (tpl) => {
    const safeDur = tpl.duration;
    const hadUserTemplate = Boolean(s.selectedUserTemplate?.id);
    const tplEn = STARTER_EN[tpl.id];
    const tplTitle = isEn && tplEn ? tplEn.title : tpl.title;
    const tplPrompt = isEn && tplEn ? tplEn.prompt : tpl.prompt;
    setS({
      format: tpl.format,
      duration: safeDur,
      ttsProviderSel: tpl.ttsProviderSel,
      stylePreset: tpl.stylePreset,
      scriptGenre: tpl.scriptGenre,
      captionStyle: tpl.captionStyle,
      captions: tpl.captionStyle !== 'off',
      autoPilot: true,
      ...(hadUserTemplate
        ? {
            selectedUserTemplate: null,
            toast: tx(`Đã chọn mẫu "${tplTitle}" (tạm bỏ Khuôn riêng đã chọn).`, `Selected "${tplTitle}" (cleared custom template).`),
          }
        : {}),
    });
    setSelectedTplId(tpl.id);
    setDraftFor(key, tplPrompt);
    requestAnimationFrame(() => {
      const el = document.getElementById('msg');
      if (el) {
        el.focus();
        try {
          el.setSelectionRange(tplPrompt.length, tplPrompt.length);
        } catch {
          /* ignore */
        }
      }
    });
  };

  const resetStarterTemplate = () => {
    setSelectedTplId(null);
    setS({
      stylePreset: '',
      scriptGenre: '',
      ttsProviderSel: '',
      captionStyle: '',
      captions: true,
    });
    setDraftFor(key, '');
  };

  const visibleTemplates = activeCat === 'recommended'
    ? ONE_CLICK_STARTER_TEMPLATES.filter((t) => t.featured)
    : ONE_CLICK_STARTER_TEMPLATES.filter((t) => t.category === activeCat);
  const selectedTpl = ONE_CLICK_STARTER_TEMPLATES.find((t) => t.id === selectedTplId) || null;
  const selectedSafeDur = selectedTpl ? selectedTpl.duration : 0;

  return (
    <div className="pd-starter-panel">
      {/* Compact Header with Brand Kit & Saved Templates shortcuts */}
      <div className="pd-starter-hdr">
        <div className="pd-starter-hdr-copy">
          <div className="pd-starter-hdr-title">
            <IconSpark size={14} />
            <strong>{tx('Chọn mẫu 1-Click', '1-Click Starters')}</strong>
          </div>
          <p className="pd-starter-hdr-sub">
            {tx('Chọn đúng mục tiêu — AI tự cài sẵn khung hình, nhịp dựng và phong cách', 'Pick your goal to auto-configure ratio, pacing, and visual style')}
          </p>
        </div>

        <div className="pd-utpl-setup-actions">
          <button
            type="button"
            className={'pd-utpl-gallery-btn' + (s.selectedBrandKit?.id ? ' is-active' : '')}
            onClick={openBrandKitModal}
            title={tx('Thiết lập Brand Kit: văn phong thương hiệu, mascot nhép miệng và màu mặc định', 'Configure Brand Kit: tone, mascot, and default palette')}
          >
            <IconShield size={13} />
            <span>{s.selectedBrandKit?.name ? `Brand: ${s.selectedBrandKit.name}` : 'Brand Kit'}</span>
          </button>
          <button
            type="button"
            className="pd-utpl-gallery-btn"
            onClick={openUserTemplateGallery}
            title={tx('Mở kho Khuôn Video bạn đã lưu từ các video trước', 'Open your saved video templates')}
          >
            <IconTemplate size={13} />
            <span>{tx('Khuôn đã lưu', 'Saved Templates')}</span>
            {(s.userTemplates || []).length ? <span className="pd-utpl-count-badge num">{s.userTemplates.length}</span> : null}
          </button>
        </div>
      </div>

      {/* Note if a Saved User Template is currently attached */}
      {s.selectedUserTemplate?.id ? (
        <div className="pd-starter-utpl-hint" role="note">
          {tx('Đang dùng Khuôn riêng', 'Using custom template')} <strong>&ldquo;{s.selectedUserTemplate.name}&rdquo;</strong> — {tx('bạn có thể nhập chủ đề ngay bên dưới, hoặc bấm mẫu 1-Click để chuyển sang kiểu mới.', 'type your topic below or pick a 1-Click starter to switch styles.')}
        </div>
      ) : null}

      {/* Goal-First Filter Tabs */}
      <div className="pd-starter-tabs" role="tablist" aria-label={tx('Lọc mẫu 1-Click theo mục tiêu', 'Filter starter templates')}>
        {STARTER_GOAL_TABS.map((tab) => {
          const count = tab.id === 'recommended'
            ? ONE_CLICK_STARTER_TEMPLATES.filter((t) => t.featured).length
            : ONE_CLICK_STARTER_TEMPLATES.filter((t) => t.category === tab.id).length;
          const isActive = activeCat === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-goal-tab={tab.id}
              className={`pd-starter-tab${isActive ? ' is-active' : ''}`}
              onClick={() => setActiveCat(tab.id)}
            >
              <span>{isEn ? (tab.labelEn || tab.label) : tab.label}</span>
              <span className="pd-starter-tab-count num">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Focused Starter Cards */}
      <div className="pd-starter-list">
        {visibleTemplates.map((tpl) => {
          const safeDur = tpl.duration;
          const isSelected = selectedTplId === tpl.id;
          const tplEn = STARTER_EN[tpl.id];
          return (
            <button
              key={tpl.id}
              type="button"
              data-tpl-id={tpl.id}
              aria-pressed={isSelected}
              className={`pd-starter-card${isSelected ? ' is-selected' : ''}`}
              onClick={() => applyStarterTemplate(tpl)}
            >
              <div className="pd-starter-card-top">
                <div className="pd-starter-card-head">
                  <span className="pd-starter-icon" aria-hidden="true">
                    {renderStarterIcon(tpl.icon)}
                  </span>
                  <strong className="pd-starter-title">{isEn && tplEn ? tplEn.title : tpl.title}</strong>
                </div>
                <span className="pd-starter-meta num">
                  {FMT_LABEL(tpl.format)} · {safeDur}s
                </span>
              </div>

              <p className="pd-starter-desc">{isEn && tplEn ? tplEn.desc : tpl.desc}</p>

              <div className="pd-starter-card-foot">
                <span className="pd-starter-input-cue">
                  {tx('Cần:', 'Needs:')} <em>{isEn && tplEn ? tplEn.inputHint : tpl.inputHint}</em>
                </span>

                <div className="pd-starter-tags">
                  {isSelected ? (
                    <span className="pd-starter-tag is-selected">
                      <IconCheck size={11} />
                      <span>{tx('Đang chọn', 'Selected')}</span>
                    </span>
                  ) : tpl.id === 'explainer_chart' ? (
                    <span className="pd-starter-tag is-popular">{tx('Phổ biến', 'Popular')}</span>
                  ) : tpl.ttsProviderSel === 'none' ? (
                    <span className="pd-starter-tag is-muted">{tx('Không lời', 'No Voice')}</span>
                  ) : null}

                  {s.selectedBrandKit?.id && !isSelected ? (
                    tpl.brandKitMode === 'compatible' ? (
                      <span className="pd-starter-tag is-compat">{tx('Hợp Brand Kit', 'Brand Ready')}</span>
                    ) : (
                      <span className="pd-starter-tag is-own">{tx('Nhân vật riêng', 'Own Mascot')}</span>
                    )
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Selection Feedback Bar */}
      {selectedTpl ? (
        <div className="pd-starter-applied" role="status">
          <div className="pd-starter-applied-top">
            <span className="pd-starter-applied-title">
              <IconCheck size={13} />
              <span>
                Đã cài sẵn: <strong>{selectedTpl.title}</strong>{' '}
                <span className="pd-starter-applied-meta num">
                  ({FMT_LABEL(selectedTpl.format)} · {selectedSafeDur}s · {selectedTpl.ttsProviderSel === 'none' ? 'Không giọng đọc' : 'Có giọng đọc AI'})
                </span>
              </span>
            </span>
            <button
              type="button"
              className="pd-starter-reset-btn"
              onClick={resetStarterTemplate}
            >
              <IconRefresh size={11} />
              <span>Đặt lại</span>
            </button>
          </div>
          <div className="pd-starter-applied-next">
            → Nhập {selectedTpl.inputHint.toLowerCase()} vào ô chat bên dưới rồi bấm Gửi.
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function StudioTopConfigBar({ s, voiceOpenReq = null, bgmOpenReq = null }) {
  const fmtList = s.formats && s.formats.length ? s.formats : [
    { key: 'youtube', label: '16:9' },
    { key: 'tiktok', label: '9:16' },
    { key: 'square', label: '1:1' },
  ];
  const activeCustomVo = activeCustomVoForState(s);
  const hasCustomVo = !!activeCustomVo;
  const isNoTts = !hasCustomVo && (s.ttsProviderSel === 'none' || !!s.meta?.noTts);
  const topDurs = isNoTts ? REEL_DURS : DURS;
  const locked = !!s.id;
  const durVal = topDurs.includes(+s.duration) ? +s.duration : 15;
  const voSec = hasCustomVo ? Math.max(5, Math.min(120, Math.round(activeCustomVo.duration || s.duration || 15))) : durVal;
  const fmtVal = fmtList.some(f => f.key === s.format) ? s.format : 'youtube';

  const pickVoice = async id => {
    if (hasCustomVo) {
      await clearCustomVo().catch(() => {});
    }
    return pickVoiceSelection(id);
  };

  const currentVoiceId = voiceDropdownValue(s);
  const activeCol = (s.collections || []).find(c => c.id === s.collectionId) || null;
  const projectDesigns = activeCol?.designs || [];
  const rawStyle = normalizeStylePresetValue(s.stylePreset);
  const styleVal = rawStyle
    || (s.designVersion != null && projectDesigns.some(d => d.version === Number(s.designVersion)) ? `project:${s.designVersion}` : '');
  const activeStylePreset = findStylePreset(styleVal);

  const pickStyle = val => applyComposerStyleSelection(val, projectDesigns);

  return (
    <div className="studio-chat-top-config" role="toolbar" aria-label="Cấu hình nhanh thời lượng, tỉ lệ khung hình, âm thanh và phong cách">
      {/* 1. Thời lượng */}
      <div
        className={`studio-top-cfg-item studio-top-cfg-dur${locked || hasCustomVo ? ' is-locked' : ''}`}
        title={hasCustomVo ? `Thời lượng video tự động khớp theo giọng đọc tải lên (~${voSec}s)` : (locked ? 'Thời lượng đã chốt theo dự án' : 'Chọn thời lượng video')}
      >
        <span className="studio-top-cfg-icon"><IconClock size={13} /></span>
        <label htmlFor="top-cfg-duration" className="sr-only">Thời lượng</label>
        <select
          id="top-cfg-duration"
          className="studio-top-cfg-select num"
          value={hasCustomVo ? voSec : durVal}
          disabled={locked || hasCustomVo}
          onChange={e => pickAllowedDuration(+e.target.value)}
        >
          {hasCustomVo && !topDurs.includes(voSec) ? (
            <option value={voSec}>~{voSec}s</option>
          ) : null}
          {topDurs.map(v => (
            <option key={v} value={v}>
              {v}s
            </option>
          ))}
        </select>
        <span className="studio-top-cfg-caret">▾</span>
      </div>

      {/* 2. Tỉ lệ khung hình */}
      <div
        className={`studio-top-cfg-item studio-top-cfg-fmt${locked ? ' is-locked' : ''}`}
        title={locked ? 'Tỷ lệ khung đã chốt theo dự án' : 'Chọn tỷ lệ khung hình (16:9 Ngang, 9:16 Dọc, 1:1 Vuông)'}
      >
        <span className="studio-top-cfg-icon"><IconAspect size={13} /></span>
        <label htmlFor="top-cfg-format" className="sr-only">Tỉ lệ khung hình</label>
        <select
          id="top-cfg-format"
          className="studio-top-cfg-select num"
          value={fmtVal}
          disabled={locked}
          onChange={e => setS({ format: e.target.value })}
        >
          {fmtList.map(f => (
            <option key={f.key} value={f.key}>
              {FMT_LABEL(f.key)}
            </option>
          ))}
        </select>
        <span className="studio-top-cfg-caret">▾</span>
      </div>

      {/* 2b. Ngôn ngữ */}
      {(() => {
        const langVal = s.language === 'en' ? 'en' : 'vi';
        const langLocked = locked || !!s.hasStoryboard;
        return (
          <div
            className={`studio-top-cfg-item studio-top-cfg-lang${langLocked ? ' is-locked' : ''}`}
            title={s.hasStoryboard ? 'Ngôn ngữ đã chốt theo kịch bản hiện tại' : 'Chọn ngôn ngữ kịch bản và giọng đọc (Tiếng Việt / English)'}
          >
            <span className="studio-top-cfg-icon"><IconGlobe size={13} /></span>
            <label htmlFor="top-cfg-language" className="sr-only">Ngôn ngữ</label>
            <select
              id="top-cfg-language"
              className="studio-top-cfg-select"
              value={langVal}
              disabled={langLocked || !!s.busy}
              onChange={e => pickLanguageSelection(e.target.value)}
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
            <span className="studio-top-cfg-caret">▾</span>
          </div>
        );
      })()}

      {/* 3a. Giọng đọc (TTS) */}
      <div className="studio-top-cfg-item studio-top-cfg-voice" title="Chọn giọng đọc (TTS) hoặc tải file thu âm">
        <span className="studio-top-cfg-icon"><IconMic size={13} /></span>
        <label htmlFor="top-cfg-voice-bar" className="sr-only">Giọng đọc TTS</label>
        <VoiceStudioTrigger
          id="top-cfg-voice-bar"
          voiceValue={currentVoiceId}
          onSelectVoice={pickVoice}
          s={s}
          disabled={!!s.busy}
          openRequest={voiceOpenReq}
        />
      </div>

      {/* 3b. Nhạc nền (BGM) & Kiểu phụ đề */}
      {(() => {
        const bgmObj = s.selectedBgm || s.meta?.customBgm || null;
        const bgmOff = bgmObj?.mode === 'none';
        const capOn = !isNoTts && (locked ? (s.meta?.captions !== false && s.captions !== false) : (s.captions !== false && s.captionStyle !== 'off'));
        const capStyleVal = isNoTts ? 'off' : (!capOn ? 'off' : (locked ? (s.meta?.captionStyle || s.captionStyle || '') : (s.captionStyle || '')));
        return (
          <>
            <div className="studio-top-cfg-item studio-top-cfg-bgm" title="Chọn nhạc nền (BGM), chỉnh âm lượng, tải file hoặc tắt nhạc">
              <span className="studio-top-cfg-icon"><IconMusic size={13} off={bgmOff} /></span>
              <label htmlFor="top-cfg-bgm-bar" className="sr-only">Nhạc nền BGM</label>
              <BgmStudioTrigger
                id="top-cfg-bgm-bar"
                voiceValue={currentVoiceId}
                s={s}
                disabled={!!s.busy}
                openRequest={bgmOpenReq}
              />
            </div>
            <div
              className={`studio-top-cfg-item${isNoTts ? ' is-locked' : ''}`}
              title={isNoTts ? 'Video không có giọng đọc nên không hiển thị phụ đề' : 'Chọn kiểu hiển thị phụ đề trên video'}
            >
              <span className="studio-top-cfg-icon"><IconCaptions size={13} off={!capOn} /></span>
              <label htmlFor="top-cfg-caption-style-bar" className="sr-only">Kiểu phụ đề</label>
              <select
                id="top-cfg-caption-style-bar"
                className="studio-top-cfg-select"
                value={capStyleVal}
                disabled={!!s.busy || isNoTts}
                onChange={e => pickCaptionsSelection(e.target.value).catch(err => setS({ toast: err?.message || 'Không đổi được phụ đề.' }))}
              >
                <option value="">Phụ đề: Tự động</option>
                {CAPTION_STYLES.map(cs => (
                  <option key={cs.id} value={cs.id} title={cs.description}>
                    {cs.id === 'off' ? 'Phụ đề: Tắt' : cs.shortLabel}
                  </option>
                ))}
              </select>
              <span className="studio-top-cfg-caret" aria-hidden="true">▾</span>
            </div>
          </>
        );
      })()}

      {/* 4. Phong cách / thiết kế Project */}
      <div
        className="studio-top-cfg-item studio-top-cfg-style"
        title={activeStylePreset ? `Phong cách: ${activeStylePreset.label}` : 'Chọn phong cách thiết kế hoặc thiết kế Project cho video'}
      >
        <span className="studio-top-cfg-icon"><IconPalette size={13} /></span>
        <label htmlFor="top-cfg-style" className="sr-only">Phong cách video</label>
        <select
          id="top-cfg-style"
          className="studio-top-cfg-select"
          value={styleVal}
          onChange={e => pickStyle(e.target.value)}
        >
          <option value="">Tự động</option>
          {projectDesigns.length ? (
            <optgroup label="Thiết kế của Project">
              <option value="project:latest">Theo Project (mới nhất)</option>
              {projectDesigns.map(d => (
                <option key={d.version} value={`project:${d.version}`}>
                  Project v{d.version}{d.title ? ` · ${d.title}` : ''}
                </option>
              ))}
            </optgroup>
          ) : null}
          {STYLE_PRESET_GROUPS.map(group => (
            <optgroup key={group.group} label={group.group}>
              {group.items.map(p => (
                <option key={p.id} value={`preset:${p.id}`}>
                  {p.shortLabel || p.label}{p.beta ? ' · Beta' : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="studio-top-cfg-caret">▾</span>
      </div>

      {/* 5. Tự động A-Z */}
      <button
        type="button"
        className={`studio-top-cfg-btn studio-top-cfg-autopilot${s.autoPilot ? ' is-on' : ''}`}
        onClick={() => setS({
          autoPilot: !s.autoPilot,
          toast: !s.autoPilot
            ? 'Đã bật Tự động A-Z (Auto-Pilot): Dán link/chủ đề → Tự động đọc bài, tạo giọng & dựng video trọn gói!'
            : 'Đã chuyển sang chế độ Duyệt từng bước (dừng chờ duyệt Storyboard trước khi dựng).'
        })}
        title={s.autoPilot
          ? 'Đang bật Tự động A-Z: Tự chọn kỹ thuật, tự duyệt kịch bản & dựng video trọn gói'
          : 'Bấm để bật Tự động A-Z (Auto-Pilot không dừng hỏi giữa chừng)'}
      >
        <span className="studio-autopilot-dot" />
        <span>{s.autoPilot ? 'Tự động A-Z' : 'Duyệt bước'}</span>
      </button>
    </div>
  );
}

export default function Chat({ embedded = false, onOpenPreview }) {
  const s = useS();
  const { isEn, tx } = useI18n();
  const ref = useRef(null);
  const scrollRafRef = useRef(0);
  const prevBusyRef = useRef(!!s.busy);
  const prevIdRef = useRef(s.id);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const busyStarted = !prevBusyRef.current && !!s.busy;
    const projectSwitched = prevIdRef.current !== s.id;
    prevBusyRef.current = !!s.busy;
    prevIdRef.current = s.id;
    if (busyStarted || projectSwitched) {
      setAtBottom(true);
      const id = requestAnimationFrame(() => {
        const cur = ref.current;
        if (cur) cur.scrollTop = cur.scrollHeight;
      });
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [s.busy, s.id]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !atBottom) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const cur = ref.current;
      if (cur) cur.scrollTop = cur.scrollHeight;
    });
  }, [s.chat.length, s.actions.length, s.streamSteps?.length, s.live, s.think, s.busy, s.hasVideo, s.fallback, s.id, atBottom]);

  useEffect(() => () => {
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
  }, []);
  const onScroll = () => {
    const el = ref.current; if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };
  const toBottom = () => { const el = ref.current; if (el) { el.scrollTop = el.scrollHeight; setAtBottom(true); } };

  const tokLive = /^Đang (?:dựng|viết|xử lý|sáng tạo|tạo)/.test(s.live || '');
  const retry = from => api.rebuild(s.id, from).catch(e => setS({ sendError: e.message }));
  const Container = embedded ? 'div' : 'main';

  const roomSlug = (s.meta?.title || s.id || (isEn ? 'new-video' : 'video-moi'))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 26) || 'motion-studio';

  return (<Container className={'chat' + (embedded ? ' embedded-chat' : '')}>
    <div className="editorial-chat-room-head">
      <div className="editorial-chat-room-meta">
        <strong className="editorial-chat-room-slug">#{roomSlug}</strong>
        <span className="editorial-chat-online" title={s.busy ? tx('Đội ngũ AI đang dựng video', 'AI crew is building your video') : tx('5 AI trực tuyến', '5 AI agents online')}>
          <i className="editorial-online-dot" aria-hidden="true" />
          <span>{s.busy ? tx('Đang dựng', 'Building') : '5 AI'}</span>
        </span>
      </div>
      <div className="editorial-chat-head-right">
        <div className="pd-mode-switch" role="group" aria-label={tx('Chế độ chạy AI', 'AI execution mode')}>
          <button
            type="button"
            className={s.autoPilot !== false ? 'active' : ''}
            aria-pressed={s.autoPilot !== false}
            title={tx('Chế độ Tự động A–Z: AI tự hoàn thành toàn bộ video', 'Auto-Pilot mode: AI completes the full video end-to-end')}
            onClick={() => setS({ autoPilot: true, toast: tx('Đã bật chế độ Tự động A–Z.', 'Auto-Pilot mode enabled.') })}
          >
            {tx('Tự động', 'Auto')}
          </button>
          <button
            type="button"
            className={s.autoPilot === false ? 'active' : ''}
            aria-pressed={s.autoPilot === false}
            title={tx('Chế độ Từng bước: Dừng ở mỗi khâu quan trọng để bạn duyệt', 'Step-by-step mode: pause at key milestones for approval')}
            onClick={() => setS({ autoPilot: false, toast: tx('Đã bật chế độ Duyệt từng bước.', 'Step-by-step approval enabled.') })}
          >
            {tx('Từng bước', 'Step-by-step')}
          </button>
        </div>
        {s.id ? (
          <button
            type="button"
            className="editorial-new-video-btn"
            title="Tạo video mới trong cùng Project và giữ nguyên phong cách thiết kế hiện tại"
            aria-label="Tạo video mới"
            disabled={!!s.busy}
            onClick={() => startNewVideoInProject()}
          >
            <IconPlus size={13} />
          </button>
        ) : null}
        <div className="editorial-team-cluster" title="Đội ngũ AI: DelyDir (Đạo diễn), DelySound (Âm thanh), DelyArt (Hình ảnh), DelyCode (Hoạt họa), DelyQA (Kiểm chuẩn)">
          {AGENT_TEAM.map(ag => (
            <span key={ag.id} className="editorial-team-chip" title={`${ag.name}: ${ag.role}`}>
              <AgentMascot id={ag.id} size={18} />
            </span>
          ))}
        </div>
      </div>
    </div>
    {s.fallback ? <div className="warn">Đã tự động chuyển sang bước hoàn thiện video tiếp theo.</div> : null}
    {s.projectLoadError ? <div className="inline-error" role="alert">Không tải được video. <button onClick={() => reload(s.id)}>Thử lại</button></div> : null}

    <div className="thread-wrap">
      <div className="thread" id="thread" ref={ref} onScroll={onScroll} role="log" aria-live="polite">
        {!s.id ? <StudioSetupPanel s={s} embedded={embedded} /> : null}
        {(() => {
          const list = s.chat || [];
          let splitAt = list.length;
          while (splitAt > 0 && (list[splitAt - 1]?.kind === 'exported_video' || list[splitAt - 1]?.kind === 'session_break')) {
            splitAt -= 1;
          }
          const headMsgs = splitAt === list.length ? list : list.slice(0, splitAt);
          const tailMsgs = splitAt === list.length ? [] : list.slice(splitAt);
          return (
            <>
              {headMsgs.map((m, i) => <MessageBubble key={m.qid || `${m.at || 'undated'}:${m.role}:${m.text}:${i}`} m={m} />)}
              {s.busy ? <StudioLivePipelineCard s={s} retry={retry} tokLive={tokLive} /> : null}
              {!s.busy ? <StudioUnifiedResultCard s={s} onRetry={retry} onOpenPreview={onOpenPreview} /> : null}
              {tailMsgs.map((m, i) => <MessageBubble key={m.qid || `${m.at || 'undated'}:${m.role}:${m.text}:tail:${i}`} m={m} />)}
            </>
          );
        })()}
        {!s.busy ? <QaFix s={s} /> : null}
        {!s.busy ? <ResumeGo s={s} /> : null}
        {!s.busy && s.meta?.awaiting?.question && !(s.meta.awaiting.options || []).length ? <Awaiting q={s.meta.awaiting.question} /> : null}
        {!s.chat.length && s.id ? <div className="status">{s.projectLoading ? 'Đang tải cuộc trò chuyện…' : 'Chưa có hội thoại. Gõ mô tả video để bắt đầu. Agent sẽ hỏi lại nếu thiếu thông tin.'}</div> : null}
      </div>
      {!atBottom ? <button className="to-bottom" onClick={toBottom} aria-label="Cuộn xuống nội dung mới nhất">Xuống mới nhất</button> : null}
    </div>

    <Composer />
  </Container>);
}

function Composer() {
  const s = useS();
  const [stopping, setStopping] = useState(false);
  const [editPreview, setEditPreview] = useState(null), [estimating, setEstimating] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [readProgress, setReadProgress] = useState(null);
  const readingFiles = !!readProgress;
  const [dragOver, setDragOver] = useState(false);
  const [pendingAudio, setPendingAudio] = useState(null);
  const [pendingAudioBusy, setPendingAudioBusy] = useState(false);
  const [showVoTranscript, setShowVoTranscript] = useState(false);
  const [voiceOpenReq, setVoiceOpenReq] = useState(null);
  const [bgmOpenReq, setBgmOpenReq] = useState(null);
  const [dismissedPreflight, setDismissedPreflight] = useState([]);
  const activeProject = useRef(s.id); activeProject.current = s.id;
  const prevProject = useRef(s.id);
  const taRef = useRef(null), fileRef = useRef(null), replaceVoRef = useRef(null);
  const pvVoice = useVoicePreviewState();
  const pvBgm = useBgmPreviewState();
  const key = s.id || (s.collectionId ? `collection:${s.collectionId}` : '_new');
  const [draft, setLocalDraft] = useState(() => (getState().drafts || {})[key] || '');
  useEffect(() => {
    setLocalDraft((getState().drafts || {})[key] || '');
  }, [key, s.draftVersion]);
  const setDraft = t => {
    setLocalDraft(t);
    syncDraftSilent(key, t);
    if (getState().sendError) setS({ sendError: '' });
  };
  const busy = !!s.busy;

  const activeVo = activeCustomVoForState(s);

  useEffect(() => {
    if (!busy) setStopping(false);
  }, [busy, s.id]);

  useEffect(() => {
    if (!activeVo) {
      setShowVoTranscript(false);
    } else if (activeVo.warning && activeVo.sttSrc === 'silence') {
      setShowVoTranscript(true);
    }
  }, [activeVo?.id, activeVo?.warning, activeVo?.sttSrc]);

  useEffect(() => {
    if (prevProject.current && prevProject.current !== s.id) {
      setAttachments(prev => { prev.forEach(revokeMediaItem); return []; });
      setPendingAudio(null);
      setShowVoTranscript(false);
    }
    prevProject.current = s.id;
  }, [s.id]);

  const addFiles = async fileList => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const audioFiles = incoming.filter(isAudioFile);
    const nonAudioFiles = incoming.filter(f => !isAudioFile(f));

    if (audioFiles.length) {
      const audioFile = audioFiles[0];
      if (audioFiles.length > 1) {
        setS({ toast: 'Mỗi lần chọn 1 file âm thanh để gán Giọng đọc hoặc Nhạc nền.' });
      }
      if (!audioFile.size) {
        setS({ sendError: `"${audioFile.name}": tệp rỗng.` });
      } else {
        setS({ sendError: '' });
        const dur = await probeAudioDuration(audioFile);
        setPendingAudio({
          file: audioFile,
          name: audioFile.name,
          sizeBytes: audioFile.size,
          duration: dur,
        });
      }
    }

    if (!nonAudioFiles.length) return;
    if (s.uploadProgress?.phase === 'done' || s.uploadProgress?.phase === 'error') {
      dismissUploadProgress();
    }
    setReadProgress({
      phase: 'reading',
      pct: 0,
      doneCount: 0,
      totalCount: nonAudioFiles.length,
      currentName: nonAudioFiles[0]?.name || '',
      label: `Đang đọc ${nonAudioFiles.length} tệp…`,
    });
    try {
      const { items, errors } = await readMediaFiles(nonAudioFiles, {
        existingCount: attachments.length,
        maxBytes: MAX_PROJECT_MEDIA_BYTES,
        skipBase64AboveBytes: 2 * 1024 * 1024,
        onProgress: p => setReadProgress({
          phase: 'reading',
          pct: p.pct,
          doneCount: p.done,
          totalCount: p.total,
          currentName: p.currentName,
          label: p.total > 1
            ? `Đang đọc tệp (${p.done}/${p.total}): ${p.currentName}`
            : `Đang đọc "${p.currentName}"…`,
        }),
      });
      if (errors.length) setS({ sendError: errors[0] });
      else if (items.length) setS({ sendError: '' });
      if (items.length) setAttachments(prev => [...prev, ...items].slice(0, 6));
    } catch (err) {
      setS({ sendError: err?.message || 'Không đọc được tệp đính kèm.' });
    } finally {
      setReadProgress(null);
    }
  };

  const assignPendingAudio = async role => {
    if (!pendingAudio?.file || pendingAudioBusy || busy) return;
    const file = pendingAudio.file;
    setPendingAudioBusy(true);
    setS({ sendError: '' });
    try {
      if (role === 'vo') await uploadCustomVo(file);
      else await uploadAndSelectBgm(file);
      setPendingAudio(null);
    } catch (err) {
      setS({ sendError: err?.message || (role === 'vo' ? 'Tải giọng đọc lên thất bại.' : 'Tải nhạc nền lên thất bại.') });
    } finally {
      setPendingAudioBusy(false);
    }
  };

  const onReplaceVoFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadCustomVo(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải giọng đọc mới thất bại.' });
    }
  };

  const onPickFiles = async e => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await addFiles(files);
  };

  const uploadActive = readingFiles || s.uploadProgress?.phase === 'uploading' || s.uploadProgress?.phase === 'processing';
  const activeUploadStatus = readProgress || s.uploadProgress;

  const removeAttachment = id => {
    if (s.uploadProgress?.phase === 'error') dismissUploadProgress();
    setAttachments(prev => {
      const target = prev.find(x => x.id === id);
      if (target) revokeMediaItem(target);
      return prev.filter(x => x.id !== id);
    });
  };

  const onDropFiles = async e => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) await addFiles(files);
  };

  const onPasteMedia = async e => {
    const dt = e.clipboardData;
    if (!dt) return;
    const accepts = f => Boolean(inferMediaInfo(f)) || isAudioFile(f);
    const direct = Array.from(dt.files || []).filter(accepts);
    const fromItems = direct.length ? direct : Array.from(dt.items || [])
      .filter(it => it.kind === 'file')
      .map(it => it.getAsFile())
      .filter(f => f && accepts(f));
    if (!fromItems.length) return;
    e.preventDefault();
    await addFiles(fromItems);
  };

  const doSend = async () => {
    const raw = draft.trim();
    if ((!raw && !attachments.length) || busy || uploadActive) return;
    if (s.id && s.targetScene && s.sceneEditScopedEnabled && !attachments.length) {
      const scope = { kind: 'scene', sceneIndex: s.targetScene.index, hash: s.targetScene.hash };
      setEstimating(true);
      const projectId = s.id;
      try {
        const result = await api.edit(projectId, { instruction: raw, scope, extraTokens: 0 });
        if (activeProject.current !== projectId) return;
        if (result.status === 'started') {
          setS({ busy: true, live: 'Đang sửa cảnh…', targetScene: null, sendError: '' });
          setEditPreview(null);
          setDraft('');
        } else {
          setEditPreview({ ...result, instruction: raw, requestScope: scope });
          setS({ sendError: '' });
          await reload(projectId);
        }
      } catch (e) { if (activeProject.current === projectId) setS({ sendError: e.message }); }
      finally { setEstimating(false); }
      return;
    }
    const styleKey = s.stylePreset || '';
    const preset = findStylePreset(styleKey);
    const styleNote = preset ? `Phong cách hình ảnh: ${preset.hint}.` : '';
    const hasDocs = attachments.some(a => a.kind === 'document');
    const hasVisuals = attachments.some(a => a.kind !== 'document');
    const fallbackAttachText = hasDocs && !hasVisuals
      ? `Sử dụng nội dung từ ${attachments.length} tài liệu đính kèm (${attachments.map(a => a.name).join(', ')})`
      : hasDocs && hasVisuals
        ? `Sử dụng ${attachments.length} tệp hình ảnh, video và tài liệu đính kèm (${attachments.map(a => a.name).join(', ')})`
        : `Sử dụng ${attachments.length} tư liệu sản phẩm đính kèm (${attachments.map(a => a.name).join(', ')})`;
    const baseText = raw || fallbackAttachText;
    const message = styleNote && !/Phong cách hình ảnh:/i.test(baseText) ? `${baseText}\n${styleNote}` : baseText;
    const extra = attachments.length ? {
      rawAttachments: attachments,
      attachmentPreviews: attachments.map(a => ({
        name: a.name,
        kind: a.kind,
        mime: a.mime,
        ...(a.format ? { format: a.format } : {}),
        ...(a.sizeBytes != null ? { sizeBytes: a.sizeBytes } : {}),
        ...(a.width != null ? { width: a.width } : {}),
        ...(a.height != null ? { height: a.height } : {}),
        ...(a.duration != null ? { duration: a.duration } : {}),
        previewUrl: a.previewUrl,
      })),
    } : undefined;
    if (await send(message, extra)) {
      setDraft('');
      setAttachments([]);
    }
  };
  useEffect(() => { setEditPreview(null); }, [s.id, s.targetScene?.index, s.targetScene?.hash]);
  const applyEdit = async extraTokens => {
    if (!editPreview || estimating || !s.id) return;
    const projectId = s.id;
    setEstimating(true);
    try {
      const result = await api.edit(projectId, { instruction: editPreview.instruction, scope: editPreview.requestScope, extraTokens });
      if (activeProject.current !== projectId) return;
      if (result.status !== 'started') { setEditPreview({ ...editPreview, ...result }); await reload(projectId); return; }
      setS({ busy: true, live: 'Đang sửa cảnh…', targetScene: null, sendError: '' });
      setEditPreview(null); setDraft('');
    } catch (e) { if (activeProject.current === projectId) setS({ sendError: e.message }); }
    finally { setEstimating(false); }
  };
  const resumePending = async () => {
    const p = s.meta?.editBudget?.pending, projectId = s.id;
    if (!p || !projectId || estimating) return;
    setEstimating(true);
    try {
      const result = await api.edit(projectId, { instruction: p.instruction, scope: p.scope || { kind: 'project' }, extraTokens: 0 });
      if (activeProject.current !== projectId) return;
      if (result.status === 'started') {
        setS({ busy: true, live: 'Đang tiếp tục sửa…', targetScene: null, sendError: '' });
        setEditPreview(null);
        setDraft('');
        await reload(projectId);
      } else {
        setDraft(p.instruction);
        setEditPreview({ ...result, instruction: p.instruction, requestScope: p.scope || { kind: 'project' } });
      }
    } catch (e) { if (activeProject.current === projectId) setS({ sendError: e.message }); }
    finally { setEstimating(false); }
  };
  const autoGrow = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 132) + 'px'; };
  useEffect(() => { if (taRef.current) autoGrow(taRef.current); }, [draft]);

  const cancelNow = async () => {
    if (!s.id || stopping) return;
    setStopping(true);
    try { await api.cancel(s.id); }
    catch (e) { setS({ sendError: e.message }); setStopping(false); }
  };

  const fmtList = s.formats && s.formats.length ? s.formats : [
    { key: 'youtube', label: '16:9' },
    { key: 'tiktok', label: '9:16' },
    { key: 'square', label: '1:1' },
  ];
  const hasCustomVo = !!activeVo;
  const isNoTts = !hasCustomVo && (s.ttsProviderSel === 'none' || !!s.meta?.noTts);
  const topDurs = isNoTts ? REEL_DURS : DURS;
  const locked = !!s.id;
  const durVal = topDurs.includes(+s.duration) ? +s.duration : 15;
  const voSec = hasCustomVo ? Math.max(5, Math.min(120, Math.round(activeVo.duration || s.duration || 15))) : durVal;
  const fmtVal = fmtList.some(f => f.key === s.format) ? s.format : 'youtube';
  const pickVoice = async id => {
    if (hasCustomVo) await clearCustomVo().catch(() => {});
    return pickVoiceSelection(id);
  };

  const currentVoiceId = voiceDropdownValue(s);
  const activeCol = (s.collections || []).find(c => c.id === s.collectionId) || null;
  const projectDesigns = activeCol?.designs || [];
  const rawStyle = normalizeStylePresetValue(s.stylePreset);
  const styleVal = rawStyle
    || (s.designVersion != null && projectDesigns.some(d => d.version === Number(s.designVersion)) ? `project:${s.designVersion}` : '');
  const activeStylePreset = findStylePreset(styleVal);

  const pickStyle = val => applyComposerStyleSelection(val, projectDesigns);

  const genreVal = locked ? (s.meta?.scriptGenre || s.scriptGenre || '') : (s.scriptGenre || '');
  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const selectedBgm = s.selectedBgm || s.meta?.customBgm || null;
  const isBgmOff = selectedBgm?.mode === 'none';
  const hasExplicitBgm = Boolean(selectedBgm && (selectedBgm.mode === 'user' || selectedBgm.mode === 'builtin'));
  const captionsOn = locked ? (s.meta?.captions !== false && s.captions !== false) : (s.captions !== false && s.captionStyle !== 'off');
  const effectiveCaptionsOn = !isNoTts && captionsOn;
  const captionStyleVal = isNoTts ? 'off' : (!effectiveCaptionsOn ? 'off' : (locked ? (s.meta?.captionStyle || s.captionStyle || '') : (s.captionStyle || '')));
  const bgmUrl = hasExplicitBgm ? resolveSelectedBgmUrl(selectedBgm, lib) : '';
  const bgmKey = hasExplicitBgm ? `${selectedBgm.mode}:${selectedBgm.id || selectedBgm.file}` : '';
  const builtinBgm = selectedBgm?.mode === 'builtin' ? (lib.builtin || []).find(b => b.id === selectedBgm.id) : null;
  const userBgm = selectedBgm?.mode === 'user' ? (lib.user || []).find(u => u.id === selectedBgm.id) : null;
  const bgmName = hasExplicitBgm
    ? (userBgm?.name || TRACK_LABELS[selectedBgm.id] || selectedBgm.name || MOOD_LABEL[builtinBgm?.mood] || selectedBgm.id || 'Nhạc nền')
    : '';
  const bgmBpm = Math.round(userBgm?.rhythm?.bpm || builtinBgm?.bpm || 0);
  const isBgmPlaying = Boolean(bgmKey && pvBgm.playingKey === bgmKey);
  const isBgmLoading = Boolean(bgmKey && pvBgm.loadingKey === bgmKey);

  const voUrl = activeVo
    ? (s.id
      ? `/projects/${encodeURIComponent(s.id)}/vo/uploaded-vo.wav`
      : (activeVo.audioUrl || `/user-vo-staging/${encodeURIComponent(activeVo.id)}/uploaded-vo.wav`))
    : '';
  const voKey = activeVo ? `custom-vo:${s.id || activeVo.id}` : '';
  const isVoPlaying = Boolean(voKey && pvVoice.playingId === voKey);
  const isVoLoading = Boolean(voKey && pvVoice.loadingId === voKey);
  const showAttachmentsRow = Boolean(activeVo || s.customVoUploading || hasExplicitBgm || s.bgmUploading || attachments.length > 0);

  const openVoicePicker = () => setVoiceOpenReq({ seq: Date.now() });
  const openBgmPicker = () => setBgmOpenReq({ seq: Date.now() });

  const isFreshOrBranch = !s.id || (!!s.hasVideo && !s.targetScene && s.nextVideoMode !== 'edit');
  const activeBkAudio = (isFreshOrBranch && s.selectedBrandKit?.id) ? s.selectedBrandKit.audio : null;
  const selectedVoiceObj = (s.ttsVoices || []).find(v => v.id === currentVoiceId) || null;
  const composerUsesElevenLabs = Boolean(
    !isNoTts &&
    !hasCustomVo &&
    (
      s.ttsProviderSel === 'elevenlabs' ||
      selectedVoiceObj?.provider === 'elevenlabs' ||
      (!s.ttsVoiceSel && !s.ttsProviderSel && (s.language === 'en' || activeBkAudio?.ttsProvider === 'elevenlabs'))
    )
  );
  const bkOverrides = s.brandKitOverrides || { voiceDna: true, mascot: true, lockPalette: true };
  const preflight = evaluateComposerPreflight({
    isFreshVideo: isFreshOrBranch,
    mode: s.meta?.mode,
    isAuthenticated: false,
    credits: 0,
    requiredCredits: 0,
    format: fmtVal,
    duration: hasCustomVo ? voSec : durVal,
    isNoTts,
    hasCustomVo,
    attachmentKinds: attachments.map(a => a.kind),
    scriptGenre: genreVal,
    stylePresetId: styleVal,
    userTemplate: s.selectedUserTemplate,
    userTemplateMode: s.userTemplateMode,
    brandKit: s.selectedBrandKit,
    brandKitOverrides: bkOverrides,
  });

  useEffect(() => {
    setDismissedPreflight([]);
  }, [s.id, s.selectedUserTemplate?.id, s.userTemplateMode, fmtVal, durVal, genreVal, styleVal, s.selectedBrandKit?.id, isNoTts, hasCustomVo, attachments.length]);

  const handlePreflightAction = (act) => {
    if (!act) return;
    if (act.kind === 'switch-remix') setUserTemplateMode('remix');
    else if (act.kind === 'match-template-format' && act.payload) setS({ format: act.payload });
    else if (act.kind === 'match-template-duration' && act.payload) pickAllowedDuration(Number(act.payload));
    else if (act.kind === 'disable-mascot-once') toggleBrandKitOverride('mascot', false);
    else if (act.kind === 'disable-voice-once') toggleBrandKitOverride('voiceDna', false);
    else if (act.kind === 'enable-voice') pickVoiceSelection('');
    else if (act.kind === 'clear-template') clearSelectedUserTemplate();
    else if (act.kind === 'clear-brand') clearSelectedBrandKit();
  };

  const sendCtaLabel = (s.targetScene && s.sceneEditScopedEnabled)
    ? (s.uiLang === 'en' ? 'Estimate' : 'Ước tính')
    : (isFreshOrBranch ? (s.uiLang === 'en' ? 'Generate' : 'Tạo video') : (s.uiLang === 'en' ? 'Apply Edit' : 'Gửi sửa'));
  const composerLeadTitle = s.targetScene
    ? (s.uiLang === 'en' ? `Edit Scene ${s.targetScene.index + 1}` : `Chỉnh sửa Cảnh ${s.targetScene.index + 1}`)
    : (isFreshOrBranch
      ? (s.uiLang === 'en' ? 'Describe your AI video' : 'Nhập yêu cầu tạo video AI')
      : (s.uiLang === 'en' ? 'Chat to refine this video' : 'Chat chỉnh sửa video hiện tại'));
  const canSendNow = (draft.trim() || attachments.length > 0) && !uploadActive;
  const near = 2400 - draft.length < 600;
  return (<div className="composer">
    {s.targetScene ? (
      <div className="scene-scope-compact">
        <span className="scene-scope-tag">
          <IconFilm size={11} /> Cảnh {s.targetScene.index + 1}{s.targetScene.name ? `: ${s.targetScene.name}` : ''}
        </span>
        <button type="button" aria-label="Bỏ chọn cảnh" onClick={() => setS({ targetScene: null })}>×</button>
      </div>
    ) : null}
    {editPreview ? <div className="edit-budget-card" role="status">
      <strong>{editPreview.scope.kind === 'scene' ? `Sửa cảnh ${editPreview.scope.sceneIndex + 1}` : 'Sửa toàn video'}</strong>
      {editPreview.reason && editPreview.reason !== 'budget_exceeded' ? <p>Yêu cầu này cần xử lý đồng bộ toàn video để đảm bảo khớp mạch nội dung.</p> : null}
      <p>{editPreview.status === 'ready' ? 'Yêu cầu chỉnh sửa đã sẵn sàng thực hiện.' : 'Giới hạn chỉnh sửa tự động cho video này đã đạt mức tối đa.'}</p>
      {editPreview.budget.estimate.visionReview ? <p>Sẽ tự động kiểm tra lại chất lượng hình ảnh trước và sau khi sửa.</p> : null}
      {editPreview.status === 'ready'
        ? <button className="pink-btn sm" type="button" disabled={estimating} onClick={() => applyEdit(0)}>Bắt đầu sửa</button>
        : <><span>Đã lưu yêu cầu. </span><button className="pink-btn sm" type="button" disabled={estimating} onClick={() => applyEdit(Math.max(0, editPreview.budget.estimate.totalTokens - editPreview.budget.remainingTokens))}>Mở rộng giới hạn chỉnh sửa lần này</button></>}
      {' '}<button className="chip" type="button" onClick={() => setEditPreview(null)}>Chỉnh yêu cầu</button>
      {s.meta?.editBudget?.pending ? <>{' '}<button className="chip" type="button" onClick={async () => { try { await api.cancelPendingEdit(s.id); setEditPreview(null); await reload(s.id); } catch (e) { setS({ sendError: e.message }); } }}>Xóa yêu cầu</button></> : null}
    </div> : null}
    {!editPreview && s.meta?.editBudget?.pending ? (() => {
      const pending = s.meta.editBudget.pending;
      const errMsg = String(pending.error || (pending.reason === 'edit_failed' ? s.meta?.error : '') || '').trim();
      return (
        <div className="edit-budget-card">
          <div>Yêu cầu sửa đã lưu: {pending.instruction}</div>
          {['interrupted', 'edit_failed', 'no_change'].includes(pending.reason) ? (
            <div className="k" style={{ marginTop: 4, marginBottom: 6 }}>
              {pending.reason === 'no_change'
                ? 'Lượt trước AI không tạo được thay đổi phù hợp. Bấm "Sửa tiếp" để chạy lại hoặc chọn riêng 1 cảnh để mô tả cụ thể hơn.'
                : pending.reason === 'edit_failed'
                  ? 'Lượt sửa trước gặp lỗi nên đã giữ nguyên bản cũ' + (errMsg ? ': ' + errMsg : '. Bấm "Sửa tiếp" để thử lại hoặc chọn riêng từng cảnh.')
                  : 'Lượt sửa trước bị ngắt hoặc quá thời gian chờ. Bấm "Sửa tiếp" để thực hiện ngay.'}
            </div>
          ) : null}
          <button className="pink-btn sm" type="button" disabled={estimating} onClick={resumePending}>Sửa tiếp</button>
          {' '}<button className="chip" type="button" onClick={async () => { try { await api.cancelPendingEdit(s.id); await reload(s.id); } catch (e) { setS({ sendError: e.message }); } }}>Xóa yêu cầu</button>
        </div>
      );
    })() : null}
    {s.sendError ? <div className="send-err" role="alert">{s.sendError}</div> : null}

    {(s.id && s.hasVideo && !s.busy) ? (() => {
      const isEditMode = !!s.targetScene || s.nextVideoMode === 'edit';
      return (
        <div className="studio-next-video-credit-bar" role="status">
          <span className="studio-next-video-credit-text">
            {isEditMode
              ? 'Chế độ hiện tại: chỉnh sửa video vừa xuất.'
              : 'Video đã kết thúc — yêu cầu tiếp theo sẽ tạo video mới trong Project (kế thừa thiết kế cũ).'}
          </span>
          <button
            type="button"
            className="chip sm"
            onClick={() => setS({ nextVideoMode: isEditMode ? 'new' : 'edit', ...(isEditMode ? { targetScene: null } : {}) })}
          >
            {isEditMode ? 'Tạo video tiếp theo' : 'Sửa video cũ'}
          </button>
        </div>
      );
    })() : null}

    {s.id ? (() => {
      const sceneNum = s.targetScene ? s.targetScene.index + 1 : null;
      const prompts = sceneNum
        ? [
            `Đổi màu nền cảnh ${sceneNum}`,
            'Làm chữ nổi bật hơn',
            'Nhịp chuyển cảnh mượt hơn',
          ]
        : [
            'Làm video năng động hơn',
            'Phong cách tối giản',
            'Nhạc nền sôi động',
            'Cô đọng lời bình',
          ];
      return (
        <div className="pd-quick-chips" aria-label="Gợi ý chỉnh sửa nhanh">
          {sceneNum ? (
            <span className="studio-prompts-label">
              <IconFilm size={11} /> Cảnh {sceneNum}:
            </span>
          ) : null}
          {prompts.map(t => (
            <button
              key={t}
              type="button"
              className="pd-q-chip"
              onClick={() => {
                setDraft(draft.trim() ? draft.replace(/\s+$/, '') + ' ' + t : t);
                taRef.current?.focus();
              }}
            >
              {t}
            </button>
          ))}
        </div>
      );
    })() : null}

    <div className="composer-beam">
      <div
        className={'inputbox studio-inputbox composer-box' + (dragOver ? ' is-dragover' : '')}
        onDragOver={e => {
          if (e.dataTransfer?.types?.includes?.('Files')) { e.preventDefault(); setDragOver(true); }
        }}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
        }}
        onDrop={onDropFiles}
      >
      <input
        ref={replaceVoRef}
        type="file"
        accept={ACCEPT_AUDIO}
        className="sr-only"
        onChange={onReplaceVoFile}
      />
      <UploadStatusBar status={activeUploadStatus} onDismiss={dismissUploadProgress} />
      {isFreshOrBranch && s.selectedBrandKit?.id ? (
        <div className="pd-bkit-active-bar" role="region" aria-label="Brand Kit đang bật">
          <div className="pd-utpl-active-left">
            <span className="pd-bkit-active-icon" aria-hidden="true"><IconShield size={13} /></span>
            <div className="pd-utpl-active-text">
              <strong>Brand Kit: {s.selectedBrandKit.name}</strong>
              <div className="pd-bkit-toggle-row-inline" role="group" aria-label="Bật tắt nhanh thành phần Brand Kit cho video này">
                {s.selectedBrandKit.voiceDna?.enabled ? (
                  <button
                    type="button"
                    className={`pd-bkit-toggle-chip${bkOverrides.voiceDna !== false ? ' is-on' : ' is-muted'}`}
                    aria-pressed={bkOverrides.voiceDna !== false}
                    onClick={() => toggleBrandKitOverride('voiceDna')}
                    title={bkOverrides.voiceDna !== false ? 'Đang áp dụng Văn phong riêng — bấm để tạm tắt riêng video này' : 'Đang tạm tắt Văn phong cho video này — bấm để bật lại'}
                  >
                    <IconCheck size={10} />
                    <span>Văn phong</span>
                  </button>
                ) : null}
                {s.selectedBrandKit.mascot?.enabled ? (
                  <button
                    type="button"
                    className={`pd-bkit-toggle-chip${bkOverrides.mascot !== false ? ' is-on' : ' is-muted'}`}
                    aria-pressed={bkOverrides.mascot !== false}
                    onClick={() => toggleBrandKitOverride('mascot')}
                    title={bkOverrides.mascot !== false ? 'Đang hiện Mascot nhép miệng — bấm để tạm tắt riêng video này' : 'Đang tạm tắt Mascot cho video này — bấm để bật lại'}
                  >
                    <IconCheck size={10} />
                    <span>Mascot &ldquo;{s.selectedBrandKit.mascot.name || 'Nhép miệng'}&rdquo;</span>
                  </button>
                ) : null}
                {s.selectedBrandKit.visual?.lockPalette ? (
                  <button
                    type="button"
                    className={`pd-bkit-toggle-chip${bkOverrides.lockPalette !== false ? ' is-on' : ' is-muted'}`}
                    aria-pressed={bkOverrides.lockPalette !== false}
                    onClick={() => toggleBrandKitOverride('lockPalette')}
                    title={bkOverrides.lockPalette !== false ? 'Đang khóa bảng màu thương hiệu — bấm để tạm tắt riêng video này' : 'Đang tạm mở khóa màu cho video này — bấm để khóa lại'}
                  >
                    <IconCheck size={10} />
                    <span>Khóa màu</span>
                  </button>
                ) : null}
                {!s.selectedBrandKit.voiceDna?.enabled && !s.selectedBrandKit.mascot?.enabled && !s.selectedBrandKit.visual?.lockPalette ? (
                  <span>Đang áp dụng cấu hình giọng Brand Kit</span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="pd-utpl-active-right">
            <button type="button" className="pd-utpl-change-btn" onClick={openBrandKitModal}>Chỉnh Brand</button>
            <button
              type="button"
              className="studio-attachment-remove"
              aria-label="Tắt Brand Kit"
              title="Tắt Brand Kit cho video này"
              onClick={clearSelectedBrandKit}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
      {isFreshOrBranch && s.selectedUserTemplate?.id ? (() => {
        const activeTpl = s.selectedUserTemplate;
        const tplCompat = activeTpl.compatibility || analyzeProjectTemplateCompatibility({
          meta: { format: activeTpl.format },
          sb: activeTpl.styleName ? { style_name: activeTpl.styleName } : null,
        });
        return (
          <div className="pd-utpl-active-bar" role="region" aria-label="Khuôn video đang chọn">
            <div className="pd-utpl-active-left">
              <span className="pd-utpl-active-icon" aria-hidden="true"><IconDuplicate size={13} /></span>
              <div className="pd-utpl-active-text">
                <div className="pd-utpl-active-title-row">
                  <strong>Khuôn: {activeTpl.name}</strong>
                  <span
                    className={`pd-utpl-compat-badge is-${tplCompat.tier === 'ideal' ? 'ideal' : 'remix'}`}
                    title={tplCompat.shortReason}
                  >
                    {tplCompat.shortBadgeLabel || tplCompat.badgeLabel}
                  </span>
                </div>
                <span className="num">
                  {activeTpl.sceneCount || 0} cảnh · {activeTpl.slotCount || 0} ô nội dung · {FMT_LABEL(activeTpl.format || 'youtube')}
                </span>
              </div>
            </div>
            <div className="pd-utpl-active-right">
              <div className="pd-utpl-mode-switch" role="group" aria-label="Chế độ nhân bản khuôn">
                <button
                  type="button"
                  className={`pd-utpl-mode-btn${s.userTemplateMode !== 'remix' ? ' is-active' : ''}`}
                  onClick={() => setUserTemplateMode('strict')}
                  title="Giữ nguyên 100% khung cảnh & hiệu ứng, chỉ thay nội dung mới"
                >
                  Giữ khung 100%
                </button>
                <button
                  type="button"
                  className={`pd-utpl-mode-btn${s.userTemplateMode === 'remix' ? ' is-active' : ''}`}
                  onClick={() => setUserTemplateMode('remix')}
                  title="Giữ bảng màu & nhịp cấu trúc, cho phép AI co giãn cảnh linh hoạt"
                >
                  Co giãn linh hoạt
                </button>
              </div>
              <button type="button" className="pd-utpl-change-btn" onClick={openUserTemplateGallery}>Đổi khuôn</button>
              <button
                type="button"
                className="studio-attachment-remove"
                aria-label="Bỏ khuôn đang chọn"
                title="Bỏ khuôn đang chọn"
                onClick={clearSelectedUserTemplate}
              >
                ×
              </button>
            </div>
          </div>
        );
      })() : null}
      <ComposerPreflightBar
        advisories={preflight.items}
        dismissedIds={dismissedPreflight}
        onAction={handlePreflightAction}
        onDismiss={(id) => setDismissedPreflight((prev) => (prev.includes(id) ? prev : [...prev, id]))}
      />
      {pendingAudio ? (() => {
        const pendingDur = Number(pendingAudio.duration) || 0;
        const maxVoPlanSec = 120;
        const exceedsVoCap = pendingDur > maxVoPlanSec + 0.5;
        return (
          <div className="studio-audio-route-bar" role="region" aria-label="Chọn vai trò cho file âm thanh">
            <div className="studio-audio-route-info">
              <span className="studio-audio-route-icon"><IconMusic size={13} /></span>
              <span className="studio-audio-route-name" title={pendingAudio.name}>{pendingAudio.name}</span>
              <span className="studio-audio-route-meta num">
                {pendingDur > 0 ? `${Math.round(pendingDur)}s · ` : ''}{formatFileSize(pendingAudio.sizeBytes)}
              </span>
            </div>
            <div className="studio-audio-route-actions">
              <button
                type="button"
                className="studio-audio-route-btn"
                disabled={pendingAudioBusy || busy}
                onClick={() => assignPendingAudio('vo')}
              >
                <IconMic size={12} />
                <span>{pendingAudioBusy ? 'Đang tải…' : 'Giọng đọc (VO)'}</span>
              </button>
              <button
                type="button"
                className="studio-audio-route-btn"
                disabled={pendingAudioBusy || busy}
                onClick={() => assignPendingAudio('bgm')}
              >
                <IconMusic size={12} />
                <span>Nhạc nền (BGM)</span>
              </button>
              <button
                type="button"
                className="studio-attachment-remove"
                aria-label="Hủy file âm thanh đã chọn"
                disabled={pendingAudioBusy}
                onClick={() => setPendingAudio(null)}
              >
                <IconClose size={12} />
              </button>
            </div>
            <div className={`studio-audio-route-hint${exceedsVoCap ? ' is-warn' : ''}`}>
              {exceedsVoCap
                ? `File dài ~${Math.round(pendingDur)}s, vượt giới hạn ${maxVoPlanSec}s cho Giọng đọc (VO). Cắt ngắn ≤ ${maxVoPlanSec}s hoặc chọn làm Nhạc nền (BGM) — nhạc nền tự cắt/lặp khớp video.`
                : `Giọng đọc (VO): video tự khớp đúng độ dài file (tối đa ${maxVoPlanSec}s). Nhạc nền (BGM): giữ thời lượng bạn chọn (tự lặp nếu ngắn, tự cắt mượt nếu dài).`}
            </div>
          </div>
        );
      })() : null}
      {showAttachmentsRow ? (
        <div className="studio-attachments-bar" aria-label="Tệp và âm thanh đính kèm">
          {s.customVoUploading ? (
            <div className="studio-audio-chip is-vo is-uploading" role="status">
              <span className="vp-spinner" aria-hidden="true" />
              <span className="studio-audio-chip-name num">Đang tải VO… {s.customVoUploadPct || 0}%</span>
            </div>
          ) : activeVo ? (
            <div className="studio-audio-chip is-vo" title={`Giọng đọc tải lên: ${activeVo.originalName || 'VO riêng'} (${Number(activeVo.duration || 0).toFixed(1)}s · ${(activeVo.segments || []).length} đoạn)`}>
              {voUrl ? (
                <button
                  type="button"
                  className={`studio-audio-chip-play${isVoPlaying ? ' is-playing' : ''}`}
                  aria-label={isVoPlaying ? 'Dừng nghe thử giọng đọc' : 'Nghe thử giọng đọc tải lên'}
                  title={isVoPlaying ? 'Dừng nghe thử' : 'Nghe thử'}
                  disabled={isVoLoading}
                  onClick={() => toggleDirectAudioPreview(voUrl, voKey)}
                >
                  {isVoLoading ? <span className="vp-spinner" aria-hidden="true" />
                    : isVoPlaying ? <IconPause size={10} />
                      : <IconPlay size={10} filled />}
                </button>
              ) : null}
              <button
                type="button"
                className="studio-audio-chip-trigger"
                onClick={openVoicePicker}
              >
                <IconMic size={11} />
                <span className="studio-audio-chip-name">{activeVo.originalName || 'Giọng riêng'}</span>
                <span className="studio-audio-chip-meta num">{Math.round(activeVo.duration || 0)}s</span>
                {activeVo.rhythm?.hasEmbeddedMusic ? (
                  <span className="studio-audio-chip-rhythm num" title="Phát hiện nhạc nền trong file VO — code bám nhịp trực tiếp">
                    <IconMusic size={10} />
                    <span>{activeVo.rhythm.bpm ? `${Math.round(activeVo.rhythm.bpm)} BPM` : 'Có nhạc'}</span>
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className={`studio-audio-chip-btn${showVoTranscript ? ' is-active' : ''}`}
                aria-expanded={showVoTranscript}
                title="Xem hoặc chỉnh sửa lời phụ đề cho giọng đọc tải lên"
                onClick={() => setShowVoTranscript(v => !v)}
              >
                Lời
              </button>
              <button
                type="button"
                className="studio-attachment-remove"
                aria-label="Gỡ giọng đọc tải lên"
                title="Gỡ giọng đọc tải lên"
                disabled={busy}
                onClick={() => {
                  if (isVoPlaying) stopVoicePreview();
                  clearCustomVo().catch(err => setS({ toast: err?.message || 'Không gỡ được giọng đọc.' }));
                }}
              >
                ×
              </button>
            </div>
          ) : null}
          {s.bgmUploading ? (
            <div className="studio-audio-chip is-bgm is-uploading" role="status">
              <span className="vp-spinner" aria-hidden="true" />
              <span className="studio-audio-chip-name num">Đang tải nhạc… {s.bgmUploadPct || 0}%</span>
            </div>
          ) : hasExplicitBgm ? (
            <div className="studio-audio-chip is-bgm" title={`Nhạc nền đang chọn: ${bgmName}`}>
              {bgmUrl ? (
                <button
                  type="button"
                  className={`studio-audio-chip-play${isBgmPlaying ? ' is-playing' : ''}`}
                  aria-label={isBgmPlaying ? 'Dừng nghe thử nhạc nền' : 'Nghe thử nhạc nền'}
                  title={isBgmPlaying ? 'Dừng nghe thử' : 'Nghe thử'}
                  disabled={isBgmLoading}
                  onClick={() => toggleBgmPreview(bgmUrl, bgmKey)}
                >
                  {isBgmLoading ? <span className="vp-spinner" aria-hidden="true" />
                    : isBgmPlaying ? <IconPause size={10} />
                      : <IconPlay size={10} filled />}
                </button>
              ) : null}
              <button
                type="button"
                className="studio-audio-chip-trigger"
                onClick={openBgmPicker}
              >
                <IconMusic size={11} />
                <span className="studio-audio-chip-name">{bgmName}</span>
                {bgmBpm > 0 ? <span className="studio-audio-chip-meta num">{bgmBpm} BPM</span> : null}
              </button>
              <button
                type="button"
                className="studio-attachment-remove"
                aria-label="Bỏ nhạc nền đã chọn (về Tự động)"
                title="Chuyển nhạc nền về Tự động"
                disabled={busy}
                onClick={() => {
                  if (isBgmPlaying) stopBgmPreview();
                  pickBgmSelection({ mode: 'auto' }).catch(err => setS({ toast: err?.message || 'Không đổi được nhạc nền.' }));
                }}
              >
                ×
              </button>
            </div>
          ) : null}
          {attachments.map(a => {
            const isDoc = a.kind === 'document';
            const docFmt = String(a.format || 'doc').toUpperCase();
            const chipTitle = isDoc
              ? `${a.name} (${docFmt} · ${formatFileSize(a.sizeBytes)})`
              : `${a.name} (${a.width}×${a.height}${a.kind === 'video' && a.duration ? ` · ${a.duration}s` : ''})`;
            const chipSub = isDoc
              ? `${docFmt} · ${formatFileSize(a.sizeBytes)}`
              : (a.kind === 'video' ? `VIDEO${a.duration ? ` · ${a.duration}s` : ''}` : `${a.width}×${a.height}`);
            const uploadItem = Array.isArray(s.uploadProgress?.files)
              ? (s.uploadProgress.files.find(f => f.id === a.id) || s.uploadProgress.files.find(f => f.name === a.name))
              : null;
            const uploadState = uploadItem?.status || 'ready';
            const uploadStateLabel = uploadState === 'uploading'
              ? `${uploadItem.pct ?? 0}%`
              : uploadState === 'pending'
                ? 'Chờ'
                : uploadState === 'done'
                  ? 'Đã tải'
                  : uploadState === 'error'
                    ? 'Lỗi'
                    : 'Sẵn sàng';
            return (
              <div key={a.id} className={`studio-attachment-chip${isDoc ? ' is-doc' : ''} is-${uploadState}`} title={chipTitle}>
                {isDoc ? (
                  <span className="studio-attachment-doc-badge" aria-hidden="true"><IconFileText size={14} /></span>
                ) : a.kind === 'video' ? (
                  <video src={a.previewUrl} className="studio-attachment-thumb" muted playsInline />
                ) : (
                  <img src={a.previewUrl} alt={a.name} className="studio-attachment-thumb" />
                )}
                <div className="studio-attachment-meta">
                  <span className="studio-attachment-name">{a.name}</span>
                  <span className="studio-attachment-sub">{chipSub}</span>
                </div>
                <span className={`studio-attachment-state is-${uploadState} num`}>{uploadStateLabel}</span>
                <button type="button" className="studio-attachment-remove" aria-label={`Gỡ ${a.name}`} disabled={uploadActive} onClick={() => removeAttachment(a.id)}>×</button>
              </div>
            );
          })}
        </div>
      ) : null}
      {activeVo?.warning && !showVoTranscript ? (
        <div className="studio-audio-chip-warn" role="status">
          <span>{activeVo.warning}</span>
          <button type="button" className="studio-audio-chip-btn" onClick={() => setShowVoTranscript(true)}>Nhập lời phụ đề</button>
        </div>
      ) : null}
      {activeVo && showVoTranscript ? (
        <VoTranscriptEditor
          vo={activeVo}
          s={s}
          compact
          onReplaceFile={() => replaceVoRef.current?.click()}
          onClose={() => setShowVoTranscript(false)}
        />
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT_COMPOSER_MEDIA}
        multiple
        hidden
        onChange={onPickFiles}
      />
        <div
          className="pd-composer-lead"
          onClick={() => taRef.current?.focus()}
        >
          <span className="pd-composer-lead-left">
            <span className="pd-composer-lead-dot" aria-hidden="true" />
            <IconSpark size={12} />
            <strong>{composerLeadTitle}</strong>
          </span>
          <span className={`pd-composer-lead-badge num${!isFreshOrBranch ? ' is-free' : ''}`}>
            {isFreshOrBranch ? 'Enter ↵' : (s.uiLang === 'en' ? 'AI Edit · Enter ↵' : 'Sửa AI · Enter ↵')}
          </span>
        </div>
        <div className="studio-input-row">
          <div className="studio-input-col">
            <textarea id="msg" ref={taRef} rows={2} value={draft}
              placeholder={
                attachments.length
                  ? (s.uiLang === 'en' ? 'Describe how to use the attached images, clips, or documents...' : 'Mô tả cách bạn muốn dùng ảnh, video hoặc tài liệu đính kèm…')
                  : (isFreshOrBranch
                    ? (s.uiLang === 'en' ? 'Describe your video idea, paste an article URL, or pick a 1-Click starter above...' : 'Mô tả ý tưởng video, dán link bài báo hoặc chọn mẫu 1-Click ở trên…')
                    : (s.uiLang === 'en' ? 'Request edits to scenes, script, pacing, colors, or effects...' : 'Nhập yêu cầu chỉnh sửa cảnh, lời thoại, tốc độ hoặc hiệu ứng…'))
              }
              aria-label={s.uiLang === 'en' ? 'Message input' : 'Nội dung tin nhắn'} maxLength={2400}
              title={s.uiLang === 'en' ? 'Enter to send · Shift+Enter for new line · Drop or paste images, video, docs, or audio' : 'Nhấn Enter để gửi · Shift + Enter để xuống dòng · Kéo thả hoặc dán ảnh, video, tài liệu, âm thanh'}
              onChange={e => { setDraft(e.target.value); setEditPreview(null); }}
              onPaste={onPasteMedia}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault(); doSend();
                }
              }} />
          </div>
        </div>

        <div className="pd-composer-bar" role="toolbar" aria-label="Công cụ và thiết lập nhanh">
          <div className="pd-comp-specs">
            <SpecsMenuTrigger
              fmtVal={fmtVal}
              fmtList={fmtList}
              fmtLabel={FMT_LABEL}
              durVal={durVal}
              topDurs={topDurs}
              hasCustomVo={hasCustomVo}
              voSec={voSec}
              locked={locked}
              busy={busy}
              isFreePlan={false}
              maxPlanDur={120}
              estimateCostForDuration={null}
              onSelectFormat={key => setS({ format: key })}
              onSelectDuration={v => pickAllowedDuration(v)}
            />

            <div
              className={`pd-menu-pill pd-comp-chip is-audio is-voice${hasCustomVo || (currentVoiceId && currentVoiceId !== 'none') ? ' is-custom' : ''}${isNoTts ? ' is-off' : ''}`}
              title="Chọn giọng đọc (TTS), chỉnh tốc độ hoặc tải file thu âm"
            >
              <span className="pd-audio-dot" aria-hidden="true" />
              <IconMic size={13} />
              <VoiceStudioTrigger
                id="top-cfg-voice"
                voiceValue={currentVoiceId}
                onSelectVoice={pickVoice}
                s={s}
                disabled={!!s.busy}
                openRequest={voiceOpenReq}
              />
            </div>

            <div
              className={`pd-menu-pill pd-comp-chip is-audio is-bgm${hasExplicitBgm ? ' is-custom' : ''}${isBgmOff ? ' is-off' : ''}`}
              title={isBgmOff
                ? 'Nhạc nền đang TẮT — bấm để bật lại hoặc chọn bài từ thư viện'
                : (hasExplicitBgm ? `Đang dùng nhạc nền: ${bgmName} — bấm để đổi hoặc tắt` : 'Nhạc nền tự động theo chủ đề — bấm để chọn bài riêng hoặc tắt')}
            >
              <span className="pd-audio-dot" aria-hidden="true" />
              <IconMusic size={13} off={isBgmOff} />
              <BgmStudioTrigger
                id="top-cfg-bgm"
                voiceValue={currentVoiceId}
                s={s}
                disabled={!!s.busy}
                openRequest={bgmOpenReq}
              />
            </div>

            <CaptionsMenuTrigger
              captionStyleVal={captionStyleVal}
              effectiveCaptionsOn={effectiveCaptionsOn}
              styles={CAPTION_STYLES}
              isNoTts={isNoTts}
              busy={busy}
              onSelectCaptionStyle={val => pickCaptionsSelection(val).catch(err => setS({ toast: err?.message || 'Không đổi được phụ đề.' }))}
            />

            <GenreMenuTrigger
              genreVal={genreVal}
              genres={SCRIPT_GENRES}
              locked={locked}
              busy={busy}
              onSelectGenre={id => setS({ scriptGenre: id })}
            />

            <StyleMenuTrigger
              styleVal={styleVal}
              activeStylePreset={activeStylePreset}
              presetGroups={STYLE_PRESET_GROUPS}
              projectDesigns={projectDesigns}
              busy={busy}
              onSelectStyle={pickStyle}
            />
          </div>

          {activeStylePreset?.is3D ? (
            <div className="pd-style-3d-notice" role="status" aria-live="polite">
              <IconAlertTriangle size={12} />
              <span><strong>3D (Beta):</strong> Video 3D xử lý lâu hơn video bình thường.</span>
            </div>
          ) : null}

          <div className="pd-comp-actions">
            <div className="pd-comp-tools">
              {(!s.id || s.hasVideo) ? (
                <button
                  type="button"
                  className={'pd-tool-btn has-label' + (s.selectedUserTemplate?.id ? ' has-files' : '')}
                  title={s.uiLang === 'en' ? 'Pick a saved video template to reuse its layout & style' : 'Chọn Khuôn Video bạn đã lưu để nhân bản nội dung mới'}
                  aria-label={s.uiLang === 'en' ? 'Templates' : 'Chọn khuôn video'}
                  disabled={busy}
                  onClick={openUserTemplateGallery}
                >
                  <IconTemplate size={13} />
                  <span>{s.uiLang === 'en' ? 'Templates' : 'Khuôn mẫu'}</span>
                  {(s.userTemplates || []).length ? <span className="studio-attach-badge num">{s.userTemplates.length}</span> : null}
                </button>
              ) : null}
              <button
                type="button"
                className={'pd-tool-btn has-label' + (attachments.length || pendingAudio ? ' has-files' : '')}
                title={s.uiLang === 'en' ? 'Attach images, videos, documents, or audio (MP3, WAV, M4A, PDF, PNG, MP4...)' : 'Đính kèm ảnh, video, tài liệu hoặc âm thanh (MP3, WAV, M4A, PDF, PNG, MP4…)'}
                aria-label={s.uiLang === 'en' ? 'Attach files or audio' : 'Đính kèm tệp hoặc âm thanh'}
                disabled={uploadActive || pendingAudioBusy}
                onClick={() => fileRef.current?.click()}
              >
                <IconPlus size={13} />
                <span>{s.uiLang === 'en' ? 'Attach' : 'Đính kèm'}</span>
                {attachments.length ? <span className="studio-attach-badge num">{attachments.length}</span> : null}
              </button>
            </div>

            {busy ? (
              <button type="button" className="pd-stop-btn stop" onClick={cancelNow} disabled={stopping}>
                {stopping ? (s.uiLang === 'en' ? 'Stopping...' : 'Đang dừng…') : (s.uiLang === 'en' ? 'Stop' : 'Dừng')}
              </button>
            ) : (
              <button
                type="button"
                className={'pd-send-btn' + (canSendNow ? ' active' : '')}
                onClick={doSend}
                disabled={(!draft.trim() && !attachments.length) || estimating || uploadActive}
                aria-label={sendCtaLabel}
                title={`${sendCtaLabel} (Enter · Shift+Enter xuống dòng)`}
              >
                <span>{sendCtaLabel}</span>
                <IconArrowUp size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
    {near ? (
      <div className="composer-foot-meta">
        <span className="ccount mono num">{draft.length}/2400</span>
      </div>
    ) : null}
  </div>);
}
