/**
 * Design tokens cho 7 "ngôn ngữ thiết kế". Chỉ dùng font ĐÃ KIỂM TRA có bộ ký tự tiếng Việt trong @remotion/google-fonts
 * (BeVietnamPro, SpaceGrotesk, PlayfairDisplay, Baloo2, Nunito, PlusJakartaSans, Inter, Anton, JetBrainsMono).
 * Đây là điểm khởi đầu: chỉnh màu/bo góc theo thương hiệu, nhưng giữ nguyên cấu trúc để mọi recipe dùng chung.
 */
import {loadFont as beVietnam} from '@remotion/google-fonts/BeVietnamPro';
import {loadFont as spaceGrotesk} from '@remotion/google-fonts/SpaceGrotesk';
import {loadFont as playfair} from '@remotion/google-fonts/PlayfairDisplay';
import {loadFont as baloo} from '@remotion/google-fonts/Baloo2';
import {loadFont as nunito} from '@remotion/google-fonts/Nunito';
import {loadFont as jakarta} from '@remotion/google-fonts/PlusJakartaSans';
import {loadFont as inter} from '@remotion/google-fonts/Inter';
import {loadFont as anton} from '@remotion/google-fonts/Anton';
import {loadFont as jetbrains} from '@remotion/google-fonts/JetBrainsMono';

export type DesignLanguage = 'neubrutalism' | 'glass-dark' | 'web3' | 'luxury' | 'playful' | 'corporate' | 'sale';
export type Variant = 'base' | 'alt' | 'accent';
export type BackgroundStyle = 'flat' | 'aurora' | 'grid' | 'stripes';

export type Tokens = {
  name: DesignLanguage;
  bg: Record<Variant, string>;          // nền cho từng bg_variant của scene
  text: Record<Variant, string>;        // màu chữ tương ứng (đảm bảo tương phản)
  muted: string;
  surface: string;                      // nền thẻ
  surfaceBorder: string;                // viền thẻ (CSS)
  accent: string; accent2: string; accent3: string;
  radius: number; shadow: string; blur: number;
  fontHeading: string; fontBody: string; fontMono: string;
  headingWeight: number; bodyWeight: number;
  spring: {damping: number; stiffness: number; mass: number};
  stagger: number;                      // số khung giữa hai phần tử nối tiếp
  background: BackgroundStyle;
};

const SUB = ['vietnamese', 'latin', 'latin-ext'] as const;
const load = (fn: (s?: 'normal', o?: {weights?: string[]; subsets?: string[]}) => {fontFamily: string}, weights: string[]) =>
  fn('normal', {weights, subsets: [...SUB]}).fontFamily;

/** Gọi MỘT LẦN ở module scope của composition (ví dụ đầu file Video.tsx): tải font cho design language đã chọn. */
export const loadTokenFonts = (lang: DesignLanguage): Pick<Tokens, 'fontHeading' | 'fontBody' | 'fontMono'> => {
  const mono = load(jetbrains as never, ['500']);
  switch (lang) {
    case 'neubrutalism': return {fontHeading: load(spaceGrotesk as never, ['700']), fontBody: load(beVietnam as never, ['500', '700']), fontMono: mono};
    case 'glass-dark':   return {fontHeading: load(beVietnam as never, ['800']), fontBody: load(beVietnam as never, ['400', '500']), fontMono: mono};
    case 'web3':         return {fontHeading: load(spaceGrotesk as never, ['700']), fontBody: load(beVietnam as never, ['400', '500']), fontMono: mono};
    case 'luxury':       return {fontHeading: load(playfair as never, ['700']), fontBody: load(beVietnam as never, ['300', '400']), fontMono: mono};
    case 'playful':      return {fontHeading: load(baloo as never, ['800']), fontBody: load(nunito as never, ['600', '800']), fontMono: mono};
    case 'corporate':    return {fontHeading: load(jakarta as never, ['700', '800']), fontBody: load(inter as never, ['400', '500']), fontMono: mono};
    case 'sale':         return {fontHeading: load(anton as never, ['400']), fontBody: load(beVietnam as never, ['700']), fontMono: mono};
  }
};

const f = {fontHeading: 'sans-serif', fontBody: 'sans-serif', fontMono: 'monospace'};   // được ghi đè bởi loadTokenFonts

