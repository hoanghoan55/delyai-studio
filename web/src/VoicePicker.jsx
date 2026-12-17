import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.mjs';
import {
  activeCustomVoForState,
  canUseElevenLabsVoices,
  getState,
  pickTtsSpeed,
  refreshVoices,
  setS,
  uploadCustomVo,
} from './state.mjs';
import {
  IconCheck,
  IconClose,
  IconLock,
  IconMic,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconSpark,
  IconVolume,
} from './Icons.jsx';
import './voice-picker.css';

const VO_AUDIO_ACCEPT = '.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,audio/*';

export const DEFAULT_VOICE_PREVIEW_SAMPLE = 'Xin chào, đây là giọng đọc thử cho video trên Delyai Studio.';
export const DEFAULT_EN_VOICE_PREVIEW_SAMPLE = 'Hello, welcome to Delyai Studio, turning your ideas into captivating motion videos.';
export const previewSampleForVoice = voice => (voice?.language === 'en' ? DEFAULT_EN_VOICE_PREVIEW_SAMPLE : DEFAULT_VOICE_PREVIEW_SAMPLE);

const STYLE_LABELS = {
  tu_nhien: 'Tự nhiên',
  tin_tuc: 'Tin tức',
  doc_truyen: 'Đọc truyện',
};

let pvState = { loadingId: '', playingId: '', playingText: '', error: '' };
const pvSubs = new Set();
const setPv = patch => {
  pvState = { ...pvState, ...patch };
  pvSubs.forEach(fn => fn());
};
export const useVoicePreviewState = () => useSyncExternalStore(
  cb => { pvSubs.add(cb); return () => pvSubs.delete(cb); },
  () => pvState,
);

let activeAudio = null;
let activeAbort = null;
let activeSeq = 0;
const audioBlobUrlCache = new Map();

export function stopVoicePreview() {
  activeSeq++;
  if (activeAbort) {
    try { activeAbort.abort(); } catch { /* ignore */ }
    activeAbort = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch { /* ignore */ }
    activeAudio = null;
  }
  setPv({ loadingId: '', playingId: '', playingText: '', error: '' });
}

export function toggleDirectAudioPreview(url, key = 'custom-vo') {
  const cleanUrl = String(url || '').trim();
  const targetKey = String(key || 'custom-vo');
  if (!cleanUrl) return;
  if (pvState.playingId === targetKey || pvState.loadingId === targetKey) {
    stopVoicePreview();
    return;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('delyai:voice-preview-start'));
  }
  stopVoicePreview();
  const seq = ++activeSeq;
  const audio = new Audio(cleanUrl);
  activeAudio = audio;
  setPv({ loadingId: targetKey, playingId: '', playingText: cleanUrl, error: '' });
  audio.onplaying = () => {
    if (seq === activeSeq) setPv({ loadingId: '', playingId: targetKey, playingText: cleanUrl, error: '' });
  };
  audio.onended = () => {
    if (seq === activeSeq) {
      activeAudio = null;
      setPv({ loadingId: '', playingId: '', playingText: '' });
    }
  };
  audio.onerror = () => {
    if (seq === activeSeq) {
      activeAudio = null;
      const msg = 'Trình duyệt không phát được file giọng đọc này.';
      setPv({ loadingId: '', playingId: '', playingText: '', error: msg });
      setS({ toast: msg });
    }
  };
  audio.play().catch(err => {
    if (seq === activeSeq && err?.name !== 'AbortError') {
      activeAudio = null;
      const msg = err?.message || 'Không phát được giọng đọc tải lên.';
      setPv({ loadingId: '', playingId: '', playingText: '', error: msg });
      setS({ toast: msg });
    }
  });
}

function resolveStaticPreviewUrl(voiceId, provider = '', explicitUrl = '') {
  if (explicitUrl) return explicitUrl;
  const voices = getState()?.ttsVoices || [];
  const cleanId = String(voiceId || '').trim();
  if (!cleanId) return '';
  const cleanProv = String(provider || '').trim().toLowerCase();
  if (cleanProv) {
    const exact = voices.find(v => v.id === cleanId && String(v.provider || 'vieneu').toLowerCase() === cleanProv);
    if (exact?.previewUrl) return exact.previewUrl;
  }
  const hit = voices.find(v => v.id === cleanId);
  return hit?.previewUrl || '';
}

