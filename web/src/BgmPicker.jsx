import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { activeCustomVoForState, pickBgmSelection, refreshBgmLibrary, removeBgmFromLibrary, setS, uploadAndSelectBgm } from './state.mjs';
import { stopVoicePreview } from './VoicePicker.jsx';
import {
  IconCheck,
  IconClose,
  IconMusic,
  IconPause,
  IconPlay,
  IconRefresh,
  IconTrash,
  IconVolume,
} from './Icons.jsx';
import './voice-picker.css';

const AUDIO_ACCEPT = '.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,audio/*';

let bgmPv = { playingKey: '', loadingKey: '', error: '' };
const bgmPvSubs = new Set();
const setBgmPv = patch => {
  bgmPv = { ...bgmPv, ...patch };
  bgmPvSubs.forEach(fn => fn());
};
export const useBgmPreviewState = () => useSyncExternalStore(
  cb => { bgmPvSubs.add(cb); return () => bgmPvSubs.delete(cb); },
  () => bgmPv,
);

let activeBgmAudio = null;
let activeBgmSeq = 0;

export function stopBgmPreview() {
  activeBgmSeq++;
  if (activeBgmAudio) {
    try {
      activeBgmAudio.pause();
      activeBgmAudio.currentTime = 0;
    } catch { /* ignore */ }
    activeBgmAudio = null;
  }
  setBgmPv({ playingKey: '', loadingKey: '', error: '' });
}

if (typeof window !== 'undefined') {
  window.addEventListener('delyai:voice-preview-start', () => {
    stopBgmPreview();
  });
}

export function toggleBgmPreview(url, key) {
  if (!url || !key) return;
  if (bgmPv.playingKey === key || bgmPv.loadingKey === key) {
    stopBgmPreview();
    return;
  }
  stopVoicePreview();
  stopBgmPreview();
  const seq = ++activeBgmSeq;
  const audio = new Audio(url);
  audio.volume = 0.55;
  activeBgmAudio = audio;
  setBgmPv({ loadingKey: key, playingKey: '', error: '' });
  audio.onplaying = () => {
    if (seq === activeBgmSeq) setBgmPv({ loadingKey: '', playingKey: key, error: '' });
  };
  audio.onended = () => {
    if (seq === activeBgmSeq) {
      activeBgmAudio = null;
      setBgmPv({ loadingKey: '', playingKey: '' });
    }
  };
  audio.onerror = () => {
    if (seq === activeBgmSeq) {
      activeBgmAudio = null;
      const msg = 'Không phát được file nhạc nền này.';
      setBgmPv({ loadingKey: '', playingKey: '', error: msg });
      setS({ toast: msg });
    }
  };
  audio.play().catch(err => {
    if (seq === activeBgmSeq && err?.name !== 'AbortError') {
      activeBgmAudio = null;
      const msg = err?.message || 'Trình duyệt chặn phát thử nhạc nền.';
      setBgmPv({ loadingKey: '', playingKey: '', error: msg });
      setS({ toast: msg });
    }
  });
}

