import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './i18n.mjs';
import {
  IconAlertTriangle,
  IconCaptions,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconFileText,
  IconLock,
  IconMonitor,
  IconPalette,
  IconPhone,
  IconSpark,
  IconSquare,
} from './Icons.jsx';

function computeMenuPopoverStyle(anchorEl, desiredWidth = 360) {
  if (!anchorEl) return { top: 80, left: 16, width: Math.min(desiredWidth, 360), maxHeight: 460 };
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(desiredWidth, Math.max(272, vw - 20));
  const rawLeft = rect.left + width <= vw - 10 ? rect.left : rect.right - width;
  const left = Math.max(10, Math.min(vw - width - 10, rawLeft));
  const spaceAbove = rect.top - 14;
  const spaceBelow = vh - rect.bottom - 14;

  if (spaceAbove >= 280 || spaceAbove > spaceBelow) {
    return {
      width,
      left,
      bottom: Math.max(10, vh - rect.top + 8),
      maxHeight: Math.min(540, Math.max(220, spaceAbove - 4)),
    };
  }
  return {
    width,
    left,
    top: Math.max(10, rect.bottom + 8),
    maxHeight: Math.min(540, Math.max(220, spaceBelow - 4)),
  };
}

function AnchoredPopover({
  open,
  anchorRef,
  onClose,
  width = 360,
  ariaLabel,
  className = '',
  children,
}) {
  const popRef = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => setPos(computeMenuPopoverStyle(anchorRef?.current, width));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef, width]);

  useEffect(() => {
    if (!open) return undefined;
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
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={popRef}
      className={`pd-veed-popover${className ? ` ${className}` : ''}`}
      role="dialog"
      aria-label={ariaLabel}
      style={pos || { width: Math.min(width, 360), left: 16, top: 80, maxHeight: 460 }}
    >
      {children}
    </div>,
    document.body,
  );
}

const FORMAT_META = {
  youtube: { sub: 'Ngang · YouTube', Icon: IconMonitor },
  tiktok: { sub: 'Dọc · TikTok', Icon: IconPhone },
  square: { sub: 'Vuông · Feed', Icon: IconSquare },
  instagram: { sub: 'Vuông · Feed', Icon: IconSquare },
};

