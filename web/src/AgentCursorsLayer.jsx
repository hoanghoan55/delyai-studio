import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AGENT_TEAM } from './AgentMascots.jsx';
import { CURSOR_ORDER } from './agentCursorsEngine.mjs';

const AGENT_BY_ID = Object.fromEntries(AGENT_TEAM.map(ag => [ag.id, ag]));

function statusSummary(ag, info) {
  const detail = info?.detail || info?.action || '';
  if (info?.status === 'working') {
    return `${ag.name} (${ag.role}) · Đang chạy: ${detail}`;
  }
  if (info?.status === 'error') {
    return `${ag.name} (${ag.role}) · Cần xử lý: ${detail} — Bấm để xem vị trí`;
  }
  if (info?.status === 'done') {
    return `${ag.name} (${ag.role}) · Đã xong: ${detail} — Bấm để xem vị trí`;
  }
  return `${ag.name} (${ag.role}) · Sẵn sàng — Bấm để xem vị trí`;
}

export const AgentPresenceBar = memo(function AgentPresenceBar({ activity, focusedAgent, onToggleFocus, layout = 'rail' }) {
  const orderedAgents = useMemo(
    () => CURSOR_ORDER.map(id => AGENT_BY_ID[id]).filter(Boolean),
    [],
  );

  return (
    <div className={'pd-presence-bar' + (layout === 'row' ? ' is-row' : ' is-rail')} role="group" aria-label="Đội ngũ AI theo tiến trình thực tế">
      {orderedAgents.map(ag => {
        const info = activity?.agents?.[ag.id] || { status: 'idle', action: 'Sẵn sàng', detail: '' };
        const active = focusedAgent === ag.id;
        const stClass = info.status === 'working'
          ? ' is-working'
          : info.status === 'error'
            ? ' is-error'
            : info.status === 'done'
              ? ' is-done'
              : ' is-idle';
        return (
          <button
            key={ag.id}
            type="button"
            className={'pd-ag-chip' + stClass + (active ? ' focused' : '')}
            style={{ '--ag-c': ag.color }}
            aria-pressed={active}
            title={statusSummary(ag, info)}
            onClick={() => onToggleFocus?.(ag.id)}
          >
            <span className={'pd-ag-dot' + (info.status === 'working' ? ' is-live' : '')} aria-hidden="true" />
            <span>{ag.name}</span>
          </button>
        );
      })}
    </div>
  );
});

function resolveTargetElement(panelEl, targetKey) {
  if (!panelEl || !targetKey) return null;
  if (targetKey.startsWith('scene:')) {
    const idx = targetKey.slice(6);
    const clip = panelEl.querySelector(`.strip-cell[data-scene-idx="${idx}"]`);
    if (clip) return clip;
    return panelEl.querySelector('[data-cursor-target="track-shots"]');
  }
  const exact = panelEl.querySelector(`[data-cursor-target="${targetKey}"]`);
  if (exact) return exact;
  if (targetKey.startsWith('track-')) {
    return panelEl.querySelector('[data-cursor-target="track-shots"]')
      || panelEl.querySelector('[data-cursor-target="transport"]')
      || panelEl.querySelector('[data-cursor-target="preview"]');
  }
  return null;
}

function resolveAnchorRatio(targetKey, isWorking, phase, idx) {
  if (targetKey === 'preview') {
    const anchors = [
      [0.34, 0.36],
      [0.50, 0.46],
      [0.62, 0.58],
    ];
    return isWorking ? anchors[(phase + idx) % anchors.length] : [0.50, 0.46];
  }
  if (targetKey === 'transport') {
    const anchors = [
      [0.36, 0.48],
      [0.58, 0.48],
    ];
    return isWorking ? anchors[(phase + idx) % anchors.length] : [0.46, 0.48];
  }
  if (targetKey && targetKey.startsWith('scene:')) {
    const xList = [0.30, 0.50, 0.68];
    const ax = isWorking ? xList[(phase + idx) % xList.length] : 0.48;
    return [ax, 0.52];
  }
  const laneX = [0.24, 0.48, 0.68];
  const ax = isWorking ? laneX[(phase + idx) % laneX.length] : 0.44;
  return [ax, 0.52];
}