export async function toggleVoicePreview(rawVoiceId, sampleText = '', fallbackVoice = 'Hải Đăng', provider = '', explicitPreviewUrl = '') {
  const voiceId = String(rawVoiceId || fallbackVoice || 'Hải Đăng').trim();
  if (!voiceId || voiceId === 'none') return;
  const cleanProvider = String(provider || '').trim().toLowerCase();
  const text = String(sampleText || DEFAULT_VOICE_PREVIEW_SAMPLE).trim().slice(0, 140) || DEFAULT_VOICE_PREVIEW_SAMPLE;

  if (pvState.playingId === voiceId && pvState.playingText === text) {
    stopVoicePreview();
    return;
  }
  if (pvState.loadingId === voiceId) {
    stopVoicePreview();
    return;
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('delyai:voice-preview-start'));
  }
  stopVoicePreview();
  const seq = ++activeSeq;
  const cacheKey = `${cleanProvider}\u0001${voiceId}\u0001${text}`;
  const playUrl = url => {
    if (seq !== activeSeq) return;
    const audio = new Audio(url);
    activeAudio = audio;
    setPv({ loadingId: '', playingId: voiceId, playingText: text, error: '' });
    audio.onended = () => {
      if (seq === activeSeq) {
        activeAudio = null;
        setPv({ playingId: '', playingText: '' });
      }
    };
    audio.onerror = () => {
      if (seq === activeSeq) {
        activeAudio = null;
        const msg = 'Trình duyệt không phát được âm thanh mẫu.';
        setPv({ playingId: '', playingText: '', error: msg });
        setS({ toast: msg });
      }
    };
    audio.play().catch(err => {
      if (seq === activeSeq && err?.name !== 'AbortError') {
        activeAudio = null;
        const msg = err?.message || 'Không phát được âm thanh mẫu.';
        setPv({ playingId: '', playingText: '', error: msg });
        setS({ toast: msg });
      }
    });
  };

  const staticUrl = resolveStaticPreviewUrl(voiceId, cleanProvider, explicitPreviewUrl);
  const isDefaultSample = text === DEFAULT_VOICE_PREVIEW_SAMPLE || text === DEFAULT_EN_VOICE_PREVIEW_SAMPLE;
  if (staticUrl && (cleanProvider === 'elevenlabs' || isDefaultSample)) {
    playUrl(staticUrl);
    return;
  }

  const cachedUrl = audioBlobUrlCache.get(cacheKey);
  if (cachedUrl) {
    playUrl(cachedUrl);
    return;
  }

  const controller = new AbortController();
  activeAbort = controller;
  setPv({ loadingId: voiceId, error: '' });
  try {
    const res = await api.previewVoice(voiceId, text, controller.signal, cleanProvider);
    if (seq !== activeSeq) return;
    activeAbort = null;
    const url = URL.createObjectURL(res.blob);
    if (audioBlobUrlCache.size >= 60) {
      const oldestKey = audioBlobUrlCache.keys().next().value;
      const oldUrl = audioBlobUrlCache.get(oldestKey);
      audioBlobUrlCache.delete(oldestKey);
      if (oldUrl) try { URL.revokeObjectURL(oldUrl); } catch { /* ignore */ }
    }
    audioBlobUrlCache.set(cacheKey, url);
    playUrl(url);
  } catch (err) {
    if (seq !== activeSeq || err?.name === 'AbortError') return;
    activeAbort = null;
    const msg = err?.message || 'Không tạo được mẫu nghe thử giọng đọc.';
    setPv({
      loadingId: '',
      playingId: '',
      playingText: '',
      error: msg,
    });
    setS({ toast: msg });
  }
}

export function inferVoiceTraits(voice) {
  const desc = String(voice?.description || '').trim();
  const isEleven = String(voice?.provider || '').toLowerCase() === 'elevenlabs';
  const lang = voice?.language === 'en' ? 'en' : 'vi';
  const gender = voice?.gender
    || (/\bnữ\b|female/i.test(desc) ? 'female' : /\bnam\b|male/i.test(desc) ? 'male' : '');
  const pairMatch = desc.match(/\b(?:nữ|nam)\s*[·,-]\s*(bắc|trung|nam)\b/i)
    || desc.match(/miền\s*(bắc|trung|nam)\b/i)
    || desc.match(/\b(bắc|trung)\b/i);
  const enRegionMatch = lang === 'en' ? desc.match(/\b(US|UK)\b/i) : null;
  const rawRegion = voice?.region || (pairMatch ? pairMatch[1] : (enRegionMatch ? enRegionMatch[1].toUpperCase() : ''));
  const region = rawRegion
    ? (/^(us|uk)$/i.test(rawRegion) ? rawRegion.toUpperCase() : rawRegion.charAt(0).toUpperCase() + rawRegion.slice(1).toLowerCase())
    : '';
  const styleKey = voice?.style || (
    /tin\s*tức/i.test(desc) ? 'tin_tuc'
      : /kể\s*chuyện|đọc\s*truyện/i.test(desc) ? 'doc_truyen'
        : /tự\s*nhiên/i.test(desc) ? 'tu_nhien'
          : ''
  );
  const shortDesc = desc
    .replace(/Phong cách\s+/gi, '')
    .replace(/Giọng đọc\s+/gi, '')
    .replace(/\s*·\s*ElevenLabs$/i, '')
    .replace(/^(?:Nam|Nữ)\s*·\s*/i, '')
    .trim();
  const traits = [region, STYLE_LABELS[styleKey]].filter(Boolean);
  const metaLine = isEleven
    ? (shortDesc || traits.join(' · ') || 'ElevenLabs')
    : (traits.length ? traits.join(' · ') : (shortDesc || 'Giọng VieNeu'));
  return { gender, region, styleKey, metaLine, lang };
}

