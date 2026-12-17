import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { IconChevronDown, IconSpark } from './Icons.jsx';
import { AGENT_TEAM } from './AgentMascots.jsx';
import {
  buildCompletedStreamLines,
  computeLiveStreamMetrics,
  computePipelineProgress,
  estimateTokenCount,
  resolveAgentIdForStep,
  selectLiveStreamSource,
  tokenizeStreamSegment,
} from './tokenStreamFormat.mjs';

const AGENT_BY_ID = Object.fromEntries(AGENT_TEAM.map(ag => [ag.id, ag]));

export const FormattedTokenText = memo(function FormattedTokenText({ text = '', className = '' }) {
  const tokens = useMemo(() => tokenizeStreamSegment(text), [text]);
  if (!tokens.length) return null;
  return (
    <span className={className ? `pd-tok-text ${className}` : 'pd-tok-text'}>
      {tokens.map((tok, idx) => {
        if (tok.type === 'code') return <code key={idx} className="pd-tok-code">{tok.value}</code>;
        if (tok.type === 'num') return <span key={idx} className="pd-tok-num num">{tok.value}</span>;
        if (tok.type === 'kw') return <strong key={idx} className="pd-tok-kw">{tok.value}</strong>;
        return tok.value;
      })}
    </span>
  );
});

