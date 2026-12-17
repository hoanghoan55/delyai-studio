import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { launchBrowser, startStaticServer, pageUrl } from './browser.mjs';
import { getFormat } from './presets.mjs';
import { animationStateDiagnostics, seekOrderAudit } from './motion-audit.mjs';
import { topLevelFunctions, hasSceneDefinition, executableSource } from './codegen.mjs';
import { assertRuntimeTimeline } from './render-input-check.mjs';
import { sceneSetupDiagnostics } from './scene-setup-diagnostics.mjs';
import { sceneRuntimeApiDiagnostics } from './scene-runtime-api-diagnostics.mjs';

/** Những thứ code do LLM sinh ra không được dùng: phá tính xác định (preview ≠ video) hoặc chạm ra ngoài canvas. */
const FORBIDDEN = [
  [/\bMath\.random\s*\(/, 'Math.random() — dùng rnd(seed) để mỗi lần render ra cùng kết quả'],
  [/\bDate\s*\.\s*now\s*\(|\bnew\s+Date\b|\bperformance\s*\.\s*now/, 'Date/performance — thời gian chỉ được lấy từ tham số t'],
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bnavigator\./, 'truy cập mạng/navigator'],
  [/\bdocument\s*\.|\bwindow\s*\.|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, 'truy cập DOM/window/storage'],
  [/\beval\s*\(|\bnew\s+Function\b|\bimport\s*\(|^\s*import\s|^\s*export\s|\brequire\s*\(/m, 'eval/import/export/require'],
  [/\bsetTimeout\b|\bsetInterval\b|\brequestAnimationFrame\b/, 'timer/requestAnimationFrame — draw(t) phải là hàm thuần của t'],
  [/\bnew\s+Image\b|\bImage\s*\(/, 'ảnh ngoài — preload asset local bằng setup(V) + V.image/V.svg'],
];

export function staticCheck(code) {
  const errors = [];
  if (typeof code !== 'string' || code.trim().length < 200) return ['Code rỗng hoặc quá ngắn'];
  try { new vm.Script(code, { filename: 'project.js' }); }
  catch (e) {
    const m = /project\.js:(\d+)\n([^\n]*)\n(\s*\^+)?/.exec(e.stack || '');
    errors.push(`Lỗi cú pháp: ${e.message}` + (m ? ` (dòng ${m[1]}): ${m[2].trim().slice(0, 200)}` : ''));
    return errors;
  }
  const executable = executableSource(code);
  for (const [re, why] of FORBIDDEN) { const mm = re.exec(executable); if (mm) errors.push(`Cấm dùng ${why} — tìm thấy "${mm[0].trim().slice(0, 40)}"`); }
  if (!/["']?audioPlan["']?\s*:/.test(code) && !/\bscore\s*\(|function\s+score|const\s+score|score\s*=/.test(code)) errors.push('Thiếu hàm score(K)');
  if (!hasSceneDefinition(code)) errors.push('Thiếu mảng SCENES');
  errors.push(...animationStateDiagnostics(code));
  errors.push(...sceneSetupDiagnostics(code));
  errors.push(...sceneRuntimeApiDiagnostics(code));
  for (const f of topLevelFunctions(code).filter(f => /^s\d+$/.test(f.name))) {
    if (!new RegExp('\\bdraw\\s*:\\s*' + f.name + '\\b').test(code)) continue;
    const arg = /^function\s+\w+\s*\(\s*([A-Za-z_$][\w$]*)/.exec(f.src)?.[1];
    const masked = f.src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, ' ');
    if (arg && new RegExp('(?<![\\w$.])' + arg.replace(/\$/g, '\\$') + '\\s*-\\s*(?:SS\\s*\\[|R\\.sceneStart\\b)').test(masked))
      errors.push(`${f.name}: draw(t) nhận giây LOCAL của cảnh; không trừ SS/R.sceneStart thêm lần nữa. Dùng t trực tiếp; R.now mới là giây toàn video.`);
  }
  return errors;
}

/** format nằm trong meta.json; project dựng tay/CLI cũ không có file này thì coi là 16:9 — đúng khung validator vẫn vẽ từ trước tới nay. */
function metaFormat(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).format || 'youtube'; } catch { return 'youtube'; }
}

/** Kích thước khung vẽ theo ĐÚNG tỉ lệ video thật, chuẩn hoá theo CẠNH NGẮN 540 để R.S và mọi ngưỡng px
    của cổng Đợt 5 giữ nguyên nghĩa giữa youtube/tiktok/square. MỘT nguồn cho validator, critic (P1)
    và contact sheet — ba nơi từng tự đặt 960×540/vuông 640 và báo oan cho video dọc. */
export function canvasFor(dir) {
  const fmt = getFormat(metaFormat(dir));
  const sc = 540 / Math.min(fmt.w, fmt.h);
  return { CW: Math.max(2, Math.round(fmt.w * sc)), CH: Math.max(2, Math.round(fmt.h * sc)), key: fmt.key };
}

/**
 * Kiểm tra project trong Chromium thật: cấu trúc, vẽ thử từng cảnh (bắt NaN/exception), chạy thử score(K), tạo contact sheet.
 * @returns {{ok:boolean, errors:string[], warns:string[]}}
 */
export async function validateProject(cfg, id, { base, browser, log = () => {}, motionTolerance = {}, fast = false } = {}) {
  const dir = path.join(cfg.projectsDir, id);
  const file = path.join(dir, 'project.js');
  const source = fs.readFileSync(file, 'utf8'), errors = staticCheck(source);
  if (errors.length) {
    const stateErrors = animationStateDiagnostics(source);
    return { ok: false, errors, warns: [], ...(stateErrors.length ? { motionAudit: { ok: false, errors: stateErrors, source: 'static' } } : {}) };
  }

  /* Validator phải vẽ trên khung ĐÚNG TỈ LỆ với video thật: render nhận 1080×1920 cho TikTok (agent.mjs:579)
     trong khi bản cũ dán cứng 960×540, nên với format dọc mọi cổng chữ (cắt cụt mép, đè nhau, phụ đề che)
     xét duyệt trên một khung 16:9 — nhãn thừa sang phải không bị kết tội, và warn "TỈ LỆ THEO CHIỀU CAO
     KHUNG" in ra mẫu số 540 thay vì 960, vòng sửa dịch số sai rồi chữa hỏng.
     Chuẩn hoá theo CẠNH NGẮN (540) chứ không phải cạnh dài: R.S = min(W,H) → R.U và mọi ngưỡng px của
     cổng Đợt 5 (CLIP_MIN, MASK_MIN, GAP_DEPTH) giữ nguyên nghĩa giữa youtube/tiktok/square. */
  const { CW, CH, key: fmtKey } = canvasFor(dir);

  const srv = base ? null : await startStaticServer(cfg);
  let ownedBrowser = browser ? null : await launchBrowser(cfg);
  let activeBrowser = browser || ownedBrowser;

  const runBrowserValidation = async (targetBrowser, useFast) => {
    let page = await targetBrowser.newPage({ viewport: { width: CW, height: CH } });
    const consoleErrs = [];
    page.on('console', m => { if (m.type() === 'error') consoleErrs.push(m.text()); });
    page.on('pageerror', e => consoleErrs.push(e.message));
    try {
      await page.goto(pageUrl(base || srv.base, id, { w: CW, h: CH }));
      await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
      const initErr = await page.evaluate(() => window.__error || null);
      if (initErr) return { ok: false, errors: ['Không nạp được project: ' + initErr], warns: [] };
      await assertRuntimeTimeline(page, dir);
      log(`Đang vẽ thử từng cảnh ở ${CW}×${CH} (${fmtKey})…`);
      const rep = await page.evaluate(() => window.__validate());
      rep.motionAudit = await page.evaluate(seekOrderAudit, motionTolerance);
      // Check actual draw calls, not the mere presence of library names in generated code.
      const studio = await page.evaluate(async () => {
        const p = window.__p, plans = p.proj.PROJECT.renderPlans || [];
        const usage = [], errors = [], missingVisualBindings = [], checked = [], visualDiagnostics = [], treatmentWarnings = [], incompleteAnimations = [];
        const audioEvents = (p.proj.PROJECT.audioPlan?.events || []).filter(e => e.bus === 'sfx' && e.eventId);
        const projectEvents = Array.isArray(p.proj.PROJECT.events) ? p.proj.PROJECT.events : null;
        const cueEventIds = [...new Set(audioEvents.map(e => e.eventId))];
        for (let i = 0; i < p.proj.SCENES.length; i++) {
          const actual = new Set();
          const declared = plans[i] || p.proj.SCENES[i];
          if (!(declared.engines?.length || declared.animation)) continue;
          const sceneStart = p.starts[i] ?? 0;
          const sceneDur = p.proj.SCENES[i]?.dur || 0;
          const sceneEnd = sceneStart + sceneDur;
          const maxSampleT = Math.max(sceneStart, sceneEnd - 1 / p.fps);
          const sampleTimes = [];
          const pushSample = t => {
            const clamped = Math.min(maxSampleT, Math.max(sceneStart, t));
            if (!sampleTimes.some(x => Math.abs(x - clamped) < 0.02)) sampleTimes.push(clamped);
          };
          for (const part of [.12, .45, .78, .92]) pushSample(sceneStart + sceneDur * part);
          if (projectEvents) {
            let evAdded = 0;
            for (const ev of projectEvents) {
              if (evAdded >= 4) break;
              const evScene = Number.isInteger(ev.scene) ? ev.scene : p.sceneAt(ev.t);
              if (evScene === i) {
                pushSample(ev.t + Math.max(0.12, 3 / p.fps));
                evAdded++;
              }
            }
          }
          sampleTimes.sort((a, b) => a - b);
          let worstWhiteFrac = 0, worstWhiteT = 0, worstDarkFrac = 0, worstMeanLum = 255, worstDarkT = 0;
          let worstWasLightBg = false;
          let worstFogWhiteFrac = 0, worstFogStd = 999, worstFogT = 0;
          for (const sampleT of sampleTimes) {
            try { await p.drawFrame(sampleT, true); }
            catch (e) { errors.push(`Cảnh ${i + 1}: ${e.message}`); break; }
            for (const engine of p.studio?.frameUsage || []) actual.add(engine);
            if (p.studio?.frameUsage?.has('three') && p.canvas) {
              try {
                const ctx2d = p.canvas.getContext('2d');
                const cw = p.canvas.width, ch = p.canvas.height;
                const d = ctx2d.getImageData(0, 0, cw, ch).data;
                let totalPx = 0, whitePx = 0, nearWhitePx = 0, darkPx = 0, lumSum = 0, lumSqSum = 0;
                for (let py = 0; py < ch; py += 8) {
                  for (let px = 0; px < cw; px += 8) {
                    const idx = (py * cw + px) * 4;
                    const r = d[idx], g = d[idx + 1], b = d[idx + 2];
                    const lum = r * 0.299 + g * 0.587 + b * 0.114;
                    totalPx++;
                    lumSum += lum;
                    lumSqSum += lum * lum;
                    if (r >= 248 && g >= 248 && b >= 248) whitePx++;
                    if (r >= 242 && g >= 242 && b >= 242) nearWhitePx++;
                    if (lum < 14) darkPx++;
                  }
                }
                const cornerPts = [[4, 4], [Math.max(4, cw - 5), 4], [4, Math.max(4, ch - 5)], [Math.max(4, cw - 5), Math.max(4, ch - 5)]];
                let cornerLum = 0;
                for (const [cx, cy] of cornerPts) {
                  const idx = (cy * cw + cx) * 4;
                  cornerLum += (d[idx] * 0.299 + d[idx + 1] * 0.587 + d[idx + 2] * 0.114);
                }
                cornerLum /= cornerPts.length;
                if (totalPx > 0) {
                  const whiteFrac = whitePx / totalPx;
                  const nearWhiteFrac = nearWhitePx / totalPx;
                  const darkFrac = darkPx / totalPx;
                  const meanLum = lumSum / totalPx;
                  const lumStd = Math.sqrt(Math.max(0, lumSqSum / totalPx - meanLum * meanLum));
                  if (whiteFrac > worstWhiteFrac) {
                    worstWhiteFrac = whiteFrac;
                    worstWhiteT = sampleT;
                    worstWasLightBg = cornerLum >= 225;
                  }
                  if (nearWhiteFrac >= 0.58 && lumStd < 16 && (nearWhiteFrac > worstFogWhiteFrac || lumStd < worstFogStd)) {
                    worstFogWhiteFrac = nearWhiteFrac;
                    worstFogStd = lumStd;
                    worstFogT = sampleT;
                  }
                  if (darkFrac > worstDarkFrac || (darkFrac === worstDarkFrac && meanLum < worstMeanLum)) {
                    worstDarkFrac = darkFrac;
                    worstMeanLum = meanLum;
                    worstDarkT = sampleT;
                  }
                }
              } catch (_) {}
            }
            for(const diagnostic of p.studio?.frameVisualDiagnostics||[])if(!visualDiagnostics.some(d=>d.scene===i+1&&d.key===diagnostic.key&&d.code===diagnostic.code))
              visualDiagnostics.push({...diagnostic,scene:i+1,time:sampleT});
          }
          if ((!worstWasLightBg && worstWhiteFrac >= 0.26) || (worstFogWhiteFrac >= 0.58 && worstFogStd < 16)) {
            const msg = worstFogWhiteFrac >= 0.58 && worstFogStd < 16
              ? `Cảnh ${i + 1}: khung hình 3D bị CHÁY SÁNG TRẮNG (sương mù trắng xóa mất tương phản: ${Math.round(worstFogWhiteFrac * 100)}% điểm ảnh >=242, độ lệch sáng=${worstFogStd.toFixed(1)} ở t≈${worstFogT.toFixed(2)}s)`
              : `Cảnh ${i + 1}: khung hình 3D bị CHÁY SÁNG TRẮNG (${Math.round(worstWhiteFrac * 100)}% điểm ảnh chạm trắng ở t≈${worstWhiteT.toFixed(2)}s)`;
            errors.push(`${msg} — tắt bloom ở cảnh ban ngày, giữ bloom.strength <= 0.32, threshold >= 1.28, hạ intensity đèn/emissive hoặc dùng V.kit.stageBackdrop preset 'vibrantDay'/'rainyNight'.`);
          }
          if (worstDarkFrac >= 0.88 && worstMeanLum < 15) {
            errors.push(`Cảnh ${i + 1}: khung hình 3D QUÁ TỐI (${Math.round(worstDarkFrac * 100)}% điểm ảnh đen bệt, độ sáng TB ${Math.round(worstMeanLum)}/255 ở t≈${worstDarkT.toFixed(2)}s) — thêm đèn fill/rim hoặc dùng V.kit.stageBackdrop với preset 'vibrantDay'/'rainyNight'.`);
          }
          // Animation completion check near scene cut: catch timelines still < 90% right before next scene starts.
          if (sceneDur > 0.2) {
            const endCheckT = Math.max(sceneStart, sceneEnd - Math.min(0.12, sceneDur * 0.08));
            try {
              await p.drawFrame(endCheckT, true);
              for (const tl of p.studio?.frameTimelines?.values() || []) {
                if (tl.repeat === 0 && tl.dur > 0.08 && tl.t > 0.001 && tl.progress < 0.90) {
                  if (!incompleteAnimations.some(a => a.scene === i + 1 && a.key === tl.key)) {
                    incompleteAnimations.push({
                      scene: i + 1,
                      key: tl.key,
                      progress: +tl.progress.toFixed(2),
                      t: +tl.t.toFixed(2),
                      dur: +tl.dur.toFixed(2),
                      sceneDur: +sceneDur.toFixed(2),
                    });
                  }
                }
              }
            } catch (e) { errors.push(`Cảnh ${i + 1}: ${e.message}`); }
          }
          const satisfiesEngine = (declaredEngine, actualSet) => {
            if (declaredEngine === 'canvas2d') return true;
            if (actualSet.has(declaredEngine)) return true;
            if ((declaredEngine === 'image' || declaredEngine === 'video') && (actualSet.has('image') || actualSet.has('video') || actualSet.has('kit:media'))) return true;
            if (declaredEngine === 'd3' && actualSet.has('kit:chart')) return true;
            if (declaredEngine === 'html' && actualSet.has('kit:ui')) return true;
            if (declaredEngine === 'svg' && actualSet.has('kit:vector')) return true;
            return false;
          };
          for (const engine of declared.engines || []) {
            if (!satisfiesEngine(engine, actual)) errors.push(`Cảnh ${i + 1} khai ${engine} nhưng không render layer thật (đã đo: ${[...actual].join(', ') || 'canvas2d'}; kế hoạch chuẩn: PROJECT.renderPlans[${i}])`);
          }
          if (/gsap/i.test(String(declared.animation || '')) && !actual.has('gsap')) errors.push(`Cảnh ${i + 1} khai GSAP nhưng không seek timeline thật`);
          const treatment = declared.representation?.treatment;
          if (treatment?.family === 'ui' && !actual.has('kit:ui'))
            treatmentWarnings.push(`UI treatment chưa dùng kit · cảnh ${i + 1} · ${treatment.variant}: dùng V.kit.ui/V.kit.drawUI thay cho khung HTML tự dựng; nếu kit không đủ, ghi comment lý do.`);
          usage.push({ scene: i + 1, actual: [...actual] });
        }
        for (const eventId of projectEvents ? cueEventIds : []) {
          const event = projectEvents.find(e => e.id === eventId);
          if (!event) { missingVisualBindings.push({ eventId, reason: 'audio cue references an unknown event' }); continue; }
          const sceneIndex = Number.isInteger(event.scene) ? event.scene : p.sceneAt(event.t);
          const sceneStart = p.starts[sceneIndex] ?? 0, sceneEnd = sceneStart + (p.proj.SCENES[sceneIndex]?.dur || 0);
          const eventT = Math.max(sceneStart, Math.min(event.t, sceneEnd - 1 / p.fps));
          const afterT = Math.min(sceneEnd - 1 / p.fps, eventT + Math.max(.08, 2 / p.fps));
          try {
            await p.drawFrame(eventT, true);
            const atEvent = p.studio?.frameEventBindings?.has(eventId) || false;
            await p.drawFrame(afterT, true);
            const afterEvent = p.studio?.frameEventBindings?.has(eventId) || false;
            checked.push({ eventId, scene: sceneIndex + 1, atEvent, afterEvent });
            if (!atEvent || !afterEvent) missingVisualBindings.push({ eventId, scene: sceneIndex + 1, atEvent, afterEvent });
          } catch (e) { missingVisualBindings.push({ eventId, scene: sceneIndex + 1, reason: e.message }); }
        }
        const eventSync = projectEvents
          ? { ok: missingVisualBindings.length === 0, checked, missingVisualBindings,
            cueGroups: [...new Set(audioEvents.map(e => e.groupId || e.id))].length }
          : { ok: true, checked: [], missingVisualBindings: [],
            skipped: 'legacy project has no PROJECT.events' };
        if (!eventSync.ok) for (const item of missingVisualBindings)
          errors.push(`SFX/animation chưa cùng event clock: ${item.eventId}${item.scene ? ` (cảnh ${item.scene})` : ''}${item.reason ? ` — ${item.reason}` : ''}`);
        const projectStyleGuides = Array.isArray(p.proj.PROJECT.styleGuides)
          ? p.proj.PROJECT.styleGuides
          : (Array.isArray(p.proj.PROJECT.style_guides) ? p.proj.PROJECT.style_guides : []);
        return { ...(p.studio?.info() || {}), projectStyleGuides, scenes: usage, eventSync, errors, visualDiagnostics, treatmentWarnings, incompleteAnimations };
      });
      rep.studio = studio;
      for (const m of Array.isArray(studio.missingMedia) ? studio.missingMedia : []) {
        rep.errors.push(`Thiếu tư liệu ${m.kind === 'video' ? 'video' : 'ảnh'} (${m.key || 'media'}): không nạp được "${m.file}" — hãy truyền đúng trường "file" (ví dụ "media/...") trong visualAssets thay vì "id".`);
      }
      rep.visualDiagnostics = studio.visualDiagnostics;
      rep.warns.push(...studio.visualDiagnostics.map(d=>`Visual warning · cảnh ${d.scene} · ${d.key} · ${d.code}: ${d.message}`));
      rep.warns.push(...(studio.treatmentWarnings || []));
      rep.warns.push(...(studio.incompleteAnimations || []).map(a => `Cảnh ${a.scene}: ANIMATION CHƯA CHẠY XONG trước khi cắt cảnh — timeline "${a.key}" mới đạt ${Math.round(a.progress * 100)}% (elapsed=${a.t}s / duration=${a.dur}s, cảnh dài ${a.sceneDur}s); rút ngắn duration hoặc dùng V.eventProgress(eventId, t, 0.55, 0.35).`));
      rep.eventSync = studio.eventSync;
      rep.errors.push(...studio.errors);
      let sbGuides = [];
      try {
        const sbRaw = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'), 'utf8'));
        if (Array.isArray(sbRaw?.style_guides)) sbGuides = sbRaw.style_guides;
      } catch {}
      const styleGuides = [...new Set([...(studio.projectStyleGuides || []), ...sbGuides])];
      if (studio.scenes?.length) {
        const primaryGuide = styleGuides[0] || null;
        const pushGuideKitIssue = (guideId, msg) => {
          if (guideId === primaryGuide) rep.errors.push(msg);
          else rep.warns.push(`${msg} (hướng phụ — khuyến nghị, không chặn.)`);
        };
        const hasSceneActual = flag => studio.scenes.some(sc => sc.actual.includes(flag)) || (Array.isArray(studio.engines) && studio.engines.includes(flag));
        const hasStickmanKit = hasSceneActual('kit:stickman');
        const hasStickmanRig = hasSceneActual('kit:stickman:rig');
        const hasStickmanStage = hasSceneActual('kit:stickman:stage');
        if (styleGuides.includes('stickman_cartoon') && (!hasStickmanKit || !hasStickmanRig)) {
          pushGuideKitIssue('stickman_cartoon', 'Phong cách stickman_cartoon nhưng chưa gọi V.kit.stickRig — dùng V.kit.stickRig + V.kit.cartoonFx + V.kit.worldStage/desktopStage để giữ nhân vật nhất quán.');
        }
        if (styleGuides.includes('stickman_cartoon') && hasStickmanRig && !hasStickmanStage) {
          pushGuideKitIssue('stickman_cartoon', 'Phong cách stickman_cartoon nhưng chưa gọi V.kit.worldStage hoặc V.kit.desktopStage — bắt buộc dựng bối cảnh thống nhất thay vì nền phẳng tự vẽ.');
        }
        const hasThreeScene = hasSceneActual('three');
        const hasBlocky3DActor = hasSceneActual('kit:blocky3d:actor') || hasSceneActual('kit:blocky3d');
        const hasStage3D = hasSceneActual('kit:3d:stage');
        if (styleGuides.includes('blocky_3d') && hasThreeScene && !hasBlocky3DActor) {
          pushGuideKitIssue('blocky_3d', "Phong cách blocky_3d nhưng chưa dùng V.kit.blockyActor — dùng V.kit.blockyActor (chung 1 cấu hình nhân vật xuyên suốt) + V.kit.stageBackdrop('vibrantDay'/'rainyNight') thay vì tự ghép BoxGeometry thô.");
        }
        if (styleGuides.includes('blocky_3d') && hasThreeScene && hasBlocky3DActor && !hasStage3D) {
          pushGuideKitIssue('blocky_3d', 'Phong cách blocky_3d nhưng chưa gọi V.kit.stageBackdrop — bắt buộc dựng bối cảnh 3D thống nhất thay vì để cảnh trống.');
        }
        if (styleGuides.includes('cartoon_2d') && !hasSceneActual('kit:cartoon')) {
          pushGuideKitIssue('cartoon_2d', 'Phong cách cartoon_2d nhưng chưa dùng bộ kit V.kit.svgRig / V.kit.cartoonMascot / V.kit.cartoonStage.');
        }
        if (styleGuides.includes('story_chronicle') && !hasSceneActual('kit:chronicle')) {
          pushGuideKitIssue('story_chronicle', 'Phong cách story_chronicle nhưng chưa dùng bộ kit V.kit.storyActor / V.kit.storyBackdrop / V.kit.chapterCard.');
        }
        if (styleGuides.includes('investigative_dossier') && !hasSceneActual('kit:dossier')) {
          pushGuideKitIssue('investigative_dossier', 'Phong cách investigative_dossier nhưng chưa dùng bộ kit điều tra (V.kit.dossierCard, deskBackdrop, geoEarth3D, stampSlam...).');
        }
        if (styleGuides.includes('launch_minimal') && !hasSceneActual('kit:launch') && !hasSceneActual('kit:ui')) {
          pushGuideKitIssue('launch_minimal', 'Phong cách launch_minimal nhưng chưa dùng bộ kit V.kit.launchBackdrop / launchMesh / transcriptReveal / voiceOrb / V.kit.ui.');
        }
      }
      const THREE_FRAMING_GUIDES = ['blocky_3d', 'tactile_3d', 'isometric', 'cyberpunk_hud', 'synthwave'];
      if (THREE_FRAMING_GUIDES.some(g => styleGuides.includes(g))) {
        for (const d of studio.visualDiagnostics || []) {
          if (d?.code === '3d_offscreen' || d?.code === '3d_clipped_edges') {
            rep.errors.push(`Cảnh ${d.scene} · ${d.key} · ${d.code}: ${d.message} — Bắt buộc căn góc máy bằng V.kit.frame3D(stage, [actors...], { preset, fill: 0.50, t, dur }) thay vì đặt camera.position thủ công sát hoặc lệch nhân vật.`);
          }
        }
      }
      /* cue sheet = nền của mọi cổng đo âm thanh sau này (QA, dip trước impact, energy) — xem spec AT */
      if (Array.isArray(rep.cues)) {
        try { fs.writeFileSync(path.join(dir, 'cues.json'), JSON.stringify({ bpm: rep.audio?.bpm, dur: rep.dur, events: rep.audio?.events, cues: rep.cues })); }
        catch (e) { rep.warns.push('Không ghi được cues.json: ' + e.message); }
        delete rep.cues;
      }
      try { const jpg = await page.evaluate(() => window.__sheet()); fs.writeFileSync(path.join(dir, 'preview.jpg'), Buffer.from(jpg, 'base64')); } catch (e) { rep.warns.push('Không tạo được contact sheet: ' + e.message); }
      // Release Page #1 video decoders & offscreen buffers BEFORE launching Page #2 so Chromium stays under 1 GB RAM.
      await page.evaluate(() => window.__p?.unloadPlayer?.()).catch(() => {});
      await page.close().catch(() => {});
      page = null;

      if (useFast) {
        rep.motionAudit.directVsSequential = { ok: rep.motionAudit.ok, skipped: 'fast' };
      } else {
        // Compare a fresh direct final frame with a fresh sequential render, without validator warm-up.
        const fresh = await targetBrowser.newPage({ viewport: { width: CW, height: CH } });
        try {
          const load = async () => {
            await fresh.goto(pageUrl(base || srv.base, id, { w: CW, h: CH }));
            await fresh.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
            const error = await fresh.evaluate(() => window.__error || null);
            if (error) throw new Error(error);
            await assertRuntimeTimeline(fresh, dir);
          };
          await load();
          const direct = await fresh.evaluate(async () => {
            const p = window.__p, t = Math.max(0, p.total - 1 / p.fps);
            await p.drawFrame(t, true); return p.canvas.toDataURL('image/png');
          });
          await fresh.evaluate(() => window.__p?.unloadPlayer?.()).catch(() => {});
          await fresh.goto('about:blank').catch(() => {});
          await load();
          const comparison = await fresh.evaluate(async ({ direct, tolerance }) => {
            const p = window.__p, end = Math.max(0, p.total - 1 / p.fps);
            const image = new Image(); image.src = direct; await image.decode();
            const reference = document.createElement('canvas'); reference.width = p.canvas.width; reference.height = p.canvas.height;
            const ctx = reference.getContext('2d'); ctx.drawImage(image, 0, 0);
            const expected = ctx.getImageData(0, 0, reference.width, reference.height).data;
            // Walk actual output frames on short clips; sample scene keyframes on longer videos.
            const times = new Set([0, end, ...p.starts]);
            if (p.total <= 4) {
              for (let k = 0; k / p.fps < end; k++) times.add(k / p.fps);
            } else {
              for (let i = 0; i < p.proj.SCENES.length; i++) {
                const s0 = p.starts[i] || 0, dur = p.proj.SCENES[i]?.dur || 0;
                for (const f of [0, 1 / p.fps, 2 / p.fps, dur * 0.15, dur * 0.45, dur * 0.75, Math.max(0, dur - 1 / p.fps)]) {
                  const t = s0 + f;
                  if (t >= 0 && t < end) times.add(t);
                }
              }
            }
            for (const t of [...times].sort((a, b) => a - b)) await p.drawFrame(t, true);
            await p.drawFrame(end, true);
            const data = p.canvas.getContext('2d').getImageData(0, 0, p.canvas.width, p.canvas.height).data;
            let changed = 0;
            for (let k = 0; k < data.length; k += 4) if ([0, 1, 2, 3].some(c => Math.abs(data[k + c] - expected[k + c]) > (tolerance.channelTolerance ?? 2))) changed++;
            const fraction = changed / (data.length / 4);
            return { changedFraction: fraction, samples: times.size, fps: p.fps, ok: fraction <= (tolerance.pixelFraction ?? .001) };
          }, { direct, tolerance: motionTolerance });
          rep.motionAudit.directVsSequential = comparison;
          if (!comparison.ok) rep.motionAudit.errors.push(`Frame cuối: fresh direct so với sequential đổi ${(comparison.changedFraction * 100).toFixed(3)}% pixel; state phụ thuộc thứ tự render.`);
        } catch (e) { rep.motionAudit.errors.push('Fresh render audit: ' + e.message); }
        finally {
          await fresh.evaluate(() => window.__p?.unloadPlayer?.()).catch(() => {});
          await fresh.close().catch(() => {});
        }
      }
      rep.motionAudit.ok = rep.motionAudit.errors.length === 0;
      rep.errors.push(...rep.motionAudit.errors);
      consoleErrs.filter(m => !/Failed to load resource/.test(m)).slice(0, 3).forEach(m => rep.errors.push('console: ' + m));
      rep.ok = rep.errors.length === 0;
      return rep;
    } finally {
      if (page) {
        await page.evaluate(() => window.__p?.unloadPlayer?.()).catch(() => {});
        await page.close().catch(() => {});
      }
    }
  };

  try {
    try {
      return await runBrowserValidation(activeBrowser, fast);
    } catch (err) {
      if (!fast && /Target crashed|Page crashed/i.test(err?.message || '')) {
        log('Tab kiểm tra gặp lỗi bộ nhớ Chromium (Target crashed); tự thử lại ở chế độ tiết kiệm RAM…');
        if (!activeBrowser?.isConnected?.()) {
          await ownedBrowser?.close?.().catch(() => {});
          ownedBrowser = await launchBrowser(cfg);
          activeBrowser = ownedBrowser;
        }
        const fastRep = await runBrowserValidation(activeBrowser, true);
        fastRep.warns.push('Bỏ qua đối chiếu frame tuần tự do giới hạn bộ nhớ trình duyệt; đã xác minh đầy đủ cấu trúc, cảnh và engine.');
        return fastRep;
      }
      throw err;
    }
  } finally {
    if (ownedBrowser) await ownedBrowser.close().catch(() => {});
    if (srv) await srv.close();
  }
}