export const TOKENS: Record<DesignLanguage, Tokens> = {
  neubrutalism: {name: 'neubrutalism', ...f,
    bg: {base: '#FFF4D6', alt: '#FFFFFF', accent: '#FFD93D'}, text: {base: '#111111', alt: '#111111', accent: '#111111'}, muted: '#444444',
    surface: '#FFFFFF', surfaceBorder: '4px solid #111111', accent: '#FF5C5C', accent2: '#4D96FF', accent3: '#2EC4B6',
    radius: 14, shadow: '8px 8px 0 #111111', blur: 0, headingWeight: 700, bodyWeight: 700,
    spring: {damping: 11, stiffness: 220, mass: 0.8}, stagger: 4, background: 'flat'},
  'glass-dark': {name: 'glass-dark', ...f,
    bg: {base: '#0A0F1F', alt: '#10172E', accent: '#0E2B4A'}, text: {base: '#F5F7FF', alt: '#F5F7FF', accent: '#F5F7FF'}, muted: 'rgba(245,247,255,0.65)',
    surface: 'rgba(255,255,255,0.07)', surfaceBorder: '1px solid rgba(255,255,255,0.16)', accent: '#22D3EE', accent2: '#A78BFA', accent3: '#F472B6',
    radius: 28, shadow: '0 24px 60px rgba(0,0,0,0.45)', blur: 24, headingWeight: 800, bodyWeight: 500,
    spring: {damping: 16, stiffness: 120, mass: 1}, stagger: 6, background: 'aurora'},
  web3: {name: 'web3', ...f,
    bg: {base: '#07030F', alt: '#0D0720', accent: '#1B0B3D'}, text: {base: '#F4F0FF', alt: '#F4F0FF', accent: '#F4F0FF'}, muted: 'rgba(244,240,255,0.6)',
    surface: 'rgba(139,92,246,0.10)', surfaceBorder: '1px solid rgba(139,92,246,0.55)', accent: '#8B5CF6', accent2: '#3B82F6', accent3: '#34D399',
    radius: 20, shadow: '0 0 48px rgba(139,92,246,0.45)', blur: 16, headingWeight: 700, bodyWeight: 500,
    spring: {damping: 14, stiffness: 150, mass: 0.9}, stagger: 5, background: 'grid'},
  luxury: {name: 'luxury', ...f,
    bg: {base: '#0B0B0B', alt: '#151210', accent: '#1C1710'}, text: {base: '#F3EBDD', alt: '#F3EBDD', accent: '#F3EBDD'}, muted: 'rgba(243,235,221,0.6)',
    surface: 'rgba(201,162,75,0.06)', surfaceBorder: '1px solid rgba(201,162,75,0.5)', accent: '#C9A24B', accent2: '#E6C97A', accent3: '#8C6B2F',
    radius: 4, shadow: '0 30px 80px rgba(0,0,0,0.6)', blur: 0, headingWeight: 700, bodyWeight: 300,
    spring: {damping: 30, stiffness: 80, mass: 1.2}, stagger: 9, background: 'flat'},
  playful: {name: 'playful', ...f,
    bg: {base: '#FFF1F5', alt: '#FFFBE8', accent: '#7B61FF'}, text: {base: '#2B1B3D', alt: '#2B1B3D', accent: '#FFFFFF'}, muted: '#6B5A7B',
    surface: '#FFFFFF', surfaceBorder: '3px solid #2B1B3D', accent: '#FF6B9D', accent2: '#FFD23F', accent3: '#2EC4B6',
    radius: 32, shadow: '0 10px 0 rgba(43,27,61,0.9)', blur: 0, headingWeight: 800, bodyWeight: 800,
    spring: {damping: 8, stiffness: 180, mass: 0.7}, stagger: 4, background: 'flat'},
  corporate: {name: 'corporate', ...f,
    bg: {base: '#F7F9FC', alt: '#FFFFFF', accent: '#0B3B8C'}, text: {base: '#0F172A', alt: '#0F172A', accent: '#FFFFFF'}, muted: '#475569',
    surface: '#FFFFFF', surfaceBorder: '1px solid #E2E8F0', accent: '#2563EB', accent2: '#0EA5E9', accent3: '#16A34A',
    radius: 16, shadow: '0 12px 32px rgba(15,23,42,0.10)', blur: 0, headingWeight: 800, bodyWeight: 500,
    spring: {damping: 22, stiffness: 120, mass: 1}, stagger: 6, background: 'flat'},
  sale: {name: 'sale', ...f,
    bg: {base: '#E10600', alt: '#111111', accent: '#FFE600'}, text: {base: '#FFFFFF', alt: '#FFFFFF', accent: '#111111'}, muted: 'rgba(255,255,255,0.8)',
    surface: '#FFFFFF', surfaceBorder: '4px solid #111111', accent: '#FFE600', accent2: '#FFFFFF', accent3: '#111111',
    radius: 12, shadow: '6px 6px 0 #111111', blur: 0, headingWeight: 400, bodyWeight: 700,
    spring: {damping: 9, stiffness: 260, mass: 0.7}, stagger: 3, background: 'stripes'},
};

/** Tokens đã gắn font thật. Dùng: const T = withFonts('glass-dark') ở module scope. */
export const withFonts = (lang: DesignLanguage): Tokens => ({...TOKENS[lang], ...loadTokenFonts(lang)});
