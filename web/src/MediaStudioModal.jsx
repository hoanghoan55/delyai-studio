import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';
import { IconCheck, IconPlay, IconPause, IconSpark, IconClose, IconVolume } from './Icons.jsx';

const TREATMENTS = [
  { value: '', label: 'Tự động theo kịch bản' },
  { value: 'device-browser', label: 'Khung Trình duyệt (macOS)' },
  { value: 'device-phone', label: 'Khung Điện thoại (9:16)' },
  { value: 'perspective-3d', label: 'Thẻ nổi 2.5D + Sheen' },
  { value: 'editorial', label: 'Khung Biên tập phẳng' },
  { value: 'fullbleed', label: 'Tràn viền (Fullbleed)' },
  { value: 'comparison', label: 'Thanh trượt Trước / Sau' },
];

const ANCHOR_KINDS = [
  { value: 'cta', label: 'Nút bấm / CTA' },
  { value: 'panel', label: 'Khung UI / Panel' },
  { value: 'metric', label: 'Số liệu / Metric' },
  { value: 'code', label: 'Code / Terminal' },
  { value: 'heading', label: 'Tiêu đề' },
  { value: 'region', label: 'Vùng nổi bật' },
];

const EFFECT_OPTIONS = [
  { value: '', label: 'Hiệu ứng tự động' },
  { value: 'camera-zoom', label: 'Zoom cận cảnh' },
  { value: 'spotlight-popout', label: 'Spotlight + Pop-out' },
  { value: 'cursor-click', label: 'Con trỏ bấm' },
  { value: 'callout', label: 'Nhãn Callout' },
];

const ZOOM_OPTIONS = [
  { value: '', label: 'Zoom mặc định' },
  { value: '1.25', label: '1.25x nhẹ' },
  { value: '1.4', label: '1.4x vừa' },
  { value: '1.6', label: '1.6x cận' },
  { value: '1.85', label: '1.85x đặc tả' },
];

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN_BOX_SIZE = 0.04;

const ROLES_BY_KIND = {
  image: [
    { value: 'screenshot', label: 'Ảnh chụp giao diện (Screenshot)' },
    { value: 'photo', label: 'Ảnh sản phẩm / thực tế' },
    { value: 'logo', label: 'Logo thương hiệu' },
    { value: 'illustration', label: 'Minh họa / Đồ họa' },
  ],
  video: [
    { value: 'screen-recording', label: 'Quay màn hình Demo UI/App' },
    { value: 'footage', label: 'Video quay thực tế / Sản phẩm' },
  ],
};

const SPEEDS = [0.75, 1, 1.5, 2, 3];

const clamp01 = v => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const clampRange = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeOutCubic = t => { const p = clamp01(t); return 1 - Math.pow(1 - p, 3); };
const easeInOutCubic = t => { const p = clamp01(t); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };

function resolveAnchorMode(a) {
  if (a?.effect && ['camera-zoom', 'spotlight-popout', 'cursor-click', 'callout'].includes(a.effect)) return a.effect;
  if (a?.kind === 'cta' || a?.kind === 'tab') return 'cursor-click';
  if (a?.kind === 'code' || (a?.rect?.w < 0.65 && a?.rect?.h < 0.45)) return 'spotlight-popout';
  return 'camera-zoom';
}

function rectOverlapArea(a, b) {
  if (!a || !b) return 0;
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

function drawPreviewRoundedRect(c, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(w * 0.5, h * 0.5, r || 0));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  if (rad) c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  if (rad) c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  if (rad) c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  if (rad) c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

function drawPreviewBrackets(c, rect, color, len, lw) {
  const { x, y, w, h } = rect;
  const l = Math.min(len, w * 0.35, h * 0.35);
  c.save();
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x, y + l); c.lineTo(x, y); c.lineTo(x + l, y);
  c.moveTo(x + w - l, y); c.lineTo(x + w, y); c.lineTo(x + w, y + l);
  c.moveTo(x, y + h - l); c.lineTo(x, y + h); c.lineTo(x + l, y + h);
  c.moveTo(x + w - l, y + h); c.lineTo(x + w, y + h); c.lineTo(x + w, y + h - l);
  c.stroke();
  c.restore();
}

