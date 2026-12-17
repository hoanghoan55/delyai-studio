import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ACCEPT_AUDIO, isAudioFile } from './media-upload.mjs';
import {
  activeCustomVoForState,
  clearCustomVo,
  pickBgmSelection,
  pickSfxMode,
  pickTtsSpeed,
  refreshBgmLibrary,
  refreshVoices,
  removeBgmFromLibrary,
  saveCustomVoTranscript,
  setS,
  uploadAndSelectBgm,
  uploadCustomVo,
} from './state.mjs';
import {
  DEFAULT_EN_VOICE_PREVIEW_SAMPLE,
  DEFAULT_VOICE_PREVIEW_SAMPLE,
  VoiceCatalogBody,
  VoiceLanguagePills,
  VoiceProviderPills,
  buildVoiceCatalogView,
  previewSampleForVoice,
  stopVoicePreview,
  toggleDirectAudioPreview,
  toggleVoicePreview,
  useVoicePreviewState,
} from './VoicePicker.jsx';
import {
  MOOD_LABEL,
  TRACK_LABELS,
  fmtBgmDur,
  resolveSelectedBgmUrl,
  stopBgmPreview,
  toggleBgmPreview,
  useBgmPreviewState,
} from './BgmPicker.jsx';
import {
  IconCheck,
  IconChevronDown,
  IconClose,
  IconMic,
  IconMusic,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
  IconVolume,
} from './Icons.jsx';
import './voice-picker.css';

function computePopoverStyle(anchorEl) {
  if (!anchorEl) return { top: 80, left: 16, width: 500, maxHeight: 480 };
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(540, Math.max(280, vw - 20));
  const left = Math.max(10, Math.min(vw - width - 10, rect.right - width));
  const spaceAbove = rect.top - 14;
  const spaceBelow = vh - rect.bottom - 14;
  if (spaceAbove >= 320 || spaceAbove > spaceBelow) {
    return {
      width,
      left,
      bottom: Math.max(10, vh - rect.top + 8),
      maxHeight: Math.min(640, Math.max(240, spaceAbove - 4)),
    };
  }
  return {
    width,
    left,
    top: Math.max(10, rect.bottom + 8),
    maxHeight: Math.min(640, Math.max(240, spaceBelow - 4)),
  };
}

