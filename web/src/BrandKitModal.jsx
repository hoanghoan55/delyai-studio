import { useEffect, useRef, useState } from 'react';
import {
  useS,
  setS,
  closeBrandKitModal,
  pickBrandKit,
  refreshBrandKits,
} from './state.mjs';
import { api } from './api.mjs';
import {
  IconShield,
  IconClose,
  IconCheck,
  IconPlus,
  IconTrash,
  IconWand,
  IconPalette,
  IconMic,
  IconPlay,
  IconPause,
  IconUpload,
  IconStar,
  IconInfo,
} from './Icons.jsx';

const DEFAULT_DRAFT = () => ({
  id: '',
  name: '',
  tagline: '',
  isDefault: false,
  voiceDna: {
    enabled: true,
    persona: '',
    pronouns: 'mình - các bạn',
    toneTags: ['Thực chiến', 'Súc tích'],
    signatureHook: '',
    signatureCta: '',
    vocabularyDo: '',
    vocabularyAvoid: '',
    writingSample: '',
  },
  mascot: {
    enabled: true,
    name: 'Trợ lý Brand',
    mode: 'preset',
    variant: 'bot',
    accessory: 'none',
    colors: {
      primary: '#7C3AED',
      secondary: '#F59E0B',
      body: '#F8FAFC',
      skin: '#FCD5B5',
      eyeGlow: '#38BDF8',
      stroke: '#182230',
    },
    imageDataUrl: '',
    mouthX: 200,
    mouthY: 235,
    mouthScale: 1,
    showEyes: false,
    eyeY: 165,
    placement: 'corner_host',
    side: 'right',
  },
  visual: {
    lockPalette: false,
    palette: {
      ink: '#F8FAFC',
      paper: '#0F172A',
      accent1: '#7C3AED',
      accent2: '#22D3EE',
      accent3: '#F59E0B',
    },
    font: 'Inter',
  },
  audio: {
    ttsProvider: '',
    ttsVoiceId: '',
    ttsVoiceName: '',
    ttsSpeed: 0,
  },
});

const PRONOUN_PRESETS = [
  'mình - các bạn',
  'tôi - anh chị',
  'ad - cả nhà',
  'bạn - chúng tôi',
  'we - you',
];

const PALETTE_PRESETS = [
  { label: 'Royal Violet', palette: { ink: '#F8FAFC', paper: '#0F172A', accent1: '#7C3AED', accent2: '#22D3EE', accent3: '#F59E0B' } },
  { label: 'Cyber Emerald', palette: { ink: '#ECFDF5', paper: '#071312', accent1: '#10B981', accent2: '#38BDF8', accent3: '#FBBF24' } },
  { label: 'Crimson Editorial', palette: { ink: '#FAF8F5', paper: '#141115', accent1: '#E11D48', accent2: '#FB923C', accent3: '#FACC15' } },
  { label: 'Clean Light SaaS', palette: { ink: '#0F172A', paper: '#F8FAFC', accent1: '#2563EB', accent2: '#7C3AED', accent3: '#059669' } },
];

