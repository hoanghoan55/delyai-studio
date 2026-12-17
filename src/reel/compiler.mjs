import { validateReelPlan, buildFallbackReelPlan, pickInkForBg, REEL_BPM } from './schema.mjs';
import { buildProceduralSceneCode } from './codegen.mjs';
import { makeHeader } from '../timeline.mjs';
import { buildEventPlan } from '../event-plan.mjs';
import { generateThemeAudioPlan } from '../theme-audio.mjs';
import { compileAudioPlan } from '../audio-plan.mjs';
import { rhythmSummaryOf } from '../audio-rhythm.mjs';

const RHYTHMIC_BEAT_SKILLS = new Set(['wordSwap', 'shapeMorph', 'easingLines', 'bigStat']);
const PHASE_ORDER = { start: 0, mid: 1, end: 2 };

const r4 = x => +x.toFixed(4);
const safeJson = value =>
  JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');

function frameAtBar(barIndex, bpm, fps) {
  return Math.round(barIndex * (240 / bpm) * fps);
}

function resolveBgHex(bg, palette) {
  if (typeof bg === 'string') {
    const trimmed = bg.trim();
    if (palette && typeof palette[trimmed] === 'string') return palette[trimmed].trim();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
  }
  return palette?.dark || '#0E0E10';
}

function intensityForBlock(block, idx, total) {
  if (idx === 0 || idx === total - 1 || block.skill === 'productHero' || block.skill === 'bigStat') return 0.85;
  if (block.skill === 'productFlow' || block.skill === 'kineticWord' || block.skill === 'wordSwap') return 0.75;
  return 0.65;
}

function actionForDownbeat(block, idx, total) {
  if (idx === 0) return 'bật sáng mở màn showreel — downbeat reveal';
  if (idx === total - 1 || block.skill === 'outroLockup') return 'bùng nổ chốt kết thúc — downbeat impact';
  if (block.skill === 'commentCard') return 'ghim bình luận nảy nổi bật — downbeat click';
  if (block.skill === 'speedrampCurve') return 'vút đường cong tăng tốc — downbeat whip';
  if (block.skill === 'beforeAfterSplit') return 'lật màn đối chiếu trước sau — downbeat transition';
  if (block.skill === 'bwTwistZoom') return 'ngắt nhạc trắng đen phóng đại cú twist — downbeat comedy-freeze';
  if (block.skill === 'tutorialFrame') return 'mở khung hướng dẫn thông số — downbeat click';
  if (block.skill === 'productHero' || block.skill === 'productFlow') return 'nhấn mạnh khoảnh khắc sản phẩm — downbeat impact';
  if (block.skill === 'wordSwap' || block.skill === 'bigStat' || block.skill === 'kineticWord') return 'bật sáng khối chữ — downbeat reveal';
  return 'chuyển nhịp ô bar — downbeat transition';
}

function actionForBeat(skill) {
  if (skill === 'wordSwap') return 'bật sáng đổi chữ theo phách — beat reveal';
  if (skill === 'shapeMorph') return 'chuyển dạng hình theo phách — beat transition';
  if (skill === 'easingLines') return 'kết nối làn chuyển động theo phách — beat node-connect';
  if (skill === 'bigStat') return 'đếm chỉ số theo phách — beat counter';
  return 'chuyển nhịp theo phách — beat reveal';
}

function visibleEventForBlock(block) {
  if (block.skill === 'logoBurst') return 'Logo starburst bung sáng đúng phách mở đầu';
  if (block.skill === 'commentCard') return 'Thẻ bình luận nảy rõ nét cùng nhãn ghim nổi bật';
  if (block.skill === 'speedrampCurve') return 'Đồ thị tốc độ vẽ dứt khoát và đầu quét tăng tốc theo đường cong';
  if (block.skill === 'beforeAfterSplit') return 'Thanh chia Trước/Sau quét mượt làm rõ sự khác biệt';
  if (block.skill === 'bwTwistZoom') return 'Khung hình chuyển trắng đen, zoom cận và đóng dấu cú twist';
  if (block.skill === 'tutorialFrame') return 'Khung thông số hướng dẫn bật con trỏ và highlight bước hiện tại';
  if (block.skill === 'outroLockup') return 'Chốt lockup thương hiệu cùng hạt sáng kết thúc';
  if (block.skill === 'productHero' || block.skill === 'productFlow') return `Trình diễn sản phẩm (${block.skill}) theo vùng focus`;
  return `${block.skill} chuyển động liên tục theo nhịp 128 BPM`;
}

