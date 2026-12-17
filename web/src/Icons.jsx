/* Consistent 1.75px stroke SVG icons + Delyai Studio brand mark (no emoji/unicode glyphs). */
import { useState } from 'react';
import icon64Url from './brand/delyai-icon-64.png';
import icon256Url from './brand/delyai-icon-256.png';
import logoDarkUrl from './brand/delyai-logo-dark.png';

export function DelyaiMark({ size = 32, className = '' }) {
  const [fallback, setFallback] = useState(false);
  if (!fallback) {
    const src = size > 48 ? icon256Url : icon64Url;
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        className={className}
        onError={() => setFallback(true)}
        style={{ width: size, height: size, display: 'block', flexShrink: 0, objectFit: 'contain' }}
      />
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="delyai-ribbon-a" x1="6" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E9D5FF" />
          <stop offset="48%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="8" fill="#140644" stroke="#6D28D9" strokeWidth="1.2" />
      <path d="M12.2 10.2c0-1.5 1.6-2.4 2.9-1.6l11.6 7c1.2.7 1.2 2.5 0 3.2l-11.6 7c-1.3.8-2.9-.1-2.9-1.6V10.2Z" stroke="url(#delyai-ribbon-a)" strokeWidth="4.2" strokeLinejoin="round" />
    </svg>
  );
}

export function DelyaiLogo({ height = 28, className = '' }) {
  const [fallback, setFallback] = useState(false);
  if (!fallback) {
    return (
      <img
        src={logoDarkUrl}
        alt="DelyAI"
        height={height}
        className={className}
        onError={() => setFallback(true)}
        style={{ height, width: 'auto', display: 'block', flexShrink: 0, objectFit: 'contain' }}
      />
    );
  }
  return (
    <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height, fontWeight: 700, fontSize: Math.round(height * 0.68), letterSpacing: '-0.02em', lineHeight: 1 }}>
      <DelyaiMark size={height} />
      <span style={{ color: '#F5F2EB' }}>Dely<span style={{ color: '#9B51FF' }}>AI</span></span>
    </span>
  );
}

const p = (size = 16) => ({
  width: size,
  height: size,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
});

export const IconStudio = ({ size = 16 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4" width="15" height="12" rx="2.5" />
    <path d="M2.5 8h15M7 4l-1.5 4M12 4l-1.5 4" />
  </svg>
);

export const IconFolder = ({ size = 16 }) => (
  <svg {...p(size)}>
    <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h4l1.6 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
  </svg>
);

export const IconTemplate = ({ size = 16 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="3" width="15" height="14" rx="2" />
    <path d="M2.5 8h15M8.5 8v9" />
  </svg>
);

export const IconDesign = ({ size = 16 }) => (
  <svg {...p(size)}>
    <path d="M10 2.5l1.9 4.6 4.6 1.9-4.6 1.9L10 15.5l-1.9-4.6L3.5 9l4.6-1.9L10 2.5Z" />
    <path d="M15.5 14l.8 1.8 1.7.7-1.7.7-.8 1.8-.8-1.8-1.7-.7 1.7-.7.8-1.8Z" />
  </svg>
);

export const IconLibrary = ({ size = 16 }) => (
  <svg {...p(size)}>
    <rect x="3" y="3.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="3.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="3" y="11" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="11" width="5.5" height="5.5" rx="1.2" />
  </svg>
);

export const IconSearch = ({ size = 15 }) => (
  <svg {...p(size)}>
    <circle cx="8.8" cy="8.8" r="5.3" />
    <path d="m12.8 12.8 4.2 4.2" />
  </svg>
);

export const IconPlus = ({ size = 16 }) => (
  <svg {...p(size)}>
    <path d="M10 4.5v11M4.5 10h11" />
  </svg>
);

export const IconFilter = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M3 5h14M5.5 10h9M8 15h4" />
  </svg>
);

export const IconMore = ({ size = 15 }) => (
  <svg {...p(size)}>
    <circle cx="5" cy="10" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="15" cy="10" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconEdit = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M13.8 3.6a1.7 1.7 0 0 1 2.4 2.4L7 15.2l-3.5.9.9-3.5 9.4-9Z" />
  </svg>
);

export const IconCloudCheck = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M6 14.5h8.2a3.3 3.3 0 0 0 .4-6.58A4.6 4.6 0 0 0 5.7 6.8 3.4 3.4 0 0 0 6 14.5Z" />
    <path d="m8.2 10.7 1.3 1.3 2.5-2.6" />
  </svg>
);