export const TRACK_LABELS = {
  'tech-pulse-60s': 'Tech Pulse 60s (Có lời)',
  'tech-groove-30s': 'Tech Groove 30s (Có lời)',
  'tech-showreel-30s': 'Tech Showreel 30s (Không TTS)',
  'funk-shorts-60s': 'Funk Groovy 60s (Có lời)',
  'funk-shorts-30s': 'Funk Groovy 30s (Có lời)',
  'funk-showreel-30s': 'Funk Showreel 30s (Không TTS)',
  'story-pulse-60s': 'Kể Chuyện & Khoa Học 60s (Có lời)',
  'story-flow-30s': 'Kể Chuyện & Khoa Học 30s (Có lời)',
  'story-showreel-30s': 'Kể Chuyện Showreel 30s (Không TTS)',
  'synth-indie-120s': 'Synth Indie 120s (Có lời)',
  'synth-indie-60s': 'Synth Indie 60s (Có lời)',
  'synth-indie-showreel-30s': 'Synth Indie Showreel 30s (Không TTS)',
  'neosoul-groove-60s': 'Neo-Soul Groove 60s (Có lời)',
  'neosoul-groove-30s': 'Neo-Soul Groove 30s (Có lời)',
  'neosoul-showreel-30s': 'Neo-Soul Showreel 30s (Không TTS)',
  'neosoul-vocal-showreel-30s': 'Neo-Soul Vocal Hook 30s (Không TTS)',
  'cinematic-doc-120s': 'Cinematic Tài Liệu 120s (Có lời)',
  'cinematic-doc-90s': 'Cinematic Tài Liệu 90s (Có lời)',
  'cinematic-doc-showreel-30s': 'Cinematic Showreel 30s (Không TTS)',
  'chill-rnb-120s': 'Chill R&B 120s (Có lời)',
  'chill-rnb-90s': 'Chill R&B 90s (Có lời)',
  'chill-rnb-30s': 'Chill R&B 30s (Có lời)',
  'chill-rnb-showreel-30s': 'Chill R&B Showreel 30s (Không TTS)',
  'noir-dossier-120s': 'Hồ Sơ Điều Tra 120s (Có lời)',
  'noir-dossier-90s': 'Hồ Sơ Điều Tra 90s (Có lời)',
  'noir-dossier-showreel-30s': 'Hồ Sơ Điều Tra Showreel 30s (Không TTS)',
  'news-pulse-90s': 'Bản Tin Nhanh 90s (Có lời)',
  'news-pulse-60s': 'Bản Tin Nhanh 60s (Có lời)',
  'news-pulse-showreel-30s': 'Bản Tin Showreel 30s (Không TTS)',
  'piano-healing-90s': 'Tản Văn & Chữa Lành 90s (Có lời)',
  'piano-healing-60s': 'Tản Văn & Chữa Lành 60s (Có lời)',
  'piano-healing-showreel-30s': 'Tản Văn Showreel 30s (Không TTS)',
  'epic-history-90s': 'Sử Thi & Tài Liệu 90s (Có lời)',
  'epic-history-60s': 'Sử Thi & Tài Liệu 60s (Có lời)',
  'epic-history-showreel-30s': 'Sử Thi Showreel 30s (Không TTS)',
  'viet-heritage-90s': 'Sử Việt & Á Đông 90s (Có lời)',
  'viet-heritage-60s': 'Sử Việt & Á Đông 60s (Có lời)',
  'viet-heritage-showreel-30s': 'Sử Việt Showreel 30s (Không TTS)',
  'quirky-comedy-90s': 'Hài & Châm Biếm 90s (Có lời)',
  'quirky-comedy-60s': 'Hài & Châm Biếm 60s (Có lời)',
  'quirky-comedy-showreel-30s': 'Hài & Meme Showreel 30s (Không TTS)',
  'acoustic-koc-90s': 'Review KOC & Bán Hàng 90s (Có lời)',
  'acoustic-koc-60s': 'Review KOC & Bán Hàng 60s (Có lời)',
  'acoustic-koc-showreel-30s': 'Review KOC Showreel 30s (Không TTS)',
  'luxury-velvet-90s': 'Thương Hiệu Cao Cấp 90s (Có lời)',
  'luxury-velvet-60s': 'Thương Hiệu Cao Cấp 60s (Có lời)',
  'luxury-velvet-showreel-30s': 'Luxury Brand Showreel 30s (Không TTS)',
  'cyber-pulse-90s': 'An Ninh Mạng & Cảnh Báo 90s (Có lời)',
  'cyber-pulse-60s': 'An Ninh Mạng & Cảnh Báo 60s (Có lời)',
  'cyber-pulse-showreel-30s': 'Cybersecurity Showreel 30s (Không TTS)',
  'curious-science-90s': 'Khoa Học & Khám Phá 90s (Có lời)',
  'curious-science-60s': 'Khoa Học & Khám Phá 60s (Có lời)',
  'curious-science-showreel-30s': 'Khoa Học Showreel 30s (Không TTS)',
  'lofi-focus-90s': 'Hướng Dẫn & Coding 90s (Có lời)',
  'lofi-focus-60s': 'Hướng Dẫn & Coding 60s (Có lời)',
  'lofi-focus-showreel-30s': 'Hướng Dẫn Showreel 30s (Không TTS)',
  'kinetic-showreel-90s': 'Kinetic 128 BPM 90s (Không TTS)',
  'kinetic-showreel-60s': 'Kinetic 128 BPM 60s (Không TTS)',
  'kinetic-showreel-30s': 'Kinetic 128 BPM 30s (Không TTS)',
};