function assertSafeRelativeAssetFile(file) {
  if (
    typeof file !== 'string' ||
    !/^[a-zA-Z0-9_./ -]+$/.test(file) ||
    file.startsWith('/') ||
    file.split('/').some(seg => !seg || seg === '.' || seg === '..')
  ) {
    throw new Error(`Đường dẫn media không hợp lệ: ${String(file)}`);
  }
}

/**
 * Build a cumulative frame-accurate bar timeline and beat-locked event track from a reel plan.
 */
export function buildReelTimeline(plan, opts = {}) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.blocks) || plan.blocks.length === 0) {
    throw new Error('buildReelTimeline yêu cầu kế hoạch reel có blocks[] không rỗng');
  }
  const fps = Number.isFinite(opts.fps) && opts.fps > 0 ? opts.fps : 30;
  const bpm = Number.isFinite(plan.bpm) && plan.bpm > 0 ? plan.bpm : REEL_BPM;
  const totalBars = Number.isInteger(plan.bars) && plan.bars > 0
    ? plan.bars
    : plan.blocks.reduce((sum, b) => sum + (Number.isInteger(b?.span) && b.span > 0 ? b.span : 1), 0);

  const scenes = plan.blocks.map((block, i) => {
    const startBar = (Number.isInteger(block.bar) ? block.bar : 1) - 1;
    const span = Number.isInteger(block.span) && block.span >= 1 ? block.span : 1;
    const startFrame = frameAtBar(startBar, bpm, fps);
    const endFrame = frameAtBar(startBar + span, bpm, fps);
    const start = startFrame / fps;
    const dur = (endFrame - startFrame) / fps;
    return {
      index: i,
      id: block.id || `b${i + 1}`,
      name: block.chapter || block.skill,
      skill: block.skill,
      bar: startBar + 1,
      span,
      startFrame,
      endFrame,
      frames: endFrame - startFrame,
      start,
      dur,
      bars: span,
      content: dur,
      intensity: intensityForBlock(block, i, plan.blocks.length),
      holds: [],
    };
  });

  const beatSec = 60 / bpm;
  const events = [];
  for (let i = 0; i < plan.blocks.length; i++) {
    const block = plan.blocks[i];
    const sc = scenes[i];
    events.push({
      id: `s${i + 1}-downbeat`,
      localId: 'downbeat',
      scene: i,
      t: r4(sc.start),
      local: 0,
      kind: 'downbeat',
      beat: 0,
      bar: sc.bar,
      action: actionForDownbeat(block, i, plan.blocks.length),
      timingSource: 'reel-bar-grid',
      anchor: { progress: 0 },
    });

    if (RHYTHMIC_BEAT_SKILLS.has(block.skill)) {
      const totalBeats = sc.span * 4;
      for (let b = 1; b < totalBeats; b++) {
        const local = r4(b * beatSec);
        if (local >= sc.dur - 0.08) continue;
        events.push({
          id: `s${i + 1}-beat-${b}`,
          localId: `beat-${b}`,
          scene: i,
          t: r4(sc.start + local),
          local,
          kind: 'beat',
          beat: b,
          bar: sc.bar + Math.floor(b / 4),
          action: actionForBeat(block.skill),
          timingSource: 'reel-beat-grid',
          anchor: { progress: sc.dur > 0 ? local / sc.dur : 0 },
        });
      }
    }
  }

  const outroIdx = plan.blocks.length - 1;
  if (outroIdx > 0 && plan.blocks[outroIdx]?.skill === 'outroLockup') {
    const prevIdx = outroIdx - 1;
    const prevScene = scenes[prevIdx];
    const outroScene = scenes[outroIdx];
    const riserT = r4(Math.max(prevScene.start + 0.05, outroScene.start - 2 * beatSec));
    const riserLocal = r4(riserT - prevScene.start);
    events.push({
      id: `s${prevIdx + 1}-riser`,
      localId: 'riser',
      scene: prevIdx,
      t: riserT,
      local: riserLocal,
      kind: 'riser',
      beat: Math.max(0, scenes[prevIdx].span * 4 - 2),
      bar: prevScene.bar + prevScene.span - 1,
      action: 'chuyển cảnh dâng cao trào — riser transition',
      timingSource: 'reel-beat-grid',
      anchor: { progress: prevScene.dur > 0 ? riserLocal / prevScene.dur : 0.5 },
    });
  }

  events.sort((a, b) => a.t - b.t || a.scene - b.scene);
  const totalFrames = frameAtBar(totalBars, bpm, fps);

  return {
    timing: 'bars',
    bpm,
    bar: r4(240 / bpm),
    fps,
    bars: totalBars,
    duration: totalFrames / fps,
    totalFrames,
    scenes,
    vo: Array.isArray(opts.vo) ? opts.vo : [],
    events,
  };
}