export const IconDownload = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M10 3.5v9M6.5 9.5 10 13l3.5-3.5M4 16h12" />
  </svg>
);

export const IconChevronDown = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="m5.5 7.5 4.5 4.5 4.5-4.5" />
  </svg>
);

export const IconChevronLeft = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="m12.5 4.5-5.5 5.5 5.5 5.5" />
  </svg>
);

export const IconChevronRight = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="m7.5 4.5 5.5 5.5-5.5 5.5" />
  </svg>
);

export const IconPlay = ({ size = 15, filled = false }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.65" strokeLinejoin="round" aria-hidden="true">
    <path d="M6.5 4.5 15.5 10l-9 5.5V4.5Z" />
  </svg>
);

export const IconPause = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <rect x="5.5" y="4.5" width="3.2" height="11" rx="1" />
    <rect x="11.3" y="4.5" width="3.2" height="11" rx="1" />
  </svg>
);

export const IconSkipStart = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M5.5 5v10M14.5 5.5 8 10l6.5 4.5v-9Z" />
  </svg>
);

export const IconStepBack = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M13.5 5.5 7 10l6.5 4.5v-9Z" />
  </svg>
);

export const IconStepForward = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M6.5 5.5 13 10l-6.5 4.5v-9Z" />
  </svg>
);

export const IconSkipEnd = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M14.5 5v10M5.5 5.5 12 10l-6.5 4.5v-9Z" />
  </svg>
);

export const IconVolume = ({ size = 15, muted = false }) => (
  <svg {...p(size)}>
    <path d="M3.5 8h3l4-3.5v11L6.5 12h-3V8Z" />
    {muted ? <path d="m14 7.5 3.5 5m0-5L14 12.5" /> : <path d="M13.5 7.2a4 4 0 0 1 0 5.6M15.8 5a7 7 0 0 1 0 10" />}
  </svg>
);

export const IconMaximize = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13" />
  </svg>
);

export const IconSafeArea = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="3" y="3.5" width="14" height="13" rx="2" />
    <rect x="6" y="6" width="8" height="8" rx="1" strokeDasharray="2 2" />
  </svg>
);

export const IconEye = ({ size = 13 }) => (
  <svg {...p(size)}>
    <path d="M2.5 10s2.8-4.5 7.5-4.5 7.5 4.5 7.5 4.5-2.8 4.5-7.5 4.5S2.5 10 2.5 10Z" />
    <circle cx="10" cy="10" r="1.8" />
  </svg>
);

export const IconLock = ({ size = 13 }) => (
  <svg {...p(size)}>
    <rect x="4.5" y="9" width="11" height="7.5" rx="1.6" />
    <path d="M7 9V6.8a3 3 0 0 1 6 0V9" />
  </svg>
);

export const IconUndo = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M4.5 8H12a4 4 0 1 1 0 8H9M4.5 8l3-3M4.5 8l3 3" />
  </svg>
);

export const IconRedo = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M15.5 8H8a4 4 0 1 0 0 8h3M15.5 8l-3-3M15.5 8l-3 3" />
  </svg>
);

export const IconGrid = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M7 3v14M13 3v14M3 7h14M3 13h14" />
  </svg>
);

export const IconSpark = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M10 2.5l1.6 4.4L16 8.5l-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6L10 2.5Z" />
  </svg>
);