export function splitVoicesByProvider(voices = []) {
  const vieneu = [];
  const elevenlabs = [];
  for (const voice of voices) {
    if (!voice?.id) continue;
    if (String(voice.provider || '').toLowerCase() === 'elevenlabs') elevenlabs.push(voice);
    else vieneu.push(voice);
  }
  return { vieneu, elevenlabs };
}

export function groupVieNeuVoices(voices = []) {
  const groups = { female: [], male: [], other: [] };
  for (const voice of voices) {
    if (!voice?.id) continue;
    const info = inferVoiceTraits(voice);
    const enriched = { ...voice, ...info };
    if (info.gender === 'female') groups.female.push(enriched);
    else if (info.gender === 'male') groups.male.push(enriched);
    else groups.other.push(enriched);
  }
  return groups;
}

export function VieNeuVoiceOptions({ s, includeNoTts = true, includeDefault = true, missingVoiceId = '' }) {
  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const { vieneu, elevenlabs } = useMemo(() => splitVoicesByProvider(s.ttsVoices || []), [s.ttsVoices]);
  const elevenVi = useMemo(() => elevenlabs.filter(v => v.language !== 'en'), [elevenlabs]);
  const elevenEn = useMemo(() => elevenlabs.filter(v => v.language === 'en'), [elevenlabs]);
  const groups = useMemo(() => groupVieNeuVoices(vieneu), [vieneu]);
  const canEleven = canUseElevenLabsVoices(s);
  const hasMissing = missingVoiceId && !(s.ttsVoices || []).some(v => v.id === missingVoiceId);
  const renderOpt = v => (
    <option key={v.id} value={v.id}>
      {v.name}{v.provider === 'elevenlabs' ? ' (ElevenLabs)' : (v.description ? ` · ${v.description}` : '')}
    </option>
  );
  return (
    <>
      {hasMissing ? <option value={missingVoiceId}>{missingVoiceId}</option> : null}
      {includeDefault ? <option value="">Mặc định ({defVoice})</option> : null}
      {includeNoTts ? <option value="none">Không thoại (BGM + SFX)</option> : null}
      {elevenEn.length ? (
        <optgroup label={`ElevenLabs · English (${elevenEn.length} giọng)`}>
          {elevenEn.map(renderOpt)}
        </optgroup>
      ) : null}
      {elevenVi.length ? (
        <optgroup label={`ElevenLabs · Tiếng Việt (${elevenVi.length} giọng)`}>
          {elevenVi.map(renderOpt)}
        </optgroup>
      ) : null}
      {groups.female.length ? <optgroup label={`Giọng Nữ (${groups.female.length})`}>{groups.female.map(renderOpt)}</optgroup> : null}
      {groups.male.length ? <optgroup label={`Giọng Nam (${groups.male.length})`}>{groups.male.map(renderOpt)}</optgroup> : null}
      {groups.other.length ? <optgroup label={`Giọng khác (${groups.other.length})`}>{groups.other.map(renderOpt)}</optgroup> : null}
    </>
  );
}