function drawPreviewCursor(c, x, y, size, scale, accentColor, rippleProgress, alpha) {
  if (alpha <= 0.01) return;
  c.save();
  c.globalAlpha = alpha;
  if (rippleProgress > 0 && rippleProgress < 1) {
    const r1 = size * (0.5 + rippleProgress * 1.6);
    c.save();
    c.strokeStyle = accentColor;
    c.globalAlpha = alpha * (1 - rippleProgress) * 0.85;
    c.lineWidth = Math.max(1.5, size * 0.1);
    c.beginPath();
    c.arc(x, y, r1, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  c.translate(x, y);
  c.scale(scale, scale);
  c.fillStyle = '#FFFFFF';
  c.strokeStyle = '#0F172A';
  c.lineWidth = Math.max(1.5, size * 0.09);
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, size * 1.05);
  c.lineTo(size * 0.28, size * 0.82);
  c.lineTo(size * 0.48, size * 1.22);
  c.lineTo(size * 0.66, size * 1.12);
  c.lineTo(size * 0.45, size * 0.72);
  c.lineTo(size * 0.78, size * 0.72);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

export default function MediaStudioModal({ projectId, asset, assets = [], hasCode = false, busy = false, onSaved, onApplied, onClose }) {
  const [curAsset, setCurAsset] = useState(asset);
  const [userNote, setUserNote] = useState(asset?.userNote || '');
  const [role, setRole] = useState(asset?.role || (asset?.kind === 'video' ? 'screen-recording' : 'photo'));
  const [preferredTreatment, setPreferredTreatment] = useState(asset?.preferredTreatment || '');
  const [compareAssetId, setCompareAssetId] = useState(asset?.compareWith?.assetId || '');
  const [compareLabelBefore, setCompareLabelBefore] = useState(asset?.compareWith?.labelBefore || 'Trước');
  const [compareLabelAfter, setCompareLabelAfter] = useState(asset?.compareWith?.labelAfter || 'Sau');
  const [anchors, setAnchors] = useState(() => Array.isArray(asset?.anchors) ? asset.anchors.map(a => ({ ...a, rect: { ...a.rect } })) : []);
  const [clipIn, setClipIn] = useState(() => asset?.clipRange?.in ?? 0);
  const [clipOut, setClipOut] = useState(() => asset?.clipRange?.out ?? (asset?.duration || 5));
  const [clipRate, setClipRate] = useState(() => asset?.clipRange?.rate ?? 1);
  const [preserveAudio, setPreserveAudio] = useState(() => Boolean(asset?.clipRange?.preserveAudio));
  const [clipAudioDb, setClipAudioDb] = useState(() => asset?.clipRange?.audioDb ?? -6);
  const [previewMuted, setPreviewMuted] = useState(() => !asset?.clipRange?.preserveAudio);
  const [previewEffect, setPreviewEffect] = useState(false);
  const [previewClock, setPreviewClock] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewStepLabel, setPreviewStepLabel] = useState('');
  const [selectedAnchor, setSelectedAnchor] = useState(0);
  const [dragRect, setDragRect] = useState(null);
  const [curTime, setCurTime] = useState(() => asset?.clipRange?.in ?? 0);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [err, setErr] = useState('');

  const stageRef = useRef(null);
  const mediaElRef = useRef(null);
  const videoRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const compareImgRef = useRef(null);
  const pointerOpRef = useRef(null);
  const previewClockRef = useRef(0);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = Math.max(0.5, Math.min(4, Number(clipRate) || 1));
    }
  }, [clipRate, curAsset?.id]);

  const peerAssets = (Array.isArray(assets) ? assets : []).filter(
    x => x && x.id !== curAsset?.id && ['image', 'video'].includes(x.kind)
  );
  const comparePeer = peerAssets.find(x => x.id === compareAssetId) || null;

  useEffect(() => {
    if (!comparePeer || !projectId) {
      compareImgRef.current = null;
      return;
    }
    const peerUrl = `/projects/${encodeURIComponent(projectId)}/${String(comparePeer.file || '').split('/').map(encodeURIComponent).join('/')}`;
    if (comparePeer.kind === 'image') {
      const img = new Image();
      img.onload = () => { compareImgRef.current = img; };
      img.src = peerUrl;
    } else {
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.onloadeddata = () => { compareImgRef.current = vid; };
      vid.src = peerUrl;
    }
  }, [comparePeer?.id, comparePeer?.file, projectId]);

  if (!curAsset) return null;

  const isVideo = curAsset.kind === 'video';
  const duration = Math.max(0.5, Number(curAsset.duration) || 5);
  const safeIn = Math.max(0, Math.min(duration - 0.2, Number(clipIn) || 0));
  const safeOut = Math.max(safeIn + 0.2, Math.min(duration, Number(clipOut) || duration));
  const safeRate = Math.max(0.5, Math.min(4, Number(clipRate) || 1));
  const previewDur = isVideo
    ? Math.max(1.8, +((safeOut - safeIn) / safeRate).toFixed(2))
    : Math.max(3.6, anchors.length >= 2 ? +(anchors.length * 1.65 + 0.9).toFixed(2) : 4.2);

  const rawSrc = `/projects/${encodeURIComponent(projectId)}/${String(curAsset.file || '').split('/').map(encodeURIComponent).join('/')}`;
  const proxyVideoSrc = `/media-video/${encodeURIComponent(projectId)}/${String(curAsset.file || '').split('/').map(encodeURIComponent).join('/')}`;

  const setMediaEl = el => {
    mediaElRef.current = el;
    if (isVideo) videoRef.current = el;
  };

  // Live 60fps Canvas 2D Choreography & Compare Preview Engine
  useEffect(() => {
    if (!previewEffect) return undefined;
    let rafId = 0;
    let lastTs = performance.now();

    const renderFrame = nowTs => {
      const dt = Math.min(0.08, Math.max(0, (nowTs - lastTs) / 1000));
      lastTs = nowTs;

      let localT = previewClockRef.current;
      if (previewPlaying) {
        if (isVideo && videoRef.current && !videoRef.current.paused) {
          localT = clampRange((videoRef.current.currentTime - safeIn) / safeRate, 0, previewDur);
        } else {
          localT = localT + dt;
          if (localT >= previewDur) {
            localT = 0;
            if (isVideo && videoRef.current) {
              videoRef.current.currentTime = safeIn;
            }
          }
        }
        previewClockRef.current = localT;
        setPreviewClock(+localT.toFixed(2));
      }

      const canvas = previewCanvasRef.current;
      const srcEl = mediaElRef.current;
      const sw = srcEl?.videoWidth || srcEl?.naturalWidth || curAsset.width || 1280;
      const sh = srcEl?.videoHeight || srcEl?.naturalHeight || curAsset.height || 720;
      if (canvas && srcEl && sw > 0 && sh > 0) {
        const rect = canvas.getBoundingClientRect();
        const cw = Math.max(320, Math.round(rect.width || 640));
        const ch = Math.max(180, Math.round(rect.height || 360));
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        const c = canvas.getContext('2d');
        c.clearRect(0, 0, cw, ch);

        const isComparing = Boolean(compareAssetId && (preferredTreatment === 'comparison' || compareAssetId));
        if (isComparing) {
          const cyc = (localT % 3.2) / 3.2;
          const wave = cyc < 0.5 ? cyc * 2 : (1 - cyc) * 2;
          const split = 0.16 + 0.68 * easeInOutCubic(wave);
          const wipeX = cw * split;
          c.save();
          c.beginPath(); c.rect(0, 0, wipeX, ch); c.clip();
          c.drawImage(srcEl, 0, 0, cw, ch);
          c.restore();

          c.save();
          c.beginPath(); c.rect(wipeX, 0, cw - wipeX, ch); c.clip();
          if (compareImgRef.current) {
            c.drawImage(compareImgRef.current, 0, 0, cw, ch);
          } else {
            c.fillStyle = '#1e293b';
            c.fillRect(wipeX, 0, cw - wipeX, ch);
          }
          c.restore();

          c.strokeStyle = '#d4ff00';
          c.lineWidth = 2.5;
          c.beginPath(); c.moveTo(wipeX, 0); c.lineTo(wipeX, ch); c.stroke();
          c.fillStyle = '#0f172a';
          c.beginPath(); c.arc(wipeX, ch * 0.5, 14, 0, Math.PI * 2); c.fill();
          c.stroke();

          const fs = Math.max(11, Math.round(ch * 0.036));
          c.font = `700 ${fs}px "Be Vietnam Pro", sans-serif`;
          const lb = (compareLabelBefore || 'Trước').slice(0, 20);
          const la = (compareLabelAfter || 'Sau').slice(0, 20);
          if (wipeX > 70) {
            const bw = c.measureText(lb).width + 18;
            drawPreviewRoundedRect(c, 10, 10, bw, fs * 1.7, 6);
            c.fillStyle = 'rgba(15,23,42,0.82)'; c.fill();
            c.fillStyle = '#f8fafc'; c.fillText(lb, 19, 10 + fs * 1.2);
          }
          if (cw - wipeX > 70) {
            const aw = c.measureText(la).width + 18;
            drawPreviewRoundedRect(c, cw - aw - 10, 10, aw, fs * 1.7, 6);
            c.fillStyle = 'rgba(15,23,42,0.82)'; c.fill();
            c.fillStyle = '#d4ff00'; c.fillText(la, cw - aw - 1, 10 + fs * 1.2);
          }
          setPreviewStepLabel(`So sánh: ${lb} / ${la}`);
        } else {
          const validAnchors = anchors.filter(a => a && a.rect && a.rect.w > 0 && a.rect.h > 0);
          const usableStart = 0.25;
          const usableEnd = Math.max(usableStart + 1.0, previewDur - 0.45);
          const slot = validAnchors.length ? (usableEnd - usableStart) / validAnchors.length : 1;

          const steps = validAnchors.map((a, idx) => {
            const mode = resolveAnchorMode(a);
            const zoom = Number.isFinite(Number(a.zoom)) && Number(a.zoom) >= 1.05
              ? clampRange(Number(a.zoom), 1.05, 2.2)
              : (mode === 'camera-zoom' ? 1.45 : mode === 'cursor-click' ? 1.3 : 1.45);
            const camZoom = mode === 'camera-zoom' ? zoom : mode === 'cursor-click' ? clampRange(zoom * 0.9, 1.15, 1.55) : 1.0;
            let from = usableStart + idx * slot;
            if (isVideo && Number.isFinite(Number(a.at))) {
              from = clampRange((Number(a.at) - safeIn) / safeRate - 0.4, 0.2, Math.max(0.3, previewDur - 0.8));
            } else if (Number.isFinite(Number(a.from))) {
              from = clampRange(Number(a.from), 0.2, Math.max(0.3, previewDur - 0.8));
            }
            const to = Number.isFinite(Number(a.to)) && Number(a.to) > from + 0.4
              ? Math.min(usableEnd, Number(a.to))
              : usableStart + (idx + 1) * slot;
            return { idx, a, rect: a.rect, mode, zoom, camZoom, label: a.label || `Điểm #${idx + 1}`, from, to };
          });
          steps.sort((x, y) => x.from - y.from || x.idx - y.idx);
          for (let i = 0; i < steps.length; i++) {
            if (i > 0) steps[i].from = Math.max(steps[i].from, steps[i - 1].from + 0.5);
          }
          for (let i = 0; i < steps.length; i++) {
            const nextLim = i + 1 < steps.length ? steps[i + 1].from - 0.04 : usableEnd;
            steps[i].to = Math.max(steps[i].from + 0.48, Math.min(nextLim, steps[i].to));
          }

          const fullCam = { cx: sw * 0.5, cy: sh * 0.5, zoom: 1 };
          const camFor = st => ({
            cx: (st.rect.x + st.rect.w * 0.5) * sw,
            cy: (st.rect.y + st.rect.h * 0.5) * sh,
            zoom: st.camZoom,
          });
          const lerpC = (c1, c2, p) => ({
            cx: c1.cx + (c2.cx - c1.cx) * p,
            cy: c1.cy + (c2.cy - c1.cy) * p,
            zoom: c1.zoom + (c2.zoom - c1.zoom) * p,
          });

          let cam = fullCam;
          let activeSt = null;
          let focusEase = 0;
          let cursorState = { moveT: 0, clickT: 0, alpha: 0 };

          if (!steps.length || localT < steps[0].from) {
            setPreviewStepLabel(steps.length ? 'Mở đầu toàn cảnh' : 'Toàn cảnh (chưa có vùng ghim)');
          } else {
            const ai = steps.findIndex(st => localT >= st.from && localT < st.to);
            if (ai >= 0) {
              const st = steps[ai];
              const prevC = ai === 0 ? fullCam : camFor(steps[ai - 1]);
              const span = Math.max(0.45, st.to - st.from);
              const transDur = Math.min(0.5, span * 0.38);
              const elapsed = localT - st.from;
              const remain = st.to - localT;
              cam = lerpC(prevC, camFor(st), easeInOutCubic(clamp01(elapsed / transDur)));
              const inA = easeOutCubic(clamp01((elapsed - transDur * 0.2) / Math.min(0.3, span * 0.28)));
              const outA = remain < 0.22 ? easeOutCubic(clamp01(remain / 0.22)) : 1;
              focusEase = clamp01(inA * outA);
              activeSt = st;
              setPreviewStepLabel(`Bước ${ai + 1}/${steps.length}: ${st.label} (${st.mode})`);

              const ct = elapsed - transDur * 0.2;
              if (ct > 0) {
                const moveT = easeInOutCubic(clamp01(ct / 0.42));
                const clickT = ct > 0.42 ? clamp01((ct - 0.42) / 0.42) : 0;
                const fadeIn = clamp01(ct / 0.12);
                const fadeOut = 1 - easeInOutCubic(clamp01((ct - Math.max(0.85, span - 0.34)) / 0.3));
                cursorState = { moveT, clickT, alpha: clamp01(fadeIn * fadeOut * outA) };
              }
            } else if (localT >= steps.at(-1).to) {
              const outP = easeInOutCubic(clamp01((localT - steps.at(-1).to) / 0.45));
              cam = lerpC(camFor(steps.at(-1)), fullCam, outP);
              setPreviewStepLabel('Trả về toàn cảnh (Outro)');
            } else {
              for (let k = 0; k < steps.length - 1; k++) {
                if (localT >= steps[k].to && localT < steps[k + 1].from) {
                  const g = Math.max(0.01, steps[k + 1].from - steps[k].to);
                  cam = lerpC(camFor(steps[k]), camFor(steps[k + 1]), easeInOutCubic(clamp01((localT - steps[k].to) / g)));
                  setPreviewStepLabel(`Chuyển sang Bước ${k + 2}...`);
                  break;
                }
              }
            }
          }

          const cropW = sw / cam.zoom;
          const cropH = sh / cam.zoom;
          const cropX = clampRange(cam.cx - cropW * 0.5, 0, sw - cropW);
          const cropY = clampRange(cam.cy - cropH * 0.5, 0, sh - cropH);
          c.drawImage(srcEl, cropX, cropY, cropW, cropH, 0, 0, cw, ch);

          if (activeSt && focusEase > 0.02) {
            const r = activeSt.rect;
            const fx = clampRange(((r.x * sw - cropX) / cropW) * cw, 0, cw);
            const fy = clampRange(((r.y * sh - cropY) / cropH) * ch, 0, ch);
            const fw = clampRange((r.w * sw / cropW) * cw, 6, cw - fx);
            const fh = clampRange((r.h * sh / cropH) * ch, 6, ch - fy);
            const focusRect = { x: fx, y: fy, w: fw, h: fh };

            // 1. Clipped Spotlight dimming & corner brackets
            const dimA = 0.48 * focusEase;
            c.save();
            c.fillStyle = `rgba(8, 12, 20, ${dimA.toFixed(3)})`;
            if (focusRect.y > 0) c.fillRect(0, 0, cw, focusRect.y);
            if (focusRect.y + focusRect.h < ch) c.fillRect(0, focusRect.y + focusRect.h, cw, ch - (focusRect.y + focusRect.h));
            if (focusRect.x > 0) c.fillRect(0, focusRect.y, focusRect.x, focusRect.h);
            if (focusRect.x + focusRect.w < cw) c.fillRect(focusRect.x + focusRect.w, focusRect.y, cw - (focusRect.x + focusRect.w), focusRect.h);
            c.strokeStyle = '#d4ff00';
            c.lineWidth = 2;
            c.strokeRect(focusRect.x, focusRect.y, focusRect.w, focusRect.h);
            drawPreviewBrackets(c, {
              x: Math.max(0, focusRect.x - 3),
              y: Math.max(0, focusRect.y - 3),
              w: Math.min(cw, focusRect.w + 6),
              h: Math.min(ch, focusRect.h + 6),
            }, '#d4ff00', Math.min(cw, ch) * 0.04, 2.5);
            c.restore();

            // 2. Smart Non-overlapping Pop-out Magnifier Card
            if (activeSt.mode === 'spotlight-popout') {
              const scale = clampRange(activeSt.zoom || 1.45, 1.2, 1.85);
              let pw = Math.min(cw * 0.44, Math.max(cw * 0.24, focusRect.w * scale));
              let ph = Math.min(ch * 0.44, Math.max(ch * 0.18, focusRect.h * scale));
              const srcAspect = (r.w * sw) / Math.max(1, r.h * sh);
              if (pw / ph > srcAspect) pw = ph * srcAspect; else ph = pw / srcAspect;
              const gap = Math.min(cw, ch) * 0.035;
              const pad = 10;
              const clampX = vx => clampRange(vx, pad, Math.max(pad, cw - pw - pad));
              const clampY = vy => clampRange(vy, pad, Math.max(pad, ch - ph - pad));
              const cands = [
                { side: 'right', x: clampX(focusRect.x + focusRect.w + gap), y: clampY(focusRect.y + (focusRect.h - ph) * 0.5) },
                { side: 'left', x: clampX(focusRect.x - pw - gap), y: clampY(focusRect.y + (focusRect.h - ph) * 0.5) },
                { side: 'bottom', x: clampX(focusRect.x + (focusRect.w - pw) * 0.5), y: clampY(focusRect.y + focusRect.h + gap) },
                { side: 'top', x: clampX(focusRect.x + (focusRect.w - pw) * 0.5), y: clampY(focusRect.y - ph - gap) },
              ];
              let best = cands[0], bestScore = Infinity;
              for (const cand of cands) {
                const sc = rectOverlapArea({ x: cand.x, y: cand.y, w: pw, h: ph }, focusRect);
                if (sc < bestScore) { bestScore = sc; best = cand; }
              }
              const anim = 0.86 + 0.14 * focusEase;
              const aw = pw * anim, ah = ph * anim;
              const ax = best.x + (pw - aw) * 0.5, ay = best.y + (ph - ah) * 0.5;
              c.save();
              c.globalAlpha = focusEase;
              const sx = best.side === 'right' ? focusRect.x + focusRect.w : best.side === 'left' ? focusRect.x : focusRect.x + focusRect.w * 0.5;
              const sy = best.side === 'bottom' ? focusRect.y + focusRect.h : best.side === 'top' ? focusRect.y : focusRect.y + focusRect.h * 0.5;
              const ex = best.side === 'right' ? ax : best.side === 'left' ? ax + aw : ax + aw * 0.5;
              const ey = best.side === 'bottom' ? ay : best.side === 'top' ? ay + ah : ay + ah * 0.5;
              c.strokeStyle = '#d4ff00'; c.lineWidth = 2;
              c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
              drawPreviewRoundedRect(c, ax - 2, ay - 2, aw + 4, ah + 4, 8);
              c.fillStyle = '#0f172a'; c.fill();
              c.save();
              drawPreviewRoundedRect(c, ax, ay, aw, ah, 7);
              c.clip();
              c.drawImage(srcEl, r.x * sw, r.y * sh, r.w * sw, r.h * sh, ax, ay, aw, ah);
              c.restore();
              c.strokeStyle = '#d4ff00'; c.lineWidth = 2;
              drawPreviewRoundedRect(c, ax, ay, aw, ah, 7);
              c.stroke();
              c.restore();
            } else if (activeSt.label) {
              // 3. Callout Badge
              const fs = Math.max(11, Math.round(ch * 0.034));
              c.save();
              c.globalAlpha = focusEase;
              c.font = `600 ${fs}px "Be Vietnam Pro", sans-serif`;
              const txt = activeSt.label.slice(0, 36);
              const bw = Math.min(cw - 20, c.measureText(txt).width + 20);
              const bh = fs * 1.8;
              const by = focusRect.y - bh - 8 >= 6 ? focusRect.y - bh - 8 : Math.min(ch - bh - 6, focusRect.y + focusRect.h + 8);
              const bx = clampRange(focusRect.x + (focusRect.w - bw) * 0.5, 6, Math.max(6, cw - bw - 6));
              drawPreviewRoundedRect(c, bx, by, bw, bh, 6);
              c.fillStyle = '#0f172a'; c.fill();
              c.strokeStyle = '#d4ff00'; c.lineWidth = 1.6; c.stroke();
              c.fillStyle = '#f8fafc';
              c.textAlign = 'center'; c.textBaseline = 'middle';
              c.fillText(txt, bx + bw * 0.5, by + bh * 0.52);
              c.restore();
            }

            // 4. Cursor Click & Ripple
            if (activeSt.mode === 'cursor-click' && cursorState.alpha > 0.01) {
              const tx = focusRect.x + focusRect.w * 0.5;
              const ty = focusRect.y + focusRect.h * 0.5;
              const sx = clampRange(tx + cw * 0.16, 14, cw - 14);
              const sy = clampRange(ty + ch * 0.16, 14, ch - 14);
              const curX = sx + (tx - sx) * cursorState.moveT;
              const curY = sy + (ty - sy) * cursorState.moveT;
              const clickScale = cursorState.clickT > 0 && cursorState.clickT < 0.5
                ? 1 - 0.16 * Math.sin(cursorState.clickT * 2 * Math.PI)
                : 1;
              drawPreviewCursor(c, curX, curY, Math.max(15, Math.min(cw, ch) * 0.048), clickScale, '#d4ff00', cursorState.clickT, cursorState.alpha);
            }
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [previewEffect, previewPlaying, anchors, compareAssetId, compareLabelBefore, compareLabelAfter, preferredTreatment, isVideo, safeIn, safeOut, safeRate, previewDur, curAsset.width, curAsset.height]);

  const relPoint = e => {
    const box = (mediaElRef.current || stageRef.current)?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return { x: 0.5, y: 0.5 };
    return {
      x: clamp01((e.clientX - box.left) / box.width),
      y: clamp01((e.clientY - box.top) / box.height),
    };
  };

  const pauseIfPlaying = () => {
    if (isVideo && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setPlaying(false);
    }
  };

  const onStageDown = e => {
    if (isVideo || e.button !== 0 || previewEffect) return;
    e.preventDefault();
    pauseIfPlaying();
    try { stageRef.current?.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    const p = relPoint(e);
    pointerOpRef.current = { type: 'draw', startPt: p, rect: { x: p.x, y: p.y, w: 0, h: 0 } };
    setDragRect({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onBoxDown = (e, idx) => {
    if (e.button !== 0 || previewEffect) return;
    e.stopPropagation();
    e.preventDefault();
    pauseIfPlaying();
    setSelectedAnchor(idx);
    const target = anchors[idx];
    if (!target?.rect) return;
    try { stageRef.current?.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    const p = relPoint(e);
    pointerOpRef.current = { type: 'move', idx, startPt: p, origRect: { ...target.rect } };
  };

  const onHandleDown = (e, idx, handle) => {
    if (e.button !== 0 || previewEffect) return;
    e.stopPropagation();
    e.preventDefault();
    pauseIfPlaying();
    setSelectedAnchor(idx);
    const target = anchors[idx];
    if (!target?.rect) return;
    try { stageRef.current?.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    const p = relPoint(e);
    pointerOpRef.current = { type: 'resize', idx, handle, startPt: p, origRect: { ...target.rect } };
  };

  const onStageMove = e => {
    const op = pointerOpRef.current;
    if (!op) return;
    const p = relPoint(e);
    if (op.type === 'draw') {
      const s = op.startPt;
      const next = {
        x: Math.min(s.x, p.x),
        y: Math.min(s.y, p.y),
        w: Math.abs(p.x - s.x),
        h: Math.abs(p.y - s.y),
      };
      op.rect = next;
      setDragRect(next);
      return;
    }
    if (op.type === 'move') {
      const dx = p.x - op.startPt.x;
      const dy = p.y - op.startPt.y;
      const w = op.origRect.w;
      const h = op.origRect.h;
      const x = +Math.max(0, Math.min(1 - w, op.origRect.x + dx)).toFixed(4);
      const y = +Math.max(0, Math.min(1 - h, op.origRect.y + dy)).toFixed(4);
      setAnchors(prev => prev.map((a, i) => i === op.idx ? { ...a, rect: { x, y, w, h } } : a));
      return;
    }
    if (op.type === 'resize') {
      const o = op.origRect;
      const dx = p.x - op.startPt.x;
      const dy = p.y - op.startPt.y;
      let x1 = o.x;
      let y1 = o.y;
      let x2 = o.x + o.w;
      let y2 = o.y + o.h;
      if (op.handle.includes('w')) x1 = Math.max(0, Math.min(x2 - MIN_BOX_SIZE, o.x + dx));
      if (op.handle.includes('e')) x2 = Math.min(1, Math.max(x1 + MIN_BOX_SIZE, o.x + o.w + dx));
      if (op.handle.includes('n')) y1 = Math.max(0, Math.min(y2 - MIN_BOX_SIZE, o.y + dy));
      if (op.handle.includes('s')) y2 = Math.min(1, Math.max(y1 + MIN_BOX_SIZE, o.y + o.h + dy));
      const rect = {
        x: +x1.toFixed(4),
        y: +y1.toFixed(4),
        w: +(x2 - x1).toFixed(4),
        h: +(y2 - y1).toFixed(4),
      };
      setAnchors(prev => prev.map((a, i) => i === op.idx ? { ...a, rect } : a));
    }
  };

  const onStageUp = e => {
    const op = pointerOpRef.current;
    if (!op) return;
    pointerOpRef.current = null;
    try {
      if (e?.pointerId != null && stageRef.current?.hasPointerCapture?.(e.pointerId)) {
        stageRef.current.releasePointerCapture(e.pointerId);
      }
    } catch { /* ignore */ }
    if (op.type !== 'draw') return;
    const r = op.rect;
    setDragRect(null);
    if (!r || r.w < MIN_BOX_SIZE || r.h < MIN_BOX_SIZE) return;
    const nextAnchor = {
      id: `pin-${Date.now().toString(36).slice(-4)}`,
      kind: 'panel',
      label: userNote.trim() || `Vùng nhấn ${anchors.length + 1}`,
      rect: {
        x: +r.x.toFixed(4),
        y: +r.y.toFixed(4),
        w: +Math.min(1 - r.x, r.w).toFixed(4),
        h: +Math.min(1 - r.y, r.h).toFixed(4),
      },
      ...(isVideo ? { at: +Math.max(0, Math.min(duration, curTime)).toFixed(2) } : {}),
    };
    setAnchors(prev => {
      const cleaned = prev.filter(a => !['panel-1', 'cta-2'].includes(a.id));
      const next = [...cleaned, nextAnchor].slice(0, 6);
      setSelectedAnchor(next.length - 1);
      return next;
    });
  };

  const moveAnchor = (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= anchors.length) return;
    setAnchors(prev => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
    setSelectedAnchor(targetIdx);
  };

  const autoSpaceAnchors = () => {
    if (anchors.length < 2) return;
    if (isVideo) {
      const span = Math.max(0.4, safeOut - safeIn);
      const step = span / anchors.length;
      setAnchors(prev => prev.map((a, i) => ({
        ...a,
        at: +(safeIn + (i + 0.35) * step).toFixed(2),
      })));
    } else {
      const total = Math.max(3.6, anchors.length * 1.65 + 0.9);
      const slot = (total - 0.8) / anchors.length;
      setAnchors(prev => prev.map((a, i) => ({
        ...a,
        from: +(0.35 + i * slot).toFixed(2),
        to: +(0.35 + (i + 1) * slot - 0.05).toFixed(2),
      })));
    }
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < safeIn - 0.05 || v.currentTime >= safeOut - 0.05) {
        v.currentTime = safeIn;
        setCurTime(safeIn);
      }
      v.playbackRate = safeRate;
      v.muted = previewMuted;
      v.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const seekVideo = t => {
    const clamped = Math.max(0, Math.min(duration, Number(t) || 0));
    setCurTime(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const selectSegment = seg => {
    seekVideo(seg.from);
    setClipIn(+Number(seg.from).toFixed(2));
    setClipOut(+Number(seg.to).toFixed(2));
    if (seg.suggestedRate) setClipRate(+Number(seg.suggestedRate).toFixed(2));
    if (!userNote.trim() && seg.label) setUserNote(seg.label);
    if (seg.rect) {
      setAnchors(prev => {
        const cleaned = prev.filter(a => !['panel-1', 'cta-2'].includes(a.id) && a.id !== (seg.id || 'seg-focus'));
        const next = [{
          id: seg.id || 'seg-focus',
          kind: 'panel',
          label: seg.label || 'Điểm nhấn đoạn clip',
          rect: { ...seg.rect },
          at: +Number(seg.from).toFixed(2),
        }, ...cleaned].slice(0, 6);
        setSelectedAnchor(0);
        return next;
      });
    }
  };

  const runVisionAnalyze = async () => {
    setAnalyzing(true);
    setErr('');
    try {
      const res = await api.analyzeProjectMedia(projectId, curAsset.id);
      if (res?.asset) {
        setCurAsset(res.asset);
        if (res.asset.role) setRole(res.asset.role);
        if (res.asset.preferredTreatment) setPreferredTreatment(res.asset.preferredTreatment);
        if (Array.isArray(res.asset.anchors) && res.asset.anchors.length) {
          setAnchors(res.asset.anchors.map(a => ({ ...a, rect: { ...a.rect } })));
          setSelectedAnchor(0);
        }
        onSaved?.(res.assets, res.asset, res.usedInScenes);
      }
    } catch (e) {
      setErr(e?.message || 'Không thể phân tích Vision lúc này.');
    } finally {
      setAnalyzing(false);
    }
  };

  const saveAll = async ({ applyNow = false } = {}) => {
    setSaving(true);
    setErr('');
    try {
      const primary = anchors[selectedAnchor] || anchors[0] || null;
      const cleanAnchors = isVideo ? [] : anchors.map(a => ({
        id: a.id,
        kind: a.kind || 'region',
        label: a.label || '',
        rect: { ...a.rect },
        source: 'user',
        ...(a.effect && a.effect !== 'auto' ? { effect: a.effect } : {}),
        ...(Number.isFinite(Number(a.at)) && a.at !== '' ? { at: +Math.max(0, Number(a.at)).toFixed(2) } : {}),
        ...(Number.isFinite(Number(a.from)) && Number.isFinite(Number(a.to)) && Number(a.to) > Number(a.from)
          ? { from: +Number(a.from).toFixed(2), to: +Number(a.to).toFixed(2) } : {}),
        ...(Number.isFinite(Number(a.zoom)) && Number(a.zoom) >= 1.05 ? { zoom: +Number(a.zoom).toFixed(2) } : {}),
      }));
      const patch = {
        userNote: userNote.trim() || null,
        role,
        preferredTreatment: compareAssetId ? 'comparison' : (preferredTreatment || null),
        compareWith: compareAssetId ? {
          assetId: compareAssetId,
          labelBefore: compareLabelBefore.trim() || 'Trước',
          labelAfter: compareLabelAfter.trim() || 'Sau',
        } : null,
        ...(isVideo ? {} : {
          anchors: cleanAnchors,
          focalRect: primary ? primary.rect : null,
          focalPoint: primary ? {
            x: +(primary.rect.x + primary.rect.w * 0.5).toFixed(4),
            y: +(primary.rect.y + primary.rect.h * 0.5).toFixed(4),
          } : null,
        }),
      };
      if (isVideo) {
        const sIn = Math.max(0, Math.min(duration - 0.2, Number(clipIn) || 0));
        const sOut = Math.max(sIn + 0.2, Math.min(duration, Number(clipOut) || duration));
        patch.clipRange = {
          in: +sIn.toFixed(2),
          out: +sOut.toFixed(2),
          rate: +clipRate || 1,
          ...(preserveAudio ? { preserveAudio: true, audioDb: +clipAudioDb } : {}),
        };
      }
      const res = await api.updateProjectMedia(projectId, curAsset.id, patch);
      onSaved?.(res.assets, res.asset, res.usedInScenes);
      if (applyNow && hasCode && !busy) {
        await api.resume(projectId, 'code');
        onApplied?.(res);
      }
      onClose?.();
    } catch (e) {
      setErr(e?.message || 'Lưu thông tin thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const framePreviewClass = previewEffect
    ? (preferredTreatment === 'device-browser' ? ' is-frame-browser'
      : preferredTreatment === 'device-phone' ? ' is-frame-phone'
      : preferredTreatment === 'perspective-3d' ? ' is-frame-3d' : '')
    : '';

  return (
    <div className="saas-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Chỉnh sửa và ghim điểm nhấn tư liệu">
      <div className="media-studio-modal" onClick={e => e.stopPropagation()}>
        <div className="media-studio-head">
          <div>
            <h3>{isVideo ? 'Chỉnh Tư liệu Video & Đoạn trích' : 'Chỉnh Tư liệu Demo & Ghim Điểm nhấn'}</h3>
            <span className="media-studio-sub">
              {isVideo
                ? `Video trình chiếu sạch (không phủ tương tác che thông tin) · ${curAsset.width || '?'}×${curAsset.height || '?'} · ${duration}s`
                : `Kéo vẽ hộp mới hoặc kéo thả / đổi cỡ vùng ghim trực tiếp · ${curAsset.width || '?'}×${curAsset.height || '?'}`}
            </span>
          </div>
          <button type="button" className="saas-pure-auth-close" onClick={onClose} aria-label="Đóng">
            <IconClose size={15} />
          </button>
        </div>

        <div className="media-studio-body">
          <div className="media-studio-left">
            <div className="media-studio-stage-toolbar">
              <span className="media-studio-sub">
                {isVideo
                  ? 'Xem trước đoạn cắt và tốc độ phát; video sẽ giữ sạch toàn khung trong thành phẩm.'
                  : previewEffect
                    ? (previewStepLabel || 'Đang chạy mô phỏng chuỗi chuyển động trên Canvas.')
                    : 'Kéo trên hình để tạo vùng ghim; kéo thân hộp để dời, kéo 8 góc để chỉnh cỡ.'}
              </span>
              {!isVideo ? (
                <button
                  type="button"
                  className={'chip' + (previewEffect ? ' active' : '')}
                  onClick={() => {
                    const next = !previewEffect;
                    setPreviewEffect(next);
                    if (next) {
                      previewClockRef.current = 0;
                      setPreviewClock(0);
                      setPreviewPlaying(true);
                    }
                  }}
                >
                  <IconSpark size={12} /> {previewEffect ? 'Thoát xem trước' : 'Xem trước hiệu ứng'}
                </button>
              ) : null}
            </div>

            <div className={'media-studio-frame-wrap' + framePreviewClass}>
              {previewEffect && preferredTreatment === 'device-browser' ? (
                <div className="media-studio-frame-chrome" aria-hidden="true">
                  <span /><span /><span />
                  <small>{curAsset.name || 'demo.app'}</small>
                </div>
              ) : null}
              {previewEffect && preferredTreatment === 'device-phone' ? (
                <div className="media-studio-phone-island" aria-hidden="true" />
              ) : null}

              <div
                ref={stageRef}
                className={'media-studio-stage' + (!isVideo && previewEffect ? ' is-previewing' : '')}
                onPointerDown={onStageDown}
                onPointerMove={onStageMove}
                onPointerUp={onStageUp}
                onPointerCancel={onStageUp}
                title={isVideo ? 'Xem trước video demo (hiển thị sạch không che thông tin)' : previewEffect ? 'Chế độ xem trước chuỗi chuyển động Canvas' : 'Nhấn và kéo để ghim vùng nổi bật cho hiệu ứng Zoom / Spotlight'}
              >
                <div className="media-studio-stage-inner">
                  {isVideo ? (
                    <video
                      ref={setMediaEl}
                      src={rawSrc}
                      muted={previewMuted}
                      playsInline
                      preload="metadata"
                      onTimeUpdate={e => {
                        const v = e.currentTarget;
                        const t = v.currentTime;
                        setCurTime(t);
                        if (!v.paused && t >= safeOut - 0.02) {
                          v.currentTime = safeIn;
                          setCurTime(safeIn);
                        }
                      }}
                      onEnded={() => setPlaying(false)}
                      onError={e => {
                        if (e.currentTarget.dataset.proxyTried) return;
                        e.currentTarget.dataset.proxyTried = '1';
                        e.currentTarget.src = proxyVideoSrc;
                      }}
                    />
                  ) : (
                    <img ref={setMediaEl} src={rawSrc} alt={curAsset.id} draggable={false} />
                  )}

                  {!isVideo && previewEffect ? (
                    <canvas
                      ref={previewCanvasRef}
                      className="media-studio-preview-canvas"
                      aria-label="Khung mô phỏng chuyển động đa bước"
                    />
                  ) : !isVideo ? anchors.map((a, idx) => {
                    const isSel = selectedAnchor === idx;
                    return (
                      <div
                        key={a.id || idx}
                        className={'media-studio-box is-movable' + (isSel ? ' is-selected' : '')}
                        style={{
                          left: `${a.rect.x * 100}%`,
                          top: `${a.rect.y * 100}%`,
                          width: `${a.rect.w * 100}%`,
                          height: `${a.rect.h * 100}%`,
                        }}
                        onPointerDown={e => onBoxDown(e, idx)}
                      >
                        <span className="media-studio-box-badge">
                          {idx + 1}. {a.label || a.kind}{isVideo && Number.isFinite(Number(a.at)) ? ` · ${a.at}s` : ''}
                        </span>
                        {isSel ? HANDLES.map(h => (
                          <span
                            key={h}
                            className={`media-studio-handle is-${h}`}
                            onPointerDown={e => onHandleDown(e, idx, h)}
                          />
                        )) : null}
                      </div>
                    );
                  }) : null}

                  {dragRect && dragRect.w > 0.01 ? (
                    <div
                      className="media-studio-box is-drawing"
                      style={{
                        left: `${dragRect.x * 100}%`,
                        top: `${dragRect.y * 100}%`,
                        width: `${dragRect.w * 100}%`,
                        height: `${dragRect.h * 100}%`,
                      }}
                    />
                  ) : null}
                </div>
              </div>
            </div>

            {!isVideo && previewEffect ? (
              <div className="media-studio-transport">
                <button
                  type="button"
                  className="chip"
                  onClick={() => setPreviewPlaying(p => !p)}
                >
                  {previewPlaying ? <IconPause size={12} /> : <IconPlay size={12} />} {previewPlaying ? 'Dừng mô phỏng' : 'Chạy mô phỏng'}
                </button>
                <div className="media-studio-scrub-wrap">
                  <input
                    type="range"
                    min={0}
                    max={previewDur}
                    step={0.05}
                    value={previewClock}
                    onChange={e => {
                      const nextT = Number(e.target.value) || 0;
                      setPreviewPlaying(false);
                      previewClockRef.current = nextT;
                      setPreviewClock(nextT);
                      if (isVideo && videoRef.current) {
                        seekVideo(safeIn + nextT * safeRate);
                      }
                    }}
                    aria-label="Thanh tua mô phỏng chuyển động"
                  />
                </div>
                <span className="mono">{previewClock.toFixed(1)}s / {previewDur.toFixed(1)}s</span>
              </div>
            ) : null}

            {isVideo ? (
              <div className="media-studio-transport">
                <button type="button" className="chip" onClick={togglePlay}>
                  {playing ? <IconPause size={12} /> : <IconPlay size={12} />} {playing ? 'Tạm dừng' : `Phát đoạn ${safeIn.toFixed(1)}-${safeOut.toFixed(1)}s`}
                </button>
                <div className="media-studio-scrub-wrap">
                  <div className="media-studio-trim-bar" aria-hidden="true">
                    <div
                      className="media-studio-trim-fill"
                      style={{
                        left: `${(safeIn / duration) * 100}%`,
                        width: `${Math.max(1, ((safeOut - safeIn) / duration) * 100)}%`,
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration}
                    step={0.05}
                    value={curTime}
                    onChange={e => seekVideo(e.target.value)}
                    aria-label="Thanh tua thời gian clip demo"
                  />
                </div>
                <button
                  type="button"
                  className="chip"
                  onClick={() => setPreviewMuted(m => !m)}
                  title={previewMuted ? 'Bật nghe thử âm thanh gốc' : 'Tắt tiếng khi phát thử'}
                  aria-label="Bật tắt âm thanh xem thử"
                >
                  <IconVolume size={13} muted={previewMuted} />
                </button>
                <span className="mono">{curTime.toFixed(1)}s / {duration.toFixed(1)}s</span>
              </div>
            ) : null}
          </div>

          <div className="media-studio-right">
            <div className="media-studio-vision-box">
              <div className="media-studio-vision-head">
                <strong>AI Vision Hiểu Tư Liệu</strong>
                <button type="button" className="chip media-studio-ai-btn" disabled={analyzing} onClick={runVisionAnalyze}>
                  <IconSpark size={12} /> {analyzing ? 'Đang quét hình…' : 'AI phân tích lại'}
                </button>
              </div>
              <p className="media-studio-vision-text">
                {curAsset.vision?.summary || 'Chưa có tóm tắt Vision. Nhấn nút trên để AI tự đọc giao diện & chia phân đoạn.'}
              </p>
              {Array.isArray(curAsset.segments) && curAsset.segments.length ? (
                <div className="media-studio-segments">
                  <div className="media-studio-label">Phân đoạn gợi ý (bấm để chọn cắt nhanh):</div>
                  <div className="media-studio-seg-list">
                    {curAsset.segments.map((seg, i) => (
                      <button key={seg.id || i} type="button" className="media-studio-seg-chip" onClick={() => selectSegment(seg)}>
                        <span className="mono">{seg.from.toFixed(1)}–{seg.to.toFixed(1)}s{seg.suggestedRate ? ` · ${seg.suggestedRate}x` : ''}</span>
                        <span>{seg.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <label className="media-studio-field">
              <span className="media-studio-label">Ghi chú vai trò cho AI (cảnh nào / nói về gì)</span>
              <input
                type="text"
                value={userNote}
                maxLength={240}
                placeholder="VD: Màn hình Dashboard bấm nút Export MP4…"
                onChange={e => setUserNote(e.target.value)}
              />
            </label>

            <div className="media-studio-row2">
              <label className="media-studio-field">
                <span className="media-studio-label">Loại tư liệu</span>
                <select value={role} onChange={e => setRole(e.target.value)}>
                  {(ROLES_BY_KIND[curAsset.kind] || ROLES_BY_KIND.image).map(r => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </label>

              <label className="media-studio-field">
                <span className="media-studio-label">Khung trình diễn</span>
                <select value={preferredTreatment} onChange={e => setPreferredTreatment(e.target.value)}>
                  {TREATMENTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
            </div>

            {peerAssets.length > 0 ? (
              <div className="media-studio-compare-box">
                <label className="media-studio-field">
                  <span className="media-studio-label">Ghép So sánh Trước / Sau (Before / After)</span>
                  <select
                    value={compareAssetId}
                    onChange={e => {
                      const val = e.target.value;
                      setCompareAssetId(val);
                      if (val) setPreferredTreatment('comparison');
                      else if (preferredTreatment === 'comparison') setPreferredTreatment('');
                    }}
                  >
                    <option value="">Không ghép (chỉ trình diễn tư liệu này)</option>
                    {peerAssets.map(pa => (
                      <option key={pa.id} value={pa.id}>
                        {`Đối chiếu với: ${pa.id} (${pa.kind})`}
                      </option>
                    ))}
                  </select>
                </label>
                {compareAssetId ? (
                  <div className="media-studio-row2">
                    <label className="media-studio-field">
                      <span className="media-studio-label">Nhãn bên trái (Trước)</span>
                      <input
                        type="text"
                        maxLength={24}
                        value={compareLabelBefore}
                        onChange={e => setCompareLabelBefore(e.target.value)}
                      />
                    </label>
                    <label className="media-studio-field">
                      <span className="media-studio-label">Nhãn bên phải (Sau)</span>
                      <input
                        type="text"
                        maxLength={24}
                        value={compareLabelAfter}
                        onChange={e => setCompareLabelAfter(e.target.value)}
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            ) : null}

            {isVideo ? (
              <div className="media-studio-trim">
                <div className="media-studio-label">Đoạn trích &amp; Tốc độ phát</div>
                <div className="media-studio-trim-row">
                  <label>
                    <span>Vào (s)</span>
                    <input type="number" min={0} max={Math.max(0, clipOut - 0.2)} step={0.1} value={clipIn} onChange={e => setClipIn(+e.target.value)} />
                    <button type="button" className="chip" onClick={() => setClipIn(+Math.min(clipOut - 0.2, curTime).toFixed(2))}>Đặt tại {curTime.toFixed(1)}s</button>
                  </label>
                  <label>
                    <span>Ra (s)</span>
                    <input type="number" min={clipIn + 0.2} max={duration} step={0.1} value={clipOut} onChange={e => setClipOut(+e.target.value)} />
                    <button type="button" className="chip" onClick={() => setClipOut(+Math.max(clipIn + 0.2, curTime).toFixed(2))}>Đặt tại {curTime.toFixed(1)}s</button>
                  </label>
                </div>
                <div className="media-studio-speeds">
                  <span>Tốc độ:</span>
                  {SPEEDS.map(sp => (
                    <button
                      key={sp}
                      type="button"
                      className={'chip' + (Math.abs(clipRate - sp) < 0.05 ? ' active' : '')}
                      onClick={() => setClipRate(sp)}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
                <div className="media-studio-audio-row">
                  <label className="media-studio-audio-toggle">
                    <input
                      type="checkbox"
                      checked={preserveAudio}
                      onChange={e => {
                        const checked = e.target.checked;
                        setPreserveAudio(checked);
                        setPreviewMuted(!checked);
                      }}
                    />
                    <span>Giữ âm thanh gốc clip</span>
                  </label>
                  {preserveAudio ? (
                    <select value={clipAudioDb} onChange={e => setClipAudioDb(Number(e.target.value))} aria-label="Mức âm lượng âm thanh gốc clip">
                      <option value={-14}>Nhỏ làm nền (-14 dB)</option>
                      <option value={-6}>Vừa phải (-6 dB)</option>
                      <option value={0}>Rõ ngang (-0 dB)</option>
                    </select>
                  ) : null}
                </div>
              </div>
            ) : null}

            {isVideo ? (
              <div className="media-studio-empty">
                Video sẽ được trình chiếu sạch để không che mất chữ hay thao tác trong clip. Hãy chỉnh đoạn cắt (Vào/Ra), tốc độ phát và tóm tắt nội dung video ở ô Ghi chú bên trên để AI nêu đúng thông tin trong lời bình.
              </div>
            ) : (
            <div className="media-studio-anchors">
              <div className="media-studio-anchors-head">
                <span className="media-studio-label">Chuỗi vùng ghim đa bước ({anchors.length})</span>
                <div className="media-studio-anchors-actions">
                  {anchors.length >= 2 ? (
                    <button type="button" className="chip" onClick={autoSpaceAnchors} title="Tự động chia đều mốc thời gian qua các bước">
                      Tự chia nhịp
                    </button>
                  ) : null}
                  {anchors.length ? (
                    <button type="button" className="chip" onClick={() => setAnchors([])}>Xóa hết</button>
                  ) : null}
                </div>
              </div>
              {!anchors.length ? (
                <div className="media-studio-empty">Chưa có vùng ghim. Hãy kéo chuột trên hình bên trái để khoanh vùng cần Zoom / Spotlight.</div>
              ) : (
                <div className="media-studio-anchor-list">
                  {anchors.map((a, idx) => (
                    <div
                      key={a.id || idx}
                      className={'media-studio-anchor-row' + (selectedAnchor === idx ? ' is-selected' : '')}
                      onClick={() => {
                        setSelectedAnchor(idx);
                        if (isVideo && Number.isFinite(Number(a.at))) seekVideo(Number(a.at));
                      }}
                    >
                      <div className="media-studio-anchor-top">
                        <div className="media-studio-anchor-order" onClick={e => e.stopPropagation()}>
                          <span className="mono">#{idx + 1}</span>
                          {anchors.length > 1 ? (
                            <span className="media-studio-order-btns">
                              <button
                                type="button"
                                className="chip"
                                disabled={idx === 0}
                                onClick={() => moveAnchor(idx, -1)}
                                aria-label="Đưa bước này lên trước"
                              >
                                ^
                              </button>
                              <button
                                type="button"
                                className="chip"
                                disabled={idx === anchors.length - 1}
                                onClick={() => moveAnchor(idx, 1)}
                                aria-label="Đưa bước này xuống sau"
                              >
                                v
                              </button>
                            </span>
                          ) : null}
                        </div>
                        <select
                          value={a.kind || 'region'}
                          onClick={e => e.stopPropagation()}
                          onChange={e => setAnchors(prev => prev.map((x, i) => i === idx ? { ...x, kind: e.target.value } : x))}
                        >
                          {ANCHOR_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                        </select>
                        <select
                          value={a.effect || ''}
                          onClick={e => e.stopPropagation()}
                          onChange={e => setAnchors(prev => prev.map((x, i) => {
                            if (i !== idx) return x;
                            const val = e.target.value;
                            if (!val) { const { effect: _omit, ...rest } = x; return rest; }
                            return { ...x, effect: val };
                          }))}
                          aria-label="Hiệu ứng vùng ghim"
                        >
                          {EFFECT_OPTIONS.map(ef => <option key={ef.value || 'auto'} value={ef.value}>{ef.label}</option>)}
                        </select>
                        <select
                          value={a.zoom ? String(a.zoom) : ''}
                          onClick={e => e.stopPropagation()}
                          onChange={e => setAnchors(prev => prev.map((x, i) => {
                            if (i !== idx) return x;
                            const val = Number(e.target.value);
                            if (!val) { const { zoom: _omit, ...rest } = x; return rest; }
                            return { ...x, zoom: val };
                          }))}
                          aria-label="Mức phóng đại vùng ghim"
                        >
                          {ZOOM_OPTIONS.map(zo => <option key={zo.value || 'def'} value={zo.value}>{zo.label}</option>)}
                        </select>
                        <button
                          type="button"
                          className="studio-asset-del chip"
                          onClick={e => { e.stopPropagation(); setAnchors(prev => prev.filter((_, i) => i !== idx)); }}
                        >
                          ×
                        </button>
                      </div>
                      <div className="media-studio-anchor-sub">
                        <input
                          type="text"
                          value={a.label || ''}
                          placeholder="Tên vùng nổi bật…"
                          onClick={e => e.stopPropagation()}
                          onChange={e => setAnchors(prev => prev.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))}
                        />
                        {isVideo ? (
                          <div className="media-studio-anchor-time" onClick={e => e.stopPropagation()}>
                            <input
                              type="number"
                              min={0}
                              max={duration}
                              step={0.1}
                              value={a.at ?? ''}
                              placeholder="Mốc s"
                              aria-label="Mốc thời gian hiệu ứng (giây)"
                              onChange={e => {
                                const raw = e.target.value;
                                setAnchors(prev => prev.map((x, i) => {
                                  if (i !== idx) return x;
                                  if (raw === '') { const { at: _omit, ...rest } = x; return rest; }
                                  return { ...x, at: +Math.max(0, Math.min(duration, Number(raw) || 0)).toFixed(2) };
                                }));
                              }}
                            />
                            <button
                              type="button"
                              className="chip"
                              onClick={() => setAnchors(prev => prev.map((x, i) => i === idx ? { ...x, at: +curTime.toFixed(2) } : x))}
                            >
                              {`Gắn ${curTime.toFixed(1)}s`}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}

            {err ? <div className="send-err" role="alert">{err}</div> : null}
          </div>
        </div>

        <div className="media-studio-foot">
          <button type="button" className="chip" onClick={onClose}>Hủy</button>
          <button type="button" className="chip" disabled={saving} onClick={() => saveAll({ applyNow: false })}>
            <IconCheck size={14} /> {saving ? 'Đang lưu…' : 'Lưu cấu hình tư liệu'}
          </button>
          {hasCode ? (
            <button type="button" className="btn media-studio-save" disabled={saving || busy} onClick={() => saveAll({ applyNow: true })}>
              <IconSpark size={14} /> {saving ? 'Đang áp dụng…' : 'Lưu & Áp dụng vào video'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