export const IconSliders = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M4 5.5h12M4 10h12M4 14.5h12" />
    <circle cx="7.5" cy="5.5" r="1.5" fill="currentColor" />
    <circle cx="13" cy="10" r="1.5" fill="currentColor" />
    <circle cx="8.5" cy="14.5" r="1.5" fill="currentColor" />
  </svg>
);

export const IconSend = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="m17 3-7 14-2.3-5.7L2 9 17 3Z" />
  </svg>
);

export const IconCheck = ({ size = 12 }) => (
  <svg {...p(size)}>
    <path d="m4.5 10.5 3.5 3.5 7.5-8" strokeWidth="2.2" />
  </svg>
);

export const IconFileText = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M5.5 3h6l4 4v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
    <path d="M11.5 3v4h4M7.5 10.5h5M7.5 13.5h3.5" />
  </svg>
);

export const IconPalette = ({ size = 15 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7" />
    <circle cx="7.5" cy="8" r="1" fill="currentColor" stroke="none" />
    <circle cx="11.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="11.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const IconWand = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="m4 16 9.5-9.5M11.5 4.5l4 4M15.5 3.5v2M17 5h-2M5.5 4.5v2M7 6H5" />
  </svg>
);

export const IconZoomIn = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="8.8" cy="8.8" r="5.3" />
    <path d="m12.8 12.8 4.2 4.2M8.8 6.5v4.6M6.5 8.8h4.6" />
  </svg>
);

export const IconZoomOut = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="8.8" cy="8.8" r="5.3" />
    <path d="m12.8 12.8 4.2 4.2M6.5 8.8h4.6" />
  </svg>
);

export const IconMic = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="7.2" y="3" width="5.6" height="9" rx="2.8" />
    <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5M7.5 17.5h5" />
  </svg>
);

export const IconAspect = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
    <path d="M6 8v4h4" />
  </svg>
);

export const IconFilm = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4" width="15" height="12" rx="2" />
    <path d="M6.5 4v12M13.5 4v12M2.5 8h4M2.5 12h4M13.5 8h4M13.5 12h4" />
  </svg>
);

export const IconMusic = ({ size = 14, off = false }) => (
  <svg {...p(size)}>
    <path d="M8 14.5V5l8-1.5V13" />
    <circle cx="6" cy="14.5" r="2" />
    <circle cx="14" cy="13" r="2" />
    {off ? <path d="M3.5 3.5l13 13" /> : null}
  </svg>
);

export const IconCaptions = ({ size = 14, off = false }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
    <path d="M6 9.8h3.2M11.2 9.8h2.8M6 12.6h5M12.8 12.6h1.2" />
    {off ? <path d="M3.5 3.5l13 13" /> : null}
  </svg>
);

export const IconBell = ({ size = 16 }) => (
  <svg {...p(size)}>
    <path d="M15 7a5 5 0 0 0-10 0c0 5-2 6.5-2 6.5h14S15 12 15 7Z" />
    <path d="M8.5 16.5a2 2 0 0 0 3 0" />
  </svg>
);

export const IconShare = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M3.5 10v6a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-6" />
    <path d="m13.5 5.5-3.5-3.5-3.5 3.5M10 2.5v10" />
  </svg>
);

export const IconBookmark = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M5 3.5h10a1.5 1.5 0 0 1 1.5 1.5v12.5L10 14l-6.5 3.5V5A1.5 1.5 0 0 1 5 3.5Z" />
  </svg>
);

export const IconClock = ({ size = 15 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M10 6v4.5l3 1.5" />
  </svg>
);

export const IconStar = ({ size = 15 }) => (
  <svg {...p(size)}>
    <polygon points="10 2.5 12.3 7.2 17.5 7.9 13.7 11.6 14.6 16.8 10 14.4 5.4 16.8 6.3 11.6 2.5 7.9 7.7 7.2 10 2.5" />
  </svg>
);

export const IconTrash = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M3.5 5.5h13M7.5 5.5V3.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M15 5.5v10.5a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 16V5.5" />
  </svg>
);