export function SpecsMenuTrigger({
  fmtVal,
  fmtList,
  fmtLabel,
  durVal,
  topDurs,
  hasCustomVo,
  voSec,
  locked,
  busy,
  isFreePlan,
  maxPlanDur,
  estimateCostForDuration,
  onSelectFormat,
  onSelectDuration,
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const activeFmtMeta = FORMAT_META[fmtVal] || FORMAT_META.youtube;
  const ActiveFmtIcon = activeFmtMeta.Icon;
  const durLabel = hasCustomVo ? `~${voSec}s` : `${durVal}s`;

  return (
    <>
      <button
        ref={triggerRef}
        id="top-cfg-specs"
        type="button"
        data-format={fmtVal}
        data-duration={hasCustomVo ? voSec : durVal}
        className={`pd-menu-pill is-specs${open ? ' is-open' : ''}${locked ? ' is-locked' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Tỷ lệ ${fmtLabel(fmtVal)}, thời lượng ${durLabel}`}
        title={locked
          ? `Khung ${fmtLabel(fmtVal)} · ${durLabel} đã chốt theo dự án`
          : 'Chọn tỷ lệ khung hình (16:9, 9:16, 1:1) & thời lượng video'}
        onClick={() => {
          if (busy) return;
          setOpen(v => !v);
        }}
      >
        <span className="pd-menu-pill-icon"><ActiveFmtIcon size={13} /></span>
        <span className="pd-menu-pill-text num">{fmtLabel(fmtVal)} · {durLabel}</span>
        {locked ? (
          <span className="pd-menu-pill-lock" aria-hidden="true"><IconLock size={11} /></span>
        ) : (
          <span className="pd-menu-pill-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
        )}
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        width={384}
        ariaLabel="Tỷ lệ khung hình và thời lượng"
        className="is-specs-popover"
      >
        <div className="pd-vpop-head">
          <span className="pd-vpop-title">{tx('Khung hình & Thời lượng', 'Aspect Ratio & Duration')}</span>
          <button type="button" className="pd-vpop-close" aria-label={tx('Đóng', 'Close')} onClick={() => setOpen(false)}>
            <IconClose size={13} />
          </button>
        </div>

        <div className="pd-vpop-body">
          <div className="pd-vpop-sec">
            <div className="pd-vpop-sec-label">{tx('Tỷ lệ khung hình', 'Aspect Ratio')}</div>
            <div className="pd-fmt-grid">
              {fmtList.map(f => {
                const meta = FORMAT_META[f.key] || FORMAT_META.youtube;
                const FmtIcon = meta.Icon;
                const active = fmtVal === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    data-cfg-format={f.key}
                    disabled={locked}
                    className={`pd-fmt-card${active ? ' is-selected' : ''}`}
                    onClick={() => onSelectFormat(f.key)}
                  >
                    <span className="pd-fmt-icon"><FmtIcon size={15} /></span>
                    <strong className="num">{fmtLabel(f.key)}</strong>
                    <span>{meta.sub}</span>
                    {active ? <span className="pd-card-check" aria-hidden="true"><IconCheck size={11} /></span> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pd-vpop-sec">
            <div className="pd-vpop-sec-head">
              <span className="pd-vpop-sec-label">{tx('Thời lượng video', 'Video Duration')}</span>
              {hasCustomVo ? (
                <span className="pd-vpop-hint-tag num">{tx(`Khớp VO ~${voSec}s`, `Matches VO ~${voSec}s`)}</span>
              ) : locked ? (
                <span className="pd-vpop-hint-tag">{tx('Đã chốt theo dự án', 'Locked to project')}</span>
              ) : null}
            </div>
            {hasCustomVo ? (
              <div className="pd-vpop-banner">
                {tx('Thời lượng video tự khớp đúng độ dài file giọng đọc tải lên', 'Video duration automatically matches your uploaded voiceover')} (<strong className="num">~{voSec}s</strong>).
              </div>
            ) : (
              <div className="pd-dur-grid">
                {topDurs.map(v => {
                  const active = durVal === v;
                  const proLocked = isFreePlan && v > maxPlanDur;
                  const cr = estimateCostForDuration ? estimateCostForDuration(v) : null;
                  return (
                    <button
                      key={v}
                      type="button"
                      data-cfg-duration={v}
                      disabled={locked}
                      className={`pd-dur-card${active ? ' is-selected' : ''}${proLocked ? ' is-pro-lock' : ''}`}
                      onClick={() => {
                        const changed = onSelectDuration(v);
                        if (changed !== false && locked === false) setOpen(false);
                      }}
                    >
                      <div className="pd-dur-top">
                        <strong className="num">{v}s</strong>
                        {proLocked ? <span className="pd-dur-lock"><IconLock size={10} /> Pro</span>
                          : active ? <span className="pd-dur-check"><IconCheck size={11} /></span> : null}
                      </div>
                      {cr != null ? <span className="pd-dur-cr num">{cr} Cr</span> : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </AnchoredPopover>
    </>
  );
}

const CAPTION_PREVIEW_META = {
  classic: { mode: 'classic', words: ['Điểm', 'mấu chốt'] },
  shorts_pop: { mode: 'outline', words: ['BẬT', 'NGAY'], hiIndex: 0 },
  hormozi: { mode: 'hormozi', words: ['TĂNG', 'TỐC', 'ĐỘ'], hiIndex: 1 },
  cinema: { mode: 'cinema', words: ['Khoảnh khắc đáng giá'] },
  minimal_tag: { mode: 'tag', words: ['Rõ nét & Tinh gọn'] },
  off: { mode: 'off', words: ['Không hiện phụ đề'] },
};

function CaptionPreviewThumb({ id }) {
  const meta = CAPTION_PREVIEW_META[id] || CAPTION_PREVIEW_META.classic;
  return (
    <div className={`pd-cap-preview is-${id}`} aria-hidden="true">
      {meta.mode === 'outline' ? (
        <span className="pd-cap-line-outline">
          {meta.words.map((w, i) => (
            <span key={w} className={i === meta.hiIndex ? 'is-hi' : ''}>{w}</span>
          ))}
        </span>
      ) : meta.mode === 'hormozi' ? (
        <span className="pd-cap-line-hormozi">
          {meta.words.map((w, i) => (
            <span key={w} className={i === meta.hiIndex ? 'is-hi' : ''}>{w}</span>
          ))}
        </span>
      ) : meta.mode === 'cinema' ? (
        <span className="pd-cap-line-cinema">{meta.words[0]}</span>
      ) : meta.mode === 'tag' ? (
        <span className="pd-cap-line-tag">{meta.words[0]}</span>
      ) : meta.mode === 'off' ? (
        <span className="pd-cap-line-off">
          <IconCaptions size={13} off />
          <span>{meta.words[0]}</span>
        </span>
      ) : (
        <span className="pd-cap-line-classic">
          {meta.words[0]} <mark>{meta.words[1]}</mark>
        </span>
      )}
    </div>
  );
}

export function CaptionsMenuTrigger({
  captionStyleVal,
  effectiveCaptionsOn,
  styles,
  isNoTts,
  busy,
  onSelectCaptionStyle,
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const activeStyle = captionStyleVal ? styles.find(cs => cs.id === captionStyleVal) : null;
  const label = !effectiveCaptionsOn
    ? tx('Phụ đề: Tắt', 'Captions: Off')
    : (activeStyle ? activeStyle.shortLabel : tx('Phụ đề', 'Captions'));
  const isCustom = effectiveCaptionsOn && Boolean(captionStyleVal);

  const pick = val => {
    onSelectCaptionStyle(val);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        id="top-cfg-captions-style"
        type="button"
        disabled={busy || isNoTts}
        className={`pd-menu-pill${open ? ' is-open' : ''}${isCustom ? ' is-custom' : ''}${!effectiveCaptionsOn ? ' is-off' : ''}${isNoTts ? ' is-locked' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Kiểu phụ đề: ${!effectiveCaptionsOn ? 'Tắt' : (activeStyle?.label || 'Tự động')}`}
        title={isNoTts
          ? 'Video không có giọng đọc nên không hiển thị phụ đề'
          : 'Chọn kiểu hiển thị phụ đề trên video (có thể đổi ngay cả sau khi dựng xong)'}
        onClick={() => {
          if (busy || isNoTts) return;
          setOpen(v => !v);
        }}
      >
        <span className="pd-menu-pill-icon"><IconCaptions size={13} off={!effectiveCaptionsOn} /></span>
        <span className="pd-menu-pill-text">{label}</span>
        <span className="pd-menu-pill-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        width={436}
        ariaLabel="Kiểu phụ đề video"
        className="is-captions-popover"
      >
        <div className="pd-vpop-head">
          <div className="pd-vpop-title-group">
            <span className="pd-vpop-title">{tx('Kiểu phụ đề', 'Caption Style')}</span>
            <div className="pd-vpop-quick-pills">
              <button
                type="button"
                className={`pd-vpop-mini-pill${captionStyleVal === '' ? ' is-selected' : ''}`}
                onClick={() => pick('')}
              >
                {tx('Tự động', 'Auto')}
              </button>
              <button
                type="button"
                className={`pd-vpop-mini-pill is-off-opt${captionStyleVal === 'off' ? ' is-selected' : ''}`}
                onClick={() => pick('off')}
              >
                {tx('Tắt phụ đề', 'Captions Off')}
              </button>
            </div>
          </div>
          <button type="button" className="pd-vpop-close" aria-label={tx('Đóng', 'Close')} onClick={() => setOpen(false)}>
            <IconClose size={13} />
          </button>
        </div>

        <div className="pd-vpop-body pd-cap-grid">
          {styles.map(cs => {
            const active = cs.id === 'off' ? !effectiveCaptionsOn : captionStyleVal === cs.id;
            return (
              <button
                key={cs.id}
                type="button"
                data-cfg-caption={cs.id}
                className={`pd-cap-card${cs.id === 'off' ? ' is-off-card' : ''}${active ? ' is-selected' : ''}`}
                onClick={() => pick(cs.id)}
              >
                <CaptionPreviewThumb id={cs.id} />
                <div className="pd-cap-meta">
                  <div className="pd-cap-title-row">
                    <strong>{cs.shortLabel}</strong>
                    {active ? <span className="pd-row-check"><IconCheck size={12} /></span> : null}
                  </div>
                  <span>{cs.description}</span>
                </div>
              </button>
            );
          })}
        </div>
      </AnchoredPopover>
    </>
  );
}

export function GenreMenuTrigger({
  genreVal,
  genres,
  locked,
  busy,
  onSelectGenre,
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const activeGenre = genreVal ? genres.find(g => g.id === genreVal) : null;
  const label = activeGenre ? activeGenre.shortLabel : tx('Kịch bản', 'Script');

  const pick = id => {
    if (locked) return;
    onSelectGenre(id);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        id="top-cfg-genre"
        type="button"
        className={`pd-menu-pill${open ? ' is-open' : ''}${genreVal ? ' is-custom' : ''}${locked ? ' is-locked' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Cấu trúc kịch bản: ${activeGenre?.label || 'Tự động'}`}
        title={locked
          ? `Thể loại kịch bản (${activeGenre?.shortLabel || 'Tự động'}) đã chốt theo dự án`
          : 'Chọn cấu trúc kịch bản & nhịp kể cho AI'}
        onClick={() => {
          if (busy) return;
          setOpen(v => !v);
        }}
      >
        <span className="pd-menu-pill-icon"><IconFileText size={13} /></span>
        <span className="pd-menu-pill-text">{label}</span>
        {locked ? (
          <span className="pd-menu-pill-lock" aria-hidden="true"><IconLock size={11} /></span>
        ) : (
          <span className="pd-menu-pill-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
        )}
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        width={388}
        ariaLabel="Chọn cấu trúc kịch bản"
        className="is-list-popover"
      >
        <div className="pd-vpop-head">
          <span className="pd-vpop-title">{tx('Cấu trúc kịch bản', 'Script Structure')}</span>
          <div className="pd-vpop-head-right">
            {locked ? <span className="pd-vpop-hint-tag">{tx('Đã chốt dự án', 'Locked')}</span> : null}
            <button type="button" className="pd-vpop-close" aria-label={tx('Đóng', 'Close')} onClick={() => setOpen(false)}>
              <IconClose size={13} />
            </button>
          </div>
        </div>

        <div className="pd-vpop-scroll">
          <button
            type="button"
            disabled={locked}
            className={`pd-vpop-row is-featured${genreVal === '' ? ' is-selected' : ''}`}
            onClick={() => pick('')}
          >
            <div className="pd-vpop-row-icon"><IconSpark size={14} /></div>
            <div className="pd-vpop-row-copy">
              <div className="pd-vpop-row-title">
                <strong>{tx('Tự động chọn theo chủ đề', 'Auto-pick by topic')}</strong>
                <span className="pd-vpop-rec-badge">{tx('Khuyên dùng', 'Recommended')}</span>
              </div>
              <span>{tx('AI phân tích chủ đề & độ dài để chọn cấu trúc cuốn nhất.', 'AI analyzes your topic and duration to pick the best narrative arc.')}</span>
            </div>
            {genreVal === '' ? <span className="pd-row-check"><IconCheck size={13} /></span> : null}
          </button>

          <div className="pd-vpop-divider" />

          {genres.map(g => {
            const active = genreVal === g.id;
            return (
              <button
                key={g.id}
                type="button"
                data-cfg-genre={g.id}
                disabled={locked}
                className={`pd-vpop-row${active ? ' is-selected' : ''}`}
                onClick={() => pick(g.id)}
              >
                <div className="pd-vpop-row-copy">
                  <div className="pd-vpop-row-title">
                    <strong>{g.label}</strong>
                  </div>
                  <span>{g.description}</span>
                </div>
                {active ? <span className="pd-row-check"><IconCheck size={13} /></span> : null}
              </button>
            );
          })}
        </div>
      </AnchoredPopover>
    </>
  );
}

const GROUP_SHORT_TITLE = {
  world_action: '1 · Diễn hoạt vật thể',
  editorial_slide: '2 · Đồ họa chữ & Slide',
};

const GROUP_SHORT_SUB = {
  world_action: 'Nhân vật & vật thể khớp lời, không chữ slide',
  editorial_slide: 'Chữ lớn, thuyết trình, hồ sơ & biểu đồ',
};

const ENGINE_DISPLAY = {
  three: 'Three.js',
  svg: 'SVG',
  canvas2d: 'Canvas 2D',
  html: 'HTML UI',
  d3: 'D3.js',
  lottie: 'Lottie',
  shader: 'Shader',
  typegpu: 'WebGPU',
};

function parseStyleItemMeta(item) {
  const rawHint = String(item?.hint || '').trim();
  const engMatch = rawHint.match(/engine\s*ưu tiên\s*:\s*([^),]+)/i);
  const engineLabel = engMatch
    ? engMatch[1]
      .split(/\s*\+\s*/)
      .slice(0, 2)
      .map(tok => ENGINE_DISPLAY[tok.trim().toLowerCase()] || tok.trim().toUpperCase())
      .join(' + ')
    : '';
  const cleaned = rawHint
    .replace(/\(\s*style_guides:[^)]*\)/gi, '')
    .replace(/\(\s*visualPresentation:[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/^[,.\s]+/, '')
    .trim();
  const summary = item?.summary
    ? String(item.summary).trim()
    : (cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '');
  return { engineLabel, summary };
}

function groupKeyOf(group, idx) {
  return group?.presentationMode || group?.key || `group-${idx}`;
}

const GROUP_SHORT_TITLE_EN = {
  world_action: '1 · Visual Action & 3D',
  editorial_slide: '2 · Typography & Slides',
};

const GROUP_SHORT_SUB_EN = {
  world_action: 'Characters & 3D objects synced to speech, no slide text',
  editorial_slide: 'Bold kinetic type, dossiers, dashboards & data charts',
};

export function StyleMenuTrigger({
  styleVal,
  activeStylePreset,
  presetGroups,
  projectDesigns,
  busy,
  onSelectStyle,
}) {
  const { isEn, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);

  const defaultCategory = (() => {
    if (styleVal.startsWith('project:') && projectDesigns.length) return 'project';
    if (activeStylePreset) {
      const idx = presetGroups.findIndex(g => g.items.some(p => p.id === activeStylePreset.id));
      if (idx >= 0) return groupKeyOf(presetGroups[idx], idx);
    }
    return groupKeyOf(presetGroups[0], 0);
  })();

  const [activeCategory, setActiveCategory] = useState(defaultCategory);

  useEffect(() => {
    if (open) setActiveCategory(defaultCategory);
  }, [open, defaultCategory]);

  const activeProjectDesign = styleVal.startsWith('project:') && styleVal !== 'project:latest'
    ? projectDesigns.find(d => `project:${d.version}` === styleVal)
    : null;

  const pillLabel = activeStylePreset
    ? (activeStylePreset.shortLabel || activeStylePreset.label.replace(/\s*\([^)]*\)\s*/g, '').trim())
    : styleVal === 'project:latest'
      ? tx('Theo Project', 'Project Style')
      : activeProjectDesign
        ? `Project v${activeProjectDesign.version}`
        : tx('Phong cách', 'Style');

  const pick = val => {
    onSelectStyle(val);
    setOpen(false);
  };

  const activeStyleMeta = activeStylePreset ? parseStyleItemMeta(activeStylePreset) : null;
  const currentGroupIdx = presetGroups.findIndex((g, idx) => groupKeyOf(g, idx) === activeCategory);
  const currentGroup = currentGroupIdx >= 0 ? presetGroups[currentGroupIdx] : presetGroups[0];
  const currentGroupKey = currentGroup ? groupKeyOf(currentGroup, Math.max(0, currentGroupIdx)) : 'world_action';
  const currentGroupHas3D = Boolean(currentGroup?.items?.some(p => p.is3D));

  return (
    <>
      <button
        ref={triggerRef}
        id="top-cfg-style"
        type="button"
        className={`pd-menu-pill${open ? ' is-open' : ''}${styleVal ? ' is-custom' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Phong cách video: ${activeStylePreset ? `${activeStylePreset.shortLabel || activeStylePreset.label}${activeStylePreset.beta ? ' (Beta)' : ''}` : (styleVal ? pillLabel : 'Tự động')}`}
        title={activeStylePreset ? `Phong cách: ${activeStylePreset.shortLabel || activeStylePreset.label}${activeStylePreset.beta ? ' (Beta)' : ''}${activeStyleMeta?.summary ? ` — ${activeStyleMeta.summary}` : ''}` : 'Chọn phong cách hình ảnh & chuyển động (Nhóm Vật thể hoặc Nhóm Slide)'}
        onClick={() => {
          if (busy) return;
          setOpen(v => !v);
        }}
      >
        <span className="pd-menu-pill-icon"><IconPalette size={13} /></span>
        <span className="pd-menu-pill-text">{pillLabel}</span>
        {activeStylePreset?.beta ? <span className="pd-menu-pill-beta">Beta</span> : null}
        <span className="pd-menu-pill-caret" aria-hidden="true"><IconChevronDown size={11} /></span>
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        width={580}
        ariaLabel="Chọn phong cách hình ảnh video"
        className="is-cascade-popover"
      >
        <div className="pd-vpop-head">
          <span className="pd-vpop-title">{tx('Phong cách hình ảnh & Chuyển động', 'Visual & Motion Style')}</span>
          <button type="button" className="pd-vpop-close" aria-label={tx('Đóng', 'Close')} onClick={() => setOpen(false)}>
            <IconClose size={13} />
          </button>
        </div>

        <div className="pd-cascade-layout">
          <div className="pd-cascade-nav" role="tablist" aria-label={tx('Nhóm phong cách', 'Style categories')}>
            <button
              type="button"
              className={`pd-cascade-cat is-auto${styleVal === '' ? ' is-chosen' : ''}`}
              onClick={() => pick('')}
            >
              <div className="pd-cascade-cat-main">
                <strong>{tx('Tự động (AI chọn)', 'Auto (AI picks)')}</strong>
                <span>{tx('Khớp chủ đề thông minh', 'Smart match for your topic')}</span>
              </div>
              {styleVal === '' ? <span className="pd-row-check"><IconCheck size={12} /></span> : null}
            </button>

            <div className="pd-vpop-divider" />

            {presetGroups.map((group, idx) => {
              const gKey = groupKeyOf(group, idx);
              const viewing = activeCategory === gKey;
              const containsActive = activeStylePreset && group.items.some(p => p.id === activeStylePreset.id);
              return (
                <button
                  key={gKey}
                  type="button"
                  role="tab"
                  aria-selected={viewing}
                  className={`pd-cascade-cat${viewing ? ' is-viewing' : ''}${containsActive ? ' is-chosen' : ''}`}
                  onMouseEnter={() => setActiveCategory(gKey)}
                  onClick={() => setActiveCategory(gKey)}
                >
                  <div className="pd-cascade-cat-main">
                    <strong>{(isEn ? GROUP_SHORT_TITLE_EN[gKey] : GROUP_SHORT_TITLE[gKey]) || group.group}</strong>
                    <span>{(isEn ? GROUP_SHORT_SUB_EN[gKey] : GROUP_SHORT_SUB[gKey]) || `${group.items.length} ${tx('phong cách', 'styles')}`}</span>
                  </div>
                  <span className="pd-cascade-cat-right">
                    <span className="pd-cascade-count num">{group.items.length}</span>
                    <IconChevronRight size={13} />
                  </span>
                </button>
              );
            })}

            {projectDesigns.length ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === 'project'}
                className={`pd-cascade-cat${activeCategory === 'project' ? ' is-viewing' : ''}${styleVal.startsWith('project:') ? ' is-chosen' : ''}`}
                onMouseEnter={() => setActiveCategory('project')}
                onClick={() => setActiveCategory('project')}
              >
                <div className="pd-cascade-cat-main">
                  <strong>Thiết kế của Project</strong>
                  <span>Dùng lại hệ thống của dự án</span>
                </div>
                <span className="pd-cascade-cat-right">
                  <span className="pd-cascade-count num">{projectDesigns.length}</span>
                  <IconChevronRight size={13} />
                </span>
              </button>
            ) : null}
          </div>

          <div className="pd-cascade-panel">
            {activeCategory === 'project' && projectDesigns.length ? (
              <>
                <div className="pd-cascade-panel-head">
                  <strong>Thiết kế của Project</strong>
                  <span>Giữ đồng nhất màu sắc, font chữ và nhân vật của dự án</span>
                </div>
                <div className="pd-cascade-items">
                  <button
                    type="button"
                    className={`pd-vpop-row${styleVal === 'project:latest' ? ' is-selected' : ''}`}
                    onClick={() => pick('project:latest')}
                  >
                    <div className="pd-vpop-row-copy">
                      <div className="pd-vpop-row-title"><strong>Theo Project (mới nhất)</strong></div>
                      <span>Áp dụng phiên bản thiết kế mới nhất đã chốt.</span>
                    </div>
                    {styleVal === 'project:latest' ? <span className="pd-row-check"><IconCheck size={13} /></span> : null}
                  </button>
                  {projectDesigns.map(d => {
                    const val = `project:${d.version}`;
                    const active = styleVal === val;
                    return (
                      <button
                        key={d.version}
                        type="button"
                        className={`pd-vpop-row${active ? ' is-selected' : ''}`}
                        onClick={() => pick(val)}
                      >
                        <div className="pd-vpop-row-copy">
                          <div className="pd-vpop-row-title">
                            <strong>Project v{d.version}{d.title ? ` · ${d.title}` : ''}</strong>
                          </div>
                          <span>Khôi phục đúng bản thiết kế v{d.version}.</span>
                        </div>
                        {active ? <span className="pd-row-check"><IconCheck size={13} /></span> : null}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : currentGroup ? (
              <>
                <div className="pd-cascade-panel-head">
                  <strong>{currentGroup.group}</strong>
                  <span>{GROUP_SHORT_SUB[currentGroupKey] || `${currentGroup.items.length} phong cách`}</span>
                </div>
                <div className="pd-cascade-items">
                  {currentGroup.items.map(p => {
                    const val = `preset:${p.id}`;
                    const active = styleVal === val;
                    const { engineLabel, summary } = parseStyleItemMeta(p);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-cfg-style={p.id}
                        className={`pd-vpop-row is-style-item${active ? ' is-selected' : ''}`}
                        onClick={() => pick(val)}
                      >
                        <div className="pd-vpop-row-copy">
                          <div className="pd-vpop-row-title">
                            <strong>{p.shortLabel || p.label}</strong>
                            {p.beta ? <span className="pd-vpop-beta-tag">Beta</span> : null}
                            {engineLabel ? <span className="pd-vpop-engine-tag">{engineLabel}</span> : null}
                          </div>
                          {summary ? <span className="pd-vpop-style-desc">{summary}</span> : null}
                        </div>
                        {active ? <span className="pd-row-check"><IconCheck size={13} /></span> : null}
                      </button>
                    );
                  })}
                </div>
                {currentGroupHas3D ? (
                  <div className="pd-cascade-note" role="note">
                    <IconAlertTriangle size={12} />
                    <span>{tx('Các phong cách 3D đang ở bản Beta và xử lý lâu hơn video 2D thông thường.', '3D styles are in Beta and take longer to build than standard 2D videos.')}</span>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </AnchoredPopover>
    </>
  );
}