function buildAssetSetupCalls(compiledPlan, assets = []) {
  const assetById = new Map(
    (Array.isArray(assets) ? assets : [])
      .filter(a => a && typeof a.id === 'string' && a.id)
      .map(a => [a.id, a])
  );
  const seen = new Set();
  const calls = [];
  for (const block of compiledPlan.blocks) {
    const candidateIds = [block.media?.assetId, block.params?.logoAssetId];
    for (const id of candidateIds) {
      if (typeof id !== 'string' || !id || seen.has(id)) continue;
      seen.add(id);
      const asset = assetById.get(id);
      if (!asset || typeof asset.file !== 'string' || !asset.file.trim()) continue;
      assertSafeRelativeAssetFile(asset.file);
      if (asset.kind === 'video') {
        calls.push(`V.video(${safeJson(asset.id)},${safeJson(asset.file)});`);
      } else {
        calls.push(`V.image(${safeJson(asset.id)},${safeJson(asset.file)});`);
      }
    }
  }
  return calls;
}

/**
 * Compile a validated reel plan into deterministic timeline, storyboard, eventPlan, audioPlan, header, body, and project source.
 */
export function compileReelPlan(plan, opts = {}) {
  const sourcePlan = plan || buildFallbackReelPlan(opts);
  const validationOpts = {
    ...(opts.duration != null ? { duration: opts.duration } : {}),
    ...(Array.isArray(opts.assets) ? { assets: opts.assets } : {}),
  };
  const checked = validateReelPlan(sourcePlan, validationOpts);
  if (!checked.ok) {
    throw new Error(`Kế hoạch reel không hợp lệ: ${checked.errors.join('; ')}`);
  }

  const compiledPlan = checked.plan;
  compiledPlan.format = opts.format || compiledPlan.format || 'youtube';
  const assetById = new Map(
    (Array.isArray(opts.assets) ? opts.assets : [])
      .filter(a => a && typeof a.id === 'string' && a.id)
      .map(a => [a.id, a])
  );
  for (const block of compiledPlan.blocks) {
    if (block.userMedia && typeof block.userMedia === 'object') {
      block.media = { ...(block.media || {}), ...structuredClone(block.userMedia) };
    }
    const asset = block.media?.assetId ? assetById.get(block.media.assetId) : null;
    if (asset && block.media) {
      const userFocused = Boolean(block.userMedia?.focus || asset.focalRect);
      if (block.media.userFocused === undefined) block.media.userFocused = userFocused;
      if (!block.media.fit) block.media.fit = 'contain';
      if (!Array.isArray(block.media.anchors) && Array.isArray(asset.anchors) && asset.anchors.length) {
        block.media.anchors = asset.anchors
          .filter(a => a && a.label && a.rect && Number.isFinite(Number(a.rect.w)) && Number(a.rect.h) > 0)
          .slice(0, 3)
          .map(a => ({
            id: a.id || '',
            kind: a.kind || 'region',
            label: String(a.label).trim().slice(0, 80),
            rect: {
              x: +Math.max(0, Math.min(1, Number(a.rect.x) || 0)).toFixed(4),
              y: +Math.max(0, Math.min(1, Number(a.rect.y) || 0)).toFixed(4),
              w: +Math.max(0.05, Math.min(1, Number(a.rect.w) || 0.3)).toFixed(4),
              h: +Math.max(0.05, Math.min(1, Number(a.rect.h) || 0.3)).toFixed(4),
            },
          }));
      }
      const rawSegs = Array.isArray(asset.segments)
        ? asset.segments
        : Array.isArray(asset.vision?.segments)
          ? asset.vision.segments
          : [];
      if (!Array.isArray(block.media.segments) && rawSegs.length) {
        block.media.segments = rawSegs
          .filter(s => s && Number.isFinite(Number(s.from)) && Number.isFinite(Number(s.to)) && Number(s.to) > Number(s.from))
          .slice(0, 4)
          .map(s => ({
            from: +Number(s.from).toFixed(2),
            to: +Number(s.to).toFixed(2),
            label: String(s.label || s.action || '').trim().slice(0, 80),
          }));
      }
      const summary = String(asset.userNote || asset.vision?.summary || asset.description || '').trim().slice(0, 180);
      if (summary && !block.media.summary) {
        block.media.summary = summary;
      }
    }
    const bgHex = resolveBgHex(block.bg, compiledPlan.palette);
    if (!block.ink) {
      block.ink = pickInkForBg(bgHex, compiledPlan.palette);
    }
  }

  const fps = Number.isFinite(opts.fps) && opts.fps > 0 ? opts.fps : 30;
  const voList = Array.isArray(opts.vo) ? opts.vo : [];
  const timeline = buildReelTimeline(compiledPlan, { fps, vo: voList });
  const title = opts.title || compiledPlan.brand?.name || 'Showreel';
  const hud = compiledPlan.hud?.label || compiledPlan.brand?.name || title;
  const font = opts.font || 'Inter';
  const creative = {
    planningVersion: 4,
    narration: voList.length ? 'voiceover' : 'none',
    mode: 'reel',
    ...(opts.archetype ? { archetype: opts.archetype } : {}),
  };
  const motion = { version: 2, hud: 'none', captions: false, material: 'clean', camera: 'locked' };

  const storyboard = {
    title,
    hud,
    font,
    format: compiledPlan.format,
    bpm: timeline.bpm,
    creative,
    motion,
    palette: {
      ink: compiledPlan.palette.paper,
      paper: compiledPlan.palette.dark,
      accent1: compiledPlan.palette.accent,
      accent2: compiledPlan.palette.electric,
      accent3: compiledPlan.palette.pop,
      ...compiledPlan.palette,
    },
    scenes: compiledPlan.blocks.map((block, i) => {
      const tlScene = timeline.scenes[i];
      const sceneEvents = timeline.events.filter(ev => ev.scene === i);
      return {
        id: block.id || `b${i + 1}`,
        name: block.chapter || block.skill,
        dur: tlScene.dur,
        intensity: tlScene.intensity,
        visual: `${block.skill}: ${block.text || block.chapter || ''}`.trim(),
        lines: [],
        holds: [],
        events: sceneEvents.map(ev => ({
          id: ev.localId,
          action: ev.action,
          anchor: { progress: tlScene.dur > 0 ? ev.local / tlScene.dur : 0 },
        })),
        render_plan: {
          focalEntity: block.text || block.chapter || block.skill,
          meaningBefore: block.chapter || block.skill,
          meaningAfter: block.sub || block.text || block.skill,
          visibleEvent: visibleEventForBlock(block),
          cameraPurpose: 'Chuyển động đồng bộ lưới nhịp 128 BPM',
          composition: `${block.skill} full-frame (${compiledPlan.format})`,
          acceptanceFrame: `${block.skill} hoàn chỉnh cuối khối bar ${block.bar}..${block.bar + block.span - 1}`,
          engines: ['canvas2d'],
          animation: 'analytic-128bpm',
        },
      };
    }),
  };

  const eventPlan = buildEventPlan(storyboard, timeline);
  timeline.shots = eventPlan.shots;
  if (opts.musicRhythm) {
    timeline.rhythm = rhythmSummaryOf(opts.musicRhythm);
  } else if (opts.customBgm?.rhythm) {
    timeline.rhythm = rhythmSummaryOf(opts.customBgm.rhythm);
  }

  const authoredAudio = generateThemeAudioPlan(
    { brief: title, creative: storyboard.creative, scenes: storyboard.scenes, customBgm: opts.customBgm || null },
    timeline
  );
  const resolvedAudio = compileAudioPlan(authoredAudio, timeline);
  timeline.audioPlan = resolvedAudio;
  const audioPlan = { ...resolvedAudio, cues: authoredAudio.cues };

  const header = makeHeader({
    title,
    hud,
    font,
    tl: timeline,
    format: compiledPlan.format,
    motion: storyboard.motion,
    creative: storyboard.creative,
    renderPlans: storyboard.scenes.map(s => s.render_plan),
  });

  const setupCalls = buildAssetSetupCalls(compiledPlan, opts.assets);
  const customSceneFunctions = timeline.scenes.map((s, i) => {
    const block = compiledPlan.blocks[i] || {};
    const rawCode = (Array.isArray(opts.customScenes) && typeof opts.customScenes[i] === 'string' && opts.customScenes[i].trim())
      ? opts.customScenes[i].trim()
      : (typeof block.customCode === 'string' && block.customCode.trim())
        ? block.customCode.trim()
        : buildProceduralSceneCode(block, i);
    return `function customScene${i + 1}(ctx,st,V,R){\n${rawCode}\n}`;
  });
  const runtimePlan = {
    ...compiledPlan,
    blocks: compiledPlan.blocks.map(({ customCode, ...rest }) => rest),
  };
  const sceneFunctions = timeline.scenes.map((s, i) => {
    const sceneEvents = timeline.events.filter(ev => ev.scene === i);
    const eventBindings = sceneEvents.length
      ? `if(typeof V!=='undefined'&&typeof V?.eventElapsed==='function'){${sceneEvents.map(ev => `V.eventElapsed(${safeJson(ev.id)},t);`).join('')}}`
      : '';
    return `function s${i + 1}(t){${eventBindings}V.kit.drawReelBlock(REEL_PLAN.blocks[${i}],{t,dur:${s.dur},index:${i},blockCount:REEL_PLAN.blocks.length,totalBars:REEL_PLAN.bars,bpm:REEL_PLAN.bpm,palette:REEL_PLAN.palette,brand:REEL_PLAN.brand,hud:REEL_PLAN.hud,customDraw:customScene${i + 1}});}`;
  });
  const sceneEntries = timeline.scenes.map((s, i) => `{dur:${s.dur},draw:s${i + 1}}`).join(',');

  const body = [
    `const REEL_PLAN=${safeJson(runtimePlan)};`,
    `function setup(V){${setupCalls.join('')}}`,
    ...customSceneFunctions,
    ...sceneFunctions,
    `const SCENES=[${sceneEntries}];`,
    `function score(K){}`,
  ].join('\n');

  const project = `${header}\n${body}\n`;

  return {
    header,
    body,
    project,
    timeline,
    storyboard,
    eventPlan,
    audioPlan,
  };
}