export const IconServer = ({ size = 15 }) => (
  <svg {...p(size)}>
    <ellipse cx="10" cy="5" rx="7" ry="2.5" />
    <path d="M3 5v5c0 1.38 3.13 2.5 7 2.5s7-1.12 7-2.5V5" />
    <path d="M3 10v5c0 1.38 3.13 2.5 7 2.5s7-1.12 7-2.5v-5" />
  </svg>
);

export const IconCut = ({ size = 14 }) => (
  <svg {...p(size)} viewBox="0 0 24 24">
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <line x1="20" y1="4" x2="8.12" y2="15.88" />
    <line x1="14.47" y1="14.48" x2="20" y2="20" />
    <line x1="8.12" y1="8.12" x2="12" y2="12" />
  </svg>
);

export const IconPointer = ({ size = 14 }) => (
  <svg {...p(size)} viewBox="0 0 24 24">
    <path d="M4 3l12 9-5 1 4 7-2 1-4-7-5 4V3z" fill="currentColor" />
  </svg>
);

export const IconHand = ({ size = 14 }) => (
  <svg {...p(size)} viewBox="0 0 24 24">
    <path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V2a2 2 0 0 0-4 0v10M6 14a2 2 0 0 0-4 0v2a8 8 0 0 0 8 8h4a8 8 0 0 0 8-8v-5a2 2 0 0 0-4 0v2" />
  </svg>
);

export const IconDuplicate = ({ size = 14 }) => (
  <svg {...p(size)} viewBox="0 0 24 24">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

export const IconPaperclip = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="m15.5 8.5-6.5 6.5a4 4 0 0 1-5.6-5.6l6.8-6.8a2.6 2.6 0 0 1 3.7 3.7l-6.8 6.8a1.2 1.2 0 0 1-1.7-1.7l6.3-6.3" />
  </svg>
);

export const IconMonitor = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="3.5" width="15" height="11" rx="2" />
    <path d="M7 17.5h6M10 14.5v3" />
  </svg>
);

export const IconPhone = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="5.5" y="2.5" width="9" height="15" rx="2" />
    <path d="M9 14.5h2" />
  </svg>
);

export const IconSquare = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="3.5" y="3.5" width="13" height="13" rx="2" />
  </svg>
);

export const IconCopy = ({ size = 14 }) => (
  <svg {...p(size)}>
    <rect x="6.5" y="6.5" width="10.5" height="10.5" rx="2" />
    <path d="M4 13.5H3.5a1.5 1.5 0 0 1-1.5-1.5V3.5A1.5 1.5 0 0 1 3.5 2h8.5a1.5 1.5 0 0 1 1.5 1.5V4" />
  </svg>
);

export const IconClose = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M5 5l10 10M15 5 5 15" />
  </svg>
);

export const IconBolt = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M11 2.5 4.5 11h5l-1 6.5L15.5 9h-5l.5-6.5Z" />
  </svg>
);

export const IconShield = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M10 2.5 4 5v4.8c0 4.1 2.55 7.45 6 8.7 3.45-1.25 6-4.6 6-8.7V5l-6-2.5Z" />
    <path d="m7.5 10.2 1.8 1.8 3.4-3.5" />
  </svg>
);

export const IconInfinity = ({ size = 15 }) => (
  <svg {...p(size)}>
    <path d="M6.2 7.2a3 3 0 1 0 0 5.6c2 0 3.2-2.8 3.8-2.8s1.8 2.8 3.8 2.8a3 3 0 1 0 0-5.6c-2 0-3.2 2.8-3.8 2.8S8.2 7.2 6.2 7.2Z" />
  </svg>
);

export const IconUser = ({ size = 15 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="6.8" r="3.2" />
    <path d="M4.2 16.5c.6-2.9 2.9-4.5 5.8-4.5s5.2 1.6 5.8 4.5" />
  </svg>
);

export const IconMail = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
    <path d="m3 5.5 7 5 7-5" />
  </svg>
);

export const IconCreditCard = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
    <path d="M2.5 8.5h15M5.5 12.5h3" />
  </svg>
);