function BrandMascotSvgPreview({ mascot, speaking, blink }) {
  const m = mascot || DEFAULT_DRAFT().mascot;
  const c = m.colors || DEFAULT_DRAFT().mascot.colors;
  const mouthState = speaking; // 'idle' | 'talk' | 'wide'

  if (m.mode === 'custom_image') {
    const mx = Number(m.mouthX) || 200;
    const my = Number(m.mouthY) || 235;
    const ms = Number(m.mouthScale) || 1;
    const wHalf = 20 * ms;
    const wideHalf = 25 * ms;
    const eyeY = Number(m.eyeY) || 165;
    return (
      <svg viewBox="0 0 400 400" className="pd-bkit-mascot-svg" role="img" aria-label="Xem trước Mascot tải lên">
        {m.imageDataUrl ? (
          <image href={m.imageDataUrl} x="45" y="30" width="310" height="330" preserveAspectRatio="xMidYMid meet" />
        ) : (
          <g>
            <rect x="65" y="45" width="270" height="310" rx="28" fill="#1b1b26" stroke="#363648" strokeDasharray="8 8" strokeWidth="3" />
            <text x="200" y="196" textAnchor="middle" fill="#9a9aa8" fontSize="15">Tải ảnh nhân vật PNG/SVG</text>
          </g>
        )}
        {m.showEyes ? (
          blink ? (
            <g>
              <rect x="164" y={eyeY - 2} width="20" height="5" rx="2.5" fill={c.stroke || '#182230'} />
              <rect x="216" y={eyeY - 2} width="20" height="5" rx="2.5" fill={c.stroke || '#182230'} />
            </g>
          ) : (
            <g>
              <circle cx="174" cy={eyeY} r="9" fill={c.stroke || '#182230'} />
              <circle cx="226" cy={eyeY} r="9" fill={c.stroke || '#182230'} />
              <circle cx="177" cy={eyeY - 3} r="3" fill="#FFFFFF" />
              <circle cx="229" cy={eyeY - 3} r="3" fill="#FFFFFF" />
            </g>
          )
        ) : null}
        {mouthState === 'wide' ? (
          <ellipse cx={mx} cy={my + 3 * ms} rx={wideHalf} ry={13 * ms} fill={c.secondary || '#FB7185'} stroke={c.stroke || '#182230'} strokeWidth="4.5" />
        ) : mouthState === 'talk' ? (
          <ellipse cx={mx} cy={my + 2 * ms} rx={16 * ms} ry={8 * ms} fill={c.stroke || '#182230'} />
        ) : (
          <path d={`M${mx - wHalf} ${my} Q${mx} ${my + 10 * ms} ${mx + wHalf} ${my}`} stroke={c.stroke || '#182230'} strokeWidth="5.5" strokeLinecap="round" fill="none" />
        )}
      </svg>
    );
  }

  const eyeColor = m.variant === 'bot' ? (c.eyeGlow || '#38BDF8') : (c.stroke || '#182230');
  return (
    <svg viewBox="0 0 400 400" className="pd-bkit-mascot-svg" role="img" aria-label={`Xem trước Mascot ${m.variant}`}>
      {/* Body */}
      <rect x="128" y="210" width="144" height="128" rx="44" fill={m.variant === 'creator' ? c.primary : (c.body || '#F8FAFC')} stroke={c.stroke} strokeWidth="9" />
      <rect x="164" y="246" width="72" height="44" rx="14" fill={c.primary} opacity="0.88" />
      {/* Head */}
      {m.variant === 'bird' ? (
        <ellipse cx="200" cy="148" rx="92" ry="82" fill={c.primary} stroke={c.stroke} strokeWidth="9" />
      ) : m.variant === 'spark' ? (
        <polygon points="200,48 242,108 308,140 264,196 200,224 136,196 92,140 158,108" fill={c.primary} stroke={c.stroke} strokeWidth="9" strokeLinejoin="round" />
      ) : m.variant === 'creator' ? (
        <circle cx="200" cy="146" r="82" fill={c.skin || '#FCD5B5'} stroke={c.stroke} strokeWidth="9" />
      ) : (
        <g>
          <line x1="200" y1="84" x2="200" y2="52" stroke={c.stroke} strokeWidth="8" strokeLinecap="round" />
          <circle cx="200" cy="44" r="14" fill={c.secondary} stroke={c.stroke} strokeWidth="7" />
          <rect x="112" y="82" width="176" height="128" rx="46" fill={c.body || '#F8FAFC'} stroke={c.stroke} strokeWidth="9" />
          <rect x="132" y="106" width="136" height="84" rx="28" fill="#0F172A" stroke={c.stroke} strokeWidth="5" />
        </g>
      )}
      {/* Eyes */}
      {blink ? (
        <g>
          <rect x="154" y="138" width="32" height="8" rx="4" fill={eyeColor} />
          <rect x="214" y="138" width="32" height="8" rx="4" fill={eyeColor} />
        </g>
      ) : (
        <g>
          <circle cx="170" cy="142" r="14" fill={eyeColor} />
          <circle cx="230" cy="142" r="14" fill={eyeColor} />
          <circle cx="175" cy="137" r="4.5" fill="#FFFFFF" />
          <circle cx="235" cy="137" r="4.5" fill="#FFFFFF" />
        </g>
      )}
      {/* Mouth */}
      {mouthState === 'wide' ? (
        <rect x="174" y="164" width="52" height="22" rx="11" fill={c.secondary} stroke={eyeColor} strokeWidth="4" />
      ) : mouthState === 'talk' ? (
        <rect x="180" y="168" width="40" height="15" rx="7.5" fill={eyeColor} />
      ) : (
        <path d="M182 174 Q200 186 218 174" stroke={eyeColor} strokeWidth="6.5" strokeLinecap="round" fill="none" />
      )}
      {/* Accessory */}
      {m.accessory === 'glasses' ? (
        <g stroke={c.stroke} strokeWidth="6" fill="rgba(255,255,255,0.16)">
          <rect x="144" y="122" width="48" height="36" rx="11" />
          <rect x="208" y="122" width="48" height="36" rx="11" />
          <line x1="192" y1="140" x2="208" y2="140" />
        </g>
      ) : null}
      {m.accessory === 'tie' ? (
        <path d="M190 220 L210 220 L216 286 L200 304 L184 286 Z" fill={c.secondary} stroke={c.stroke} strokeWidth="5" />
      ) : null}
      {m.accessory === 'crown' ? (
        <path d="M158 84 L164 46 L186 68 L200 38 L214 68 L236 46 L242 84 Z" fill={c.secondary} stroke={c.stroke} strokeWidth="6" strokeLinejoin="round" />
      ) : null}
      {m.accessory === 'headset' ? (
        <g>
          <path d="M108 148 C108 76 292 76 292 148" fill="none" stroke={c.stroke} strokeWidth="9" strokeLinecap="round" />
          <rect x="92" y="126" width="24" height="50" rx="10" fill={c.secondary} stroke={c.stroke} strokeWidth="5" />
          <rect x="284" y="126" width="24" height="50" rx="10" fill={c.secondary} stroke={c.stroke} strokeWidth="5" />
        </g>
      ) : null}
    </svg>
  );
}

