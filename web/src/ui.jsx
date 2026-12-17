/* Atoms UI (spec §3.1 + huong-dan-thiet-ke-chat-delyai.md mục 7). Mọi text qua JSX - React tự escape.
   Quy ước tài liệu: AI KHÔNG có bong bóng (trải full cột, spark logo đánh dấu), nhãn bước bằng tiếng
   người dùng, không emoji, không mũi tên, không nhãn hoa giãn cách. */
import { memo, useState, useMemo, useRef, useEffect } from 'react';
import { NAMES, useS, setS, answerQuestion, selectProject } from './state.mjs';
import { useShallowSelector } from './storeHooks.mjs';
import { api } from './api.mjs';
import { formatFileSize } from './media-upload.mjs';
import { IconSpark, IconFilm, IconFileText, IconCheck, IconSliders, IconCopy, IconDownload, IconChevronDown, IconFolder, IconPlay } from './Icons.jsx';
import { AGENT_TEAM, AgentMascot, pickAgentForText } from './AgentMascots.jsx';
import { FormattedTokenText } from './TokenStreamCard.jsx';
import {
  computeLiveStreamMetrics,
  computePipelineProgress,
  getStepDisplayStream,
  resolveAgentIdForStep,
} from './tokenStreamFormat.mjs';

export const Spinner = () => <span className="spin" role="status" aria-label="đang chạy" />;
export const Chip = ({ children, tone = '', title }) => <span className={'chip ' + tone} title={title}>{children}</span>;
export const Toast = ({ text }) => text ? <div className="toast" role="status">{text}</div> : null;

/* Nhãn bước = tiếng người dùng hiểu (bảng mục 7 của tài liệu), không dùng tên nội bộ hay emoji.
   Bước nào sửa lại được thì ghi điểm rebuild: make_voice → 'tts', write_code → 'code'. */
export const TOOL_LABEL = {
  ask_user: 'Hỏi bạn để hoàn thiện yêu cầu',
  build_video: 'Chuẩn bị dựng',
  write_storyboard: 'Chia cảnh và viết lời',
  make_voice: 'Tạo giọng đọc',
  build_timeline: 'Căn nhịp lời đọc',
  write_code: 'Dựng cảnh',
  check_project: 'Kiểm tra và sửa',
  render_video: 'Xuất video',
  revise_project: 'Chỉnh sửa theo yêu cầu',
  finish: 'Hoàn tất',
};
export const RETRY_FROM = { make_voice: 'tts', write_code: 'code' };

const fmtMs = ms => ms == null ? '' : ms < 1000 ? '<1 giây' : ms < 60000 ? `${Math.round(ms / 1000)} giây`
  : `${Math.floor(ms / 60000)} phút ${Math.round((ms % 60000) / 1000)} giây`;
const fmtElapsed = at => fmtMs(Date.now() - at);

/* ĐỘ DÀI VIDEO ĐO ĐƯỢC, không phải số người dùng yêu cầu. render.seconds là số đo từ tệp đã xuất,
   durationDrift.got là số đo từ timeline khi chưa xuất. Trước 17/10 thẻ kết quả in meta.duration
   ("30s") ngay cạnh một player đang chạy 0:44 - con số nói sai về chính sản phẩm vừa làm ra. */
export const durationReadout = m => {
  const r = +m?.render?.seconds, d = +m?.durationDrift?.got, want = +m?.duration || null;
  const got = r > 0 ? r : d > 0 ? d : null;
  /* Nguồn đo phải nói ĐÚNG, không phải một nhãn chung: số lấy từ timeline thì chưa hề có tệp MP4,
     mà ghi "đo từ tệp xuất" là bịa thêm một bước đã làm. */
  const src = r > 0 ? 'mp4' : d > 0 ? 'timeline' : null;
  return { got, want, src, differs: !!got && !!want && Math.abs(got - want) >= .5 };
};
export const durationSource = d => d.src === 'mp4' ? 'đo từ tệp MP4 đã xuất' : d.src === 'timeline' ? 'đo từ timeline · chưa xuất MP4' : 'chưa có bản dựng để đo';
export const fmtSec = v => (+v).toFixed(1).replace(/\.0$/, '') + 's';
/* Thời lượng ĐẶT HÀNG là mức mục tiêu, không phải cam kết từng giây: lời đọc quyết định độ dài video,
   nên UI phải nói "~30s" ở mọi chỗ thuộc về yêu cầu, còn con số chính xác tuyệt đối chỉ dành cho số
   ĐO được trên tệp. Trộn hai loại này là nguyên nhân một đơn hàng 30s bị đọc thành "hỏng". */
export const approxSec = v => '~' + (+v) + 's';
/* "Còn dở" là MỘT luật dùng chung cho sidebar và khung chat. Trước đây nút "chạy tiếp" chỉ sống ở
   Sidebar.jsx trong khi chính câu chữ của agent trong chat lại bảo "bấm Chạy tiếp" - và trên màn hẹp
   thì sidebar nằm sau nút Menu, nên người dùng đọc lời mời mà không thấy cái nào để bấm (đo 17/10). */
export const isStuck = st => !!st && !['ready', 'running', 'needs_fix', 'needs_qa_fix', 'error', 'imported', 'awaiting_input'].includes(st);

/* Khối tiến trình (mục 7): 4 trạng thái - chờ (không render), đang chạy (spark + giờ đã trôi),
   hoàn tất (tích xanh + thời gian), lỗi (chéo đỏ + giải thích + Thử lại bước này khi sửa được).
   aria-live="polite": trình đọc màn hình nghe theo BƯỚC, không theo token. */
export const ActivityBlock = ({ actions, onRetry }) => {
  const list = (actions || []).filter(a => a.tool !== 'finish' || a.ok === false);
  if (!list.length) return null;
  return (<ol className="act">{list.map((a, i) => {
    const st = a.ok === true ? 'done' : a.ok === false ? 'err' : 'run';
    return (<li key={i} className={'act-row ' + st}>
      {st === 'run' ? <Spinner /> : <span className={'act-ic ' + st} aria-hidden="true" />}
      <span className="act-lb">{TOOL_LABEL[a.tool] || a.tool}</span>
      {st === 'run' && a.at ? <span className="act-ms mono">{fmtElapsed(a.at)}</span> : null}
      {st === 'done' && a.ms > 0 ? <span className="act-ms mono">{fmtMs(a.ms)}</span> : null}
      {st === 'err' ? (<>
        <span className="act-note">{a.note || 'Bước chưa xong, xem Chi tiết.'}</span>
        {RETRY_FROM[a.tool] && onRetry
          ? <button className="chip retry" onClick={() => onRetry(RETRY_FROM[a.tool])}>Thử lại bước này</button> : null}
      </>) : null}
    </li>);
  })}</ol>);
};

/* =====================================================================
   Claude-Style Segmented Thinking Stream ("suy nghĩ 1 đoạn xong đóng lại")
   ===================================================================== */