export const IconQrCode = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="3" y="3" width="5.5" height="5.5" rx="1" />
    <rect x="11.5" y="3" width="5.5" height="5.5" rx="1" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1" />
    <path d="M11.5 11.5h2.5v2.5h-2.5zM14.5 14.5H17V17h-2.5zM14.5 11.5H17M11.5 15.5V17" />
  </svg>
);

export const IconArrowRight = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M4 10h12M11.5 5.5 16 10l-4.5 4.5" />
  </svg>
);

export const IconLogOut = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M7.5 16.5H4.5A1.5 1.5 0 0 1 3 15V5a1.5 1.5 0 0 1 1.5-1.5h3M13 13.5 16.5 10 13 6.5M7.5 10h9" />
  </svg>
);

export const IconGift = ({ size = 15 }) => (
  <svg {...p(size)}>
    <rect x="3" y="7.5" width="14" height="3.5" rx="1" />
    <path d="M4.5 11v5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-5M10 7.5v9.5" />
    <path d="M10 7.5H7.2a1.8 1.8 0 1 1 1.6-2.6L10 7.5Zm0 0h2.8a1.8 1.8 0 1 0-1.6-2.6L10 7.5Z" />
  </svg>
);

export const IconRefresh = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M16 10a6 6 0 1 1-1.76-4.24" />
    <path d="M16 3.5v3.2h-3.2" />
  </svg>
);

export const IconHeadphones = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M3.5 12v-1.5a6.5 6.5 0 0 1 13 0V12" />
    <rect x="3" y="11" width="3" height="5.2" rx="1.3" />
    <rect x="14" y="11" width="3" height="5.2" rx="1.3" />
  </svg>
);

export const IconUpload = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M10 13V4M6.5 7.5 10 4l3.5 3.5" />
    <path d="M3.5 13.5V15a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-1.5" />
  </svg>
);

export const IconGoogle = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M17.64 10.2c0-.64-.06-1.25-.16-1.84H10v3.48h4.28a3.66 3.66 0 0 1-1.59 2.4v2h2.57c1.5-1.38 2.38-3.42 2.38-6.04Z" fill="#4285F4" />
    <path d="M10 18c2.15 0 3.95-.71 5.27-1.93l-2.57-2c-.71.48-1.62.76-2.7.76-2.08 0-3.84-1.4-4.47-3.29H2.87v2.06A7.99 7.99 0 0 0 10 18Z" fill="#34A853" />
    <path d="M5.53 11.54a4.8 4.8 0 0 1 0-3.08V6.4H2.87a8 8 0 0 0 0 7.2l2.66-2.06Z" fill="#FBBC05" />
    <path d="M10 5.17c1.17 0 2.22.4 3.05 1.19l2.28-2.28C13.95 2.79 12.15 2 10 2a7.99 7.99 0 0 0-7.13 4.4l2.66 2.06c.63-1.89 2.39-3.29 4.47-3.29Z" fill="#EA4335" />
  </svg>
);

export const IconArrowUp = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M10 15.5V4.5M5.5 9 10 4.5 14.5 9" />
  </svg>
);

export const IconGlobe = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M2.8 10h14.4M10 2.5a11.5 11.5 0 0 1 0 15M10 2.5a11.5 11.5 0 0 0 0 15" />
  </svg>
);

export const IconCheckCircle = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="m7 10.2 2 2 4.2-4.4" />
  </svg>
);

export const IconAlertTriangle = ({ size = 14 }) => (
  <svg {...p(size)}>
    <path d="M10 3.2 17.2 16a1 1 0 0 1-.87 1.5H3.67a1 1 0 0 1-.87-1.5L10 3.2Z" />
    <path d="M10 8v4M10 14.5h.01" />
  </svg>
);

export const IconAlertCircle = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M10 6.5v4.2M10 13.5h.01" />
  </svg>
);

export const IconInfo = ({ size = 14 }) => (
  <svg {...p(size)}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M10 9.5V14M10 6.5h.01" />
  </svg>
);