export const TokenStreamCard = memo(function TokenStreamCard({
  s,
  isStreaming = false,
  elapsedSec = 0,
  tokLive = false,
  activeAgent = null,
}) {
  const [open, setOpen] = useState(true);
  const [tps, setTps] = useState(0);
  const viewportRef = useRef(null);
  const rateSampleRef = useRef({ projectId: null, lastLen: 0, samples: [] });

  const steps = Array.isArray(s?.streamSteps) ? s.streamSteps : [];
  const activeStep = useMemo(() => steps.find(st => st?.status === 'active') || null, [steps]);
  const rawLiveStream = useMemo(
    () => selectLiveStreamSource({ think: s?.think, codeLive: s?.codeLive, steps }),
    [s?.think, s?.codeLive, steps],
  );
  const metrics = useMemo(
    () => computeLiveStreamMetrics({ streamChars: s?.streamChars, think: s?.think, codeLive: s?.codeLive, steps }),
    [s?.streamChars, s?.think, s?.codeLive, steps],
  );
  const charTotal = metrics.totalChars;

  useEffect(() => {
    if (!isStreaming) {
      setTps(0);
      rateSampleRef.current = { projectId: s?.id || null, lastLen: 0, samples: [] };
      return undefined;
    }
    const now = Date.now();
    const state = rateSampleRef.current;
    if (state.projectId !== (s?.id || null)) {
      state.projectId = s?.id || null;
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
  }, [isStreaming, charTotal, s?.id]);

  const bpm = Math.round(Number(
    s?.timeline?.audioPlan?.bpm
    || s?.meta?.customVo?.rhythm?.bpm
    || s?.customVoDraft?.rhythm?.bpm
    || s?.timeline?.bpm
    || 120,
  ) || 120);

  const progress = useMemo(() => computePipelineProgress(steps, isStreaming), [steps, isStreaming]);

  const completedLines = useMemo(
    () => buildCompletedStreamLines({ streamSteps: steps, meta: s?.meta, timeline: s?.timeline, bpm }),
    [steps, s?.meta, s?.timeline, bpm],
  );

  const badgeAgent = useMemo(() => {
    if (isStreaming && activeAgent?.id) return AGENT_BY_ID[activeAgent.id] || activeAgent;
    if (activeStep) return AGENT_BY_ID[resolveAgentIdForStep(activeStep)] || AGENT_TEAM[0];
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i]?.status === 'done' || steps[i]?.status === 'error') {
        return AGENT_BY_ID[resolveAgentIdForStep(steps[i])] || AGENT_TEAM[0];
      }
    }
    return AGENT_TEAM[0];
  }, [isStreaming, activeAgent, activeStep, steps]);

  const liveTailText = useMemo(() => {
    if (rawLiveStream) {
      return rawLiveStream.length > 900 ? `…${rawLiveStream.slice(-900)}` : rawLiveStream;
    }
    return String(activeStep?.detail || s?.live || 'Đang khởi tạo luồng xử lý…').trim();
  }, [rawLiveStream, activeStep?.detail, s?.live]);

  const tokCount = useMemo(() => {
    if (metrics.tokCount > 0) return metrics.tokCount;
    if (!isStreaming && completedLines.length) return estimateTokenCount(completedLines.join(' '));
    return 0;
  }, [metrics.tokCount, isStreaming, completedLines]);

  useEffect(() => {
    if (isStreaming && open && viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
    }
  }, [isStreaming, open, liveTailText]);

  if (!isStreaming && !steps.length && !completedLines.length && !rawLiveStream) return null;

  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
  const isErrState = !isStreaming && progress.errCount > 0;
  const statusText = isStreaming ? 'LIVE' : (isErrState ? 'LỖI' : 'HOÀN TẤT');
  const statusCls = isStreaming ? 'is-live' : (isErrState ? 'is-err' : 'is-done');
  const metricText = isStreaming
    ? (tps > 0 ? `${tps} tok/s` : elapsedLabel)
    : `${progress.doneCount || completedLines.length} bước${progress.totalSec > 0 ? ` · ${progress.totalSec}s` : ''}`;

  const durationSummary = Number(s?.timeline?.duration || s?.meta?.duration || s?.duration || 0);
  const footerLeft = tokCount > 0
    ? `~${tokCount.toLocaleString('en-US')} tokens`
    : `${progress.doneCount}/${Math.max(1, progress.totalCount)} bước`;
  const footerRight = isStreaming
    ? (activeStep?.title || (tokLive ? 'Đang truyền luồng' : 'Đang xử lý'))
    : `${bpm} BPM${durationSummary > 0 ? ` · ${Math.round(durationSummary)}s` : ''}`;

  return (
    <div className={`pd-stream-card${isStreaming ? ' is-streaming' : ' is-complete'}`} role="region" aria-label="Token Stream">
      <div className="pd-stream-hdr">
        <div className="pd-ai-orb" aria-hidden="true">
          <IconSpark size={13} />
        </div>
        <div className="pd-stream-title-group">
          <span className="pd-stream-title">Token Stream</span>
          <span className={`pd-stream-status ${statusCls}`}>{statusText}</span>
        </div>
        <div className="pd-stream-metrics">
          <span className={`pd-tps-pill num${(!isStreaming || tps === 0) ? ' is-paused' : ''}`}>
            <span className="pd-tps-bar" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span>{metricText}</span>
          </span>
          <button
            type="button"
            className={`pd-stream-toggle-btn${open ? ' is-open' : ''}`}
            aria-expanded={open}
            aria-label={open ? 'Thu gọn Token Stream' : 'Mở rộng Token Stream'}
            title={open ? 'Thu gọn' : 'Mở rộng'}
            onClick={() => setOpen(v => !v)}
          >
            <IconChevronDown size={13} />
          </button>
        </div>
      </div>

      {open ? (
        <>
          <div className="pd-token-viewport" ref={viewportRef} aria-live={isStreaming ? 'polite' : 'off'}>
            {badgeAgent ? (
              <div className="pd-token-agent-tag" style={{ '--ag-c': badgeAgent.color }}>
                <span className="pd-token-agent-dot" aria-hidden="true" />
                <span>{badgeAgent.name} · {badgeAgent.role}</span>
              </div>
            ) : null}

            {isStreaming ? (
              <div className="pd-token-output">
                <FormattedTokenText text={liveTailText} />
                <span className="pd-plasma-caret" aria-hidden="true" />
              </div>
            ) : (
              <div className="pd-token-summary-list">
                {(completedLines.length ? completedLines : [liveTailText]).map((line, i) => (
                  <div key={i} className="pd-token-summary-line">
                    <FormattedTokenText text={line} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pd-stream-footer">
            <div className="pd-tok-budget-wrap">
              <div className="pd-tok-budget-meta num">
                <span>{footerLeft}</span>
                <span className="pd-tok-budget-right">{footerRight}</span>
              </div>
              <div className="pd-tok-bar-track">
                <div
                  className={`pd-tok-bar-fill${isStreaming ? ' is-streaming' : ''}`}
                  style={{ width: `${progress.pct}%` }}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
});
