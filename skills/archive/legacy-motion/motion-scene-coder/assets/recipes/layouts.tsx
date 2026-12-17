import React from 'react';
import type {Tokens, Variant} from './tokens';
import {SceneShell} from './SceneShell';
import {KineticTitle} from './KineticTitle';
import {GlassCard} from './GlassCard';
import {CounterStat} from './CounterStat';
import {BarChart} from './BarChart';
import {Timeline} from './Timeline';
import {CodeCard} from './CodeCard';
import {SplitCompare} from './SplitCompare';
import {ChatDemo} from './ChatDemo';
import {ImageSpotlight} from './ImageSpotlight';
import {CtaEnd} from './CtaEnd';

/** Một cảnh trong script.json (rút gọn các trường dùng ở đây). */
export type SceneData = {
  id: string; layout: string; role?: string; bg_variant?: Variant; narration?: string;
  on_screen?: Record<string, string | undefined>;
  items?: Array<Record<string, any>>;    // eslint-disable-line @typescript-eslint/no-explicit-any
  lines?: string[]; image?: string;
};
export type LayoutProps = {scene: SceneData; tokens: Tokens; durationInFrames: number; reveals: number[]};   // reveals = khung (từ đầu cảnh) mỗi item xuất hiện
export type LayoutComponent = React.FC<LayoutProps>;

const shell = (p: LayoutProps, children: React.ReactNode) => <SceneShell tokens={p.tokens} variant={p.scene.bg_variant ?? 'base'} durationInFrames={p.durationInFrames}>{children}</SceneShell>;
const r = (p: LayoutProps, i: number, fallback = 12 + i * 10) => p.reveals[i] ?? fallback;
const v = (p: LayoutProps): Variant => p.scene.bg_variant ?? 'base';
const stack = (gap = 28): React.CSSProperties => ({display: 'flex', flexDirection: 'column', gap, width: '100%'});

export const HookTitle: LayoutComponent = (p) => shell(p, <KineticTitle text={p.scene.on_screen?.headline ?? ''} sub={p.scene.on_screen?.sub} tokens={p.tokens} variant={v(p)} delay={4} />);
export const HookQuestion: LayoutComponent = HookTitle;
export const BigStat: LayoutComponent = (p) => { const it = p.scene.items?.[0] ?? {}; return shell(p, <CounterStat tokens={p.tokens} variant={v(p)} value={Number(it.value ?? 0)} prefix={it.prefix} suffix={it.suffix} label={it.label} decimals={it.decimals} delay={r(p, 0, 8)} />); };
export const StatRow: LayoutComponent = (p) => shell(p, <div style={{...stack(56), alignItems: 'center'}}>{(p.scene.items ?? []).map((it, i) =>
  <CounterStat key={i} tokens={p.tokens} variant={v(p)} value={Number(it.value ?? 0)} prefix={it.prefix} suffix={it.suffix} label={it.label} decimals={it.decimals} delay={r(p, i)} size={130} color={[p.tokens.accent, p.tokens.accent2, p.tokens.accent3][i % 3]} />)}</div>);
export const BarChartLayout: LayoutComponent = (p) => shell(p, <BarChart tokens={p.tokens} variant={v(p)} items={(p.scene.items ?? []).map((i) => ({label: String(i.label), value: Number(i.value)}))} unit={p.scene.on_screen?.unit} delay={r(p, 0, 10)} />);
export const BeforeAfter: LayoutComponent = (p) => { const [b, a] = p.scene.items ?? []; return shell(p, <SplitCompare tokens={p.tokens} before={{label: b?.label ?? 'Trước', text: b?.text ?? ''}} after={{label: a?.label ?? 'Sau', text: a?.text ?? ''}} delay={r(p, 0, 8)} />); };
const steps = (orientation: 'row' | 'column'): LayoutComponent => (p) => shell(p, <div style={stack(40)}>
  {p.scene.on_screen?.title && <div style={{fontFamily: p.tokens.fontHeading, fontWeight: p.tokens.headingWeight, fontSize: 64, color: p.tokens.text[v(p)]}}>{p.scene.on_screen.title}</div>}
  <Timeline tokens={p.tokens} variant={v(p)} orientation={orientation} delay={r(p, 0, 10)} stepFrames={p.reveals.length > 1 ? Math.max(6, p.reveals[1] - p.reveals[0]) : undefined}
    items={(p.scene.items ?? []).map((i) => ({title: String(i.title ?? i.label ?? ''), desc: i.desc, time: i.time}))} /></div>);
export const StepsChecklist = steps('column');
export const TimelineRoadmap = steps('row');
export const FeatureCards: LayoutComponent = (p) => shell(p, <div style={stack(32)}>{(p.scene.items ?? []).map((it, i) => <GlassCard key={i} tokens={p.tokens} title={String(it.title ?? it.label ?? '')} desc={it.desc} icon={it.icon} delay={r(p, i)} />)}</div>);
export const IconGrid: LayoutComponent = (p) => shell(p, <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 28, width: '100%'}}>{(p.scene.items ?? []).map((it, i) => <GlassCard key={i} tokens={p.tokens} title={String(it.title ?? it.label ?? '')} icon={it.icon} delay={r(p, i)} />)}</div>);
export const QuoteCard: LayoutComponent = (p) => shell(p, <GlassCard tokens={p.tokens} quote title={p.scene.on_screen?.quote ?? ''} desc={p.scene.on_screen?.author} delay={8} />);
export const CodeCardLayout: LayoutComponent = (p) => shell(p, <CodeCard tokens={p.tokens} lines={p.scene.lines ?? []} title={p.scene.on_screen?.title} delay={10} />);
export const ChatDemoLayout: LayoutComponent = (p) => shell(p, <ChatDemo tokens={p.tokens} items={(p.scene.items ?? []).map((i) => ({from: i.from === 'user' ? 'user' : 'ai', text: String(i.text ?? '')}))} delay={r(p, 0, 8)} gapFrames={p.reveals.length > 1 ? Math.max(12, p.reveals[1] - p.reveals[0]) : 40} />);
export const ImageSpotlightLayout: LayoutComponent = (p) => <ImageSpotlight tokens={p.tokens} src={p.scene.image ?? ''} caption={p.scene.on_screen?.caption} durationInFrames={p.durationInFrames} />;
export const CtaEndLayout: LayoutComponent = (p) => shell(p, <CtaEnd tokens={p.tokens} variant={v(p)} headline={p.scene.on_screen?.headline ?? ''} button={p.scene.on_screen?.button} url={p.scene.on_screen?.url} delay={4} />);

/** Bản đồ id layout (khớp assets/layouts.json của skill motion-visual-director) → component. Đổi/ thêm ở ĐÂY khi repo có layout riêng. */
export const LAYOUTS: Record<string, LayoutComponent> = {
  hook_title: HookTitle, hook_question: HookQuestion, big_stat: BigStat, stat_row: StatRow, bar_chart: BarChartLayout, before_after: BeforeAfter,
  steps_checklist: StepsChecklist, timeline_roadmap: TimelineRoadmap, feature_cards: FeatureCards, icon_grid: IconGrid, quote_card: QuoteCard,
  code_card: CodeCardLayout, chat_demo: ChatDemoLayout, image_spotlight: ImageSpotlightLayout, cta_end: CtaEndLayout,
};