export default function BrandKitModal() {
  const s = useS();
  const isOpen = !!s.brandKitModalOpen;
  const kits = Array.isArray(s.brandKits) ? s.brandKits : [];
  const fileRef = useRef(null);

  const [draft, setDraft] = useState(DEFAULT_DRAFT);
  const [tab, setTab] = useState('voice');
  const [toneInput, setToneInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [speakingTest, setSpeakingTest] = useState(true);
  const [mouthPhase, setMouthPhase] = useState('talk');
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    const active = s.selectedBrandKit || kits.find((k) => k.isDefault) || kits[0];
    if (active) {
      const def = DEFAULT_DRAFT();
      setDraft({
        ...def,
        ...active,
        voiceDna: { ...def.voiceDna, ...(active.voiceDna || {}) },
        mascot: {
          ...def.mascot,
          ...(active.mascot || {}),
          colors: { ...def.mascot.colors, ...(active.mascot?.colors || {}) },
        },
        visual: {
          ...def.visual,
          ...(active.visual || {}),
          palette: { ...def.visual.palette, ...(active.visual?.palette || {}) },
        },
        audio: { ...def.audio, ...(active.audio || {}) },
      });
      setToneInput((active.voiceDna?.toneTags || []).join(', '));
    } else {
      const fresh = DEFAULT_DRAFT();
      setDraft(fresh);
      setToneInput(fresh.voiceDna.toneTags.join(', '));
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeBrandKitModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !speakingTest) {
      setMouthPhase('idle');
      return;
    }
    const seq = ['talk', 'wide', 'talk', 'idle', 'wide', 'talk'];
    let tick = 0;
    const id = window.setInterval(() => {
      tick++;
      setMouthPhase(seq[tick % seq.length]);
      if (tick % 14 === 0) {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
      }
    }, 170);
    return () => window.clearInterval(id);
  }, [isOpen, speakingTest]);

  if (!isOpen) return null;

  const selectKitForEdit = (kit) => {
    setError('');
    const def = DEFAULT_DRAFT();
    setDraft({
      ...def,
      ...kit,
      voiceDna: { ...def.voiceDna, ...(kit.voiceDna || {}) },
      mascot: {
        ...def.mascot,
        ...(kit.mascot || {}),
        colors: { ...def.mascot.colors, ...(kit.mascot?.colors || {}) },
      },
      visual: {
        ...def.visual,
        ...(kit.visual || {}),
        palette: { ...def.visual.palette, ...(kit.visual?.palette || {}) },
      },
      audio: { ...def.audio, ...(kit.audio || {}) },
    });
    setToneInput((kit.voiceDna?.toneTags || []).join(', '));
  };

  const startNewKit = () => {
    setError('');
    const fresh = DEFAULT_DRAFT();
    setDraft(fresh);
    setToneInput(fresh.voiceDna.toneTags.join(', '));
  };

  const patchVoice = (p) => setDraft((d) => ({ ...d, voiceDna: { ...d.voiceDna, ...p } }));
  const patchMascot = (p) => setDraft((d) => ({ ...d, mascot: { ...d.mascot, ...p } }));
  const patchMascotColor = (k, val) => setDraft((d) => ({
    ...d,
    mascot: { ...d.mascot, colors: { ...d.mascot.colors, [k]: val } },
  }));
  const patchVisual = (p) => setDraft((d) => ({ ...d, visual: { ...d.visual, ...p } }));
  const patchVisualPal = (k, val) => setDraft((d) => ({
    ...d,
    visual: { ...d.visual, palette: { ...d.visual.palette, [k]: val } },
  }));

  const onUploadMascotFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_450_000) {
      setError('Ảnh nhân vật quá lớn (tối đa 1.4 MB). Vui lòng nén PNG/WebP nhỏ hơn.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      patchMascot({ mode: 'custom_image', imageDataUrl: dataUrl, enabled: true });
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const onSaveAndApply = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = String(draft.name || '').trim();
    if (!cleanName) {
      setError('Vui lòng nhập tên Brand Kit (VD: Kênh TechVN, Shop GlowLab).');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...draft,
        name: cleanName,
        voiceDna: {
          ...draft.voiceDna,
          toneTags: toneInput.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6),
        },
      };
      const res = draft.id
        ? await api.updateBrandKit(draft.id, payload)
        : await api.createBrandKit(payload);
      const saved = res?.brandKit;
      await refreshBrandKits();
      if (saved) pickBrandKit(saved);
    } catch (err) {
      setError(err?.message || 'Không lưu được Brand Kit.');
    } finally {
      setSaving(false);
    }
  };

  const onDeleteKit = async () => {
    if (!draft.id || deleting) return;
    if (!window.confirm(`Xóa Brand Kit "${draft.name}"?`)) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteBrandKit(draft.id);
      if (s.selectedBrandKit?.id === draft.id) {
        setS({ selectedBrandKit: null });
      }
      await refreshBrandKits();
      startNewKit();
      setS({ toast: 'Đã xóa Brand Kit.' });
    } catch (err) {
      setError(err?.message || 'Không xóa được Brand Kit.');
    } finally {
      setDeleting(false);
    }
  };

  const voices = Array.isArray(s.ttsVoices) ? s.ttsVoices : [];
  const fontOptions = Array.isArray(s.fonts) && s.fonts.length
    ? s.fonts
    : ['Be Vietnam Pro', 'Inter', 'Plus Jakarta Sans', 'Space Grotesk', 'Barlow Condensed', 'Playfair Display'];

  return (
    <div
      className="pd-bkit-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pd-bkit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeBrandKitModal();
      }}
    >
      <div className="pd-bkit-modal">
        <div className="pd-bkit-hdr">
          <div className="pd-bkit-title-wrap">
            <span className="pd-bkit-icon" aria-hidden="true"><IconShield size={16} /></span>
            <div>
              <h2 id="pd-bkit-title">{s.uiLang === 'en' ? 'Brand Kit Studio (Voice DNA · Lip-Sync Mascot · Palette)' : 'Brand Kit Studio (Văn phong · Nhân vật Nhép miệng · Bản sắc)'}</h2>
              <p className="pd-bkit-sub">
                {s.uiLang === 'en'
                  ? 'Save a consistent script voice, lip-syncing mascot character, and brand color palette across videos.'
                  : 'Lưu cố định văn phong viết kịch bản, nhân vật mascot tự nhép miệng theo giọng đọc và bảng màu thương hiệu.'}
              </p>
            </div>
          </div>
          <button type="button" className="pd-utpl-close" onClick={closeBrandKitModal} aria-label="Đóng">
            <IconClose size={15} />
          </button>
        </div>

        <div className="pd-bkit-kit-strip">
          {kits.map((k) => (
            <button
              key={k.id}
              type="button"
              className={`pd-bkit-kit-chip${draft.id === k.id ? ' is-editing' : ''}${s.selectedBrandKit?.id === k.id ? ' is-selected' : ''}`}
              onClick={() => selectKitForEdit(k)}
            >
              {k.isDefault ? <IconStar size={11} /> : null}
              <span>{k.name}</span>
            </button>
          ))}
          <button type="button" className="pd-bkit-new-btn" onClick={startNewKit}>
            <IconPlus size={12} />
            <span>Tạo Brand mới</span>
          </button>
        </div>

        {error ? <div className="pd-utpl-error" role="alert">{error}</div> : null}

        <form className="pd-bkit-form" onSubmit={onSaveAndApply}>
          <div className="pd-bkit-name-row">
            <label className="pd-utpl-field pd-bkit-grow">
              <span>Tên Brand / Kênh</span>
              <input
                type="text"
                maxLength={80}
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="VD: Kênh Tech Thực Chiến / Mỹ phẩm Glow"
              />
            </label>
            <label className="pd-utpl-field pd-bkit-grow">
              <span>Tagline / Định vị ngắn</span>
              <input
                type="text"
                maxLength={160}
                value={draft.tagline}
                onChange={(e) => setDraft((d) => ({ ...d, tagline: e.target.value }))}
                placeholder="VD: Chia sẻ kiến thức AI dễ áp dụng cho dân văn phòng"
              />
            </label>
            <label className="pd-bkit-check-pill" title="Tự động bật Brand Kit này mỗi khi mở Studio">
              <input
                type="checkbox"
                checked={!!draft.isDefault}
                onChange={(e) => setDraft((d) => ({ ...d, isDefault: e.target.checked }))}
              />
              <span>Mặc định</span>
            </label>
          </div>

          <div className="pd-utpl-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'voice'}
              className={`pd-utpl-tab${tab === 'voice' ? ' is-active' : ''}`}
              onClick={() => setTab('voice')}
            >
              <IconMic size={13} /> Văn phong &amp; Giọng đọc
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'mascot'}
              className={`pd-utpl-tab${tab === 'mascot' ? ' is-active' : ''}`}
              onClick={() => setTab('mascot')}
            >
              <IconWand size={13} /> Nhân vật Nhép miệng
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'visual'}
              className={`pd-utpl-tab${tab === 'visual' ? ' is-active' : ''}`}
              onClick={() => setTab('visual')}
            >
              <IconPalette size={13} /> Bảng màu &amp; Font
            </button>
          </div>

          <div className="pd-bkit-tab-body">
            {tab === 'voice' ? (
              <div className="pd-bkit-pane">
                <label className="pd-bkit-toggle-row">
                  <input
                    type="checkbox"
                    checked={draft.voiceDna.enabled !== false}
                    onChange={(e) => patchVoice({ enabled: e.target.checked })}
                  />
                  <span>Áp dụng Brand Voice DNA khi AI viết kịch bản &amp; lời thoại</span>
                </label>
                <div className="pd-bkit-two-col">
                  <label className="pd-utpl-field">
                    <span>Vai trò / Tính cách người dẫn</span>
                    <input
                      type="text"
                      maxLength={240}
                      value={draft.voiceDna.persona}
                      onChange={(e) => patchVoice({ persona: e.target.value })}
                      placeholder="VD: Kỹ sư phần mềm 10 năm, nói thẳng vào trọng tâm"
                    />
                  </label>
                  <div className="pd-utpl-field">
                    <span>Đại từ xưng hô (chọn nhanh hoặc gõ)</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={draft.voiceDna.pronouns}
                      onChange={(e) => patchVoice({ pronouns: e.target.value })}
                      placeholder="mình - các bạn"
                    />
                    <div className="pd-bkit-quick-chips">
                      {PRONOUN_PRESETS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`pd-bkit-mini-chip${draft.voiceDna.pronouns === p ? ' is-active' : ''}`}
                          onClick={() => patchVoice({ pronouns: p })}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="pd-bkit-two-col">
                  <label className="pd-utpl-field">
                    <span>Thẻ sắc thái (cách nhau dấu phẩy)</span>
                    <input
                      type="text"
                      value={toneInput}
                      onChange={(e) => setToneInput(e.target.value)}
                      placeholder="Thực chiến, Nhanh gọn, Hài hước nhẹ"
                    />
                  </label>
                  <label className="pd-utpl-field">
                    <span>Giọng đọc AI mặc định cho thương hiệu</span>
                    <select
                      className="pd-bkit-select"
                      value={draft.audio.ttsVoiceId || ''}
                      onChange={(e) => {
                        const vid = e.target.value;
                        const found = voices.find((v) => v.id === vid);
                        setDraft((d) => ({
                          ...d,
                          audio: {
                            ...d.audio,
                            ttsVoiceId: vid,
                            ttsVoiceName: found?.name || '',
                            ttsProvider: found?.provider || (vid ? 'vieneu' : ''),
                          },
                        }));
                      }}
                    >
                      <option value="">Không khóa giọng riêng (dùng lựa chọn Studio)</option>
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.provider === 'elevenlabs' ? 'ElevenLabs' : 'VieNeu'})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="pd-bkit-two-col">
                  <label className="pd-utpl-field">
                    <span>Câu mở đầu đặc trưng (Hook)</span>
                    <input
                      type="text"
                      maxLength={200}
                      value={draft.voiceDna.signatureHook}
                      onChange={(e) => patchVoice({ signatureHook: e.target.value })}
                      placeholder="VD: Khoan đã, đừng làm cách cũ nếu bạn chưa biết điều này!"
                    />
                  </label>
                  <label className="pd-utpl-field">
                    <span>Câu chốt cuối đặc trưng (CTA)</span>
                    <input
                      type="text"
                      maxLength={200}
                      value={draft.voiceDna.signatureCta}
                      onChange={(e) => patchVoice({ signatureCta: e.target.value })}
                      placeholder="VD: Theo dõi kênh để cập nhật mẹo hay mỗi ngày nhé!"
                    />
                  </label>
                </div>
                <div className="pd-bkit-two-col">
                  <label className="pd-utpl-field">
                    <span>Từ khóa thương hiệu NÊN DÙNG</span>
                    <input
                      type="text"
                      maxLength={300}
                      value={draft.voiceDna.vocabularyDo}
                      onChange={(e) => patchVoice({ vocabularyDo: e.target.value })}
                      placeholder="VD: tối ưu, thực tế, số liệu thật"
                    />
                  </label>
                  <label className="pd-utpl-field">
                    <span>Từ khóa / kiểu viết CẤM DÙNG</span>
                    <input
                      type="text"
                      maxLength={300}
                      value={draft.voiceDna.vocabularyAvoid}
                      onChange={(e) => patchVoice({ vocabularyAvoid: e.target.value })}
                      placeholder="VD: quý vị, kính thưa, siêu phẩm, thổi phồng"
                    />
                  </label>
                </div>
                <label className="pd-utpl-field">
                  <span>Đoạn văn mẫu của thương hiệu (AI bắt chước đúng nhịp văn &amp; cách ngắt câu)</span>
                  <textarea
                    rows={3}
                    maxLength={1200}
                    value={draft.voiceDna.writingSample}
                    onChange={(e) => patchVoice({ writingSample: e.target.value })}
                    placeholder="Dán 1 đoạn 3-5 câu bài viết hoặc lời dẫn ưng ý nhất của kênh bạn vào đây..."
                  />
                </label>
                <div className="pd-inline-callout is-info" role="note">
                  <IconInfo size={14} />
                  <span>Văn phong chỉ áp dụng khi bật giọng đọc AI. Nếu dùng cho nhiều chủ đề khác nhau, hãy viết CTA tổng quát thay vì gắn cứng một ngành.</span>
                </div>
              </div>
            ) : null}

            {tab === 'mascot' ? (
              <div className="pd-bkit-mascot-grid">
                <div className="pd-bkit-mascot-controls">
                  <label className="pd-bkit-toggle-row">
                    <input
                      type="checkbox"
                      checked={!!draft.mascot.enabled}
                      onChange={(e) => patchMascot({ enabled: e.target.checked })}
                    />
                    <span>Bật Mascot tự nhép miệng khớp giọng đọc (Lip-Sync 2D)</span>
                  </label>

                  <div className="pd-bkit-two-col">
                    <label className="pd-utpl-field">
                      <span>Tên nhân vật</span>
                      <input
                        type="text"
                        maxLength={60}
                        value={draft.mascot.name}
                        onChange={(e) => patchMascot({ name: e.target.value })}
                        placeholder="Bé Bo / Trợ lý AI"
                      />
                    </label>
                    <div className="pd-utpl-field">
                      <span>Nguồn tạo nhân vật</span>
                      <div className="pd-utpl-mode-switch">
                        <button
                          type="button"
                          className={`pd-utpl-mode-btn${draft.mascot.mode !== 'custom_image' ? ' is-active' : ''}`}
                          onClick={() => patchMascot({ mode: 'preset' })}
                        >
                          Dựng từ mẫu
                        </button>
                        <button
                          type="button"
                          className={`pd-utpl-mode-btn${draft.mascot.mode === 'custom_image' ? ' is-active' : ''}`}
                          onClick={() => patchMascot({ mode: 'custom_image' })}
                        >
                          Tải ảnh / PNG riêng
                        </button>
                      </div>
                    </div>
                  </div>

                  {draft.mascot.mode !== 'custom_image' ? (
                    <>
                      <div className="pd-bkit-two-col">
                        <label className="pd-utpl-field">
                          <span>Kiểu nhân vật</span>
                          <select
                            className="pd-bkit-select"
                            value={draft.mascot.variant}
                            onChange={(e) => patchMascot({ variant: e.target.value })}
                          >
                            <option value="bot">Robot Studio (Bot)</option>
                            <option value="bird">Cú / Chim biểu tượng (Bird)</option>
                            <option value="creator">Người dẫn (Creator)</option>
                            <option value="spark">Linh vật Sao (Spark)</option>
                          </select>
                        </label>
                        <label className="pd-utpl-field">
                          <span>Phụ kiện đặc trưng</span>
                          <select
                            className="pd-bkit-select"
                            value={draft.mascot.accessory}
                            onChange={(e) => patchMascot({ accessory: e.target.value })}
                          >
                            <option value="none">Không phụ kiện</option>
                            <option value="glasses">Kính cận tri thức</option>
                            <option value="headset">Tai nghe Creator / Streamer</option>
                            <option value="tie">Cà vạt doanh nhân</option>
                            <option value="crown">Vương miện mini</option>
                          </select>
                        </label>
                      </div>
                      <div className="pd-bkit-color-row">
                        {[
                          ['primary', 'Chính'],
                          ['secondary', 'Phụ'],
                          ['body', 'Thân'],
                          ['eyeGlow', 'Mắt'],
                        ].map(([key, label]) => (
                          <label key={key} className="pd-bkit-color-chip">
                            <input
                              type="color"
                              value={draft.mascot.colors[key] || '#7C3AED'}
                              onChange={(e) => patchMascotColor(key, e.target.value)}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="pd-bkit-custom-img-box">
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="sr-only"
                        onChange={onUploadMascotFile}
                      />
                      <button
                        type="button"
                        className="pd-utpl-gallery-btn"
                        onClick={() => fileRef.current?.click()}
                      >
                        <IconUpload size={13} />
                        <span>{draft.mascot.imageDataUrl ? 'Đổi ảnh nhân vật khác' : 'Chọn ảnh PNG/SVG tách nền'}</span>
                      </button>
                      <div className="pd-bkit-sliders">
                        <label className="pd-bkit-slider-row">
                          <span>Vị trí miệng ngang (X: {draft.mascot.mouthX})</span>
                          <input type="range" min="40" max="360" value={draft.mascot.mouthX} onChange={(e) => patchMascot({ mouthX: Number(e.target.value) })} />
                        </label>
                        <label className="pd-bkit-slider-row">
                          <span>Vị trí miệng dọc (Y: {draft.mascot.mouthY})</span>
                          <input type="range" min="40" max="370" value={draft.mascot.mouthY} onChange={(e) => patchMascot({ mouthY: Number(e.target.value) })} />
                        </label>
                        <label className="pd-bkit-slider-row">
                          <span>Cỡ miệng ({draft.mascot.mouthScale}x)</span>
                          <input type="range" min="0.4" max="2.2" step="0.1" value={draft.mascot.mouthScale} onChange={(e) => patchMascot({ mouthScale: Number(e.target.value) })} />
                        </label>
                        <label className="pd-bkit-toggle-row">
                          <input type="checkbox" checked={!!draft.mascot.showEyes} onChange={(e) => patchMascot({ showEyes: e.target.checked })} />
                          <span>Ghép thêm mắt tự chớp trên ảnh</span>
                        </label>
                      </div>
                    </div>
                  )}

                  <div className="pd-bkit-two-col">
                    <label className="pd-utpl-field">
                      <span>Tần suất xuất hiện</span>
                      <select
                        className="pd-bkit-select"
                        value={draft.mascot.placement}
                        onChange={(e) => patchMascot({ placement: e.target.value })}
                      >
                        <option value="corner_host">Góc dẫn chuyện (mọi cảnh, nhỏ gọn)</option>
                        <option value="hero_intro_outro">Chỉ cảnh Mở màn &amp; Kết thúc</option>
                        <option value="every_scene">Đồng hành xuyên suốt toàn bộ video</option>
                      </select>
                    </label>
                    <label className="pd-utpl-field">
                      <span>Vị trí khung hình</span>
                      <select
                        className="pd-bkit-select"
                        value={draft.mascot.side}
                        onChange={(e) => patchMascot({ side: e.target.value })}
                      >
                        <option value="right">Góc phải màn hình</option>
                        <option value="left">Góc trái màn hình</option>
                      </select>
                    </label>
                  </div>
                  <div className="pd-inline-callout is-info" role="note">
                    <IconInfo size={14} />
                    <span>Mascot nhép miệng hoạt động đồng bộ khi video có giọng đọc. Với thể loại Điều tra / Sử ký / Tản văn, bạn có thể tắt nhanh Mascot cho riêng video đó ngay trên Composer.</span>
                  </div>
                </div>

                <div className="pd-bkit-mascot-stage">
                  <div className="pd-bkit-stage-head">
                    <span>Xem trước trực tiếp</span>
                    <button
                      type="button"
                      className="pd-bkit-mini-chip is-active"
                      onClick={() => setSpeakingTest((v) => !v)}
                    >
                      {speakingTest ? <IconPause size={11} /> : <IconPlay size={11} />}
                      <span>{speakingTest ? 'Đang nhép miệng' : 'Thử nhép miệng'}</span>
                    </button>
                  </div>
                  <div className="pd-bkit-stage-box">
                    <BrandMascotSvgPreview mascot={draft.mascot} speaking={mouthPhase} blink={blink} />
                  </div>
                  <span className="pd-bkit-stage-hint">
                    Khi dựng video, miệng nhân vật sẽ đóng mở đồng bộ theo sóng âm giọng đọc từng câu.
                  </span>
                </div>
              </div>
            ) : null}

            {tab === 'visual' ? (
              <div className="pd-bkit-pane">
                <label className="pd-bkit-toggle-row">
                  <input
                    type="checkbox"
                    checked={!!draft.visual.lockPalette}
                    onChange={(e) => patchVisual({ lockPalette: e.target.checked })}
                  />
                  <span>Khóa cứng Bảng màu &amp; Font chữ này cho mọi video tạo bằng Brand Kit</span>
                </label>

                <div className="pd-bkit-quick-chips">
                  {PALETTE_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      className="pd-bkit-mini-chip"
                      onClick={() => patchVisual({ palette: { ...pr.palette }, lockPalette: true })}
                    >
                      <span className="pd-bkit-swatch-dot" style={{ background: pr.palette.accent1 }} />
                      <span>{pr.label}</span>
                    </button>
                  ))}
                </div>

                <div className="pd-bkit-color-row">
                  {[
                    ['paper', 'Nền chính'],
                    ['ink', 'Chữ chính'],
                    ['accent1', 'Nhấn 1'],
                    ['accent2', 'Nhấn 2'],
                    ['accent3', 'Nhấn 3'],
                  ].map(([k, lbl]) => (
                    <label key={k} className="pd-bkit-color-chip">
                      <input
                        type="color"
                        value={draft.visual.palette[k] || '#7C3AED'}
                        onChange={(e) => patchVisualPal(k, e.target.value)}
                      />
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>

                <label className="pd-utpl-field">
                  <span>Phông chữ thương hiệu</span>
                  <select
                    className="pd-bkit-select"
                    value={draft.visual.font || fontOptions[0]}
                    onChange={(e) => patchVisual({ font: e.target.value })}
                  >
                    {fontOptions.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
          </div>

          <div className="pd-bkit-foot">
            <div>
              {draft.id ? (
                <button
                  type="button"
                  className="pill"
                  onClick={onDeleteKit}
                  disabled={deleting || saving}
                >
                  <IconTrash size={12} /> <span>{deleting ? 'Đang xóa…' : 'Xóa Brand Kit'}</span>
                </button>
              ) : null}
            </div>
            <div className="pd-utpl-save-actions">
              <button type="button" className="pill" onClick={closeBrandKitModal}>Đóng</button>
              <button type="submit" className="pd-utpl-primary-btn" disabled={saving || !draft.name.trim()}>
                <IconCheck size={13} />
                <span>{saving ? 'Đang lưu…' : 'Lưu & Áp dụng Brand Kit'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