export function VoicePreviewMiniBtn({ voiceId, defaultVoice = 'Hải Đăng', provider = '', previewUrl = '', sampleText = '', showLabel = false, className = '' }) {
  const pv = useVoicePreviewState();
  const targetId = String(voiceId || defaultVoice || 'Hải Đăng').trim();
  if (!targetId || targetId === 'none') return null;
  const isLoading = pv.loadingId === targetId;
  const isPlaying = pv.playingId === targetId;
  const actionLabel = isPlaying ? 'Dừng' : isLoading ? 'Đang tải' : 'Nghe thử';
  return (
    <button
      type="button"
      className={`vp-mini-play${showLabel ? ' vp-mini-play-with-text' : ''}${isPlaying ? ' is-playing' : ''}${className ? ` ${className}` : ''}`}
      aria-label={`${actionLabel} giọng ${targetId}`}
      title={`${actionLabel} giọng đọc ${targetId}`}
      disabled={isLoading}
      onClick={e => {
        e.stopPropagation();
        toggleVoicePreview(targetId, sampleText, defaultVoice, provider, previewUrl);
      }}
    >
      {isLoading ? <span className="vp-spinner" aria-hidden="true" />
        : isPlaying ? <IconPause size={11} />
          : showLabel ? <IconVolume size={12} /> : <IconPlay size={11} filled />}
      {showLabel ? <span>{actionLabel}</span> : null}
    </button>
  );
}

export function buildVoiceCatalogView(rawVoices = [], { query = '', genderFilter = 'all', regionFilter = 'all', providerFilter = 'all', languageFilter = 'all' } = {}) {
  const enriched = rawVoices
    .filter(v => v?.id)
    .map(v => ({ ...v, provider: v.provider || 'vieneu', ...inferVoiceTraits(v) }));
  const viAll = enriched.filter(v => v.lang !== 'en');
  const enAll = enriched.filter(v => v.lang === 'en');
  const totalElevenCount = enriched.filter(v => v.provider === 'elevenlabs').length;
  const byLang = languageFilter === 'en' ? enAll : languageFilter === 'vi' ? viAll : enriched;
  const { vieneu, elevenlabs } = splitVoicesByProvider(byLang);
  const byProv = providerFilter === 'elevenlabs' ? elevenlabs : providerFilter === 'vieneu' ? vieneu : byLang;
  const baseGroups = groupVieNeuVoices(byProv);
  const regions = ['Bắc', 'Trung', 'Nam', 'US', 'UK'].filter(r => byProv.some(v => v.region === r));
  const q = String(query || '').trim().toLowerCase();
  const filtered = byProv.filter(v => {
    if (genderFilter === 'female' && v.gender !== 'female') return false;
    if (genderFilter === 'male' && v.gender !== 'male') return false;
    if (genderFilter === 'other' && (v.gender === 'female' || v.gender === 'male')) return false;
    if (regionFilter !== 'all' && v.region !== regionFilter) return false;
    if (!q) return true;
    const hay = `${v.name} ${v.id} ${v.description || ''} ${v.metaLine || ''} ${v.provider || ''} ${v.lang || ''}`.toLowerCase();
    return hay.includes(q);
  });
  const elevenItems = filtered.filter(v => v.provider === 'elevenlabs');
  const elevenEnItems = elevenItems.filter(v => v.lang === 'en');
  const elevenViItems = elevenItems.filter(v => v.lang !== 'en');
  const vieneuItems = filtered.filter(v => v.provider !== 'elevenlabs');
  const vieneuGroups = [];
  const fem = vieneuItems.filter(v => v.gender === 'female');
  const mal = vieneuItems.filter(v => v.gender === 'male');
  const oth = vieneuItems.filter(v => v.gender !== 'female' && v.gender !== 'male');
  if (fem.length) vieneuGroups.push({ id: 'female', title: 'Giọng Nữ', items: fem });
  if (mal.length) vieneuGroups.push({ id: 'male', title: 'Giọng Nam', items: mal });
  if (oth.length) vieneuGroups.push({ id: 'other', title: 'Giọng khác', items: oth });
  return {
    totalCount: enriched.length,
    viCount: viAll.length,
    enCount: enAll.length,
    filteredLangCount: byLang.length,
    vieneuCount: vieneu.length,
    elevenCount: elevenlabs.length,
    totalElevenCount,
    baseGroups,
    regions,
    filtered,
    elevenItems,
    elevenEnItems,
    elevenViItems,
    vieneuGroups,
  };
}

export function VoiceLanguagePills({ view, languageFilter, onChangeLanguage }) {
  if (!view?.enCount) return null;
  return (
    <div className="vp-filter-group vp-lang-pills" role="group" aria-label="Ngôn ngữ giọng đọc">
      <button type="button" className={`vp-pill${languageFilter === 'all' ? ' is-active' : ''}`} onClick={() => onChangeLanguage('all')}>
        Tất cả ({view.totalCount})
      </button>
      <button type="button" className={`vp-pill${languageFilter === 'vi' ? ' is-active' : ''}`} onClick={() => onChangeLanguage('vi')}>
        Tiếng Việt ({view.viCount})
      </button>
      <button type="button" className={`vp-pill${languageFilter === 'en' ? ' is-active' : ''}`} onClick={() => onChangeLanguage('en')}>
        English ({view.enCount})
      </button>
    </div>
  );
}