export const MOOD_LABEL = {
  calm: 'Thư thái',
  happy: 'Tươi vui',
  epic: 'Kịch tính',
  relaxed: 'Lo-Fi Chill',
  suspense: 'Căng thẳng',
  groovy: 'Groovy Funk',
  energetic: 'Sôi động',
  creator: 'Creator Shorts',
  storytelling: 'Kể chuyện',
  neutral: 'Nhẹ nhàng',
  upbeat: 'Sôi động',
  dramatic: 'Kịch tính',
  tense: 'Căng thẳng',
  warm: 'Ấm áp',
  minimal: 'Tối giản',
  corporate: 'Chuyên nghiệp',
};

export function fmtBgmDur(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `${s}s`;
}

export function resolveSelectedBgmUrl(selected, lib) {
  if (!selected || selected.mode === 'auto') return '';
  if (selected.mode === 'user') {
    const match = (lib?.user || []).find(t => t.id === selected.id || (selected.file && t.file === selected.file));
    const file = selected.file || match?.file || '';
    return file ? `/user-bgm/${encodeURIComponent(file)}` : (match?.url || '');
  }
  if (selected.mode === 'builtin') {
    const match = (lib?.builtin || []).find(t => t.id === selected.id || (selected.file && t.file === selected.file));
    const file = selected.file || match?.file || (selected.id ? `${selected.id}.mp3` : '');
    return file ? `/assets/bgm/${encodeURIComponent(file)}` : (match?.url || '');
  }
  return '';
}

function computePopoverStyle(anchorEl) {
  if (!anchorEl) return { top: 80, left: 16, width: 480, maxHeight: 460 };
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(520, Math.max(280, vw - 20));
  const left = Math.max(10, Math.min(vw - width - 10, rect.right - width));
  const spaceAbove = rect.top - 14;
  const spaceBelow = vh - rect.bottom - 14;
  if (spaceAbove >= 320 || spaceAbove > spaceBelow) {
    return {
      width,
      left,
      bottom: Math.max(10, vh - rect.top + 8),
      maxHeight: Math.min(540, Math.max(240, spaceAbove - 4)),
    };
  }
  return {
    width,
    left,
    top: Math.max(10, rect.bottom + 8),
    maxHeight: Math.min(540, Math.max(240, spaceBelow - 4)),
  };
}