export function splitIntoThoughtSegments(text, isStreaming) {
  if (!text || !text.trim()) return [];
  const raw = text.trim();
  
  let parts = raw.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
  
  if (parts.length === 1 && parts[0].length > 180) {
    const sentences = parts[0].match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [parts[0]];
    const grouped = [];
    let current = '';
    for (const s of sentences) {
      if ((current + s).length > 160 && current.length > 50) {
        grouped.push(current.trim());
        current = s;
      } else {
        current += s;
      }
    }
    if (current.trim()) grouped.push(current.trim());
    if (grouped.length > 1) parts = grouped;
  }

  return parts.map((body, idx) => {
    const isLast = idx === parts.length - 1;
    const cleanLines = body.split('\n')
      .map(l => l.replace(/^[-*#\d.{}[\]"'\s]+/, '').replace(/["',:]+$/, '').trim())
      .filter(l => l.length > 2);
    const summaryCandidate = cleanLines[0] || '';
    const summary = summaryCandidate.length > 80 ? summaryCandidate.slice(0, 76) + '…' : summaryCandidate;
    return {
      id: `thought-${idx}`,
      idx: idx + 1,
      summary: summary || `Phân tích bước ${idx + 1}`,
      body,
      isLast,
      isComplete: !isStreaming || !isLast,
      isActive: isStreaming && isLast
    };
  });
}

const AGENT_BY_ID_UI = Object.fromEntries(AGENT_TEAM.map(ag => [ag.id, ag]));

function PipelineTelemetryHeader({
  isStreaming,
  isErrState,
  statusText,
  statusCls,
  tps,
  elapsedLabel,
  hdrDotClass,
  hdrLabel,
  tokCount,
  doneCount,
  totalCount,
  bpm,
  durationSec,
  headerAgent,
  pct,
}) {
  const idleLeftMeta = [
    bpm > 0 ? `${bpm} BPM` : null,
    durationSec > 0 ? `${Math.round(durationSec)}s` : null,
  ].filter(Boolean).join(' · ') || 'Pipeline';

  const leftTelemetry = tokCount > 0
    ? `~${tokCount.toLocaleString('en-US')} tokens${isStreaming && totalCount > 0 ? ` · ${doneCount}/${totalCount} bước` : ''}`
    : isStreaming
      ? `${totalCount > 0 ? `${doneCount}/${totalCount} bước · ` : ''}${elapsedLabel}`
      : idleLeftMeta;

  const rightTelemetry = isStreaming
    ? (headerAgent ? `${headerAgent.name} · ${headerAgent.role}` : 'Đang xử lý')
    : `${doneCount}/${Math.max(1, totalCount)} bước`;

  return (
    <div className="pd-pipe-hdr">
      <div className="pd-pipe-hdr-row">
        <div className="pd-ai-orb is-sm" aria-hidden="true">
          <IconSpark size={12} />
        </div>
        <strong className="pd-pipe-title">Delyai AI</strong>
        <span className={`pd-stream-status ${statusCls}`}>{statusText}</span>
        {isStreaming ? (
          <span className={`pd-tps-pill num${tps === 0 ? ' is-paused' : ''}`}>
            <span className="pd-tps-bar" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span>{tps > 0 ? `${tps} tok/s` : elapsedLabel}</span>
          </span>
        ) : (
          <span className="pd-pipe-meta num">
            <span className={`pd-pipe-dot ${hdrDotClass}`} aria-hidden="true" />
            <span>{hdrLabel}</span>
          </span>
        )}
      </div>

      <div className="pd-pipe-telemetry num">
        <span className="pd-pipe-telemetry-left">{leftTelemetry}</span>
        <span className="pd-pipe-telemetry-agent">
          {isStreaming && headerAgent ? (
            <span
              className="pd-token-agent-dot"
              style={{ background: headerAgent.color }}
              aria-hidden="true"
            />
          ) : null}
          <span>{rightTelemetry}</span>
        </span>
      </div>

      <div className="pd-pipe-progress-track">
        <div
          className={`pd-pipe-progress-fill${isStreaming ? ' is-streaming' : ''}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ClaudeThinkingStream({
  steps = [],
  text = '',
  codeLive = '',
  streamChars = 0,
  projectId = null,
  isStreaming = false,
  elapsedSec = 0,
  tokLive = false,
  activeAgent = null,
  bpm = 0,
  durationSec = 0,
  liveStage = '',
  actions = [],
  onRetry,
  initialOpen = false
}) {
  const [toggled, setToggled] = useState({});
  const [tps, setTps] = useState(0);
  const activeBodyRef = useRef(null);
  const rateSampleRef = useRef({ projectId: null, lastLen: 0, samples: [] });

  useEffect(() => {
    setToggled({});
  }, [projectId]);

  const activeStep = steps?.find(s => s.status === 'active');
  const activeCodeTail = activeStep?.stage === 'code' ? codeLive : '';

  useEffect(() => {
    if (activeStep && isStreaming && activeBodyRef.current) {
      activeBodyRef.current.scrollTop = activeBodyRef.current.scrollHeight;
    }
  }, [activeStep?.id, activeStep?.text, activeStep?.code, activeCodeTail, isStreaming]);

  const segments = useMemo(() => splitIntoThoughtSegments(text, isStreaming), [text, isStreaming]);
  const progress = useMemo(() => computePipelineProgress(steps, isStreaming), [steps, isStreaming]);
  const metrics = useMemo(
    () => computeLiveStreamMetrics({ streamChars, think: text, codeLive, steps }),
    [streamChars, text, codeLive, steps],
  );
  const charTotal = metrics.totalChars;

  useEffect(() => {
    if (!isStreaming) {
      setTps(0);
      rateSampleRef.current = { projectId: projectId || null, lastLen: 0, samples: [] };
      return undefined;
    }
    const now = Date.now();
    const state = rateSampleRef.current;
    if (state.projectId !== (projectId || null)) {
      state.projectId = projectId || null;
      state.lastLen = charTotal;
      state.samples = [];
    }
    const deltaChars = Math.max(0, charTotal - state.lastLen);
    state.lastLen = charTotal;
    if (deltaChars > 0) {
      state.samples.push({ at: now, tokens: Math.max(1, deltaChars / 4) });
    }
    const cutoff = now - 2500;
    state.samples = state.samples.filter(item => item.at >= cutoff);
    if (state.samples.length > 0) {
      const sumTokens = state.samples.reduce((acc, item) => acc + item.tokens, 0);
      const spanSec = Math.max(0.4, (now - state.samples[0].at) / 1000);
      setTps(Math.max(1, Math.round(sumTokens / spanSec)));
    } else {
      setTps(0);
    }

    const idleReset = window.setTimeout(() => setTps(0), 2200);
    return () => window.clearTimeout(idleReset);
  }, [isStreaming, charTotal, projectId]);

  const handleToggle = (id, defaultOpen) => {
    setToggled(prev => ({
      ...prev,
      [id]: prev[id] !== undefined ? !prev[id] : !defaultOpen
    }));
  };

  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
  const headerAgent = activeAgent
    ? (AGENT_BY_ID_UI[activeAgent.id] || activeAgent)
    : activeStep
      ? (AGENT_BY_ID_UI[resolveAgentIdForStep(activeStep)] || AGENT_TEAM[0])
      : AGENT_TEAM[0];

  // 1. PRIMARY MODE: Render streamSteps inside unified Pipeline Card
  if (steps && steps.length > 0) {
    const isErrState = !isStreaming && progress.errCount > 0;
    const statusText = isStreaming ? 'LIVE' : (isErrState ? 'LỖI' : 'HOÀN TẤT');
    const statusCls = isStreaming ? 'is-live' : (isErrState ? 'is-err' : 'is-done');
    const hdrLabel = progress.errCount > 0
      ? `Cần xem · ${progress.errCount} lỗi`
      : `Hoàn tất · ${progress.doneCount}/${progress.totalCount}${progress.totalSec > 0 ? ` · ${progress.totalSec}s` : ''}`;
    const hdrDotClass = isErrState ? 'is-err' : 'is-done';

    return (
      <div className="claude-thinking-container pd-pipe-card" role="region" aria-label="Tiến trình xử lý chi tiết">
        <PipelineTelemetryHeader
          isStreaming={isStreaming}
          isErrState={isErrState}
          statusText={statusText}
          statusCls={statusCls}
          tps={tps}
          elapsedLabel={elapsedLabel}
          hdrDotClass={hdrDotClass}
          hdrLabel={hdrLabel}
          tokCount={metrics.tokCount}
          doneCount={progress.doneCount}
          totalCount={progress.totalCount}
          bpm={bpm}
          durationSec={durationSec}
          headerAgent={headerAgent}
          pct={progress.pct}
        />

        <div className="pd-pipe-list">
          {steps.map((step) => {
            const isActive = step.status === 'active';
            const isErr = step.status === 'error';
            const defaultOpen = isActive || isErr;
            const isOpen = toggled[step.id] !== undefined ? toggled[step.id] : defaultOpen;
            const stepAgent = AGENT_BY_ID_UI[resolveAgentIdForStep(step)] || AGENT_TEAM[0];
            const streamInfo = getStepDisplayStream(step, {
              isActive,
              liveCodeFallback: step.stage === 'code' ? codeLive : '',
            });
            const liveBadgeText = Number.isFinite(step.pct)
              ? `${Math.round(Math.max(0, Math.min(1, step.pct)) * 100)}%`
              : streamInfo.tokCount > 0
                ? `~${streamInfo.tokCount} tok`
                : 'Đang chạy';
            const stepTitle = step.stage && step.stage !== 'agent' && NAMES[step.stage]
              ? NAMES[step.stage]
              : step.title;

            return (
              <div
                key={step.id}
                className={`claude-thought-item is-${step.status} ${step.isCode ? 'is-code-step' : ''}`}
              >
                <div
                  className="claude-thought-header"
                  onClick={() => handleToggle(step.id, defaultOpen)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggle(step.id, defaultOpen)}
                  aria-expanded={isOpen}
                  title={isOpen ? 'Bấm để thu gọn bước này' : 'Bấm để xem chi tiết bước này'}
                >
                  <div className="claude-thought-left">
                    {isActive ? (
                      <span className="claude-pulse-circle" title="Đang xử lý…" />
                    ) : isErr ? (
                      <span className="claude-check-circle is-err" title="Có lỗi">
                        ×
                      </span>
                    ) : (
                      <span className="claude-check-circle is-done" title="Đã hoàn thành">
                        <IconCheck size={9} />
                      </span>
                    )}
                    <span
                      className="pd-step-ag-dot"
                      style={{ background: stepAgent.color }}
                      title={`${stepAgent.name} · ${stepAgent.role}`}
                      aria-hidden="true"
                    />
                    <span className="claude-thought-title">{stepTitle}</span>
                    {step.detail ? (
                      <span className="claude-thought-detail">
                        <span className="claude-thought-sep">·</span> {step.detail}
                      </span>
                    ) : null}
                  </div>

                  <div className="claude-thought-right">
                    {step.durationSec != null ? (
                      <span className="claude-thought-time num">{step.durationSec}s</span>
                    ) : isActive ? (
                      <span className="claude-thought-live-badge num">
                        {liveBadgeText}
                      </span>
                    ) : null}
                    <span className={`claude-thought-arrow ${isOpen ? 'is-open' : ''}`}>›</span>
                  </div>
                </div>

                {isOpen ? (
                  <div className="claude-thought-body">
                    {streamInfo.hasStream ? (
                      <>
                        {!isActive && step.detail ? (
                          <div className="pd-step-detail-summary">
                            <FormattedTokenText text={step.detail} />
                          </div>
                        ) : null}
                        <div
                          className={`pd-step-stream-box${isActive ? ' is-live' : ''}`}
                          ref={isActive ? activeBodyRef : null}
                          aria-live={isActive ? 'polite' : 'off'}
                        >
                          <div className="claude-step-text-content mono">
                            <FormattedTokenText text={streamInfo.text} />
                            {isActive ? <span className="pd-plasma-caret" aria-hidden="true" /> : null}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="claude-step-text-container">
                        <div className={isActive ? 'claude-step-text-waiting' : 'claude-step-text-content mono'}>
                          <FormattedTokenText
                            text={
                              isActive
                                ? (step.detail || 'Đang phân tích và xử lý dữ liệu thời gian thực…')
                                : isErr
                                  ? (step.detail || 'Bước xử lý gặp lỗi.')
                                  : (step.detail || 'Đã hoàn tất bước xử lý.')
                            }
                          />
                          {isActive ? <span className="pd-plasma-caret" aria-hidden="true" /> : null}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. FALLBACK MODE: Split text into thought segments if steps not available
  if (segments.length > 0) {
    const doneSegs = segments.filter(sg => sg.isComplete).length;
    const fallbackPct = isStreaming
      ? Math.max(15, Math.round(((doneSegs + 0.35) / segments.length) * 100))
      : 100;
    return (
      <div className="claude-thinking-container pd-pipe-card pd-pipe-fallback" role="region" aria-label="Luồng suy nghĩ của AI">
        <PipelineTelemetryHeader
          isStreaming={isStreaming}
          isErrState={false}
          statusText={isStreaming ? 'LIVE' : 'HOÀN TẤT'}
          statusCls={isStreaming ? 'is-live' : 'is-done'}
          tps={tps}
          elapsedLabel={elapsedLabel}
          hdrDotClass="is-done"
          hdrLabel={`Hoàn tất · ${segments.length} mục`}
          tokCount={metrics.tokCount}
          doneCount={doneSegs}
          totalCount={segments.length}
          bpm={bpm}
          durationSec={durationSec}
          headerAgent={headerAgent}
          pct={fallbackPct}
        />
        <div className="pd-pipe-list">
          {segments.map((seg) => {
            const defaultOpen = seg.isActive;
            const isOpen = toggled[seg.id] !== undefined ? toggled[seg.id] : defaultOpen;

            return (
              <div key={seg.id} className={`claude-thought-item ${seg.isActive ? 'is-active' : 'is-done'}`}>
                <div
                  className="claude-thought-header"
                  onClick={() => handleToggle(seg.id, defaultOpen)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && handleToggle(seg.id, defaultOpen)}
                  aria-expanded={isOpen}
                >
                  <div className="claude-thought-left">
                    {seg.isActive ? (
                      <span className="claude-pulse-circle" title="Đang suy nghĩ..." />
                    ) : (
                      <span className="claude-check-circle is-done" title="Đã phân tích xong">
                        <IconCheck size={9} />
                      </span>
                    )}
                    <span className="claude-thought-summary">{seg.summary}</span>
                  </div>
                  <span className={`claude-thought-arrow ${isOpen ? 'is-open' : ''}`}>›</span>
                </div>

                {isOpen ? (
                  <div className="claude-thought-body">
                    <div className={`pd-step-stream-box${seg.isActive ? ' is-live' : ''}`}>
                      <div className="claude-step-text-content mono">
                        <FormattedTokenText text={seg.body} />
                        {seg.isActive ? <span className="pd-plasma-caret" aria-hidden="true" /> : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 3. FALLBACK MODE: Actions & live stage during streaming before thoughts arrive
  if (isStreaming) {
    const activeStageText = liveStage || (tokLive ? 'Đang truyền luồng dữ liệu…' : 'DelyDir: Đang phân tích và xử lý yêu cầu…');
    return (
      <div className="claude-thinking-container pd-pipe-card pd-pipe-fallback" role="region" aria-label="Tiến trình phân tích của AI">
        <PipelineTelemetryHeader
          isStreaming={true}
          isErrState={false}
          statusText="LIVE"
          statusCls="is-live"
          tps={tps}
          elapsedLabel={elapsedLabel}
          hdrDotClass="is-done"
          hdrLabel="Đang chạy"
          tokCount={metrics.tokCount}
          doneCount={(actions || []).length}
          totalCount={Math.max(1, (actions || []).length + 1)}
          bpm={bpm}
          durationSec={durationSec}
          headerAgent={headerAgent}
          pct={18}
        />
        <div className="pd-pipe-list">
          {(actions || []).map((act, idx) => (
            <div key={idx} className="claude-thought-item is-done">
              <div className="claude-thought-header">
                <div className="claude-thought-left">
                  <span className="claude-check-circle is-done"><IconCheck size={9} /></span>
                  <span className="claude-thought-summary">{act.why || `Hoàn tất bước ${act.tool}`}</span>
                </div>
                <span className="claude-thought-arrow">›</span>
              </div>
            </div>
          ))}
          <div className="claude-thought-item is-active">
            <div className="claude-thought-header">
              <div className="claude-thought-left">
                <span className="claude-pulse-circle" />
                <span className="claude-thought-summary">{activeStageText}</span>
              </div>
              <span className="claude-thought-arrow is-open">›</span>
            </div>
            <div className="claude-thought-body">
              <div className="claude-step-text-waiting">
                <span>Đang thu thập và phân tích dữ liệu thời gian thực…</span>
                <span className="pd-plasma-caret" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

/* Claude-Style Code Card with Copy, Live Stream & Collapse/Expand support */
export function ClaudeCodeCard({ code, lang = 'javascript', isStreaming = false, initialOpen = true }) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [copied, setCopied] = useState(false);
  const codeEndRef = useRef(null);

  useEffect(() => {
    if (isStreaming && isOpen && codeEndRef.current) {
      codeEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [code, isStreaming, isOpen]);

  const copy = (e) => {
    e.stopPropagation();
    try {
      navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  const toggle = () => setIsOpen(prev => !prev);

  const cleanLang = (lang || '').toLowerCase();
  const displayLang = cleanLang === 'js' || cleanLang === 'javascript' ? 'JavaScript' : cleanLang === 'html' ? 'HTML' : cleanLang === 'json' ? 'JSON' : (lang || 'CODE').toUpperCase();
  const lineCount = (code || '').split('\n').length;

  return (
    <div className={`claude-code-card ${isOpen ? 'is-open' : 'is-collapsed'}`}>
      <div
        className="claude-code-header"
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && toggle()}
        aria-expanded={isOpen}
        title={isOpen ? 'Bấm để thu gọn mã' : 'Bấm để mở rộng mã'}
      >
        <div className="claude-code-left">
          <span className={`claude-code-arrow ${isOpen ? 'is-open' : ''}`}>›</span>
          <span className="claude-code-lang">
            {isStreaming ? <span className="claude-live-dot" /> : null}
            <span>{displayLang}</span>
            <span className="claude-code-lines">{lineCount} dòng</span>
            {isStreaming ? <small className="claude-code-streaming-note">Đang sinh mã trực tiếp…</small> : null}
          </span>
        </div>
        <div className="claude-code-right">
          <button
            type="button"
            className={`claude-code-copy-btn ${copied ? 'is-copied' : ''}`}
            onClick={copy}
            title="Sao chép mã"
          >
            {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
            <span>{copied ? 'Đã sao chép' : 'Copy'}</span>
          </button>
          <span className="claude-code-toggle-hint">{isOpen ? 'Thu gọn' : 'Mở mã'}</span>
        </div>
      </div>
      {isOpen ? (
        <div className="claude-code-body custom-scrollbar mono">
          {highlightSyntaxHtml(code, lang)}
          {isStreaming ? <span ref={codeEndRef} className="claude-stream-cursor">▋</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export const ThinkingBlock = ({ text, open: initialOpen = false }) => {
  return <ClaudeThinkingStream text={text} isStreaming={false} initialOpen={initialOpen} />;
};

export const SkillChips = ({ skills }) => !skills?.length ? null :
  (<div className="skills">Kỹ năng · {skills.map(s => <Chip key={s.id}>{s.label}</Chip>)}</div>);

export const StepList = ({ steps = [] }) => steps.length ? (
  <ol className="act">{steps.map((step, i) => <li key={i}>{step.title || step}</li>)}</ol>
) : null;

export const TechnicalDetails = ({ children }) => (
  <details><summary>Chi tiết kỹ thuật</summary>{children}</details>
);

/* Parse inline: bold, italic, inline code, links, and clickable scene jump pills */
function parseInline(text, onJumpScene) {
  if (!text) return null;
  const inlineRegex = /(\*\*.*?\*\*|\*.*?\*|`.*?`|(?:Cảnh|cảnh|S0?)\s*\d+|https?:\/\/[^\s]+)/g;
  const elements = [];
  let lastIdx = 0;
  let match;
  let key = 0;

  while ((match = inlineRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      elements.push(text.slice(lastIdx, match.index));
    }
    const val = match[0];
    if (val.startsWith('**') && val.endsWith('**')) {
      const inner = val.slice(2, -2);
      const sceneMatch = inner.match(/^(?:Cảnh|cảnh|S0?)\s*(\d+)$/i);
      if (sceneMatch) {
        const num = parseInt(sceneMatch[1], 10);
        elements.push(
          <button key={key++} type="button" className="scene-jump-pill bold" onClick={() => onJumpScene?.(num)} title={`Nhảy đến Cảnh ${num} trên timeline`}>
            <IconFilm size={11} /> <strong>Cảnh {num}</strong>
          </button>
        );
      } else {
        elements.push(<strong key={key++}>{inner}</strong>);
      }
    } else if (val.startsWith('*') && val.endsWith('*')) {
      elements.push(<em key={key++}>{val.slice(1, -1)}</em>);
    } else if (val.startsWith('`') && val.endsWith('`')) {
      elements.push(<code key={key++} className="chat-inline-code mono">{val.slice(1, -1)}</code>);
    } else if (/^(?:Cảnh|cảnh|S0?)\s*(\d+)$/i.test(val)) {
      const numMatch = val.match(/\d+/);
      const num = numMatch ? parseInt(numMatch[0], 10) : 1;
      elements.push(
        <button key={key++} type="button" className="scene-jump-pill" onClick={() => onJumpScene?.(num)} title={`Nhảy đến Cảnh ${num} trên timeline`}>
          <IconFilm size={11} /> <span>Cảnh {num}</span>
        </button>
      );
    } else if (val.startsWith('http')) {
      elements.push(<a key={key++} href={val} target="_blank" rel="noopener noreferrer" className="chat-link">{val}</a>);
    } else {
      elements.push(val);
    }
    lastIdx = inlineRegex.lastIndex;
  }
  if (lastIdx < text.length) {
    elements.push(text.slice(lastIdx));
  }
  return elements;
}

export function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    try {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };
  return (
    <button key="copy" type="button" className="chat-code-action-btn" onClick={copy} title="Sao chép toàn bộ mã">
      {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
      <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
    </button>
  );
}

export function DownloadButton({ text, lang = 'json' }) {
  const [downloaded, setDownloaded] = useState(false);
  const download = () => {
    try {
      const ext = lang === 'json' ? 'json' : (lang === 'javascript' || lang === 'js') ? 'js' : 'txt';
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `script.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 1600);
    } catch {}
  };
  return (
    <button key="download" type="button" className="chat-code-action-btn" onClick={download} title="Tải mã xuống máy">
      {downloaded ? <IconCheck size={12} /> : <IconDownload size={12} />}
      <span>{downloaded ? 'Đã tải' : 'Tải xuống'}</span>
    </button>
  );
}

export function highlightSyntaxHtml(code, lang) {
  const lines = code.split('\n');
  return lines.map((rawLine, idx) => {
    let formatted = rawLine
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    if (lang === 'json') {
      formatted = formatted
        .replace(/(".*?")(\s*:)/g, '<span class="syn-key">$1</span>$2')
        .replace(/:\s*(".*?")/g, ': <span class="syn-str">$1</span>')
        .replace(/:\s*(\b\d+(?:\.\d+)?\b)/g, ': <span class="syn-num">$1</span>')
        .replace(/:\s*(true|false|null)\b/g, ': <span class="syn-kw">$1</span>');
    } else {
      formatted = formatted
        .replace(/(\/\/[^\n]*)/g, '<span class="syn-com">$1</span>')
        .replace(/\b(function|const|let|var|return|if|else|for|while|new|async|await)\b/g, '<span class="syn-kw">$1</span>')
        .replace(/\b(V\.kit\.\w+|ctx\.\w+|gsap\.utils\.\w+|Math\.\w+)\b/g, '<span class="syn-obj">$1</span>')
        .replace(/(".*?"|'.*?'|`.*?`)/g, '<span class="syn-str">$1</span>')
        .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="syn-num">$1</span>');
    }
    return (
      <div key={idx} className="code-line">
        <span className="code-gutter-num">{idx + 1}</span>
        <span className="code-line-content" dangerouslySetInnerHTML={{ __html: formatted || ' ' }} />
      </div>
    );
  });
}

export function buildProjectPlan(s) {
  const dur = +(s.duration || s.meta?.duration || 30);
  const title = s.meta?.title || s.storyboard?.title || 'Dự án video AI';
  const scenes = s.timeline?.scenes || s.storyboard?.scenes || [];

  let hookEnd = 5;
  let bodyEnd = 12;
  if (dur > 30) {
    hookEnd = scenes[0]?.dur ? Math.round(scenes[0].dur) : Math.round(dur * 0.12);
    bodyEnd = Math.round(dur * 0.85);
  } else {
    hookEnd = Math.min(5, Math.round(dur * 0.25));
    bodyEnd = Math.min(12, Math.round(dur * 0.8));
  }

  const hookName = scenes[0]?.name 
    ? `${scenes[0].name} - Hiệu ứng chuyển động mạnh thu hút`
    : 'Hook (Intro) - Hiệu ứng chuyển động mạnh thu hút người xem';
  const bodyName = scenes.length > 2 
    ? `Trình bày chi tiết dữ liệu & animation (${scenes.length - 2} phân cảnh)` 
    : 'Hiển thị UI sản phẩm & dữ liệu chính';
  const outroName = scenes[scenes.length - 1]?.name 
    ? `${scenes[scenes.length - 1].name} - Logo & CTA`
    : 'Logo thương hiệu và nút kêu gọi CTA';

  const firstScenes = scenes.slice(0, 3).map((sc, i) => ({
    track: 'Scene',
    start: +(sc.start || 0).toFixed(1),
    end: +((sc.start || 0) + (sc.dur || 5)).toFixed(1),
    name: sc.name || `s${i + 1}`,
    preset: sc.preset || (i === 0 ? 'intro_zoom' : 'kinetic_flow')
  }));

  const sampleTimeline = firstScenes.length ? [
    ...firstScenes,
    { track: 'Text', content: title.slice(0, 24).toUpperCase(), animation: 'fade_up' },
    { track: 'Audio', bgm: 'synthwave.mp3' }
  ] : [
    { track: 'Scene', start: 0, end: hookEnd, preset: 'intro_zoom' },
    { track: 'Text', content: 'AI VIDEO', animation: 'fade_up' },
    { track: 'Audio', bgm: 'synthwave.mp3' }
  ];

  const codeObj = {
    project_id: s.id ? (s.id.length > 26 ? s.id.slice(0, 24) + '…' : s.id) : 'delyal-vid-01',
    fps: s.timeline?.fps || 30,
    resolution: s.format === 'tiktok' ? '1080x1920' : (s.format === 'youtube' ? '1920x1080' : '1080x1080'),
    timeline: sampleTimeline
  };

  const codeJson = JSON.stringify(codeObj, null, 2);

  return {
    dur,
    title,
    hookEnd,
    bodyEnd,
    hookName,
    bodyName,
    outroName,
    codeJson,
    scenesCount: scenes.length
  };
}

export function StudioAnalysisPlanCard({ s }) {
  const [open, setOpen] = useState(true);
  const plan = buildProjectPlan(s);
  const isBusy = !!s.busy;

  return (
    <div className="studio-plan-card-wrapper">
      <div className="studio-plan-avatar">
        <IconSpark size={16} />
      </div>
      <div className="studio-plan-card">
        <div 
          className="studio-plan-card-header" 
          onClick={() => setOpen(o => !o)} 
          role="button" 
          tabIndex={0}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setOpen(o => !o)}
        >
          <div className="studio-plan-header-title">
            <span className="tab-badge-dollar">$</span>
            <strong>{isBusy ? 'Đang phân tích & xử lý…' : 'Đã phân tích xong'}</strong>
          </div>
          <span className="studio-plan-arrow">{open ? '▴' : '▾'}</span>
        </div>

        {open ? (
          <div className="studio-plan-card-body">
            <p className="studio-plan-summary">
              Đã nhận yêu cầu tạo video {plan.dur}s cho dự án mới.<br />
              Cần phân tích cấu trúc timeline và các layer (Cảnh, Text, Âm thanh).
            </p>

            <div className="studio-plan-section">
              <div className="studio-plan-sec-heading">1. Chia bố cục thời lượng:</div>
              <ul className="studio-plan-bullet-list">
                <li>
                  <span className="bullet-dot">•</span>
                  <span><strong>0s - {plan.hookEnd}s:</strong> Hook (Intro) - {plan.hookName}</span>
                </li>
                <li>
                  <span className="bullet-dot">•</span>
                  <span><strong>{plan.hookEnd}s - {plan.bodyEnd}s:</strong> Body - {plan.bodyName}</span>
                </li>
                <li>
                  <span className="bullet-dot">•</span>
                  <span><strong>{plan.bodyEnd}s - {plan.dur}s:</strong> Outro - {plan.outroName}</span>
                </li>
              </ul>
            </div>

            <div className="studio-plan-section">
              <div className="studio-plan-sec-heading">2. Xử lý mã (Code) mapping vào Delyal Studio:</div>
              <div className="chat-code-card">
                <div className="chat-code-header">
                  <span className="chat-code-lang">json</span>
                  <div className="chat-code-actions">
                    <CopyButton text={plan.codeJson} />
                    <DownloadButton text={plan.codeJson} lang="json" />
                  </div>
                </div>
                <div className="chat-code-body mono">
                  {highlightSyntaxHtml(plan.codeJson, 'json')}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function MarkdownText({ text, onJumpScene }) {
  if (!text) return null;
  const lines = text.split('\n');
  const blocks = [];
  let inCode = false, codeLang = '', codeLines = [];
  let listItems = [], listType = null;

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: listType, items: listItems });
      listItems = [];
      listType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      if (inCode) {
        blocks.push({ type: 'codeblock', lang: codeLang, code: codeLines.join('\n') });
        inCode = false; codeLines = []; codeLang = '';
      } else {
        flushList();
        inCode = true;
        codeLang = line.trim().slice(3).trim();
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const ulMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const olMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[2]);
      continue;
    }
    if (olMatch) {
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[2]);
      continue;
    }

    flushList();
    const h3Match = line.match(/^###\s+(.+)$/);
    const h2Match = line.match(/^##\s+(.+)$/);
    const h1Match = line.match(/^#\s+(.+)$/);
    if (h3Match) { blocks.push({ type: 'h3', text: h3Match[1] }); continue; }
    if (h2Match) { blocks.push({ type: 'h2', text: h2Match[1] }); continue; }
    if (h1Match) { blocks.push({ type: 'h2', text: h1Match[1] }); continue; }
    if (line.startsWith('>')) { blocks.push({ type: 'quote', text: line.replace(/^>\s*/, '') }); continue; }
    if (!line.trim()) continue;
    blocks.push({ type: 'p', text: line });
  }
  if (inCode) blocks.push({ type: 'codeblock', lang: codeLang, code: codeLines.join('\n') });
  flushList();

  return (
    <div className="chat-markdown-body">
      {blocks.map((b, idx) => {
        if (b.type === 'h2') return <h4 key={idx} className="chat-md-h2">{parseInline(b.text, onJumpScene)}</h4>;
        if (b.type === 'h3') return <h5 key={idx} className="chat-md-h3">{parseInline(b.text, onJumpScene)}</h5>;
        if (b.type === 'quote') return <blockquote key={idx} className="chat-md-quote">{parseInline(b.text, onJumpScene)}</blockquote>;
        if (b.type === 'ul') return <ul key={idx} className="chat-md-ul">{b.items.map((it, i) => <li key={i}>{parseInline(it, onJumpScene)}</li>)}</ul>;
        if (b.type === 'ol') return <ol key={idx} className="chat-md-ol">{b.items.map((it, i) => <li key={i}>{parseInline(it, onJumpScene)}</li>)}</ol>;
        if (b.type === 'codeblock') {
          return (
            <ClaudeCodeCard
              key={idx}
              code={b.code}
              lang={b.lang || 'code'}
            />
          );
        }
        return <p key={idx} className="chat-md-p">{parseInline(b.text, onJumpScene)}</p>;
      })}
    </div>
  );
}

/* 5 kinds theo spec §3.1: say/status/error/question/source. */
const optLabel = o => (typeof o === 'string' ? o : (o && (o.label || o.id)) || '');
const optSub = o => (o && typeof o === 'object' ? o.sub : null);
const techniqueNames = { canvas2d: ['Đồ họa 2D', 'Chữ, minh họa và biểu đồ phẳng'], three: ['Không gian 3D', 'Vật thể và chuyển động trong không gian'], html: ['Giao diện sản phẩm', 'Minh họa màn hình ứng dụng hoặc trang web'], d3: ['Biểu đồ dữ liệu', 'Trình bày số liệu bằng hình ảnh'], svg: ['Minh họa nét vẽ', 'Sơ đồ, biểu tượng và đường nét'], shader: ['Hiệu ứng hình ảnh', 'Màu sắc, ánh sáng và hạt chuyển động'] };
const focusComposer = () => document.getElementById('msg')?.focus();

/* Lựa chọn của một câu hỏi. Bấm là TRẢ LỜI NGAY (đơn) hoặc gom rồi nộp (chọn nhiều) */
export function QuestionOptions({ m, live }) {
  const [picked, setPicked] = useState([]);
  const oldTechniqueQuestion = typeof m.text === 'string' && m.text.startsWith('Video này dựng bằng kỹ thuật nào?');
  const opts = (m.options || []).filter(o => o != null && optLabel(o) && !(oldTechniqueQuestion && o.id === 'motion-canvas'));
  const visibleQuestion = opts.length === (m.options || []).length ? m : { ...m, options: opts };
  if (!opts.length) return live ? <div className="qfoot"><button type="button" className="chip" onClick={focusComposer}>Trả lời</button></div> : null;
  const max = +m.max || (m.multi ? 2 : 1);
  const toggle = i => {
    if (!live) return;
    if (!m.multi) { answerQuestion(visibleQuestion, i); return; }
    setPicked(p => p.includes(i) ? p.filter(x => x !== i) : [...p, i].slice(-max));
  };
  return (<div className="qopts">
    <div className="qrow" role="group" aria-label="Phương án trả lời">
      {opts.map((o, i) => (
        <button key={typeof o === 'object' ? o.id || optLabel(o) : o} type="button" className={'qopt' + (picked.includes(i) ? ' on' : '')} disabled={!live}
          aria-pressed={m.multi ? picked.includes(i) : undefined} onClick={() => toggle(i)}>
          <span className="qlabel">{oldTechniqueQuestion && techniqueNames[o.id] ? techniqueNames[o.id][0] : optLabel(o)}</span>
          {(oldTechniqueQuestion && techniqueNames[o.id] ? techniqueNames[o.id][1] : optSub(o)) ? <span className="qsub">{oldTechniqueQuestion && techniqueNames[o.id] ? techniqueNames[o.id][1] : optSub(o)}</span> : null}
        </button>))}
    </div>
    {live ? <div className="qfoot">
      {oldTechniqueQuestion ? <button type="button" className="pink-btn sm" onClick={() => answerQuestion(visibleQuestion, [0])}>Dùng gợi ý đầu tiên</button> : null}
      {m.multi ? <button type="button" className="pink-btn sm" disabled={!picked.length}
        onClick={() => answerQuestion(visibleQuestion, picked)}>{picked.length ? `Dùng ${picked.length} đã chọn` : `Chọn ${max > 1 ? '1 đến ' + max : max} phương án`}</button> : null}
      <button type="button" className="chip" onClick={focusComposer}>Trả lời khác</button>
      <span className="qhint">{m.multi ? `Chọn tối đa ${max}` : 'Bấm một phương án, hoặc gõ ý của bạn'}</span>
    </div> : <div className="qfoot"><span className="qhint"
      title={m.answered ? undefined : 'Chưa có lựa chọn cho câu này, nó bị câu hỏi khác thay thế. Muốn đổi thì gõ ý của bạn vào ô dưới.'}
    >{m.answered ? 'Đã trả lời' : 'Chưa trả lời'}</span></div>}
  </div>);
}

export function ExportedVideoCard({ m, fallbackId }) {
  const vid = m?.videoProjectId || fallbackId;
  const r = m?.render || {};
  const videoSrc = m?.localUrl || (vid ? `/projects/${encodeURIComponent(vid)}/out.mp4?v=${encodeURIComponent((r.at || '').replace(/\D/g, ''))}` : '');
  const specs = [
    r.width && r.height ? `${r.width}×${r.height}` : '',
    r.fps ? `${r.fps}fps` : '',
    r.size ? `${(r.size / (1024 * 1024)).toFixed(1)} MB` : '',
    r.seconds ? fmtSec(r.seconds) : '',
  ].filter(Boolean);

  const openMp4 = async () => {
    if (m?.localUrl) { window.open(m.localUrl, '_blank', 'noopener,noreferrer'); return; }
    if (!vid) return;
    try {
      if (window.motionDesktop?.openProjectMp4) {
        const res = await window.motionDesktop.openProjectMp4({
          projectId: vid,
          exportFile: r.exportFile || '',
        });
        if (res?.ok) return;
      }
      const res = await api.openProjectMp4(vid);
      setS({ toast: `Đang mở file MP4: ${res.opened}` });
    } catch {
      if (videoSrc) window.open(videoSrc, '_blank', 'noopener,noreferrer');
    }
  };

  const openFolder = async () => {
    if (!vid) return;
    try {
      if (window.motionDesktop?.openProjectFolder) {
        const res = await window.motionDesktop.openProjectFolder({
          projectId: vid,
          exportFile: r.exportFile || '',
        });
        setS({ toast: `Đã mở thư mục: ${res.opened}` });
        return;
      }
      const res = await api.openProjectFolder(vid);
      setS({ toast: `Đã mở thư mục: ${res.opened}` });
    } catch (err) {
      setS({ toast: err.message });
    }
  };

  return (
    <div className="studio-chat-exported-card">
      <div className="studio-chat-exported-head">
        <div className="studio-chat-exported-title">
          <IconFilm size={14} />
          <span>Video MP4 đã xuất</span>
        </div>
        {specs.length ? <span className="studio-chat-exported-specs mono">{specs.join(' · ')}</span> : null}
      </div>
      {videoSrc ? (
        <video
          controls
          playsInline
          preload="metadata"
          src={videoSrc}
          className="studio-chat-exported-video"
        />
      ) : null}
      <div className="studio-chat-exported-actions">
        <button type="button" className="done-action-btn primary" onClick={openMp4}>
          <IconPlay size={12} filled />
          <span>Mở file MP4</span>
        </button>
        {videoSrc ? (
          <a className="done-action-btn" href={videoSrc} download={m?.localFileName || `${vid || 'video'}.mp4`}>
            <IconDownload size={12} />
            <span>Tải MP4</span>
          </a>
        ) : null}
        {vid && fallbackId && vid !== fallbackId ? (
          <button
            type="button"
            className="done-action-btn"
            onClick={() => { selectProject(vid); setS({ tabReq: { tab: 'preview', seq: Date.now() } }); }}
          >
            <span>Mở Preview video này</span>
          </button>
        ) : null}
        {vid && !m?.localUrl ? (
          <button type="button" className="done-action-btn" onClick={openFolder}>
            <IconFolder size={12} />
            <span>Mở thư mục</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SessionBreakDivider({ m, s: sProp }) {
  const storeSel = useShallowSelector(st => ({
    id: st.id,
    metaBranchedFrom: st.meta?.branchedFrom,
  }));
  const activeId = sProp ? sProp.id : storeSel.id;
  const prevVideoId = m?.sourceVideoId || (sProp ? sProp.meta?.branchedFrom : storeSel.metaBranchedFrom) || null;
  const focusComposer = (mode) => {
    setS({
      nextVideoMode: mode,
      ...(mode === 'new' ? { targetScene: null } : {}),
    });
    window.requestAnimationFrame(() => document.getElementById('msg')?.focus());
  };

  return (
    <div className="studio-session-break-wrap">
      <div className="studio-session-divider" role="separator" aria-label={m?.text || 'Đã kết thúc video'}>
        <span className="studio-session-divider-line" />
        <span className="studio-session-divider-label">{m?.text || 'Đã kết thúc video này · Sẵn sàng tạo video tiếp theo'}</span>
        <span className="studio-session-divider-line" />
      </div>
      <div className="studio-session-next-guide">
        <div className="studio-session-guide-head">
          <strong>Hướng dẫn tạo video tiếp theo với thiết kế cũ</strong>
          <span className="studio-session-guide-badge">Giữ nguyên Project</span>
        </div>
        <p className="studio-session-guide-desc">
          Video ở trên đã hoàn tất. Khi bạn nhập yêu cầu tiếp theo vào ô chat bên dưới, hệ thống sẽ tự tạo <b>video mới trong cùng Project</b> và kế thừa toàn bộ <b>thiết kế cũ</b>. Nếu chỉ muốn chỉnh lại video vừa xuất, bấm <b>Sửa video vừa xuất</b>.
        </p>
        <div className="studio-session-guide-actions">
          {prevVideoId && prevVideoId !== activeId ? (
            <button
              type="button"
              className="done-action-btn"
              onClick={() => { selectProject(prevVideoId); setS({ tabReq: { tab: 'preview', seq: Date.now() } }); }}
            >
              <span>Quay lại Preview video trước</span>
            </button>
          ) : null}
          <button type="button" className="done-action-btn primary" onClick={() => focusComposer('new')}>
            <span>＋ Tạo video tiếp theo (giữ thiết kế cũ)</span>
          </button>
          <button type="button" className="done-action-btn" onClick={() => focusComposer('edit')}>
            <span>Sửa video vừa xuất</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export const MessageBubble = memo(({ m }) => {
  const sel = useShallowSelector(st => ({
    id: st.id,
    isLive: m.kind === 'question' ? (!st.busy && st.meta?.awaiting?.qid === m.qid) : false,
    isCompleted: m.kind === 'question' ? (!st.busy && (st.hasVideo || st.meta?.status === 'ready' || st.meta?.status === 'done' || !!m.answered)) : false,
  }));
  const jumpToScene = n => setS({ jump: { n, seq: Date.now() }, tabReq: { tab: 'preview', seq: Date.now() } });

  if (m.role === 'user') {
    const atts = Array.isArray(m.attachments) ? m.attachments : [];
    return (
      <div className="msg user" title={m.at ? new Date(m.at).toLocaleTimeString('vi-VN') : undefined}>
        {m.targetScene ? <span className="msg-scope-badge"><IconFilm size={11} /> Cảnh {m.targetScene}</span> : null}
        {atts.length ? (
          <div className="msg-attachments">
            {atts.map((a, idx) => {
              const src = a.previewUrl || (sel.id && a.file ? `/projects/${encodeURIComponent(sel.id)}/${a.file.split('/').map(encodeURIComponent).join('/')}` : '');
              const proxySrc = (sel.id && a.file) ? `/media-video/${encodeURIComponent(sel.id)}/${a.file.split('/').map(encodeURIComponent).join('/')}` : '';
              if (a.kind === 'document') {
                const docFmt = String(a.format || 'doc').toUpperCase();
                const docInfo = [
                  docFmt,
                  a.pages ? `${a.pages} trang` : null,
                  a.wordCount ? `${a.wordCount} từ` : (a.sizeBytes ? formatFileSize(a.sizeBytes) : null),
                ].filter(Boolean).join(' · ');
                const inner = (
                  <div className="msg-attachment-doc-row">
                    <span className="msg-attachment-doc-icon" aria-hidden="true"><IconFileText size={16} /></span>
                    <div className="msg-attachment-doc-text">
                      <span className="msg-attachment-name">{a.name || a.file || 'Tài liệu đính kèm'}</span>
                      <span className="msg-attachment-dim">{docInfo}</span>
                    </div>
                  </div>
                );
                return (
                  <div key={a.id || `${a.name || 'doc'}-${idx}`} className="msg-attachment-item is-doc" title={a.name || a.file}>
                    {src ? (
                      <a href={src} target="_blank" rel="noreferrer" className="msg-attachment-doc-link">{inner}</a>
                    ) : inner}
                  </div>
                );
              }
              return (
                <div key={a.id || `${a.name || 'att'}-${idx}`} className="msg-attachment-item" title={a.name || a.file}>
                  {a.kind === 'video' ? (
                    <video
                      src={src}
                      className="msg-attachment-media"
                      muted
                      playsInline
                      controls
                      preload="metadata"
                      onError={e => { if (proxySrc && e.currentTarget.dataset.proxy !== '1') { e.currentTarget.dataset.proxy = '1'; e.currentTarget.src = proxySrc; } }}
                    />
                  ) : src ? (
                    <img src={src} alt={a.name || 'Ảnh đính kèm'} className="msg-attachment-media" />
                  ) : null}
                  <div className="msg-attachment-meta">
                    <span className="msg-attachment-name">{a.name || a.file || 'Tệp đính kèm'}</span>
                    <span className="msg-attachment-dim">{a.width && a.height ? `${a.width}×${a.height}` : ''}{a.duration ? ` · ${a.duration}s` : ''}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
        <div className="msg-body">{m.text}</div>
        {m.at ? <span className="msg-time">{new Date(m.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span> : null}
      </div>
    );
  }
  if (m.kind === 'exported_video') {
    return <ExportedVideoCard m={m} fallbackId={sel.id} />;
  }
  if (m.kind === 'session_break') {
    return <SessionBreakDivider m={m} />;
  }
  if (m.kind === 'status') {
    return (
      <div className="status-pill-wrap">
        <span className="status-pill">{m.text}</span>
      </div>
    );
  }
  if (m.kind === 'error') {
    const ag = pickAgentForText(m.text, 'error');
    return (
      <div className="msg agent err-card">
        <div className="agent-msg-top">
          <span className="agent-mascot-wrap"><AgentMascot id={ag.id} size={22} /></span>
          <strong className="agent-name" style={{ color: ag.color }}>{ag.name}</strong>
          <span className="agent-role-pill" style={{ background: ag.color }}>{ag.role}</span>
          <span className="agent-badge-tag err">Lỗi</span>
        </div>
        <div className="err-body">{m.text}</div>
      </div>
    );
  }
  if (m.kind === 'question') {
    const { isLive, isCompleted } = sel;
    const ag = pickAgentForText(m.text, 'question');
    return (
      <div className={`msg agent q-card${isCompleted && !isLive ? ' is-resolved' : ''}`}>
        <div className="agent-msg-top">
          <span className="agent-mascot-wrap"><AgentMascot id={ag.id} size={22} /></span>
          <strong className="agent-name" style={{ color: ag.color }}>{ag.name}</strong>
          <span className="agent-role-pill" style={{ background: ag.color }}>{ag.role}</span>
          <span className="agent-badge-tag">{isCompleted && !isLive ? 'Đã duyệt' : 'Hỏi bạn'}</span>
        </div>
        <div className="q-content">
          <MarkdownText text={m.text?.startsWith('Video này dựng bằng kỹ thuật nào?') ? 'Bạn muốn hình ảnh theo hướng nào? Chọn tối đa 2 phương án, hoặc dùng gợi ý đầu tiên.' : m.text} onJumpScene={jumpToScene} />
        </div>
        {isLive ? (
          <QuestionOptions m={m} live={true} />
        ) : (
          <div className="q-resolved-foot">
            <span className="q-resolved-pill">
              <IconCheck size={11} /> {m.answered ? 'Đã phản hồi' : 'Đã duyệt kịch bản & phân cảnh'}
            </span>
          </div>
        )}
      </div>
    );
  }
  if (m.kind === 'source') {
    return (
      <div className="msg agent source-card">
        <a href={m.url} target="_blank" rel="noreferrer" className="source-link">
          <IconFileText size={12} />
          <span>{m.text}</span>
        </a>
      </div>
    );
  }

  const ag = pickAgentForText(m.text, 'say');
  return (
    <div className="msg agent">
      <div className="agent-msg-top">
        <span className="agent-mascot-wrap"><AgentMascot id={ag.id} size={22} /></span>
        <strong className="agent-name" style={{ color: ag.color }}>{ag.name}</strong>
        <span className="agent-role-pill" style={{ background: ag.color }}>{ag.role}</span>
        {m.at ? <span className="agent-msg-time">{new Date(m.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span> : null}
      </div>
      <SkillChips skills={m.skills} />
      <ThinkingBlock text={m.thinking} open={false} />
      <div className="agent-msg-body">
        <MarkdownText text={m.text} onJumpScene={jumpToScene} />
      </div>
    </div>
  );
});