export function VoTranscriptEditor({ vo, s, onReplaceFile, onClose, compact = false }) {
  const [draftText, setDraftText] = useState(vo?.transcript || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftText(vo?.transcript || '');
  }, [vo?.id, vo?.transcript]);

  if (!vo) return null;

  const segCount = (vo.segments || []).length;
  const onSave = async () => {
    if (saving || s.busy) return;
    setSaving(true);
    try {
      await saveCustomVoTranscript(draftText);
    } catch (err) {
      setS({ toast: err?.message || 'Không lưu được lời phụ đề.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`ap-transcript-box${compact ? ' is-compact' : ''}`}>
      <textarea
        className="ap-transcript-textarea"
        rows={compact ? 2 : 3}
        value={draftText}
        onChange={e => setDraftText(e.target.value)}
        placeholder="Nhập hoặc chỉnh lại lời phụ đề tương ứng file thu âm (mỗi dòng là 1 phân đoạn nếu khớp số đoạn)."
        aria-label="Lời phụ đề cho giọng đọc tải lên"
        disabled={!!s.busy || saving}
      />
      <div className="ap-transcript-foot">
        <span className="num">{segCount} phân đoạn giữ nguyên timing gốc</span>
        <div className="ap-transcript-actions">
          {onReplaceFile ? (
            <button
              type="button"
              className="ap-mini-btn"
              disabled={!!s.busy || !!s.customVoUploading}
              onClick={onReplaceFile}
            >
              Đổi file
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              className="ap-mini-btn"
              onClick={onClose}
            >
              Thu gọn
            </button>
          ) : null}
          <button
            type="button"
            className="ap-mini-btn is-primary"
            disabled={!!s.busy || saving}
            onClick={onSave}
          >
            {saving ? 'Đang lưu…' : 'Lưu lời'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AudioStudioPopover({
  open,
  mode = 'both',
  initialTab = 'voice',
  anchorRef,
  onClose,
  voiceValue,
  onSelectVoice,
  s,
  includeNoTts = true,
  onPickUploadVo,
  onPickUploadBgm,
}) {
  const popRef = useRef(null);
  const searchRef = useRef(null);
  const autoVoicesRef = useRef(false);
  const autoBgmRef = useRef(false);
  const volTimerRef = useRef(null);

  const fixedTab = mode === 'voice' || mode === 'bgm' ? mode : '';
  const [pos, setPos] = useState(null);
  const [activeTab, setActiveTab] = useState(fixedTab || (initialTab === 'bgm' ? 'bgm' : 'voice'));
  const curTab = fixedTab || activeTab;
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState(() => (s?.language === 'en' ? 'en' : 'all'));
  const [showVoTranscript, setShowVoTranscript] = useState(false);
  const [voDragOver, setVoDragOver] = useState(false);
  const [bgmDragOver, setBgmDragOver] = useState(false);
  const [bgmRefreshing, setBgmRefreshing] = useState(false);

  const pvVoice = useVoicePreviewState();
  const pvBgm = useBgmPreviewState();

  const activeCustomVo = activeCustomVoForState(s);
  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const userTracks = lib.user || [];
  const builtinTracks = lib.builtin || [];
  const selectedBgm = s.selectedBgm || s.meta?.customBgm || null;
  const isBgmAuto = !selectedBgm || selectedBgm.mode === 'auto';
  const currentGain = Number.isFinite(Number(selectedBgm?.gain)) ? Number(selectedBgm.gain) : 0.25;
  const [volDraft, setVolDraft] = useState(currentGain);

  useEffect(() => {
    setVolDraft(currentGain);
  }, [currentGain, selectedBgm?.id, selectedBgm?.mode]);

  useEffect(() => {
    if (open) {
      setActiveTab(fixedTab || (initialTab === 'bgm' ? 'bgm' : 'voice'));
      setLanguageFilter(s?.language === 'en' ? 'en' : 'all');
      setRegionFilter('all');
    } else {
      setQuery('');
      setGenderFilter('all');
      setRegionFilter('all');
      setProviderFilter('all');
      setLanguageFilter('all');
      setVoDragOver(false);
      setBgmDragOver(false);
    }
  }, [open, initialTab, fixedTab, s?.language]);

  useEffect(() => {
    if (!activeCustomVo) setShowVoTranscript(false);
  }, [activeCustomVo?.id]);

  const customVoUrl = activeCustomVo
    ? (s.id
      ? `/projects/${encodeURIComponent(s.id)}/vo/uploaded-vo.wav`
      : (activeCustomVo.audioUrl || `/user-vo-staging/${encodeURIComponent(activeCustomVo.id)}/uploaded-vo.wav`))
    : '';
  const customVoKey = activeCustomVo ? `custom-vo:${s.id || activeCustomVo.id}` : '';
  const isCustomVoPlaying = Boolean(customVoKey && pvVoice.playingId === customVoKey);
  const isCustomVoLoading = Boolean(customVoKey && pvVoice.loadingId === customVoKey);
  const sttBadge = activeCustomVo?.sttSrc === 'deepgram'
    ? 'Deepgram STT'
    : activeCustomVo?.sttSrc === 'user-transcript'
      ? 'Lời nhập tay'
      : 'Tách nhịp tự động';

  const voHasEmbeddedMusic = Boolean(activeCustomVo?.rhythm?.hasEmbeddedMusic);
  const voBpm = Math.round(activeCustomVo?.rhythm?.bpm || 0);

  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const maxVoSec = 120;
  const rawVoices = s.ttsVoices || [];
  const view = useMemo(
    () => buildVoiceCatalogView(rawVoices, { query, genderFilter, regionFilter, providerFilter, languageFilter }),
    [rawVoices, query, genderFilter, regionFilter, providerFilter, languageFilter],
  );
  const { baseGroups, regions } = view;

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
  }, [open, anchorRef, curTab, showVoTranscript]);

  useEffect(() => {
    if (!open) return;
    if (curTab === 'voice' && !autoVoicesRef.current && !s.voicesRefreshing) {
      autoVoicesRef.current = true;
      refreshVoices(true, { silent: true });
    }
    if (curTab === 'bgm' && !autoBgmRef.current && !(builtinTracks.length || userTracks.length)) {
      autoBgmRef.current = true;
      setBgmRefreshing(true);
      refreshBgmLibrary().catch(() => {}).finally(() => setBgmRefreshing(false));
    }
    const focusTimer = curTab === 'voice' ? setTimeout(() => searchRef.current?.focus(), 25) : null;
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
      if (focusTimer) clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
    };
  }, [open, curTab, onClose, anchorRef, builtinTracks.length, userTracks.length, s.voicesRefreshing]);

  if (!open || typeof document === 'undefined') return null;

  const isFiltering = Boolean(query.trim() || genderFilter !== 'all' || regionFilter !== 'all' || providerFilter !== 'all');
  const pickVoiceAndClose = nextVal => {
    onSelectVoice(nextVal);
    onClose();
  };

  const handleSyncActiveTab = async () => {
    if (curTab === 'voice') {
      if (!s.voicesRefreshing) refreshVoices(true);
      return;
    }
    if (bgmRefreshing) return;
    setBgmRefreshing(true);
    try {
      await refreshBgmLibrary();
    } catch (err) {
      setS({ toast: err?.message || 'Không tải được thư viện nhạc nền.' });
    } finally {
      setBgmRefreshing(false);
    }
  };

  const handleDropVo = async e => {
    e.preventDefault();
    e.stopPropagation();
    setVoDragOver(false);
    if (s.busy || s.customVoUploading) return;
    const file = Array.from(e.dataTransfer?.files || []).find(isAudioFile);
    if (!file) {
      setS({ toast: 'Chỉ hỗ trợ file âm thanh (.mp3, .wav, .m4a, .aac, .ogg, .flac).' });
      return;
    }
    try {
      await uploadCustomVo(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải giọng đọc lên thất bại.' });
    }
  };

  const handleDropBgm = async e => {
    e.preventDefault();
    e.stopPropagation();
    setBgmDragOver(false);
    if (s.busy || s.bgmUploading) return;
    const file = Array.from(e.dataTransfer?.files || []).find(isAudioFile);
    if (!file) {
      setS({ toast: 'Chỉ hỗ trợ file âm thanh (.mp3, .wav, .m4a, .aac, .ogg, .flac).' });
      return;
    }
    try {
      await uploadAndSelectBgm(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải nhạc nền lên thất bại.' });
    }
  };

  const commitGain = nextGain => {
    if (!selectedBgm || selectedBgm.mode === 'auto') return;
    const clamped = Math.max(0.05, Math.min(0.8, Number(nextGain) || 0.25));
    if (volTimerRef.current) clearTimeout(volTimerRef.current);
    volTimerRef.current = setTimeout(() => {
      pickBgmSelection({ ...selectedBgm, gain: clamped }).catch(err => {
        setS({ toast: err?.message || 'Không cập nhật được âm lượng nhạc nền.' });
      });
    }, 240);
  };

  const handleSelectBgm = next => {
    pickBgmSelection(next).catch(err => {
      setS({ toast: err?.message || 'Không đổi được nhạc nền.' });
    });
    onClose();
  };

  const renderVoicePlay = (voiceId, labelName, provider = 'vieneu') => {
    const isLoading = pvVoice.loadingId === voiceId;
    const isPlaying = pvVoice.playingId === voiceId;
    const title = isPlaying ? `Dừng nghe thử ${labelName}` : isLoading ? 'Đang tạo mẫu giọng' : `Nghe thử ${labelName}`;
    return (
      <button
        type="button"
        className={`vp-item-play${isPlaying ? ' is-playing' : ''}${isLoading ? ' is-loading' : ''}`}
        aria-label={title}
        title={title}
        disabled={isLoading}
        onClick={e => {
          e.stopPropagation();
          const vObj = rawVoices.find(item => item.id === voiceId);
          toggleVoicePreview(voiceId, previewSampleForVoice(vObj), defVoice, vObj?.provider || provider, vObj?.previewUrl || '');
        }}
      >
        {isLoading ? <span className="vp-spinner" aria-hidden="true" />
          : isPlaying ? <IconPause size={12} />
            : <IconPlay size={12} filled />}
      </button>
    );
  };

  const renderTrackPlay = (url, key, label) => {
    const isLoading = pvBgm.loadingKey === key;
    const isPlaying = pvBgm.playingKey === key;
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

  const voiceBadgeText = activeCustomVo && voiceValue !== 'none'
    ? 'VO riêng'
    : voiceValue === 'none'
      ? 'Không thoại'
      : '';
  const bgmBadgeText = !isBgmAuto
    ? (selectedBgm?.mode === 'user' ? 'Nhạc riêng' : 'Có sẵn')
    : voHasEmbeddedMusic
      ? (voBpm ? `${voBpm} BPM` : 'Theo VO')
      : '';

  const content = (
    <div
      ref={popRef}
      className="vp-popover ap-popover"
      role="dialog"
      aria-label={mode === 'voice' ? 'Chọn giọng đọc (TTS)' : mode === 'bgm' ? 'Chọn nhạc nền (BGM)' : 'Cấu hình âm thanh'}
      style={pos || { width: 500, left: 16, top: 80, maxHeight: 480 }}
    >
      <div className="vp-head ap-head">
        {mode === 'both' ? (
          <div className="ap-tabs" role="tablist" aria-label="Loại âm thanh">
            <button
              type="button"
              role="tab"
              id="ap-tab-voice"
              aria-selected={curTab === 'voice'}
              aria-controls="ap-panel-voice"
              className={`ap-tab${curTab === 'voice' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('voice')}
            >
              <IconMic size={13} />
              <span>{s.uiLang === 'en' ? 'Voiceover' : 'Giọng đọc'}</span>
              {voiceBadgeText ? <span className="ap-tab-pill num">{voiceBadgeText}</span> : null}
            </button>
            <button
              type="button"
              role="tab"
              id="ap-tab-bgm"
              aria-selected={curTab === 'bgm'}
              aria-controls="ap-panel-bgm"
              className={`ap-tab${curTab === 'bgm' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('bgm')}
            >
              <IconMusic size={13} />
              <span>{s.uiLang === 'en' ? 'Music' : 'Nhạc nền'}</span>
              {bgmBadgeText ? <span className="ap-tab-pill num">{bgmBadgeText}</span> : null}
            </button>
          </div>
        ) : (
          <div className="ap-head-title">
            {curTab === 'voice' ? <IconMic size={14} /> : <IconMusic size={14} />}
            <span>{curTab === 'voice' ? (s.uiLang === 'en' ? 'Voiceover (TTS)' : 'Giọng đọc (TTS)') : (s.uiLang === 'en' ? 'Background Music (BGM)' : 'Nhạc nền (BGM)')}</span>
            {curTab === 'voice' && voiceBadgeText ? <span className="ap-tab-pill num">{voiceBadgeText}</span> : null}
            {curTab === 'bgm' ? (
              <span className="ap-tab-pill num">{bgmBadgeText || `${builtinTracks.length} có sẵn`}</span>
            ) : null}
          </div>
        )}
        <div className="vp-head-actions">
          <button
            type="button"
            className={`vp-sync-btn${(curTab === 'voice' ? s.voicesRefreshing : bgmRefreshing) ? ' is-spin' : ''}`}
            disabled={curTab === 'voice' ? !!s.voicesRefreshing : bgmRefreshing}
            onClick={handleSyncActiveTab}
            title={curTab === 'voice' ? 'Cập nhật danh sách giọng đọc' : 'Làm mới thư viện nhạc nền'}
          >
            <IconRefresh size={13} />
          </button>
          <button type="button" className="vp-close-btn" aria-label="Đóng bảng âm thanh" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </div>
      </div>

      {curTab === 'voice' ? (
        <div id="ap-panel-voice" role="tabpanel" aria-labelledby="ap-tab-voice" className="ap-panel">
          <div className="ap-top-slot">
            {s.customVoUploading ? (
              <div className="ap-dropzone is-uploading" role="status">
                <span className="vp-spinner" aria-hidden="true" />
                <div className="ap-dropzone-text">
                  <strong>Đang phân tích giọng đọc &amp; nhịp nhạc…</strong>
                  <span className="num">Tiến độ {s.customVoUploadPct || 0}%</span>
                </div>
              </div>
            ) : activeCustomVo && voiceValue !== 'none' ? (
              <div
                className={`ap-vo-active${voDragOver ? ' is-dragover' : ''}`}
                onDragOver={e => { if (e.dataTransfer?.types?.includes?.('Files')) { e.preventDefault(); setVoDragOver(true); } }}
                onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setVoDragOver(false); }}
                onDrop={handleDropVo}
              >
                <div className="ap-vo-active-head">
                  <div className="ap-vo-active-info">
                    <span className="ap-vo-tag">VO tải lên</span>
                    <strong className="ap-vo-name" title={activeCustomVo.originalName}>{activeCustomVo.originalName || 'Giọng riêng'}</strong>
                    <span className="ap-vo-meta num">
                      {Number(activeCustomVo.duration || 0).toFixed(1)}s · {(activeCustomVo.segments || []).length} đoạn · {sttBadge}
                    </span>
                    {voHasEmbeddedMusic ? (
                      <span className="ap-rhythm-pill num" title="Đã nhận diện nhạc nền bên trong file giọng đọc — code sẽ bám nhịp trực tiếp">
                        <IconMusic size={11} />
                        <span>{voBpm ? `~${voBpm} BPM · bám nhịp` : 'Có nhạc · bám nhịp'}</span>
                      </span>
                    ) : null}
                  </div>
                  <div className="ap-vo-active-actions">
                    {customVoUrl ? (
                      <button
                        type="button"
                        className={`ap-mini-btn${isCustomVoPlaying ? ' is-playing' : ''}`}
                        disabled={isCustomVoLoading}
                        onClick={() => toggleDirectAudioPreview(customVoUrl, customVoKey)}
                      >
                        {isCustomVoPlaying ? <IconPause size={11} /> : <IconPlay size={11} filled />}
                        <span>{isCustomVoPlaying ? 'Dừng' : 'Nghe thử'}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`ap-mini-btn${showVoTranscript ? ' is-active' : ''}`}
                      onClick={() => setShowVoTranscript(v => !v)}
                    >
                      Lời phụ đề
                    </button>
                    <button
                      type="button"
                      className="ap-mini-btn"
                      disabled={!!s.busy || !!s.customVoUploading}
                      onClick={() => onPickUploadVo?.()}
                    >
                      Đổi file
                    </button>
                    <button
                      type="button"
                      className="ap-mini-btn is-danger"
                      aria-label="Gỡ giọng đọc tải lên"
                      title="Gỡ giọng đọc tải lên"
                      disabled={!!s.busy}
                      onClick={() => clearCustomVo().catch(err => setS({ toast: err?.message || 'Không gỡ được giọng đọc.' }))}
                    >
                      <IconClose size={12} />
                    </button>
                  </div>
                </div>
                {activeCustomVo.warning ? <div className="ap-vo-warn">{activeCustomVo.warning}</div> : null}
                {showVoTranscript ? (
                  <VoTranscriptEditor vo={activeCustomVo} s={s} onClose={() => setShowVoTranscript(false)} />
                ) : null}
              </div>
            ) : (
              <>
                <div
                  className={`ap-dropzone${voDragOver ? ' is-dragover' : ''}`}
                  onDragOver={e => { if (e.dataTransfer?.types?.includes?.('Files')) { e.preventDefault(); setVoDragOver(true); } }}
                  onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setVoDragOver(false); }}
                  onDrop={handleDropVo}
                >
                  <span className="ap-dropzone-icon"><IconUpload size={15} /></span>
                  <div className="ap-dropzone-text">
                    <strong>{s.uiLang === 'en' ? 'Upload Custom Voiceover (VO)' : 'Tải giọng đọc sẵn (VO)'}</strong>
                    <span>{s.uiLang === 'en' ? `MP3, WAV, M4A (<= 50 MB) · Max ${maxVoSec}s — video matches audio length` : `MP3, WAV, M4A (≤ 50 MB) · Tối đa ${maxVoSec}s — video tự khớp đúng độ dài file`}</span>
                  </div>
                  <button
                    type="button"
                    className="ap-dropzone-btn"
                    disabled={!!s.busy || !!s.customVoUploading}
                    onClick={() => onPickUploadVo?.()}
                  >
                    {s.uiLang === 'en' ? 'Choose file' : 'Chọn file'}
                  </button>
                </div>
                <div className="ap-upload-guide" role="note" aria-label={s.uiLang === 'en' ? 'Voice upload guide' : 'Lưu ý tải giọng đọc'}>
                  <span>• <strong>{s.uiLang === 'en' ? 'Recommended:' : 'Khuyên dùng:'}</strong> {s.uiLang === 'en' ? 'clean speech with low noise, up to ' : 'giọng đọc sạch, ít tạp âm, câu gọn gàng (tối đa '}<strong>120s</strong>{s.uiLang === 'en' ? '.' : ').'}</span>
                  <span>• <strong>{s.uiLang === 'en' ? 'If audio includes music:' : 'Nếu file có sẵn nhạc nền:'}</strong> {s.uiLang === 'en' ? 'BPM is auto-detected and AI BGM is muted to avoid clashing.' : 'hệ thống tự nhận diện BPM và tắt nhạc AI để tránh chồng âm.'}</span>
                </div>
              </>
            )}
          </div>

          <div className="vp-controls">
            <div className="vp-search-box">
              <span className="vp-search-icon"><IconSearch size={13} /></span>
              <input
                ref={searchRef}
                type="text"
                className="vp-search-input"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={s.uiLang === 'en' ? 'Search AI voices (name, accent, style)...' : 'Tìm giọng đọc AI (tên, vùng miền, phong cách)...'}
                aria-label={s.uiLang === 'en' ? 'Search AI voices' : 'Tìm giọng đọc AI'}
              />
              {query ? (
                <button type="button" className="vp-search-clear" aria-label={s.uiLang === 'en' ? 'Clear search' : 'Xóa từ khóa'} onClick={() => setQuery('')}>
                  ×
                </button>
              ) : null}
            </div>
            <VoiceLanguagePills view={view} languageFilter={languageFilter} onChangeLanguage={next => { setLanguageFilter(next); setRegionFilter('all'); }} />
            <VoiceProviderPills view={view} providerFilter={providerFilter} onChangeProvider={setProviderFilter} />
            <div className="vp-filter-row">
              <div className="vp-filter-group" role="group" aria-label={s.uiLang === 'en' ? 'Filter by gender' : 'Lọc theo giới tính'}>
                <button type="button" className={`vp-pill${genderFilter === 'all' ? ' is-active' : ''}`} onClick={() => setGenderFilter('all')}>
                  {s.uiLang === 'en' ? 'All' : 'Tất cả'}
                </button>
                {baseGroups.female.length ? (
                  <button type="button" className={`vp-pill${genderFilter === 'female' ? ' is-active' : ''}`} onClick={() => setGenderFilter('female')}>
                    {s.uiLang === 'en' ? 'Female' : 'Nữ'} ({baseGroups.female.length})
                  </button>
                ) : null}
                {baseGroups.male.length ? (
                  <button type="button" className={`vp-pill${genderFilter === 'male' ? ' is-active' : ''}`} onClick={() => setGenderFilter('male')}>
                    {s.uiLang === 'en' ? 'Male' : 'Nam'} ({baseGroups.male.length})
                  </button>
                ) : null}
                {baseGroups.other.length ? (
                  <button type="button" className={`vp-pill${genderFilter === 'other' ? ' is-active' : ''}`} onClick={() => setGenderFilter('other')}>
                    {s.uiLang === 'en' ? 'Other' : 'Khác'} ({baseGroups.other.length})
                  </button>
                ) : null}
              </div>
              {regions.length > 1 ? (
                <div className="vp-filter-group" role="group" aria-label={s.uiLang === 'en' ? 'Filter by region' : 'Lọc theo vùng miền'}>
                  <button type="button" className={`vp-pill${regionFilter === 'all' ? ' is-active' : ''}`} onClick={() => setRegionFilter('all')}>
                    {s.uiLang === 'en' ? 'All regions' : 'Mọi vùng'}
                  </button>
                  {regions.map(reg => (
                    <button
                      key={reg}
                      type="button"
                      className={`vp-pill${regionFilter === reg ? ' is-active' : ''}`}
                      onClick={() => setRegionFilter(reg)}
                    >
                      {reg}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {!isFiltering ? (
            <div className="vp-special-row">
              <div className={`vp-special-card${!activeCustomVo && voiceValue === '' ? ' is-selected' : ''}`}>
                <button type="button" className="vp-special-pick" onClick={() => pickVoiceAndClose('')}>
                  <strong>{s.uiLang === 'en' ? `Default (${defVoice})` : `Mặc định (${defVoice})`}</strong>
                  <span>{s.uiLang === 'en' ? 'System default voice' : 'Giọng chuẩn hệ thống'}</span>
                </button>
                {renderVoicePlay(defVoice, `mặc định ${defVoice}`)}
              </div>
              {includeNoTts ? (
                <div className={`vp-special-card${!activeCustomVo && voiceValue === 'none' ? ' is-selected' : ''}`}>
                  <button type="button" className="vp-special-pick" onClick={() => pickVoiceAndClose('none')}>
                    <strong>Không thoại</strong>
                    <span>Chỉ dùng nhạc nền &amp; SFX</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {!activeCustomVo && voiceValue !== 'none' ? (
            <div className="vp-speed-row" aria-label="Tốc độ đọc">
              <span className="vp-speed-label">Tốc độ đọc</span>
              <div className="vp-speed-pills">
                {[
                  { id: 0, label: 'Tự động' },
                  { id: 1, label: '1.0×' },
                  { id: 1.12, label: '1.12×' },
                  { id: 1.18, label: '1.18×' },
                  { id: 1.25, label: '1.25×' },
                ].map(opt => {
                  const curSpeed = Number(s.ttsSpeedSel || s.meta?.tts?.speed || 0);
                  const isAct = opt.id === 0 ? !curSpeed : Math.abs(curSpeed - opt.id) < 0.015;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`vp-pill${isAct ? ' is-active' : ''}`}
                      disabled={!!s.busy}
                      onClick={() => {
                        pickTtsSpeed(opt.id).catch(err => setS({ toast: err?.message || 'Không đổi được tốc độ đọc.' }));
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="vp-body">
            <VoiceCatalogBody
              view={view}
              value={voiceValue}
              defVoice={defVoice}
              s={s}
              pv={pvVoice}
              onPick={pickVoiceAndClose}
              onClose={onClose}
              onResetFilters={() => { setQuery(''); setGenderFilter('all'); setRegionFilter('all'); setProviderFilter('all'); setLanguageFilter('all'); }}
            />
          </div>

          {pvVoice.error ? (
            <div className="vp-err" role="alert">
              <span>{pvVoice.error}</span>
              <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => stopVoicePreview()}>×</button>
            </div>
          ) : null}

          {(() => {
            const footSample = languageFilter === 'en' ? DEFAULT_EN_VOICE_PREVIEW_SAMPLE : DEFAULT_VOICE_PREVIEW_SAMPLE;
            return (
              <div className="vp-foot">
                <div className="vp-foot-row">
                  <span className="vp-foot-label">Mẫu đọc sẵn</span>
                  <span className="vp-sample-readonly" title={footSample}>
                    "{footSample}"
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
        <div id="ap-panel-bgm" role="tabpanel" aria-labelledby="ap-tab-bgm" className="ap-panel">
          <div className="ap-top-slot">
            <div
              className={`ap-dropzone${bgmDragOver ? ' is-dragover' : ''}${s.bgmUploading ? ' is-uploading' : ''}`}
              onDragOver={e => { if (e.dataTransfer?.types?.includes?.('Files')) { e.preventDefault(); setBgmDragOver(true); } }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setBgmDragOver(false); }}
              onDrop={handleDropBgm}
            >
              <span className="ap-dropzone-icon">
                {s.bgmUploading ? <span className="vp-spinner" aria-hidden="true" /> : <IconUpload size={15} />}
              </span>
              <div className="ap-dropzone-text">
                <strong>Tải nhạc nền vào thư viện</strong>
                <span>
                  {s.bgmUploading
                    ? `Đang tải & phân tích BPM… ${s.bgmUploadPct || 0}%`
                    : 'MP3, WAV, M4A (≤ 50 MB) · Không đổi thời lượng video — tự lặp nếu ngắn, tự cắt mượt nếu dài'}
                </span>
              </div>
              <button
                type="button"
                className="ap-dropzone-btn"
                disabled={!!s.busy || !!s.bgmUploading}
                onClick={() => onPickUploadBgm?.()}
              >
                {s.bgmUploading ? `${s.bgmUploadPct || 0}%` : '+ Tải nhạc lên'}
              </button>
            </div>
            <div className="ap-upload-guide" role="note" aria-label="Lưu ý tải nhạc nền">
              <span>• <strong>Khuyên dùng:</strong> nhạc <strong>không lời (instrumental)</strong> để không đè lên giọng đọc TTS; hệ thống tự hạ âm (ducking) &amp; đo BPM.</span>
              <span>• <strong>Thời lượng linh hoạt:</strong> bài ngắn 15s hay dài 3–5 phút đều tự khớp mượt với video 15s–120s.</span>
            </div>
          </div>

          <div className="vp-special-row bgm-top-row">
            <div className={`vp-special-card${isBgmAuto ? ' is-selected' : ''}${voHasEmbeddedMusic ? ' is-embedded-vo' : ''}`}>
              <button type="button" className="vp-special-pick" onClick={() => handleSelectBgm({ mode: 'auto' })}>
                <strong>
                  {voHasEmbeddedMusic
                    ? (isBgmAuto
                      ? `Đang dùng nhạc có sẵn trong ${activeCustomVo?.originalName || 'file VO'}${voBpm ? ` (~${voBpm} BPM)` : ''}`
                      : `Quay lại nhạc trong ${activeCustomVo?.originalName || 'file VO'}${voBpm ? ` (~${voBpm} BPM)` : ''}`)
                    : 'Tự động (chọn từ thư viện)'}
                </strong>
                <span>
                  {voHasEmbeddedMusic
                    ? 'Tự bám nhịp từ file VO và tắt nhạc AI để tránh chồng âm. Chỉ chọn bài dưới nếu muốn đè nhạc khác.'
                    : `Tự chọn track phù hợp chủ đề & thời lượng từ kho ${builtinTracks.length || 59} nhạc nền`}
                </span>
              </button>
              {isBgmAuto ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
            </div>
            <div className={`vp-special-card${selectedBgm?.mode === 'none' ? ' is-selected' : ''}`}>
              <button type="button" className="vp-special-pick" onClick={() => handleSelectBgm({ mode: 'none' })}>
                <strong>Tắt nhạc nền</strong>
                <span>Chỉ giữ giọng đọc (nếu có) và hiệu ứng âm thanh SFX</span>
              </button>
              {selectedBgm?.mode === 'none' ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
            </div>
          </div>

          {!isBgmAuto && selectedBgm?.mode !== 'none' ? (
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

          {(() => {
            const curSfxMode = s.sfxMode || s.meta?.sfxMode || 'auto';
            const sfxOpts = [
              ['auto', 'Tự động', 'Thưa cho 3D / hoạt hình, đủ nhịp cho slide'],
              ['minimal', 'Tối giản', 'Chỉ 2–5 điểm nhấn lớn, bỏ tiếng UI'],
              ['off', 'Tắt SFX', 'Chỉ giữ giọng đọc & nhạc nền'],
            ];
            const activeDesc = sfxOpts.find(([k]) => k === curSfxMode)?.[2] || sfxOpts[0][2];
            return (
              <div className="ap-sfx-row" role="group" aria-label="Mật độ hiệu ứng âm thanh (SFX)">
                <div className="ap-sfx-meta">
                  <strong>Hiệu ứng âm thanh (SFX)</strong>
                  <span>{activeDesc}</span>
                </div>
                <div className="ap-sfx-pills">
                  {sfxOpts.map(([val, label, tip]) => (
                    <button
                      key={val}
                      type="button"
                      className={`ap-sfx-pill${curSfxMode === val ? ' is-active' : ''}`}
                      aria-pressed={curSfxMode === val}
                      title={tip}
                      disabled={!!s.busy}
                      onClick={() => pickSfxMode(val).catch(err => setS({ toast: err?.message || 'Không đổi được mật độ SFX.' }))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="vp-body">
            <section className="vp-group" aria-label="Thư viện nhạc của bạn">
              <div className="vp-group-head">
                <h4>Thư viện nhạc của bạn (dùng chung)</h4>
                <span className="num">{userTracks.length}</span>
              </div>
              {userTracks.length ? (
                <div className="vp-grid">
                  {userTracks.map(t => {
                    const isSel = selectedBgm?.mode === 'user' && (selectedBgm?.id === t.id || selectedBgm?.file === t.file);
                    const key = `user:${t.id}`;
                    const url = t.url || `/user-bgm/${encodeURIComponent(t.file)}`;
                    const isPlaying = pvBgm.playingKey === key;
                    return (
                      <div key={t.id} className={`vp-item${isSel ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}>
                        <button
                          type="button"
                          className="vp-item-pick"
                          aria-pressed={isSel}
                          onClick={() => handleSelectBgm({ mode: 'user', id: t.id, file: t.file, name: t.name, gain: volDraft })}
                        >
                          <span className="vp-item-top">
                            <span className="vp-item-name" title={t.name}>{t.name}</span>
                            {isSel ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
                          </span>
                          <span className="vp-item-meta num">
                            {t.rhythm?.bpm ? `~${Math.round(t.rhythm.bpm)} BPM · ` : ''}{fmtBgmDur(t.dur)} · Tự bám nhịp &amp; ducking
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
                            if (pvBgm.playingKey === key) stopBgmPreview();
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
                  Chưa có nhạc nền riêng. Kéo thả file vào khung trên hoặc bấm <strong>+ Tải nhạc lên</strong>.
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
                  const isSel = selectedBgm?.mode === 'builtin' && (selectedBgm?.id === t.id || selectedBgm?.file === t.file);
                  const key = `builtin:${t.id}`;
                  const url = t.url || `/assets/bgm/${encodeURIComponent(t.file)}`;
                  const isPlaying = pvBgm.playingKey === key;
                  const trackLabel = TRACK_LABELS[t.id] || MOOD_LABEL[t.mood] || t.mood || t.id;
                  return (
                    <div key={t.id} className={`vp-item${isSel ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}>
                      <button
                        type="button"
                        className="vp-item-pick"
                        aria-pressed={isSel}
                        onClick={() => handleSelectBgm({ mode: 'builtin', id: t.id, file: t.file, name: trackLabel, gain: volDraft })}
                      >
                        <span className="vp-item-top">
                          <span className="vp-item-name">{trackLabel}</span>
                          {isSel ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
                        </span>
                        <span className="vp-item-meta num">{MOOD_LABEL[t.mood] || t.mood} · {t.bpm} BPM · {fmtBgmDur(t.dur)}</span>
                      </button>
                      {renderTrackPlay(url, key, trackLabel)}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {pvBgm.error ? (
            <div className="vp-err" role="alert">
              <span>{pvBgm.error}</span>
              <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => stopBgmPreview()}>×</button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );

  return createPortal(content, document.body);
}

export function VoiceStudioTrigger({
  id = 'top-cfg-voice',
  voiceValue,
  onSelectVoice,
  s,
  disabled = false,
  includeNoTts = true,
  className = 'studio-top-cfg-voice-trigger studio-top-cfg-tts-trigger',
  openRequest = null,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const voFileRef = useRef(null);

  useEffect(() => {
    if (!openRequest?.seq) return;
    setOpen(true);
  }, [openRequest?.seq]);

  const handleVoFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadCustomVo(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải giọng đọc lên thất bại.' });
    }
  };

  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const maxVoSec = 120;
  const activeCustomVo = activeCustomVoForState(s);
  const isCustomVo = Boolean(activeCustomVo && voiceValue !== 'none');
  const pickedVoice = (s.ttsVoices || []).find(v => v.id === voiceValue);
  const voiceLabel = isCustomVo
    ? (activeCustomVo.originalName || (s.uiLang === 'en' ? 'Custom VO' : 'VO tải lên'))
    : voiceValue === 'none'
      ? (s.uiLang === 'en' ? 'No Voice' : 'Không thoại')
      : (pickedVoice?.name || voiceValue || defVoice);

  const displayLabel = s.customVoUploading
    ? `${s.uiLang === 'en' ? 'Uploading VO' : 'Đang tải VO'} ${s.customVoUploadPct || 0}%`
    : voiceValue === 'none'
      ? (s.uiLang === 'en' ? 'TTS: No Voice' : 'TTS: Không thoại')
      : isCustomVo
        ? `VO: ${voiceLabel}`
        : `TTS: ${voiceLabel}`;

  const tooltip = `Giọng đọc (TTS): ${voiceLabel} (bấm để đổi giọng hoặc tải file thu âm)`;

  return (
    <>
      <input
        ref={voFileRef}
        type="file"
        accept={ACCEPT_AUDIO}
        className="sr-only"
        onChange={handleVoFileChange}
      />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={className}
        disabled={disabled}
        title={tooltip}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <span className="studio-top-cfg-voice-label">{displayLabel}</span>
        <span className="studio-top-cfg-voice-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
      </button>
      <AudioStudioPopover
        open={open}
        mode="voice"
        initialTab="voice"
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        voiceValue={voiceValue}
        onSelectVoice={onSelectVoice}
        s={s}
        includeNoTts={includeNoTts}
        onPickUploadVo={() => voFileRef.current?.click()}
      />
    </>
  );
}

export function BgmStudioTrigger({
  id = 'top-cfg-bgm',
  voiceValue,
  s,
  disabled = false,
  className = 'studio-top-cfg-voice-trigger studio-top-cfg-bgm-trigger',
  openRequest = null,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const bgmFileRef = useRef(null);

  useEffect(() => {
    if (!openRequest?.seq) return;
    setOpen(true);
  }, [openRequest?.seq]);

  const handleBgmFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadAndSelectBgm(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải nhạc nền lên thất bại.' });
    }
  };

  const activeCustomVo = activeCustomVoForState(s);
  const isCustomVo = Boolean(activeCustomVo && voiceValue !== 'none');
  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const selectedBgm = s.selectedBgm || s.meta?.customBgm || null;
  const hasExplicitBgm = Boolean(selectedBgm && (selectedBgm.mode === 'user' || selectedBgm.mode === 'builtin'));
  const builtinMatch = selectedBgm?.mode === 'builtin' ? (lib.builtin || []).find(b => b.id === selectedBgm.id) : null;
  const userMatch = selectedBgm?.mode === 'user' ? (lib.user || []).find(u => u.id === selectedBgm.id) : null;
  const voHasEmbeddedMusic = Boolean(isCustomVo && activeCustomVo?.rhythm?.hasEmbeddedMusic);
  const voBpm = Math.round(activeCustomVo?.rhythm?.bpm || 0);
  const isBgmOff = selectedBgm?.mode === 'none';

  const isEnUi = s.uiLang === 'en';
  const bgmLabel = isBgmOff
    ? (isEnUi ? 'Off' : 'Tắt')
    : hasExplicitBgm
      ? (userMatch?.name || TRACK_LABELS[selectedBgm.id] || selectedBgm.name || MOOD_LABEL[builtinMatch?.mood] || selectedBgm.id || (isEnUi ? 'Custom' : 'Nhạc riêng'))
      : (voHasEmbeddedMusic ? (voBpm ? `${isEnUi ? 'From VO' : 'Theo VO'} (~${voBpm} BPM)` : (isEnUi ? 'From VO' : 'Theo VO')) : (isEnUi ? 'Auto' : 'Tự động'));

  const curSfxMode = s.sfxMode || s.meta?.sfxMode || 'auto';
  const sfxTag = curSfxMode === 'off'
    ? (isEnUi ? ' · SFX Off' : ' · Tắt SFX')
    : curSfxMode === 'minimal'
      ? (isEnUi ? ' · Minimal SFX' : ' · Ít SFX')
      : '';
  const displayLabel = s.bgmUploading
    ? `${isEnUi ? 'Uploading music' : 'Đang tải nhạc'} ${s.bgmUploadPct || 0}%`
    : `${isEnUi ? 'Music' : 'Nhạc'}: ${bgmLabel}${sfxTag}`;

  const tooltip = isBgmOff
    ? 'Nhạc nền đang TẮT — bấm để bật lại hoặc chọn bài từ thư viện'
    : isCustomVo && !hasExplicitBgm && voHasEmbeddedMusic
      ? `Nhạc nền: tự bám nhịp từ file VO (~${voBpm || 120} BPM) — bấm để chọn bài khác hoặc tắt`
      : hasExplicitBgm
        ? `Nhạc nền đang chọn: ${bgmLabel} (bấm để đổi bài, chỉnh âm lượng hoặc tắt)`
        : 'Nhạc nền: Tự động chọn theo chủ đề & thời lượng từ kho 23 bài (bấm để chọn bài riêng hoặc tắt)';

  return (
    <>
      <input
        ref={bgmFileRef}
        type="file"
        accept={ACCEPT_AUDIO}
        className="sr-only"
        onChange={handleBgmFileChange}
      />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={className}
        disabled={disabled}
        title={tooltip}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <span className="studio-top-cfg-voice-label">{displayLabel}</span>
        <span className="studio-top-cfg-voice-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
      </button>
      <AudioStudioPopover
        open={open}
        mode="bgm"
        initialTab="bgm"
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        voiceValue={voiceValue}
        onSelectVoice={() => {}}
        s={s}
        onPickUploadBgm={() => bgmFileRef.current?.click()}
      />
    </>
  );
}

export function AudioStudioTrigger({
  id = 'top-cfg-audio',
  voiceValue,
  onSelectVoice,
  s,
  disabled = false,
  includeNoTts = true,
  compactVoiceOnly = false,
  className = 'studio-top-cfg-voice-trigger studio-top-cfg-audio-trigger',
  openRequest = null,
}) {
  const [open, setOpen] = useState(false);
  const [launchTab, setLaunchTab] = useState('voice');
  const triggerRef = useRef(null);
  const voFileRef = useRef(null);
  const bgmFileRef = useRef(null);

  useEffect(() => {
    if (!openRequest?.seq) return;
    setLaunchTab(openRequest.tab === 'bgm' ? 'bgm' : 'voice');
    setOpen(true);
  }, [openRequest?.seq, openRequest?.tab]);

  const handleVoFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadCustomVo(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải giọng đọc lên thất bại.' });
    }
  };

  const handleBgmFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadAndSelectBgm(file);
    } catch (err) {
      setS({ toast: err?.message || 'Tải nhạc nền lên thất bại.' });
    }
  };

  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const maxVoSec = 120;
  const activeCustomVo = activeCustomVoForState(s);
  const isCustomVo = Boolean(activeCustomVo && voiceValue !== 'none');
  const pickedVoice = (s.ttsVoices || []).find(v => v.id === voiceValue);

  const lib = s.bgmLibrary || { builtin: [], user: [] };
  const selectedBgm = s.selectedBgm || s.meta?.customBgm || null;
  const hasExplicitBgm = Boolean(selectedBgm && (selectedBgm.mode === 'user' || selectedBgm.mode === 'builtin'));
  const builtinMatch = selectedBgm?.mode === 'builtin' ? (lib.builtin || []).find(b => b.id === selectedBgm.id) : null;
  const userMatch = selectedBgm?.mode === 'user' ? (lib.user || []).find(u => u.id === selectedBgm.id) : null;

  const voHasEmbeddedMusic = Boolean(isCustomVo && activeCustomVo?.rhythm?.hasEmbeddedMusic);
  const voBpm = Math.round(activeCustomVo?.rhythm?.bpm || 0);

  const voiceLabel = isCustomVo
    ? (activeCustomVo.originalName || 'VO tải lên')
    : voiceValue === 'none'
      ? 'Không thoại'
      : (pickedVoice?.name || voiceValue || defVoice);

  const isBgmOff = selectedBgm?.mode === 'none';
  const bgmLabel = isBgmOff
    ? 'Tắt nhạc'
    : hasExplicitBgm
      ? (userMatch?.name || TRACK_LABELS[selectedBgm.id] || selectedBgm.name || MOOD_LABEL[builtinMatch?.mood] || selectedBgm.id || 'Nhạc riêng')
      : (voHasEmbeddedMusic ? (voBpm ? `${voBpm} BPM` : 'Có nhạc') : 'Tự động');

  const displayLabel = s.customVoUploading
    ? `Đang tải VO ${s.customVoUploadPct || 0}%`
    : s.bgmUploading
      ? `Đang tải nhạc ${s.bgmUploadPct || 0}%`
      : compactVoiceOnly
        ? (voiceValue === 'none'
          ? 'Không thoại'
          : isCustomVo
            ? `VO: ${voiceLabel}`
            : `Giọng: ${voiceLabel}`)
        : isCustomVo && hasExplicitBgm
          ? `${voiceLabel} + Nhạc`
          : `${voiceLabel} · ${bgmLabel}`;

  const tooltip = isCustomVo && !hasExplicitBgm && voHasEmbeddedMusic && !isBgmOff
    ? `Giọng đọc: ${voiceLabel} · Nhạc nền tự bám nhịp trong file VO (~${voBpm || 120} BPM)`
    : `Giọng đọc: ${voiceLabel} · Nhạc nền: ${bgmLabel} (bấm để chọn hoặc tải file)`;

  return (
    <>
      <input
        ref={voFileRef}
        type="file"
        accept={ACCEPT_AUDIO}
        className="sr-only"
        onChange={handleVoFileChange}
      />
      <input
        ref={bgmFileRef}
        type="file"
        accept={ACCEPT_AUDIO}
        className="sr-only"
        onChange={handleBgmFileChange}
      />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={className}
        disabled={disabled}
        title={tooltip}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setLaunchTab('voice');
          setOpen(v => !v);
        }}
      >
        <span className="studio-top-cfg-voice-label">{displayLabel}</span>
        <span className="studio-top-cfg-voice-caret" aria-hidden="true">▾</span>
      </button>
      <AudioStudioPopover
        open={open}
        initialTab={launchTab}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        voiceValue={voiceValue}
        onSelectVoice={onSelectVoice}
        s={s}
        includeNoTts={includeNoTts}
        onPickUploadVo={() => voFileRef.current?.click()}
        onPickUploadBgm={() => bgmFileRef.current?.click()}
      />
    </>
  );
}