export function BgmPickerPopover({ open, anchorRef, onClose, s, onPickUploadFile }) {
  const popRef = useRef(null);
  const volTimerRef = useRef(null);
  const autoLoadedRef = useRef(false);
  const [pos, setPos] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const pv = useBgmPreviewState();

  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const userTracks = lib.user || [];
  const builtinTracks = lib.builtin || [];
  const selected = s.selectedBgm || s.meta?.customBgm || null;
  const isAuto = !selected || selected.mode === 'auto';
  const activeCustomVo = activeCustomVoForState(s);
  const voHasEmbeddedMusic = Boolean(activeCustomVo?.rhythm?.hasEmbeddedMusic);
  const voBpm = Math.round(activeCustomVo?.rhythm?.bpm || 0);
  const currentGain = Number.isFinite(Number(selected?.gain)) ? Number(selected.gain) : 0.25;
  const [volDraft, setVolDraft] = useState(currentGain);

  useEffect(() => {
    setVolDraft(currentGain);
  }, [currentGain, selected?.id, selected?.mode]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => setPos(computePopoverStyle(anchorRef?.current));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    if (!autoLoadedRef.current && !(builtinTracks.length || userTracks.length)) {
      autoLoadedRef.current = true;
      setRefreshing(true);
      refreshBgmLibrary().catch(() => {}).finally(() => setRefreshing(false));
    }
    const onKey = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchorRef?.current?.focus?.();
      }
    };
    const onDown = e => {
      if (anchorRef?.current?.contains(e.target) || popRef?.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
    };
  }, [open, onClose, anchorRef, builtinTracks.length, userTracks.length]);

  if (!open || typeof document === 'undefined') return null;

  const commitGain = nextGain => {
    if (!selected || selected.mode === 'auto') return;
    const clamped = Math.max(0.05, Math.min(0.8, Number(nextGain) || 0.25));
    if (volTimerRef.current) clearTimeout(volTimerRef.current);
    volTimerRef.current = setTimeout(() => {
      pickBgmSelection({ ...selected, gain: clamped }).catch(err => {
        setS({ toast: err?.message || 'Không cập nhật được âm lượng nhạc nền.' });
      });
    }, 240);
  };

  const handleSelect = next => {
    pickBgmSelection(next).catch(err => {
      setS({ toast: err?.message || 'Không đổi được nhạc nền.' });
    });
    onClose();
  };

  const handleSync = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshBgmLibrary();
    } catch (err) {
      setS({ toast: err?.message || 'Không tải được thư viện nhạc nền.' });
    } finally {
      setRefreshing(false);
    }
  };

  const renderTrackPlay = (url, key, label) => {
    const isLoading = pv.loadingKey === key;
    const isPlaying = pv.playingKey === key;
    const title = isPlaying ? `Dừng nghe thử ${label}` : `Nghe thử ${label}`;
    return (
      <button
        type="button"
        className={`vp-item-play${isPlaying ? ' is-playing' : ''}${isLoading ? ' is-loading' : ''}`}
        aria-label={title}
        title={title}
        disabled={isLoading || !url}
        onClick={e => {
          e.stopPropagation();
          toggleBgmPreview(url, key);
        }}
      >
        {isLoading ? <span className="vp-spinner" aria-hidden="true" />
          : isPlaying ? <IconPause size={12} />
            : <IconPlay size={12} filled />}
      </button>
    );
  };

  const totalCount = userTracks.length + builtinTracks.length;

  const content = (
    <div
      ref={popRef}
      className="vp-popover bgm-popover"
      role="dialog"
      aria-label="Thư viện nhạc nền"
      style={pos || { width: 480, left: 16, top: 80, maxHeight: 460 }}
    >
      <div className="vp-head">
        <div className="vp-title-wrap">
          <span className="vp-title-icon"><IconMusic size={14} /></span>
          <h3 className="vp-title">Nhạc nền (BGM)</h3>
          <span className="vp-count num">{totalCount} bài</span>
        </div>
        <div className="vp-head-actions">
          <button
            type="button"
            className="vp-sync-btn bgm-upload-btn"
            disabled={!!s.bgmUploading}
            onClick={() => onPickUploadFile?.()}
            title="Tải nhạc nền không lời (.mp3, .wav, .m4a...) vào thư viện — tự lặp/cắt mượt theo thời lượng video"
          >
            <span>{s.bgmUploading ? `Đang tải ${s.bgmUploadPct || 0}%` : '+ Tải nhạc lên'}</span>
          </button>
          <button
            type="button"
            className={`vp-sync-btn${refreshing ? ' is-spin' : ''}`}
            disabled={refreshing}
            onClick={handleSync}
            title="Làm mới danh sách nhạc nền"
          >
            <IconRefresh size={13} />
          </button>
          <button type="button" className="vp-close-btn" aria-label="Đóng danh sách nhạc nền" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </div>
      </div>

      <div className="vp-special-row bgm-top-row">
        <div className={`vp-special-card${isAuto ? ' is-selected' : ''}`}>
          <button type="button" className="vp-special-pick" onClick={() => handleSelect({ mode: 'auto' })}>
            <strong>{voHasEmbeddedMusic ? `Theo nhạc trong file VO${voBpm ? ` (~${voBpm} BPM)` : ''}` : 'Tự động (chọn từ thư viện)'}</strong>
            <span>
              {voHasEmbeddedMusic
                ? `File giọng đọc tải lên đã có nhạc nền${voBpm ? ` (~${voBpm} BPM)` : ''} — hệ thống tự bám nhịp và tắt nhạc AI để tránh chồng âm`
                : `Tự chọn track phù hợp chủ đề & thời lượng từ kho ${builtinTracks.length || 59} nhạc nền`}
            </span>
          </button>
          {isAuto ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
        </div>
        <div className={`vp-special-card${selected?.mode === 'none' ? ' is-selected' : ''}`}>
          <button type="button" className="vp-special-pick" onClick={() => handleSelect({ mode: 'none' })}>
            <strong>Tắt nhạc nền</strong>
            <span>Chỉ giữ giọng đọc (nếu có) và hiệu ứng âm thanh SFX</span>
          </button>
          {selected?.mode === 'none' ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
        </div>
      </div>

      {!isAuto && selected?.mode !== 'none' ? (
        <div className="bgm-volume-row">
          <span className="bgm-volume-label"><IconVolume size={13} /> Âm lượng nhạc nền</span>
          <input
            type="range"
            className="bgm-volume-slider"
            min={0.05}
            max={0.8}
            step={0.01}
            aria-label="Âm lượng nhạc nền"
            value={volDraft}
            onChange={e => {
              const v = Number(e.target.value);
              setVolDraft(v);
              commitGain(v);
            }}
          />
          <span className="bgm-volume-pct num">{Math.round(volDraft * 100)}%</span>
        </div>
      ) : null}

      <div className="vp-body">
        <section className="vp-group" aria-label="Thư viện nhạc của bạn">
          <div className="vp-group-head">
            <h4>Thư viện nhạc của bạn (dùng chung)</h4>
            <span className="num">{userTracks.length}</span>
          </div>
          {userTracks.length ? (
            <div className="vp-grid">
              {userTracks.map(t => {
                const isSel = selected?.mode === 'user' && (selected?.id === t.id || selected?.file === t.file);
                const key = `user:${t.id}`;
                const url = t.url || `/user-bgm/${encodeURIComponent(t.file)}`;
                const isPlaying = pv.playingKey === key;
                return (
                  <div key={t.id} className={`vp-item${isSel ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}>
                    <button
                      type="button"
                      className="vp-item-pick"
                      aria-pressed={isSel}
                      onClick={() => handleSelect({ mode: 'user', id: t.id, file: t.file, name: t.name, gain: volDraft })}
                    >
                      <span className="vp-item-top">
                        <span className="vp-item-name" title={t.name}>{t.name}</span>
                        {isSel ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
                      </span>
                      <span className="vp-item-meta">
                        {t.rhythm?.bpm ? `~${Math.round(t.rhythm.bpm)} BPM · ` : ''}{fmtBgmDur(t.dur)} · Tự bám nhịp &amp; giảm nhỏ khi có thoại
                      </span>
                    </button>
                    {renderTrackPlay(url, key, t.name)}
                    <button
                      type="button"
                      className="bgm-track-del"
                      aria-label={`Xóa nhạc nền ${t.name}`}
                      title="Xóa khỏi thư viện dùng chung"
                      onClick={e => {
                        e.stopPropagation();
                        if (pv.playingKey === key) stopBgmPreview();
                        removeBgmFromLibrary(t.id).catch(err => setS({ toast: err?.message || 'Không xóa được nhạc nền.' }));
                      }}
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bgm-empty-hint">
              Chưa có nhạc nền riêng. Bấm <strong>+ Tải nhạc lên</strong> để dùng cho mọi video.
            </div>
          )}
        </section>

        <section className="vp-group" aria-label="Nhạc nền có sẵn">
          <div className="vp-group-head">
            <h4>Nhạc nền có sẵn</h4>
            <span className="num">{builtinTracks.length}</span>
          </div>
          <div className="vp-grid">
            {builtinTracks.map(t => {
              const isSel = selected?.mode === 'builtin' && (selected?.id === t.id || selected?.file === t.file);
              const key = `builtin:${t.id}`;
              const url = t.url || `/assets/bgm/${encodeURIComponent(t.file)}`;
              const isPlaying = pv.playingKey === key;
              const trackLabel = TRACK_LABELS[t.id] || MOOD_LABEL[t.mood] || t.mood || t.id;
              return (
                <div key={t.id} className={`vp-item${isSel ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}>
                  <button
                    type="button"
                    className="vp-item-pick"
                    aria-pressed={isSel}
                    onClick={() => handleSelect({ mode: 'builtin', id: t.id, file: t.file, name: trackLabel, gain: volDraft })}
                  >
                    <span className="vp-item-top">
                      <span className="vp-item-name">{trackLabel}</span>
                      {isSel ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
                    </span>
                    <span className="vp-item-meta">{MOOD_LABEL[t.mood] || t.mood} · {t.bpm} BPM · {fmtBgmDur(t.dur)}</span>
                  </button>
                  {renderTrackPlay(url, key, trackLabel)}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {pv.error ? (
        <div className="vp-err" role="alert">
          <span>{pv.error}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setBgmPv({ error: '' })}>×</button>
        </div>
      ) : null}
    </div>
  );

  return createPortal(content, document.body);
}

export function BgmPickerTrigger({
  id = 'top-cfg-bgm',
  s,
  disabled = false,
  className = 'studio-top-cfg-voice-trigger studio-top-cfg-bgm-trigger',
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const fileRef = useRef(null);
  const pv = useBgmPreviewState();

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBgmPv({ error: '' });
    try {
      await uploadAndSelectBgm(file);
    } catch (err) {
      const msg = err?.message || 'Tải nhạc nền lên thất bại.';
      setBgmPv({ error: msg });
      setS({ toast: msg });
    }
  };

  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const selected = s.selectedBgm || s.meta?.customBgm || null;
  const hasTrack = selected?.mode === 'user' || selected?.mode === 'builtin';
  const resolvedUrl = useMemo(() => resolveSelectedBgmUrl(selected, lib), [selected, lib]);
  const builtinMatch = selected?.mode === 'builtin' ? (lib.builtin || []).find(b => b.id === selected.id) : null;
  const userMatch = selected?.mode === 'user' ? (lib.user || []).find(u => u.id === selected.id) : null;
  const activeCustomVo = activeCustomVoForState(s);
  const voHasEmbeddedMusic = Boolean(activeCustomVo?.rhythm?.hasEmbeddedMusic);
  const voBpm = Math.round(activeCustomVo?.rhythm?.bpm || 0);

  const isBgmOff = selected?.mode === 'none';
  const displayLabel = isBgmOff
    ? 'Nhạc: Đã tắt'
    : !hasTrack
      ? (s.bgmUploading
          ? `Đang tải nhạc ${s.bgmUploadPct || 0}%`
          : voHasEmbeddedMusic
            ? `Nhạc: Theo file VO${voBpm ? ` (~${voBpm} BPM)` : ''}`
            : 'Nhạc: Tự động')
      : (userMatch?.name || TRACK_LABELS[selected.id] || selected.name || MOOD_LABEL[builtinMatch?.mood] || selected.id || 'Nhạc nền');

  const previewKey = hasTrack ? `${selected.mode}:${selected.id || selected.file}` : '';
  const isPlaying = Boolean(previewKey && pv.playingKey === previewKey);
  const isLoading = Boolean(previewKey && pv.loadingKey === previewKey);

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept={AUDIO_ACCEPT}
        className="sr-only"
        onChange={handleFileChange}
      />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={className}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <span className="studio-top-cfg-voice-label">{displayLabel}</span>
        <span className="studio-top-cfg-voice-caret" aria-hidden="true">▾</span>
      </button>
      {hasTrack && resolvedUrl ? (
        <button
          type="button"
          className={`vp-mini-play${isPlaying ? ' is-playing' : ''}`}
          aria-label={isPlaying ? 'Dừng nghe thử nhạc nền' : 'Nghe thử nhạc nền'}
          title={isPlaying ? 'Dừng nghe thử' : 'Nghe thử nhạc nền'}
          disabled={isLoading}
          onClick={e => {
            e.stopPropagation();
            toggleBgmPreview(resolvedUrl, previewKey);
          }}
        >
          {isLoading ? <span className="vp-spinner" aria-hidden="true" />
            : isPlaying ? <IconPause size={11} />
              : <IconPlay size={11} filled />}
        </button>
      ) : null}
      <BgmPickerPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        s={s}
        onPickUploadFile={() => fileRef.current?.click()}
      />
    </>
  );
}