function rgbaPairDiff(a, b) {
  if (!a || !b || typeof a.length !== 'number' || typeof b.length !== 'number' || a.length !== b.length || a.length < 4) {
    return { meanAbs: Infinity, changedFrac: 1 };
  }
  const pixelCount = Math.floor(a.length / 4);
  let totalAbs = 0;
  let changed = 0;
  for (let p = 0; p < pixelCount * 4; p += 4) {
    const dr = Math.abs(a[p] - b[p]);
    const dg = Math.abs(a[p + 1] - b[p + 1]);
    const db = Math.abs(a[p + 2] - b[p + 2]);
    const da = Math.abs(a[p + 3] - b[p + 3]);
    totalAbs += dr + dg + db + da;
    if (Math.max(dr, dg, db, da) > 4) changed += 1;
  }
  return {
    meanAbs: totalAbs / (pixelCount * 4),
    changedFrac: changed / pixelCount,
  };
}

function isStaticPair(diff) {
  return diff.meanAbs < 0.5 && diff.changedFrac < 0.002;
}

/**
 * Inspect sampled RGBA block frames for exact frame count and continuous motion (no >0.5s frozen block).
 */
export function inspectReelFrames(frames, plan, opts = {}) {
  const errors = [];
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.blocks) || plan.blocks.length === 0) {
    return { ok: false, errors: ['Kế hoạch reel không hợp lệ để kiểm tra khung hình.'] };
  }

  const fps = Number.isFinite(opts.fps) && opts.fps > 0 ? opts.fps : 30;
  const bpm = Number.isFinite(plan.bpm) && plan.bpm > 0 ? plan.bpm : REEL_BPM;
  const bars = Number.isInteger(plan.bars) && plan.bars > 0
    ? plan.bars
    : plan.blocks.reduce((sum, b) => sum + (Number.isInteger(b?.span) && b.span > 0 ? b.span : 1), 0);
  const expectedTotalFrames = frameAtBar(bars, bpm, fps);

  if (opts.totalFrames != null && opts.totalFrames !== expectedTotalFrames) {
    errors.push(`Tổng số frame (${opts.totalFrames}) không khớp lưới ${bars} ô (${expectedTotalFrames} frames ở ${fps} fps).`);
  }

  const byBlock = new Map();
  for (const sample of Array.isArray(frames) ? frames : []) {
    if (!sample || !Number.isInteger(sample.blockIndex)) continue;
    if (!byBlock.has(sample.blockIndex)) byBlock.set(sample.blockIndex, []);
    byBlock.get(sample.blockIndex).push(sample);
  }

  for (let i = 0; i < plan.blocks.length; i++) {
    const block = plan.blocks[i];
    const samples = (byBlock.get(i) || [])
      .filter(s => s.rgba && typeof s.rgba.length === 'number' && s.rgba.length >= 4)
      .sort((a, b) => (PHASE_ORDER[a.phase] ?? 9) - (PHASE_ORDER[b.phase] ?? 9));

    if (samples.length < 2) {
      errors.push(`Khối ${i + 1} (${block?.skill || 'unknown'}) thiếu mẫu khung hình để kiểm tra chuyển động.`);
      continue;
    }

    const startSample = samples.find(s => s.phase === 'start') || samples[0];
    const midSample = samples.find(s => s.phase === 'mid') || (samples.length >= 3 ? samples[1] : null);
    const endSample = samples.find(s => s.phase === 'end') || samples[samples.length - 1];

    const startFrame = frameAtBar((Number.isInteger(block.bar) ? block.bar : 1) - 1, bpm, fps);
    const endFrame = frameAtBar((Number.isInteger(block.bar) ? block.bar : 1) - 1 + (block.span || 1), bpm, fps);
    const blockDur = (endFrame - startFrame) / fps;

    if (midSample) {
      const dStartMid = rgbaPairDiff(startSample.rgba, midSample.rgba);
      const dMidEnd = rgbaPairDiff(midSample.rgba, endSample.rgba);
      const dStartEnd = rgbaPairDiff(startSample.rgba, endSample.rgba);
      const wholeFrozen = isStaticPair(dStartMid) && isStaticPair(dMidEnd) && isStaticPair(dStartEnd);
      const halfSpanFrozen = blockDur * 0.5 > 0.5 && (isStaticPair(dStartMid) || isStaticPair(dMidEnd));
      if (wholeFrozen || halfSpanFrozen) {
        errors.push(`Khối ${i + 1} (${block?.skill || 'unknown'}) đứng yên > 0.5s (không có chuyển động).`);
      }
    } else if (isStaticPair(rgbaPairDiff(startSample.rgba, endSample.rgba))) {
      errors.push(`Khối ${i + 1} (${block?.skill || 'unknown'}) đứng yên > 0.5s (không có chuyển động).`);
    }
  }

  return { ok: errors.length === 0, errors };
}