export const AgentCursorsOverlay = memo(function AgentCursorsOverlay({
  containerRef,
  enabled = true,
  paused = false,
  activity = null,
  focusedAgent = null,
}) {
  const [microPhase, setMicroPhase] = useState(1);
  const [coords, setCoords] = useState({});
  const [clickingIds, setClickingIds] = useState({});
  const prevPulseRef = useRef({});
  const prevFocusRef = useRef(focusedAgent);
  const clickTimersRef = useRef({});

  const visibleList = useMemo(() => {
    const agentsMap = activity?.agents || {};
    return CURSOR_ORDER
      .map(id => ({ ag: AGENT_BY_ID[id], info: agentsMap[id] }))
      .filter(entry => entry.ag && entry.info?.visible);
  }, [activity]);

  const hasWorking = Boolean(activity?.isLive && activity?.activeCount > 0);
  const targetSig = useMemo(
    () => visibleList.map(v => `${v.ag.id}:${v.info.status}:${v.info.target}:${v.info.altTarget || ''}`).join('|'),
    [visibleList],
  );

  // Micro-phase advances only while AI work is actually live
  useEffect(() => {
    if (!enabled || paused || !hasWorking) {
      setMicroPhase(1);
      return undefined;
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) {
      setMicroPhase(1);
      return undefined;
    }
    const timer = window.setInterval(() => {
      setMicroPhase(prev => (prev + 1) % 3);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [enabled, paused, hasWorking]);

  // Pulse halo only on real SSE pulseKey transitions or user click-to-inspect selection
  useEffect(() => {
    const triggerHalo = id => {
      if (clickTimersRef.current[id]) window.clearTimeout(clickTimersRef.current[id]);
      setClickingIds(prev => ({ ...prev, [id]: true }));
      clickTimersRef.current[id] = window.setTimeout(() => {
        setClickingIds(prev => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, 720);
    };

    if (focusedAgent && prevFocusRef.current !== focusedAgent) {
      triggerHalo(focusedAgent);
    }
    prevFocusRef.current = focusedAgent;

    for (const { ag, info } of visibleList) {
      if (info.status === 'working' && info.pulseKey && prevPulseRef.current[ag.id] !== info.pulseKey) {
        prevPulseRef.current[ag.id] = info.pulseKey;
        triggerHalo(ag.id);
      }
    }
  }, [visibleList, focusedAgent]);

  useEffect(() => () => {
    for (const t of Object.values(clickTimersRef.current)) window.clearTimeout(t);
  }, []);

  const recomputeCoords = useCallback(() => {
    const panelEl = containerRef?.current;
    if (!panelEl || !visibleList.length) {
      setCoords(prev => (Object.keys(prev).length ? {} : prev));
      return;
    }
    const panelRect = panelEl.getBoundingClientRect();
    if (!panelRect.width || !panelRect.height) return;

    const maxX = Math.max(16, panelRect.width - 235);
    const maxY = Math.max(54, panelRect.height - 42);
    const nextCoords = {};
    const placed = [];

    visibleList.forEach(({ ag, info }, idx) => {
      const isWorking = info.status === 'working';
      const effectiveTarget = (isWorking && info.altTarget && microPhase % 2 === 1)
        ? info.altTarget
        : info.target;

      let targetEl = resolveTargetElement(panelEl, effectiveTarget);
      let usedTarget = effectiveTarget;
      if (!targetEl || targetEl.getBoundingClientRect().width < 4 || targetEl.getBoundingClientRect().height < 4) {
        targetEl = panelEl.querySelector('[data-cursor-target="preview"]') || panelEl;
        usedTarget = 'preview';
      }

      const rect = targetEl.getBoundingClientRect();
      const [ax, ay] = resolveAnchorRatio(usedTarget, isWorking, microPhase, idx);
      let px = Math.round((rect.left - panelRect.left) + rect.width * ax);
      let py = Math.round((rect.top - panelRect.top) + rect.height * ay);

      // Keep multiple live cursors slightly separated if they resolve to overlapping pixels
      for (const prevPt of placed) {
        if (Math.abs(px - prevPt.x) < 42 && Math.abs(py - prevPt.y) < 22) {
          px += 26;
          py -= 16;
        }
      }

      px = Math.max(16, Math.min(maxX, px));
      py = Math.max(54, Math.min(maxY, py));
      placed.push({ x: px, y: py });
      nextCoords[ag.id] = { x: px, y: py };
    });

    setCoords(nextCoords);
  }, [containerRef, visibleList, microPhase]);

  useEffect(() => {
    if (!enabled || paused || !visibleList.length) {
      setCoords({});
      return undefined;
    }
    recomputeCoords();
    const raf = window.requestAnimationFrame(recomputeCoords);
    const panelEl = containerRef?.current;
    const scroller = panelEl?.querySelector('.studio-timeline-scroll');
    let ro = null;
    if (panelEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(recomputeCoords);
      ro.observe(panelEl);
    }
    if (scroller) scroller.addEventListener('scroll', recomputeCoords, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      scroller?.removeEventListener('scroll', recomputeCoords);
    };
  }, [enabled, paused, visibleList.length, targetSig, microPhase, containerRef, recomputeCoords]);

  const hidden = !enabled || paused || visibleList.length === 0;

  return (
    <div className={'pd-agent-cursor-layer' + (hidden ? ' is-hidden' : '')} aria-hidden="true">
      {!hidden && visibleList.map(({ ag, info }) => {
        const pt = coords[ag.id];
        if (!pt) return null;
        const isWorking = info.status === 'working';
        const isClicking = Boolean(clickingIds[ag.id]);
        return (
          <div
            key={ag.id}
            data-agent-id={ag.id}
            data-cursor-state={info.status}
            data-target-key={info.target}
            className={
              'pd-agent-cursor'
              + (isWorking ? ' is-working' : ' is-inspect')
              + (info.dimmed ? ' is-dimmed' : '')
              + (isClicking ? ' is-clicking' : '')
            }
            style={{
              '--ag-c': ag.color,
              transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
            }}
          >
            <span className="pd-cursor-halo" />
            <svg className="pd-cursor-pointer" viewBox="0 0 24 24" fill="none">
              <path
                d="M4.5 3.5L19.5 11.2L12.6 13.4L9.8 20.2L4.5 3.5Z"
                fill={ag.color}
                stroke="#ffffff"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            <div className="pd-cursor-pill">
              <span className="pd-cursor-dot" />
              <span className="pd-cursor-name">{ag.name}</span>
              <span className="pd-cursor-action">{info.action}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
});