export function VoiceProviderPills({ view, providerFilter, onChangeProvider }) {
  if (!view?.elevenCount || !view?.vieneuCount) return null;
  return (
    <div className="vp-filter-group vp-provider-pills" role="group" aria-label="Nguồn giọng đọc">
      <button type="button" className={`vp-pill${providerFilter === 'all' ? ' is-active' : ''}`} onClick={() => onChangeProvider('all')}>
        Tất cả ({view.filteredLangCount ?? view.totalCount})
      </button>
      <button type="button" className={`vp-pill${providerFilter === 'vieneu' ? ' is-active' : ''}`} onClick={() => onChangeProvider('vieneu')}>
        VieNeu ({view.vieneuCount})
      </button>
      <button type="button" className={`vp-pill${providerFilter === 'elevenlabs' ? ' is-active' : ''}`} onClick={() => onChangeProvider('elevenlabs')}>
        <IconSpark size={11} />
        <span>ElevenLabs ({view.elevenCount})</span>
      </button>
    </div>
  );
}

export function VoiceCatalogBody({
  view,
  value,
  defVoice,
  s,
  pv,
  sampleText = DEFAULT_VOICE_PREVIEW_SAMPLE,
  onPick,
  onClose,
  onResetFilters,
}) {
  const renderCard = v => {
    const isEleven = v.provider === 'elevenlabs';
    const isSelected = value === v.id;
    const isDef = !isEleven && v.id === defVoice;
    const isPlaying = pv.playingId === v.id;
    const isLoading = pv.loadingId === v.id;
    const cardSample = v.lang === 'en' ? DEFAULT_EN_VOICE_PREVIEW_SAMPLE : (sampleText || DEFAULT_VOICE_PREVIEW_SAMPLE);
    const playTitle = isPlaying
      ? `Dừng nghe thử ${v.name}`
      : isLoading
        ? 'Đang tạo mẫu giọng'
        : `Nghe thử ${v.name}`;
    return (
      <div
        key={v.id}
        className={`vp-item${isSelected ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}
      >
        <button
          type="button"
          className="vp-item-pick"
          aria-pressed={isSelected}
          title={v.name}
          onClick={() => onPick(v.id)}
        >
          <span className="vp-item-top">
            <span className="vp-item-name">{v.name}</span>
            {v.lang === 'en' ? <span className="vp-lang-badge">EN</span> : null}
            {isDef ? <span className="vp-default-badge">Mặc định</span> : null}
            {isSelected ? <span className="vp-item-check"><IconCheck size={12} /></span> : null}
          </span>
          <span className="vp-item-meta">{v.metaLine}</span>
        </button>
        <button
          type="button"
          className={`vp-item-play${isPlaying ? ' is-playing' : ''}${isLoading ? ' is-loading' : ''}`}
          aria-label={playTitle}
          title={playTitle}
          disabled={isLoading}
          onClick={e => {
            e.stopPropagation();
            toggleVoicePreview(v.id, cardSample, defVoice, v.provider || 'vieneu', v.previewUrl || '');
          }}
        >
          {isLoading ? <span className="vp-spinner" aria-hidden="true" />
            : isPlaying ? <IconPause size={12} />
              : <IconPlay size={12} filled />}
        </button>
      </div>
    );
  };

  const elevenEn = view.elevenEnItems || [];
  const elevenVi = view.elevenViItems || (!elevenEn.length ? (view.elevenItems || []) : []);

  if (!view.elevenItems.length && !view.vieneuGroups.length) {
    return (
      <div className="vp-empty">
        <p>Không tìm thấy giọng đọc phù hợp bộ lọc hiện tại.</p>
        <button type="button" className="vp-pill is-active" onClick={onResetFilters}>
          Xóa bộ lọc
        </button>
      </div>
    );
  }

  const proBanner = null;

  return (
    <>
      {elevenEn.length ? (
        <section className="vp-group vp-group--pro" aria-label="ElevenLabs English">
          <div className="vp-group-head">
            <div className="vp-group-title-row">
              <h4>ElevenLabs · English</h4>
            </div>
            <span className="num">{elevenEn.length}</span>
          </div>
          {proBanner}
          <div className="vp-grid">
            {elevenEn.map(renderCard)}
          </div>
        </section>
      ) : null}
      {elevenVi.length ? (
        <section className="vp-group vp-group--pro" aria-label="ElevenLabs Tiếng Việt">
          <div className="vp-group-head">
            <div className="vp-group-title-row">
              <h4>ElevenLabs · Tiếng Việt</h4>
            </div>
            <span className="num">{elevenVi.length}</span>
          </div>
          {!elevenEn.length ? proBanner : null}
          <div className="vp-grid">
            {elevenVi.map(renderCard)}
          </div>
        </section>
      ) : null}
      {view.vieneuGroups.map(group => (
        <section key={group.id} className="vp-group" aria-label={group.title}>
          <div className="vp-group-head">
            <h4>{group.title}</h4>
            <span className="num">{group.items.length}</span>
          </div>
          <div className="vp-grid">
            {group.items.map(renderCard)}
          </div>
        </section>
      ))}
    </>
  );
}

function computePopoverStyle(anchorEl) {
  if (!anchorEl) return { top: 80, left: 16, width: 480, maxHeight: 460 };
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

export function VoiceCatalogPopover({
  open,
  anchorRef,
  onClose,
  value,
  onSelect,
  s,
  includeNoTts = true,
  onPickUploadVo,
}) {
  const popRef = useRef(null);
  const searchRef = useRef(null);
  const autoSyncedRef = useRef(false);
  const [pos, setPos] = useState(null);
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState(() => (s?.language === 'en' ? 'en' : 'all'));
  const pv = useVoicePreviewState();

  const activeCustomVo = activeCustomVoForState(s);
  const customVoUrl = s.id
    ? `/projects/${encodeURIComponent(s.id)}/vo/uploaded-vo.wav`
    : (activeCustomVo?.audioUrl || (activeCustomVo?.id ? `/user-vo-staging/${encodeURIComponent(activeCustomVo.id)}/uploaded-vo.wav` : ''));
  const customVoKey = activeCustomVo ? `custom-vo:${s.id || activeCustomVo.id}` : '';

  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const rawVoices = s.ttsVoices || [];
  const view = useMemo(
    () => buildVoiceCatalogView(rawVoices, { query, genderFilter, regionFilter, providerFilter, languageFilter }),
    [rawVoices, query, genderFilter, regionFilter, providerFilter, languageFilter],
  );
  const { baseGroups, regions, filtered } = view;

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
    if (open) {
      setLanguageFilter(s?.language === 'en' ? 'en' : 'all');
      setRegionFilter('all');
    } else {
      setLanguageFilter('all');
    }
  }, [open, s?.language]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setGenderFilter('all');
      setRegionFilter('all');
      setProviderFilter('all');
      return;
    }
    const t = setTimeout(() => searchRef.current?.focus(), 20);
    if (!autoSyncedRef.current && !s.voicesRefreshing) {
      autoSyncedRef.current = true;
      refreshVoices(true, { silent: true });
    }
    const onKey = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchorRef?.current?.focus?.();
      }
    };
    const onDown = e => {
      if (anchorRef?.current?.contains(e.target) || popRef.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  const isFiltering = Boolean(query.trim() || genderFilter !== 'all' || regionFilter !== 'all' || providerFilter !== 'all');
  const activeSample = languageFilter === 'en' ? DEFAULT_EN_VOICE_PREVIEW_SAMPLE : DEFAULT_VOICE_PREVIEW_SAMPLE;
  const pickAndClose = nextVal => {
    onSelect(nextVal);
    onClose();
  };

  const renderPlayButton = (voiceId, labelName, provider = 'vieneu') => {
    const isLoading = pv.loadingId === voiceId;
    const isPlaying = pv.playingId === voiceId;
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
          toggleVoicePreview(voiceId, DEFAULT_VOICE_PREVIEW_SAMPLE, defVoice, provider);
        }}
      >
        {isLoading ? <span className="vp-spinner" aria-hidden="true" />
          : isPlaying ? <IconPause size={12} />
            : <IconPlay size={12} filled />}
      </button>
    );
  };

  const content = (
    <div
      ref={popRef}
      className="vp-popover"
      role="dialog"
      aria-label="Thư viện giọng đọc AI"
      style={pos || { width: 480, left: 16, top: 80, maxHeight: 460 }}
    >
      <div className="vp-head">
        <div className="vp-title-wrap">
          <span className="vp-title-icon"><IconMic size={14} /></span>
          <h3 className="vp-title">Thư viện giọng đọc</h3>
          <span className="vp-count num">
            {isFiltering || languageFilter !== 'all' ? `${filtered.length}/${view.totalCount}` : `${view.totalCount}`} giọng
          </span>
        </div>
        <div className="vp-head-actions">
          <button
            type="button"
            className={`vp-sync-btn${s.voicesRefreshing ? ' is-spin' : ''}`}
            disabled={!!s.voicesRefreshing}
            onClick={() => refreshVoices(true)}
            title="Tải danh sách giọng mới nhất"
          >
            <IconRefresh size={13} />
            <span>{s.voicesRefreshing ? 'Đang tải…' : 'Cập nhật'}</span>
          </button>
          <button type="button" className="vp-close-btn" aria-label="Đóng danh sách giọng" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </div>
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
            placeholder="Tìm tên giọng, vùng miền, phong cách..."
            aria-label="Tìm giọng đọc AI"
          />
          {query ? (
            <button type="button" className="vp-search-clear" aria-label="Xóa từ khóa" onClick={() => setQuery('')}>
              ×
            </button>
          ) : null}
        </div>
        <VoiceLanguagePills view={view} languageFilter={languageFilter} onChangeLanguage={next => { setLanguageFilter(next); setRegionFilter('all'); }} />
        <VoiceProviderPills view={view} providerFilter={providerFilter} onChangeProvider={setProviderFilter} />
        <div className="vp-filter-row">
          <div className="vp-filter-group" role="group" aria-label="Lọc theo giới tính">
            <button type="button" className={`vp-pill${genderFilter === 'all' ? ' is-active' : ''}`} onClick={() => setGenderFilter('all')}>
              Tất cả
            </button>
            {baseGroups.female.length ? (
              <button type="button" className={`vp-pill${genderFilter === 'female' ? ' is-active' : ''}`} onClick={() => setGenderFilter('female')}>
                Nữ ({baseGroups.female.length})
              </button>
            ) : null}
            {baseGroups.male.length ? (
              <button type="button" className={`vp-pill${genderFilter === 'male' ? ' is-active' : ''}`} onClick={() => setGenderFilter('male')}>
                Nam ({baseGroups.male.length})
              </button>
            ) : null}
            {baseGroups.other.length ? (
              <button type="button" className={`vp-pill${genderFilter === 'other' ? ' is-active' : ''}`} onClick={() => setGenderFilter('other')}>
                Khác ({baseGroups.other.length})
              </button>
            ) : null}
          </div>
          {regions.length > 1 ? (
            <div className="vp-filter-group" role="group" aria-label="Lọc theo vùng miền">
              <button type="button" className={`vp-pill${regionFilter === 'all' ? ' is-active' : ''}`} onClick={() => setRegionFilter('all')}>
                Mọi vùng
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
        <div className="vp-special-row vp-special-row--3">
          <div className={`vp-special-card${!activeCustomVo && value === '' ? ' is-selected' : ''}`}>
            <button type="button" className="vp-special-pick" onClick={() => pickAndClose('')}>
              <strong>Mặc định ({defVoice})</strong>
              <span>Dùng giọng chuẩn hệ thống</span>
            </button>
            {renderPlayButton(defVoice, `mặc định ${defVoice}`)}
          </div>
          {includeNoTts ? (
            <div className={`vp-special-card${!activeCustomVo && value === 'none' ? ' is-selected' : ''}`}>
              <button type="button" className="vp-special-pick" onClick={() => pickAndClose('none')}>
                <strong>Không thoại</strong>
                <span>Chỉ dùng nhạc nền &amp; SFX</span>
              </button>
            </div>
          ) : null}
          <div className={`vp-special-card${activeCustomVo && value !== 'none' ? ' is-selected' : ''}`}>
            <button
              type="button"
              className="vp-special-pick"
              disabled={!!s.customVoUploading}
              onClick={() => onPickUploadVo?.()}
            >
              <strong>
                {s.customVoUploading
                  ? `Đang tải ${s.customVoUploadPct || 0}%`
                  : (activeCustomVo ? 'Đổi giọng tải lên' : 'Tải giọng đọc sẵn')}
              </strong>
              <span>
                {activeCustomVo
                  ? `${activeCustomVo.originalName || 'Giọng riêng'} · ${Number(activeCustomVo.duration || 0).toFixed(1)}s`
                  : 'File .mp3 / .wav · tối đa 60s (Free) / 120s (Pro) — khớp thời lượng video'}
              </span>
            </button>
            {activeCustomVo && customVoUrl ? (
              <button
                type="button"
                className={`vp-item-play${pv.playingId === customVoKey ? ' is-playing' : ''}${pv.loadingId === customVoKey ? ' is-loading' : ''}`}
                aria-label={pv.playingId === customVoKey ? 'Dừng nghe thử giọng tải lên' : 'Nghe thử giọng tải lên'}
                title={pv.playingId === customVoKey ? 'Dừng nghe thử' : 'Nghe thử giọng tải lên'}
                onClick={e => {
                  e.stopPropagation();
                  toggleDirectAudioPreview(customVoUrl, customVoKey);
                }}
              >
                {pv.loadingId === customVoKey ? <span className="vp-spinner" aria-hidden="true" />
                  : pv.playingId === customVoKey ? <IconPause size={12} />
                    : <IconPlay size={12} filled />}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!activeCustomVo && value !== 'none' ? (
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
          value={value}
          defVoice={defVoice}
          s={s}
          pv={pv}
          onPick={pickAndClose}
          onClose={onClose}
          onResetFilters={() => { setQuery(''); setGenderFilter('all'); setRegionFilter('all'); setProviderFilter('all'); setLanguageFilter('all'); }}
        />
      </div>

      {pv.error ? (
        <div className="vp-err" role="alert">
          <span>{pv.error}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setPv({ error: '' })}>×</button>
        </div>
      ) : null}

      <div className="vp-foot">
        <div className="vp-foot-row">
          <span className="vp-foot-label">Mẫu đọc sẵn</span>
          <span className="vp-sample-readonly" title={activeSample}>
            "{activeSample}"
          </span>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

export function VoicePickerTrigger({
  id,
  value,
  onSelect,
  s,
  disabled = false,
  includeNoTts = true,
  className = 'studio-top-cfg-voice-trigger',
  showMiniPlay = true,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const voFileRef = useRef(null);
  const pv = useVoicePreviewState();

  const handleVoFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPv({ error: '' });
    try {
      await uploadCustomVo(file);
      setOpen(false);
    } catch (err) {
      const msg = err?.message || 'Tải giọng đọc lên thất bại.';
      setPv({ error: msg });
      setS({ toast: msg });
    }
  };
  const defVoice = s.defaultTtsVoice || 'Hải Đăng';
  const activeCustomVo = activeCustomVoForState(s);
  const isCustomVo = Boolean(activeCustomVo && value !== 'none');
  const picked = (s.ttsVoices || []).find(v => v.id === value);
  const displayLabel = value === 'none'
    ? 'Không thoại'
    : isCustomVo
      ? `VO: ${activeCustomVo.originalName || 'Giọng tải lên'}`
      : value
        ? (picked?.name || value)
        : `Mặc định (${defVoice})`;

  const customVoUrl = isCustomVo
    ? (s.id
      ? `/projects/${encodeURIComponent(s.id)}/vo/uploaded-vo.wav`
      : (activeCustomVo.audioUrl || `/user-vo-staging/${encodeURIComponent(activeCustomVo.id)}/uploaded-vo.wav`))
    : '';
  const customVoKey = isCustomVo ? `custom-vo:${s.id || activeCustomVo.id}` : '';
  const isVoPlaying = Boolean(customVoKey && pv.playingId === customVoKey);
  const isVoLoading = Boolean(customVoKey && pv.loadingId === customVoKey);

  return (
    <>
      <input
        ref={voFileRef}
        type="file"
        accept={VO_AUDIO_ACCEPT}
        className="sr-only"
        onChange={handleVoFileChange}
      />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={className}
        disabled={disabled}
        title={displayLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <span className="studio-top-cfg-voice-label">{displayLabel}</span>
        <span className="studio-top-cfg-voice-caret" aria-hidden="true">▾</span>
      </button>
      {showMiniPlay && isCustomVo && customVoUrl ? (
        <button
          type="button"
          className={`vp-mini-play${isVoPlaying ? ' is-playing' : ''}`}
          aria-label={isVoPlaying ? 'Dừng nghe thử giọng tải lên' : 'Nghe thử giọng tải lên'}
          title={isVoPlaying ? 'Dừng nghe thử' : 'Nghe thử giọng đọc tải lên'}
          disabled={isVoLoading}
          onClick={e => {
            e.stopPropagation();
            toggleDirectAudioPreview(customVoUrl, customVoKey);
          }}
        >
          {isVoLoading ? <span className="vp-spinner" aria-hidden="true" />
            : isVoPlaying ? <IconPause size={11} />
              : <IconPlay size={11} filled />}
        </button>
      ) : (showMiniPlay && value !== 'none' ? (
        <VoicePreviewMiniBtn
          voiceId={value || defVoice}
          defaultVoice={defVoice}
          provider={picked?.provider || ''}
          previewUrl={picked?.previewUrl || ''}
          sampleText={previewSampleForVoice(picked)}
        />
      ) : null)}
      <VoiceCatalogPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        value={value}
        onSelect={onSelect}
        s={s}
        includeNoTts={includeNoTts}
        onPickUploadVo={() => voFileRef.current?.click()}
      />
    </>
  );
}
