/* Bộ điều phối: brief → kịch bản (LLM) → giọng đọc (TTS) → timeline theo bar → code (LLM) → kiểm tra + tự sửa → MP4.
   Mọi trạng thái nằm trong projects/<id>/ nên có thể dừng/chạy tiếp/sửa từng bước. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { startSpan } from './pipeline-metrics.mjs';
import { applySharedDesign, captureDesign, sharedDesignContext } from './shared-design.mjs';
import { getTemplate, templatePromptContext } from './templates/catalog.mjs';
import { compileTemplateScenes } from './templates/scene-kit.mjs';
import { UserTemplateStore, compileUserTemplate, buildUserTemplateFillPrompt, parseUserTemplateFillResponse, userTemplateRemixContext } from './user-templates.mjs';
import { BrandKitStore, brandVoicePromptBlock, materializeBrandKitMedia, ensureBrandMascotInCode } from './brand-kits.mjs';
import { spawn } from 'node:child_process';
import { chat, extractCode, extractJson, looksLikeTruncatedJson, resolveModelFor, stitchCodeContinuation, stitchJsonContinuation } from './llm.mjs';
import { ensureVoice, synthesizeAll } from './tts.mjs';
import { ELEVENLABS_DEFAULT_EN_VOICE_ID, findElevenLabsVoice, isElevenLabsVoiceId, isRemovedTtsProvider } from './vieneu-voices.mjs';
import { detectExplicitLanguageDirective, isEnglishLanguage, normalizeLanguage } from './language.mjs';
import { analyzeLines } from './deepgram.mjs';
import { energyEnvelope } from './energy.mjs';
import { buildTimeline, buildCustomVoTimeline, makeHeader, stripHeaderDecls, pacingReport, driftGate, speechRateOf, durationPlan, spokenUnits } from './timeline.mjs';
import { repeatReport, screenTextReport } from './story.mjs';
import { STORYBOARD_SYSTEM, storyboardPrompt, storyboardBiblePrompt, storyboardBatchPrompt, paletteReprompt, styleReprompt, stylePinReprompt, CODEGEN_SYSTEM, scopedCodegenSystem, collectChunkCapabilities, sharedKitPrompt, codegenPrompt, editPrompt, repairPrompt, qualityRepairPrompt, PATCH_ONLY_MIN_CHARS, runtimeApi } from './prompts.mjs';
import { validateProject, staticCheck } from './validate.mjs';
import { planChunks, assembleChunks, SHARED_CONTRACT, chunkContext, parallelChunkContext, buildSharedKitContext, sanitizeSharedKitCode, lintSceneAst, executableSource, hasSceneDefinition, topLevelFunctions, buildProgressiveBody } from './codegen.mjs';
import { captureFrames, critiqueVideo } from './critique.mjs';
import { renderProject } from './render.mjs';
import { publishMp4ToExports } from './export-dir.mjs';
import { launchBrowser } from './browser.mjs';
import { runAgentLoop, runChatTurn, determineResume } from './orchestrator.mjs';
import { askTechnique, isBrainstormOptOut } from './ai-tools.mjs';
import { applyPatches, explainPatchFailure, hasPatchBlock } from './patch.mjs';
import { getFormat } from './presets.mjs';
import { styleIds, styleById, intensityFor } from './styles.mjs';
import { styleGuideIdsFor, resolveVisualPresentation } from './style-guides.mjs';
import { normalizeMotion } from './design.mjs';
import { ENGINES, normalizeCreative, normalizeScenePlan, normalizeHolds, normalizeShots, normalizeSceneEvents, normalizeProductionKit } from './creative.mjs';
import { isEligibleVisualAsset, isAutoSearchAsset, isPure2DStyle, readVisualAssets, planRepresentations, ensureUploadedAssetsAssigned } from './representation.mjs';
import { normalizeMediaAssetPaths } from './media-path-fix.mjs';
import { normalizeSceneSetupCode } from './scene-setup-diagnostics.mjs';
import { summarizeMediaDecisions } from './media-policy.mjs';
import { enrichProjectAssets } from './media-vision.mjs';
import { ensureProjectSvglLogos } from './svgl-logos.mjs';
import { pickEngines, pinEngines } from './engines.mjs';
import { bindFactSources, extractBriefUrls, mergeDocumentsIntoResearch, researchDigest, runProjectResearch, shouldSkipAutoWebCapture, shouldSkipWebSearch } from './research.mjs';
import { documentsContextBlock, projectDocumentTexts, readProjectDocuments } from './documents.mjs';
import { CREATIVE_BRIEF_SYSTEM, creativeBriefPrompt, creativeBriefFingerprint, normalizeCreativeBrief } from './creative-brief.mjs';
import { productionReport, productionSummary } from './production.mjs';
import { NARRATIVE_SYSTEM, narrativePrompt, normalizeNarrative, segmentNarrative, reviewNarrative, reviewSpeechBudget, reviewNeedsFix, needsBudgetEdit, narrativeBudget, narrativeBudgetEditPrompt, NARRATIVE_BUDGET_EDIT_SYSTEM, applyNarrativeBudgetEdit, restoreDroppedToFloor, applyNarrative, EditorialReviewRequired, OVER_ALLOW, wantsNoTts, isCreatorShortMode } from './narrative.mjs';
import { detectUserProvidedScript, normalizeScriptGenre, resolveDefaultStyleGuide } from './script-genres.mjs';
import { normalizeCaptionStyle, resolveDefaultCaptionStyle } from './caption-styles.mjs';
import { buildEventPlan, reviewStoryboardStructure } from './event-plan.mjs';
import { timingReviewOf, fitEditorialPadding, alignTrailingHolds, timingEditContractError, TIMING_EDIT_SYSTEM } from './editorial.mjs';
import { compileAudioPlan, audioPlanKey, AUDIO_PLAN_SYSTEM } from './audio-plan.mjs';
import { lockCustomVoNarrative, ensureCustomVoRhythm } from './audio-uploads.mjs';
import { resolveProjectMusicRhythm, rhythmSummaryOf } from './audio-rhythm.mjs';
import { generateThemeAudioPlan, normalizeSfxMode } from './theme-audio.mjs';
import { recommendAudioMix } from './audio-review.mjs';
import { renderAudioStems } from './render.mjs';
import { guardVisualPatch, reviewOwner, reviewProblems, reviewScore } from './review-loop.mjs';
import { applyBriefAnswer, completeBrief, nextBriefQuestion } from './brief-intake.mjs';
import { sceneEditContext, sceneEditPrompt, guardSceneText } from './scene-edit.mjs';
import { buildRepairRequest, assertRepairScope, classifyRepair, classifyRepairProgress, uniqueRepairIssues,
  REPAIR_LIMITS, repairPromptBytes, compactVisualReviewRequest, scenesFromIssue } from './repair-context.mjs';
import { runWithConcurrency, mergeSceneCandidates, groupIssuesByScene, buildPerSceneRepairRequests } from './parallel-scene-repair.mjs';
import { editBudget, estimateEdit, budgetView, EDIT_OUTPUT_MAX } from './edit-budget.mjs';
import { beginEditTransaction, recoverEditTransaction, finishEditRollback, commitEditTransaction } from './edit-transaction.mjs';
import { compareEditVisualWarnings } from './edit-visual-regression.mjs';
import { captureEditScene, editVisionEstimate, editVisionMessages, parseEditVision } from './edit-vision.mjs';
import { createEditEvidence } from './edit-evidence.mjs';
import { sceneManifestPrompt, validateSceneManifest } from './scene-manifest.mjs';
import { compileSceneManifest } from './scene-compiler.mjs';
import { applyManualProtections } from './editor/manual-protection.mjs';
import { editorAssets, verifyEditorAsset, ingestEditorImage } from './editor/assets.mjs';
import { findProviderCallFailure, providerCallFailureMessage, shouldFallbackAfterEmptyOutput } from './provider-errors.mjs';
import { DEFAULT_REEL_PALETTE, REEL_DURATIONS, barsForDuration, validateReelPlan, buildFallbackReelPlan } from './reel/schema.mjs';
import { compileReelPlan } from './reel/compiler.mjs';
import { planReelWithDirector } from './reel/director.mjs';
import { generateReelCustomCode, buildProceduralSceneCode } from './reel/codegen.mjs';

function editValidationFingerprint(dir, format) {
  const hash = createHash('sha256').update(JSON.stringify(format || 'youtube'));
  for (const name of ['project.js', 'timeline.json', 'storyboard.json']) {
    const file = path.join(dir, name);
    hash.update(name).update('\0');
    if (fs.existsSync(file)) hash.update(fs.readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}

/* Khối skill/tài liệu MỖI PHA thật sự nạp vào prompt (grep-verify src/prompts.mjs):
   storyboard → voGuide() (prompts.mjs:168, src/prompts/vietnamese-vo-guide.md); code → runtimeApi() (195) + codegenCraft() (198);
   edit → runtimeApi() (286); validate/repair → code thuần của runtime, không nạp file nào.
   UI dùng map này để chíp "Kỹ năng" — liệt kê khối không nạp là nói dối với người dùng. */
export const PHASE_SKILLS = {
  storyboard: [{ id: 'src/prompts/vietnamese-vo-guide.md', label: 'Biên tập kịch bản & Giọng đọc' }],
  code: [{ id: 'src/prompts/studio-api.md', label: 'Đồ họa chuyển động 3D & Vector' }, { id: 'src/prompts/runtime-api.md', label: 'Tối ưu nhịp điệu khung hình' }],
  edit: [{ id: 'src/prompts/runtime-api.md', label: 'Tinh chỉnh thị giác' }],
  validate: [],
  render: [], voice: [], analyze: [], timeline: [], qa: [],
};

const isSelftest = /selftest/i.test(process.argv[1] || '');
const MAX_REPAIRS = 3;
export const MAX_DURATION = 120;   // 2 phút — trần SẢN PHẨM (chủ project hạ từ 3 phút 11/11: một phiên làm việc không gánh nổi 180 s).
                                   // Xin dài hơn vẫn chạy được nhưng bị KẸP về 120 — engine không có trần nào khác.
                                   // server clamp + UI select + build_video đều lấy số này
export const clampDuration = v => Math.min(MAX_DURATION, Math.max(10, +v || 30));
/** C5: đếm câu THẬT của kịch bản + so với trần mà thời lượng gánh nổi (cùng một nguồn số với C2:
    `durationPlan().linesMax`). Trả null khi KHÔNG có gì để so — cổng im lặng là hành vi ĐÚNG, không
    phải hỏng: project cũ chưa có wordBudget, storyboard rỗng, hay project chưa xin thời lượng đều
    phải đi qua mà không bị chặn. HÀM THUẦN (không fs, không mạng) để selftest đo được cả hai chiều. */
export function wordBudgetOf({ duration, storyboard, speechRate, language = 'vi' } = {}) {
  const scenes = (storyboard && storyboard.scenes) || [];
  const got = scenes.reduce((n, s) => n + ((s && s.lines && s.lines.length) || 0), 0);
  const d = +duration || 0;
  if (!d) return null;
  if (storyboard?.creative) {
    const creative = storyboard.creative;
    /* MỘT nguồn số với `reviewSpeechBudget`: gọi cùng `narrativeBudget` (cùng cách kẹp voiceFraction
       cho voiceover, cùng sàn/trần), thay vì `speechBudgetOf` như trước. Hai hàm khác nhau trên cùng
       một kịch bản là cổng bảo "vừa dải" trong khi hàng rào báo thiếu lời — đúng kiểu mâu thuẫn đã
       đốt hai lượt dựng tay. */
    const plan = narrativeBudget({ narration: creative.narration, voiceFraction: creative.voiceFraction },
      { duration: d, language, rate: speechRate?.lines >= 7 ? speechRate : null });
    const units = scenes.reduce((n, s) => n + (s.lines || []).reduce((a, l) => a + spokenUnits(l.say || l.text), 0), 0);
    const excess = Math.max(0, units - plan.textBudget);
    return { ...plan, kind: 'speech-seconds', got: units, want: plan.textBudget,
      estimatedSpeechSeconds: +(units / plan.spokenUnitsPerSec).toFixed(3),
      /* `cut` từng bị KHÓA ở 0 cho MỌI project v4, trong khi wordGate chỉ nổ khi `cut > 0` — nên cổng
         C5 chết im đúng với kiểu project mà nó sinh ra để chặn. Đo 17/10: over 1.47, cut 0, video 44,9s
         vẫn được dựng. cut là SỐ ĐƠN VỊ phải bỏ, cutSeconds là giây lời tương ứng. */
      over: plan.textBudget ? +(units / plan.textBudget).toFixed(2) : 0,
      cut: excess, cutSeconds: +(excess / plan.spokenUnitsPerSec).toFixed(2) };
  }
  if (!got) return null;
  const plan = durationPlan({ duration: d, language, rate: speechRate || null });
  const want = +plan.linesMax || 0;
  if (!want) return null;
  return { want, got, over: +(got / want).toFixed(2), cut: Math.max(0, got - want) };
}
const HEX = /^#[0-9a-f]{6}$/i;
/* CỔNG SHIP MỘT NGUỒN (P0, 12/10). Trước đây hai cổng (trôi thời lượng + lỗi bố cục) chỉ sống trong
   PRE.render_video — tức chỉ đường AGENT bị chặn. Nút Render trên UI và CLI gọi thẳng Agent.render() và
   đi vòng qua: build 20261012-103534 xin 30 s ra 37.5 s (+25 %), rail đã từ chối đúng, mà out.mp4 9.2 MB
   vẫn tồn tại. Một hàm duy nhất quyết định; tool chỉ được THÊM lời khuyên, không được quyết khác.
   18/10: dải THỪA lời của cổng này = OVER_ALLOW (50 %), ĐÚNG bằng ngưỡng authoring. Giữ 15 % ở đây thì
   một bản lời được hệ thống cho đi thẳng trong dải 50 % vẫn dựng xong, mang video ra, rồi đâm vào tường
   ngay bước cuối — và người dùng đã bấm "giữ nguyên nội dung, chấp nhận video dài hơn" mà vẫn bị chặn
   là vòng lặp không lối ra (đúng cái lỗi đã buộc wordGate phải có nhánh tha). Phía THIẾU lời vẫn 15 % và
   force KHÔNG vượt được: video ngắn hơn đơn hàng là lỗi thật, owner chốt 17/10. */
export const UNDER_SHIP_ALLOW = .15;
export function renderBlock(m = {}, { force = false } = {}) {
  if (m?.customVo?.segments?.length) return null;
  const dv = m.durationDrift;
  const notice = m.timingReview?.durationNotice;
  const reviewedOverrun = m.planningVersion === 4 && dv?.pct > 0 && m.timingReview?.status === 'pass'
    && notice?.want === dv.want && Math.abs(notice?.got - dv.got) < .05;
  /* Lời tha của người dùng: họ đã bấm "giữ nguyên nội dung, chấp nhận video dài hơn" cho bản lời này.
     KHÔNG được chỉ key theo `wordBudget.got` — stageTimeline ĐẾM LẠI wordBudget theo tốc đọc thật
     (đo thật 17/10: cùng một kịch bản, got 129 → 138 sau khi có WAV), nên key đơn vị một mình sẽ chặn
     ngay cái video mà người dùng vừa chấp nhận. Hai dấu hiệu đủ để tha: đúng bản lời (units khớp), hoặc
     video đo được không dài hơn mức họ đã thấy (`durationWaiver.film`). Kịch bản viết lại thì
     stageStoryboard đã xoá lời tha, nên không có chuyện tha hộ một nội dung chưa ai duyệt.
     force cũng mở phía THỪA: chữ "force" trong tool schema đã được định nghĩa là "NGƯỜI DÙNG đã nói rõ
     chấp nhận". */
  const waiver = m.durationWaiver || {};
  const accepted = dv?.pct > 0 && (force === true || (+waiver.units > 0
    && (+waiver.units === +(m.wordBudget?.got || 0) || (+waiver.film > 0 && +dv.got <= +waiver.film + .5))));
  if (dv && dv.want && dv.got && !reviewedOverrun && !accepted) {
    const allow = dv.pct > 0 ? OVER_ALLOW : UNDER_SHIP_ALLOW;
    if (Math.abs(dv.pct) > allow)
      return { code: 'drift', msg: dv.pct > 0 && m.planningVersion === 4
        ? `video ${dv.got}s / xin ${dv.want}s (+${Math.round(dv.pct * 100)}%, ngoài ngưỡng 50% của đơn hàng): đây là quyết định của bạn — bấm "giữ nguyên nội dung, chấp nhận video dài hơn" (hoặc xuất với force) để đi đúng bản này, hoặc cắt lời bằng write_storyboard; không tạo lại TTS chỉ để rút giây`
        : `thời lượng lệch ${Math.round(dv.pct * 100)}% (${dv.got}s so với ${dv.want}s, lý do ${dv.why}) — write_storyboard rồi chạy lại; đây là lỗi nội dung nên force KHÔNG vượt được` };
  }
  if (!m.validation?.ok) return { code: 'unvalidated', msg: 'chưa validate PASS — gọi check_project trước' };
  if (m.validation.motionAudit?.ok === false) return { code: 'motion', msg: 'motion/seek FAIL — sửa state rồi check_project; force không vượt lỗi thực thi' };
  if (!m.validation.motionAudit) return { code: 'motion_unreviewed', msg: 'Project chưa có kiểm tra seek/order mới — gọi check_project trước khi xuất MP4 (giữ nguyên lời/timeline)' };
  const left = m.validation.lawLeft || 0;
  if (left && !force) return { code: 'law', left, msg: `còn ${left} lỗi chất lượng chưa sửa được` };
  return null;
}
/* BÙ THỜI LƯỢNG BẰNG TỐC ĐỘ ĐỌC (18/10). Chỉ số giây LỜI mới co giãn được: video = lời + lưới, mà
   lưới (lead/tail/gap/làm tròn) là thứ người dùng nhìn thấy có chủ đích, không được vặn. Nên hệ số
   tempo tính trên phần lời: speech' = speech − (got − want) ⇒ tempo = speech / speech'.
   NGƯỠNG: dưới 2% thì để yên (dao động của chính ffmpeg/TTS), trên TEMPO_LIMIT thì KHÔNG bù — cái đó
   là thừa chữ, phải xử bằng chữ (một lượt cắt + ba nút), không được biến giọng thành máy bắn tia. */
export const TEMPO_MIN_PCT = .02, TEMPO_MAX_FACTOR = .18;
export function tempoCorrection({ want, got, speech, appliedFor, units, minFactor = 0.92 } = {}) {
  const w = +want, g = +got, s = +speech;
  if (!(w > 0) || !(g > 0) || !(s > 0)) return null;
  const pct = (g - w) / w;
  if (Math.abs(pct) <= TEMPO_MIN_PCT) return null;
  if (appliedFor != null && +appliedFor === +units) return null;   // đã bù cho ĐÚNG bản lời này, không lặp
  const f = s / (s - (g - w));
  if (!Number.isFinite(f) || f <= 0) return null;
  if (f < minFactor) {
    if (minFactor >= 1) return { skipped: 'keep-energetic-pace', pct: +pct.toFixed(3), factor: +f.toFixed(3) };
    return { tooBig: true, pct: +pct.toFixed(3), factor: +f.toFixed(3) };
  }
  if (Math.abs(f - 1) > TEMPO_MAX_FACTOR) return { tooBig: true, pct: +pct.toFixed(3), factor: +f.toFixed(3) };
  return { factor: +f.toFixed(3), pct: +pct.toFixed(3), speech: +s.toFixed(2), want: w, got: +g.toFixed(2) };
}

/* Trần chi phí cho VÒNG TỰ SỬA (P0). N2 mở revise/check tới 5 lượt khi số đo còn GIẢM, nhưng "còn giảm"
   không được phép nghĩa là "đốt tiếp": build 122209 chi 430.9k token chỉ riêng repair (55 % cả build).
   Chỉ áp label repair|edit — codegen và kịch bản là sản xuất, không phải sửa lỗi. */
export const REPAIR_TOKEN_BUDGET = 1000000;
/* File dài hơn ngưỡng này thì lượt sửa CHỈ được trả patch (xem PATCH_ONLY_MIN_CHARS trong prompts.mjs). */
export const patchOnlyFor = body => String(body || '').length > PATCH_ONLY_MIN_CHARS;
export function overBudget(cfg, m, label = 'repair') {
  if (label !== 'repair' && label !== 'edit') return false;
  const cap = +cfg?.repairTokenBudget || +cfg?.router?.repairTokenBudget || REPAIR_TOKEN_BUDGET;
  const cost = m?.cost || {};
  return (cost.autoRepair ?? cost.selfRepair ?? 0) >= cap;
}
/* Cảnh báo ĐO được từ code mà model vẫn né được nếu chỉ ghi ra log (đợt 1.5, mở rộng đợt 1.6)
   — thêm cổng trong web/runtime.js thì thêm chuỗi ở đây; selftest chặn lệch danh sách.
   Hai nhóm: CHUYỂN ĐỘNG (camera/ngân sách/nối tiếng) và BỐ CỤC (chữ vô hình, chữ bị phụ đề che).
   Cả hai đều sửa được bằng code cảnh mà KHÔNG phải đổi lời thoại/timeline, nên cùng một vòng tự sửa. */
const LAW_MOTION = [
  'Camera điện ảnh có sẵn',      // ≥ một nửa số cảnh phải gọi cam()
  'Ngân sách nhấn',              // quá trần cú level 5 / level ≥3
  'không cảnh nào để thở',       // mọi cảnh đều có cú đập
  'Cú đập chỉ nghe, không thấy', // cue đập mà project không khai hit
  'Nối hình–tiếng',              // hit lệch giờ cue quá dung sai
  'An toàn nhạy sáng',           // >3 cú có flash trong 1 giây
  'Thứ bậc: cú level 5',         // cú mạnh nhất đặt ở cảnh cường độ thấp
  'Cú đập lớn không có dip',     // level ≥4 mà nền không nhường chỗ (đợt 3)
  'Tiếng bùm ở mọi mở cảnh',     // boom/punch rơi vào ≥ một nửa ranh giới cảnh trong khi hình không đập
  'KHÔNG gọi R.energy',          // giọng có envelope mà hình không thở theo (đợt 4)
];
const LAW_LAYOUT = [
  'nằm ngoài khung',             // chữ của cảnh vẽ trọn ngoài canvas = vô hình
  'CẮT CỤT',                     // chữ ĐỨNG YÊN bị mép khung ăn mất một phần (build thật 203844 cảnh 7)
  'ĐÈ NHAU',                     // hai chữ cùng tô lên một vùng điểm ảnh (máy đo mask, đợt 5)
  'bị dải phụ đề che',           // pill phụ đề runtime đè lên nhãn của cảnh
  'HỞ NỀN',                      // camera kéo nền ra khỏi khung → dải trong suốt ở mép (báo cáo 182836)
  'KHUNG TRỐNG',                 // hộp có viền mà ruột trơn, không chữ không đồ hoạ (P2, đo điểm ảnh)
  'ĐÈ ĐỒ HOẠ',                   // chữ gần như cùng độ sáng với đúng thứ nằm dưới nó (P2, đo điểm ảnh)
  'CHỮ BỊ UI CHE',               // nhãn đứng yên rơi vào vùng app vẽ đè (P3, đo từ PROJECT.ui — KHÔNG phải PROJECT.safe)
  'UI treatment chưa dùng kit',  // cảnh khai treatment ui nhưng tự dựng panel bằng V.html (model smoke 094937)
];
export const QUALITY_LAW = [...LAW_MOTION, ...LAW_LAYOUT];
export const qualityLawHits = warns => (warns || []).filter(w => QUALITY_LAW.some(k => w.includes(k)));

/* Model trả lời bằng LỜI ("gửi giúp nội dung project.js…") thay vì code: extractCode không thấy khối ```js
   thì bê nguyên câu trả lời ra, và bên gọi ghi thẳng vào project.js — cùng nhà với lỗi F1 (khối patch JSON
   rơi vào nhánh "viết lại cả file"). Chặn ở đây bằng cách thử parse JS thật, vì prose thì parse không được
   còn code thật thì luôn parse được. Trả lời kiểu này thường gặp ở model nhẹ qua router. */
/* P6: MỘT DÒNG SỐ ĐO CHO MỖI BUILD. Trước đây mỗi số nằm ở một trường riêng (durationDrift, validation,
   cost, script, qa) nên không so được giữa hai đời harness — muốn có ngưỡng thì phải có baseline,
   muốn có baseline thì phải có một dòng. Hàm THUẦN, chỉ đọc meta: không tự đo thêm gì, nên không bao
   giờ bịa số — thiếu nguồn nào thì trường đó là null/0 và nhìn ra ngay là thiếu. */
export function metricsOf(m) {
  const v = m.validation || {}, mo = v.motion || {}, c = m.cost || {}, dd = m.durationDrift || {};
  const sc = m.script || {}, r = m.render || {}, q = m.qa || {}, cr = m.critique || {}, sy = m.syllables || {};
  const num = x => (x == null || !Number.isFinite(+x) ? null : +x);
  return {
    want: num(dd.want ?? m.duration), got: num(dd.got ?? v.dur),
    /* `durationDrift.pct` là PHÂN SỐ (driftGate đổi nó với tolerance .10, còn renderBlock tha phía THỪA
       tới OVER_ALLOW 50 % và phía THIẾU ở UNDER_SHIP_ALLOW 15 %), còn
       dòng này tự gọi là Pct — nhân 100 ở đây để tên và đơn vị khớp nhau. Baseline mock đo ra lỗi này
       ngay lần chạy đầu: want 120 got 30 in thành "-1 %" trong khi thật ra là thiếu 75 %. */
    driftPct: num(dd.pct == null ? null : dd.pct * 100),
    scenes: num(v.scenes), lines: num(sy.lines),
    errors: (v.errors || []).length, warns: (v.warns || []).length, lawLeft: num(v.lawLeft),
    cam: num(mo.cam) || 0, clock: num(mo.clock) || 0, prim: num(mo.prim) || 0, hand: num(mo.hand) || 0,
    repeatMax: num(sc.repeat && sc.repeat.max), unexplained: num(sc.screen && sc.screen.unexplained),
    rounds: { code: (c.rounds && c.rounds.code) || 0, repair: (c.rounds && c.rounds.repair) || 0, edit: (c.rounds && c.rounds.edit) || 0 },
    tries: { drift: (m.driftTries || []).length, law: (m.lawTries || []).length },
    tokens: { into: num(c.into) || 0, out: num(c.out) || 0, selfRepair: num(c.selfRepair) || 0 },
    critic: Array.isArray(cr.problems) ? cr.problems.length : null,
    qa: q.ok == null ? null : !!q.ok,
    mp4: r.size ? { seconds: num(r.seconds), size: num(r.size), width: num(r.width), height: num(r.height) } : null,
    model: m.model || null, canvas: v.canvas || null, at: new Date().toISOString(),
  };
}

export const looksLikeCode = s => {
  const t = String(s || '').trim();
  if (t.length < 24 || hasPatchBlock(t) || !/\b(?:const|let|var|function|class)\b|\b(?:PROJECT|SCENES)\s*=/.test(executableSource(t))) return false;
  try { new vm.Script(t, { filename: 'candidate.js' }); return true; } catch { return false; }
};

/** Append locally materialized SVGL brand logo files under projectDir/logos without duplicating entries. */
function appendProjectSvglLogos(dir, assets) {
  const svglLogosDir = path.join(dir, 'logos');
  if (!fs.existsSync(svglLogosDir)) return;
  for (const f of fs.readdirSync(svglLogosDir)) {
    if (!assets.some(a => a && a.file === `logos/${f}`)) {
      assets.push({ id: `svgl-${path.parse(f).name}`, kind: 'image', role: 'logo', file: `logos/${f}`, description: `${path.parse(f).name} brand logo` });
    }
  }
}

export function slugify(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'video';
}
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14).replace(/^(\d{8})(\d{6})$/, '$1-$2');
const writeJson = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2));
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

export function availableFonts(cfg) {
  try {
    const dir = path.join(cfg.root, 'assets', 'fonts'), manifest = readJson(path.join(dir, 'fonts.json'));
    const k = Object.keys(manifest).filter(name => typeof manifest[name]?.file === 'string' && fs.existsSync(path.join(dir, manifest[name].file)));
    if (k.length) return [...['Geist', 'Inter'].filter(x => k.includes(x)), ...k.filter(x => !['Geist', 'Inter'].includes(x))];
  } catch { /* chưa tải font */ }
  return ['Unbounded'];
}

/** Chọn điểm nối cho project dở theo artefact ĐANG CÓ trên đĩa, ưu tiên bước RẺ NHẤT còn thiếu.
    HÀM THUẦN: `has(name) → boolean` do caller đọc đĩa, `meta` do caller đọc meta.json — không fs, không
    mạng, nên test được cả bốn nhánh mà không cần Chromium. Lý do không đọc `meta.status`: status là nhãn
    của pha CUỐI CÙNG chạy xong, không nói thứ gì đang nằm trên đĩa (đo 13/10: 8 project kẹt mang nhãn
    created/storyboard/analyze/code, trong đó `analyze` đã có timeline.json còn `code` đã có project.js).
    `validate` đứng cuối chuỗi ưu tiên vì project.js đã nằm đó mà còn sinh code lại = đốt ~180k token
    cho thứ đã có (đo build 20261012-081043: selfRepair 159k trên code cũ vẫn còn tốt).
    `vo/` tự nó KHÔNG phải bằng chứng "đã có tiếng": TTS chết giữa đường vẫn để lại thư mục vo/ với vài
    WAV, dấu chứng thật là meta.syllables (stageAnalyze ghi) hoặc meta.pacing (stageTimeline ghi) — hai
    pha đó chỉ chạy được SAU khi đọc giọng xong. */
export function resumeFrom(meta, has) {
  const m = meta || {};
  if (!has('project.js')) {
    if (!has('storyboard.json')) return 'storyboard';
    if (!has('vo') || !(m.syllables || m.pacing)) return 'tts';
    return 'code';
  }
  return 'validate';
}

/** Chuẩn hóa + kiểm tra JSON kịch bản do LLM trả về. Ném lỗi mô tả được để gửi lại LLM sửa. */
/* Lớp hoàn thiện hình — trần số nằm ở runtime (_finish): vignette tối đa .18 vì trên đó cổng HỞ NỀN
   bắt đầu báo sai. Ở đây chỉ chuẩn hoá: ba số 0..1, tint phải là mã màu, không đủ thì null. */
function normalizeFinish(f) {
  if (!f || typeof f !== 'object') return null;
  const n = v => Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : 0;
  const grain = n(f.grain), vignette = n(f.vignette), grade = n(f.grade);
  if (!grain && !vignette && !grade) return null;
  return { grain, vignette, grade, ...(HEX.test(f.tint || '') ? { tint: f.tint } : {}) };
}
export function normalizeStoryboard(raw, { fonts, language, brief='', assets=[], design=null, format='youtube' }) {  if (!raw || !Array.isArray(raw.scenes) || raw.scenes.length < 1) throw new Error('Kịch bản cần ít nhất 1 cảnh trong "scenes"');
  raw = applySharedDesign(raw, design);
  const creative = raw.creative ? normalizeCreative(raw.creative) : null;
  const pal = raw.palette || {}, def = { ink: '#11131B', paper: '#F2F0E8', accent1: '#3159EB', accent2: '#A6F0DB', accent3: '#C3B9A6' };
  const palette = Object.fromEntries(Object.entries(def).map(([k, v]) => [k, HEX.test(pal[k] || '') ? pal[k] : v]));
  const num = (v, a, b, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(b, Math.max(a, +v)) : d);
  const scenes = raw.scenes.slice(0, 24).map((s, k) => {
    const lines = (creative?.narration === 'none' ? [] : Array.isArray(s.lines) ? s.lines : []).slice(0, 12).map(l => (typeof l === 'string' ? { text: l } : l))
      .filter(l => l && typeof l.text === 'string' && l.text.trim()).map(l => ({ ...(l.id ? { id: String(l.id).slice(0, 80) } : {}), text: l.text.trim(), say: (l.say || '').trim() || l.text.trim(), gap: num(l.gap, .1, 1.5, .25), on: (l.on || '').trim().slice(0, 80) }));
    if (!lines.length && !creative) throw new Error(`Cảnh ${k + 1} không có câu thoại nào`);
    const holds = normalizeHolds(s.holds);
    const planning = creative?.planningVersion === 4 ? { utteranceIds: (Array.isArray(s.utteranceIds) ? s.utteranceIds : []).map(String),
      shots: normalizeShots(s.shots), events: normalizeSceneEvents(s.events) } : {};
    const props = s.templateProps && typeof s.templateProps === 'object' && !Array.isArray(s.templateProps) ? s.templateProps : {};
    const templateProps = { ...Object.fromEntries(['headline','subhead','stat','label','cta','leftLabel','rightLabel','verdict'].filter(key => typeof props[key] === 'string').map(key => [key, props[key].slice(0, 480)])),
      ...Object.fromEntries(['steps','leftPoints','rightPoints'].filter(key => Array.isArray(props[key])).map(key => [key, props[key].filter(x => typeof x === 'string').slice(0, 3).map(x => x.slice(0, 240))])) };
    return { ...planning, ...(typeof s.templateType === 'string' ? { templateType: s.templateType.slice(0, 40), templateProps } : {}), ...(creative ? { dur: num(s.dur, .1, 120, 5), tail: num(s.tail, 0, 10, .3), holds, render_plan: normalizeScenePlan(s.render_plan) } : {}), name: String(s.name || `Cảnh ${k + 1}`).slice(0, 60), bars: s.bars ? Math.round(num(s.bars, 1, 6, 3)) : undefined, lead: num(s.lead, creative ? 0 : .3, 4, creative ? .15 : k === 0 ? .75 : .6), visual: String(s.visual || '').slice(0, 1500), sfx: String(s.sfx || '').slice(0, 300), bgm: String(s.bgm || '').slice(0, 300), style: String(s.style || '').slice(0, 120), transition: String(s.transition || '').slice(0, 200), beat: String(s.beat || '').slice(0, 40), intensity: intensityFor(s.beat, s.intensity), camera: String(s.camera || '').slice(0, 140), number: String(s.number || '').slice(0, 120), metaphor: String(s.metaphor || '').slice(0, 200), choreography: String(s.choreography || '').slice(0, 1200), continuity: s.continuity && typeof s.continuity === 'object' ? s.continuity : null, lines };
  });
  /* style_id remains an open concept name. Optional reference guides supply concrete craft;
     visual_direction can still inherit legacy style defaults or the model's explicit direction. */
  const rawSt = String(raw.style_id || '').trim();
  const stCut = rawSt.length > 360 ? rawSt.lastIndexOf(' ', 360) : -1;
  const st = (rawSt.length > 360 ? rawSt.slice(0, stCut >= 240 ? stCut : 360).trim() : rawSt) || null;
  const sv = styleById(st) || {}, vd = (raw.visual_direction && typeof raw.visual_direction === 'object') ? raw.visual_direction : {};
  const arr = v => (Array.isArray(v) ? v : (v ? String(v).split(/[,;\n]/) : [])).map(x => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, 6);
  const visual_direction = {
    shape_language: String(vd.shape_language || sv.shape || '').slice(0, 300),
    motion_language: String(vd.motion_language || sv.motion || '').slice(0, 300),
    transition_language: String(vd.transition_language || sv.transition || '').slice(0, 200),
    avoid: arr(vd.avoid || sv.avoid),
  };
  const normalized = {
    title: String(raw.title || 'Video').slice(0, 80), hud: String(raw.hud || raw.title || 'Video').slice(0, 28), language,
    bpm: Math.round(num(raw.bpm, creative ? 40 : 100, creative ? 220 : 140, 100)), font: fonts.includes(raw.font) ? raw.font : fonts[0], palette, scenes, design_system: String(raw.design_system || '').slice(0, 900),
    style_id: st, style_name: String(raw.style_name || sv.name || st || "").slice(0, 180) || null, visual_direction,
    style_guides: styleGuideIdsFor(raw),
    motion: { ...normalizeMotion(raw.motion, scenes, palette), ...(creative ? { version: 3, material: String(raw.motion?.material || 'custom').slice(0, 120) } : {}) },
    ...(creative ? { creative, ...(creative.planningVersion === 4 ? { productionKit: normalizeProductionKit(raw.productionKit) } : {}) } : {}),
    motif: String(raw.motif || '').slice(0, 200),
    /* Lớp hoàn thiện hình: CHỈ chấp nhận ba số 0..1 và màu tint hợp lệ. Thiếu thì null — runtime coi
       null là "không vẽ gì", nên project cũ ra ảnh y hệt. Model không tự đặt con số nào khác. */
    finish: normalizeFinish(raw.finish),
    /* Luận điểm + cung chốt TRƯỚC khi viết cảnh (mục 0 của explainer-style): mỗi cảnh phải phục vụ một bước.
       Đây là whitelist — không thêm hai trường này thì model có trả đúng cũng bị ném ở đây. */
    thesis: String(raw.thesis || '').slice(0, 240),
    arc: (Array.isArray(raw.arc) ? raw.arc : []).map(x => String(x).trim().slice(0, 160)).filter(Boolean).slice(0, 24),
  };
  const f=getFormat(format);
  return applySharedDesign(creative?planRepresentations(normalized,{brief,assets,aspect:f.w/f.h}):normalized, design);
}

const V4_REQUIRED_PLAN_FIELDS = [
  'focalEntity',
  'meaningBefore',
  'meaningAfter',
  'visibleEvent',
  'cameraPurpose',
  'composition',
  'acceptanceFrame',
];

function fillRequiredPlanFields(target, fallbackPlan, scene, sceneIdx) {
  let filled = 0;
  const baseName = String(scene.name || `Cảnh ${sceneIdx + 1}`).trim();
  const baseVisual = String(scene.visual || scene.choreography || baseName).trim().slice(0, 180);
  const defaults = {
    focalEntity: target.focal || fallbackPlan?.focalEntity || baseName,
    meaningBefore: fallbackPlan?.meaningBefore || `Trạng thái mở đầu của ${baseName}`,
    meaningAfter: fallbackPlan?.meaningAfter || `Thông điệp chính sau ${baseName}`,
    visibleEvent: target.animation || fallbackPlan?.visibleEvent || baseVisual || `Hiển thị ${baseName}`,
    cameraPurpose: fallbackPlan?.cameraPurpose || String(scene.camera || '').trim() || 'Giữ khung hình rõ trọng tâm và nhịp chuyển động ổn định',
    composition: target.construction || fallbackPlan?.composition || `Bố cục rõ thứ bậc thị giác cho ${baseName}`,
    acceptanceFrame: fallbackPlan?.acceptanceFrame || `Khung hình hoàn chỉnh thể hiện rõ ${baseName}`,
  };
  for (const key of V4_REQUIRED_PLAN_FIELDS) {
    if (typeof target[key] !== 'string' || !target[key].trim()) {
      target[key] = String(defaults[key] || baseName).slice(0, 900);
      filled++;
    }
  }
  return filled;
}

function shotsNeedNormalization(shots) {
  let end = 0;
  const seen = new Set();
  for (const shot of shots) {
    if (!shot.id || seen.has(shot.id) || !Number.isFinite(shot.from) || !Number.isFinite(shot.to)
        || Math.abs(shot.from - end) > 0.001 || shot.to <= shot.from || shot.to > 1) {
      return true;
    }
    seen.add(shot.id);
    end = shot.to;
  }
  return Math.abs(end - 1) > 0.001;
}

function scaleSceneShotsToSpan(scene, lo, hi, fallbackId) {
  const srcShots = Array.isArray(scene?.shots) && scene.shots.length > 0
    ? scene.shots
    : [{ ...(scene?.render_plan || {}), id: fallbackId, from: 0, to: 1 }];
  const span = Math.max(0.01, hi - lo);
  const count = srcShots.length;
  return srcShots.map((s, idx) => {
    const rawFrom = Number.isFinite(Number(s?.from)) ? Number(s.from) : idx / count;
    const rawTo = Number.isFinite(Number(s?.to)) ? Number(s.to) : (idx + 1) / count;
    const f = Math.max(0, Math.min(1, rawFrom));
    const t = Math.max(f + 0.01, Math.min(1, rawTo));
    return {
      ...s,
      id: String(s?.id || `${fallbackId}-${idx + 1}`).trim(),
      from: Number((lo + f * span).toFixed(4)),
      to: idx === count - 1 ? Number(hi.toFixed(4)) : Number((lo + t * span).toFixed(4)),
    };
  });
}

function mergeTwoScenesPreservingOrder(first, second, host, mergedIdx, uttUnits) {
  const durA = Number(first?.dur);
  const durB = Number(second?.dur);
  const wA = durA > 0
    ? durA
    : Math.max(1, (first?.utteranceIds || []).reduce((acc, id) => acc + (uttUnits.get(String(id)) || 4), 0));
  const wB = durB > 0
    ? durB
    : Math.max(1, (second?.utteranceIds || []).reduce((acc, id) => acc + (uttUnits.get(String(id)) || 4), 0));
  const split = Math.min(0.85, Math.max(0.15, Number((wA / (wA + wB)).toFixed(4))));

  const shots = [
    ...scaleSceneShotsToSpan(first, 0, split, `s${mergedIdx + 1}-a`),
    ...scaleSceneShotsToSpan(second, split, 1, `s${mergedIdx + 1}-b`),
  ];
  const mergedVisual = [first?.visual, second?.visual]
    .map(v => String(v || '').trim())
    .filter((v, i, arr) => v && arr.indexOf(v) === i)
    .join(' -> ');
  const mergedChoreo = [first?.choreography, second?.choreography]
    .map(v => String(v || '').trim())
    .filter((v, i, arr) => v && arr.indexOf(v) === i)
    .join(' -> ');
  const mergedEvents = [
    ...(Array.isArray(first?.events) ? first.events : []),
    ...(Array.isArray(second?.events) ? second.events : []),
  ];

  const base = { ...(host || first) };
  base.utteranceIds = [...(first?.utteranceIds || []), ...(second?.utteranceIds || [])];
  if (durA > 0 || durB > 0) {
    base.dur = Number(((durA > 0 ? durA : 0) + (durB > 0 ? durB : 0)).toFixed(2));
  }
  if (mergedVisual) base.visual = mergedVisual;
  if (mergedChoreo) base.choreography = mergedChoreo;
  if (mergedEvents.length > 0) base.events = mergedEvents;
  base.shots = shots;
  return base;
}

function mergeSameBeatMicroScenes(scenes, normNarr, archetype) {
  const arch = String(archetype || '').toLowerCase();
  if (arch.includes('creator_short') || arch.includes('quahd-short')) return { scenes, merged: 0 };
  const beats = Array.isArray(normNarr?.beats) ? normNarr.beats : [];
  if (!beats.length || scenes.length <= beats.length) return { scenes, merged: 0 };

  const uttToBeat = new Map();
  for (const beat of beats) {
    const bid = String(beat?.id || '').trim();
    if (!bid) continue;
    for (const uid of (beat?.utteranceIds || [])) {
      uttToBeat.set(String(uid), bid);
    }
  }
  if (uttToBeat.size === 0) return { scenes, merged: 0 };

  const uttUnits = new Map((normNarr?.utterances || []).map(u => [String(u.id), spokenUnits(u.say || u.text || '')]));
  const beatListOf = s => (Array.isArray(s?.utteranceIds) ? s.utteranceIds : []).map(id => uttToBeat.get(String(id))).filter(Boolean);
  const singleBeatOf = s => {
    const bs = beatListOf(s);
    if (!bs.length) return null;
    return bs.every(b => b === bs[0]) ? bs[0] : null;
  };
  const firstBeatOf = s => beatListOf(s)[0] || null;
  const lastBeatOf = s => {
    const bs = beatListOf(s);
    return bs.length ? bs[bs.length - 1] : null;
  };
  const isSplinter = s => {
    if (!s || s.template) return false;
    const ids = Array.isArray(s.utteranceIds) ? s.utteranceIds : [];
    if (ids.length !== 1) return false;
    return (uttUnits.get(String(ids[0])) ?? 0) <= 9;
  };

  let cur = scenes.slice();
  let merged = 0;
  let changed = true;
  while (changed && cur.length > beats.length) {
    changed = false;
    for (let i = 0; i < cur.length; i++) {
      const s = cur[i];
      if (!isSplinter(s)) continue;
      const sBeat = singleBeatOf(s);
      if (!sBeat) continue;
      const prev = i > 0 ? cur[i - 1] : null;
      const next = i + 1 < cur.length ? cur[i + 1] : null;
      if (prev && !prev.template && lastBeatOf(prev) === sBeat) {
        cur.splice(i - 1, 2, mergeTwoScenesPreservingOrder(prev, s, prev, i - 1, uttUnits));
        merged++;
        changed = true;
        break;
      }
      if (next && !next.template && firstBeatOf(next) === sBeat) {
        cur.splice(i, 2, mergeTwoScenesPreservingOrder(s, next, next, i, uttUnits));
        merged++;
        changed = true;
        break;
      }
    }
  }
  return { scenes: cur, merged };
}

/** Auto-repair v4 storyboard structure & canonical utterance placement for cross-provider tolerance. */
export function repairStoryboardV4(sb, narrative) {
  if (!narrative || !sb || !Array.isArray(sb.scenes) || !sb.scenes.length) {
    return { storyboard: sb, repairs: [] };
  }
  const out = { ...sb, scenes: sb.scenes.map(s => ({ ...s })) };
  const repairs = [];
  const normNarr = normalizeNarrative(narrative);

  if (!out.creative || out.creative.planningVersion !== 4) {
    out.creative = normalizeCreative({
      ...(out.creative || {}),
      planningVersion: 4,
      narration: out.creative?.narration || normNarr.narration,
      voiceFraction: out.creative?.voiceFraction ?? normNarr.voiceFraction,
      audience: out.creative?.audience || normNarr.audience,
      premise: out.creative?.premise || normNarr.viewerQuestion,
      narrative: out.creative?.narrative || normNarr.takeaway,
    });
    repairs.push('bổ sung creative.planningVersion=4');
  }
  if (!out.productionKit) {
    out.productionKit = normalizeProductionKit({});
  }

  const canonIds = (normNarr.utterances || []).map(u => u.id);
  const canonByText = new Map((normNarr.utterances || []).map(u => [String(u.text || '').trim().toLowerCase(), u.id]));
  const canonSet = new Set(canonIds);

  if (canonIds.length === 0) {
    let cleared = false;
    out.scenes = out.scenes.map(s => {
      if ((s.utteranceIds && s.utteranceIds.length) || (s.lines && s.lines.length)) cleared = true;
      return { ...s, utteranceIds: [], lines: [] };
    });
    if (cleared) repairs.push('căn lại utteranceIds rỗng theo narrative không thoại');
  } else {
    const currentFlat = out.scenes.flatMap(s => Array.isArray(s.utteranceIds) ? s.utteranceIds.map(String) : []);
    const matchesCanonical = currentFlat.length === canonIds.length && currentFlat.every((uid, i) => uid === canonIds[i]);
    if (!matchesCanonical) {
      const assigned = new Map();
      out.scenes.forEach((scene, si) => {
        const ids = Array.isArray(scene.utteranceIds) ? scene.utteranceIds.map(String) : [];
        for (const uid of ids) {
          if (canonSet.has(uid) && !assigned.has(uid)) assigned.set(uid, si);
        }
        if (!ids.length && Array.isArray(scene.lines)) {
          for (const line of scene.lines) {
            const byId = line?.id && canonSet.has(String(line.id)) ? String(line.id) : null;
            const byText = !byId ? canonByText.get(String(line?.text || '').trim().toLowerCase()) : null;
            const matched = byId || byText;
            if (matched && !assigned.has(matched)) assigned.set(matched, si);
          }
        }
      });
      const sceneIdx = canonIds.map((uid, i) => {
        if (assigned.has(uid)) return assigned.get(uid);
        return Math.min(out.scenes.length - 1, Math.floor((i / canonIds.length) * out.scenes.length));
      });
      for (let i = 1; i < sceneIdx.length; i++) {
        if (sceneIdx[i] < sceneIdx[i - 1]) sceneIdx[i] = sceneIdx[i - 1];
      }
      out.scenes.forEach(s => { s.utteranceIds = []; });
      canonIds.forEach((uid, i) => {
        out.scenes[sceneIdx[i]].utteranceIds.push(uid);
      });
      repairs.push('căn lại utteranceIds theo đúng thứ tự narrative');
    }
    const microMerge = mergeSameBeatMicroScenes(out.scenes, normNarr, out.creative?.archetype);
    if (microMerge.merged > 0) {
      out.scenes = microMerge.scenes;
      repairs.push('gộp cảnh thoại quá ngắn vào cùng beat liền mạch');
    }
  }

  let repairedEventAnchor = false;
  let filledFieldsCount = 0;
  let normalizedShotsFlag = false;

  out.scenes.forEach((scene, si) => {
    if (Array.isArray(scene.events)) {
      scene.events = scene.events.map(ev => {
        if (ev?.anchor?.utteranceId && !canonSet.has(ev.anchor.utteranceId)) {
          repairedEventAnchor = true;
          if (scene.utteranceIds?.length) {
            const { unit: _dropUnit, ...restAnchor } = ev.anchor;
            return { ...ev, anchor: { ...restAnchor, utteranceId: scene.utteranceIds[0] } };
          }
          return { ...ev, anchor: { progress: 0.25 } };
        }
        return ev;
      });
    }

    const plan = normalizeScenePlan(scene.render_plan || {});
    filledFieldsCount += fillRequiredPlanFields(plan, null, scene, si);
    scene.render_plan = plan;

    if (Array.isArray(scene.shots) && scene.shots.length > 0) {
      const seenIds = new Set();
      scene.shots = scene.shots.map((rawShot, ji) => {
        const shot = { ...normalizeScenePlan(rawShot), id: String(rawShot.id || '').trim(), from: Number(rawShot.from), to: Number(rawShot.to) };
        if (!shot.id || seenIds.has(shot.id)) shot.id = `s${si + 1}-shot${ji + 1}`;
        seenIds.add(shot.id);
        filledFieldsCount += fillRequiredPlanFields(shot, plan, scene, si);
        return shot;
      });
      if (shotsNeedNormalization(scene.shots)) {
        const count = scene.shots.length;
        const weights = scene.shots.map(s => (Number.isFinite(s.from) && Number.isFinite(s.to) && s.to > s.from) ? (s.to - s.from) : 1);
        const totalW = weights.reduce((acc, w) => acc + w, 0) || count;
        let acc = 0;
        let spans = weights.map((w, ji) => {
          const from = ji === 0 ? 0 : acc;
          const to = ji === count - 1 ? 1 : Number((acc + w / totalW).toFixed(4));
          acc = to;
          return { from, to };
        });
        if (spans.some(sp => sp.to <= sp.from || sp.to > 1)) {
          spans = weights.map((_, ji) => ({
            from: ji === 0 ? 0 : Number((ji / count).toFixed(4)),
            to: ji === count - 1 ? 1 : Number(((ji + 1) / count).toFixed(4)),
          }));
        }
        scene.shots = scene.shots.map((shot, ji) => ({ ...shot, from: spans[ji].from, to: spans[ji].to }));
        normalizedShotsFlag = true;
      }
    }
  });

  if (repairedEventAnchor) repairs.push('sửa neo utteranceId trong events');
  if (filledFieldsCount > 0) repairs.push(`bổ sung ${filledFieldsCount} trường cấu trúc render_plan/shots còn thiếu`);
  if (normalizedShotsFlag) repairs.push('chuẩn hóa dải shots 0..1');

  return { storyboard: out, repairs };
}

const PAL_KEYS = ['ink', 'paper', 'accent1', 'accent2', 'accent3'];

/** Hai bảng màu có phải MỘT không? Đếm mã hex trùng đúng tuyệt đối (không phân biệt hoa thường):
    ≥ 3/5 khoá trùng = người xem vẫn nhận ra cùng một "nhà". So hex thô chứ không so khoảng cách hue:
    đơn giản, giải thích được với model, và đúng cái lỗi đang gặp (model bê nguyên bộ hex mẫu). */
export function paletteClash(pal, recent, min = 3) {
  const mine = PAL_KEYS.map(k => String((pal && pal[k]) || '').toLowerCase());
  for (const r of recent) {
    const theirs = PAL_KEYS.map(k => String((r.palette && r.palette[k]) || '').toLowerCase());
    let same = 0; for (let i = 0; i < mine.length; i++) if (mine[i] && mine[i] === theirs[i]) same++;
    if (same >= min) return { ...r, same };
  }
  return null;
}

/** Bảng màu + nhãn phong cách của n project gần nhất (khác project đang dựng) — id dạng timestamp nên
    sort theo tên là theo thời gian. Một lần đọc dir nuôi cả hai cổng: màu (paletteClash) và style
    (styleClash), vì cổng màu chỉ bắt được hex còn style thì model vẫn bê nguyên bố cục card bo tròn. */
export function recentLooks(cfg, id, n = 3) {
  let dirs = [];
  try { dirs = fs.readdirSync(cfg.projectsDir).sort().reverse(); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    if (d === id || out.length >= n) continue;
    let sb = null; try { sb = readJson(path.join(cfg.projectsDir, d, 'storyboard.json')); } catch { continue; }
    if (!sb || (!sb.palette && !sb.style_id)) continue;
    out.push({ id: d, title: String(sb.title || d).slice(0, 40), palette: sb.palette, hexes: PAL_KEYS.map(k => (sb.palette || {})[k]), style: sb.style_id || '', design: String(sb.design_system || '').slice(0, 70) });
  }
  return out;
}

/** Cùng một nhãn trường phái = người xem nhận ra cùng một "nhà", bất kể hex.
    Ngưỡng: trùng với BẤT KỲ video nào trong cửa sổ gần nhất — khác cổng màu (3/5 hex) vì ở đây chỉ có
    MỘT nhãn và thư viện 12 nhãn, xác suất đụng ngẫu nhiên đã là ~25%. Số liệu trước khi có cổng:
    3/3 project có style_id đều là swiss_grid. */
export function styleClash(sid, recent) {
  const s = String(sid || '').trim();
  if (!s) return null;
  for (const r of recent) if (r.style && String(r.style).trim() === s) return { ...r, same: 1 };
  return null;
}

/** meta.chat → thread cho client. Đọc được cả shape cũ [{instruction, at, ok}] mà không viết lại file. */
export function chatHistory(meta) {
  const src = (meta && meta.chat) || [];
  /* Cờ answered cho những thread đã chạy trước khi harness ghi cờ: luật tương đương với sự kiện thật,
     không phải đồ suy từ "hết live" — lượt mới luôn xoá meta.awaiting khi người dùng gửi tin, nên
     "có một tin người dùng sau câu hỏi và trước câu hỏi kế tiếp" ≡ harness đã tiêu thụ đáp án của nó.
     Bị câu khác chen vào mà không có tin nào ⇒ KHÔNG được in "Đã trả lời". */
  const isQ = c => !!c && c.kind === 'question';
  const answered = new Set();
  src.forEach((c, i) => {
    if (!isQ(c) || c.answered) return;
    for (let j = i + 1; j < src.length; j++) {
      if (isQ(src[j])) break;
      if (src[j] && src[j].role === 'user') { answered.add(i); break; }
    }
  });
  const out = [];
  src.forEach((c, i) => {
    if (c && typeof c.text === 'string') {
      // Historic technique questions may contain engines retired after the project was saved.
      const options = Array.isArray(c.options) && c.kind === 'question' && c.text.startsWith('Video này dựng bằng kỹ thuật nào?')
        ? c.options.filter(o => o && ENGINES.includes(o.id)) : c.options;
      out.push({ role: c.role === 'user' ? 'user' : 'agent', text: c.text, at: c.at, kind: c.kind || 'say',
      ...(c.answered || answered.has(i) ? { answered: true } : {}),
      ...(Number.isInteger(c.targetScene) ? { targetScene: c.targetScene } : {}),
      ...(Array.isArray(c.attachments) && c.attachments.length ? { attachments: c.attachments } : {}),
      ...(Array.isArray(c.tools) && c.tools.length ? { tools: c.tools } : {}),
      /* Lựa chọn của câu hỏi phải sống sót qua reload: nếu không, tải lại trang là mất nút bấm và
         người dùng đang chờ bị đưa về ô nhập. */
      ...(Array.isArray(options) && options.length ? { options, multi: !!c.multi, max: +c.max || 1, qid: c.qid || null } : {}) });
    }
    else if (c && typeof c.instruction === 'string') out.push({ role: 'user', text: String(c.instruction), at: c.at, kind: 'say' });
  });
  const acts = meta && meta.agent && meta.agent.actions;
  if (Array.isArray(acts) && acts.length && !out.some(m => m.role === 'agent' && m.tools)) {
    out.push({ role: 'agent', kind: 'status', at: meta.updatedAt || '', text: `${acts.length} bước agent gần nhất.`, tools: acts.slice(-12) });
  }
  return out;
}

/** thread → text đưa vào prompt model (mặc định 12 tin mới nhất, 600 ký tự/tin) */
export function chatTranscript(chat, { max = 12, per = 600 } = {}) {
  const t = (chat || []).slice(-max).map(m => `${m.role}: ${String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, per)}`).join('\n');
  return t || '(chưa có hội thoại)';
}

/** Build global repair messages, automatically compacting verbose context and unreferenced scenes on long videos. */
export function buildGlobalRepairMessages({ body, ask, sb = null, header = '', hasAudioPlan = false } = {}) {
  const audioNote = hasAudioPlan
    ? '\nV4: audio-plan.json và header do hệ thống quản lý. Chỉ sửa code hình; không thêm/sửa score, K.*, VO, PROJECT, duration để né lỗi bố cục.'
    : '';
  const planList = sb ? (sb.scenes || []).map((s, i) => ({ scene: i + 1, render_plan: s.render_plan, shots: s.shots })) : [];
  const full = [
    { role: 'system', content: CODEGEN_SYSTEM },
    { role: 'user', content: '# Hợp đồng runtime\n' + runtimeApi(!!hasAudioPlan, sb)
      + '\n# Engine/asset do kế hoạch quản lý (chỉ đọc)\n' + JSON.stringify(planList)
      + '\nCode hiện tại (sau header):\n```js\n' + body + '\n```' },
    { role: 'assistant', content: 'Đã viết xong code trên.' },
    { role: 'user', content: ask + audioNote },
  ];
  if (repairPromptBytes(full) <= REPAIR_LIMITS.maxPromptBytes) return full;

  const compactSystem = 'Sửa lỗi code hoạt họa chính xác theo danh sách lỗi. Chỉ trả JSON {"patches":[{"find":"đoạn nguyên văn duy nhất","replace":"đoạn thay thế"}]}; không trả toàn bộ file.';
  const compactPlans = sb ? (sb.scenes || []).map((s, i) => ({
    scene: i + 1,
    ...(s?.render_plan?.engines ? { engines: s.render_plan.engines } : {}),
    ...(s?.render_plan?.animation ? { animation: s.render_plan.animation } : {}),
  })) : [];
  const compactWithCode = codeSnippet => [
    { role: 'system', content: compactSystem },
    { role: 'user', content: '# Kế hoạch cảnh rút gọn (chỉ đọc)\n' + JSON.stringify(compactPlans)
      + '\nCode hiện tại (sau header):\n```js\n' + codeSnippet + '\n```' },
    { role: 'assistant', content: 'Đã đọc code trên.' },
    { role: 'user', content: ask + audioNote },
  ];
  const tier1 = compactWithCode(body);
  if (repairPromptBytes(tier1) <= REPAIR_LIMITS.maxPromptBytes) return tier1;

  const priorityScenes = new Set();
  for (const line of String(ask || '').split('\n')) {
    for (const idx of scenesFromIssue(line, { body, sb, header })) priorityScenes.add(idx);
  }
  const sceneFns = topLevelFunctions(body)
    .map(fn => {
      const m = /^(?:s|setup)(\d+)$/.exec(fn.name);
      return m ? { ...fn, sceneIndex: Number(m[1]) - 1 } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
  if (!sceneFns.length) return tier1;

  const renderWithSet = included => {
    let out = '', pos = 0;
    for (const fn of sceneFns) {
      out += body.slice(pos, fn.start);
      out += included.has(fn.name) ? fn.src : `/* ... omitted ${fn.name} (unchanged scene) ... */`;
      pos = fn.end;
    }
    return out + body.slice(pos);
  };

  const included = new Set();
  for (const fn of sceneFns) if (priorityScenes.has(fn.sceneIndex)) included.add(fn.name);
  let candidate = compactWithCode(renderWithSet(included));
  if (repairPromptBytes(candidate) > REPAIR_LIMITS.maxPromptBytes) {
    for (const fn of [...sceneFns].reverse()) {
      if (!included.has(fn.name)) continue;
      included.delete(fn.name);
      candidate = compactWithCode(renderWithSet(included));
      if (repairPromptBytes(candidate) <= REPAIR_LIMITS.maxPromptBytes) break;
    }
    return candidate;
  }

  const targetBytes = REPAIR_LIMITS.maxPromptBytes - 8192;
  for (const fn of sceneFns) {
    if (included.has(fn.name)) continue;
    included.add(fn.name);
    const next = compactWithCode(renderWithSet(included));
    if (repairPromptBytes(next) > targetBytes) {
      included.delete(fn.name);
      continue;
    }
    candidate = next;
  }
  return candidate;
}

/** Increase completion token budget after output truncation without exceeding router cap. */
function escalateMaxTokens(current, cfgMax, step = 16000) {
  const ceiling = Math.max(1, Number(cfgMax) || 16000);
  const cur = Math.max(1, Number(current) || ceiling);
  return Math.min(ceiling, Math.max(cur + step, Math.round(cur * 1.5)));
}

/** Append truncation guidance onto the final user message while preserving strict role alternation. */
function withTruncationDirective(baseMessages, directive) {
  const next = (baseMessages || []).map(msg => ({ ...msg }));
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i]?.role === 'user') {
      next[i].content = typeof next[i].content === 'string'
        ? `${next[i].content}\n\n${directive}`
        : next[i].content;
      return next;
    }
  }
  return next;
}

/** Trích xuất danh sách index cảnh (0-based) từ mô tả kiểu "cảnh 2 và 5", "khối 1, 3, 5", loại bỏ cụm "giữ nguyên ...". */
export function extractTargetSceneIndexes(text = '', maxScenes = Infinity) {
  const cleaned = String(text || '')
    .replace(/(?:giữ nguyên|không (?:đổi|thay đổi|sửa|chạm|đụng)(?: tới| đến| vào)?)\s+[^.,!;\n]+/gi, ' ');
  const num = String.raw`\d+(?!\s*(?:px|pt|em|rem|s|sec|giây|%|ms|fps|bpm)\b)`;
  const re = new RegExp(
    String.raw`(?:phân\s+)?(?:cảnh|scene|khối)\s*(?:số\s*)?(${num}(?:\s*(?:,|&|\band\b|và|với)\s*(?:(?:phân\s+)?(?:cảnh|scene|khối)\s*(?:số\s*)?)?${num})*)`,
    'gi',
  );
  const out = [];
  const seen = new Set();
  for (const match of cleaned.matchAll(re)) {
    const nums = match[1].match(/\d+/g) || [];
    for (const raw of nums) {
      const idx = Number(raw) - 1;
      if (Number.isInteger(idx) && idx >= 0 && idx < maxScenes && !seen.has(idx)) {
        seen.add(idx);
        out.push(idx);
      }
    }
  }
  return out;
}

export class Agent {
  /** @param opts {log, emit, base, onProjectChanged, onProjectRemoved, remoteCapture} base: URL server tĩnh sẵn có (khi chạy trong UI) để validator/renderer dùng lại */
  constructor(cfg, { log = () => {}, emit = () => {}, base = null, onProjectChanged = null, onProjectRemoved = null, remoteCapture = null } = {}) { this.cfg = cfg; this._log = log; this._emit = emit; this.base = base; this.onProjectChanged = onProjectChanged; this.onProjectRemoved = onProjectRemoved; this.remoteCapture = remoteCapture; this._cancel = new Set(); this._abort = new Map(); this._bgReviews = new Map(); this._removed = new Set(); this._editing = new Set(); this._runIds = new Map(); fs.mkdirSync(cfg.projectsDir, { recursive: true }); this.userTemplates = new UserTemplateStore(cfg.projectsDir, { projectDir: cfg.root }); this.brandKits = new BrandKitStore(cfg.projectsDir); }

  _readBrandKit(id) {
    try {
      const p = path.join(this.dir(id), 'brand-kit.json');
      return fs.existsSync(p) ? readJson(p) : null;
    } catch {
      return null;
    }
  }

  cancelBackgroundReview(id, { persist = true } = {}) {
    const entry = this._bgReviews?.get(id);
    if (entry) {
      try { entry.abort?.abort?.(new Error('BACKGROUND_REVIEW_CANCELLED')); } catch {}
      this._bgReviews.delete(id);
    }
    if (!persist || this._removed?.has(id)) return;
    try {
      if (fs.existsSync(this.metaPath(id))) {
        const m = this.meta(id);
        if (m?.reviewBackground?.status === 'running') {
          this.saveMeta(id, {
            reviewBackground: { ...m.reviewBackground, status: 'cancelled', finishedAt: new Date().toISOString() },
          });
        }
      }
    } catch {}
  }

  async waitBackgroundReviews(timeoutMs = 5000) {
    const pending = [...(this._bgReviews?.values() || [])].map(x => x.promise).filter(Boolean);
    if (!pending.length) return;
    let timer = null;
    try {
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((r) => { timer = setTimeout(r, timeoutMs); timer.unref?.(); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  dir(id) { if (!/^[\w.-]+$/.test(id)) throw new Error('id không hợp lệ'); return path.join(this.cfg.projectsDir, id); }

  _resolveMusicRhythm(id, targetDur = 0) {
    const dir = this.dir(id);
    let m = this.meta(id);
    if (m.customVo && (!m.customVo.rhythm || !fs.existsSync(path.join(dir, 'vo', 'vo-rhythm.json'))) && fs.existsSync(path.join(dir, 'vo', 'uploaded-vo.wav'))) {
      try {
        const updated = ensureCustomVoRhythm(dir, m.customVo);
        if (updated?.rhythm) m = this.saveMeta(id, { customVo: updated });
      } catch {}
    }
    return resolveProjectMusicRhythm(this.cfg, dir, m, targetDur);
  }
  /** Xóa project = xóa thư mục. Một nguồn cho CLI + server + UI.
      `running` đến từ map job của server: job đang chạy mà xóa là mất kết quả giữa đường,
      nên đây là cổng CHẶN, không phải lời nhắn trong UI. */
  remove(id, { running = false } = {}) {
    const d = this.dir(id);
    /* dir() vẫn cho qua "." và ".." (dấu chấm nằm trong [\w.-]) — rmSync đệ quy trên thư mục cha sẽ ăn
       cả projectsDir, tức toàn bộ dự án của người dùng. Khóa id trong đúng MỘT cấp dưới projectsDir. */
    if (path.dirname(path.resolve(this.cfg.projectsDir, id)) !== path.resolve(this.cfg.projectsDir)) { const e = new Error('Không có project'); e.status = 404; throw e; }
    if (!fs.existsSync(this.metaPath(id))) { const e = new Error('Không có project'); e.status = 404; throw e; }
    if (running) { const e = new Error('Project đang chạy — dừng trước khi xóa'); e.status = 409; throw e; }
    this._removed.add(id);
    this.cancelBackgroundReview(id, { persist: false });
    fs.rmSync(d, { recursive: true, force: true });
    try { this.onProjectRemoved?.(id); } catch {}
    return true;
  }
  metaPath(id) { return path.join(this.dir(id), 'meta.json'); }
  meta(id) {
    const m = readJson(this.metaPath(id));
    return { ...m, production: this._production(id, m) };
  }
  _production(id, m) {
    const mp4 = path.join(this.dir(id), 'out.mp4'), mp4Exists = fs.existsSync(mp4);
    return productionReport(m, { mp4Exists, mp4Size: mp4Exists ? fs.statSync(mp4).size : 0 });
  }
  saveMeta(id, patch) {
    const m = { ...(fs.existsSync(this.metaPath(id)) ? this.meta(id) : {}), ...patch, updatedAt: new Date().toISOString() };
    m.production = this._production(id, m);
    writeJson(this.metaPath(id), m);
    try { this.onProjectChanged?.(id, m); } catch {}
    return m;
  }
  productionState(id) { return this.meta(id).production; }

  /** cfg cho project: chọn provider TTS theo meta.tts của project (đợt 3-provider).
      KHÔNG mutate this.cfg — trả bản merge mới, an toàn khi nhiều project chạy song song.
      Chỉ đè phần TTS (url/key/voiceId/voiceName/model/header); LLM, render, deepgram vẫn this.cfg.
      Project chưa chọn provider (hoặc chọn provider không có trong cfg.ttsProviders) → this.cfg nguyên vẹn. */
  cfgFor(id) {
    const meta = this.meta(id), t = meta?.tts;
    const isEnMeta = isEnglishLanguage(meta?.language);
    const reqProv = String(t?.provider || (isElevenLabsVoiceId(t?.voiceId) ? 'elevenlabs' : '')).trim().toLowerCase();
    const legacyRemoved = isRemovedTtsProvider(reqProv);
    const elevenCfg = this.cfg.ttsProviders?.elevenlabs;
    const autoEnEleven = !legacyRemoved && !reqProv && !(t?.voiceId || t?.voiceName) && !meta?.noTts && isEnMeta && elevenCfg?.url && (elevenCfg?.key || /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(elevenCfg.url))
      ? elevenCfg
      : null;
    const p = autoEnEleven || (!legacyRemoved && reqProv && this.cfg.ttsProviders?.[reqProv]);
    let overrideVoice = !legacyRemoved && (t?.voiceId || t?.voiceName);
    if (reqProv === 'elevenlabs' && !p) overrideVoice = false;
    let selected;
    if (p) {
      const resolvedVoiceId = p.id === 'elevenlabs'
        ? (isElevenLabsVoiceId(t?.voiceId) ? t.voiceId : (isEnMeta ? ELEVENLABS_DEFAULT_EN_VOICE_ID : p.voiceId))
        : (t?.voiceId || p.voiceId);
      const resolvedVoiceName = p.id === 'elevenlabs'
        ? (findElevenLabsVoice(resolvedVoiceId)?.name || p.voiceName)
        : (t?.voiceName || p.voiceName);
      selected = {
        ...this.cfg,
        tts: {
          ...this.cfg.tts,
          url: p.url,
          key: p.key,
          voiceId: resolvedVoiceId,
          voiceName: resolvedVoiceName,
          model: p.model || (p.id === 'elevenlabs' ? 'eleven_v4' : ''),
          header: p.header,
        },
      };
    } else if (overrideVoice) {
      selected = { ...this.cfg, tts: { ...this.cfg.tts, ...(t?.voiceId ? { voiceId: t.voiceId } : {}), ...(t?.voiceName ? { voiceName: t.voiceName } : {}) } };
    } else {
      selected = this.cfg;
    }
    const userPace = +meta?.tts?.speed;
    const projectLang = normalizeLanguage(meta?.language, selected.tts.language || 'vi');
    const base = {
      ...selected,
      ...(selected.deepgram && selected.deepgram.language !== projectLang
        ? { deepgram: { ...selected.deepgram, language: projectLang } }
        : {}),
      tts: {
        ...selected.tts,
        language: meta.language || selected.tts.language,
        ...(userPace >= 0.85 && userPace <= 1.35 ? { pace: +userPace.toFixed(2) } : {}),
      },
    };
    /* `speechTempo` do applySpeechTempo ghi từ số đo drift thật; chỉ đường để ffmpeg vặn giây của WAV
       đã có, không liên quan field `speed` của server TTS (server local bỏ qua field đó — đo 18/10). */
    const tempo = +this.meta(id)?.speechTempo?.factor;
    if (!(tempo > 0) || tempo === 1) return base;
    return { ...base, tts: { ...base.tts, tempo } };
  }

  /* ---------------- hội thoại: tin nhắn bền trong meta.chat ---------------- */
  /* Cờ `answered` ghi lại sự kiện CÓ THẬT (người dùng gửi tin khi câu hỏi còn sống, đúng qid),
     không suy từ "hết live": mọi câu hỏi bị câu sau thay thế đều bị UI đọc thành "Đã trả lời", kể cả
     khi chưa ai bấm — cái label sai chính là điều người dùng báo trên project 20261017-182336. */
  chatAppend(id, msg) {
    const m = this.meta(id);
    const aid = m.awaiting && m.awaiting.qid;
    let prev = m.chat || [];
    if (msg.role === 'user' && aid) {
      const i = prev.findIndex(c => c && c.kind === 'question' && c.qid === aid && !c.answered);
      if (i >= 0) prev = [...prev.slice(0, i), { ...prev[i], answered: true }, ...prev.slice(i + 1)];
    }
    const chat = [...prev, { at: new Date().toISOString(), kind: 'say', ...msg }].slice(-60);
    this.saveMeta(id, { chat });
    return chat;
  }
  chatSay(id, text, kind = 'say', thinking, extra) {
    const s = String(text || '').trim().slice(0, 2000); if (!s) return null;
    const chat = this.chatAppend(id, { role: 'agent', text: s, kind, ...(thinking ? { thinking } : {}), ...(extra || {}) });
    const last = chat[chat.length - 1];
    this._emit({ id, type: 'chat', role: 'agent', text: last.text, kind: last.kind, ...(extra || {}) });
    return last;
  }
  /** Dán câu hỏi vào bong bóng agent cuối NẾU chính nó đã là câu hỏi, thay vì in bong bóng thứ hai
      cùng một lời. Có `options` thì UI vẽ nút bấm; không có thì người dùng trả lời bằng ô nhập.
      Client gộp theo chữ (state.mjs) nên bản nâng cấp này không tạo bubble trùng. */
  chatAsk(id, { text, options = [], multi = false, max = 1, qid }) {
    const chat = this.meta(id).chat || [];
    for (let i = chat.length - 1; i >= 0; i--) {
      const c = chat[i];
      if (c.role !== 'agent' || c.kind === 'question' || c.kind === 'error' || c.kind === 'status') continue;
      if (options.length && !/\?\s*$/.test(String(c.text || '').trim())) break;   // lời dẫn không phải câu hỏi → in tin riêng
      const up = { ...c, kind: 'question', options, multi, max, qid };
      const next = [...chat]; next[i] = up; this.saveMeta(id, { chat: next });
      this._emit({ id, type: 'chat', role: 'agent', text: up.text, kind: 'question', options, multi, max, qid });
      return up;
    }
    return this.chatSay(id, text, 'question', undefined, { options, multi, max, qid });
  }
  /* Người dùng bấm một trong ba đường thời lượng (durationAsk). Harness ghi quyết định THẲNG vào meta:
     'extend' mà đợi model tự dịch câu chữ thành con số thì lại thành thêm một vòng sửa tay — hai build
     44,9s → 33,4s đã trả giá cho kiểu "hỏi bằng lời, mong người dùng gõ tiếp".
     - cut    : không nới gì, cổng giữ nguyên ⇒ model phải viết ngắn hơn rồi mới được đọc giọng.
     - extend : đổi duration THẬT và đếm lại wordBudget trên storyboard hiện có. Bỏ bước đếm lại là
                wordBudget.want vẫn là ngân sách của ~30s, cổng chặn mãi một kịch bản 33s hợp lệ.
     - accept : tha cổng cho đúng bản lời này (wordGate so số đơn vị); bản lời mới tự hết được tha. */
  durationChoice(id, choice) {
    const m = this.meta(id), ask = m.durationAsk || {};
    if (!['cut', 'extend', 'accept'].includes(choice)) return null;
    if (choice === 'extend' && +ask.film > 0) {
      const d = clampDuration(+ask.film);
      let sb = null; try { sb = JSON.parse(fs.readFileSync(path.join(this.dir(id), 'storyboard.json'), 'utf8')); } catch { /* chưa có kịch bản thì chỉ đổi mục tiêu */ }
      const wb = wordBudgetOf({ duration: d, storyboard: sb, speechRate: m.speechRate, language: m.language });
      this.saveMeta(id, { duration: d, durationFrom: 'choice', durationAsk: null, durationWaiver: null, wordBudget: wb });
      this.log(id, `Người dùng chọn giữ đủ ý: mục tiêu ${m.duration}s → ~${d}s, ngân sách lời đếm lại ${wb ? `${wb.got}/${wb.want}` : 'chưa có'}`);
      return { choice, duration: d, wordBudget: wb };
    }
    if (choice === 'accept') {
      const units = +ask.units || +m.wordBudget?.got || 0;
      this.saveMeta(id, { durationAsk: null, durationWaiver: { units, film: +ask.film || 0, at: new Date().toISOString() } });
      this.log(id, `Người dùng chấp nhận video dài hơn: tha cổng thời lượng cho bản lời ${units} đơn vị (~${ask.film || '?'}s)`);
      return { choice, waiver: { units } };
    }
    this.saveMeta(id, { durationAsk: null, durationWaiver: null });
    this.log(id, `Người dùng chọn cắt lời còn ~${+ask.want || m.duration}s (bớt ~${ask.cut || 0} đơn vị) — cổng thời lượng vẫn đóng tới khi kịch bản vào ngân sách`);
    return { choice, cut: +ask.cut || 0 };
  }
  chatAttachTools(id, actions) {
    const list = (actions || []).filter(a => a.tool !== 'finish');   // lượt chỉ trả lời thì không để lại chip "finish"
    const m = this.meta(id), chat = m.chat || [];
    if (!list.length) return null;
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i].role === 'agent') { chat[i].tools = list.slice(-12); this.saveMeta(id, { chat }); return chat[i]; }
    return null;
  }
  chatHistory(id) { return chatHistory(this.meta(id)); }
  chatTranscript(id, o) { return chatTranscript(this.meta(id).chat, o); }
  cancel(id) { this._cancel.add(id); this._abort.get(id)?.abort(new Error('JOB_CANCELLED')); this.cancelBackgroundReview(id); this.log(id, 'Yêu cầu dừng — sẽ dừng ngay lập tức'); return true; }
  cancelled(id) { return this._cancel.has(id); }
  resumeFrom(id) {
    const dir = this.dir(id), m = this.meta(id);
    if (m.mode === 'reel') {
      return fs.existsSync(path.join(dir, 'reel-plan.json')) && fs.existsSync(path.join(dir, 'project.js'))
        ? 'validate'
        : 'storyboard';
    }
    try {
      const sb = readJson(path.join(dir, 'storyboard.json'));
      if (sb.creative?.planningVersion === 4 && sb.scenes.some(s => s.lines.some(l => l.say !== l.text || !(l.d > 0)))) return 'tts';
    } catch { /* Existing artifact-based fallback handles missing/incomplete storyboard. */ }
    return resumeFrom(m, f => fs.existsSync(path.join(dir, f)));
  }
  /** Model thật cho một vai — loop dùng khi cần ghi `escalated.to` (orchestrator không import llm). */
  async modelFor(kind) { return resolveModelFor(this.cfg, kind); }

  list({ ownerId = null } = {}) {
    const items = fs.existsSync(this.cfg.projectsDir) ? fs.readdirSync(this.cfg.projectsDir).filter(d => fs.existsSync(this.metaPath(d))).map(d => this.meta(d)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')) : [];
    if (!ownerId) return items;
    return items.filter(m => (m.ownerId || 'local-admin') === ownerId);
  }
  log(id, msg) { this._log(msg); this._emit({ id, type: 'log', message: msg }); }
  stage(id, stage, status, message = '', data = {}) { this._emit({ id, type: 'stage', stage, status, message, ...data }); if (message) this._log(`[${stage}] ${message}`); }

  /** Server chết giữa một build để lại `meta.status = 'running'` MÃI MÃI: sidebar báo "đang chạy" cho
      một job không còn tồn tại, và người dùng không phân biệt được xác job với job thật — đo 17/10 khi
      restart ăn mất một lượt dựng của user (meta đứng ở running, `running` map thì đã theo process cũ).
      Quét MỘT lần lúc server khởi động (CLI không gọi: lệnh đọc không được ghi đĩa). Điểm nối do
      ARTEFACT trên đĩa quyết, đúng như route resume — không do status cũ suy ra. */
  reconcileInterrupted({ skipIds = null } = {}) {
    const fixed = [];
    for (const original of this.list()) {
      // Legacy/incomplete metadata may lack an id; leave it untouched instead of blocking startup.
      if (typeof original.id !== 'string' || !original.id) continue;
      if (skipIds?.has?.(original.id)) continue;
      this._recoverEditTransaction(original.id);
      if (original.editBudget?.reservedTokens) this._recoverEditBudget(original.id);
      const m = this.meta(original.id);
      if (m.status === 'awaiting_input' && m.awaiting) continue;                 // chờ thật, câu hỏi còn sống
      if (m.status !== 'running' && m.status !== 'awaiting_input') continue;
      const from = this.resumeFrom(m.id);
      this.saveMeta(m.id, { status: from || 'ready', interrupted: { from: from || null, at: new Date().toISOString() } });
      this.chatSay(m.id, 'Hệ thống vừa khởi động lại trong lúc xử lý. Dữ liệu đã được lưu lại — bấm "Chạy tiếp" để hoàn thành nốt video.', 'status');
      fixed.push({ id: m.id, from });
    }
    return fixed;
  }

  /** Persist the per-asset use/skip verdicts (shown in the Asset tab) and tell the user ONCE when an upload is not in the video. */
  _recordMediaDecisions(id, decisions) {
    if (!Array.isArray(decisions) || !decisions.length) return;
    try {
      const summary = summarizeMediaDecisions(decisions);
      const prevNotice = this.meta(id).mediaDecisionsNotice || '';
      this.saveMeta(id, { mediaDecisions: decisions, mediaDecisionsNotice: summary });
      if (summary && summary !== prevNotice) this.chatSay(id, summary, 'status');
    } catch (err) {
      this.log(id, `Không ghi được báo cáo dùng tư liệu: ${err.message}`);
    }
  }

  /** Analyze any un-inspected uploaded/research image & video assets via Vision + keyframe grid. Best-effort. */
  async ensureMediaAnalyzed(id) {
    try {
      if (this.cancelled(id)) return null;
      const m = this.meta(id);
      const dialogue = (m.chat || []).length ? this.chatTranscript(id, { max: 14, per: 400 }) : '';
      const briefText = `${m.brief}\n${dialogue}`;
      const briefHasUrl = extractBriefUrls(briefText).length > 0;
      const skipAutoSearch = !briefHasUrl && (isPure2DStyle({ style_id: m.stylePin?.id || '' }, briefText) || shouldSkipAutoWebCapture(briefText));
      const pending = readVisualAssets(this.dir(id), { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe }).assets.filter(a => {
        if (!['image', 'video'].includes(a.kind) || a.vision?.analyzedAt || a.vision?.attemptedAt) return false;
        if (skipAutoSearch && isAutoSearchAsset(a)) return false;
        return (Array.isArray(a.tags) && a.tags.includes('uploaded')) || String(a.id || '').startsWith('research-');
      });
      if (!pending.length) return null;
      const uploadedPending = pending.filter(a => Array.isArray(a.tags) && a.tags.includes('uploaded')).length;
      const label = uploadedPending === pending.length ? 'hình ảnh / video bạn đã tải lên' : 'tư liệu hình ảnh / video';
      this.stage(id, 'research', 'progress', `Đang phân tích nội dung ${pending.length} ${label}…`);
      const signal = this._abort.get(id)?.signal || null;
      const out = await enrichProjectAssets(this.cfg, this.dir(id), pending.map(a => a.id), { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe, signal, log: msg => this.log(id, msg) });
      for (const w of out.warnings) this.log(id, w);
      return out;
    } catch { return null; }
  }

  /** Gather reviewable source quotes, uploaded documents, and browser media before any paid script-writing call. */
  async stageResearch(id) {
    const m = this.meta(id), cfg = this.cfg.research || {}, dir = this.dir(id);
    const docs = readProjectDocuments(dir).documents;
    const userMessages = (m.chat || []).filter(x => x?.role === 'user').slice(-8).map(x => String(x.text || '').trim()).filter(Boolean);
    const seedBrief = String(m.originalBrief || userMessages[0] || m.brief || '').trim();
    const userFollowups = userMessages.filter(t => t !== seedBrief && !/^(?:Chọn:|⚡|🚀|⏹)/i.test(t));
    const allConversation = [seedBrief, ...userMessages, m.brief].filter(Boolean).join('\n').slice(0, 5000);
    const allUrls = extractBriefUrls(allConversation);
    const seedUrls = extractBriefUrls([seedBrief, ...userFollowups].join('\n'));
    const extraUrls = allUrls.filter(u => !seedUrls.includes(u));
    const input = [seedBrief, ...userFollowups, ...extraUrls].filter(Boolean).join('\n').slice(0, 5000);
    const hasBriefUrls = allUrls.length > 0;
    const userSearchContext = [seedBrief, ...userFollowups].filter(Boolean).join('\n').slice(0, 5000);
    const styleContext = [seedBrief, m.brief, m.stylePin?.id, ...userMessages.slice(-4)].filter(Boolean).join('\n').slice(0, 5000);
    const explicitWebSearch = /(?:tìm thêm|tra cứu|tìm kiếm trên web|search web|tìm trên mạng|online research)/i.test(allConversation);
    if (!hasBriefUrls && !explicitWebSearch && shouldSkipWebSearch(userSearchContext)) {
      const mergedDocsOnly = docs.length ? mergeDocumentsIntoResearch(dir, null) : null;
      if (mergedDocsOnly) {
        writeJson(path.join(dir, 'research.json'), mergedDocsOnly);
        this.saveMeta(id, { research: { status: mergedDocsOnly.status, at: mergedDocsOnly.at, sources: mergedDocsOnly.sources.length,
          captures: 0, documents: docs.length, warnings: mergedDocsOnly.warnings.length, searchUsed: false, skippedReason: 'creative_concept' } });
        this.stage(id, 'research', 'done', `${docs.length} tài liệu · ${mergedDocsOnly.facts.length} trích dẫn từ tệp tải lên`);
        return mergedDocsOnly;
      }
      this.saveMeta(id, { research: { status: 'skipped', at: new Date().toISOString(), sources: 0,
        captures: 0, documents: 0, warnings: 0, searchUsed: false, skippedReason: 'creative_concept' } });
      this.stage(id, 'research', 'done', 'Ý tưởng sáng tạo thuần — bỏ qua tìm kiếm web tự động');
      return null;
    }
    if (!hasBriefUrls && docs.length > 0 && !explicitWebSearch) {
      const mergedDocsOnly = mergeDocumentsIntoResearch(dir, null);
      if (mergedDocsOnly && mergedDocsOnly.facts.length >= 6) {
        writeJson(path.join(dir, 'research.json'), mergedDocsOnly);
        this.saveMeta(id, { research: { status: mergedDocsOnly.status, at: mergedDocsOnly.at, sources: mergedDocsOnly.sources.length,
          captures: 0, documents: docs.length, warnings: mergedDocsOnly.warnings.length, searchUsed: false } });
        this.stage(id, 'research', 'done', `${docs.length} tài liệu · ${mergedDocsOnly.facts.length} trích dẫn từ tệp tải lên`);
        return mergedDocsOnly;
      }
    }
    const exaOn=!!(cfg.exaEnabled&&cfg.exaKey);
    if(!hasBriefUrls&&!exaOn&&!(cfg.braveEnabled&&cfg.braveKey)) {
      if (!docs.length) return null;
      const mergedDocsOnly = mergeDocumentsIntoResearch(dir, null);
      if (!mergedDocsOnly) return null;
      writeJson(path.join(dir, 'research.json'), mergedDocsOnly);
      this.saveMeta(id, { research: { status: mergedDocsOnly.status, at: mergedDocsOnly.at, sources: mergedDocsOnly.sources.length,
        captures: 0, documents: docs.length, warnings: mergedDocsOnly.warnings.length, searchUsed: false } });
      this.stage(id, 'research', 'done', `${docs.length} tài liệu · ${mergedDocsOnly.facts.length} trích dẫn từ tệp tải lên`);
      return mergedDocsOnly;
    }
    this.stage(id,'research','start',exaOn?'Đang tìm kiếm và đọc thông tin tham khảo trên web…':'Đang đọc nguồn và thu thập tư liệu…');
    try {
      const format=getFormat(m.format),captureViewport=format.w<format.h?{width:720,height:1280}:{width:1280,height:720};
      const skipCaptureByStyle = !hasBriefUrls && shouldSkipAutoWebCapture(styleContext);
      const result=await runProjectResearch(this.cfg,dir,input,{
        captureViewport,
        ...(skipCaptureByStyle ? { captureEnabled: false } : {}),
        remoteCapture: typeof this.remoteCapture === 'function' ? (req) => this.remoteCapture(id, req) : null,
      });
      this.saveMeta(id,{research:{status:result.status,at:result.at,sources:result.sources.length,
        captures:result.assets.length,documents:docs.length,warnings:result.warnings.length,searchUsed:result.searchUsed}});
      for(const warning of result.warnings)this.log(id,warning);
      this.stage(id,'research','done',`${result.sources.length} nguồn · ${result.facts.length} trích dẫn · ${result.assets.length} tư liệu${result.reused?' (dùng lại)':''}`);
      return result;
    } catch(e) {
      this.log(id,'Research không hoàn tất: '+e.message);
      const fallbackDocs = docs.length ? mergeDocumentsIntoResearch(dir, null) : null;
      if (fallbackDocs) {
        writeJson(path.join(dir, 'research.json'), fallbackDocs);
        this.stage(id,'research','done',`${docs.length} tài liệu · ${fallbackDocs.facts.length} trích dẫn từ tệp tải lên`);
        return fallbackDocs;
      }
      this.stage(id,'research','done','Chưa có nguồn dùng được; kịch bản phải giữ dữ kiện chưa biết');
      return {sources:[],facts:[],assets:[],warnings:[e.message],status:'partial'};
    }
  }

  /** One call that fixes archetype, motif, hook and arc before the script. Best-effort: never blocks the pipeline. */
  async stageCreativeBrief(id, research, context) {
    if (this.cfg.research?.creativeBrief === false) return null;
    const file = path.join(this.dir(id), 'creative-brief.json');
    const docsFp = readProjectDocuments(this.dir(id)).documents.map(d => d.id).join(',');
    const fingerprint = creativeBriefFingerprint({ ...context, documentsFingerprint: docsFp }, research);
    try {
      if (fs.existsSync(file)) { const saved = readJson(file); if (saved.fingerprint === fingerprint && saved.brief) return saved.brief; }
    } catch { /* A malformed saved brief is simply regenerated. */ }
    this.stage(id, 'narrative', 'progress', 'Chọn góc kể: archetype, motif, hook và cung cảm xúc…');
    try {
      const bkC = this._readBrandKit(id);
      const bkVoiceC = bkC ? brandVoicePromptBlock(bkC, { language: context.language }) : '';
      const messages = [{ role: 'system', content: CREATIVE_BRIEF_SYSTEM }, { role: 'user', content: creativeBriefPrompt({ ...context, research, documentsContext: context.documentsContext || '' }) + bkVoiceC }];
      // Reasoning models spend part of max_tokens thinking before emitting JSON, so leave real headroom.
      const briefMaxTokens = Math.min(Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 10000 : 64000)), isSelftest ? 10000 : 64000);
      const result = await this._llm(id, 'creative_brief', messages, undefined, 'narrative', { maxTokens: briefMaxTokens, retries: 0, callTimeoutMs: 90000, reasoningEffort: 'low' });
      const brief = normalizeCreativeBrief(extractJson(result.text, { finishReason: result.finish }), research, { duration: context.duration, visualPresentation: context.visualPresentation || '', style_id: context.styleId || '', style_guides: context.styleGuides, brief: context.brief, noTts: context.noTts });
      if (!brief) { this.log(id, 'Creative brief: model không trả được góc kể dùng được; viết kịch bản không có định hướng.'); return null; }
      writeJson(file, { fingerprint, at: new Date().toISOString(), brief });
      this.log(id, `Creative brief: ${brief.archetype} · motif "${brief.motif.subject}" · hook ${brief.hook.options[brief.hook.chosen].type}`);
      return brief;
    } catch (e) {
      this.log(id, 'Creative brief không hoàn tất: ' + e.message);
      return null;
    }
  }

  create(brief, { duration = 30, language = 'vi', title, format = 'youtube', tts, noTts = undefined, mode = undefined, planningVersion = 4, collectionId, sharedDesign, templateSnapshot, templateInputs, userTemplateId = null, userTemplateMode = null, userTemplateSnapshot = null, brandKitId = null, brandKitSnapshot = null, briefIntake, enginesAsked = false, ownerId = null, autoPilot = false, customBgm = null, customVo = null, sfxMode = 'auto', captions = undefined, captionStyle = undefined, scriptGenre = '', visualPresentation = '' } = {}) {
    const baseId = `${stamp()}-${slugify(title || brief)}`;
    const id = fs.existsSync(this.dir(baseId)) ? `${baseId}-${randomUUID().slice(0, 8)}` : baseId;
    fs.mkdirSync(path.join(this.dir(id), 'llm'), { recursive: true });
    const silent = customVo ? false : (noTts === false ? false : Boolean(noTts || tts?.provider === 'none' || wantsNoTts(brief, tts)));
    const directiveLang = detectExplicitLanguageDirective(brief);
    const pickedCreateEleven = tts?.voiceId ? findElevenLabsVoice(tts.voiceId) : null;
    const resolvedLanguage = normalizeLanguage(
      directiveLang || (pickedCreateEleven?.language && !language ? pickedCreateEleven.language : '') || (language === 'vi' && pickedCreateEleven?.language === 'en' ? 'en' : language),
      'vi',
    );
    const effectiveDur = customVo?.duration > 0 ? Math.max(5, Math.round(customVo.duration)) : duration;
    const clampedDuration = clampDuration(effectiveDur);
    const isReel = mode === 'reel' && !customVo && silent && REEL_DURATIONS.includes(clampedDuration);
    const cleanGenre = normalizeScriptGenre(scriptGenre);
    const cleanVisualPres = (visualPresentation === 'world_action' || visualPresentation === 'editorial_slide') ? visualPresentation : '';
    const cleanSfxMode = normalizeSfxMode(sfxMode);
    const cleanCapStyle = captionStyle != null && captionStyle !== '' ? normalizeCaptionStyle(captionStyle, '') : '';
    const capFields = cleanCapStyle === 'off'
      ? { captions: false, captionStyle: 'off' }
      : cleanCapStyle
        ? { captions: captions !== false, captionStyle: cleanCapStyle }
        : (typeof captions === 'boolean' ? { captions, ...(!captions ? { captionStyle: 'off' } : {}) } : {});
    const resolvedTplMode = userTemplateMode === 'remix' ? 'remix' : 'strict';
    const m = { id, brief, ...(String(brief || '').trim() ? { originalBrief: String(brief).trim().slice(0, 2000) } : {}), duration: clampedDuration, language: resolvedLanguage, planningVersion: (userTemplateSnapshot?.id && resolvedTplMode === 'strict') ? 3 : (planningVersion === 3 ? 3 : 4), format: getFormat(format).key, status: 'created', createdAt: new Date().toISOString(), versions: 0, chat: [],
      ...(cleanGenre ? { scriptGenre: cleanGenre } : {}),
      ...(cleanVisualPres ? { visualPresentation: cleanVisualPres } : {}),
      ...(silent ? { noTts: true } : {}),
      ...(isReel ? { mode: 'reel' } : {}),
      ...(ownerId ? { ownerId } : {}),
      ...(autoPilot ? { autoPilot: true } : {}),
      ...(customBgm ? { customBgm } : {}),
      ...(cleanSfxMode !== 'auto' ? { sfxMode: cleanSfxMode } : {}),
      ...(customVo ? { customVo } : {}),
      ...capFields,
      ...(this.cfg.pipelineOptimization?.sceneManifestV1 && planningVersion !== 3 && !(userTemplateSnapshot?.id && resolvedTplMode === 'strict') ? { sceneManifestV1: true } : {}) };
    if (title) m.title = String(title).slice(0, 120);
    if (collectionId) m.collectionId = collectionId;
    if (briefIntake) m.briefIntake = briefIntake;
    if (templateSnapshot?.id && Number.isInteger(templateSnapshot.version)) m.templateSnapshot = JSON.parse(JSON.stringify(templateSnapshot));
    if (templateInputs && typeof templateInputs === 'object') m.templateInputs = JSON.parse(JSON.stringify(templateInputs));
    if (userTemplateSnapshot?.id) {
      writeJson(path.join(this.dir(id), 'user-template.json'), userTemplateSnapshot);
      m.userTemplateId = String(userTemplateSnapshot.id);
      m.userTemplateMode = resolvedTplMode;
      m.userTemplateSnapshot = {
        id: userTemplateSnapshot.id,
        name: userTemplateSnapshot.name,
        format: userTemplateSnapshot.format,
        duration: userTemplateSnapshot.duration,
        sceneCount: Array.isArray(userTemplateSnapshot.sceneGuides) ? userTemplateSnapshot.sceneGuides.length : 0,
        slotCount: Array.isArray(userTemplateSnapshot.slots) ? userTemplateSnapshot.slots.length : 0,
      };
      const usedEngines = [...new Set((userTemplateSnapshot.storyboardSkeleton?.scenes || []).flatMap(sc => sc?.render_plan?.engines || []))];
      m.engines = usedEngines.length ? usedEngines : ['canvas2d'];
      m.enginesAsked = true;
      m.enginesFrom = 'user-template';
    } else if (userTemplateId) {
      m.userTemplateId = String(userTemplateId);
      m.userTemplateMode = resolvedTplMode;
    }
    if (sharedDesign) {
      m.sharedDesign = JSON.parse(JSON.stringify(sharedDesign));
      m.engines = pickEngines(sharedDesign.defaults?.engines);
      /* Thiết kế dùng chung giữ phong cách/engine đã lưu làm ngữ cảnh; nếu caller tách nhánh từ
         session cũ đã chốt thiết kế thì không hỏi lại kỹ thuật dựng trừ khi cần. */
      m.enginesAsked = Boolean(enginesAsked);
      m.enginesFrom = enginesAsked ? 'shared_design' : 'shared-design';
    }
    if (templateSnapshot?.id) { m.engines = ['canvas2d']; m.enginesAsked = true; m.enginesFrom = 'template'; }
    if (userTemplateSnapshot?.id) {
      const usedEngines = [...new Set((userTemplateSnapshot.storyboardSkeleton?.scenes || []).flatMap(sc => sc?.render_plan?.engines || []))];
      m.engines = usedEngines.length ? usedEngines : ['canvas2d'];
      m.enginesAsked = true;
      m.enginesFrom = 'user-template';
    }
    /* Lưu cấu hình giọng đọc theo project (VieNeu hoặc ElevenLabs vi/en hợp lệ); provider không hợp lệ bị bỏ qua. */
    const createProv = String(tts?.provider || (isElevenLabsVoiceId(tts?.voiceId) ? 'elevenlabs' : '')).trim().toLowerCase();
    if (!silent && !isRemovedTtsProvider(createProv) && (tts?.voiceId || (createProv && (createProv === 'default' || this.cfg.ttsProviders?.[createProv])))) {
      if (createProv === 'elevenlabs') {
        if (this.cfg.ttsProviders?.elevenlabs) {
          const pickedEl = tts?.voiceId
            ? findElevenLabsVoice(tts.voiceId)
            : findElevenLabsVoice(isEnglishLanguage(resolvedLanguage) ? ELEVENLABS_DEFAULT_EN_VOICE_ID : this.cfg.ttsProviders.elevenlabs.voiceId);
          if (pickedEl) {
            m.tts = { provider: 'elevenlabs', voiceId: pickedEl.id, voiceName: pickedEl.name };
          }
        }
      } else {
        const safeProv = createProv && (createProv === 'default' || this.cfg.ttsProviders?.[createProv])
          ? createProv
          : (this.cfg.ttsProviders?.vieneu ? 'vieneu' : 'default');
        m.tts = { provider: safeProv, ...(tts.voiceId ? { voiceId: tts.voiceId } : {}), ...(tts.voiceName ? { voiceName: tts.voiceName } : {}) };
      }
    } else if (!silent && !tts?.voiceId && !createProv && isEnglishLanguage(resolvedLanguage) && this.cfg.ttsProviders?.elevenlabs) {
      const pickedEl = findElevenLabsVoice(ELEVENLABS_DEFAULT_EN_VOICE_ID);
      if (pickedEl) m.tts = { provider: 'elevenlabs', voiceId: pickedEl.id, voiceName: pickedEl.name };
    }
    if (brandKitSnapshot?.id) {
      const mascotRelFile = materializeBrandKitMedia(brandKitSnapshot, this.dir(id));
      writeJson(path.join(this.dir(id), 'brand-kit.json'), {
        ...brandKitSnapshot,
        ...(mascotRelFile ? { _mascotRelFile: mascotRelFile } : {}),
      });
      m.brandKitId = String(brandKitSnapshot.id);
      m.brandKitSnapshot = {
        id: brandKitSnapshot.id,
        name: brandKitSnapshot.name,
        hasVoiceDna: Boolean(brandKitSnapshot.voiceDna?.enabled),
        hasMascot: Boolean(brandKitSnapshot.mascot?.enabled),
        lockPalette: Boolean(brandKitSnapshot.visual?.lockPalette),
      };
      if (brandKitSnapshot.visual?.lockPalette && !sharedDesign) {
        m.sharedDesign = {
          version: 0,
          visual: {
            palette: brandKitSnapshot.visual.palette,
            ...(brandKitSnapshot.visual.font ? { font: brandKitSnapshot.visual.font } : {}),
          },
          defaults: { format: m.format },
        };
      }
      if (!silent && !customVo && !tts?.voiceId && !createProv && brandKitSnapshot.audio?.ttsVoiceId) {
        const bkVoiceId = brandKitSnapshot.audio.ttsVoiceId;
        const bkProv = brandKitSnapshot.audio.ttsProvider || (isElevenLabsVoiceId(bkVoiceId) ? 'elevenlabs' : 'vieneu');
        if (bkProv === 'elevenlabs' && this.cfg.ttsProviders?.elevenlabs) {
          const picked = findElevenLabsVoice(bkVoiceId);
          if (picked) m.tts = { provider: 'elevenlabs', voiceId: picked.id, voiceName: picked.name };
        } else if (bkProv !== 'elevenlabs') {
          m.tts = { provider: bkProv, voiceId: bkVoiceId, ...(brandKitSnapshot.audio.ttsVoiceName ? { voiceName: brandKitSnapshot.audio.ttsVoiceName } : {}) };
        }
      }
      if (!silent && !customVo && brandKitSnapshot.audio?.ttsSpeed && m.tts && !m.tts.speed) {
        m.tts = { ...m.tts, speed: brandKitSnapshot.audio.ttsSpeed };
      }
    } else if (brandKitId) {
      m.brandKitId = String(brandKitId);
    }
    this.saveMeta(id, m);
    return id;
  }

  /** Nhập một file .js có sẵn (như claude_intro_project.js) làm project độc lập — chưa có giọng đọc, chỉ nhạc + SFX. */
  ingest(file, name) {
    const id = slugify(name || path.basename(file, '.js')), d = this.dir(id); fs.mkdirSync(d, { recursive: true });
    fs.copyFileSync(file, path.join(d, 'project.js')); fs.chmodSync(path.join(d, 'project.js'), 0o644); // file nguồn có thể chỉ-đọc
    this.saveMeta(id, { id, brief: `Nhập từ ${path.basename(file)}`, standalone: true, status: 'imported', createdAt: new Date().toISOString(), versions: 1, chat: [] });
    return id;
  }

  /* Sổ chi phí MỘT NGUỒN (P0): chat() và streamText đều ghi qua đây. Nhận cả hai shape — OpenAI
     (prompt_tokens/completion_tokens) và AI SDK (inputTokens/outputTokens). Không ước lượng bằng ký tự:
     một con số suy đoán nằm cạnh con số đo sẽ được đọc như số đo. */
  addCost(id, label, usage, owner = null, { budgetCharge = null, estimated = false } = {}) {
    if (this._removed?.has(id) || !fs.existsSync(this.metaPath(id))) return;
    const u = usage || {}, c = this.meta(id).cost || { into: 0, out: 0, selfRepair: 0, rounds: {} };
    const into = +u.prompt_tokens || +u.inputTokens || 0, out = +u.completion_tokens || +u.outputTokens || 0;
    const self = label === 'repair' || label === 'edit';
    const total = into + out, budget = owner === 'userEdit' ? editBudget(this.meta(id), this.cfg) : null;
    this.saveMeta(id, { cost: { ...c, into: (c.into || 0) + into, out: (c.out || 0) + out, selfRepair: (c.selfRepair || 0) + (self ? total : 0),
      userEdit: (c.userEdit || 0) + (owner === 'userEdit' ? total : 0), autoRepair: (c.autoRepair ?? c.selfRepair ?? 0) + (self && owner !== 'userEdit' ? total : 0),
      rounds: { ...(c.rounds || {}), [label]: (c.rounds?.[label] || 0) + 1 } },
      ...(budget ? { editBudget: { ...budget, spentTokens: budget.spentTokens + (budgetCharge ?? total), lastActualTokens: budgetCharge ?? total,
        lastUsageEstimated: estimated, reservationCharged: true } } : {}) });
  }

  async _llm(id, label, messages, onTok, kind, options = {}) {
    if (this.cancelled(id)) {
      throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
    }
    /* Ba vai, ba model tùy cấu hình: hội thoại/điều phối (chat), viết + sửa code (code), phần còn lại
       (kịch bản = heavy). Tách 'code' ra khỏi 'heavy' vì DELYAI quay pool NGẪU NHIÊN: ba build liên tiếp
       ba backend khác nhau, nên "code tốt" và "kịch bản tốt" không bao giờ đi cùng nhau nữa. */
    const k = kind || (label === 'orchestrator' || label === 'chat' ? 'chat'
      : label === 'code' ? 'code'
        : label === 'repair' || label === 'edit' ? 'repair'
          : label === 'critic' ? 'critic'
            : ['creative_brief', 'narrative', 'storyboard', 'timing_edit', 'audio_plan'].includes(label) ? label : 'heavy');
    /* Chặn TRƯỚC khi gọi mạng: một dump tồn tại là tiền đã mất. */
    if (!options.userEdit && overBudget(this.cfg, this.meta(id), label)) {
      const cost = this.meta(id).cost || {}, spent = cost.autoRepair ?? cost.selfRepair ?? 0;
      const cap = +this.cfg.repairTokenBudget || +this.cfg.router?.repairTokenBudget || REPAIR_TOKEN_BUDGET;
      throw new Error(`HẾT NGÂN SÁCH TỰ SỬA ${label} (${spent.toLocaleString('en')} token / trần ${cap.toLocaleString('en')}) — báo người dùng các cảnh báo còn lại, đừng gọi model thêm`);
    }
    const model = await resolveModelFor(this.cfg, k); let last = 0, chars = 0, think = '', codeAcc = '', textAcc = '';
    const reviewBudget = this.meta(id).reviewLoop;
    const requestOptions = Object.fromEntries(['maxTokens', 'maxStreamBytes', 'callTimeoutMs', 'retries', 'reasoningEffort', 'temperature']
      .filter(key => options[key] !== undefined).map(key => [key, options[key]]));
    let callCfg = this.cfg, callOptions = requestOptions;
    if (options.userEdit) callOptions = { ...requestOptions, maxTokens: options.maxTokens,
      maxStreamBytes: Math.min(Number.isFinite(options.maxStreamBytes) ? options.maxStreamBytes : options.maxTokens * 4, options.maxTokens * 4),
      reasoningEffort: this.cfg.userEditReasoningEffort || 'low', retries: 0 };
    if (!options.userEdit && reviewBudget?.status === 'in_progress' && ['edit', 'critic'].includes(label)) {
      const cost = this.meta(id).cost || {}, remainingMs = reviewBudget.deadlineMs - Date.now();
      const remainingTokens = reviewBudget.limits.tokens - ((cost.into || 0) + (cost.out || 0) - reviewBudget.initialCost);
      if (remainingMs <= 0 || remainingTokens <= 0) throw new Error('Hết ngân sách review');
      callCfg = { ...this.cfg, router: { ...this.cfg.router, callTimeoutMs: Math.min(this.cfg.router.callTimeoutMs || Infinity, remainingMs) } };
      const reviewCeiling = isSelftest ? 8000 : 64000;
      const maxTokens = Math.max(1, Math.min(this.cfg.router.maxTokens || reviewCeiling, reviewCeiling, remainingTokens,
        Number.isFinite(options.maxTokens) ? options.maxTokens : Infinity));
      callOptions = { ...callOptions, retries: 0, maxTokens };
      if (Number.isFinite(callOptions.maxStreamBytes)) callOptions.maxStreamBytes = Math.min(callOptions.maxStreamBytes, maxTokens * 4);
    }
    const span = startSpan({ dir: this.dir(id), runId: this._runIds.get(id), phase: label,
      attempt: options.attempt ?? 0, model, contextMode: options.contextMode || this.cfg.pipelineOptimization?.contextMode || 'legacy',
      promptBytes: Buffer.byteLength(JSON.stringify(messages)), sceneIndexes: options.sceneIndexes || [] });
    const stageCopy = {
      narrative: 'Đang hoàn thiện kịch bản lời kể…',
      creative_brief: 'Đang xây dựng định hướng sáng tạo…',
      storyboard: 'Đang thiết kế các phân cảnh…',
      code: 'Đang dựng hoạt họa và chuyển động…',
      critic: 'Đang kiểm tra chất lượng hoạt họa…',
      repair: 'Đang tối ưu hóa chuyển động…',
      timing_edit: 'Đang tinh chỉnh nhịp điệu…',
      voice: 'Đang khởi tạo giọng đọc lồng tiếng…'
    };
    const silentStage = Boolean(options.silentStage);
    if (!silentStage) this.stage(id, label, 'progress', stageCopy[label] || 'Đang xử lý nội dung sáng tạo…');
    const FLUSH_MS = 90;
    const FLUSH_CHARS = 240;
    let thinkAcc = '';
    let thinkTimer = null;
    let tokTimer = null;
    let lastThinkEmitAt = 0;
    let lastTokEmitAt = 0;
    const flushTokens = () => {
      if (tokTimer) {
        clearTimeout(tokTimer);
        tokTimer = null;
      }
      if (label === 'code') {
        if (!codeAcc) return;
        if (!silentStage) this._emit({ id, type: 'tokens', stage: label, chars, delta: codeAcc, text: codeAcc, ...(options.chunkIndex != null ? { chunkIndex: options.chunkIndex } : {}) });
        codeAcc = '';
        lastTokEmitAt = Date.now();
        return;
      }
      if (!textAcc) return;
      const chunk = textAcc;
      textAcc = '';
      lastTokEmitAt = Date.now();
      if (!silentStage) this._emit({ id, type: 'tokens', stage: label, chars, delta: chunk, text: chunk });
      onTok?.(chars, chunk);
    };
    const flushThinking = () => {
      if (thinkTimer) {
        clearTimeout(thinkTimer);
        thinkTimer = null;
      }
      if (!thinkAcc) return;
      if (!silentStage) this._emit({ id, type: 'thinking', stage: label, text: thinkAcc });
      thinkAcc = '';
      lastThinkEmitAt = Date.now();
    };
    let r;
    try { r = await chat(callCfg, { messages, model, signal: options.signal || this._abort.get(id)?.signal || null, ...callOptions,
      /* Gửi KÈM delta chữ cho cả code lẫn các pha kịch bản/suy nghĩ: UI nhận token thời gian thực,
         Claude thinking stream mở và đóng từng bước mượt mà (gom batch ~90ms tránh bão SSE). */
      onToken: (d, n) => {
        chars = n;
        if (label === 'code') {
          codeAcc += d;
          onTok?.(n, d);
          if (codeAcc.length >= FLUSH_CHARS || Date.now() - lastTokEmitAt >= FLUSH_MS) {
            flushTokens();
          } else if (!tokTimer) {
            tokTimer = setTimeout(flushTokens, FLUSH_MS);
            tokTimer?.unref?.();
          }
        } else {
          textAcc += d;
          if (textAcc.length >= FLUSH_CHARS || Date.now() - lastTokEmitAt >= FLUSH_MS) {
            flushTokens();
          } else if (!tokTimer) {
            tokTimer = setTimeout(flushTokens, FLUSH_MS);
            tokTimer?.unref?.();
          }
        }
      },
      onReasoning: d => {
        think += d;
        thinkAcc += d;
        if (thinkAcc.length >= FLUSH_CHARS || Date.now() - lastThinkEmitAt >= FLUSH_MS) {
          flushThinking();
        } else if (!thinkTimer) {
          thinkTimer = setTimeout(flushThinking, FLUSH_MS);
          thinkTimer?.unref?.();
        }
      } });
      flushThinking();
      flushTokens();
      if (!this._removed.has(id)) {
        span.finish({ status: 'ok', usage: r.usage, model: r.model, outputBytes: Buffer.byteLength(r.text || '') });
      }
    }
    catch (error) {
      flushThinking();
      flushTokens();
      if (!this._removed.has(id)) {
        span.finish({ status: error.code === 'LLM_CALL_TIMEOUT' ? 'timeout' : error.name === 'AbortError' ? 'aborted' : 'error',
          usage: error.usage, errorCode: error.code || error.name });
      }
      if (options.userEdit && !this._removed.has(id) && fs.existsSync(this.metaPath(id))) {
        const input = error.usage?.prompt_tokens, output = error.usage?.completion_tokens;
        const hasUsage = Number.isFinite(input) && Number.isFinite(output) && input >= 0 && output >= 0;
        this.addCost(id, label, hasUsage ? error.usage : {}, 'userEdit', { budgetCharge: hasUsage ? input + output : options.estimate.totalTokens, estimated: !hasUsage });
        const b = editBudget(this.meta(id), this.cfg); this.saveMeta(id, { editBudget: { ...b, lastUsageEstimated: !hasUsage, lastOutputTokens: hasUsage ? output : null,
          lastOutputLimit: options.maxTokens, lastOutputExceeded: hasUsage && output > options.maxTokens, lastReservationExceeded: hasUsage && input + output > options.estimate.totalTokens } });
      }
      throw error;
    }
    if (this._removed.has(id) || !fs.existsSync(this.metaPath(id))) return r;
    const tokenCount = value => value != null && Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : null;
    const input = tokenCount(r.usage?.prompt_tokens ?? r.usage?.inputTokens), output = tokenCount(r.usage?.completion_tokens ?? r.usage?.outputTokens);
    const reasoningTok = tokenCount(r.usage?.completion_tokens_details?.reasoning_tokens ?? r.usage?.reasoning_tokens ?? r.usage?.thinking_tokens) || 0;
    const visibleOutput = output != null ? Math.max(0, output - reasoningTok) : null;
    const hasUsage = input != null && output != null;
    this.addCost(id, label, r.usage, options.userEdit ? 'userEdit' : null, options.userEdit
      ? { budgetCharge: (input ?? options.estimate.inputTokens) + (output ?? options.estimate.outputMaxTokens), estimated: !hasUsage } : {});
    if (options.userEdit) {
      const b = editBudget(this.meta(id), this.cfg);
      this.saveMeta(id, { editBudget: { ...b, lastUsageEstimated: !hasUsage, lastOutputTokens: output,
        lastOutputLimit: options.maxTokens, lastOutputExceeded: visibleOutput != null && visibleOutput > options.maxTokens,
        lastReservationExceeded: hasUsage && input + visibleOutput > options.estimate.totalTokens } });
    }
    /* Model reasoning chảy hết rồi mới tới lượt nói tổng kết → UI fold nó vào message; cap 4000 cho meta.json nhẹ. */
    if (r.reasoning?.text && think) this._lastThinking = { stage: label, text: r.reasoning.text.slice(0, 4000) };
    fs.mkdirSync(path.join(this.dir(id), 'llm'), { recursive: true });
    /* Dump là bằng chứng ĐỌC được, không phải kho ảnh: ảnh base64 (10 khung ≈ 800 KB) được thay bằng
       dấu vết độ lớn, đủ để biết critic thật sự có nhìn ảnh mà không phình thư mục llm/. */
    const dumpMsgs = (Array.isArray(messages) ? messages : []).map(m => (!m || typeof m.content === 'string' ? m : {
      ...m,
      content: (m.content || []).map(p => p && p.type === 'image_url'
        ? { type: 'image_url', image_url: `[jpeg ${Math.round(((p.image_url?.url || '').length || 0) * 0.75 / 1024)} KB — đã lược base64)]` } : p),
    }));
    writeJson(path.join(this.dir(id), 'llm', `${Date.now()}-${label}.json`), { model: r.model, usage: r.usage, messages: dumpMsgs, response: r.text });
    /* Cost records provider usage; editBudget also reserves conservatively when usage is unavailable. */
    /* meta.model là "con cuối cùng" — dễ hiểu nhầm khi mỗi pha một backend; ghi rõ theo từng pha. */
    this.saveMeta(id, { model: r.model, models: { ...(this.meta(id).models || {}), [label]: r.model } }); void chars; return r;
  }

  /** Continue mid-JSON outputs when an upstream proxy or model truncates a stream without finishing. */
  async _continueTruncatedJson(id, label, attemptMessages, firstRes, { maxHops = 2, maxTokens, callTimeoutMs = 180000, stageName = label, acceptStandalone = null } = {}) {
    const canParseCompleteJson = (txt) => {
      try {
        const parsed = extractJson(txt);
        return Boolean(parsed && typeof parsed === 'object');
      } catch {
        return false;
      }
    };

    let combinedText = firstRes?.text || '';
    let lastFinish = firstRes?.finish ?? null;
    let totalReasoningChars = firstRes?.reasoning?.chars || 0;
    let hops = 0;

    while (hops < maxHops && combinedText.trim().length >= 200 && !canParseCompleteJson(combinedText) && looksLikeTruncatedJson(combinedText)) {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
      hops++;
      const tailSnippet = combinedText.slice(-260);
      this.log(id, `Phản hồi JSON (${label}) bị ngắt giữa chừng (${combinedText.length}c, finish=${lastFinish || 'eof'}) — đang nối tiếp phần còn lại (${hops}/${maxHops})`);
      this.stage(id, stageName, 'progress', `Đang viết nối tiếp phần JSON còn lại (${hops}/${maxHops})…`);

      const contMessages = [
        ...attemptMessages,
        { role: 'assistant', content: combinedText },
        {
          role: 'user',
          content: `Phản hồi JSON ở trên vừa bị ngắt giữa chừng ngay tại đoạn cuối:\n${tailSnippet}\nHãy VIẾT TIẾP NGAY TỪ KÝ TỰ TIẾP THEO để hoàn thành và đóng kín toàn bộ JSON hợp lệ (không lặp lại phần đã viết, không mở lại khối \`\`\`json, không thêm lời giải thích).`,
        },
      ];

      const rCont = await this._llm(id, label, contMessages, undefined, undefined, {
        maxTokens,
        callTimeoutMs,
        retries: 0,
        reasoningEffort: 'low',
      });
      lastFinish = rCont.finish ?? null;
      totalReasoningChars += rCont.reasoning?.chars || 0;

      const contRaw = rCont.text || '';
      if (!contRaw.trim()) break;

      if (typeof acceptStandalone === 'function' && !looksLikeTruncatedJson(contRaw) && contRaw.includes('{')) {
        try {
          const probe = extractJson(contRaw, { finishReason: rCont.finish });
          if (acceptStandalone(probe)) {
            combinedText = contRaw;
            continue;
          }
        } catch { /* fall through to stitching */ }
      }

      combinedText = stitchJsonContinuation(combinedText, contRaw);
    }

    return {
      ...firstRes,
      text: combinedText,
      finish: lastFinish,
      reasoning: { ...(firstRes?.reasoning || {}), chars: totalReasoningChars },
      continuationHops: hops,
    };
  }

  /** Continue mid-JavaScript code chunks when an upstream proxy or model cuts off a stream before completing all functions. */
  async _continueTruncatedCode(id, chunk, baseMessages, firstRes, { maxHops = 2, onChunkUpdate = null } = {}) {
    const isChunkComplete = (rawText) => {
      const cleaned = this._clean(rawText);
      if (!looksLikeCode(cleaned)) return false;
      const fns = topLevelFunctions(cleaned);
      const completeNames = new Set(fns.filter(f => f.complete !== false).map(f => f.name));
      if ((chunk?.names || []).some(name => !completeNames.has(name))) return false;
      if (chunk?.index === 0 && !hasSceneDefinition(cleaned)) return false;
      return true;
    };

    let combinedText = firstRes?.text || '';
    let lastFinish = firstRes?.finish ?? null;
    let hops = 0;

    while (hops < maxHops && combinedText.trim().length >= 200 && !isChunkComplete(combinedText)) {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
      hops++;
      const tailSnippet = combinedText.slice(-260);
      const chunkLabel = (chunk?.names || []).join(', ') || `cụm ${(chunk?.index ?? 0) + 1}`;
      this.log(id, `Phản hồi code (${chunkLabel}) bị ngắt giữa chừng (${combinedText.length}c, finish=${lastFinish || 'eof'}) — đang nối tiếp phần còn lại (${hops}/${maxHops})`);
      this.stage(id, 'code', 'progress', `Cảnh ${chunkLabel} bị ngắt giữa chừng — đang viết nối tiếp (${hops}/${maxHops})…`);

      const needScenesDecl = chunk?.index === 0 ? ' và mảng `const SCENES = [...]`' : '';
      const contMessages = [
        ...baseMessages,
        { role: 'assistant', content: combinedText },
        {
          role: 'user',
          content: `Code JavaScript ở trên vừa bị ngắt giữa chừng ngay tại đoạn cuối:\n${tailSnippet}\nHãy VIẾT TIẾP NGAY TỪ KÝ TỰ TIẾP THEO để hoàn thành toàn bộ các hàm được giao (${chunkLabel}${needScenesDecl}) đúng cú pháp JavaScript hoàn chỉnh (không lặp lại phần đã viết, không mở lại khối \`\`\`js, không thêm lời giải thích).`,
        },
      ];

      const rCont = await this._llm(id, 'code', contMessages, undefined, undefined, {
        retries: 0,
        reasoningEffort: 'low',
        sceneIndexes: chunk?.scenes || [],
        chunkIndex: chunk?.index,
      });
      lastFinish = rCont.finish ?? null;

      const contRaw = rCont.text || '';
      if (!contRaw.trim()) break;

      if (isChunkComplete(contRaw)) {
        combinedText = contRaw;
        onChunkUpdate?.(combinedText);
        break;
      }

      combinedText = stitchCodeContinuation(combinedText, contRaw);
      onChunkUpdate?.(combinedText);
    }

    return { ...firstRes, text: combinedText, finish: lastFinish, continuationHops: hops };
  }

  /* ---------------- 1. kịch bản ---------------- */
  async stageNarrative(id, research=null) {
    const dir = this.dir(id);
    const m = this.meta(id), dialogueText = this.chatTranscript(id, { max: 14, per: 400 });
    const hasCustomVo = Boolean(m.customVo?.segments?.length);
    const noTts = hasCustomVo ? false : Boolean(m.noTts || wantsNoTts(`${m.brief}\n${dialogueText}`, m));
    if (noTts && !m.noTts) this.saveMeta(id, { noTts: true });
    const documentsContext = documentsContextBlock(dir, { maxChars: 6000 });
    const documentTexts = projectDocumentTexts(dir);
    const mergedResearch = mergeDocumentsIntoResearch(dir, research) || research;
    const context = { brief: m.brief, dialogue: dialogueText, duration: hasCustomVo ? Math.max(5, Math.round(m.customVo.duration)) : m.duration, format: m.format, language: m.language, rate: m.speechRate,
      scriptGenre: m.scriptGenre || '', visualPresentation: m.visualPresentation || '', styleId: m.stylePin?.id || '',
      researchFacts: mergedResearch?.facts || [], documentTexts, documentsContext, noTts };
    this.stage(id, 'narrative', 'start', hasCustomVo
      ? `Xây dựng kịch bản hình ảnh khớp ${m.customVo.segments.length} đoạn giọng đọc tải lên (${Number(m.customVo.duration).toFixed(1)}s)…`
      : (noTts ? 'Thiết kế cấu trúc Motion Graphics (BGM + SFX, không thoại)…' : 'Viết lời kể liên tục và review ý trước phân cảnh…'));
    const narrativePath = path.join(dir, 'narrative.json'), reviewPath = path.join(dir, 'story-review.json');
    const lastUserText = [...(m.chat || [])].reverse().find(item => item.role === 'user')?.text || '';
    const affirmative = /^(?:ok(?:ay)?|yes|đồng ý|làm đi|làm luôn|tiếp tục|cứ làm|được|go ahead)[.!\s]*$/i.test(String(lastUserText).trim());
    const hasSavedBlockedDraft = !fs.existsSync(path.join(dir, 'storyboard.json')) && fs.existsSync(narrativePath) && fs.existsSync(reviewPath)
      && readJson(reviewPath).blocking;
    const pendingRepair = !hasCustomVo && affirmative && hasSavedBlockedDraft;
    const repairLocked = pendingRepair && m.editorialRepair?.used === true;
    await this.ensureMediaAnalyzed(id);
    const isSelftest = /selftest/i.test(process.argv[1] || '');
    const verbatimRequested = m.scriptGenre === 'verbatim_script' || detectUserProvidedScript(m.brief, dialogueText);
    const shouldBuildCreativeBrief = !pendingRepair && !verbatimRequested && (
      Boolean(mergedResearch?.facts?.length || documentsContext || m.scriptGenre)
      || (!isSelftest && m.duration >= 45)
    );
    const creativeBrief = shouldBuildCreativeBrief ? await this.stageCreativeBrief(id, mergedResearch, context) : null;
    const rawVisualAssets = readVisualAssets(this.dir(id), { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe }).assets.filter(isEligibleVisualAsset);
    const narrBriefText = `${m.brief}\n${dialogueText}`;
    const narrHasUrl = extractBriefUrls(narrBriefText).length > 0;
    const skipAutoSearchNarr = !narrHasUrl && (isPure2DStyle({ style_id: m.stylePin?.id || '' }, narrBriefText) || shouldSkipAutoWebCapture(narrBriefText));
    const visualAssets = skipAutoSearchNarr ? rawVisualAssets.filter(a => !isAutoSearchAsset(a)) : rawVisualAssets;
    const customVoDirective = hasCustomVo
      ? `\nGIỌNG ĐỌC TẢI LÊN CỐ ĐỊNH (${Number(m.customVo.duration).toFixed(2)}s — KHÔNG ĐƯỢC VIẾT LẠI LỜI):
Người dùng đã cung cấp sẵn file thu âm lời đọc gồm đúng ${m.customVo.segments.length} phân đoạn nối tiếp:
${JSON.stringify(m.customVo.segments.map((s, idx) => ({ id: s.id || `u${idx + 1}`, start: s.start, end: s.end, d: s.d, text: s.text })))}
Yêu cầu BẮT BUỘC:
- GIỮ NGUYÊN VẸN đúng ${m.customVo.segments.length} \`utterances\` theo đúng \`id\` (${m.customVo.segments[0]?.id || 'u1'}..${m.customVo.segments[m.customVo.segments.length - 1]?.id || `u${m.customVo.segments.length}`}) và \`text\`; TUYỆT ĐỐI KHÔNG thêm, bớt, gộp hay viết lại lời thoại.
- Nhiệm vụ chính: gắn \`beatRole\` phù hợp cho từng utterance (nếu hợp) và nhóm các utterance theo thứ tự thời gian thành các \`beats\` thị giác giàu tính kể chuyện (\`claim\`, \`evidence\` mô tả hình ảnh/3D/2D khớp lời).`
      : '';
    /* Nhấn nhá chỉ bật khi project đọc bằng ElevenLabs: VieNeu không diễn được tag cảm xúc. */
    const expressiveVoice = !hasCustomVo && this.cfgFor(id)?.tts?.header === 'xi-api-key';
    const bkNarr = this._readBrandKit(id);
    const bkNarrBlock = bkNarr ? brandVoicePromptBlock(bkNarr, { language: m.language }) : '';
    let messages = [{ role: 'system', content: NARRATIVE_SYSTEM }, { role: 'user', content: narrativePrompt({ ...context, research: mergedResearch, documentsContext, creativeBrief, assets: visualAssets, expressiveVoice,
      timingFeedback: !hasCustomVo && m.timingReview ? { duration: m.duration, report: m.timingReview, budget: m.wordBudget } : null }) + customVoDirective + bkNarrBlock }];
    let narrative, review, textEditBase;
    let rounds = 2;
    if (pendingRepair) {
      narrative = normalizeNarrative(readJson(narrativePath));
      review = readJson(reviewPath);
      if (repairLocked) {
        rounds = 0;
        this.log(id, 'Cổng biên tập: bản đã lưu đã được sửa đúng một lần; không gọi model lại khi nhận thêm câu xác nhận chung.');
      } else {
        /* "ok/làm đi" sau cổng biên tập là ủy quyền sửa đúng bản đang chờ, không phải yêu cầu viết
           lại từ đầu. Một lượt duy nhất, giữ provenance, bỏ claim không có nguồn và đáp ứng sàn lời. */
        this.saveMeta(id, { editorialRepair: { used: true, at: new Date().toISOString() } });
        rounds = 1;
        messages = [{ role: 'system', content: NARRATIVE_SYSTEM }, { role: 'user', content:
          `Sửa đúng bản narrative đang chờ duyệt; không viết lại từ đầu. Đây là lượt sửa cuối, chỉ một lần.\n` +
          `Mục tiêu: video ${context.duration}s; kiểm tra speech budget và đưa lời ít nhất lên sàn ${narrativeBudget(narrative, context).minUnits} đơn vị, không thêm dữ kiện chưa xác nhận.\n` +
          `Các lỗi cần xử lý: ${JSON.stringify(review.issues)}\n` +
          `Với fact kind=provided thiếu trích dẫn, bỏ claim/fact không được chứng minh và gỡ các tham chiếu factId liên quan; không tự đổi nhãn để lách kiểm tra. Chỉ thêm giải thích không khẳng định sự kiện cụ thể. Giữ cấu trúc, audience, takeaway, narration và các ý đã có khi có thể. Trả narrative JSON đầy đủ.\n` +
          `Bản hiện tại: ${JSON.stringify(narrative)}` }];
        this.stage(id, 'narrative', 'progress', 'Sửa đúng bản lời đang chờ (một lượt cuối, không tạo bản mới)…');
      }
    } else if (m.editorialRepair?.used) {
      // Một yêu cầu mới có nội dung (ví dụ thêm nguồn) mở bản thảo mới; câu xác nhận chung thì không.
      this.saveMeta(id, { editorialRepair: null });
    }
    const cfgMaxNarr = Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 16000 : 64000));
    const narrativeMaxTokens = isSelftest
      ? (m.duration <= 30 ? Math.min(cfgMaxNarr, 16000) : Math.min(cfgMaxNarr, 24000))
      : Math.min(cfgMaxNarr, 64000);
    const pendingRepairMaxTokens = Math.min(cfgMaxNarr, isSelftest ? 10000 : 64000);
    const baseNarrativeMessages = messages.map(msg => ({ ...msg }));
    let attemptNarrativeMaxTokens = pendingRepair ? pendingRepairMaxTokens : narrativeMaxTokens;
    let lastJsonTruncated = false;
    const narrEffort = String(this.cfg.router?.storyboardReasoningEffort || 'low').trim();
    const narrEffortOpt = narrEffort && narrEffort !== 'default' ? { reasoningEffort: narrEffort } : {};
    for (let round = 0; round < rounds; round++) {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
      let result;
      try {
        result = await this._llm(id, 'narrative', messages, undefined, undefined, pendingRepair
          ? { maxTokens: attemptNarrativeMaxTokens, callTimeoutMs: 120000, retries: 0 }
          : { maxTokens: attemptNarrativeMaxTokens, callTimeoutMs: 180000, retries: 1, ...narrEffortOpt });
        result = await this._continueTruncatedJson(id, 'narrative', messages, result, {
          maxHops: 1,
          maxTokens: Math.min(cfgMaxNarr, Math.max(attemptNarrativeMaxTokens, isSelftest ? 16000 : 64000)),
          callTimeoutMs: 180000,
          stageName: 'narrative',
          acceptStandalone: (obj) => Array.isArray(obj?.utterances) || Array.isArray(obj?.beats),
        });
      } catch (error) {
        if (!this.cancelled(id) && error?.code !== 'JOB_CANCELLED' && error?.name !== 'AbortError') {
          this.stage(id, 'narrative', 'error', error.message);
        }
        throw error;
      }
      lastJsonTruncated = false;
      try {
        const parsed=extractJson(result.text, { finishReason: result.finish });
        if (hasCustomVo) {
          narrative = lockCustomVoNarrative(parsed, m.customVo);
          review = { status: 'reviewed_clear', blocking: false, issues: [] };
        } else {
          const candidate=bindFactSources(textEditBase?applyNarrativeBudgetEdit(textEditBase,parsed,narrativeBudget(textEditBase,context)):normalizeNarrative(parsed),mergedResearch);
          // Budget paragraphs before segmentation; otherwise a sentence split for TTS gets an
          // artificially tiny rewriting quota. Check that the final text also segments safely.
          segmentNarrative(candidate);
          narrative=candidate;review = reviewNarrative(candidate, context);
        }
      } catch (e) {
        if (hasCustomVo && round === 1) {
          narrative = lockCustomVoNarrative({}, m.customVo);
          review = { status: 'reviewed_clear', blocking: false, issues: [] };
        } else {
          lastJsonTruncated = e?.code === 'JSON_TRUNCATED' || result.finish === 'length';
          review = { status: 'needs_review', blocking: true, issues: [...(review?.issues||[]),{ severity: 'high', problem: e.message }] };
        }
      }
      /* Hai quyết định 17/10 đã TRIỆT TIÊU NHAU ở đây: over-budget hạ xuống `info`, còn
         reviewNeedsFix thì bỏ qua mọi `info` ⇒ nhánh budgetOnly bên dưới KHÔNG BAO GIỜ chạy với bản
         THỪA lời, mặc dù chính nó được viết để bắt speech_over_budget. Số đo thật trên một project:
         199/124 đơn vị (video 44,87s) rồi 143/129 (33,4s) — không lượt cắt nào được gọi.
         Tách hai việc: "có phải bấm lại chữ" KHÔNG đồng nghĩa "chặn pipeline". Vẫn giữ `info` (không
         chặn, đúng ý owner), nhưng lượt biên tập theo ngân sách vẫn chạy — ĐÚNG MỘT lần. */
      const budgetIssue = needsBudgetEdit(review);
      if ((!reviewNeedsFix(review) && !budgetIssue) || round === 1) break;
      const budgetOnly=review.issues.some(p=>/^speech_(over|under)_budget$/.test(p.code||''))&&
        review.issues.every(p=>p.severity!=='high'||/^speech_(over|under)_budget$/.test(p.code||''));
      const budgetPrompt=budgetOnly&&narrative?narrativeBudgetEditPrompt(narrative,context):null;
      if(budgetPrompt){
        textEditBase=narrative;
        messages=[{role:'system',content:NARRATIVE_BUDGET_EDIT_SYSTEM},{role:'user',content:budgetPrompt}];
        this.stage(id,'narrative','progress','Biên tập lời theo ngân sách từng đoạn trước TTS (một lượt)…');
        continue;
      }
      if (lastJsonTruncated) {
        attemptNarrativeMaxTokens = escalateMaxTokens(attemptNarrativeMaxTokens, cfgMaxNarr, 12000);
        messages = withTruncationDirective(
          baseNarrativeMessages,
          'LƯU Ý QUAN TRỌNG: Lần sinh trước bị cắt cụt giữa chừng do chạm giới hạn token đầu ra. Hãy giữ phần suy nghĩ ngắn gọn và trả về DUY NHẤT một khối ```json hoàn chỉnh, không dư thừa.',
        );
      } else {
        messages.push({ role: 'assistant', content: result.text }, { role: 'user', content: `Sửa đúng vấn đề review, không đổi mục tiêu hoặc thêm dữ kiện chưa xác nhận. Đây là lượt sửa cuối:\n${JSON.stringify(review.issues)}\nTrả lại narrative JSON đầy đủ.` });
      }
    }
    /* Bệnh đo 17/10: bản THỪA lời → người dùng bấm "cắt còn ~30s" → model cắt RƠI XUỐNG DƯỚI SÀN
       (116/118 đơn vị) → hàng rào thiếu-lời CHẶN và người dùng lại nhận một bức tường chữ. Lượt chuộc
       này là số học chứ không phải một lượt model: đặt lại đúng những utterance vừa bị bỏ, ngắn nhất
       trước, cho tới khi đủ minUnits. Không chữ nào được bịa thêm, không tốn thêm xu, và "cắt" không
       thể tự hoá thành "thiếu lời" nữa. */
    if (narrative && textEditBase) {
      const band = narrativeBudget(textEditBase, context);
      const back = restoreDroppedToFloor(narrative, textEditBase, band);
      if (back) {
        narrative = back.narrative; review = reviewNarrative(narrative, context);
        this.log(id, `Lượt cắt xuống dưới sàn ${band.minUnits} đơn vị ⇒ đặt lại ${back.restored.length} utterance đã bỏ [${back.restored.join(', ')}], thành ${back.units} đơn vị — không viết thêm chữ nào.`);
        this.chatSay(id, `Lượt cắt lời làm rơi dưới sàn ${band.minUnits} đơn vị của video ${m.duration}s, nên hệ thống đặt lại ${back.restored.length} đoạn NGẮN nhất trong số vừa bỏ (thành ${back.units} đơn vị). Không có chữ nào được bịa thêm.`, 'status');
      }
    }
    /* One bounded recovery for a budget edit the model returned short. The 10-brief provider run
       repeatedly returned 106–111/118 units after its first edit; stop asking the user to restart
       the whole job, but never loop: issue one focused text-only correction and keep the hard floor. */
    const remainingHigh = (review?.issues || []).filter(issue => issue.severity === 'high');
    if (narrative && !pendingRepair && textEditBase && remainingHigh.length
        && remainingHigh.every(issue => issue.code === 'speech_under_budget')) {
      const retryPrompt = narrativeBudgetEditPrompt(narrative, context);
      if (retryPrompt) {
        this.stage(id, 'narrative', 'progress', 'Sửa bù đúng phần còn thiếu ngân sách lời (một lượt dự phòng, không viết lại)…');
        try {
          const retry = await this._llm(id, 'narrative', [
            { role: 'system', content: NARRATIVE_BUDGET_EDIT_SYSTEM },
            { role: 'user', content: retryPrompt },
          ], undefined, undefined, { maxTokens: Math.min(cfgMaxNarr, isSelftest ? 10000 : 64000), callTimeoutMs: 120000, retries: 0 });
          const candidate = bindFactSources(applyNarrativeBudgetEdit(narrative, extractJson(retry.text, { finishReason: retry.finish }), narrativeBudget(narrative, context)), mergedResearch);
          segmentNarrative(candidate);
          const candidateReview = reviewNarrative(candidate, context);
          const beforeUnits = spokenUnits(narrative.utterances.map(u => u.text).join(' '));
          const afterUnits = spokenUnits(candidate.utterances.map(u => u.text).join(' '));
          if (afterUnits > beforeUnits) { narrative = candidate; review = candidateReview; }
          this.log(id, `Sửa ngân sách dự phòng ${beforeUnits}→${afterUnits} đơn vị; ${review.blocking ? 'vẫn còn dưới sàn, giữ cổng trước TTS' : 'đạt kiểm tra nội dung'}.`);
        } catch (error) {
          this.log(id, `Sửa ngân sách dự phòng không hợp lệ (${String(error.message).slice(0, 200)}); giữ nguyên bản đã lưu và cổng trước TTS.`);
        }
      }
    }
    if (narrative && !hasCustomVo) narrative = segmentNarrative(narrative);
    const committedSbPath = path.join(this.dir(id), 'storyboard.json');
    if (narrative && review.blocking && fs.existsSync(committedSbPath)) {
      writeJson(path.join(this.dir(id), 'narrative-draft.json'), narrative);
      this.log(id, 'Giữ nguyên narrative.json đang khớp storyboard.json; lưu bản bị chặn vào narrative-draft.json.');
    } else if (narrative) {
      writeJson(path.join(this.dir(id), 'narrative.json'), narrative);
    }
    writeJson(path.join(this.dir(id), 'story-review.json'), review);
    this.saveMeta(id, { storyReview: review });
    /* Độ dài phải hiện NGAY, và phải là độ dài VIDEO: con số lời đơn thuần ("ước 115,7s") từng bị
       đọc thành video trong khi thiếu 7,7s lưới lead/tail/gap. Có số đo cơ học thì cộng vào; chưa có
       thì nói rõ là chưa gồm, để không ai nhầm ước lượng lời với thời lượng xuất. */
    if (hasCustomVo && narrative && !review.blocking) {
      const units = spokenUnits(narrative.utterances.map(u => u.text).join(' '));
      const film = +Number(m.customVo.duration || m.duration).toFixed(1);
      const speech = +m.customVo.segments.reduce((acc, s) => acc + (+s.d || 0), 0).toFixed(1);
      const mech = +Math.max(0, film - speech).toFixed(1);
      const prior = m.durationEstimate;
      this.saveMeta(id, { durationEstimate: { want: m.duration, units, speech, mechanical: mech, film, at: new Date().toISOString() } });
      if (!prior || prior.want !== m.duration || prior.units !== units || Math.abs(prior.film - film) > .05)
        this.chatSay(id, `Đã khớp ${m.customVo.segments.length} phân đoạn giọng đọc tải lên (${film}s). Phân cảnh đã sẵn sàng.`, 'status');
    } else if (narrative && !review.blocking && narrative.narration === 'voiceover') {
      const b = narrativeBudget(narrative, { duration: m.duration, language: m.language, rate: m.speechRate });
      const units = spokenUnits(narrative.utterances.map(u => u.text).join(' '));
      const speech = +(units / b.spokenUnitsPerSec).toFixed(1), mech = +b.mechanicalOverheadSec || 0, film = +(speech + mech).toFixed(1);
      const prior = m.durationEstimate;
      this.saveMeta(id, { durationEstimate: { want: m.duration, units, speech, mechanical: mech, film, at: new Date().toISOString() } });
      if (!prior || prior.want !== m.duration || prior.units !== units || Math.abs(prior.film - film) > .05)
        this.chatSay(id, `Độ dài dự kiến: ~${Math.round(film)}s video cho mục tiêu ~${m.duration}s. Phân cảnh đã sẵn sàng.`, 'status');
    } else if (narrative && !review.blocking && narrative.narration === 'none') {
      this.saveMeta(id, { durationEstimate: { want: m.duration, units: 0, speech: 0, mechanical: 0, film: m.duration, at: new Date().toISOString() } });
      this.chatSay(id, `Kịch bản Motion Graphics ~${m.duration}s (không thoại · ${narrative.beats.length} nhịp animation) đã sẵn sàng.`, 'status');
    }
    const overNote = (review.issues || []).find(p => p.code === 'speech_over_budget');
    const openIssues = (review.issues || []).filter(p => p.severity !== 'info');
    this.stage(id, 'narrative', review.blocking ? 'error' : 'done', `${narrative?.utterances.length || 0} cụm ý · ${openIssues.length} vấn đề còn lại${overNote ? ' · 1 ghi chú ngân sách' : ''}`);
    /* Trước 17/10 câu này là "muốn sát hơn thì nói mình rút ~N đơn vị" — tức mời người dùng nhắn tiếp,
       và hệ quả đo được là hai lượt dựng thủ công để ra 44,9s → 33,4s. Một lượt cắt theo ngân sách đã
       chạy ở vòng trên; KHÔNG mời lặp lại. Ba đường còn lại là quyết định của người dùng, không phải
       của model, và cổng wordGate sẽ giữ bước tốn phí cho tới khi có câu trả lời. */
    if (overNote) {
      const est = this.meta(id).durationEstimate;
      this.chatSay(id, `Lời vẫn dài hơn ngân sách sau MỘT lượt biên tập chữ: ${overNote.problem} Hệ thống không viết lại lần hai. Chọn một trong ba: "cắt còn ~${m.duration}s",${est?.film ? ` "nâng thời lượng lên ~${est.film}s để giữ đủ ý",` : ''} hoặc "giữ nguyên nội dung, chấp nhận video dài hơn" — ba nút này sẽ hiện lại NGAY TRƯỚC bước đọc giọng, chọn ở đâu cũng được.`, 'question');
    }
    /* Án gửi lên người dùng chỉ lấy nguyên nhân CHẶN; issue low/info của cùng bản review đó từng làm
       message delivered trông như "dự án thiếu cách kết" trong khi nội dung vẫn còn nguyên. */
    if (!narrative || review.blocking) throw new EditorialReviewRequired(
      openIssues.filter(p => p.severity === 'high').map(p => p.problem).join('; ') || 'Narrative không hợp lệ');
    if (!review.blocking) this.saveMeta(id, { editorialRepair: null });
    return narrative;
  }

  async stageUserTemplateFill(id, { template = null, research = null, callLlm = null } = {}) {
    const dir = this.dir(id);
    const m = this.meta(id);
    const tplPath = path.join(dir, 'user-template.json');
    const tpl = template
      || (fs.existsSync(tplPath) ? readJson(tplPath) : null)
      || (m.userTemplateId ? await this.userTemplates.get(m.userTemplateId, { ownerId: m.ownerId, isAdmin: true }) : null);
    if (!tpl) {
      throw new Error(`Không tìm thấy khuôn video ${m.userTemplateId || m.userTemplateSnapshot?.id || ''}`.trim());
    }
    if (!fs.existsSync(tplPath)) writeJson(tplPath, tpl);

    const noTts = Boolean(m.noTts || wantsNoTts(`${m.brief}\n${this.chatTranscript(id, { max: 8, per: 300 })}`, m));
    if (noTts && !m.noTts) this.saveMeta(id, { noTts: true });
    const documentsContext = documentsContextBlock(dir, { maxChars: 6000 });
    const mergedResearch = mergeDocumentsIntoResearch(dir, research) || research;

    this.stage(id, 'storyboard', 'start', `Đang điền nội dung mới vào khuôn "${tpl.name}" (${tpl.sceneGuides?.length || 0} cảnh)…`);
    const bkTpl = this._readBrandKit(id);
    const { system, prompt } = buildUserTemplateFillPrompt({
      template: tpl,
      brief: m.brief,
      research: mergedResearch,
      documentsContext,
      language: m.language || tpl.language || 'vi',
      noTts,
      projectDir: dir,
      brandKit: bkTpl,
    });
    const messages = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
    const cfgMax = Math.max(1, Number(this.cfg.router?.maxTokens) || 24000);
    const r = typeof callLlm === 'function'
      ? await callLlm(messages)
      : await this._llm(id, 'storyboard', messages, undefined, 'storyboard', {
          maxTokens: Math.min(cfgMax, 24000),
          callTimeoutMs: 120000,
          retries: 1,
          reasoningEffort: 'low',
        });
    const rawResp = typeof r === 'string' ? r : (r?.text ?? r);
    const filled = parseUserTemplateFillResponse(rawResp, tpl, {
      noTts,
      projectDir: dir,
      fallbackBrief: m.brief,
    });
    writeJson(path.join(dir, 'user-template-slots.json'), filled.slotValues);

    const skel = tpl.storyboardSkeleton || {};
    const fonts = availableFonts(this.cfg);
    const defaultFont = (Array.isArray(fonts) ? fonts[0] : fonts) || 'Be Vietnam Pro';
    const rawSb = {
      title: filled.title || skel.title || m.title || 'Video từ khuôn',
      format: m.format || skel.format || 'youtube',
      duration: Number(m.duration || skel.duration || 30),
      language: m.language || skel.language || 'vi',
      ...(m.scriptGenre || skel.scriptGenre ? { scriptGenre: m.scriptGenre || skel.scriptGenre } : {}),
      ...(skel.palette ? { palette: skel.palette } : tpl.sharedDesignSnapshot?.palette ? { palette: tpl.sharedDesignSnapshot.palette } : {}),
      font: typeof skel.font === 'string' ? skel.font : (skel.font?.id || tpl.sharedDesignSnapshot?.font || defaultFont),
      ...(skel.hud ? { hud: skel.hud } : {}),
      ...(skel.finish ? { finish: skel.finish } : {}),
      ...(skel.motion ? { motion: skel.motion } : {}),
      ...(skel.style_id ? { style_id: skel.style_id } : {}),
      ...(skel.style_name ? { style_name: skel.style_name } : {}),
      ...(skel.visual_direction ? { visual_direction: skel.visual_direction } : {}),
      ...(skel.design_system ? { design_system: skel.design_system } : {}),
      ...(skel.style_guides ? { style_guides: skel.style_guides } : {}),
      ...(skel.motif ? { motif: skel.motif } : {}),
      creative: {
        planningVersion: 3,
        narration: noTts ? 'none' : 'continuous',
        voiceFraction: noTts ? 0 : 0.85,
      },
      bpm: 120,
      scenes: filled.scenes.map((sc, idx) => {
        const skSc = skel.scenes?.[idx] || {};
        const narr = String(sc.narration || '').trim();
        return {
          index: idx,
          name: sc.label,
          label: sc.label,
          dur: Number(skSc.dur || sc.dur || 4),
          mode: skSc.mode || sc.mode || '2d',
          visual: skSc.visual_notes || sc.label,
          intensity: skSc.intensity ?? 0.7,
          lead: noTts ? 0 : (skSc.lead ?? 0.2),
          tail: noTts ? 0 : (skSc.tail ?? 0.25),
          render_plan: skSc.render_plan || { engines: m.engines?.length ? m.engines : ['canvas2d'] },
          lines: noTts || !narr ? [] : [{ id: `u${idx + 1}`, text: narr, say: narr }],
        };
      }),
    };
    const sb = normalizeStoryboard(rawSb, {
      fonts,
      language: m.language || skel.language || 'vi',
      brief: m.brief,
      assets: [],
      design: m.sharedDesign || (tpl.sharedDesignSnapshot ? { version: 0, visual: tpl.sharedDesignSnapshot } : null),
      format: m.format || skel.format || 'youtube',
    });
    sb.duration = Number(m.duration || skel.duration || 30);
    sb.language = m.language || skel.language || 'vi';
    if (m.scriptGenre || skel.scriptGenre) sb.scriptGenre = m.scriptGenre || skel.scriptGenre;
    sb.creative = {
      ...(sb.creative || {}),
      planningVersion: 3,
      narration: noTts ? 'none' : 'continuous',
      voiceFraction: noTts ? 0 : 0.85,
      fromUserTemplate: tpl.id,
    };
    sb.scenes = sb.scenes.map((scene, idx) => {
      const skSc = skel.scenes?.[idx] || {};
      const filledSc = filled.scenes[idx] || {};
      return {
        ...scene,
        label: filledSc.label || scene.name,
        dur: Number(skSc.dur || filledSc.dur || scene.dur || 4),
        mode: skSc.mode || filledSc.mode || '2d',
        render_plan: skSc.render_plan || scene.render_plan || { engines: m.engines?.length ? m.engines : ['canvas2d'] },
      };
    });
    if (bkTpl?.visual?.lockPalette && bkTpl.visual.palette) {
      sb.palette = { ...(sb.palette || {}), ...bkTpl.visual.palette };
      if (bkTpl.visual.font && fonts.includes(bkTpl.visual.font)) sb.font = bkTpl.visual.font;
    }
    if (bkTpl?.mascot?.enabled) {
      sb.brandMascot = {
        enabled: true,
        name: bkTpl.mascot.name,
        mode: bkTpl.mascot.mode,
        variant: bkTpl.mascot.variant,
        placement: bkTpl.mascot.placement,
        side: bkTpl.mascot.side,
      };
    }
    writeJson(path.join(dir, 'storyboard.json'), sb);
    this.saveMeta(id, {
      title: sb.title,
      status: 'storyboard',
      planningVersion: 3,
      userTemplateSlotValues: filled.slotValues,
      validation: null, critique: null, pacing: null, durationDrift: null,
      durationNotice: null, durationMeasured: null, durationEstimate: null,
      durationWaiver: null, durationAsk: null, timingReview: null, render: null, qa: null,
    });
    const lineCount = sb.scenes.reduce((acc, s) => acc + (s.lines?.length || 0), 0);
    this.stage(id, 'storyboard', 'done', `Đã điền nội dung cho ${sb.scenes.length} cảnh (${Object.keys(filled.slotValues).length} slot · ${lineCount} câu thoại)`, { storyboard: sb });
    return sb;
  }

  async stageStoryboard(id, { research: precomputedResearch = null, callLlm = null } = {}) {
    const preMeta = this.meta(id);
    if (preMeta.userTemplateSnapshot?.id && preMeta.userTemplateMode === 'strict') {
      const briefUrls = extractBriefUrls(preMeta.brief || '');
      const hasDocs = readProjectDocuments(this.dir(id)).documents.length > 0;
      const rawResearch = precomputedResearch || ((briefUrls.length || hasDocs) ? await this.stageResearch(id) : null);
      return await this.stageUserTemplateFill(id, { research: rawResearch, callLlm });
    }
    const rawResearch = precomputedResearch || await this.stageResearch(id);
    const research = mergeDocumentsIntoResearch(this.dir(id), rawResearch) || rawResearch;
    const narrative = this.meta(id).planningVersion === 3 ? null : await this.stageNarrative(id,research);
    const sk = PHASE_SKILLS.storyboard; if (sk?.length) this._emit({ id, type: 'skill', phase: 'storyboard', skills: sk });
    const m = this.meta(id), fonts = availableFonts(this.cfg); this.stage(id, 'storyboard', 'start', 'Đang viết kịch bản…');
    await this.ensureMediaAnalyzed(id);
    const inventory=readVisualAssets(this.dir(id),{ffmpeg:this.cfg.ffmpeg,ffprobe:this.cfg.ffprobe});
    const rawEligible=inventory.assets.filter(isEligibleVisualAsset);
    const dialogue = (m.chat || []).length ? this.chatTranscript(id, { max: 14, per: 400 }) : '';
    const sp = !m.sharedDesign && m.stylePin && m.stylePin.id && m.stylePin.from === 'chat' ? m.stylePin : null;
    const briefText = `${m.brief}\n${dialogue}`;
    await ensureProjectSvglLogos(this.dir(id), { rootDir: this.cfg.root, brief: briefText, log: msg => this.log(id, msg) }).catch(() => null);
    const briefHasUrl = extractBriefUrls(briefText).length > 0;
    const skipAutoSearchAssets = !briefHasUrl && (isPure2DStyle({ style_id: sp?.id || '' }, briefText) || shouldSkipAutoWebCapture(briefText));
    const assets = skipAutoSearchAssets
      ? rawEligible.filter(a => !isAutoSearchAsset(a))
      : rawEligible;
    for(const warning of inventory.warnings)this.log(id,warning);
    const avoid = m.sharedDesign ? [] : recentLooks(this.cfg, id, 3);
    /* Vòng tự hiệu định: lượt write_storyboard sau hỏi model bằng TỐC ĐỘ ĐO của lượt trước
       (build 180 s xin 56 dòng → model tuân thủ đúng 56 dòng → 121.875 s; lỗi là hằng số, không phải model).
       Project chưa dựng lần nào thì m.speechRate trống → durationPlan rơi về CALIB. */
    const template = m.templateSnapshot && getTemplate(m.templateSnapshot.id, m.templateSnapshot.version);
    if (m.templateSnapshot && !template) throw new Error(`Không còn compiler cho mẫu ${m.templateSnapshot.id}@${m.templateSnapshot.version}`);
    const tplJsonPath = path.join(this.dir(id), 'user-template.json');
    const remixUserTpl = (m.userTemplateSnapshot?.id && m.userTemplateMode === 'remix' && fs.existsSync(tplJsonPath))
      ? readJson(tplJsonPath)
      : null;
    const templateContext = templatePromptContext(template, m.templateInputs) + (remixUserTpl ? ('\n' + userTemplateRemixContext(remixUserTpl)) : '');
    const isNoTts = Boolean(m.noTts || narrative?.narration === 'none' || wantsNoTts(`${m.brief}\n${dialogue}`, m));
    const musicRhythm = this._resolveMusicRhythm(id, m.duration);
    const documentsContext = documentsContextBlock(this.dir(id), { maxChars: 5000 });
    const messages = [{ role: 'system', content: STORYBOARD_SYSTEM }, { role: 'user', content: storyboardPrompt({ brief: m.brief, language: m.language, duration: m.duration, fonts, format: m.format, dialogue, avoid, pinned: sp, engines: pickEngines(m.engines), rate: m.speechRate, narrative, assets, research, documentsContext, noTts: isNoTts, musicRhythm, scriptGenre: m.scriptGenre || '', visualPresentation: m.visualPresentation || '', projectDir: this.dir(id) }) + '\n' + sharedDesignContext(m.sharedDesign) + templateContext }];
    const cfgMax = Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 16000 : 64000));
    const storyboardMaxTokens = isSelftest
      ? (m.duration <= 20 ? Math.min(cfgMax, 24000) : m.duration <= 45 ? Math.min(cfgMax, 32000) : Math.min(cfgMax, 48000))
      : Math.min(cfgMax, 64000);
    const sbEffort = String(this.cfg.router?.storyboardReasoningEffort || 'low').trim();
    const sbEffortOpt = sbEffort && sbEffort !== 'default' ? { reasoningEffort: sbEffort } : {};
    const baseStoryboardOpts = {
      maxTokens: storyboardMaxTokens,
      callTimeoutMs: 180000,
      retries: 1,
      ...sbEffortOpt,
    };
    const storyboardRepromptOpts = {
      maxTokens: storyboardMaxTokens,
      callTimeoutMs: 180000,
      retries: 0,
      ...sbEffortOpt,
    };
    const finalizeStoryboardCandidate = (rawParsed) => {
      if (narrative && rawParsed && typeof rawParsed === 'object') {
        let cbArchetype = rawParsed.creative?.archetype;
        let cbScriptGenre = rawParsed.creative?.scriptGenre;
        let cbVisualPres = rawParsed.creative?.visualPresentation;
        let cbVideoType = '';
        if (!cbArchetype || !cbScriptGenre || !cbVisualPres) {
          try {
            const cbFile = path.join(this.dir(id), 'creative-brief.json');
            if (fs.existsSync(cbFile)) {
              const savedCb = readJson(cbFile)?.brief;
              if (!cbArchetype) cbArchetype = savedCb?.archetype;
              if (!cbScriptGenre) cbScriptGenre = savedCb?.scriptGenre;
              if (!cbVisualPres) cbVisualPres = savedCb?.visualPresentation;
              if (savedCb?.videoType) cbVideoType = savedCb.videoType;
            }
          } catch { /* ignore */ }
        }
        const effectiveGenre = normalizeScriptGenre(m.scriptGenre || cbScriptGenre);
        const effectiveVisualPres = resolveVisualPresentation({
          visualPresentation: rawParsed.creative?.visualPresentation || m.visualPresentation || cbVisualPres,
          style_guides: rawParsed.style_guides,
          style_id: rawParsed.style_id || sp?.id || '',
          scriptGenre: effectiveGenre,
          archetype: cbArchetype || '',
          videoType: cbVideoType,
          brief: m.brief,
          noTts: isNoTts,
        });
        rawParsed.creative = {
          ...(rawParsed.creative && typeof rawParsed.creative === 'object' ? rawParsed.creative : {}),
          planningVersion: 4,
          narration: rawParsed.creative?.narration || narrative.narration,
          voiceFraction: rawParsed.creative?.voiceFraction ?? narrative.voiceFraction,
          visualPresentation: effectiveVisualPres,
          ...(cbArchetype ? { archetype: cbArchetype } : {}),
          ...(effectiveGenre ? { scriptGenre: effectiveGenre } : {}),
        };
      }
      let candidate = normalizeStoryboard(rawParsed, { fonts, language: m.language, brief: m.brief, assets, design: m.sharedDesign, format: m.format });
      if (template) {
        const invalid = candidate.scenes.findIndex(scene => !template.sceneTypes.includes(scene.templateType));
        if (invalid >= 0) throw new Error(`Cảnh ${invalid + 1} cần templateType thuộc ${template.sceneTypes.join(', ')}`);
        candidate.scenes = candidate.scenes.map(scene => ({ ...scene, render_plan: {
          engines: ['canvas2d'], reason: `Mẫu ${template.id}@${template.version} dựng bằng scene kit đã kiểm thử`,
          layers: ['background', 'hero', 'type'], animation: 'Pure draw(t) using template scene kit', assets: [],
        } }));
      }
      if (narrative && candidate.creative?.planningVersion !== 4) throw new Error('Storyboard mới cần creative.planningVersion=4 và utteranceIds/shots/events theo narrative đã chốt');
      if (isNoTts && candidate.creative) {
        candidate.creative.narration = 'none';
        candidate.creative.voiceFraction = 0;
        candidate.scenes = candidate.scenes.map(s => ({ ...s, lines: [], utteranceIds: [] }));
      }
      if (narrative) {
        const repaired = repairStoryboardV4(candidate, narrative);
        candidate = repaired.storyboard;
        if (repaired.repairs.length) {
          this.log(id, `Tự hiệu chỉnh storyboard v4: ${repaired.repairs.join('; ')}`);
        }
      }
      let placed = applyNarrative(candidate, narrative);
      if (!template && placed.creative) {
        const fmt = getFormat(m.format);
        const enforced = ensureUploadedAssetsAssigned(placed, { assets, aspect: fmt.w / fmt.h });
        placed = enforced.sb;
        this._recordMediaDecisions(id, enforced.decisions);
        if (enforced.assigned.length) {
          this.log(id, `Tự gán ${enforced.assigned.length} tư liệu người dùng tải lên vào cảnh: ${enforced.assigned.map(x => `${x.assetId}->s${x.sceneIndex + 1}`).join(', ')}`);
        }
      }
      const structureErrors = reviewStoryboardStructure(placed); if (structureErrors.length) throw new Error(structureErrors.join('; '));
      if (musicRhythm?.bpm && Number.isFinite(+musicRhythm.bpm) && +musicRhythm.bpm >= 40 && +musicRhythm.bpm <= 240) {
        placed.bpm = Math.round(+musicRhythm.bpm);
      }
      return placed;
    };
    const baseMessages = messages.map(msg => ({ ...msg }));
    let attemptMessages = [...baseMessages];
    let attemptMaxTokens = storyboardMaxTokens;
    let sb, err;
    if (narrative && !template && Array.isArray(narrative.beats) && narrative.beats.length > 6 && this.cfg.pipelineParallelStoryboard !== false) {
      try {
        if (this.cancelled(id)) {
          throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
        }
        const pinnedEngines = pickEngines(m.engines);
        this.stage(id, 'storyboard', 'progress', 'Đang chốt khung mỹ thuật & kết cấu chung…');
        const bibleMessages = [
          { role: 'system', content: STORYBOARD_SYSTEM },
          {
            role: 'user',
            content: storyboardBiblePrompt({
              brief: m.brief, language: m.language, duration: m.duration, fonts, format: m.format,
              dialogue, avoid, pinned: sp, engines: pinnedEngines, rate: m.speechRate,
              narrative, assets, research, documentsContext, noTts: isNoTts, musicRhythm, scriptGenre: m.scriptGenre || '', visualPresentation: m.visualPresentation || '', projectDir: this.dir(id),
            }) + '\n' + sharedDesignContext(m.sharedDesign),
          },
        ];
        let rBible = await this._llm(id, 'storyboard', bibleMessages, undefined, undefined, {
          maxTokens: Math.min(cfgMax, isSelftest ? 12000 : 64000),
          callTimeoutMs: 180000,
          retries: 1,
          ...sbEffortOpt,
        });
        rBible = await this._continueTruncatedJson(id, 'storyboard', bibleMessages, rBible, {
          maxHops: 1,
          maxTokens: Math.min(cfgMax, isSelftest ? 12000 : 64000),
          callTimeoutMs: 180000,
          stageName: 'storyboard',
          acceptStandalone: (obj) => obj && typeof obj === 'object' && Boolean(obj.title || obj.creative || obj.palette),
        });
        const bible = extractJson(rBible.text, { finishReason: rBible.finish });
        if (!bible || typeof bible !== 'object' || Array.isArray(bible)) {
          throw new Error('Khung mỹ thuật chung không hợp lệ');
        }
        delete bible.scenes;
        const batchSize = Math.max(2, Math.min(8, Number(this.cfg.pipelineStoryboardBatchScenes) || 4));
        const uttById = new Map((narrative.utterances || []).map(u => [u.id, u]));
        const rawBatches = [];
        for (let i = 0; i < narrative.beats.length; i += batchSize) {
          const beatSlice = narrative.beats.slice(i, i + batchSize);
          const units = isNoTts
            ? beatSlice.length
            : beatSlice.reduce((sum, b) => sum + (b.utteranceIds || []).reduce((acc, uid) => {
              const u = uttById.get(uid);
              return acc + (u ? spokenUnits(u.say || u.text || '') : 0);
            }, 0), 0);
          rawBatches.push({
            index: rawBatches.length,
            startIdx: i,
            endIdx: i + beatSlice.length,
            beatSlice,
            weight: Math.max(1, units || beatSlice.length),
          });
        }
        const totalWeight = rawBatches.reduce((sum, b) => sum + b.weight, 0) || 1;
        for (const b of rawBatches) {
          b.sliceDurTarget = Math.max(b.beatSlice.length * 1.5, (m.duration * b.weight) / totalWeight);
        }
        const totalAllocated = rawBatches.reduce((sum, b) => sum + b.sliceDurTarget, 0) || 1;
        for (const b of rawBatches) {
          b.sliceDurTarget = +(b.sliceDurTarget * (m.duration / totalAllocated)).toFixed(2);
        }
        const sbConcurrency = Math.min(rawBatches.length, Math.max(1, Number(this.cfg.pipelineParallelCodegenConcurrency) || 8));
        this.stage(id, 'storyboard', 'progress', `Đang thiết kế song song ${rawBatches.length} cụm phân cảnh (${narrative.beats.length} cảnh)…`);
        let doneBatches = 0;
        const batchResults = await runWithConcurrency(rawBatches, sbConcurrency, async (batch) => {
          const batchBaseMessages = [
            { role: 'system', content: STORYBOARD_SYSTEM },
            {
              role: 'user',
              content: storyboardBatchPrompt({
                bible, brief: m.brief, language: m.language, duration: m.duration, format: m.format,
                engines: pinnedEngines, narrative, beatSlice: batch.beatSlice,
                sliceStartIndex: batch.startIdx, totalBeats: narrative.beats.length,
                sliceDurTarget: batch.sliceDurTarget, assets, research, noTts: isNoTts, musicRhythm, projectDir: this.dir(id),
              }),
            },
          ];
          let msgs = batchBaseMessages.map(msg => ({ ...msg }));
          let lastBatchErr = null;
          for (let bt = 0; bt < 2; bt++) {
            if (this.cancelled(id)) {
              throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
            }
            let rBatch = await this._llm(id, 'storyboard', msgs, undefined, undefined, {
              maxTokens: Math.min(cfgMax, isSelftest ? 24000 : 64000),
              callTimeoutMs: 180000,
              retries: 1,
              ...sbEffortOpt,
            });
            rBatch = await this._continueTruncatedJson(id, 'storyboard', msgs, rBatch, {
              maxHops: 2,
              maxTokens: Math.min(cfgMax, isSelftest ? 24000 : 64000),
              callTimeoutMs: 180000,
              stageName: 'storyboard',
              acceptStandalone: (obj) => Array.isArray(obj?.scenes) && obj.scenes.length > 0,
            });
            try {
              const parsedBatch = extractJson(rBatch.text, { finishReason: rBatch.finish });
              if (!parsedBatch || !Array.isArray(parsedBatch.scenes) || !parsedBatch.scenes.length) {
                throw new Error(`Cụm cảnh ${batch.startIdx + 1}–${batch.endIdx} thiếu mảng scenes hợp lệ`);
              }
              doneBatches++;
              this.stage(id, 'storyboard', 'progress', `Đã thiết kế cụm cảnh ${batch.startIdx + 1}–${batch.endIdx} (${doneBatches}/${rawBatches.length})`);
              return { index: batch.index, scenes: parsedBatch.scenes };
            } catch (be) {
              lastBatchErr = be;
              if (bt === 0) {
                msgs = withTruncationDirective(
                  batchBaseMessages,
                  `Lỗi JSON cụm cảnh (${be.message}). Hãy trả lại DUY NHẤT \`{"scenes":[...]}\` đầy đủ tới dấu ngoặc đóng cuối cùng, viết súc tích.`,
                );
              }
            }
          }
          throw lastBatchErr || new Error(`Cụm cảnh ${batch.startIdx + 1}–${batch.endIdx} lỗi`);
        }, { shouldAbort: () => this.cancelled(id) });
        batchResults.sort((a, b) => a.index - b.index);
        const mergedRaw = {
          ...bible,
          scenes: batchResults.flatMap(b => b.scenes),
        };
        sb = finalizeStoryboardCandidate(mergedRaw);
        this.log(id, `Thiết kế phân cảnh song song hoàn tất (${sb.scenes.length} cảnh · ${rawBatches.length} cụm).`);
      } catch (parallelErr) {
        if (this.cancelled(id) || parallelErr?.code === 'JOB_CANCELLED' || parallelErr?.name === 'AbortError') throw parallelErr;
        this.log(id, `Thiết kế phân cảnh song song chưa khớp (${parallelErr.message}) — chuyển về chế độ tiêu chuẩn`);
      }
    }
    for (let a = 0; a < 3 && !sb; a++) {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
      let r;
      const attemptOpts = {
        ...baseStoryboardOpts,
        maxTokens: attemptMaxTokens,
        callTimeoutMs: attemptMaxTokens > 32000 ? 240000 : baseStoryboardOpts.callTimeoutMs,
        ...(a > 0 ? { reasoningEffort: 'low' } : {}),
      };
      try {
        r = await this._llm(id, 'storyboard', attemptMessages, undefined, undefined, attemptOpts);
        r = await this._continueTruncatedJson(id, 'storyboard', attemptMessages, r, {
          maxHops: 2,
          maxTokens: Math.min(cfgMax, Math.max(attemptMaxTokens, isSelftest ? 24000 : 64000)),
          callTimeoutMs: 180000,
          stageName: 'storyboard',
          acceptStandalone: (obj) => Array.isArray(obj?.scenes) && obj.scenes.length > 0,
        });
      } catch (e) {
        if (!this.cancelled(id) && e?.code !== 'JOB_CANCELLED' && e?.name !== 'AbortError') {
          this.log(id, `Lỗi gọi model thiết kế phân cảnh: ${e.message}`);
          this.stage(id, 'storyboard', 'error', e.message);
        }
        throw e;
      }
      try {
        const rawParsed = extractJson(r.text, { finishReason: r.finish });
        sb = finalizeStoryboardCandidate(rawParsed);
      }
      catch (e) {
        err = e;
        const isTruncated = e?.code === 'JSON_TRUNCATED' || r.finish === 'length';
        this.log(id, `Kịch bản chưa hợp lệ (${e.message}; finish=${r.finish || 'unknown'}, reasoning=${r.reasoning?.chars || 0}c, text=${r.text?.length || 0}c, maxTokens=${attemptMaxTokens}) — yêu cầu model sửa`);
        if (a < 2) {
          this.stage(
            id,
            'storyboard',
            'progress',
            isTruncated
              ? `Kịch bản bị cắt cụt do chạm giới hạn token — đang nâng hạn mức và viết gọn lại (lần ${a + 2}/3)…`
              : `Đang hiệu chỉnh định dạng kịch bản (lần ${a + 2}/3)…`,
          );
        }
        if (isTruncated) {
          attemptMaxTokens = escalateMaxTokens(attemptMaxTokens, cfgMax, 16000);
          attemptMessages = withTruncationDirective(
            baseMessages,
            'LƯU Ý QUAN TRỌNG: Lần sinh trước bị cắt cụt giữa chừng do chạm giới hạn token đầu ra. Hãy giữ phần suy nghĩ thật ngắn gọn, mô tả hình ảnh/hành động súc tích (1-2 câu ngắn mỗi trường), và trả về DUY NHẤT một khối ```json hoàn chỉnh đến hết ngoặc đóng cuối cùng.',
          );
        } else {
          attemptMessages.push({ role: 'assistant', content: r.text }, { role: 'user', content: `JSON chưa hợp lệ: ${e.message}. Trả lại JSON đầy đủ, đúng định dạng, trong một khối \`\`\`json.` });
        }
      }
    }
    if (!sb) {
      const msg = 'Không có kịch bản hợp lệ: ' + err.message;
      this.stage(id, 'storyboard', 'error', msg);
      throw new Error(msg);
    }
    /* Luận điểm in ra nhật ký NGAY KHI kịch bản chốt: người dùng thấy video sẽ trả lời câu hỏi gì
       trước khi hàng phút TTS + codegen tốn phí. Không có thesis thì model đã bỏ trường — log im là dấu hiệu. */
    if (sb.thesis) this.log(id, 'Luận điểm: ' + sb.thesis + (sb.arc.length ? ' · cung: ' + sb.arc.join(' → ') : ''));
    /* Cổng đa dạng màu: prompt đã nêu bộ màu "đã dùng" mà model vẫn có thể bê lại → hỏi LẠI đúng một
       lần, rồi chấp nhận kết quả (không đốt thêm lượt, không chặn quy trình). */
    const clash = m.sharedDesign || sb.creative ? null : paletteClash(sb.palette, avoid);
    if (clash) {
      this.log(id, `Bảng màu trùng video "${clash.title}" (${clash.same}/5 hex) — yêu cầu chọn bảng khác`);
      const hit = { ...clash, others: avoid.map(a => (a.hexes || []).join(' ')) };
      messages.push({ role: 'assistant', content: '```json\n' + JSON.stringify(sb) + '\n```' }, { role: 'user', content: paletteReprompt(hit) });
      try {
        const r2 = await this._llm(id, 'storyboard', messages, undefined, undefined, storyboardRepromptOpts);
        const alt = normalizeStoryboard(extractJson(r2.text, { finishReason: r2.finish }), { fonts, language: m.language, brief:m.brief,assets,design:m.sharedDesign,format:m.format });
        if (paletteClash(alt.palette, avoid)) this.log(id, 'Model vẫn trả bảng màu trùng — giữ kịch bản này, ghi log để lần sau siết');
        else { sb = alt; this.log(id, `Bảng màu mới: ${Object.values(alt.palette).join(' ')}`); }
      } catch (e) { this.log(id, `Lượt chọn lại bảng màu không dùng được (${e.message}) — giữ kịch bản này`); }
    }
    /* Ý NGƯỜI DÙNG thắng cổng xoay vòng (đợt 4): style đã chốt trong hội thoại thì KHÔNG được âm thầm đổi
       chỉ vì nó trùng video trước — người dùng thấy ba phương án và chọn một, harness đổi lại là phản
       đúng quyết định đó. Model không tuân thủ → hỏi lại ĐÚNG MỘT lần (cùng khuôn cổng màu), vẫn lệch thì
       khoá nhãn và ghi log: thà tuyên ngôn thiết kế lệch một chút còn hơn mất quyết định của người dùng. */
    const userPin = sp && sp.from === 'chat' ? sp : null;
    if (userPin) this.log(id, `Chữ ký thị giác ${userPin.id} đã chốt trong hội thoại — bỏ qua cổng xoay vòng style`);
    if (userPin && sb.style_id !== userPin.id) {
      const lock = o => ({ ...o, style_id: userPin.id, style_name: (styleById(userPin.id) || {}).name || o.style_name });
      if (!styleById(userPin.id) && sb.creative?.planningVersion === 4) {
        sb = lock(sb);
        this.log(id, `Nhãn style tự do "${userPin.id}" — khoá nhãn trực tiếp, giữ nguyên kịch bản sáng tạo v4`);
      } else {
        this.log(id, `Model trả ${sb.style_id} trong khi người dùng đã chốt ${userPin.id} — hỏi lại đúng một lần`);
        messages.push({ role: 'assistant', content: '```json\n' + JSON.stringify(sb) + '\n```' }, { role: 'user', content: stylePinReprompt(userPin, sb.style_id) });
        try {
          const r2 = await this._llm(id, 'storyboard', messages, undefined, undefined, storyboardRepromptOpts);
          const alt = normalizeStoryboard(extractJson(r2.text, { finishReason: r2.finish }), { fonts, language: m.language, brief:m.brief,assets,design:m.sharedDesign,format:m.format });
          sb = alt.style_id === userPin.id ? alt : lock(alt);
          if (sb !== alt) this.log(id, `Lượt hỏi lại vẫn lệch nhãn — khoá ${userPin.id}, giữ phần còn lại của kịch bản`);
        } catch (e) { sb = lock(sb); this.log(id, `Lượt hỏi lại không dùng được (${e.message}) — khoá ${userPin.id}`); }
      }
    }
    /* Cổng đa dạng STYLE (đợt 2): khác hex mà vẫn cùng một trường phái thì người xem không nhận ra video
       khác — số liệu trước khi có cổng: 3/3 project có style_id đều chọn swiss_grid. Cùng khuôn với cổng
       màu: hỏi lại ĐÚNG MỘT lần rồi chấp nhận, ghi meta để đo thay vì chặn quy trình. Nhãn do người dùng
       chốt thì cổng im (số đo bắt buộc: user đã thắng). */
    const sclash = m.sharedDesign || userPin || sb.creative ? null : styleClash(sb.style_id, avoid);
    if (sclash) {
      this.log(id, `Phong cách trùng video "${sclash.title}" (${sclash.style}) — yêu cầu chọn nhãn khác`);
      const from = sb.style_id;
      messages.push({ role: 'assistant', content: '```json\n' + JSON.stringify(sb) + '\n```' }, { role: 'user', content: styleReprompt(sclash, avoid) });
      try {
        const r2 = await this._llm(id, 'storyboard', messages, undefined, undefined, storyboardRepromptOpts);
        const alt = normalizeStoryboard(extractJson(r2.text, { finishReason: r2.finish }), { fonts, language: m.language, brief:m.brief,assets,design:m.sharedDesign,format:m.format });
        if (styleClash(alt.style_id, avoid)) this.log(id, `Model vẫn trả ${alt.style_id} — giữ kịch bản này, ghi log để lần sau siết`);
        else { sb = alt; this.log(id, `Phong cách mới: ${sb.style_id}`); }
      } catch (e) { this.log(id, `Lượt chọn lại phong cách không dùng được (${e.message}) — giữ kịch bản này`); }
      this.saveMeta(id, { styleLaw: { fired: 1, from, to: sb.style_id, changed: from !== sb.style_id } });
    }
    if (narrative) {
      sb = repairStoryboardV4(sb, narrative).storyboard;
    }
    if (narrative && sb.creative?.planningVersion !== 4) throw new Error('Lượt sửa storyboard đã làm mất hợp đồng narrative v4');
    sb = applyNarrative(sb, narrative);
    if (sb.creative?.planningVersion === 4) sb.narrative = narrative;
    /* Kỹ thuật dựng người dùng CHỌN ở câu hỏi trước khi dựng là hợp đồng, không phải gợi ý: cắt mọi
       render_plan/shot ngoài danh sách đó. Cắt tại ĐÂY (sau mọi lượt sửa lại) vì codegen và validator
       chỉ đọc tệp vừa ghi — kẹp ở prompt một mình thì không đủ (bài học styleAnnounce). */
    const pinnedEngines = pickEngines(m.engines);
    if (sb.creative?.planningVersion === 4 && !userPin && !m.sharedDesign && !pinnedEngines.length) {
      const defaultGuide = resolveDefaultStyleGuide({
        scriptGenre: m.scriptGenre || narrative?.scriptGenre || '',
        brief: m.brief,
        dialogue,
        research,
      });
      if (defaultGuide && !styleGuideIdsFor(sb).includes(defaultGuide)) {
        sb.style_guides = [defaultGuide, ...(sb.style_guides || [])].slice(0, 2);
      }
    }
    if (pinnedEngines.length) {
      const seen = s => JSON.stringify((s.scenes || []).map(x => (x.render_plan || {}).engines || []));
      const before = seen(sb); sb = pinEngines(sb, pinnedEngines);
      if (seen(sb) !== before) this.log(id, `Kẹp kỹ thuật dựng theo lựa chọn người dùng [${pinnedEngines.join(', ')}] — kế hoạch engine của model đã bị viết lại`);
    }
    if (musicRhythm?.bpm && Number.isFinite(+musicRhythm.bpm) && +musicRhythm.bpm >= 40 && +musicRhythm.bpm <= 240) {
      sb.bpm = Math.round(+musicRhythm.bpm);
    }
    const bkSb = this._readBrandKit(id);
    if (bkSb?.visual?.lockPalette && bkSb.visual.palette) {
      sb.palette = { ...(sb.palette || {}), ...bkSb.visual.palette };
      if (bkSb.visual.font && fonts.includes(bkSb.visual.font)) sb.font = bkSb.visual.font;
    }
    if (bkSb?.mascot?.enabled) {
      sb.brandMascot = {
        enabled: true,
        name: bkSb.mascot.name,
        mode: bkSb.mascot.mode,
        variant: bkSb.mascot.variant,
        placement: bkSb.mascot.placement,
        side: bkSb.mascot.side,
      };
    }
    writeJson(path.join(this.dir(id), 'storyboard.json'), sb); this.saveMeta(id, { title: sb.title, status: 'storyboard', validation: null, critique: null, pacing: null, durationDrift: null, durationNotice: null, durationMeasured: null, durationEstimate: null, durationWaiver: null, durationAsk: null, eventPlan: null, audioPlan: null, audioReview: null, reviewLoop: null, render: null, qa: null, exportAttempt: null, timingReview: null });
    /* Kịch bản mới xoá cả durationWaiver: lời "tha" của người dùng gắn với BẢN LỜI CŨ, để nó sống
       sang bản mới là nhân danh người dùng chấp nhận một độ dài họ chưa từng thấy. */
    /* C5: oversound biết NGAY KHI VIẾT XONG, không phải sau hàng phút TTS + codegen. Ghi
       meta.wordBudget để cổng tool (wordGate) đọc; số câu phải cắt in thẳng vào nhật ký project —
       đó là thứ người dùng thấy trên UI, không phải file dev. Log khi OVER chứ không khi bị chặn:
       lời khuyên miễn phí, còn tiền (~180k token/lượt) chỉ mất khi viết lại nguyên xi. */
    const wb = wordBudgetOf({ duration: m.duration, storyboard: sb, speechRate: m.speechRate, language: m.language });
    if (wb) {
      this.saveMeta(id, { wordBudget: { ...wb, at: new Date().toISOString() } });
      if (wb.kind === 'speech-seconds') {
        /* Độ dài video = lời + phần cơ học. In cả hai phần ngay từ đây: con số lời đơn thuần
           ("ước 115,7s") từng bị đọc thành độ dài video trong khi thiếu 7,7s lưới. */
        const mech = +(wb.mechanicalOverheadSec || 0);
        const film = +(wb.estimatedSpeechSeconds + mech).toFixed(1);
        this.log(id, `Ngân sách lời: ${wb.got} đơn vị → ước ${wb.estimatedSpeechSeconds}s lời${mech ? ` + ${mech}s cơ học đã đo` : ''} ≈ ${film}s video / mục tiêu ${m.duration}s; ${wb.measured ? 'tốc độ đo từ TTS' : 'ước lượng trước TTS, chốt lại sau khi đo WAV'}, không áp quota câu`);
      }
      else if (wb.over > 1 + OVER_ALLOW) this.log(id, `Kịch bản ${wb.got} câu, trần cho ${m.duration}s là ${wb.want} → CẮT BỚT ${wb.cut} câu (ngưỡng ${Math.round(OVER_ALLOW * 100)}%; viết lại cả bản không rẻ bằng cắt câu; ${m.speechRate ? 'đo từ tốc độ đọc thật của project này' : 'theo dải CALIB, lượt dựng sau sẽ lấy số đo thật'})`);
    }
    /* P4: hai máy đo kịch bản chạy ngay khi kịch bản xong — trước khi hàng phút TTS + codegen tốn phí.
       CHẨN ĐOÁN, không chặn: lặp ≥6 từ bắn 6/56 build lịch sử (đều là cụm chép nguyên, đúng bệnh),
       còn "nhãn không được đọc" là 28 % median — bật thành luật thì cả kho video cũ đỏ vì lý do sai. */
    const rep = repeatReport(sb), scr = screenTextReport(sb);
    this.saveMeta(id, { script: { repeat: rep, screen: scr } });
    if (!rep.ok) this.log(id, `LẶP: ${rep.repeats.map(r => `cảnh ${r.a}↔${r.b} ${r.words} từ`).join(', ')} — "${rep.repeats[0].phrase}"`);
    this.log(id, `Kịch bản đo được: chuỗi lặp dài nhất ${rep.max} từ · ${scr.items} nhãn trên màn, ${scr.unexplained} chưa được đọc (${scr.pct}%)`);
    this.stage(id, 'storyboard', 'done', `${sb.scenes.length} cảnh, ${sb.scenes.reduce((a, s) => a + s.lines.length, 0)} câu thoại`, { storyboard: sb });
    return sb;
  }

  /* ---------------- 2. giọng đọc ---------------- */
  async stageVoice(id) {
    if (this.meta(id).awaiting?.reason === 'story_approval') this.saveMeta(id, { awaiting: null });
    const dir = this.dir(id), sb = readJson(path.join(dir, 'storyboard.json'));
    const customVoMeta = this.meta(id).customVo;
    if (sb.creative?.planningVersion === 4) {
      const narrativeFile = path.join(dir, 'narrative.json');
      const diskRaw = fs.existsSync(narrativeFile) ? readJson(narrativeFile) : null;
      const sbUttIds = sb.scenes.flatMap(s => s.utteranceIds || []);
      const matchesSbOrder = cand => {
        try {
          const norm = normalizeNarrative(cand);
          return norm.utterances.length === sbUttIds.length && norm.utterances.every((u, i) => u.id === sbUttIds[i]);
        } catch { return false; }
      };
      const raw = (diskRaw && (!sb.narrative || matchesSbOrder(diskRaw)))
        ? diskRaw
        : (sb.narrative && matchesSbOrder(sb.narrative) ? sb.narrative : diskRaw);
      if (raw) {
        if (diskRaw && raw === sb.narrative && diskRaw !== sb.narrative) {
          this.log(id, 'Phát hiện narrative.json trên đĩa lệch mã câu thoại so với storyboard.json — dùng bản sb.narrative đã gắn khớp cảnh.');
        }
        const narrative = normalizeNarrative(raw); applyNarrative(sb, narrative); sb.narrative = narrative;
      } else for (const scene of sb.scenes) for (const line of scene.lines) {
        if (line.say !== line.text) { line.deliveryNote ||= line.say; for (const key of ['d', 'file', 'syl', 'sylSrc']) delete line[key]; }
        line.say = line.text;
      }
      if (customVoMeta?.segments?.length) {
        const hasUnbrokenCustomVoTrack = fs.existsSync(path.join(dir, 'vo', 'uploaded-vo.wav'));
        const segById = new Map(customVoMeta.segments.map((s, idx) => [s.id || `u${idx + 1}`, s]));
        let flatIdx = 0;
        const boundScenes = [];
        for (const scene of sb.scenes) {
          const boundLines = [];
          for (const line of scene.lines) {
            const seg = segById.get(line.id) || segById.get(line.sourceId) || customVoMeta.segments[flatIdx];
            flatIdx++;
            if (!seg || !seg.file || !fs.existsSync(path.join(dir, seg.file))) {
              throw new Error(`Thiếu phân đoạn âm thanh tải lên (${seg?.file || line.id}). Hãy tải lại giọng đọc.`);
            }
            boundLines.push({
              ...line,
              text: seg.text,
              say: seg.text,
              d: seg.d,
              file: seg.file,
              syl: seg.syl,
              sylSrc: seg.sylSrc || 'interpolated',
              segStart: seg.start,
              segEnd: seg.end,
              _seg: seg,
            });
          }
          if (boundLines.length) boundScenes.push({ scene, boundLines });
        }
        for (let si = 0; si < boundScenes.length; si++) {
          const { scene, boundLines } = boundScenes[si];
          const firstSeg = boundLines[0]._seg;
          const prevLastSeg = si > 0 ? boundScenes[si - 1].boundLines.at(-1)._seg : null;
          if (si === 0) {
            scene.lead = Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.02, +(firstSeg.start || 0).toFixed(3));
          } else if (prevLastSeg) {
            const inter = Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.06, firstSeg.start - prevLastSeg.end);
            const prevTail = +Math.min(0.25, Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.03, inter * 0.5)).toFixed(3);
            boundScenes[si - 1].scene.tail = prevTail;
            scene.lead = +Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.02, inter - prevTail).toFixed(3);
          }
          scene.lines = boundLines.map((ln, li) => {
            const { _seg, ...cleanLn } = ln;
            if (li > 0) {
              const prevSeg = boundLines[li - 1]._seg;
              const recordedGap = Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.02, +(_seg.start - prevSeg.end).toFixed(3));
              cleanLn.gap = (prevSeg.dramaticPause && !hasUnbrokenCustomVoTrack) ? Math.max(recordedGap, .55) : recordedGap;
            }
            return cleanLn;
          });
          if (si === boundScenes.length - 1) {
            const lastSeg = boundLines.at(-1)._seg;
            scene.tail = +Math.max(hasUnbrokenCustomVoTrack ? 0 : 0.08, customVoMeta.duration - lastSeg.end).toFixed(3);
          }
        }
        if (sb.narrative?.utterances) {
          sb.narrative.utterances = sb.narrative.utterances.map((u, idx) => {
            const seg = segById.get(u.id) || customVoMeta.segments[idx];
            return seg ? { ...u, text: seg.text, say: seg.text } : u;
          });
          sb.narrative.script = sb.narrative.utterances.map(u => u.text).join(' ');
          writeJson(narrativeFile, sb.narrative);
        }
        writeJson(path.join(dir, 'storyboard.json'), sb);
        this.saveMeta(id, { voiceId: 'custom-vo', status: 'voice', timingReview: null, pacing: null, durationDrift: null, durationNotice: null, durationMeasured: null, durationEstimate: null, eventPlan: null, audioPlan: null, audioReview: null, reviewLoop: null, validation: null, critique: null, render: null, qa: null, exportAttempt: null });
        this.stage(id, 'voice', 'done', `Đã ghép giọng đọc tải lên (${flatIdx} phân đoạn · ${Number(customVoMeta.duration).toFixed(1)}s)`);
        return sb;
      }
      const lines = sb.scenes.flatMap(s => s.lines);
      // Existing measured WAVs may be reused. New/changed speech must meet the current budget,
      // even when a caller bypasses the orchestrator or storyReview metadata is stale/absent.
      const fullyMeasured = lines.length > 0 && lines.every(l => l.d > 0 && l.file && fs.existsSync(path.join(dir, l.file)));
      if (!fullyMeasured) {
        const m = this.meta(id), issues = reviewSpeechBudget(sb.narrative || { ...sb.creative, utterances: lines }, { duration:m.duration, language:m.language, rate:m.speechRate });
        /* 'high' = chưa đủ lời cho video thì dừng trước TTS. Lời vượt kế hoạch chỉ là ghi chú:
           sau TTS chính WAV đo được mới là phán quyết, và nó được phép dài hơn yêu cầu. */
        if (issues.some(p => p.severity === 'high')) throw new EditorialReviewRequired(issues.map(p => p.problem + ' ' + p.suggestion).join('; '));
        const note = issues.find(p => p.severity === 'info');
        if (note) this.log(id, note.problem);
      }
      if (raw) writeJson(narrativeFile, sb.narrative);
      writeJson(path.join(dir, 'storyboard.json'), sb);
      // A new speech request supersedes all evidence derived from the previous WAVs.
      this.saveMeta(id, { timingReview: null, pacing: null, durationDrift: null, durationNotice: null, durationMeasured: null, eventPlan: null, audioPlan: null, audioReview: null, reviewLoop: null, validation: null, critique: null, render: null, qa: null, exportAttempt: null });
    }
    this.stage(id, 'voice', 'start', 'Đang khởi tạo giọng đọc lồng tiếng…');
    /* Đợt 3-provider: TTS theo meta.tts của TỪNG project (cfgFor), không theo cfg toàn cục —
       hai project chạy song song có thể hai provider khác nhau. Pha khác vẫn this.cfg. */
    const vc = this.cfgFor(id);
    const flat = sb.scenes.flatMap(s => s.lines);
    if (!flat.length) {
      fs.mkdirSync(path.join(dir, 'vo'), { recursive: true });
      this.saveMeta(id, { voiceId: null, status: 'voice' });
      this.stage(id, 'voice', 'done', 'Kịch bản không thoại — chuyển sang dựng hình'); return sb;
    }
    const voiceId = await ensureVoice(vc, msg => this.log(id, msg));
    if (sb.creative?.planningVersion !== 4) fs.rmSync(path.join(dir, 'vo'), { recursive: true, force: true });
    const voiceMeta = this.meta(id);
    const shortsPacing = voiceMeta.scriptGenre === 'creator_short'
      || voiceMeta.scriptGenre === 'parable_twist'
      || sb.creative?.archetype === 'quahd-short'
      || isCreatorShortMode({ brief: voiceMeta.brief, format: voiceMeta.format, creativeBrief: sb.creative, scriptGenre: voiceMeta.scriptGenre });
    const res = await synthesizeAll(vc, voiceId, flat, path.join(dir, 'vo'), {
      cacheDir: path.join(vc.cacheDir, 'tts'),
      shortsPacing,
      userSpeed: +voiceMeta?.tts?.speed || 0,
      onProgress: p => this._emit({ id, type: 'stage', stage: 'voice', status: 'progress', message: `Hoàn tất ${p.done}/${p.total} câu thoại`, done: p.done, total: p.total }),
    });
    flat.forEach((l, i) => { l.d = res[i].d; l.file = res[i].file; });
    writeJson(path.join(dir, 'storyboard.json'), sb); this.saveMeta(id, { voiceId, status: 'voice' });
    const total = res.reduce((a, r) => a + r.d, 0);
    this.stage(id, 'voice', 'done', `Đã lồng tiếng ${flat.length} câu thoại (~${Math.round(total)}s)`);
    return sb;
  }

  /* ---------------- 2b. đồng hồ vần ---------------- */
  /** Đọc lại chính WAV vừa tổng hợp → `lines[].syl = [{c,t0,t1}]` (giây tương đối trong câu).
      Không có key / STT lỗi / căn dưới 50% vần = nội suy đều, pipeline đi tiếp như thường. */
  async stageAnalyze(id) {
    const dir = this.dir(id), sb = readJson(path.join(dir, 'storyboard.json'));
    const flat = sb.scenes.flatMap(s => s.lines);
    if (!flat.length) {
      this.saveMeta(id, { status: 'analyze', syllables: { lines: 0, timed: 0, src: 'none' } });
      this.stage(id, 'analyze', 'done', 'Motion Graphics không thoại — bỏ qua phân tích vần');
      return sb;
    }
    if (this.meta(id).customVo && flat.every(l => Array.isArray(l.syl) && l.syl.length > 0)) {
      const timed = flat.filter(l => l.sylSrc === 'deepgram').length;
      const src = flat[0]?.sylSrc || 'interpolated';
      this.saveMeta(id, { status: 'analyze', syllables: { lines: flat.length, timed, src } });
      this.stage(id, 'analyze', 'done', timed ? `Đã dùng đồng hồ STT có sẵn (${timed}/${flat.length} câu)` : `Đã đồng bộ nhịp phân đoạn giọng tải lên (${flat.length} câu)`);
      return sb;
    }
    this.stage(id, 'analyze', 'start', 'Đang đồng bộ nhịp điệu giọng đọc…');
    const sttLang = normalizeLanguage(this.meta(id).language, this.cfg.deepgram?.language || 'vi');
    const sttCfg = sttLang !== this.cfg.deepgram?.language
      ? { ...this.cfg, deepgram: { ...this.cfg.deepgram, language: sttLang } }
      : this.cfg;
    const res = await analyzeLines(sttCfg, flat, dir, {
      cacheDir: path.join(this.cfg.cacheDir, 'stt'),
      onProgress: p => this._emit({ id, type: 'stage', stage: 'analyze', status: 'progress', message: `Xử lý nhịp điệu ${p.done}/${p.total}`, done: p.done, total: p.total }),
    });
    flat.forEach((l, i) => { l.syl = res[i].syl; l.sylSrc = res[i].src; });
    writeJson(path.join(dir, 'storyboard.json'), sb);
    const timed = res.filter(r => r.src === 'deepgram').length;
    this.saveMeta(id, { status: 'analyze', syllables: { lines: flat.length, timed, src: res[0]?.src || 'off' } });
    this.stage(id, 'analyze', 'done', timed ? `Đã đồng bộ nhịp điệu ${timed}/${flat.length} câu` : `Đã hoàn thiện nhịp điệu ${flat.length} câu`);
    return sb;
  }

  /* ---------------- 3. timeline ---------------- */
  stageTimeline(id) {
    if (this.meta(id).awaiting?.reason === 'story_approval') this.saveMeta(id, { awaiting: null });
    const dir = this.dir(id);
    let m = this.meta(id);
    const sb = readJson(path.join(dir, 'storyboard.json'));
    if (sb.creative?.planningVersion === 4 && sb.scenes.some(s => s.lines.some(l => l.say !== l.text)))
      throw new EditorialReviewRequired('Nội dung TTS cũ khác bản lời chuẩn; chạy tiếp từ bước TTS để tạo và đo lại WAV.', 'voice');
    if (!sb.scenes.every(s => s.lines.every(l => l.d > 0))) throw new Error('Chưa có độ dài giọng đọc — chạy bước voice trước');
    const preRhythm = this._resolveMusicRhythm(id, m.customVo?.duration || m.duration);
    m = this.meta(id);
    if (preRhythm?.bpm && Number.isFinite(+preRhythm.bpm) && +preRhythm.bpm >= 40 && +preRhythm.bpm <= 240) {
      sb.bpm = Math.round(+preRhythm.bpm);
    }
    if (sb.creative?.planningVersion === 4) {
      sb.scenes = alignTrailingHolds(sb.scenes); writeJson(path.join(dir, 'storyboard.json'), sb);
    } else if (preRhythm?.bpm) {
      writeJson(path.join(dir, 'storyboard.json'), sb);
    }
    const hasFullCustomVo = Boolean(m.customVo?.segments?.length && fs.existsSync(path.join(dir, 'vo', 'uploaded-vo.wav')));
    const tl = hasFullCustomVo
      ? buildCustomVoTimeline({ scenes: sb.scenes, customVo: m.customVo, bpm: sb.bpm, fps: 30, musicRhythm: preRhythm })
      : buildTimeline({ scenes: sb.scenes, bpm: sb.bpm, fps: 30, target: m.duration, timing: sb.creative?.planningVersion === 4 ? 'editorial' : sb.creative ? 'free' : 'bars' });
    const timelineLang = normalizeLanguage(m.language || sb.language, 'vi');
    if (timelineLang !== 'vi') tl.language = timelineLang;
    const projectedRhythm = this._resolveMusicRhythm(id, tl.duration);
    const rhythmFile = path.join(dir, 'music-rhythm.json');
    if (projectedRhythm && projectedRhythm.bpm > 0) {
      tl.bpm = Math.round(projectedRhythm.bpm);
      tl.bar = +(240 / tl.bpm).toFixed(4);
      tl.rhythm = rhythmSummaryOf(projectedRhythm);
      writeJson(rhythmFile, projectedRhythm);
    } else {
      delete tl.rhythm;
      if (fs.existsSync(rhythmFile)) {
        try { fs.unlinkSync(rhythmFile); } catch {}
      }
    }
    if(sb.creative){
      const format=getFormat(m.format);
      const unwrapHint = (rep) => {
        if (!rep || typeof rep !== 'object' || !rep.mediaShot) return rep;
        const ms = rep.mediaShot;
        if (!ms.autoPlanned) return rep;
        const next = { ...rep };
        if (ms.authoredHint && typeof ms.authoredHint === 'object') next.mediaShot = ms.authoredHint;
        else delete next.mediaShot;
        return next;
      };
      const cleanSb = {
        ...sb,
        scenes: (sb.scenes || []).map(sc => ({
          ...sc,
          ...(sc.render_plan ? { render_plan: { ...sc.render_plan, representation: unwrapHint(sc.render_plan.representation) } } : {}),
          ...(Array.isArray(sc.shots) ? { shots: sc.shots.map(sh => ({ ...sh, representation: unwrapHint(sh.representation) })) } : {}),
        })),
      };
      const annotateComputed = (rep, origRep) => {
        if (!rep || typeof rep !== 'object' || !rep.mediaShot) return rep;
        const authored = origRep?.mediaShot && !origRep.mediaShot.autoPlanned ? origRep.mediaShot : origRep?.mediaShot?.authoredHint;
        return {
          ...rep,
          computedMediaShot: { ...rep.mediaShot },
          mediaShot: { ...rep.mediaShot, autoPlanned: true, ...(authored ? { authoredHint: authored } : {}) },
        };
      };
      const diskAssets = readVisualAssets(dir, { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe }).assets;
      const planned = planRepresentations(cleanSb, { brief: m.brief, assets: diskAssets, aspect: format.w / format.h, durations: tl.scenes.map(s => s.dur) });
      const enforced = ensureUploadedAssetsAssigned(planned, { assets: diskAssets, aspect: format.w / format.h, durations: tl.scenes.map(s => s.dur) });
      this._recordMediaDecisions(id, enforced.decisions);
      if (enforced.assigned.length) {
        this.log(id, `Đảm bảo đưa ${enforced.assigned.length} tư liệu người dùng tải lên vào timeline: ${enforced.assigned.map(x => `${x.assetId}->s${x.sceneIndex + 1}`).join(', ')}`);
      }
      sb.scenes = enforced.sb.scenes.map((sc, idx) => {
        const origSc = sb.scenes[idx] || {};
        return {
          ...sc,
          ...(sc.render_plan ? { render_plan: { ...sc.render_plan, representation: annotateComputed(sc.render_plan.representation, origSc.render_plan?.representation) } } : {}),
          ...(Array.isArray(sc.shots) ? { shots: sc.shots.map((sh, sIdx) => ({ ...sh, representation: annotateComputed(sh.representation, origSc.shots?.[sIdx]?.representation) })) } : {}),
        };
      });
      sb.visualAssets = enforced.sb.visualAssets;
      writeJson(path.join(dir, 'storyboard.json'), sb);
    }
    if (m.collectionId || m.sharedDesign || m.userTemplateSnapshot || m.brandKitSnapshot?.lockPalette) {
      const bkTl = this._readBrandKit(id);
      const baseDesign = m.sharedDesign || (sb.sharedDesign?.visual ? sb.sharedDesign : { version: 0, visual: captureDesign(sb) });
      if (bkTl?.visual?.lockPalette && bkTl.visual.palette) {
        tl.sharedDesign = {
          ...(baseDesign || { version: 0 }),
          visual: {
            ...(baseDesign?.visual || captureDesign(sb)),
            palette: { ...(baseDesign?.visual?.palette || {}), ...bkTl.visual.palette },
            ...(bkTl.visual.font ? { font: bkTl.visual.font } : {}),
          },
        };
      } else {
        tl.sharedDesign = baseDesign;
      }
    }
    if (sb.creative?.planningVersion === 4) {
      const plan = buildEventPlan(sb, tl); tl.events = plan.events; tl.shots = plan.shots;
      writeJson(path.join(dir, 'event-plan.json'), plan);
      writeJson(path.join(dir, 'production-kit.json'), sb.productionKit);
      this.saveMeta(id, { eventPlan: { ok: plan.ok, errors: plan.errors, shots: plan.shots.length, events: plan.events.length } });
    } else if (m.userTemplateSnapshot?.id && m.userTemplateMode === 'strict' && (!Array.isArray(tl.events) || !tl.events.length)) {
      const tplPath = path.join(dir, 'user-template.json');
      const userTpl = fs.existsSync(tplPath) ? readJson(tplPath) : null;
      if (Array.isArray(userTpl?.templateEvents) && userTpl.templateEvents.length > 0) {
        const reconstructed = userTpl.templateEvents
          .filter((ev) => ev && ev.id && Number.isInteger(ev.scene) && tl.scenes?.[ev.scene])
          .map((ev) => {
            const sc = tl.scenes[ev.scene];
            const scStart = Number(sc.start) || 0;
            const scDur = Number(sc.dur) || Number(ev.origDur) || 4;
            const origLocalT = Number.isFinite(Number(ev.origLocalT)) ? Number(ev.origLocalT) : 0.25;
            return {
              id: String(ev.id),
              scene: ev.scene,
              t: Number((scStart + origLocalT).toFixed(4)),
              remaining: Number(Math.max(0.25, (Number(ev.origDur) || scDur) - origLocalT).toFixed(4)),
              ...(ev.emphasis ? { emphasis: true } : {}),
            };
          });
        if (reconstructed.length) {
          tl.events = reconstructed;
          tl.shots = tl.shots || [];
          writeJson(path.join(dir, 'event-plan.json'), { ok: true, events: tl.events, shots: [], errors: [] });
          this.saveMeta(id, { eventPlan: { ok: true, errors: [], shots: 0, events: tl.events.length } });
        }
      }
    }
    const header = makeHeader({ title: sb.title, hud: sb.hud, font: sb.font, tl, format: m.format, motion: sb.motion, creative: sb.creative, renderPlans: sb.scenes.map(s => s.render_plan), finish: sb.finish || null, captions: m.captions, captionStyle: this._effectiveCaptionStyle(m, sb) });
    writeJson(path.join(dir, 'timeline.json'), tl); fs.writeFileSync(path.join(dir, 'header.js'), header);
    const pacing = pacingReport(tl, { creative: sb.creative });
    writeJson(path.join(dir, 'pacing.json'), pacing);
    this.saveMeta(id, { pacing, validation: null, critique: null, audioReview: null, reviewLoop: null, render: null, qa: null, exportAttempt: null });
    /* Trôi thời lượng là hợp đồng, không phải ghi chú: want = giây người dùng xin, got = giây timeline thật.
       Cổng render_video đọc meta.durationDrift để chặn ship; stageTimeline ghi lại ở đây.
       `speechRate` là nửa "đo" của vòng tự hiệu định — write_storyboard lượt sau hỏi model theo số này
       thay vì theo CALIB (build 180 s chết vì hằng số 2.9 nhỏ hơn thực đo 4.71 gần hai lần). */
    const rate = speechRateOf(sb, tl);
    const budget = wordBudgetOf({ duration: m.duration, storyboard: sb, speechRate: rate, language: m.language });
    this.saveMeta(id, { speechRate: rate, ...(budget ? { wordBudget: { ...budget, actualSpeechSeconds: pacing.speech, at: new Date().toISOString() } } : {}) });
    /* C4: phần lưới bar PHẢI ĐO từng cảnh (dur − content) thay vì lấy cận trên bar×scenes — cận trên
       từng biến một build "thừa 10 s mà 8,25 s là lưới" thành án "cắt chữ". Project cũ dựng trước khi
       có `content` thì pad = null, cổng tự về lối tính cũ, không được suy ra NaN. */
    const padSum = tl.scenes.every(s => Number.isFinite(+s.content))
      ? +tl.scenes.reduce((a, s) => a + Math.max(0, +s.dur - +s.content), 0).toFixed(2) : null;
    const drift = driftGate({ want: m.duration, got: tl.duration, bar: tl.bar, scenes: tl.scenes.length, rate, language: m.language, pad: padSum });
    const overrunAdvice = sb.creative?.planningVersion === 4 && tl.duration > m.duration
      ? 'Giữ đủ lời và mốc cảnh; đo timing rồi báo thời lượng video thực tế, không viết lại storyboard hoặc TTS chỉ để ép về mục tiêu.' : drift.advice;
    this.saveMeta(id, { durationDrift: { want: drift.want, got: drift.got, pct: drift.pct, why: drift.why, advice: overrunAdvice, pad: drift.pad, padMeasured: drift.padMeasured } });
    /* Ledger cho RAIL ĐO TIẾN BỘ của write_storyboard: build 180 s (log 2026-10-11 §N1) bị trần đếm lượt 3
       chặn ở lượt thứ ba dù |drift| còn ĐANG GIẢM — rail cần một DÃY SỐ ĐO để so, không phải một bộ đếm.
       saveMeta merge nên phải đọc mảng cũ từ meta rồi kẹp 8 số đo gần nhất. */
    this.saveMeta(id, { driftTries: [...(this.meta(id).driftTries || []), Math.abs(drift.pct)].slice(-8) });
    /* Envelope RMS của GIỌNG (đợt 4) — nguyên liệu để hình thở theo lời đọc qua `R.energy(t)`.
       Thiếu WAV/lỗi thì bỏ qua kèm log, pipeline vẫn đi tới MP4 (khuôn fallback của đồng hồ vần). */
    let energy = null;
    try { energy = energyEnvelope(tl.vo, dir, { dur: tl.duration }); } catch (e) { this.log(id, 'Envelope giọng lỗi: ' + e.message); }
    if (energy) writeJson(path.join(dir, 'energy.json'), energy);
    else this.log(id, 'Không dựng được envelope giọng — bỏ qua R.energy, video vẫn chạy bình thường');
    const durationLabel = sb.creative?.planningVersion === 4 && tl.duration > m.duration
      ? `dài hơn ${(drift.pct * 100).toFixed(1)}%; sẽ giữ đủ nội dung nếu timing hợp lệ`
      : drift.ok ? 'đúng' : `LỆCH ${Math.round(drift.pct * 100)}% (${drift.why})`;
    this.stage(id, 'timeline', 'done', `Đã đồng bộ timeline nhịp điệu (${Number(tl.duration).toFixed(1)}s · ${tl.scenes.length} cảnh)`, { timeline: tl });
    return { sb, tl, header };
  }

  /* Bù giây cuối bằng TỐC ĐỘ ĐỌC — chạy SAU khi timeline đã đo thật, và ĐÚNG MỘT lần cho một bản lời.
     Không tốn một xu nào: TTS không được gọi lại (bản thu gốc vẫn nằm trong cache theo nội dung+giọng),
     chỉ ffmpeg đọc–vặn–ghi từng WAV. Cao độ giữ nguyên (atempo), chữ giữ nguyên, lưới cảnh giữ nguyên. */
  async applySpeechTempo(id) {
    const m = this.meta(id), dv = m.durationDrift || {}, speech = +m.pacing?.speech || +m.wordBudget?.actualSpeechSeconds;
    if (m.customVo) return null;
    let sb = null;
    try {
      const sbPath = path.join(this.dir(id), 'storyboard.json');
      if (fs.existsSync(sbPath)) sb = readJson(sbPath);
    } catch {}
    const shortsPacing = m.scriptGenre === 'creator_short'
      || m.scriptGenre === 'parable_twist'
      || sb?.creative?.archetype === 'quahd-short'
      || isCreatorShortMode({ brief: m.brief, format: m.format, creativeBrief: sb?.creative, scriptGenre: m.scriptGenre });
    const c = tempoCorrection({
      want: dv.want,
      got: dv.got,
      speech,
      appliedFor: m.speechTempo?.appliedFor,
      units: m.wordBudget?.got,
      minFactor: shortsPacing ? 1.0 : 0.92,
    });
    if (!c) return null;
    if (c.skipped === 'keep-energetic-pace') {
      this.saveMeta(id, { speechTempo: { appliedFor: +(m.wordBudget?.got || 0), skipped: 'keep-energetic-pace', pct: c.pct, need: c.factor, at: new Date().toISOString() } });
      this.log(id, `Video Shorts đạt nhịp đọc nhanh gọn (${c.got ?? dv.got}s < ${c.want ?? dv.want}s), giữ nguyên tốc độ đọc năng động thay vì làm chậm xuống ×${c.factor}.`);
      return { skipped: 'keep-energetic-pace', pct: c.pct, need: c.factor };
    }
    if (c.tooBig) {
      /* Ghi dấu `appliedFor` để lần build kế (cùng số chữ) không lặp lại một quyết định đã đo là vô vọng. */
      this.saveMeta(id, { speechTempo: { appliedFor: +(m.wordBudget?.got || 0), skipped: 'too-big', pct: c.pct, need: c.factor, at: new Date().toISOString() } });
      this.log(id, `Lệch ${(c.pct * 100).toFixed(0)}% sẽ cần tốc độ đọc ×${c.factor} — ngoài trần bù ±${Math.round(TEMPO_MAX_FACTOR * 100)}%, nên KHÔNG vặn giọng: đó là chuyện số chữ (một lượt cắt + ba nút thời lượng), không phải chuyện giây.`);
      return { skipped: 'too-big', pct: c.pct, need: c.factor };
    }
    this.saveMeta(id, { speechTempo: { ...c, appliedFor: +(m.wordBudget?.got || 0), at: new Date().toISOString() } });
    this.log(id, `Bù tốc độ đọc ×${c.factor} (ffmpeg atempo, không gọi lại TTS): video ${c.got}s / xin ${c.want}s = ${(c.pct * 100).toFixed(0)}%, phần lời ${c.speech}s.`);
    this.chatSay(id, `Đã cân chỉnh nhịp điệu giọng đọc để khớp thời lượng ~${Math.round(c.want)}s.`, 'status');
    await this.stageVoice(id); await this.stageAnalyze(id); this.stageTimeline(id);
    const after = this.meta(id).durationDrift || {}, left = +after.pct || 0;
    this.log(id, `Sau bù: ${after.got}s / xin ${after.want}s = ${(left * 100).toFixed(1)}%`
      + (Math.abs(left) > TEMPO_MIN_PCT ? ' — vẫn còn lệch, KHÔNG bù lần hai (vặn tiếp chỉ phá âm thanh mà không hội tụ)' : ''));
    return { before: dv, after };
  }

  /**
   * Gọi timing editor và chỉ trả về khi câu trả lời ĐÚNG HỢP ĐỒNG. Một bản trả lời sai hình thức
   * (JSON không parse được, narrative thiếu, scenes lệch, id dangling) là lỗi GIAO THỨC: nó chưa từng
   * được đo nên không được tính là một lượt biên tập. Đo trên build 20261016-151137: model trả bản vá
   * còn 1/35 đoạn lời, hệ thống kết án "lời dự án quá ngắn", đốt lượt sửa duy nhất rồi báo án sai cho
   * người dùng về nội dung đã bị roll back. Tối đa 2 lời gọi cho một lượt review.
   */
  async _timingEdit(id, payload) {
    let last = null;
    const timingMaxTokens = Math.min(Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 12000 : 64000)), isSelftest ? 12000 : 64000);
    const timingEffort = String(this.cfg.router?.storyboardReasoningEffort || 'low').trim();
    const timingEffortOpt = timingEffort && timingEffort !== 'default' ? { reasoningEffort: timingEffort } : {};
    for (let try_ = 0; try_ < 2; try_++) {
      const msgs = [{ role: 'system', content: TIMING_EDIT_SYSTEM },
        { role: 'user', content: JSON.stringify(last ? { ...payload, contractError: last } : payload) }];
      let r = await this._llm(id, 'timing_edit', msgs, undefined, undefined, {
        maxTokens: timingMaxTokens,
        callTimeoutMs: 180000,
        retries: 0,
        ...timingEffortOpt,
      });
      r = await this._continueTruncatedJson(id, 'timing_edit', msgs, r, {
        maxHops: 2,
        maxTokens: timingMaxTokens,
        callTimeoutMs: 180000,
        stageName: 'timing',
        acceptStandalone: (obj) => Boolean(obj?.narrative && Array.isArray(obj?.scenes)),
      });
      let edit;
      try { edit = extractJson(r.text, { finishReason: r.finish }); }
      catch (e) { last = `JSON không parse được (${e.message}) — trả duy nhất một object JSON đóng ngoặc đầy đủ, không markdown`; continue; }
      const why = timingEditContractError(payload.narrative, payload.storyboard.scenes.length, edit);
      if (why) {
        last = why;
        this.stage(id, 'timing', 'progress', 'Câu trả lời không phải narrative đầy đủ — hỏi lại đúng hợp đồng (không tính lượt biên tập)…');
        continue;
      }
      return edit;
    }
    throw Object.assign(new Error(`Timing editor không trả đúng hợp đồng sau 2 lượt: ${last}`), { timingContract: true });
  }

  async stageTimingReview(id) {
    const dir = this.dir(id), read = name => readJson(path.join(dir, name));
    const rawResearch = fs.existsSync(path.join(dir, 'research.json')) ? read('research.json') : null;
    const research = mergeDocumentsIntoResearch(dir, rawResearch) || rawResearch;
    const documentTexts = projectDocumentTexts(dir);
    let sb = read('storyboard.json');
    if (sb.creative?.planningVersion !== 4) return null;
    if (sb.scenes.some(s => s.lines.some(l => l.say !== l.text || !(l.d > 0))))
      throw new EditorialReviewRequired('WAV chưa khớp bản lời hiện tại; chạy tiếp từ bước TTS, không cần viết lại storyboard.', 'voice');
    const mVo = this.meta(id);
    if (mVo.customVo?.segments?.length) {
      let tlNow = read('timeline.json');
      let before = timingReviewOf(sb, tlNow, mVo.duration, read('event-plan.json'));
      if (before.pacing?.unexplained?.length) {
        const nextScenes = (sb.scenes || []).map((sc, si) => {
          const scTl = tlNow.scenes?.[si];
          if (!scTl || !(scTl.dur > 0)) return sc;
          const scEnd = scTl.start + scTl.dur;
          const extraHolds = [];
          for (const g of before.pacing.unexplained) {
            if (scEnd > g.start + 0.05 && scTl.start < g.end - 0.05) {
              const hStart = +Math.max(0, g.start - scTl.start).toFixed(3);
              const hEnd = +Math.min(scTl.dur, g.end - scTl.start).toFixed(3);
              if (hEnd - hStart >= 0.05) {
                extraHolds.push({
                  start: hStart,
                  end: hEnd,
                  payoff: +Math.max(hStart, hEnd - 0.1).toFixed(3),
                  pauseIntent: 'nhịp nghỉ tự nhiên từ file giọng đọc tải lên',
                  visualActivity: 'giữ chuyển động nền và nhấn mạnh bố cục khung hình theo nhịp âm thanh gốc',
                  soundIntent: 'nhạc nền và khoảng thở tự nhiên của bản thu',
                });
              }
            }
          }
          if (!extraHolds.length) return sc;
          return { ...sc, holds: [...(sc.holds || []), ...extraHolds] };
        });
        sb = { ...sb, scenes: nextScenes };
        writeJson(path.join(dir, 'storyboard.json'), sb);
        this.stageTimeline(id);
        tlNow = read('timeline.json');
        before = timingReviewOf(sb, tlNow, mVo.duration, read('event-plan.json'));
      }
      const review = {
        ...before,
        status: 'pass',
        customVoLocked: true,
        problems: [],
        score: 0,
        attempts: 0,
      };
      this.saveMeta(id, {
        timingReview: review,
        durationNotice: null,
        durationMeasured: { want: mVo.duration, got: +(+tlNow.duration).toFixed(3) },
      });
      writeJson(path.join(dir, 'timing-review.json'), review);
      this.stage(id, 'timing', 'done', `Đã khóa khớp timing theo giọng đọc tải lên (${Number(tlNow.duration).toFixed(1)}s)`);
      return review;
    }
    if (this.meta(id).userTemplateSnapshot?.id && this.meta(id).userTemplateMode === 'strict') {
      const mTpl = this.meta(id);
      const tlNow = read('timeline.json');
      const review = {
        status: 'pass',
        userTemplateLocked: true,
        problems: [],
        score: 0,
        attempts: 0,
      };
      this.saveMeta(id, {
        timingReview: review,
        durationNotice: null,
        durationMeasured: { want: mTpl.duration, got: +(+tlNow.duration).toFixed(3) },
      });
      writeJson(path.join(dir, 'timing-review.json'), review);
      this.stage(id, 'timing', 'done', `Tự co giãn thời lượng khớp khuôn (${Number(tlNow.duration).toFixed(1)}s)`);
      return review;
    }
    const fitting = fitEditorialPadding(sb, this.meta(id).duration, read('timeline.json').fps || 30);
    if (fitting) {
      sb = { ...sb, scenes: fitting.scenes }; writeJson(path.join(dir, 'storyboard.json'), sb); this.stageTimeline(id);
      this.log(id, `Rút ${fitting.removedSeconds.toFixed(3)}s lead/tail theo WAV thật; giữ nguyên nội dung và tốc độ lời`);
    }
    const m = this.meta(id), tlNow = read('timeline.json'), before = timingReviewOf(sb, tlNow, m.duration, read('event-plan.json'));
    if (before.status === 'pass') {
      const prior = m.durationNotice, notice = before.durationNotice, priorGot = m.durationMeasured?.got;
      const review = { ...before, attempts: m.timingReview?.attempts || 0 };
      this.saveMeta(id, { timingReview: review, durationNotice: notice, durationMeasured: { want: m.duration, got: +(+tlNow.duration).toFixed(3) } });
      writeJson(path.join(dir, 'timing-review.json'), review);
      if (notice && (prior?.want !== notice.want || Math.abs((prior?.got ?? 0) - notice.got) > .05))
        this.chatSay(id, `Video dự kiến dài ${Math.round(notice.got)}s để truyền tải trọn vẹn nội dung.`, 'status');
      return review;
    }
    /* attempts = số lượt biên tập đã đo thật; contractErrors = số lần model trả sai hình thức.
       Chỉ cái đầu mới khóa đường đi — đốt lượt biên tập vì lỗi giao thức là cách build 151137 chết. */
    if (m.timingReview?.attempts >= 1 || (m.timingReview?.contractErrors || 0) >= 2) {
      const why = m.timingReview?.attempts >= 1 ? 'Lượt biên tập theo WAV thật đã dùng hết — cần nội dung/hold mới qua make_voice, không gọi lại timing edit. '
        : 'Timing editor đã trả lời sai hợp đồng 2 lượt — dừng gọi lại để khỏi đốt token; cần người dùng hoặc bước viết lời mới. ';
      throw new EditorialReviewRequired(why + before.problems.join('; '), 'timing');
    }
    this.stage(id, 'timing', 'start', 'Đang tinh chỉnh lời thoại khớp với âm thanh…');
    const names = ['storyboard.json', 'narrative.json', 'story-review.json', 'timeline.json', 'header.js', 'pacing.json', 'event-plan.json', 'production-kit.json', 'energy.json', 'music-rhythm.json'];
    const snapshots = new Map(names.filter(n => fs.existsSync(path.join(dir, n))).map(n => [n, fs.readFileSync(path.join(dir, n))]));
    const voDir = path.join(dir, 'vo');
    const voices = new Map((fs.existsSync(voDir) ? fs.readdirSync(voDir) : []).filter(n => n.endsWith('.wav')).map(n => [n, fs.readFileSync(path.join(voDir, n))]));
    let result = before, accepted = false, error = null, contract = false;
    const originalNarrative = read('narrative.json');
    try {
      const tlCur = read('timeline.json');
      const compactSb = {
        title: sb.title, language: sb.language, bpm: sb.bpm,
        creative: sb.creative ? {
          planningVersion: sb.creative.planningVersion, narration: sb.creative.narration,
          voiceFraction: sb.creative.voiceFraction, intent: sb.creative.intent, ending: sb.creative.ending,
        } : undefined,
        scenes: (sb.scenes || []).map((s, i) => ({
          index: i, name: s.name, dur: s.dur, lead: s.lead, tail: s.tail, beat: s.beat,
          utteranceIds: s.utteranceIds || [], holds: s.holds || [], events: s.events || [],
          lines: (s.lines || []).map(l => ({ text: l.text, d: l.d, gap: l.gap })),
        })),
      };
      const compactTl = {
        duration: tlCur.duration, fps: tlCur.fps, bpm: tlCur.bpm, scenes: tlCur.scenes,
        vo: (tlCur.vo || []).map(v => ({ t: v.t, d: v.d, s: v.s, x: v.x })),
      };
      const edit = await this._timingEdit(id, {
        brief: m.brief, research: researchDigest(research), target: m.duration, measuredRate: m.speechRate, report: before, narrative: originalNarrative,
        speechBudget: narrativeBudget(originalNarrative, { duration:m.duration, language:m.language, rate:m.speechRate }),
        storyboard: compactSb, timeline: compactTl,
      });
      if (edit.needsInput) throw new Error(String(edit.needsInput));
      const narrative = bindFactSources(normalizeNarrative(edit.narrative),research);
      if (narrative.narration !== originalNarrative.narration || Math.abs(narrative.voiceFraction - originalNarrative.voiceFraction) > 1e-6)
        throw new Error('Timing editor không được đổi narration/voiceFraction để né mục tiêu đã chốt');
      const storyReview = reviewNarrative(narrative, { brief: m.brief, dialogue: this.chatTranscript(id, { max: 14, per: 400 }), duration:m.duration, language:m.language, rate:m.speechRate, researchFacts:research?.facts||[], documentTexts });
      /* Chỉ issue CHẶN của bản nháp được nêu, và phải nói rõ đó là bản nháp: bản đang đĩa vẫn còn
         nguyên sau roll back, nên kết án "dự án thiếu cách kết" bằng issue low là báo sai sự thật. */
      const draftIssues = storyReview.issues.filter(p => p.severity === 'high');
      if (draftIssues.length) throw new Error(`Bản nháp của timing editor bị từ chối, nội dung trên project vẫn là bản cũ: ${draftIssues.map(p => p.problem).join('; ')}`);
      // Only editorial fields can change. Visual ownership stays with the existing production kit/scene.
      const scenes = sb.scenes.map((s, i) => {
        const patch = edit.scenes[i], out = { ...s };
        for (const key of ['dur', 'lead', 'tail', 'utteranceIds', 'holds', 'events', 'shots']) if (Object.hasOwn(patch, key)) out[key] = patch[key];
        return out;
      });
      const candidate = applyNarrative(normalizeStoryboard({ ...sb, scenes }, { fonts: availableFonts(this.cfg), language: m.language, brief:m.brief,assets:readVisualAssets(dir).assets,design:m.sharedDesign,format:m.format }), narrative);
      candidate.narrative = narrative;
      writeJson(path.join(dir, 'narrative.json'), narrative); writeJson(path.join(dir, 'story-review.json'), storyReview);
      writeJson(path.join(dir, 'storyboard.json'), candidate); this.saveMeta(id, { storyReview });
      await this.stageVoice(id); await this.stageAnalyze(id); this.stageTimeline(id);
      const fit = fitEditorialPadding(read('storyboard.json'), m.duration, read('timeline.json').fps || 30);
      if (fit) { const measured = read('storyboard.json'); measured.scenes = fit.scenes; writeJson(path.join(dir, 'storyboard.json'), measured); this.stageTimeline(id); }
      result = timingReviewOf(read('storyboard.json'), read('timeline.json'), m.duration, read('event-plan.json'));
      accepted = result.status === 'pass' || result.score + .01 < before.score;
      if (!accepted) error = 'Lượt biên tập không cải thiện số đo — đã khôi phục artifacts trước lượt sửa';
    } catch (e) { error = String(e.message); contract = e.timingContract === true; }
    if (!accepted) {
      for (const name of names) if (!snapshots.has(name) && fs.existsSync(path.join(dir, name))) fs.unlinkSync(path.join(dir, name));
      for (const [name, data] of snapshots) fs.writeFileSync(path.join(dir, name), data);
      if (fs.existsSync(voDir)) for (const name of fs.readdirSync(voDir))
        if (/^vo-\d+\.wav$/.test(name) && !voices.has(name)) fs.unlinkSync(path.join(voDir, name));
      for (const [name, data] of voices) fs.writeFileSync(path.join(voDir, name), data);
      this.saveMeta(id, Object.fromEntries(['storyReview', 'wordBudget', 'pacing', 'eventPlan', 'speechRate', 'durationDrift', 'driftTries', 'syllables', 'voiceId', 'validation', 'critique', 'render', 'qa', 'exportAttempt'].map(k => [k, m[k] ?? null])));
      result = before;
    }
    const review = { ...result, attempts: (m.timingReview?.attempts || 0) + (contract ? 0 : 1),
      ...(contract ? { contractErrors: (m.timingReview?.contractErrors || 0) + 1 } : {}),
      accepted, beforeScore: before.score, ...(error ? { error } : {}) };
    this.saveMeta(id, { timingReview: review }); writeJson(path.join(dir, 'timing-review.json'), review);
    this.stage(id, 'timing', result.status === 'pass' ? 'done' : 'error', `${result.status} · một lượt biên tập${error ? ' · ' + error : ''}`);
    if (result.status !== 'pass') throw new EditorialReviewRequired([error, ...result.problems].filter(Boolean).join('; '), 'timing');
    return review;
  }

  _writeProject(id, body, label) {
    if (hasPatchBlock(body) || !hasSceneDefinition(body)) throw new Error('Code thay thế không hợp lệ hoặc thiếu mảng SCENES — giữ nguyên project hiện tại');
    const dir = this.dir(id), hp = path.join(dir, 'header.js'), m = this.meta(id), proj = path.join(dir, 'project.js');
    if (m.sceneManifestV1 && !['scene-manifest-v1', 'sửa tay trong Studio', 'custom bgm', 'captions toggle'].includes(label)) {
      throw Object.assign(new Error('Video dùng manifest dữ liệu; sửa code tự do bị chặn để không ghi đè nội dung đã chỉnh tay.'), { status: 409, code: 'MANIFEST_CODE_EDIT_BLOCKED' });
    }
    let sanitizedBody = body;
    let loadedSb = null;
    try {
      const sbPath = path.join(dir, 'storyboard.json');
      if (fs.existsSync(sbPath)) loadedSb = readJson(sbPath);
      const diskAssets = readVisualAssets(dir).assets || [];
      const sbAssets = loadedSb?.visualAssets || [];
      const combinedAssets = [];
      const seenAssetKeys = new Set();
      for (const a of [...diskAssets, ...sbAssets]) {
        const k = String(a?.id || a?.file || '').trim();
        if (!k || seenAssetKeys.has(k)) continue;
        seenAssetKeys.add(k);
        combinedAssets.push(a);
      }
      if (combinedAssets.length) {
        const norm = normalizeMediaAssetPaths(body, combinedAssets);
        sanitizedBody = norm.code;
        if (norm.fixes.length) {
          this.log(id, `Tự chuẩn hóa ${norm.fixes.length} đường dẫn tư liệu: ${norm.fixes.map(f => `${f.from} -> ${f.to}`).join(', ')}`);
        }
      }
    } catch { /* keep original body if manifest scan fails */ }
    if (!m.sceneManifestV1 && !/^(?:repair rollback|visual review: rollback|quality law: hoàn tác|test(?::|$))/i.test(String(label || ''))) {
      try {
        const setupNorm = normalizeSceneSetupCode(sanitizedBody, { sb: loadedSb });
        if (setupNorm.fixes.length) {
          sanitizedBody = setupNorm.code;
          this.log(id, `Tự chuẩn hóa ${setupNorm.fixes.length} thiết lập setup cảnh: ${setupNorm.fixes.slice(0, 6).join(', ')}`);
        }
      } catch { /* keep sanitizedBody if setup normalization fails */ }
    }
    /* Project NHẬP TAY (ingest/standalone) và project resume theo artefact KHÔNG có header.js — với nó,
       cả project.js chính là body. Bản cũ đọc header.js vô điều kiện nên một lượt sửa luật giữa đường
       resume chết bằng ENOENT thay vì sửa code. */
    const header = fs.existsSync(hp) ? fs.readFileSync(hp, 'utf8') : null;
    if (fs.existsSync(proj)) { fs.mkdirSync(path.join(dir, 'history'), { recursive: true }); fs.copyFileSync(proj, path.join(dir, 'history', `project.v${m.versions || 0}.js`)); }
    if (header == null) fs.writeFileSync(proj, sanitizedBody + '\n');
    else { fs.writeFileSync(path.join(dir, 'body.js'), sanitizedBody); fs.writeFileSync(proj, header + '\n' + sanitizedBody + '\n'); }
    this.saveMeta(id, { versions: (m.versions || 0) + 1, lastChange: label, validation: null, critique: null, audioReview: null, render: null, qa: null, exportAttempt: null });
  }
  /** Code hiện hành của project, lấy từ NƠI NÓ THỰC SỰ NẰM: body.js nếu pipeline tách header riêng,
      nếu không thì cả project.js là body (ingest/resume). Một nguồn cho mọi lượt hỏi model sửa. */
  currentBody(id) {
    const dir = this.dir(id);
    if (fs.existsSync(path.join(dir, 'body.js'))) return fs.readFileSync(path.join(dir, 'body.js'), 'utf8');
    return fs.readFileSync(path.join(dir, 'project.js'), 'utf8');
  }
  _clean(text) { return stripHeaderDecls(extractCode(text)); }
  /** Bản model trả về chỉ được cắt khai báo header khi project THẬT SỰ có header tách riêng (body.js).
      Project resume/ingest coi cả project.js là body — cắt tiếp là mất `const PROJECT/SS/VO` của nó,
      validate vòng sau báo lỗi cú pháp và đốt thêm một lượt sửa trên code đã hỏng. */
  _cleanFor(id, text) { return fs.existsSync(path.join(this.dir(id), 'header.js')) ? this._clean(text) : extractCode(text); }

  /** Xin model sửa code: model trả patch JSON (áp đúng chỗ) hoặc viết lại cả file.
      Patch lệch nguyên văn → giữ NGUYÊN code và hỏi lại ngay trong cùng lượt (tối đa `attempts` lượt).
      Lý do sống còn: trước đây khối JSON rơi vào nhánh "viết lại cả file" và bị ghi thẳng vào
      project.js — validate vòng kế báo lỗi cú pháp, đốt một lượt sửa trên code đã hỏng.
      Trả { patched, text }; text = null khi model chỉ trả patch mà patch nào cũng lệch (giữ code cũ). */
  async _askRepair(id, messages, body, label, attempts = 2, { patchOnly = false, targetFnName = null, llmOptions = {}, allowEmptyPatches = true } = {}) {
    let lastUsage = null;
    let lastReason = '';
    for (let a = 0; a < attempts; a++) {
      const r = await this._llm(id, label, messages, undefined, undefined, llmOptions); messages.push({ role: 'assistant', content: r.text });
      lastUsage = r.usage || null;
      const patched = body == null ? null : applyPatches(body, r.text, targetFnName);
      if (patched != null) {
        if (looksLikeCode(patched) && (!hasSceneDefinition(body) || hasSceneDefinition(patched))) return { patched, text: r.text, usage: r.usage || null };
        lastReason = 'Bản sửa của model làm sai cú pháp JavaScript hoặc mất cấu trúc SCENES.';
        this.log(id, 'Patch làm code sai cú pháp hoặc mất SCENES — giữ bản hiện tại');
        messages.push({role:'user',content:'Patch vừa rồi làm code sai cú pháp hoặc xóa SCENES. Trả patch khác khớp nguyên văn code ban đầu; giữ mảng SCENES và toàn bộ cảnh.'});
        continue;
      }
      /* "Xem kỹ rồi, không có gì để sửa" chỉ hợp lệ khi chạy kiểm tra tự động; khi người dùng yêu cầu sửa,
         không cho phép kết thúc sớm bằng {"patches":[]} mà yêu cầu model trả hàm cảnh có thay đổi thật. */
      try {
        const j = extractJson(r.text);
        if (j && Array.isArray(j.patches) && !j.patches.length) {
          if (allowEmptyPatches) {
            this.log(id, 'Model trả {"patches":[]} — coi như không có gì để sửa, giữ bản hiện tại');
            return { patched: null, text: null, usage: r.usage || null, reason: 'Model trả về {"patches":[]} (không có thay đổi).' };
          }
          lastReason = 'Model trả về {"patches":[]} dù người dùng yêu cầu chỉnh sửa.';
          this.log(id, 'Model trả {"patches":[]} cho yêu cầu sửa của người dùng — yêu cầu model viết lại hàm cảnh có thay đổi thật');
          const sceneHint = Array.isArray(targetFnName) && targetFnName.length ? targetFnName[0] : (typeof targetFnName === 'string' && targetFnName ? targetFnName : 'sN');
          messages.push({ role: 'user', content: patchOnly
            ? `Không được trả {"patches":[]} cho yêu cầu của người dùng. Hãy thực hiện thay đổi rõ ràng theo mô tả và trả MỘT khối \`\`\`js chứa trọn vẹn \`function ${sceneHint}(t) { ... }\` đã chỉnh sửa (kèm \`function setup${sceneHint.replace(/^s/, '')}(V) { ... }\` nếu thêm SVG/ảnh/UI mới).`
            : 'Không được trả {"patches":[]} cho yêu cầu của người dùng. Hãy thực hiện chỉnh sửa rõ ràng và trả code hoàn chỉnh hoặc {"patches":[...]} có thay đổi thật.' });
          continue;
        }
      } catch { /* không phải json */ }
      if (body != null && hasPatchBlock(r.text)) {
        lastReason = explainPatchFailure(body, r.text, targetFnName);
        this.log(id, 'Patch không khớp nguyên văn — giữ nguyên code, yêu cầu model trả lời lại');
        const sceneHint = Array.isArray(targetFnName) && targetFnName.length ? targetFnName[0] : (typeof targetFnName === 'string' && targetFnName ? targetFnName : 'sN');
        messages.push({ role: 'user', content: 'Patch không khớp: "find" phải là đoạn NGUYÊN VĂN và chỉ xuất hiện MỘT lần trong code hiện tại. Để chắc chắn khớp 100%, hãy trả trực tiếp một khối ```js chỉ chứa trọn hàm `function ' + sceneHint + '(t) { ... }` (và `function setup' + sceneHint.replace(/^s/, '') + '(V) { ... }` nếu cần), không kèm SCENES hay cảnh khác.' });
        continue;
      }
      const candidate = this._cleanFor(id, r.text);
      if (patchOnly || !looksLikeCode(candidate) || (hasSceneDefinition(body) && !hasSceneDefinition(candidate))) {
        lastReason = explainPatchFailure(body, r.text, targetFnName);
        this.log(id, 'Câu trả lời không phải code (parse JS thất bại) — giữ nguyên project, yêu cầu model trả lời lại');
        const sceneHint = Array.isArray(targetFnName) && targetFnName.length ? targetFnName[0] : (typeof targetFnName === 'string' && targetFnName ? targetFnName : 'sN');
        messages.push({ role: 'user', content: 'Câu trước không có code nào parse được. Trả lời BẰNG CODE, không mô tả, không hỏi lại: ' + (patchOnly
          ? `một khối \`\`\`js chỉ chứa trọn hàm \`function ${sceneHint}(t) { ... }\` (kèm \`function setup${sceneHint.replace(/^s/, '')}(V) { ... }\` nếu thêm SVG/ảnh), HOẶC khối \`\`\`json {"patches":[{"find":"…","replace":"…"}]}\`\`\`. KHÔNG in lại toàn bộ file.`
          : 'một khối ```js chứa TOÀN BỘ phần code đã sửa (không kèm header), hoặc json {"patches":[{"find":"…","replace":"…"}]}.') });
        continue;
      }
      return { patched: null, text: r.text, usage: r.usage || null };
    }
    return { patched: null, text: null, usage: lastUsage, reason: lastReason };
  }

  /* ---------------- 4. sinh code ---------------- */
  async stageAudioPlan(id, { instruction = '' } = {}) {
    const dir = this.dir(id), sb = readJson(path.join(dir, 'storyboard.json'));
    if (sb.creative?.planningVersion !== 4) return null;
    const localFonts = availableFonts(this.cfg);
    if (!localFonts.includes(sb.font)) {
      this.log(id, `Font ${sb.font} chưa cài; dùng ${localFonts[0]} đã có trên máy trước codegen`);
      sb.font = localFonts[0]; writeJson(path.join(dir, 'storyboard.json'), sb);
    }
    const tl = readJson(path.join(dir, 'timeline.json')), mNow = this.meta(id), customBgm = mNow.customBgm || null, customVo = mNow.customVo || null, effectiveScriptGenre = mNow.scriptGenre || sb.creative?.scriptGenre || '', effectiveVisualPres = mNow.visualPresentation || sb.creative?.visualPresentation || '', effectiveSfxMode = normalizeSfxMode(mNow.sfxMode), key = audioPlanKey(sb, tl, mNow.brief, customBgm, customVo, { scriptGenre: effectiveScriptGenre, visualPresentation: effectiveVisualPres, sfxMode: effectiveSfxMode }), file = path.join(dir, 'audio-plan.json');
    let saved = fs.existsSync(file) ? readJson(file) : null;
    // Cache the authored JSON, compile again: never trust stale resolved times or hand-edited recipes.
    if (!saved || saved.key !== key || instruction) {
      this.stage(id, 'audio_plan', 'start', 'Đang thiết kế nhạc nền và hiệu ứng âm thanh…');
      if (instruction) {
        const r = await this._llm(id, 'audio_plan', [{ role: 'system', content: AUDIO_PLAN_SYSTEM }, { role: 'user', content: JSON.stringify({
          brief: mNow.brief, creative: sb.creative, narrative: sb.narrative, scenes: sb.scenes.map(s => ({ name: s.name, visual: s.visual })),
          sfxMode: effectiveSfxMode, visualPresentation: effectiveVisualPres,
          timeline: { duration: tl.duration, bpm: tl.bpm, events: tl.events,
            shots: tl.shots?.map(s => ({ id: s.id, start: s.start, dur: s.dur, visibleEvent: s.visibleEvent, eventIds: s.eventIds })),
            vo: tl.vo.map(v => ({ t: v.t, d: v.d })) },
          instruction, current: saved?.authored || generateThemeAudioPlan({ brief: mNow.brief, creative: sb.creative, scenes: sb.scenes, customBgm, customVo, scriptGenre: effectiveScriptGenre, styleGuides: sb.style_guides, visualPresentation: effectiveVisualPres, sfxMode: effectiveSfxMode }, tl),
        }) }]);
        saved = { key, authored: extractJson(r.text, { finishReason: r.finish }), source: 'edited' };
      } else {
        const authored = generateThemeAudioPlan({ brief: mNow.brief, creative: sb.creative, scenes: sb.scenes, customBgm, customVo, scriptGenre: effectiveScriptGenre, styleGuides: sb.style_guides, visualPresentation: effectiveVisualPres, sfxMode: effectiveSfxMode }, tl);
        saved = { key, authored, source: 'generated', authoredHash: createHash('sha256').update(JSON.stringify(authored)).digest('hex') };
      }
    }
    let resolved;
    try { resolved = compileAudioPlan(saved.authored, tl); }
    catch (e) {
      const repaired = await this._llm(id, 'audio_plan', [{ role: 'system', content: AUDIO_PLAN_SYSTEM }, { role: 'user', content: JSON.stringify({
        task: 'Một lượt sửa schema cuối: sửa đúng lỗi kiểm tra, giữ ý đồ và các nốt/cue khác. Trả toàn bộ audio plan JSON. space là wet gain từ 0 đến 0.5, không phải số giây reverb.',
        error: e.message, current: saved.authored, duration: tl.duration, events: tl.events,
      }) }]);
      saved.authored = extractJson(repaired.text, { finishReason: repaired.finish }); resolved = compileAudioPlan(saved.authored, tl);
    }
    tl.audioPlan = resolved;
    writeJson(file, { ...saved, resolved }); writeJson(path.join(dir, 'timeline.json'), tl);
    fs.writeFileSync(path.join(dir, 'header.js'), makeHeader({ title: sb.title, hud: sb.hud, font: sb.font, tl, format: this.meta(id).format, motion: sb.motion, creative: sb.creative, finish: sb.finish || null, renderPlans: sb.scenes.map(s => s.render_plan), captions: mNow.captions, captionStyle: this._effectiveCaptionStyle(mNow, sb) }));
    this.saveMeta(id, { audioPlan: { key, events: resolved.events.length, sections: resolved.sections.length }, audioReview: null });
    this.stage(id, 'audio_plan', 'done', `${resolved.sections.length} phần nhạc · ${resolved.events.length} hiệu ứng âm thanh`);
    return resolved;
  }

  /** Update shared/uploaded BGM selection on a project and recompile its audio bed immediately when timeline exists. */
  async applyCustomBgm(id, nextBgm = null) {
    const dir = this.dir(id);
    const before = this.meta(id);
    const normalized = nextBgm && nextBgm.mode && nextBgm.mode !== 'auto' ? nextBgm : null;
    this.saveMeta(id, { customBgm: normalized });

    if (before.mode === 'reel' && fs.existsSync(path.join(dir, 'reel-plan.json'))) {
      const plan = readJson(path.join(dir, 'reel-plan.json'));
      const assets = readVisualAssets(dir, { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe }).assets;
      const customScenes = (plan.blocks || []).map((b, idx) => b.customCode || buildProceduralSceneCode(b, idx));
      const musicRhythm = this._resolveMusicRhythm(id, Number(before.duration) || 15);
      const compiled = compileReelPlan(plan, {
        format: before.format || 'youtube',
        fps: 30,
        assets,
        title: before.title || plan.brand?.name || 'Showreel',
        customScenes,
        customBgm: normalized,
        musicRhythm,
      });
      const validation = before.validation?.ok
        ? { ...before.validation, at: new Date().toISOString() }
        : before.validation || null;
      this._persistReelArtifacts(id, plan, compiled, { label: 'custom bgm', validation });
      if (before.validation?.ok) {
        this.saveMeta(id, { validation: { ...before.validation, editFingerprint: editValidationFingerprint(dir, before.format), at: new Date().toISOString() } });
      }
      return { customBgm: normalized, rebuiltAudio: true };
    }

    if (fs.existsSync(path.join(dir, 'storyboard.json')) && fs.existsSync(path.join(dir, 'timeline.json'))) {
      const sb = readJson(path.join(dir, 'storyboard.json'));
      const tl = readJson(path.join(dir, 'timeline.json'));
      const projectedRhythm = this._resolveMusicRhythm(id, tl.duration);
      const rhythmFile = path.join(dir, 'music-rhythm.json');
      if (projectedRhythm && projectedRhythm.bpm > 0) {
        tl.bpm = Math.round(projectedRhythm.bpm);
        tl.bar = +(240 / tl.bpm).toFixed(4);
        tl.rhythm = rhythmSummaryOf(projectedRhythm);
        writeJson(rhythmFile, projectedRhythm);
      } else {
        delete tl.rhythm;
        if (Number.isFinite(+sb?.bpm) && +sb.bpm >= 40 && +sb.bpm <= 240) {
          tl.bpm = Math.round(+sb.bpm);
          tl.bar = +(240 / tl.bpm).toFixed(4);
        }
        if (fs.existsSync(rhythmFile)) {
          try { fs.unlinkSync(rhythmFile); } catch {}
        }
      }
      writeJson(path.join(dir, 'timeline.json'), tl);
      await this.stageAudioPlan(id);
      const bodyPath = path.join(dir, 'body.js');
      if (fs.existsSync(bodyPath)) {
        const beforeVal = before.validation;
        this._writeProject(id, fs.readFileSync(bodyPath, 'utf8'), 'custom bgm');
        if (beforeVal?.ok) {
          this.saveMeta(id, { validation: { ...beforeVal, editFingerprint: editValidationFingerprint(dir, before.format), at: new Date().toISOString() } });
        }
      }
      return { customBgm: normalized, rebuiltAudio: true };
    }

    return { customBgm: normalized, rebuiltAudio: false };
  }

  /** Update SFX density mode ('auto' | 'minimal' | 'off') and recompile audio immediately when timeline exists. */
  async applySfxMode(id, nextMode = 'auto') {
    const dir = this.dir(id);
    const before = this.meta(id);
    const normalized = normalizeSfxMode(nextMode);
    this.saveMeta(id, { sfxMode: normalized === 'auto' ? null : normalized });
    if (fs.existsSync(path.join(dir, 'storyboard.json')) && fs.existsSync(path.join(dir, 'timeline.json'))) {
      await this.stageAudioPlan(id);
      const bodyPath = path.join(dir, 'body.js');
      if (fs.existsSync(bodyPath)) {
        const beforeVal = before.validation;
        this._writeProject(id, fs.readFileSync(bodyPath, 'utf8'), 'sfx mode');
        if (beforeVal?.ok) {
          this.saveMeta(id, { validation: { ...beforeVal, editFingerprint: editValidationFingerprint(dir, before.format), at: new Date().toISOString() } });
        }
      }
      return { sfxMode: normalized, rebuiltAudio: true };
    }
    return { sfxMode: normalized, rebuiltAudio: false };
  }

  _effectiveCaptionStyle(m, sb = null) {
    return resolveDefaultCaptionStyle({
      captionStyle: m?.captionStyle,
      captions: m?.captions,
      scriptGenre: m?.scriptGenre || sb?.creative?.scriptGenre,
      format: m?.format,
    });
  }

  /** Toggle bottom runtime captions or switch caption style (PROJECT.captions) and rebuild header/project immediately when built. */
  applyCaptions(id, input = true) {
    const dir = this.dir(id);
    const before = this.meta(id);
    let nextCaptions;
    let nextStyle;
    if (typeof input === 'boolean') {
      nextCaptions = input;
      nextStyle = input ? (before.captionStyle && before.captionStyle !== 'off' ? before.captionStyle : '') : 'off';
    } else if (input && typeof input === 'object') {
      const rawStyle = input.captionStyle;
      if (rawStyle === 'off' || input.captions === false) {
        nextCaptions = false;
        nextStyle = 'off';
      } else {
        nextCaptions = true;
        if (rawStyle === '' || String(rawStyle || '').trim().toLowerCase() === 'auto') nextStyle = '';
        else nextStyle = normalizeCaptionStyle(rawStyle ?? (before.captionStyle === 'off' ? '' : before.captionStyle), '');
      }
    } else {
      nextCaptions = Boolean(input);
      nextStyle = nextCaptions ? '' : 'off';
    }
    this.saveMeta(id, { captions: nextCaptions, captionStyle: nextStyle });

    if (fs.existsSync(path.join(dir, 'storyboard.json')) && fs.existsSync(path.join(dir, 'timeline.json'))) {
      const sb = readJson(path.join(dir, 'storyboard.json'));
      const tl = readJson(path.join(dir, 'timeline.json'));
      const effectiveStyle = this._effectiveCaptionStyle({ ...before, captions: nextCaptions, captionStyle: nextStyle }, sb);
      const header = makeHeader({
        title: sb.title,
        hud: sb.hud,
        font: sb.font,
        tl,
        format: before.format || 'youtube',
        motion: sb.motion,
        creative: sb.creative,
        finish: sb.finish || null,
        renderPlans: (sb.scenes || []).map(s => s.render_plan),
        captions: nextCaptions,
        captionStyle: effectiveStyle,
      });
      fs.writeFileSync(path.join(dir, 'header.js'), header);
      const bodyPath = path.join(dir, 'body.js');
      if (fs.existsSync(bodyPath)) {
        const beforeVal = before.validation;
        this._writeProject(id, fs.readFileSync(bodyPath, 'utf8'), 'captions toggle');
        if (beforeVal?.ok) {
          this.saveMeta(id, { validation: { ...beforeVal, editFingerprint: editValidationFingerprint(dir, before.format), at: new Date().toISOString() } });
        }
      }
      return { captions: nextCaptions, captionStyle: nextStyle, effectiveStyle, rebuiltHeader: true };
    }

    return { captions: nextCaptions, captionStyle: nextStyle, rebuiltHeader: false };
  }

  async applyVoiceSpeed(id, speed = 0) {
    const dir = this.dir(id);
    const before = this.meta(id);
    const numSpeed = Number(speed);
    const nextSpeed = Number.isFinite(numSpeed) && numSpeed > 0
      ? Math.min(1.3, Math.max(0.85, +numSpeed.toFixed(2)))
      : 0;
    let nextTts = before.tts ? { ...before.tts } : null;
    if (nextSpeed > 0) {
      nextTts = { ...(nextTts || { provider: 'vieneu' }), speed: nextSpeed };
    } else if (nextTts && 'speed' in nextTts) {
      delete nextTts.speed;
      if (!Object.keys(nextTts).length) nextTts = null;
    }
    this.saveMeta(id, { tts: nextTts, speechTempo: null });

    if (!before.customVo && !before.noTts && fs.existsSync(path.join(dir, 'storyboard.json'))) {
      const beforeVal = before.validation;
      await this.stageVoice(id);
      await this.stageAnalyze(id);
      const { tl } = this.stageTimeline(id);
      await this.stageAudioPlan(id);
      const bodyPath = path.join(dir, 'body.js');
      if (fs.existsSync(bodyPath)) {
        this._writeProject(id, fs.readFileSync(bodyPath, 'utf8'), 'voice speed');
        if (beforeVal?.ok) {
          this.saveMeta(id, { validation: { ...beforeVal, editFingerprint: editValidationFingerprint(dir, before.format), at: new Date().toISOString() } });
        }
      }
      this.log(id, `Đã cập nhật tốc độ đọc (${nextSpeed > 0 ? `${nextSpeed}×` : 'Tự động'}) → ${Number(tl.duration).toFixed(1)}s.`);
      return { speed: nextSpeed, duration: tl.duration, rebuiltVoice: true };
    }

    return { speed: nextSpeed, rebuiltVoice: false };
  }

  _audioReviewFingerprint(id, tl) {
    const dir = this.dir(id);
    const hash = createHash('sha256').update(JSON.stringify({
      dur: tl?.duration ?? null,
      audioPlan: tl?.audioPlan ?? null,
      vo: tl?.vo ?? [],
    }));
    const apPath = path.join(dir, 'audio-plan.json');
    if (fs.existsSync(apPath)) hash.update('ap:').update(fs.readFileSync(apPath));
    const voWav = path.join(dir, 'vo.wav');
    if (fs.existsSync(voWav)) {
      const st = fs.statSync(voWav);
      hash.update(`vo.wav:${st.size}:${Math.round(st.mtimeMs)};`);
    }
    const voDir = path.join(dir, 'vo');
    if (fs.existsSync(voDir)) {
      const files = fs.readdirSync(voDir).filter(f => f.endsWith('.wav')).sort();
      for (const f of files) {
        const st = fs.statSync(path.join(voDir, f));
        hash.update(`${f}:${st.size}:${Math.round(st.mtimeMs)};`);
      }
    }
    return hash.digest('hex');
  }

  async stageAudioReview(id, { browser = null, signal = null, expectedVersion = null } = {}) {
    const isStale = () => Boolean(
      signal?.aborted || this._removed?.has(id) || !fs.existsSync(this.metaPath(id))
      || (expectedVersion != null && (this.meta(id).versions || 0) !== expectedVersion),
    );
    if (isStale()) return null;
    const dir = this.dir(id), tl = readJson(path.join(dir, 'timeline.json'));
    if (!tl.audioPlan || !this.meta(id).validation?.ok) return null;
    try {
      let fp = this._audioReviewFingerprint(id, tl);
      const stemsDir = path.join(dir, 'audio-stems');
      const reviewPath = path.join(stemsDir, 'review.json');
      if (fs.existsSync(reviewPath)) {
        try {
          const cached = readJson(reviewPath);
          const stemsReady = ['mix', 'vo', 'music', 'sfx'].every(s => {
            const sf = path.join(stemsDir, `${s}.wav`);
            return fs.existsSync(sf) && fs.statSync(sf).size > 44;
          });
          if (cached?.audioFingerprint === fp && stemsReady) {
            if (isStale()) return null;
            this.saveMeta(id, { audioReview: { ...cached, version: this.meta(id).versions || 0 } });
            return cached;
          }
        } catch { /* ignore stale cache */ }
      }
      let review = await renderAudioStems(this.cfg, id, { base: this.base, tl, browser, signal });
      if (isStale()) return null;
      const file = path.join(dir, 'audio-plan.json'), saved = fs.existsSync(file) ? readJson(file) : null;
      const generatedUnchanged = saved?.source === 'generated' && saved.authoredHash === createHash('sha256').update(JSON.stringify(saved.authored)).digest('hex');
      if (generatedUnchanged && !saved.mixCalibration) {
        const correction = recommendAudioMix(review, saved.authored);
        if (correction) {
          const previous = { plan: fs.readFileSync(file), timeline: fs.readFileSync(path.join(dir, 'timeline.json')),
            header: fs.readFileSync(path.join(dir, 'header.js')), project: fs.readFileSync(path.join(dir, 'project.js')) };
          try {
            if (isStale()) return null;
            saved.authored.mix = { ...saved.authored.mix, musicDb: correction.musicDb, sfxDb: correction.sfxDb };
            saved.resolved = compileAudioPlan(saved.authored, tl);
            saved.mixCalibration = correction;
            saved.authoredHash = createHash('sha256').update(JSON.stringify(saved.authored)).digest('hex');
            tl.audioPlan = saved.resolved;
            writeJson(file, saved); writeJson(path.join(dir, 'timeline.json'), tl);
            const sb = readJson(path.join(dir, 'storyboard.json'));
            const mCal = this.meta(id);
            const header = makeHeader({ title: sb.title, hud: sb.hud, font: sb.font, tl, format: mCal.format,
              motion: sb.motion, creative: sb.creative, finish: sb.finish || null, renderPlans: sb.scenes.map(s => s.render_plan), captions: mCal.captions, captionStyle: this._effectiveCaptionStyle(mCal, sb) });
            fs.writeFileSync(path.join(dir, 'header.js'), header);
            fs.writeFileSync(path.join(dir, 'project.js'), header + '\n' + fs.readFileSync(path.join(dir, 'body.js'), 'utf8') + '\n');
            review = await renderAudioStems(this.cfg, id, { base: this.base, tl, browser, signal });
            if (isStale()) return null;
            fp = this._audioReviewFingerprint(id, tl);
            this.log(id, `Tự cân âm: BGM ${correction.musicDb.toFixed(1)} dB, SFX ${correction.sfxDb.toFixed(1)} dB theo stem đo thật`);
          } catch (e) {
            if (!isStale()) {
              fs.writeFileSync(file, previous.plan); fs.writeFileSync(path.join(dir, 'timeline.json'), previous.timeline);
              fs.writeFileSync(path.join(dir, 'header.js'), previous.header); fs.writeFileSync(path.join(dir, 'project.js'), previous.project);
            }
            this.log(id, `Giữ bản âm thanh trước khi cân tự động: ${e.message}`);
          }
        }
      }
      if (isStale()) return null;
      const limitedCues = (review.cues || []).filter(c => c.speechOverlap && Number.isFinite(c.sfxToVoiceMarginDb) && c.sfxToVoiceMarginDb > 14);
      const finalPeak = review.stems?.mix?.metrics?.peak ?? 0;
      const finalSfxDb = saved?.authored?.mix?.sfxDb ?? -5;
      if (limitedCues.length && (finalPeak >= .96 || finalSfxDb >= 0)) {
        review.warnings = [...new Set([...(review.warnings || []),
          `Không thể tăng thêm SFX cho ${limitedCues.map(c => c.groupId).join(', ')} vì đã chạm giới hạn đỉnh an toàn hoặc mix.sfxDb=0 dB`])];
      }
      review.audioFingerprint = fp;
      try { fs.writeFileSync(reviewPath, JSON.stringify(review, null, 2)); } catch {}
      this.saveMeta(id, { audioReview: { ...review, version: this.meta(id).versions || 0 } }); return review;
    } catch (e) {
      if (isStale() || e?.name === 'AbortError' || e?.code === 'JOB_CANCELLED') return null;
      this.saveMeta(id, { audioReview: { status: 'unreviewed', error: e.message } }); return null;
    }
  }

  async stageCode(id) {
    this.cancelBackgroundReview(id);
    if (this.meta(id).awaiting?.reason === 'story_approval') this.saveMeta(id, { awaiting: null });
    const initialMeta = this.meta(id);
    if (initialMeta.sceneManifestV1 && initialMeta.editorProtectedFields?.length && initialMeta.sceneManifestInputHash) {
      const dir = this.dir(id), storyboard = readJson(path.join(dir, 'storyboard.json')), timeline = readJson(path.join(dir, 'timeline.json'));
      const currentInputHash = createHash('sha256').update(JSON.stringify({ storyboard, timeline })).digest('hex');
      if (initialMeta.sceneManifestInputHash !== currentInputHash) {
        const message = 'Storyboard hoặc timeline đã đổi trong khi còn thuộc tính được bảo vệ bởi sửa tay.';
        this.saveMeta(id, { sceneManifestStatus: 'blocked_manual_conflict', sceneManifestIssues: [{ code: 'manual_fields_protected', message }] });
        throw Object.assign(new Error('Video còn thuộc tính sửa tay được bảo vệ. AI không được ghi đè chúng. Hãy bỏ bảo vệ field cần thay đổi rồi chạy tiếp.'), { status: 409, code: 'MANUAL_EDIT_CONFLICT' });
      }
    }
    await this.stageTimingReview(id);
    await this.stageAudioPlan(id);
    const sk = PHASE_SKILLS.code; if (sk?.length) this._emit({ id, type: 'skill', phase: 'code', skills: sk });
    const dir = this.dir(id), m = this.meta(id), sb = readJson(path.join(dir, 'storyboard.json')), tl = readJson(path.join(dir, 'timeline.json')), header = fs.readFileSync(path.join(dir, 'header.js'), 'utf8');
    if (m.sceneManifestV1 === true) {
      this.stage(id, 'code', 'start', `Đang chuẩn bị cấu trúc ${sb.scenes.length} phân cảnh…`);
      const inputHash = createHash('sha256').update(JSON.stringify({ storyboard: sb, timeline: tl })).digest('hex');
      const manifestPath = path.join(dir, 'scene-manifest.json'); let manifest = null;
      if (m.sceneManifestInputHash === inputHash && fs.existsSync(manifestPath)) {
        try { manifest = readJson(manifestPath); this.log(id, 'Dùng lại scene manifest đã sinh cho cùng storyboard/timeline; bỏ qua lượt gọi model trùng.'); } catch { manifest = null; }
      }
      const visualImages = readVisualAssets(dir).assets.filter(asset => asset.kind === 'image' && ['.png','.jpg','.jpeg'].includes(path.extname(asset.file).toLowerCase())
        && fs.statSync(path.resolve(dir, asset.file)).size <= 1024 * 1024);
      if (!manifest) {
        const prompt = sceneManifestPrompt({ storyboard: sb, timeline: tl, assets: visualImages });
        const r = await this._llm(id, 'code', [{ role: 'system', content: 'You produce valid JSON data only. Never output executable code.' }, { role: 'user', content: prompt }], undefined, undefined,
          { contextMode: 'scene-manifest-v1', sceneIndexes: sb.scenes.map((_, i) => i) });
        try { manifest = extractJson(r.text, { finishReason: r.finish }); }
        catch (error) { throw new Error(`Scene manifest JSON không hợp lệ: ${error.message}`); }
        this.saveMeta(id, { sceneManifestInputHash: inputHash, sceneManifestStatus: 'generated' });
      }
      const priorManifestPath = path.join(dir, 'scene-manifest.json');
      if (fs.existsSync(priorManifestPath)) {
        try { const prior = readJson(priorManifestPath); if (prior.editorAudioSettings) manifest.editorAudioSettings = prior.editorAudioSettings; } catch {}
      }
      const imageRegistry = new Map(), uploaded = editorAssets(dir);
      for (const scene of manifest.scenes || []) for (const element of scene.elements || []) if (element.type === 'image') {
        const currentAsset = [...(manifest.assets || []), ...uploaded].find(asset => asset.id === element.props?.assetId && verifyEditorAsset(dir, asset));
        if (currentAsset) { imageRegistry.set(currentAsset.id, currentAsset); continue; }
        const source = visualImages.find(asset => asset.id === element.props?.assetId);
        if (!source) throw Object.assign(new Error(`Manifest gọi asset không có trong thư viện cục bộ: ${String(element.props?.assetId || '')}`), { code: 'INVALID_ASSET' });
        const sourcePath = fs.realpathSync(path.resolve(dir, source.file)), root = fs.realpathSync(dir);
        if (!sourcePath.startsWith(root + path.sep)) throw Object.assign(new Error('Visual asset nằm ngoài project.'), { code: 'INVALID_ASSET' });
        const normalized = ingestEditorImage({ dir, bytes: fs.readFileSync(sourcePath), ffmpeg: this.cfg.ffmpeg || 'ffmpeg' });
        element.props.assetId = normalized.id; imageRegistry.set(normalized.id, normalized);
      }
      manifest.assets = [...imageRegistry.values()];
      const protectedResult = applyManualProtections(manifest, m.editorProtectedFields || []);
      if (protectedResult.conflicts.length) {
        this.saveMeta(id, { sceneManifestStatus: 'blocked_manual_conflict', sceneManifestIssues: protectedResult.conflicts });
        throw Object.assign(new Error('Một số lớp đã sửa tay không còn trong manifest mới. Bản video trước vẫn được giữ nguyên.'), { status: 409, code: 'MANUAL_EDIT_CONFLICT' });
      }
      manifest = protectedResult.manifest;
      const checked = validateSceneManifest(manifest, { storyboard: sb, timeline: tl, assets: [...(sb.visualAssets || []), ...(manifest.assets || [])], capabilities: ['canvas2d', 'image'] });
      if (!checked.ok) {
        this.saveMeta(id, { sceneManifestStatus: 'blocked_validation', sceneManifestIssues: checked.issues });
        throw new Error(`Scene manifest bị chặn trước render: ${checked.issues.map(issue => `${issue.sceneId}.${issue.field}: ${issue.code}`).join('; ')}`);
      }
      const compiled = compileSceneManifest(manifest, { runtimeCapabilities: ['canvas2d', 'image'], assets: manifest.assets || [] });
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      fs.writeFileSync(path.join(dir, 'editor-audio.json'), JSON.stringify(manifest.editorAudioSettings || { music: 1, sfx: 1, vo: 1 }));
      this._writeProject(id, compiled.projectSource, 'scene-manifest-v1');
      this.saveMeta(id, { status: 'code', codeChunks: 1, sceneManifestStatus: 'compiled', sceneManifestHash: compiled.manifestHash,
        sceneSourceMap: compiled.sourceMap, sceneManifestCompiledAt: new Date().toISOString() });
      this.stage(id, 'code', 'done', `${manifest.scenes.length} cảnh biên dịch xác định từ manifest`);
      return compiled.projectSource;
    }
    if (m.userTemplateSnapshot?.id && m.userTemplateMode === 'strict') {
      const tplPath = path.join(dir, 'user-template.json');
      const slotsPath = path.join(dir, 'user-template-slots.json');
      const userTpl = fs.existsSync(tplPath)
        ? readJson(tplPath)
        : await this.userTemplates.get(m.userTemplateId || m.userTemplateSnapshot.id, { ownerId: m.ownerId, isAdmin: true });
      if (!userTpl) throw new Error(`Thiếu khuôn video ${m.userTemplateSnapshot.name || m.userTemplateSnapshot.id}`);
      const slotValues = fs.existsSync(slotsPath) ? readJson(slotsPath) : (m.userTemplateSlotValues || {});
      this.stage(id, 'code', 'start', `Đang biên dịch ${sb.scenes.length} cảnh từ khuôn "${userTpl.name}"…`);
      const compiled = compileUserTemplate({
        template: userTpl,
        sb,
        tl,
        slotValues,
        projectDir: dir,
      });
      const bkTplCode = this._readBrandKit(id);
      const finalTplCode = bkTplCode?.mascot?.enabled
        ? ensureBrandMascotInCode(compiled.code, bkTplCode, { mascotRelFile: bkTplCode._mascotRelFile || '' }).code
        : compiled.code;
      this._writeProject(id, finalTplCode, `user-template ${userTpl.id}`);
      this.saveMeta(id, {
        status: 'code',
        codeChunks: 0,
        userTemplateCompiledAt: new Date().toISOString(),
        userTemplateStats: compiled.stats,
      });
      this.stage(id, 'code', 'done', `Dựng ${sb.scenes.length} cảnh từ khuôn "${userTpl.name}" (${compiled.stats.replacedSlots} nội dung mới, co giãn ${compiled.stats.scaledScenes} cảnh)`);
      return finalTplCode;
    }
    if (m.templateSnapshot) {
      const template = getTemplate(m.templateSnapshot.id, m.templateSnapshot.version);
      if (!template || template.compiler !== m.templateSnapshot.compiler) throw new Error(`Thiếu renderer tương thích ${m.templateSnapshot.id}@${m.templateSnapshot.version}`);
      const body = compileTemplateScenes(sb, tl, template);
      this._writeProject(id, body, `template ${template.id}@${template.version}`);
      this.saveMeta(id, { status: 'code', codeChunks: 0, templateCompiledAt: new Date().toISOString() });
      this.stage(id, 'code', 'done', `Dựng ${sb.scenes.length} cảnh từ mẫu ${template.title}`);
      return body;
    }
    /* Kiến trúc Sub-agents song song có giới hạn đồng thời + checkpoint từng cụm cảnh:
       tránh bão request gây idle timeout hàng loạt, giữ lại cụm đã xong và phục hồi tuần tự cụm lỗi. */
    const maxScenes = Number(this.cfg.pipelineParallelScenes) || 2;
    const parallel = this.cfg.pipelineParallelCodegen !== false && maxScenes > 0;
    const latestAssets = readVisualAssets(dir).assets;
    if (sb && latestAssets.length) {
      const seenAssetIds = new Set((sb.visualAssets || []).map(a => a.id));
      sb.visualAssets = [...(sb.visualAssets || []), ...latestAssets.filter(a => !seenAssetIds.has(a.id))];
    }
    await ensureProjectSvglLogos(dir, { rootDir: this.cfg.root, brief: m.brief, sb, log: msg => this.log(id, msg) }).catch(() => null);
    const chunks = planChunks(sb, tl, {
      maxChars: parallel ? 16000 : (+this.cfg.router.codeChunkChars || 24000),
      maxScenes: parallel ? maxScenes : 0,
    });
    this.stage(id, 'code', 'start', 'Đang tạo hoạt họa và chuyển động các phân cảnh…');
    const chunkCacheKey = createHash('sha256').update(JSON.stringify({
      header,
      format: m.format,
      engines: m.engines || [],
      chunks: chunks.map(c => ({ index: c.index, scenes: c.scenes, names: c.names })),
      sbScenes: (sb?.scenes || []).map(s => ({
        name: s.name, dur: s.dur, visual: s.visual, render_plan: s.render_plan, shots: s.shots, lines: s.lines,
      })),
      tlScenes: (tl?.scenes || []).map(s => ({ index: s.index, start: s.start, dur: s.dur })),
    })).digest('hex');
    const chunkCachePath = path.join(dir, 'code-chunks-cache.json');
    const completedParts = new Array(chunks.length).fill(null);
    const chunkBuffers = chunks.map(() => '');
    let sharedKitCode = '';
    try {
      if (fs.existsSync(chunkCachePath)) {
        const cached = readJson(chunkCachePath);
        if (cached?.key === chunkCacheKey && cached?.parts && typeof cached.parts === 'object') {
          if (typeof cached.sharedKit === 'string' && cached.sharedKit.trim()) {
            sharedKitCode = sanitizeSharedKitCode(cached.sharedKit);
          }
          let reusedCount = 0;
          for (let i = 0; i < chunks.length; i++) {
            const val = cached.parts[String(i)];
            if (typeof val === 'string' && val.trim()) {
              const cachedFns = new Set(topLevelFunctions(val).filter(f => f.complete !== false).map(f => f.name));
              const hasAllAssigned = (chunks[i].names || []).every(nm => cachedFns.has(nm));
              if (!hasAllAssigned) continue;
              completedParts[i] = val;
              chunkBuffers[i] = val;
              reusedCount++;
            }
          }
          if (reusedCount > 0) {
            this.log(id, `Tái sử dụng ${reusedCount}/${chunks.length} cụm cảnh đã dựng trước đó.`);
          }
        }
      }
    } catch { /* ignore invalid chunk cache */ }
    const saveChunkCache = () => {
      try {
        const partsMap = {};
        for (let i = 0; i < completedParts.length; i++) {
          if (completedParts[i]) partsMap[String(i)] = completedParts[i];
        }
        fs.writeFileSync(chunkCachePath, JSON.stringify({
          key: chunkCacheKey,
          updatedAt: new Date().toISOString(),
          ...(sharedKitCode ? { sharedKit: sharedKitCode } : {}),
          parts: partsMap,
        }, null, 2));
      } catch { /* ignore disk cache write error */ }
    };
    const shouldBuildSharedKit = !sharedKitCode && (
      (parallel && chunks.length >= 6 && !isSelftest && this.cfg.pipelineSharedKit !== false)
      || this.cfg.pipelineSharedKit === true
    );
    if (shouldBuildSharedKit) {
      this.stage(id, 'code', 'progress', 'Đang dựng bộ nhân vật & helper dùng chung (Shared Kit)…');
      try {
        const allCaps = sb?.scenes?.length ? collectChunkCapabilities(sb) : null;
        const rKit = await this._llm(
          id,
          'code',
          [
            { role: 'system', content: scopedCodegenSystem(allCaps) },
            { role: 'user', content: sharedKitPrompt({ sb, tl, header, format: m.format, projectDir: dir }) },
          ],
          undefined,
          undefined,
          {
            maxTokens: 2400,
            callTimeoutMs: 30000,
            retries: 0,
            reasoningEffort: 'low',
            contextMode: 'shared-kit',
          },
        );
        const sanitized = sanitizeSharedKitCode(this._clean(rKit?.text || ''));
        if (sanitized) {
          sharedKitCode = sanitized;
          saveChunkCache();
          this.log(id, `Shared Kit sẵn sàng (${sharedKitCode.length} ký tự) — bắt đầu dựng song song ${chunks.length} cụm cảnh.`);
        } else {
          this.log(id, 'Shared Kit không hợp lệ cú pháp; bỏ qua và dựng trực tiếp từng cụm.');
        }
      } catch (err) {
        if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
        this.log(id, `Bỏ qua Shared Kit (${String(err?.message || err).slice(0, 120)}); tiếp tục dựng song song từng cụm.`);
      }
    }
    const sharedKitCtx = sharedKitCode ? buildSharedKitContext(sharedKitCode) : '';
    const lastValidSceneFns = new Map();
    const hadPriorProject = fs.existsSync(path.join(dir, 'project.js'));
    let wroteProgressiveFiles = false;
    let codegenSettled = false;
    let lastLiveEmitAt = 0, liveRevision = 0, lastLiveSig = '', lastLogoReadyCount = -1;
    const livePreviewIntervalMs = Number.isFinite(this.cfg?.liveCodePreviewIntervalMs)
      ? this.cfg.liveCodePreviewIntervalMs
      : 3000;
    const emitProgressiveCode = (force = false) => {
      const now = Date.now();
      if (!force) {
        if (livePreviewIntervalMs <= 0) return;
        if (now - lastLiveEmitAt < livePreviewIntervalMs) return;
      }
      const prog = buildProgressiveBody({ chunkBuffers, chunks, tl, sb, lastValidSceneFns, sharedKit: sharedKitCode });
      if (!prog || !prog.body) return;
      const mediaNormProgBody = Array.isArray(sb?.visualAssets) && sb.visualAssets.length
        ? normalizeMediaAssetPaths(prog.body, sb.visualAssets).code
        : prog.body;
      const normalizedProgBody = normalizeSceneSetupCode(mediaNormProgBody, { sb }).code;
      const sig = `${prog.readyScenes.join(',')}|${prog.codingScenes.join(',')}|${normalizedProgBody.length}`;
      if (sig === lastLiveSig) return;
      lastLiveEmitAt = now;
      lastLiveSig = sig;
      liveRevision++;
      const fullCode = header + '\n' + normalizedProgBody + '\n';
      if (!codegenSettled && !hadPriorProject) {
        try {
          fs.writeFileSync(path.join(dir, 'body.js'), normalizedProgBody);
          fs.writeFileSync(path.join(dir, 'project.js'), fullCode);
          wroteProgressiveFiles = true;
        } catch { /* ignore progressive disk write error */ }
      }
      if (force || prog.readyScenes.length !== lastLogoReadyCount) {
        lastLogoReadyCount = prog.readyScenes.length;
        ensureProjectSvglLogos(dir, { rootDir: this.cfg.root, brief: m.brief, sb, code: normalizedProgBody }).catch(() => null);
      }
      this._emit({
        id,
        type: 'code_live_preview',
        liveRevision,
        readyScenes: prog.readyScenes,
        codingScenes: prog.codingScenes,
        totalScenes: prog.totalScenes,
        activeSceneIndex: prog.activeSceneIndex,
        code: fullCode,
      });
    };
    if (completedParts.some(Boolean)) {
      emitProgressiveCode(true);
    }
    const runCodeChunk = async (c, prior, extraLlmOpts = {}) => {
      let contextMode = this.cfg.pipelineOptimization?.contextMode || 'legacy';
      const requestedContextMode = contextMode;
      let prompt;
      let codeMusicRhythm = tl.rhythm || null;
      try {
        const rPath = path.join(dir, 'music-rhythm.json');
        if (fs.existsSync(rPath)) codeMusicRhythm = readJson(rPath);
      } catch {}
      const promptOptions = {
        sb, tl, header, format: m.format, chunk: c, projectDir: dir,
        contract: c.index ? SHARED_CONTRACT : '',
        prior,
        musicRhythm: codeMusicRhythm,
      };
      try { prompt = codegenPrompt({ ...promptOptions, contextMode }); }
      catch (error) {
        if (contextMode !== 'compact-v1') throw error;
        this.log(id, parallel && chunks.length > 1
          ? `Compact context không bao phủ đủ dữ liệu; dùng prompt legacy cho cụm ${c.index + 1}.`
          : `Compact context không bao phủ đủ dữ liệu (${String(error.message).slice(0, 180)}); dùng prompt legacy cho cụm này trước khi gọi model.`);
        contextMode = 'legacy'; prompt = codegenPrompt({ ...promptOptions, contextMode });
      }
      const chunkCaps = sb?.scenes?.length ? collectChunkCapabilities(sb, c.scenes) : null;
      const messages = [{ role: 'system', content: scopedCodegenSystem(chunkCaps) }, { role: 'user', content: prompt }];
      chunkBuffers[c.index] = '';
      let r = await this._llm(id, 'code', messages, (_n, delta) => {
        if (delta) {
          chunkBuffers[c.index] += delta;
          emitProgressiveCode(false);
        }
      }, undefined, { contextMode, requestedContextMode, sceneIndexes: c.scenes, chunkIndex: c.index, ...extraLlmOpts });
      chunkBuffers[c.index] = r.text || '';
      emitProgressiveCode(true);
      r = await this._continueTruncatedCode(id, c, messages, r, {
        maxHops: 2,
        onChunkUpdate: (nextText) => {
          chunkBuffers[c.index] = nextText;
          emitProgressiveCode(true);
        },
      });
      let cleaned = this._clean(r.text);
      const completeFns = new Set(topLevelFunctions(cleaned).filter(f => f.complete !== false).map(f => f.name));
      let missingNames = (c.names || []).filter(name => !completeFns.has(name));
      if (missingNames.length > 0) {
        this.log(id, `Cụm ${c.index + 1} còn thiếu hàm cảnh (${missingNames.join(', ')}) — đang yêu cầu model viết bổ sung…`);
        this.stage(id, 'code', 'progress', `Bổ sung hàm cảnh còn thiếu (${missingNames.join(', ')})…`);
        try {
          const rescueMsgs = [
            ...messages,
            { role: 'assistant', content: r.text || '' },
            {
              role: 'user',
              content: `Phản hồi trên còn thiếu định nghĩa hoàn chỉnh cho: ${missingNames.join(', ')}. Hãy CHỈ viết đầy đủ các hàm bị thiếu (${missingNames.map(n => `function ${n}(t) { ... }`).join(', ')} và setupN(V) nếu có) trong MỘT khối \`\`\`js ... \`\`\` hợp lệ, không lặp lại các hàm đã có.`,
            },
          ];
          const rRescue = await this._llm(id, 'code', rescueMsgs, undefined, undefined, {
            retries: 0,
            reasoningEffort: 'low',
            contextMode,
            sceneIndexes: c.scenes,
            chunkIndex: c.index,
          });
          const rescued = this._clean(rRescue?.text || '');
          if (rescued) {
            cleaned = [cleaned, rescued].filter(Boolean).join('\n\n');
            chunkBuffers[c.index] = cleaned;
            emitProgressiveCode(true);
          }
        } catch (rescueErr) {
          if (this.cancelled(id) || rescueErr?.code === 'JOB_CANCELLED' || rescueErr?.name === 'AbortError') throw rescueErr;
          this.log(id, `Bổ sung hàm còn thiếu không thành công: ${rescueErr.message}`);
        }
        const afterFns = new Set(topLevelFunctions(cleaned).filter(f => f.complete !== false).map(f => f.name));
        missingNames = (c.names || []).filter(name => !afterFns.has(name));
      }
      if (missingNames.length > 0) {
        throw new Error(`Cụm cảnh ${c.index + 1} vẫn thiếu định nghĩa hàm ${missingNames.join(', ')}`);
      }
      completedParts[c.index] = cleaned;
      saveChunkCache();
      this.stage(
        id,
        'code',
        'progress',
        parallel && chunks.length > 1
          ? `Đã dựng xong cảnh ${c.names.join(', ')} (${c.index + 1}/${chunks.length})`
          : `Đang dựng cảnh ${c.names.join(', ')} (${c.index + 1}/${chunks.length})…`,
      );
      return cleaned;
    };
    const runChunkWithContext = async (c, isRecovery = false) => {
      if (completedParts[c.index]) return completedParts[c.index];
      const priorParts = completedParts.slice(0, c.index).filter(Boolean);
      const basePrior = isRecovery && c.index
        ? (priorParts.length ? chunkContext(priorParts) : parallelChunkContext(c, sb, tl))
        : (parallel ? (c.index ? parallelChunkContext(c, sb, tl) : '') : (c.index ? chunkContext(priorParts) : ''));
      const prior = sharedKitCtx
        ? (basePrior ? `${sharedKitCtx}\n\n${basePrior}` : sharedKitCtx)
        : basePrior;
      const codeEffort = String(this.cfg.router?.codeReasoningEffort || '').trim();
      const effortOpt = isRecovery
        ? { reasoningEffort: 'low' }
        : (codeEffort && codeEffort !== 'default' ? { reasoningEffort: codeEffort } : {});
      return runCodeChunk(c, prior, effortOpt);
    };
    let parts;
    let body;
    try {
      if (parallel && chunks.length > 1) {
        const pending = chunks.filter(c => !completedParts[c.index]);
        const concurrency = Math.min(
          Math.max(1, pending.length),
          Math.max(1, Number(this.cfg.pipelineParallelCodegenConcurrency) || 5),
        );
        const chunkErrors = new Map();
        let cursor = 0;
        const worker = async () => {
          while (cursor < pending.length) {
            if (this.cancelled(id)) {
              throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
            }
            const c = pending[cursor++];
            try {
              await runChunkWithContext(c, false);
            } catch (err) {
              if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
              chunkErrors.set(c.index, err);
            }
          }
        };
        if (pending.length) {
          await Promise.all(Array.from({ length: concurrency }, () => worker()));
        }
        if (chunkErrors.size > 0) {
          const failedChunks = chunks.filter(c => chunkErrors.has(c.index));
          this.log(id, `Còn ${failedChunks.length}/${chunks.length} cụm cảnh bị gián đoạn; thử dựng lại tuần tự từng cụm còn thiếu…`);
          for (const c of failedChunks) {
            if (this.cancelled(id)) {
              throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
            }
            chunkErrors.delete(c.index);
            try {
              await runChunkWithContext(c, true);
            } catch (err) {
              chunkErrors.set(c.index, err);
              throw err;
            }
          }
        }
        parts = chunks.map(c => completedParts[c.index]);
      } else {
        parts = [];
        for (const c of chunks) {
          parts.push(await runChunkWithContext(c, false));
        }
      }
      body = assembleChunks(parts, chunks, { tl, sharedKit: sharedKitCode });
      const bkCode = this._readBrandKit(id);
      if (bkCode?.mascot?.enabled) {
        const mascotRes = ensureBrandMascotInCode(body, bkCode, { mascotRelFile: bkCode._mascotRelFile || '' });
        body = mascotRes.code;
        if (mascotRes.injectedSetup || mascotRes.injectedScenes > 0) {
          this.log(id, `Đã gắn Brand Mascot "${bkCode.mascot.name || bkCode.name}" nhép miệng tự động (${mascotRes.injectedScenes} cảnh).`);
        }
      }
      await ensureProjectSvglLogos(dir, { rootDir: this.cfg.root, brief: m.brief, sb, code: body, log: msg => this.log(id, msg) }).catch(() => null);
      this._writeProject(id, body, 'generate');
      try { fs.rmSync(chunkCachePath, { force: true }); } catch {}
      codegenSettled = true;
    } catch (err) {
      codegenSettled = true;
      if (wroteProgressiveFiles && !hadPriorProject) {
        try { fs.rmSync(path.join(dir, 'body.js'), { force: true }); } catch {}
        try { fs.rmSync(path.join(dir, 'project.js'), { force: true }); } catch {}
      }
      if (!this.cancelled(id) && err?.code !== 'JOB_CANCELLED' && err?.name !== 'AbortError') {
        this.stage(id, 'code', 'error', err?.message || 'Lỗi dựng phân cảnh hoạt họa');
      }
      throw err;
    }
    this.saveMeta(id, { status: 'code', codeChunks: chunks.length, parallelCodegen: parallel && chunks.length > 1 });
    this.stage(id, 'code', 'done', `Đã tạo hoàn chỉnh ${tl?.scenes?.length || sb?.scenes?.length || chunks.length} phân cảnh hoạt họa`);
    return body;
  }

  /* ---------------- 5. kiểm tra + tự sửa ---------------- */
  /* P0 (12/10): MỌI lượt sửa dựng lại context từ body.js hiện tại, không nhận hội thoại của caller.
     Trước đó đường pipeline truyền thẳng mảng của stageCode vào đây, nên lượt repair thứ N mang theo
     prompt codegen của TỪNG CỤM + mọi bản code cũ: build thật 20261012-122209 đo 77.6k→92.5k token/lượt
     × 6 lượt = 430.9k token = 55 % lượng vào của cả build, và model phải sửa trên bối cảnh stale của
     chính nó. Đường agent (check_project) đã dựng context mới từ M2 — pipeline bị bỏ quên. */
  async stageValidate(id, { repairs = undefined, lawRound = false, fast = false, browser: sharedBrowser = null } = {}) {
    if (this.meta(id).awaiting?.reason === 'story_approval') this.saveMeta(id, { awaiting: null });
    let sceneCount = 0;
    try {
      const sbPath = path.join(this.dir(id), 'storyboard.json');
      if (fs.existsSync(sbPath)) sceneCount = readJson(sbPath)?.scenes?.length || 0;
    } catch {}
    const maxCallsForProject = isSelftest
      ? REPAIR_LIMITS.maxCalls
      : (sceneCount >= 10 ? 3 : 2);
    const requestedRepairs = repairs === undefined ? Math.max(MAX_REPAIRS, maxCallsForProject) : repairs;
    const repairCallLimit = Math.min(maxCallsForProject, Math.max(0, Number.isFinite(+requestedRepairs) ? Math.floor(+requestedRepairs) : 0));
    const repairEffort = String(this.cfg.router?.repairReasoningEffort || 'low').trim();
    const repairEffortOpt = repairEffort && repairEffort !== 'default' ? { reasoningEffort: repairEffort } : {};
    const cfgMaxRepair = Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? REPAIR_LIMITS.maxTokens : 64000));
    const repairMaxTokens = isSelftest ? REPAIR_LIMITS.maxTokens : Math.min(cfgMaxRepair, 64000);
    const repairMaxStreamBytes = isSelftest ? REPAIR_LIMITS.maxStreamBytes : Math.max(REPAIR_LIMITS.maxStreamBytes, repairMaxTokens * 4);
    let repairCallsUsed = 0;
    let repairUsageKnown = true;
    const repairAttempts = [];
    const runRepair = async (messages, body, scope, extraOptions = {}) => {
      const promptBytes = repairPromptBytes(messages);
      const sourceHash = createHash('sha256').update(body).digest('hex');
      const startedAt = Date.now();
      const audit = { runId: this._runIds.get(id) || null, call: repairCallsUsed + 1, scope,
        sceneIndexes: extraOptions.sceneIndexes || [], sourceHash, issueFingerprintBefore: null,
        promptBytes, outputTokenCap: repairMaxTokens, startedAt: new Date(startedAt).toISOString(), outcome: 'not_sent' };
      if (!repairUsageKnown) {
        audit.outcome = 'prior_usage_unknown'; audit.stopReason = 'usage_unknown'; audit.elapsedMs = 0; repairAttempts.push(audit);
        this.log(id, 'Dừng sửa tiếp: request trước không trả usage xác thực nên không cho phép thêm lượt tính phí.');
        return { patched: null, text: null, sourceHash, audit };
      }
      if (promptBytes > REPAIR_LIMITS.maxPromptBytes) {
        audit.outcome = 'prompt_too_large'; audit.stopReason = 'prompt_budget'; audit.elapsedMs = 0; repairAttempts.push(audit);
        this.log(id, `Bỏ lượt sửa: prompt ${promptBytes} byte vượt trần ${REPAIR_LIMITS.maxPromptBytes} byte; giữ nguyên project.`);
        return { patched: null, text: null, sourceHash, audit };
      }
      if (repairCallsUsed >= repairCallLimit) {
        audit.outcome = 'call_budget'; audit.stopReason = 'call_budget'; audit.elapsedMs = 0; repairAttempts.push(audit);
        return { patched: null, text: null, sourceHash, audit };
      }
      repairCallsUsed++;
      let fix;
      try {
        fix = await this._askRepair(id, messages, body, 'repair', 1, { patchOnly: true,
          targetFnName: extraOptions.allowedFunctions || null,
          llmOptions: { maxTokens: repairMaxTokens, maxStreamBytes: repairMaxStreamBytes,
            callTimeoutMs: this.cfg.router?.repairCallTimeoutMs || 150000,
            ...repairEffortOpt,
            retries: REPAIR_LIMITS.retries, ...extraOptions } });
      } catch (error) {
        audit.outcome = 'provider_error'; audit.errorCode = String(error?.code || error?.status || 'request_failed').slice(0, 40);
        audit.elapsedMs = Date.now() - startedAt; audit.stopReason = audit.errorCode;
        repairAttempts.push(audit); throw error;
      }
      audit.elapsedMs = Date.now() - startedAt;
      audit.outcome = fix.patched != null ? 'patch' : 'no_patch';
      audit.responseBytes = Buffer.byteLength(fix.text || '', 'utf8');
      const usageInput = Number(fix.usage?.prompt_tokens ?? fix.usage?.inputTokens);
      const usageOutput = Number(fix.usage?.completion_tokens ?? fix.usage?.outputTokens);
      const hasUsage = Number.isFinite(usageInput) && Number.isFinite(usageOutput) && usageInput >= 0 && usageOutput >= 0;
      audit.usage = hasUsage ? { inputTokens: usageInput, outputTokens: usageOutput } : null;
      repairUsageKnown = hasUsage;
      repairAttempts.push(audit);
      const currentHash = createHash('sha256').update(this.currentBody(id)).digest('hex');
      if (currentHash !== sourceHash) throw new Error('stale_source');
      return { ...fix, sourceHash, audit };
    };
    const repairCtx = (body, ask) => {
      const dirPath = this.dir(id), sbPath = path.join(dirPath, 'storyboard.json'), hp = path.join(dirPath, 'header.js');
      const sb = fs.existsSync(sbPath) ? readJson(sbPath) : null;
      const header = fs.existsSync(hp) ? fs.readFileSync(hp, 'utf8') : '';
      return buildGlobalRepairMessages({ body, ask, sb, header, hasAudioPlan: !!this.meta(id).audioPlan });
    };
    const checkCancel = () => {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
    };
    checkCancel();
    const ownBrowser = !sharedBrowser;
    const browser = sharedBrowser || await launchBrowser(this.cfg); let rep;
    const abortSig = this._abort.get(id)?.signal;
    const onAbortBrowser = () => { browser.close().catch(() => {}); };
    abortSig?.addEventListener('abort', onAbortBrowser, { once: true });
    const failures = [];
    let previousRepairErrors = null, previousRepairBody = null, previousRepairReport = null, previousTechnicalAudit = null;
    try {
      for (let a = 0; a <= repairCallLimit; a++) {
        checkCancel();
        this.stage(id, 'validate', 'start', a ? `Kiểm tra lại (lần ${a + 1})…` : 'Kiểm tra: cú pháp, vẽ thử từng cảnh, chạy thử nhạc…');
        const astCheck = lintSceneAst(this.currentBody(id), { format: this.meta(id).format });
        if (!astCheck.ok) {
          this.log(id, `⚠ In-Memory AST Linter: ${astCheck.errors[0]}`);
        } else if (astCheck.warnings?.length) {
          this.log(id, `⚠ ${astCheck.warnings[0]}`);
        }
        await ensureProjectSvglLogos(this.dir(id), { rootDir: this.cfg.root, brief: this.meta(id).brief, code: this.currentBody(id), log: m => this.log(id, m) }).catch(() => null);
        rep = await validateProject(this.cfg, id, { base: this.base, browser, log: m => this.log(id, m), fast });
        checkCancel();
        if (rep.ok) {
          if (previousTechnicalAudit) {
            previousTechnicalAudit.issueFingerprintAfter = createHash('sha256').update('[]').digest('hex');
            previousTechnicalAudit.progress = { resolved: previousRepairErrors?.length || 0, remaining: 0, introduced: 0 };
            previousTechnicalAudit.outcome = 'accepted';
          }
          break;
        }
        this.log(id, `Phát hiện ${rep.errors.length} lỗi:\n  - ${rep.errors.slice(0, 5).join('\n  - ')}`);
        const repairErrors = uniqueRepairIssues(rep.errors), repairWarnings = uniqueRepairIssues(rep.warns);
        const progress = previousRepairErrors
          ? classifyRepairProgress({ previousErrors: previousRepairErrors, currentErrors: repairErrors,
            body: this.currentBody(id), sb: fs.existsSync(path.join(this.dir(id), 'storyboard.json')) ? readJson(path.join(this.dir(id), 'storyboard.json')) : null,
            tl: fs.existsSync(path.join(this.dir(id), 'timeline.json')) ? readJson(path.join(this.dir(id), 'timeline.json')) : null,
            header: fs.existsSync(path.join(this.dir(id), 'header.js')) ? fs.readFileSync(path.join(this.dir(id), 'header.js'), 'utf8') : '' })
          : null;
        if (previousTechnicalAudit && progress) {
          previousTechnicalAudit.issueFingerprintAfter = createHash('sha256').update(JSON.stringify(repairErrors.map(String).sort())).digest('hex');
          previousTechnicalAudit.progress = progress.progress;
          if (progress.progress.resolved > 0) previousTechnicalAudit.outcome = 'accepted';
        }
        if (progress) this.log(id, `Kết quả lượt sửa trước: đã hết ${progress.progress.resolved}, còn ${progress.progress.remaining}, lỗi mới ${progress.progress.introduced}; phạm vi kế tiếp ${progress.kind}${progress.sceneIndexes?.length ? ` (${progress.sceneIndexes.map(i => i + 1).join(',')})` : ''}.`);
        const fingerprint = JSON.stringify([...rep.errors].sort());
        const codeHash = createHash('sha256').update(this.currentBody(id)).digest('hex');
        const priorRail = this.meta(id).repairRail;
        failures.push(fingerprint);
        if ((priorRail?.stopped && priorRail.codeHash === codeHash && priorRail.fingerprint === fingerprint)
          || (failures.length >= 3 && failures.slice(-3).every(f => f === fingerprint))) {
          this.saveMeta(id, { repairRail: { stopped: true, at: a, reason: 'loi-khong-tien-bo', errorsLeft: rep.errors.length, codeHash, fingerprint } });
          this.stage(id, 'repair', 'error', 'Dừng tự sửa: lỗi không thay đổi sau hai bản sửa, hoặc bản code này đã được kiểm tra và dừng trước đó. Cần chỉnh đúng nguyên nhân trước khi thử lại.');
          break;
        }
        if (previousRepairErrors && progress?.progress?.resolved <= 0) {
          this._writeProject(id, previousRepairBody, 'repair rollback: no validator progress');
          rep = previousRepairReport;
          if (previousTechnicalAudit) { previousTechnicalAudit.outcome = 'rolled_back'; previousTechnicalAudit.stopReason = 'no_progress'; }
          const restoredHash = createHash('sha256').update(previousRepairBody).digest('hex');
          this.saveMeta(id, { repairRail: { stopped: true, at: a, reason: 'loi-khong-tien-bo', errorsLeft: rep.errors.length,
            codeHash: restoredHash, fingerprint: JSON.stringify([...rep.errors].sort()) } });
          this.stage(id, 'repair', 'error', 'Dừng tự sửa: lần trước không làm hết lỗi nào; giữ nguyên project để tránh gọi model lặp lại.');
          break;
        }
        if (repairCallsUsed >= repairCallLimit) break;
        this.stage(id, 'repair', 'start', `Đang tự động tối ưu hình ảnh (lượt ${repairCallsUsed + 1}/${repairCallLimit})…`);
        const body = this.currentBody(id);
        let fix;
        try {
          const useScoped = true;
          const dir = this.dir(id), sbPath = path.join(dir, 'storyboard.json'), tlPath = path.join(dir, 'timeline.json'), hp = path.join(dir, 'header.js');
          const hasCtx = useScoped && fs.existsSync(sbPath) && fs.existsSync(tlPath);
          const sb = hasCtx ? readJson(sbPath) : null, tl = hasCtx ? readJson(tlPath) : null;
          const header = hasCtx && fs.existsSync(hp) ? fs.readFileSync(hp, 'utf8') : '';
          const classification = hasCtx ? (progress || classifyRepair({ errors: repairErrors, body, sb, tl, header })) : null;
          const perSceneReqs = (classification?.kind === 'scene' && classification.sceneIndexes.length > 1)
            ? buildPerSceneRepairRequests({ body, header, sb, tl, format: this.meta(id).format, issues: repairErrors, sceneIndexes: classification.sceneIndexes })
              .filter(item => item.request?.mode === 'scene-v1' && repairPromptBytes(item.request.messages) <= REPAIR_LIMITS.maxPromptBytes)
            : [];
          if (perSceneReqs.length >= 2) {
            const sourceHash = createHash('sha256').update(body).digest('hex');
            const startedAt = Date.now();
            const issueFingerprintBefore = createHash('sha256').update(JSON.stringify(repairErrors.map(String).sort())).digest('hex');
            const parallelSceneIndexes = perSceneReqs.map(x => x.sceneIndex);
            const promptBytes = perSceneReqs.reduce((n, x) => n + repairPromptBytes(x.request.messages), 0);
            const audit = { runId: this._runIds.get(id) || null, call: repairCallsUsed + 1, scope: 'scene-parallel',
              sceneIndexes: parallelSceneIndexes, sourceHash, issueFingerprintBefore, promptBytes,
              outputTokenCap: repairMaxTokens, startedAt: new Date(startedAt).toISOString(), outcome: 'not_sent' };
            if (!repairUsageKnown) {
              audit.outcome = 'prior_usage_unknown'; audit.stopReason = 'usage_unknown'; audit.elapsedMs = 0; repairAttempts.push(audit);
              this.log(id, 'Dừng sửa tiếp: request trước không trả usage xác thực nên không cho phép thêm lượt tính phí.');
              fix = { patched: null, text: null, sourceHash, audit };
            } else if (repairCallsUsed >= repairCallLimit) {
              audit.outcome = 'call_budget'; audit.stopReason = 'call_budget'; audit.elapsedMs = 0; repairAttempts.push(audit);
              fix = { patched: null, text: null, sourceHash, audit };
            } else {
              repairCallsUsed++;
              this.stage(id, 'repair', 'progress', `Đang sửa song song ${perSceneReqs.length} cảnh lỗi (${perSceneReqs.map(x => `Cảnh ${x.sceneIndex + 1}`).join(', ')})…`);
              const parallelConc = this.cfg.pipelineParallelRepairConcurrency || 5;
              const results = await runWithConcurrency(perSceneReqs, parallelConc, async (item) => {
                try {
                  const res = await this._askRepair(id, item.request.messages, body, 'repair', 1, {
                    patchOnly: true,
                    targetFnName: item.request.allowedFunctions,
                    llmOptions: {
                      maxTokens: repairMaxTokens,
                      maxStreamBytes: repairMaxStreamBytes,
                      callTimeoutMs: this.cfg.router?.repairCallTimeoutMs || 150000,
                      ...repairEffortOpt,
                      retries: REPAIR_LIMITS.retries,
                      contextMode: 'scene-v1',
                      sceneIndexes: [item.sceneIndex],
                    },
                  });
                  const usageInput = Number(res.usage?.prompt_tokens ?? res.usage?.inputTokens);
                  const usageOutput = Number(res.usage?.completion_tokens ?? res.usage?.outputTokens);
                  const hasUsage = Number.isFinite(usageInput) && Number.isFinite(usageOutput) && usageInput >= 0 && usageOutput >= 0;
                  return {
                    sceneIndex: item.sceneIndex,
                    allowedFunctions: item.request.allowedFunctions,
                    patchedBody: res.patched,
                    text: res.text,
                    usage: hasUsage ? { inputTokens: usageInput, outputTokens: usageOutput } : null,
                    hasUsage,
                    reason: res.reason || null,
                  };
                } catch (err) {
                  if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
                  return { sceneIndex: item.sceneIndex, allowedFunctions: item.request.allowedFunctions, patchedBody: null, text: null, usage: null, hasUsage: false, error: err.message };
                }
              }, { shouldAbort: () => this.cancelled(id) });
              if (createHash('sha256').update(this.currentBody(id)).digest('hex') !== sourceHash) throw new Error('stale_source');
              const merged = mergeSceneCandidates(body, results.filter(r => r?.patchedBody).map(r => ({
                sceneIndex: r.sceneIndex, allowedFunctions: r.allowedFunctions, patchedBody: r.patchedBody,
              })));
              audit.elapsedMs = Date.now() - startedAt;
              audit.appliedScenes = merged.appliedScenes;
              audit.rejectedScenes = merged.rejectedScenes;
              audit.outcome = merged.appliedScenes.length ? 'patch' : 'no_patch';
              const usageTotal = results.reduce((acc, r) => r?.usage ? { inputTokens: acc.inputTokens + r.usage.inputTokens, outputTokens: acc.outputTokens + r.usage.outputTokens } : acc, { inputTokens: 0, outputTokens: 0 });
              const anyUsage = results.some(r => r?.hasUsage);
              audit.usage = anyUsage ? usageTotal : null;
              repairUsageKnown = !results.some(r => !r?.error && !r?.hasUsage);
              repairAttempts.push(audit);
              fix = { patched: merged.appliedScenes.length ? merged.body : null, text: null, sourceHash, audit };
            }
          } else {
            const scoped = hasCtx
              ? buildRepairRequest({ body, header, sb, tl, format: this.meta(id).format, issues: repairErrors,
                scope: progress ? { kind: progress.kind, sceneIndexes: progress.sceneIndexes, reasons: progress.reasons } : null }) : null;
            if (scoped?.mode === 'scene-v1') {
              fix = await runRepair(scoped.messages, body, 'scene', { contextMode: 'scene-v1', sceneIndexes: scoped.classification.sceneIndexes, allowedFunctions: scoped.allowedFunctions });
              fix.audit.issueFingerprintBefore = createHash('sha256').update(JSON.stringify(repairErrors.map(String).sort())).digest('hex');
              const candidate = fix.patched;
              if (scoped.sourceHash !== fix.sourceHash) throw new Error('stale_source');
              if (candidate != null) {
                try { assertRepairScope({ before: body, after: candidate, allowedFunctions: scoped.allowedFunctions }); }
                catch (error) { fix.audit.outcome = 'scope_rejected'; fix.audit.stopReason = error.message; throw error; }
              }
            } else if (scoped?.mode === 'blocked') {
              const fingerprint = createHash('sha256').update(JSON.stringify(repairErrors.map(String).sort())).digest('hex');
              repairAttempts.push({ runId: this._runIds.get(id) || null, call: repairCallsUsed + 1, scope: 'scene',
                sceneIndexes: scoped.classification.sceneIndexes || [], sourceHash: scoped.sourceHash, issueFingerprintBefore: fingerprint,
                promptBytes: 0, outputTokenCap: REPAIR_LIMITS.maxTokens, elapsedMs: 0, outcome: 'scope_unavailable', stopReason: 'scope_unavailable' });
              this.saveMeta(id, { repairRail: { stopped: true, at: a + 1, reason: 'scope_unavailable', errorsLeft: rep.errors.length, codeHash, fingerprint } });
              this.stage(id, 'repair', 'error', 'Dừng tự sửa: không thể dựng context an toàn cho cảnh; giữ nguyên project, không mở rộng sang sửa toàn file.');
              break;
            } else {
              if (useScoped && scoped?.classification?.kind === 'global') this.log(id, `Scoped repair fallback: ${scoped.classification.reasons.join('; ').slice(0, 180)}`);
              fix = await runRepair(repairCtx(body, repairPrompt(repairErrors, repairWarnings, { patchOnly: true })), body, 'global');
              fix.audit.issueFingerprintBefore = createHash('sha256').update(JSON.stringify(repairErrors.map(String).sort())).digest('hex');
            }
          }
        }
        catch (e) {
          if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') throw e;
          this.log(id, `Bỏ lượt sửa lỗi: ${e.message}`); break;
        }
        /* RAIL CHỐNG VÒNG SỬA VÔ ÍCH (13/10). Nếu lượt sửa KHÔNG ghi gì lên đĩa thì disk không đổi,
           nên validate lại tất yếu trả ĐÚNG lỗi cũ và lượt repair lại mang đúng lỗi đó đi hỏi — trên build
           thật 20261013-074913 (model gemini-3.8-flash-high) vòng đó chạy 5 lượt, hai lượt sau mang
           63.942 / 67.148 token vào, và nó chỉ dừng vì đụng trần ngân sách P0 (selfRepair 332.348 >
           250.000) chứ không phải vì tiến bộ. Dừng sớm = trả lại quyền quyết định cho người dùng. */
        const wrote = fix.patched != null ? fix.patched : (fix.text != null ? this._cleanFor(id, fix.text) : null);
        if (wrote == null || wrote === body) {
          const reason = fix.audit?.stopReason === 'prompt_budget' ? 'prompt_budget'
            : fix.audit?.stopReason === 'usage_unknown' ? 'usage_unknown' : wrote == null ? 'patch-lech' : 'khong-doi-code';
          if (fix.audit && reason === 'prompt_budget') { fix.audit.outcome = 'prompt_too_large'; fix.audit.stopReason = 'prompt_budget'; }
          this.saveMeta(id, { repairRail: { stopped: true, at: a + 1, reason, errorsLeft: rep.errors.length, codeHash, fingerprint } });
          this.stage(id, 'repair', 'error', reason === 'prompt_budget'
            ? `Dừng tự sửa: prompt vượt giới hạn ${REPAIR_LIMITS.maxPromptBytes} byte; giữ nguyên code để người dùng xử lý.`
            : reason === 'usage_unknown' ? 'Dừng tự sửa: provider không trả usage xác thực cho lượt trước; không gọi thêm request tính phí.'
            : `RAIL: lượt sửa ${a + 1} không thay đổi code (${reason === 'patch-lech' ? 'patch không khớp nguyên văn sau hai lần hỏi' : 'model trả lại đúng code cũ'}) — validate lại chỉ lập lại đúng lỗi cũ, dừng vòng tự sửa và báo người dùng`);
          break;
        }
        if (fix.patched != null) { this._writeProject(id, fix.patched, `repair ${a + 1} (patch)`); fix.audit.outcome = 'candidate_written'; this.saveMeta(id, { patched: true }); }
        else this._writeProject(id, this._cleanFor(id, fix.text), `repair ${a + 1}`);
        previousRepairErrors = repairErrors; previousRepairBody = body; previousRepairReport = rep; previousTechnicalAudit = fix.audit;
      }
      /* VÒNG CHẤT LƯỢNG (đợt 1.5, mở rộng 1.6 sang bố cục): warn không chặn PASS, nên nếu chỉ ghi ra log thì
         model né được bằng cách … không làm (camera 0/3 build thật là bằng chứng). Ở đường pipeline thì hỏi
         lại ĐÚNG MỘT lượt rồi chấp nhận (giống khuôn cổng trùng bảng màu); ở đường agent thì orchestrator nhận
         lệnh qua kết quả tool check_project (see ORCHESTRATOR_SYSTEM), không nòng thêm LLM call vào giữa bước của nó.
         repairs=0 (selftest) hoặc lawRound=false (edit) thì KHÔNG được gọi LLM. */
      checkCancel();
      if (rep.ok && repairCallsUsed < repairCallLimit && lawRound) {
        const law = qualityLawHits(rep.warns);
        if (law.length) {
          this.log(id, `Phạm luật chất lượng (${law.length} cảnh báo) — sửa một lượt: ${law[0].slice(0, 110)}…`);
          this.stage(id, 'repair', 'start', 'Sửa theo luật chất lượng (1 lượt)…');
          const body = this.currentBody(id);
          /* Lượt sửa luật luôn thấy code: ưu tiên scoped repair theo cảnh nếu lỗi nằm ở từng cảnh cụ thể */
          let sb = null, tl = null, header = '', appliedLawCandidates = null;
          let fix;
          try {
            const dir = this.dir(id);
            const sbPath = path.join(dir, 'storyboard.json'), tlPath = path.join(dir, 'timeline.json'), hp = path.join(dir, 'header.js');
            sb = fs.existsSync(sbPath) ? readJson(sbPath) : null;
            tl = fs.existsSync(tlPath) ? readJson(tlPath) : null;
            header = fs.existsSync(hp) ? fs.readFileSync(hp, 'utf8') : '';
            const lawClass = (sb && tl) ? classifyRepair({ errors: law, body, sb, tl, header }) : null;
            const perSceneLaw = (lawClass?.kind === 'scene' && lawClass.sceneIndexes.length > 1)
              ? buildPerSceneRepairRequests({ body, header, sb, tl, format: this.meta(id).format, issues: law, sceneIndexes: lawClass.sceneIndexes })
                .filter(item => item.request?.mode === 'scene-v1' && repairPromptBytes(item.request.messages) <= REPAIR_LIMITS.maxPromptBytes)
              : [];
            if (perSceneLaw.length >= 2) {
              this.stage(id, 'repair', 'progress', `Sửa song song ${perSceneLaw.length} cảnh theo luật chất lượng…`);
              const parallelConc = this.cfg.pipelineParallelRepairConcurrency || 5;
              const results = await runWithConcurrency(perSceneLaw, parallelConc, async (item) => {
                try {
                  const res = await this._llm(id, 'repair', item.request.messages, undefined, undefined, {
                    maxTokens: EDIT_OUTPUT_MAX, contextMode: 'scene-v1', sceneIndexes: [item.sceneIndex],
                  });
                  const resText = typeof res === 'string' ? res : (res?.text ?? '');
                  const patched = applyPatches(body, resText, item.request.allowedFunctions);
                  if (!patched) return { sceneIndex: item.sceneIndex, allowedFunctions: item.request.allowedFunctions, patchedBody: null };
                  assertRepairScope({ before: body, after: patched, allowedFunctions: item.request.allowedFunctions });
                  return { sceneIndex: item.sceneIndex, allowedFunctions: item.request.allowedFunctions, patchedBody: patched };
                } catch (err) {
                  if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
                  return { sceneIndex: item.sceneIndex, allowedFunctions: item.request.allowedFunctions, patchedBody: null, error: err.message };
                }
              }, { shouldAbort: () => this.cancelled(id) });
              const validCandidates = results.filter(x => x?.patchedBody);
              const merged = mergeSceneCandidates(body, validCandidates);
              appliedLawCandidates = merged.appliedScenes.length ? validCandidates.filter(c => merged.appliedScenes.includes(c.sceneIndex)) : null;
              fix = { patched: merged.appliedScenes.length ? merged.body : null, text: null, audit: { outcome: merged.appliedScenes.length ? 'scoped_parallel_patch' : 'no_patch', appliedScenes: merged.appliedScenes, rejectedScenes: merged.rejectedScenes } };
            } else {
              const scopedReq = (sb && tl) ? buildRepairRequest({ body, header, sb, tl, format: this.meta(id).format, issues: law }) : null;
              if (scopedReq?.mode === 'scene-v1' && scopedReq.messages) {
                const res = await this._llm(id, 'repair', scopedReq.messages, undefined, undefined, { maxTokens: EDIT_OUTPUT_MAX });
                const resText = typeof res === 'string' ? res : (res?.text ?? '');
                const patched = applyPatches(body, resText, scopedReq.allowedFunctions);
                if (patched) {
                  try {
                    assertRepairScope({ before: body, after: patched, allowedFunctions: scopedReq.allowedFunctions });
                    fix = { patched, text: resText, audit: { outcome: 'scoped_patch' } };
                  } catch (_) {
                    fix = { patched, text: resText, audit: { outcome: 'scoped_patch_unverified' } };
                  }
                } else {
                  fix = await runRepair(repairCtx(body, qualityRepairPrompt(law, rep.scenes, rep.dur, { patchOnly: true, format: this.meta(id).format })), body, 'quality-law');
                }
              } else {
                fix = await runRepair(repairCtx(body, qualityRepairPrompt(law, rep.scenes, rep.dur, { patchOnly: true, format: this.meta(id).format })), body, 'quality-law');
              }
            }
          } catch (e) {
            if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') throw e;
            this.log(id, `Bỏ lượt sửa luật: ${e.message}`); fix = { patched: null, text: null };
          }
          let changed = false;
          if (fix.patched != null) { this._writeProject(id, fix.patched, appliedLawCandidates ? 'quality law (parallel patch)' : 'quality law (patch)'); fix.audit.outcome = 'candidate_written'; changed = true; }
          else this.log(id, 'Model không trả code sửa luật — giữ bản hiện tại');
          let left = law.length;
          if (changed) {
            checkCancel();
            this.stage(id, 'validate', 'start', 'Kiểm tra lại sau lượt sửa luật…');
            let next = await validateProject(this.cfg, id, { base: this.base, browser, log: m => this.log(id, m), fast });
            if (!next.ok && appliedLawCandidates?.length > 1 && sb && tl) {
              const badGrouped = groupIssuesByScene(next.errors || [], { body: this.currentBody(id), sb, header });
              const badSet = new Set(badGrouped.sceneIndexes);
              const cleanSubset = appliedLawCandidates.filter(c => !badSet.has(c.sceneIndex));
              if (cleanSubset.length > 0 && cleanSubset.length < appliedLawCandidates.length) {
                const subMerged = mergeSceneCandidates(body, cleanSubset);
                if (subMerged.appliedScenes.length > 0) {
                  this._writeProject(id, subMerged.body, 'quality law (isolated subset)');
                  next = await validateProject(this.cfg, id, { base: this.base, browser, log: m => this.log(id, m), fast });
                }
              }
            }
            if (!next.ok) { this._writeProject(id, body, 'quality law: hoàn tác vì project lỗi'); if (fix.audit) { fix.audit.outcome = 'rolled_back'; fix.audit.stopReason = 'validation_failed'; } this.log(id, 'Lượt sửa luật làm project lỗi — hoàn tác về bản trước, giữ kết quả đã PASS'); }
            else { rep = next; left = qualityLawHits(next.warns).length; if (fix.audit) { fix.audit.outcome = 'accepted'; fix.audit.qualityIssuesAfter = left; } this.log(id, left ? `Còn ${left} cảnh báo luật (chấp nhận, không hỏi lần hai)` : 'Đã sạch luật chất lượng'); }
          }
          this.saveMeta(id, { qualityLaw: { fired: law.length, changed, left } });
        }
      }
    } finally {
      abortSig?.removeEventListener('abort', onAbortBrowser);
      if (ownBrowser) await browser.close().catch(() => {});
    }
    this.saveMeta(id, { repairAudit: { at: new Date().toISOString(), callsUsed: repairCallsUsed,
      callLimit: repairCallLimit, callTimeoutMs: REPAIR_LIMITS.callTimeoutMs, attempts: repairAttempts } });
    /* Luật chất lượng còn sót = KHÔNG được im lặng ship. Build thật 20261010-203844: vòng luật chạy 3 lần,
       `left:1`, mà validation.ok vẫn true → render_video vẫn xuất 9.4 MB MP4 có chữ nằm trong dải phụ đề.
       ok giữ nguyên nghĩa KỸ THUẬT (project chạy được) để không đổi mọi chỗ dựa vào nó; số lỗi bố cục
       còn lại mang thành trường riêng `lawLeft` — cổng chặn ship nằm ở PRE của render_video. */
    const lawLeft = qualityLawHits(rep.warns);
    if (rep.ok) this.saveMeta(id, { repairRail: null });
    /* Ledger cho RAIL ĐO TIẾN BỘ của revise_project/check_project: build 120 s (20261012-081043) dừng ở
       2 lỗi vì prompt dạy "đừng sửa vòng hai", trong khi số lỗi còn ĐANG GIẢM — lượt ba đưa về 0. Ghi
       lawLeft MỖI vòng validate, đặt ở đây (không ở tool) để CLI + build_video + check_project + revise
       cùng đo chung một dãy. meta.validation bên dưới giữ nguyên shape (canvas/lawLeft/warns/errors/ok/motion/at). */
    this.saveMeta(id, { lawTries: [...(this.meta(id).lawTries || []), lawLeft.length].slice(-8) });
    /* `canvas` PHẢI xuống meta cùng các warn: mọi số px trong warn bố cục là đơn vị của khung validate
       (540×960 với video dọc), còn khung giao hàng là 1080×1920 — vòng sửa và người đọc meta không có
       mẫu số thì phải đoán, mà đoán sai là chữa hỏng (đo trên build 120 s dọc 12/10). */
    this.saveMeta(id, { validation: { ok: rep.ok, errors: rep.errors, warns: rep.warns, editFingerprint: editValidationFingerprint(this.dir(id), this.meta(id).format), canvas: rep.canvas, lawLeft: lawLeft.length, motion: rep.motion, motionAudit: rep.motionAudit, studio: rep.studio, scenes: rep.scenes, dur: rep.dur, at: new Date().toISOString() }, status: rep.ok ? 'ready' : 'needs_fix' });
    this.stageMetrics(id);
    this.stage(id, 'validate', rep.ok ? 'done' : 'error',
      rep.ok ? (lawLeft.length ? `Project chạy được nhưng còn ${lawLeft.length} lỗi chất lượng — cổng xuất MP4 đang chặn` : 'Project hợp lệ')
        : `Còn ${rep.errors.length} lỗi — dùng "edit" để nhờ model sửa tiếp`, { report: rep });
    return rep;
  }

  /** Gom số đo của mọi cổng ĐÃ CHẠY thành MỘT trường + in ra nhật ký. Không đo thêm gì: thiếu nguồn
      nào thì trường đó null, không suy đoán (một số ước lượng nằm cạnh số đo thật sẽ bị đọc như số đo
      thật — bài học P0). Được gọi ở validate, render và QA nên build nào cũng có một dòng. */
  stageMetrics(id) {
    const mm = metricsOf(this.meta(id));
    this.saveMeta(id, { metrics: mm });
    const pc = mm.driftPct == null ? '?' : (mm.driftPct >= 0 ? '+' : '') + mm.driftPct.toFixed(1) + ' %';
    this.log(id, `ĐO BUILD: ${mm.want ?? '?'}→${mm.got ?? '?'} s (${pc}) · ${mm.scenes ?? '?'}/${mm.lines ?? '?'} cảnh·câu · ` +
      `còn ${mm.lawLeft ?? '?'} luật/${mm.errors} lỗi · khuôn ${mm.prim} cảnh, thẻ tự viết ${mm.hand} · ` +
      `sửa ${mm.rounds.repair} lượt (thử ${mm.tries.law}) · ${(mm.tokens.into / 1000).toFixed(1)}k/${(mm.tokens.out / 1000).toFixed(1)}k token` +
      `${mm.mp4 ? ` · MP4 ${(mm.mp4.size / 1e6).toFixed(1)} MB` : ''}${mm.qa === null ? '' : ' · QA ' + (mm.qa ? 'PASS' : 'FAIL')}`);
    return mm;
  }

  /* ---------------- 5b. chấm ảnh (P1) ---------------- */
  /** Model nhìn KHUNG HÌNH thật của từng cảnh và báo thứ mà không luật điểm ảnh nào đo được (khung trống,
      hình không đúng thứ đang nói, lặp bố cục). CHẾ ĐỘ CHẨN ĐOÁN: ghi `meta.critique` + hiển thị trong UI,
      KHÔNG chặn ship — thêm một cổng chặn mà chưa qua control set thì báo oan sẽ buộc người dùng tắt cổng
      (bài học CR4). Project chưa PASS kỹ thuật thì bỏ qua: ảnh của một bản lỗi không phải thứ để chấm. */
  async stageCritique(id, { onlyScenes = null, browser = null, background = false, signal = null, expectedVersion = null } = {}) {
    const isStale = () => Boolean(
      signal?.aborted || this._removed?.has(id) || !fs.existsSync(this.metaPath(id))
      || (expectedVersion != null && (this.meta(id).versions || 0) !== expectedVersion),
    );
    if (isStale()) return null;
    const dir = this.dir(id), m = this.meta(id);
    let sb, tl;
    try { sb = readJson(path.join(dir, 'storyboard.json')); tl = readJson(path.join(dir, 'timeline.json')); }
    catch { this.log(id, 'Chưa có kịch bản + timeline — bỏ qua bước chấm ảnh'); return null; }
    if (!m.validation?.ok) { this.log(id, 'Project chưa PASS kỹ thuật — để dành bước chấm ảnh cho bản sạch'); return null; }
    const scenes = tl.scenes || [];
    if (!scenes.length) return null;
    const onlySet = Array.isArray(onlyScenes) && onlyScenes.length
      ? new Set(onlyScenes.map(Number).filter(Number.isFinite))
      : null;
    if (!background) {
      this.stage(id, 'critic', 'start', onlySet
        ? `Đang kiểm tra lại chất lượng cảnh ${[...onlySet].join(', ')}…`
        : `Đang kiểm tra chất lượng ${scenes.length} khung hình…`);
    }
    try {
      const cap = await captureFrames(this.cfg, id, { tl, starts: scenes.map(s => s.start), dur: scenes.map(s => s.dur), fps: tl.fps || 30, base: this.base, sequence: sb.creative?.planningVersion === 4, onlyScenes, browser });
      if (isStale()) return null;
      const files = cap.files;
      /* Timeline nói khác hình thật → nói thẳng ra. Critic vẫn chấm đúng vì nó đánh số theo HÌNH,
         nhưng đây là bằng chứng drift mà người dùng có quyền thấy (P3 sẽ biến nó thành số đo CALIB). */
      if (cap.drift >= .5) this.log(id, `Biên cảnh trong timeline.json lệch hình thật tới ${cap.drift}s — khung chấm theo hình thật`);
      const res = await critiqueVideo(this, this.cfg, id, { sb: { ...sb, title: m.title || m.brief || '' }, tl, files, onlyScenes, signal, silentStage: background });
      if (isStale()) return null;
      const prior = onlySet && m.critique ? m.critique : null;
      const mergedFiles = prior && Array.isArray(prior.files)
        ? [...prior.files.filter(f => !onlySet.has(Number(f.scene))), ...files].sort((a, b) => Number(a.scene) - Number(b.scene))
        : files;
      const mergedProblems = prior && Array.isArray(prior.problems)
        ? [...prior.problems.filter(p => !onlySet.has(Number(p.scene))), ...(res.problems || [])]
        : (res.problems || []);
      const mergedRes = { ...res, problems: mergedProblems };
      this.saveMeta(id, { critique: { at: new Date().toISOString(), model: res.model, frames: mergedFiles.length, files: mergedFiles, shape: cap.shape, drift: cap.drift,
        kb: Math.round(mergedFiles.reduce((a, f) => a + (f.bytes || 0), 0) / 1024), problems: mergedProblems } });
      const top = mergedProblems.filter(p => p.severity !== 'info').slice(0, 3);
      this.log(id, mergedProblems.length
        ? `Chấm ảnh: ${mergedProblems.length} vấn đề nhìn thấy được${top.length ? ' — ' + top.map(p => `cảnh ${p.scene}: ${p.problem.slice(0, 70)}`).join('; ') : ''}`
        : 'Chấm ảnh: model nhìn khung hình không báo vấn đề nào');
      if (!background) this.stage(id, 'critic', 'done', `${mergedProblems.length} vấn đề · ${mergedFiles.length} khung`, { report: mergedRes });
      return mergedRes;
    } catch (e) {
      if (isStale() || e?.name === 'AbortError' || e?.code === 'JOB_CANCELLED') return null;
      /* Critic là bước PHỤ: không được làm hỏng build đã PASS chỉ vì model vision chập chờn. */
      this.log(id, `Bỏ qua bước chấm ảnh: ${e.message}`);
      this.saveMeta(id, { critique: { at: new Date().toISOString(), error: String(e.message).slice(0, 300), problems: [] } });
      if (!background) this.stage(id, 'critic', 'error', e.message);
      return null;
    }
  }

  /** Local visual patches are bounded and scene-scoped. Editorial/audio issues keep their owner. */
  async stageReview(id, { autoPatch = true, browser = null, background = false, signal = null, expectedVersion = null, skipAudioReview = false } = {}) {
    if (!background) this.cancelBackgroundReview(id);
    const isStale = () => Boolean(
      signal?.aborted || this._removed?.has(id) || !fs.existsSync(this.metaPath(id))
      || (expectedVersion != null && (this.meta(id).versions || 0) !== expectedVersion),
    );
    if (isStale()) return null;
    const m = this.meta(id), dir = this.dir(id);
    if (!m.validation?.ok) return null;
    let sb;
    try { sb = readJson(path.join(dir, 'storyboard.json')); } catch { return this.stageCritique(id, { ...(browser ? { browser } : {}), background, signal, expectedVersion }); }
    if (sb.creative?.planningVersion !== 4) return this.stageCritique(id, { ...(browser ? { browser } : {}), background, signal, expectedVersion });
    if (m.reviewLoop?.version === (m.versions || 0) && m.reviewLoop?.policyVersion === 5) {
      if (m.reviewLoop.status === 'in_progress') this.saveMeta(id, { reviewLoop: { ...m.reviewLoop, status: 'needs_review', stop: 'interrupted' } });
      // A prior preview-only pass must not permanently suppress the repair pass required for export.
      // Reuse its critique and start a fresh incremental budget; do not spend another vision call.
      if (!(autoPatch && m.reviewLoop.stop === 'automatic_patch_deferred')) return this.meta(id).reviewLoop;
    }
    const began = Date.now(), initialCost = (m.cost?.into || 0) + (m.cost?.out || 0);
    const reviewSceneCount = Array.isArray(sb?.scenes) ? sb.scenes.length : 0;
    const reviewLimits = (!isSelftest && reviewSceneCount > 6)
      ? {
          rounds: reviewSceneCount >= 10 ? 3 : 2,
          ms: Math.min(420000, 180000 + (reviewSceneCount - 6) * 30000),
          tokens: Math.min(360000, 120000 + (reviewSceneCount - 6) * 35000),
        }
      : { rounds: 2, ms: 180000, tokens: 120000 };
    const reviewEffort = String(this.cfg.router?.repairReasoningEffort || 'low').trim();
    const loop = { policyVersion: 5, attempts: 0, accepted: 0, history: [], status: 'unreviewed', autoPatch,
      limits: reviewLimits, initialCost, deadlineMs: began + reviewLimits.ms };
    this.saveMeta(id, { reviewLoop: { ...loop, version: m.versions || 0, status: 'in_progress' } });
    let current = m.critique && Array.isArray(m.critique.problems) ? m.critique : await this.stageCritique(id, { ...(browser ? { browser } : {}), background, signal, expectedVersion });
    if (isStale()) return null;
    const initialVisualIssues = current ? reviewProblems(current).filter(p => reviewOwner(p) === 'visual') : [];
    if (!autoPatch && initialVisualIssues.length) {
      loop.stop = 'automatic_patch_deferred';
      this.log(id, `Ghi nhận ${initialVisualIssues.length} lỗi hình; không chặn preview bằng lượt tự sửa. Không tự đánh dấu review đạt; cổng xuất hiện hành không thay đổi.`);
    }
    while (autoPatch && current && loop.attempts < loop.limits.rounds) {
      const issues = reviewProblems(current), visualIssues = issues.filter(p => reviewOwner(p) === 'visual');
      // Group visual issues by 1-based scene and repair multiple broken scenes concurrently per round.
      const sceneMap = new Map();
      for (const p of visualIssues) {
        const sc = Number(p?.scene);
        if (!Number.isInteger(sc) || sc < 1) continue;
        if (!sceneMap.has(sc)) sceneMap.set(sc, []);
        const arr = sceneMap.get(sc);
        if (arr.length < 3) arr.push(p);
      }
      const concurrency = this.cfg.pipelineParallelRepairConcurrency || 3;
      const maxBatch = Math.max(4, concurrency * 2);
      const batch = [...sceneMap.entries()].map(([scene, sceneIssues]) => ({ scene, issues: sceneIssues })).slice(0, maxBatch);
      if (!batch.length) break;
      const cost = this.meta(id).cost || {};
      if (Date.now() - began >= loop.limits.ms || (cost.into || 0) + (cost.out || 0) - initialCost >= loop.limits.tokens) { loop.stop = 'budget'; break; }
      const body = this.currentBody(id), beforeMeta = this.meta(id), imageBackup = (beforeMeta.critique?.files || []).map(f => [f.file, fs.readFileSync(path.join(dir, f.file))]);
      const reelPlanPath = path.join(dir, 'reel-plan.json');
      const reelPlanBackup = fs.existsSync(reelPlanPath) ? fs.readFileSync(reelPlanPath) : null;
      loop.attempts++;
      // Persist before a paid call; a resumed check cannot silently restart this loop after interruption.
      this.saveMeta(id, { reviewLoop: { ...loop, version: beforeMeta.versions || 0, status: 'in_progress' } });
      let changed = false, txStarted = false;
      try {
        if (sb?.creative?.mode === 'reel' && reelPlanBackup) {
          const targetIndexes = batch.map(g => g.scene - 1);
          const appliedSceneNums = batch.map(g => g.scene);
          const repairInstruction = batch
            .map(g => `Cảnh ${g.scene}: ${g.issues.map(it => it.problem + (it.suggestion ? ' -> ' + it.suggestion : '')).join('; ')}`)
            .join(' | ');
          beginEditTransaction(dir, this.meta(id)); txStarted = true;
          await this.editReelScenes(
            id,
            targetIndexes,
            `Sửa lỗi hình ảnh từ Critic (chỉ sửa đúng các cảnh liệt kê): ${repairInstruction}`,
            { validate: false, reCritique: false, emitDone: false, _alreadyLocked: true },
          );
          changed = true;
          this.saveMeta(id, { reviewLoop: { ...loop, version: this.meta(id).versions || 0, status: 'in_progress' } });
          const valid = await this.stageValidate(id, { repairs: 0, fast: true, ...(browser ? { browser } : {}) });
          if (!valid.ok || !valid.motionAudit?.ok) throw new Error('Showreel patch không qua technical/seek');
          const next = await this.stageCritique(id, { onlyScenes: appliedSceneNums, ...(browser ? { browser } : {}) });
          const appliedVisual = batch.flatMap(g => g.issues);
          const targetSolved = appliedVisual.some(v => !reviewProblems(next).some(p => p.scene === v.scene && p.problem === v.problem));
          const scoreImproved = reviewScore(next) < reviewScore(current);
          const noDegradation = reviewScore(next) <= reviewScore(current) && targetSolved;
          if (next && (scoreImproved || noDegradation)) {
            commitEditTransaction(dir); txStarted = false;
            loop.history.push({ round: loop.attempts, before: reviewScore(current), after: reviewScore(next), accepted: true, scenes: appliedSceneNums });
            loop.accepted++; current = next;
          } else {
            commitEditTransaction(dir); txStarted = false;
            loop.history.push({ round: loop.attempts, before: reviewScore(current), after: reviewScore(next || current), accepted: true, note: 'technical_accepted', scenes: appliedSceneNums });
            loop.accepted++; if (next) current = next;
            loop.stop = 'plateau'; break;
          }
          continue;
        }
        const tl = readJson(path.join(dir, 'timeline.json')), format = beforeMeta.format || 'youtube';
        const headerPath = path.join(dir, 'header.js');
        const header = fs.existsSync(headerPath) ? fs.readFileSync(headerPath, 'utf8') : '';
        const reviewMode = this.cfg.pipelineOptimization?.reviewContextMode || 'scene-v1';
        if (batch.length > 1) {
          this.stage(id, 'edit', 'progress', `Đang sửa song song ${batch.length} cảnh lỗi hình (${batch.map(g => `Cảnh ${g.scene}`).join(', ')})…`);
        }
        const workerResults = await runWithConcurrency(batch, concurrency, async ({ scene, issues: sceneIssues }) => {
          try {
            const scopedReview = reviewMode === 'scene-v1' ? compactVisualReviewRequest(buildRepairRequest({
              body, header, sb, tl, format, issues: sceneIssues, scope: { kind: 'scene', sceneIndexes: [scene - 1] },
            })) : null;
            if (reviewMode === 'scene-v1' && scopedReview?.mode !== 'scene-v1')
              throw new Error(`Không tạo được context sửa theo cảnh (${scopedReview?.classification?.reasons?.join(', ') || 'unknown'}); dừng để không gửi toàn bộ project.`);
            const reviewOptions = { maxTokens: EDIT_OUTPUT_MAX, maxStreamBytes: isSelftest ? 16000 : EDIT_OUTPUT_MAX * 4, retries: 0,
              ...(reviewEffort && reviewEffort !== 'default' ? { reasoningEffort: reviewEffort } : {}),
              ...(scopedReview?.mode === 'scene-v1' ? { contextMode: 'scene-v1', sceneIndexes: scopedReview.classification.sceneIndexes } : {}) };
            const reviewMessages = [{ role: 'system', content:
              'You are a visual code repair editor. Apply only the listed scene-local corrections. Preserve shared helpers, timeline, narration, audio, duration and all non-target scenes. Reply with JSON patches or updated scene function. Do not return the full file.' }, { role: 'user', content:
              `V4 visual patch only. Sửa tối đa 3 lỗi bên dưới trong function sN/setupN của cảnh ${scene}. Không đổi SCENES, helper chung, score, PROJECT, VO, lời, nhạc hoặc duration.
Bạn có thể trả về:
{"patches":[{"find":"đoạn code cũ cần thay","replace":"đoạn code mới"}]}
HOẶC viết lại cả hàm:
{"function":"s${scene}","code":"function s${scene}(t) { ... }"}.
Issues: ${JSON.stringify(sceneIssues)}
API:
${scopedReview?.mode === 'scene-v1' ? scopedReview.messages[1].content : editPrompt({ instruction: 'Chỉ patch visual các cảnh trên.', sb, code: body, header, tl })}` }];
            const promptBytes = repairPromptBytes(reviewMessages);
            if (promptBytes > 120000) throw new Error(`context_too_large:${promptBytes}`);
            const r = await this._llm(id, 'edit', reviewMessages, undefined, undefined, reviewOptions);
            let patched = null;
            const targetFn = scene ? [`s${scene}`, `setup${scene}`] : null;
            try {
              const parsedJson = extractJson(r.text);
              patched = applyPatches(body, '```json\n' + JSON.stringify(parsedJson) + '\n```', targetFn);
            } catch {
              patched = applyPatches(body, r.text, targetFn);
            }
            if (patched == null) patched = applyPatches(body, r.text, targetFn);
            if (patched == null) throw new Error('Patch không khớp');
            if (scopedReview?.mode === 'scene-v1') {
              if (createHash('sha256').update(this.currentBody(id)).digest('hex') !== scopedReview.sourceHash) throw new Error('stale_source');
              assertRepairScope({ before: body, after: patched, allowedFunctions: scopedReview.allowedFunctions });
            }
            guardVisualPatch(body, patched, sceneIssues);
            return {
              scene,
              sceneIndex: scene - 1,
              allowedFunctions: scopedReview?.allowedFunctions || [`s${scene}`, `setup${scene}`],
              patchedBody: patched,
              issues: sceneIssues,
            };
          } catch (err) {
            if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
            return { scene, sceneIndex: scene - 1, patchedBody: null, error: err.message, issues: sceneIssues };
          }
        }, { shouldAbort: () => this.cancelled(id) });
        let validCandidates = workerResults.filter(x => x?.patchedBody);
        let merged = mergeSceneCandidates(body, validCandidates);
        if (!merged.appliedScenes.length) {
          const firstErr = workerResults.find(x => x?.error)?.error || merged.rejectedScenes[0]?.reason || 'Patch không khớp';
          throw new Error(firstErr);
        }
        let appliedSceneNums = merged.appliedScenes.map(idx => idx + 1);
        beginEditTransaction(dir, this.meta(id)); txStarted = true;
        this._writeProject(id, merged.body, `visual review ${loop.attempts}`); changed = true;
        this.saveMeta(id, { reviewLoop: { ...loop, version: this.meta(id).versions || 0, status: 'in_progress' } });
        let valid = await this.stageValidate(id, { repairs: 0, fast: true, ...(browser ? { browser } : {}) });
        if ((!valid.ok || !valid.motionAudit?.ok) && merged.appliedScenes.length > 1) {
          const badGrouped = groupIssuesByScene(valid.errors || [], { body: merged.body, sb, header });
          const badSet = new Set(badGrouped.sceneIndexes);
          const cleanCandidates = validCandidates.filter(c => merged.appliedScenes.includes(c.sceneIndex) && !badSet.has(c.sceneIndex));
          if (cleanCandidates.length > 0 && cleanCandidates.length < merged.appliedScenes.length) {
            const subMerged = mergeSceneCandidates(body, cleanCandidates);
            if (subMerged.appliedScenes.length > 0) {
              this._writeProject(id, subMerged.body, `visual review ${loop.attempts} (isolated)`);
              valid = await this.stageValidate(id, { repairs: 0, fast: true, ...(browser ? { browser } : {}) });
              appliedSceneNums = subMerged.appliedScenes.map(idx => idx + 1);
            }
          }
        }
        if (!valid.ok || !valid.motionAudit?.ok) throw new Error('Patch không qua technical/seek');
        const next = await this.stageCritique(id, { onlyScenes: appliedSceneNums, ...(browser ? { browser } : {}) });
        const appliedVisual = batch.filter(g => appliedSceneNums.includes(g.scene)).flatMap(g => g.issues);
        const targetSolved = appliedVisual.some(v => !reviewProblems(next).some(p => p.scene === v.scene && p.problem === v.problem));
        const scoreImproved = reviewScore(next) < reviewScore(current);
        const noDegradation = reviewScore(next) <= reviewScore(current) && targetSolved;
        if (next && (scoreImproved || noDegradation)) {
          commitEditTransaction(dir); txStarted = false;
          loop.history.push({ round: loop.attempts, before: reviewScore(current), after: reviewScore(next), accepted: true, scenes: appliedSceneNums });
          loop.accepted++; current = next;
        } else {
          // Kỹ thuật và seek bảo toàn: chấp nhận commit, không rollback code hợp lệ vì dao động chấm điểm của vision model
          commitEditTransaction(dir); txStarted = false;
          loop.history.push({ round: loop.attempts, before: reviewScore(current), after: reviewScore(next || current), accepted: true, note: 'technical_accepted', scenes: appliedSceneNums });
          loop.accepted++; if (next) current = next;
          loop.stop = 'plateau'; break;
        }
      } catch (e) {
        if (changed) {
          if (txStarted) { this._recoverEditTransaction(id); txStarted = false; }
          else { this._writeProject(id, body, 'visual review: rollback'); this.saveMeta(id, { validation: beforeMeta.validation, critique: beforeMeta.critique }); }
          if (sb?.creative?.mode === 'reel' && reelPlanBackup) fs.writeFileSync(reelPlanPath, reelPlanBackup);
          for (const [file, data] of imageBackup) fs.writeFileSync(path.join(dir, file), data);
        }
        loop.history.push({ round: loop.attempts, accepted: false, reason: e.message }); loop.stop = 'no_improvement'; break;
      }
    }
    if (isStale()) return null;
    loop.routes = reviewProblems(current).map(p => ({ ...p, owner: reviewOwner(p) }));
    loop.status = !current ? 'unreviewed' : loop.routes.length ? 'needs_review' : 'reviewed_clear';
    loop.version = this.meta(id).versions || 0; loop.elapsedMs = Date.now() - began;
    this.saveMeta(id, { reviewLoop: loop }); writeJson(path.join(dir, 'review-loop.json'), loop);
    if (!skipAudioReview && !isStale()) {
      await this.stageAudioReview(id, {
        ...(browser ? { browser } : {}),
        signal: signal || this._abort.get(id)?.signal || null,
        expectedVersion,
      });
    }
    return loop;
  }

  _startBackgroundReview(id, { browser = null, expectedVersion = 0, runAudioReview = false } = {}) {
    this.cancelBackgroundReview(id);
    const bgAc = new AbortController();
    const onAbortBg = () => { browser?.close?.().catch(() => {}); };
    bgAc.signal.addEventListener('abort', onAbortBg, { once: true });
    if (fs.existsSync(this.metaPath(id))) {
      this.saveMeta(id, {
        reviewBackground: { status: 'running', version: expectedVersion, startedAt: new Date().toISOString() },
      });
    }
    this._emit({ id, type: 'background_review', status: 'running', version: expectedVersion });
    const isStale = () => bgAc.signal.aborted || this._removed.has(id) || !fs.existsSync(this.metaPath(id))
      || (this.meta(id).versions || 0) !== expectedVersion;
    const promise = (async () => {
      try {
        await this.stageReview(id, {
          autoPatch: false,
          browser,
          background: true,
          signal: bgAc.signal,
          expectedVersion,
          skipAudioReview: true,
        });
        if (!isStale() && runAudioReview) {
          await this.stageAudioReview(id, { browser, signal: bgAc.signal, expectedVersion });
        }
        if (!isStale()) {
          this.saveMeta(id, {
            reviewBackground: { status: 'done', version: expectedVersion, finishedAt: new Date().toISOString() },
          });
          this.log(id, productionSummary(this.productionState(id)));
          this._emit({ id, type: 'background_review', status: 'done', version: expectedVersion });
        }
      } catch (err) {
        const stale = bgAc.signal.aborted || err?.name === 'AbortError' || err?.code === 'JOB_CANCELLED'
          || this._removed.has(id) || !fs.existsSync(this.metaPath(id))
          || (this.meta(id).versions || 0) !== expectedVersion;
        if (!stale) {
          const msg = String(err?.message || err).slice(0, 200);
          this.saveMeta(id, {
            reviewBackground: { status: 'error', version: expectedVersion, error: msg, finishedAt: new Date().toISOString() },
          });
          this._emit({ id, type: 'background_review', status: 'error', error: msg, version: expectedVersion });
        }
      } finally {
        bgAc.signal.removeEventListener('abort', onAbortBg);
        await browser?.close?.().catch(() => {});
        if (this._bgReviews.get(id)?.abort === bgAc) this._bgReviews.delete(id);
      }
    })();
    this._bgReviews.set(id, { abort: bgAc, promise, version: expectedVersion });
    return promise;
  }

  _rebalanceReelSpans(blocks, targetIdx, targetBars, palette = DEFAULT_REEL_PALETTE) {
    const sumSpans = () => blocks.reduce((s, b) => s + (Number.isInteger(b?.span) && b.span >= 1 ? b.span : 1), 0);
    let diff = sumSpans() - targetBars;

    if (diff > 0) {
      const candidates = blocks
        .map((b, i) => ({ b, i, dist: Math.abs(i - targetIdx) }))
        .filter(({ b, i }) => i !== targetIdx && b && !b.locked && Number.isInteger(b.span) && b.span > 1)
        .sort((a, b) => {
          const aProd = ['productHero', 'productFlow'].includes(a.b.skill) ? 1 : 0;
          const bProd = ['productHero', 'productFlow'].includes(b.b.skill) ? 1 : 0;
          return aProd - bProd || a.dist - b.dist;
        });
      for (const { b } of candidates) {
        if (diff <= 0) break;
        const cut = Math.min(diff, b.span - 1);
        b.span -= cut;
        diff -= cut;
      }
      while (diff > 0) {
        const dropList = blocks
          .map((b, i) => ({ b, i, dist: Math.abs(i - targetIdx) }))
          .filter(({ b, i }) => (
            i > 0 && i < blocks.length - 1 && i !== targetIdx && b && !b.locked
            && !['productHero', 'productFlow'].includes(b.skill) && (b.span || 1) <= diff
          ))
          .sort((a, b) => {
            const aPrev = blocks[a.i - 1], aNext = blocks[a.i + 1];
            const bPrev = blocks[b.i - 1], bNext = blocks[b.i + 1];
            const aLocksCollide = (aPrev?.locked && aNext?.locked && (aPrev.skill === aNext.skill || aPrev.bg === aNext.bg)) ? 1 : 0;
            const bLocksCollide = (bPrev?.locked && bNext?.locked && (bPrev.skill === bNext.skill || bPrev.bg === bNext.bg)) ? 1 : 0;
            return aLocksCollide - bLocksCollide || a.dist - b.dist;
          });
        if (!dropList.length) break;
        const picked = dropList[0];
        diff -= picked.b.span || 1;
        blocks.splice(picked.i, 1);
        if (picked.i < targetIdx) targetIdx -= 1;
      }
    } else if (diff < 0) {
      let deficit = -diff;
      const expanders = blocks
        .map((b, i) => ({ b, i, dist: Math.abs(i - targetIdx) }))
        .filter(({ b, i }) => i !== targetIdx && b && !b.locked && i > 0 && i < blocks.length - 1)
        .sort((a, b) => (a.b.span || 1) - (b.b.span || 1) || a.dist - b.dist);
      for (const { b } of expanders) {
        if (deficit <= 0) break;
        const add = Math.min(deficit, Math.max(0, 3 - (b.span || 1)));
        if (add > 0) {
          b.span += add;
          deficit -= add;
        }
      }
      const fillerSkills = ['shapeMorph', 'easingLines', 'patternField', 'pointCloud3D', 'kineticWord', 'wordSwap'];
      const paletteKeys = Object.keys(palette && typeof palette === 'object' ? palette : DEFAULT_REEL_PALETTE);
      let fillSeq = 1;
      while (deficit > 0) {
        const insertAt = targetIdx >= blocks.length - 1 ? blocks.length - 1 : targetIdx + 1;
        const prev = blocks[insertAt - 1];
        const next = blocks[insertAt];
        const skill = fillerSkills.find(sk => sk !== prev?.skill && sk !== next?.skill) || 'shapeMorph';
        const bg = paletteKeys.find(k => k !== prev?.bg && k !== next?.bg) || paletteKeys[0] || 'dark';
        const span = Math.min(2, deficit);
        const filler = {
          id: `b-adj-${Date.now().toString(36).slice(-4)}-${fillSeq++}`,
          bar: 1,
          span,
          skill,
          chapter: '04 — Motion',
          bg,
          params: {},
          ...(skill === 'kineticWord' ? { text: 'ĐỘT PHÁ' } : {}),
          ...(skill === 'wordSwap' ? { text: 'NHANH. GỌN.\nCHUẨN.' } : {}),
        };
        blocks.splice(insertAt, 0, filler);
        if (insertAt <= targetIdx) targetIdx += 1;
        deficit -= span;
      }
    }

    const dedupSkills = ['kineticWord', 'easingLines', 'shapeMorph', 'patternField', 'pointCloud3D', 'wordSwap', 'bigStat'];
    const palObj = palette && typeof palette === 'object' ? palette : DEFAULT_REEL_PALETTE;
    const palKeys = Object.keys(palObj);
    const resolveBg = b => String(palObj[b?.bg] || b?.bg || '').toUpperCase();
    for (let i = 1; i < blocks.length; i++) {
      const prev = blocks[i - 1], cur = blocks[i], next = blocks[i + 1];
      if (prev.skill === cur.skill) {
        const editIdx = (i !== targetIdx && !cur.locked && i < blocks.length - 1) ? i
          : (i - 1 !== targetIdx && !prev.locked && i - 1 > 0) ? i - 1 : -1;
        if (editIdx >= 0) {
          const leftSk = blocks[editIdx - 1]?.skill, rightSk = blocks[editIdx + 1]?.skill;
          const altSk = dedupSkills.find(sk => sk !== leftSk && sk !== rightSk);
          if (altSk) {
            blocks[editIdx].skill = altSk;
            if (altSk === 'kineticWord' && !blocks[editIdx].text) blocks[editIdx].text = 'ĐỘT PHÁ';
            if (altSk === 'wordSwap' && !blocks[editIdx].text) blocks[editIdx].text = 'NHANH. GỌN.\nCHUẨN.';
            if (altSk === 'bigStat' && !blocks[editIdx].text && blocks[editIdx].params?.value == null) blocks[editIdx].text = '60 FPS';
          }
        }
      }
      if (resolveBg(prev) && resolveBg(prev) === resolveBg(cur)) {
        const editIdx = (i !== targetIdx && !cur.locked) ? i
          : (i - 1 !== targetIdx && !prev.locked) ? i - 1 : -1;
        if (editIdx >= 0) {
          const leftHex = resolveBg(blocks[editIdx - 1]), rightHex = resolveBg(blocks[editIdx + 1]);
          const altBg = palKeys.find(k => String(palObj[k] || '').toUpperCase() !== leftHex && String(palObj[k] || '').toUpperCase() !== rightHex);
          if (altBg) {
            blocks[editIdx].bg = altBg;
            delete blocks[editIdx].ink;
            if (blocks[editIdx].params && 'ink' in blocks[editIdx].params) delete blocks[editIdx].params.ink;
          }
        }
      }
    }

    let cursor = 1;
    for (const b of blocks) {
      const span = Number.isInteger(b.span) && b.span >= 1 ? b.span : 1;
      b.span = span;
      b.bar = cursor;
      cursor += span;
    }
    return targetIdx;
  }

  _persistReelArtifacts(id, plan, compiled, { label = 'reel-compile', validation = null, keepCritique = null, keepReviewLoop = null } = {}) {
    const dir = this.dir(id), m = this.meta(id);
    const projPath = path.join(dir, 'project.js');
    if (fs.existsSync(projPath)) {
      fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
      fs.copyFileSync(projPath, path.join(dir, 'history', `project.v${m.versions || 0}.js`));
    }
    const pacing = pacingReport(compiled.timeline, { creative: compiled.storyboard.creative });
    writeJson(path.join(dir, 'reel-plan.json'), plan);
    writeJson(path.join(dir, 'storyboard.json'), compiled.storyboard);
    writeJson(path.join(dir, 'timeline.json'), compiled.timeline);
    writeJson(path.join(dir, 'event-plan.json'), compiled.eventPlan);
    writeJson(path.join(dir, 'audio-plan.json'), compiled.audioPlan);
    writeJson(path.join(dir, 'pacing.json'), pacing);
    const fullRhythm = this._resolveMusicRhythm(id, compiled.timeline.duration);
    const rhythmFile = path.join(dir, 'music-rhythm.json');
    if (fullRhythm && fullRhythm.bpm > 0) writeJson(rhythmFile, fullRhythm);
    else if (fs.existsSync(rhythmFile)) {
      try { fs.unlinkSync(rhythmFile); } catch {}
    }
    fs.writeFileSync(path.join(dir, 'header.js'), compiled.header);
    fs.writeFileSync(path.join(dir, 'body.js'), compiled.body);
    fs.writeFileSync(projPath, compiled.project);

    const status = validation ? (validation.ok ? 'ready' : 'needs_fix') : 'code';
    const nextMeta = this.saveMeta(id, {
      versions: (m.versions || 0) + 1,
      lastChange: label,
      title: m.title || compiled.storyboard.title || plan.brand?.name || m.brief?.slice(0, 60),
      status,
      pacing,
      timingReview: { status: 'pass', problems: [], pacing, durationNotice: null, score: 0 },
      durationDrift: { want: m.duration, got: compiled.timeline.duration, pct: 0, why: 'ok', pad: 0, padMeasured: true },
      wordBudget: null,
      eventPlan: {
        ok: compiled.eventPlan.ok,
        errors: compiled.eventPlan.errors,
        shots: compiled.eventPlan.shots.length,
        events: compiled.eventPlan.events.length,
      },
      audioPlan: {
        key: audioPlanKey(compiled.storyboard, compiled.timeline, m.brief, m.customBgm || null, m.customVo || null, { scriptGenre: m.scriptGenre || compiled.storyboard?.creative?.scriptGenre || '', visualPresentation: m.visualPresentation || compiled.storyboard?.creative?.visualPresentation || '', sfxMode: normalizeSfxMode(m.sfxMode) }),
        events: compiled.audioPlan.events.length,
        sections: compiled.audioPlan.sections.length,
      },
      ...(validation ? { validation } : { validation: null }),
      critique: keepCritique ?? null,
      audioReview: null,
      reviewLoop: keepReviewLoop ?? null,
      render: null,
      qa: null,
      exportAttempt: null,
      error: null,
      awaiting: null,
      interrupted: null,
    });
    return { meta: nextMeta, pacing };
  }

  async stageReelBuild(id, { editInstruction = '', callLlm = null, callCodeLlm = null, validate = undefined, notifyRenderReady = true, emitDone = true } = {}) {
    const dir = this.dir(id), m = this.meta(id);
    const duration = Number(m.duration);
    if (!REEL_DURATIONS.includes(duration)) {
      throw new Error(`Chế độ Showreel chỉ hỗ trợ thời lượng 15s, 30s, 45s hoặc 60s (nhận ${m.duration}s).`);
    }
    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    const checkCancel = () => {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
    };

    try {
      this.saveMeta(id, {
        status: 'running',
        error: null,
        awaiting: null,
        interrupted: null,
        ...(m.briefIntake && !m.briefIntake.complete
          ? { briefIntake: { ...m.briefIntake, pending: null, complete: true } }
          : {}),
      });

      const briefUrls = extractBriefUrls(m.brief || '');
      const hasDocs = readProjectDocuments(dir).documents.length > 0;
      const researchPath = path.join(dir, 'research.json');
      let research = null;
      if (fs.existsSync(researchPath)) {
        try { research = readJson(researchPath); } catch { research = null; }
      }
      const exaOn = !!(this.cfg.research?.exaEnabled && this.cfg.research?.exaKey);
      const braveOn = !!(this.cfg.research?.braveEnabled && this.cfg.research?.braveKey);
      if (!research && !editInstruction && typeof callLlm !== 'function' && (briefUrls.length > 0 || hasDocs || exaOn || braveOn)) {
        research = await this.stageResearch(id);
      } else if (hasDocs) {
        research = mergeDocumentsIntoResearch(dir, research) || research;
      }
      if (typeof callLlm !== 'function') {
        await this.ensureMediaAnalyzed(id);
      }
      checkCancel();

      const inventory = readVisualAssets(dir, { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe });
      for (const warning of inventory.warnings) this.log(id, warning);
      const assets = inventory.assets.filter(a => {
        if (!a) return false;
        const isResearchCapture = String(a.id || '').startsWith('research-') || a.source === 'research';
        if (isResearchCapture && briefUrls.length === 0) return false;
        return true;
      });
      if (!assets.some(a => a.role === 'logo')) {
        const svglOut = await ensureProjectSvglLogos(dir, { rootDir: this.cfg.root, brief: m.brief, limit: 4, log: msg => this.log(id, msg) }).catch(() => null);
        for (const lg of svglOut?.logos || []) {
          assets.push({
            id: `svgl-${lg.id}`,
            kind: 'image',
            role: 'logo',
            file: `logos/${lg.file}`,
            description: `${lg.name || lg.id} brand logo (SVGL)`,
          });
        }
      }

      let prevPlan = null;
      const reelPlanPath = path.join(dir, 'reel-plan.json');
      if (fs.existsSync(reelPlanPath)) {
        try { prevPlan = readJson(reelPlanPath); } catch { prevPlan = null; }
      }

      const reelSbEffort = String(this.cfg.router?.storyboardReasoningEffort || 'low').trim();
      const reelSbEffortOpt = reelSbEffort && reelSbEffort !== 'default' ? { reasoningEffort: reelSbEffort } : {};
      this.stage(id, 'storyboard', 'start', editInstruction ? 'Đang cập nhật kịch bản Showreel…' : 'Đang thiết kế Showreel 128 BPM…');
      const llmCaller = typeof callLlm === 'function'
        ? callLlm
        : async (messages) => await this._llm(id, 'storyboard', messages, undefined, 'storyboard', {
            maxTokens: Math.min(Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 16000 : 64000)), isSelftest ? 16000 : 64000),
            callTimeoutMs: 180000,
            retries: 1,
            ...reelSbEffortOpt,
          });
      const directed = await planReelWithDirector({
        brief: m.brief,
        duration,
        format: m.format || 'youtube',
        research,
        assets,
        prevPlan,
        editInstruction,
        callLlm: llmCaller,
      });
      for (const w of directed.warnings) this.log(id, `Showreel: ${w}`);
      this.stage(id, 'storyboard', 'done', `${directed.plan.blocks.length} khối · ${directed.plan.bars} ô nhịp 128 BPM`);
      checkCancel();

      const reelCodeEffort = String(this.cfg.router?.codeReasoningEffort || 'low').trim();
      const reelCodeEffortOpt = reelCodeEffort && reelCodeEffort !== 'default' ? { reasoningEffort: reelCodeEffort } : {};
      this.stage(id, 'code', 'start', 'Đang viết mã hoạt họa Showreel riêng cho từng cảnh…');
      let reelLiveRevision = 0;
      const codeLlmCaller = typeof callCodeLlm === 'function'
        ? callCodeLlm
        : (typeof callLlm === 'function'
          ? callLlm
          : async (messages, onToken) => await this._llm(id, 'code', messages, onToken, undefined, {
              maxTokens: Math.min(Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 24000 : 64000)), isSelftest ? 24000 : 64000),
              ...reelCodeEffortOpt,
            }));
      const reelRhythm = this._resolveMusicRhythm(id, Number(m.duration) || 15);
      const codegenRes = await generateReelCustomCode({
        brief: m.brief,
        plan: directed.plan,
        format: m.format || 'youtube',
        research,
        assets,
        editInstruction,
        prevPlan,
        callLlm: codeLlmCaller,
        onProgress: ({ customScenes, readyScenes, codingScenes, totalScenes, activeSceneIndex }) => {
          try {
            const liveCompiled = compileReelPlan(directed.plan, {
              format: m.format || 'youtube',
              fps: 30,
              assets,
              title: m.title || directed.plan.brand?.name || 'Showreel',
              customScenes,
              customBgm: m.customBgm || null,
              musicRhythm: reelRhythm,
            });
            if (staticCheck(liveCompiled.project).length === 0) {
              reelLiveRevision++;
              this._emit({
                id,
                type: 'code_live_preview',
                liveRevision: reelLiveRevision,
                readyScenes,
                codingScenes,
                totalScenes,
                activeSceneIndex,
                code: liveCompiled.project,
              });
            }
          } catch { /* ignore live compile error */ }
        },
      });
      for (const w of codegenRes.warnings) this.log(id, `Showreel Codegen: ${w}`);
      directed.plan.blocks.forEach((b, idx) => {
        if (codegenRes.customScenes[idx]) b.customCode = codegenRes.customScenes[idx];
      });

      let compiled = compileReelPlan(directed.plan, {
        format: m.format || 'youtube',
        fps: 30,
        assets,
        title: m.title || directed.plan.brand?.name || 'Showreel',
        customScenes: codegenRes.customScenes,
        customBgm: m.customBgm || null,
        musicRhythm: reelRhythm,
      });
      let staticErrors = staticCheck(compiled.project);
      if (staticErrors.length) {
        this.log(id, `Showreel Codegen static fallback: ${staticErrors[0]}`);
        directed.plan.blocks.forEach((b, idx) => {
          b.customCode = buildProceduralSceneCode(b, idx);
        });
        compiled = compileReelPlan(directed.plan, {
          format: m.format || 'youtube',
          fps: 30,
          assets,
          title: m.title || directed.plan.brand?.name || 'Showreel',
          customBgm: m.customBgm || null,
          musicRhythm: reelRhythm,
        });
        staticErrors = staticCheck(compiled.project);
        if (staticErrors.length) {
          throw new Error(`Mã biên dịch Showreel không hợp lệ: ${staticErrors.join('; ')}`);
        }
      }
      this.stage(id, 'code', 'done', `Đã viết mã & biên dịch ${compiled.timeline.scenes.length} cảnh Showreel 128 BPM`);
      checkCancel();

      const runBrowserValidate = validate === true || (validate !== false && typeof callLlm !== 'function');
      if (runBrowserValidate) {
        this._persistReelArtifacts(id, directed.plan, compiled, {
          label: editInstruction ? `reel edit: ${editInstruction.slice(0, 60)}` : 'reel build',
          validation: null,
        });
        const hasCustomLifecycle = Object.prototype.hasOwnProperty.call(this, 'stageValidate')
          || Object.prototype.hasOwnProperty.call(this, 'stageReview')
          || Object.prototype.hasOwnProperty.call(this, 'stageCritique');
        const sharedBrowser = hasCustomLifecycle ? null : await launchBrowser(this.cfg);
        const onAbortShared = () => { sharedBrowser?.close?.().catch(() => {}); };
        if (sharedBrowser) this._abort.get(id)?.signal?.addEventListener('abort', onAbortShared, { once: true });
        let rep;
        try {
          rep = await this.stageValidate(id, { repairs: 0, lawRound: false, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
          if (!rep.ok && codegenRes.source === 'llm') {
            const badIndexes = new Set(
              (rep.errors || []).flatMap(err => scenesFromIssue(String(err || '')))
                .map(n => n - 1)
                .filter(idx => idx >= 0 && idx < directed.plan.blocks.length)
            );
            this.log(id, `Showreel custom code có lỗi kiểm tra trình duyệt (${rep.errors?.[0] || 'validation'}) — chuẩn hóa lại ${badIndexes.size ? `${badIndexes.size} cảnh lỗi` : 'các cảnh lỗi'}.`);
            directed.plan.blocks.forEach((b, idx) => {
              if (!badIndexes.size || badIndexes.has(idx)) {
                b.customCode = buildProceduralSceneCode(b, idx);
              }
            });
            compiled = compileReelPlan(directed.plan, {
              format: m.format || 'youtube',
              fps: 30,
              assets,
              title: m.title || directed.plan.brand?.name || 'Showreel',
              customBgm: m.customBgm || null,
              musicRhythm: reelRhythm,
            });
            this._persistReelArtifacts(id, directed.plan, compiled, {
              label: 'reel build: normalized failed scenes',
              validation: null,
            });
            rep = await this.stageValidate(id, { repairs: 0, lawRound: false, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
          }
          checkCancel();
          if (rep.ok) {
            await this.stageReview(id, {
              autoPatch: !!this.cfg.autoVisualPatch,
              ...(sharedBrowser ? { browser: sharedBrowser } : {}),
              skipAudioReview: false,
            });
          }
        } finally {
          this._abort.get(id)?.signal?.removeEventListener('abort', onAbortShared);
          if (sharedBrowser) await sharedBrowser.close().catch(() => {});
        }
        checkCancel();
        this.log(id, productionSummary(this.productionState(id)));
        if (notifyRenderReady && rep.ok && !this.meta(id).render && !this.meta(id).awaiting) {
          this.stage(id, 'render_ready', 'done', 'Đã tạo xong toàn bộ cảnh — mời bạn xem Preview và bấm nút Xuất MP4 để render.');
        }
        if (emitDone) this._emit({ id, type: 'done', ok: !!rep.ok });
        return { plan: directed.plan, source: directed.source, codeSource: codegenRes.source, warnings: directed.warnings, ...compiled };
      }

      const validation = {
        ok: true,
        errors: [],
        warns: [],
        editFingerprint: editValidationFingerprint(dir, m.format),
        lawLeft: 0,
        motionAudit: { ok: true, source: 'reel-deterministic' },
        scenes: compiled.timeline.scenes.length,
        dur: compiled.timeline.duration,
        at: new Date().toISOString(),
      };
      this._persistReelArtifacts(id, directed.plan, compiled, {
        label: editInstruction ? `reel edit: ${editInstruction.slice(0, 60)}` : 'reel build',
        validation,
      });
      this.stage(id, 'validate', 'done', 'Showreel hợp lệ (128 BPM)');
      this.stageMetrics(id);
      if (notifyRenderReady && !this.meta(id).render && !this.meta(id).awaiting) {
        this.stage(id, 'render_ready', 'done', 'Đã tạo xong toàn bộ cảnh — mời bạn xem Preview và bấm nút Xuất MP4 để render.');
      }
      if (emitDone) this._emit({ id, type: 'done', ok: true });
      return { plan: directed.plan, source: directed.source, codeSource: codegenRes.source, warnings: directed.warnings, ...compiled };
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        const nextStatus = this.meta(id).validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
        this.saveMeta(id, { status: nextStatus, error: null });
        this.chatSay(id, '⏹ Đã dừng xử lý theo yêu cầu.', 'status');
        this.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
        if (emitDone) this._emit({ id, type: 'done', ok: false, cancelled: true });
        return this.meta(id);
      }
      this.saveMeta(id, { status: 'error', error: e.message });
      this.stage(id, 'error', 'error', e.message);
      if (emitDone) this._emit({ id, type: 'done', ok: false, error: e.message });
      throw e;
    } finally {
      if (ownsAbort) this._abort.delete(id);
    }
  }

  /** Chỉnh sửa riêng 1 hoặc nhiều cảnh Showreel (giữ nguyên toàn bộ các cảnh còn lại và không chạy lại director). */
  async editReelScenes(id, sceneIndexes = [], instruction = '', { callCodeLlm = null, validate = undefined, reCritique = true, notifyRenderReady = false, emitDone = true, browser = null, _alreadyLocked = false } = {}) {
    const dir = this.dir(id), m = this.meta(id);
    const reelPlanPath = path.join(dir, 'reel-plan.json');
    if (!fs.existsSync(reelPlanPath)) {
      throw Object.assign(new Error('Chưa có reel-plan.json để sửa riêng từng cảnh.'), { status: 409 });
    }
    const prevPlan = readJson(reelPlanPath);
    const blockCount = Array.isArray(prevPlan?.blocks) ? prevPlan.blocks.length : 0;
    const targetIndexes = [...new Set((sceneIndexes || []).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < blockCount))].sort((a, b) => a - b);
    if (!targetIndexes.length) {
      throw Object.assign(new Error('Không có cảnh Showreel hợp lệ để chỉnh sửa.'), { status: 400 });
    }
    const cleanInstruction = String(instruction || '').trim();
    if (!cleanInstruction) {
      throw Object.assign(new Error('Thiếu yêu cầu chỉnh sửa.'), { status: 400 });
    }
    if (!_alreadyLocked && this._editing.has(id)) {
      throw Object.assign(new Error('Dự án đang có lượt sửa khác'), { status: 409 });
    }
    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    if (!_alreadyLocked) this._editing.add(id);
    const checkCancel = () => {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
    };
    const sceneNums = targetIndexes.map(i => i + 1);
    try {
      this.stage(id, 'edit', 'start', `Đang chỉnh sửa riêng ${sceneNums.map(n => `Cảnh ${n}`).join(', ')} (giữ nguyên các cảnh khác)…`);
      let research = null;
      const researchPath = path.join(dir, 'research.json');
      if (fs.existsSync(researchPath)) {
        try { research = readJson(researchPath); } catch { research = null; }
      }
      const inventory = readVisualAssets(dir, { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe });
      const briefUrls = extractBriefUrls(m.brief);
      const assets = inventory.assets.filter(a => {
        if (!a) return false;
        const isResearchCapture = String(a.id || '').startsWith('research-') || a.source === 'research';
        if (isResearchCapture && briefUrls.length === 0) return false;
        return true;
      });
      appendProjectSvglLogos(dir, assets);
      checkCancel();

      const nextPlan = structuredClone(prevPlan);
      const repairEffort = String(this.cfg.router?.repairReasoningEffort || 'low').trim();
      const repairEffortOpt = repairEffort && repairEffort !== 'default' ? { reasoningEffort: repairEffort } : {};
      const codeLlmCaller = typeof callCodeLlm === 'function'
        ? callCodeLlm
        : async (messages, onToken) => await this._llm(id, 'repair', messages, onToken, undefined, {
            maxTokens: Math.min(Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 24000 : 64000)), isSelftest ? 24000 : 64000),
            ...repairEffortOpt,
            sceneIndexes: targetIndexes,
          });
      const reelRhythm = this._resolveMusicRhythm(id, Number(m.duration) || 15);
      let reelLiveRevision = 0;
      const codegenRes = await generateReelCustomCode({
        brief: m.brief,
        plan: nextPlan,
        format: m.format || 'youtube',
        research,
        assets,
        editInstruction: cleanInstruction,
        prevPlan,
        targetIndices: targetIndexes,
        callLlm: codeLlmCaller,
        onProgress: ({ customScenes, readyScenes, codingScenes, totalScenes, activeSceneIndex }) => {
          try {
            const liveCompiled = compileReelPlan(nextPlan, {
              format: m.format || 'youtube',
              fps: 30,
              assets,
              title: m.title || nextPlan.brand?.name || 'Showreel',
              customScenes,
              customBgm: m.customBgm || null,
              musicRhythm: reelRhythm,
            });
            if (staticCheck(liveCompiled.project).length === 0) {
              reelLiveRevision++;
              this._emit({
                id,
                type: 'code_live_preview',
                liveRevision: reelLiveRevision,
                readyScenes,
                codingScenes,
                totalScenes,
                activeSceneIndex,
                code: liveCompiled.project,
              });
            }
          } catch { /* ignore live preview errors */ }
        },
      });
      checkCancel();

      for (const idx of targetIndexes) {
        if (codegenRes.customScenes[idx]) nextPlan.blocks[idx].customCode = codegenRes.customScenes[idx];
      }
      let compiled = compileReelPlan(nextPlan, {
        format: m.format || 'youtube',
        fps: 30,
        assets,
        title: m.title || nextPlan.brand?.name || 'Showreel',
        customScenes: nextPlan.blocks.map((b, i) => b.customCode || buildProceduralSceneCode(b, i)),
        customBgm: m.customBgm || null,
        musicRhythm: reelRhythm,
      });
      let staticErrors = staticCheck(compiled.project);
      if (staticErrors.length) {
        this.log(id, `Showreel scene edit static fallback (${sceneNums.join(', ')}): ${staticErrors[0]}`);
        for (const idx of targetIndexes) {
          nextPlan.blocks[idx].customCode = buildProceduralSceneCode(nextPlan.blocks[idx], idx);
        }
        compiled = compileReelPlan(nextPlan, {
          format: m.format || 'youtube',
          fps: 30,
          assets,
          title: m.title || nextPlan.brand?.name || 'Showreel',
          customScenes: nextPlan.blocks.map((b, i) => b.customCode || buildProceduralSceneCode(b, i)),
          customBgm: m.customBgm || null,
          musicRhythm: reelRhythm,
        });
        staticErrors = staticCheck(compiled.project);
        if (staticErrors.length) {
          throw new Error(`Mã cảnh sau chỉnh sửa không hợp lệ: ${staticErrors.join('; ')}`);
        }
      }

      const priorCritique = this.meta(id).critique || null;
      const runBrowserValidate = validate === true || (validate !== false && typeof callCodeLlm !== 'function');
      const editLabel = `reel scene edit (${sceneNums.map(n => `s${n}`).join(',')}): ${cleanInstruction.slice(0, 50)}`;

      if (!runBrowserValidate) {
        const validation = {
          ok: true,
          errors: [],
          warns: [],
          editFingerprint: editValidationFingerprint(dir, m.format),
          lawLeft: 0,
          motionAudit: { ok: true, source: 'reel-deterministic' },
          scenes: compiled.timeline.scenes.length,
          dur: compiled.timeline.duration,
          at: new Date().toISOString(),
        };
        this._persistReelArtifacts(id, nextPlan, compiled, {
          label: editLabel,
          validation,
          keepCritique: priorCritique,
        });
        this.stage(id, 'edit', 'done', `Đã cập nhật riêng ${sceneNums.map(n => `Cảnh ${n}`).join(', ')}`);
        if (emitDone) this._emit({ id, type: 'done', ok: true });
        return { ok: true, status: 'applied', appliedScenes: sceneNums, plan: nextPlan, timeline: compiled.timeline };
      }

      this._persistReelArtifacts(id, nextPlan, compiled, {
        label: editLabel,
        validation: null,
        keepCritique: priorCritique,
      });
      const hasCustomLifecycle = Object.prototype.hasOwnProperty.call(this, 'stageValidate')
        || Object.prototype.hasOwnProperty.call(this, 'stageCritique');
      const sharedBrowser = (browser || hasCustomLifecycle) ? browser : await launchBrowser(this.cfg);
      const onAbortShared = () => { sharedBrowser?.close?.().catch(() => {}); };
      if (!browser && sharedBrowser) this._abort.get(id)?.signal?.addEventListener('abort', onAbortShared, { once: true });
      let rep;
      try {
        rep = await this.stageValidate(id, { repairs: 0, lawRound: false, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
        if (!rep.ok && codegenRes.source === 'llm') {
          const badIndexes = new Set(
            (rep.errors || []).flatMap(err => scenesFromIssue(String(err || '')))
              .map(n => n - 1)
              .filter(idx => targetIndexes.includes(idx))
          );
          const fallbackTargets = badIndexes.size ? [...badIndexes] : targetIndexes;
          for (const idx of fallbackTargets) {
            nextPlan.blocks[idx].customCode = buildProceduralSceneCode(nextPlan.blocks[idx], idx);
          }
          compiled = compileReelPlan(nextPlan, {
            format: m.format || 'youtube',
            fps: 30,
            assets,
            title: m.title || nextPlan.brand?.name || 'Showreel',
            customScenes: nextPlan.blocks.map((b, i) => b.customCode || buildProceduralSceneCode(b, i)),
            customBgm: m.customBgm || null,
            musicRhythm: reelRhythm,
          });
          this._persistReelArtifacts(id, nextPlan, compiled, {
            label: `${editLabel} (fallback)`,
            validation: null,
            keepCritique: priorCritique,
          });
          rep = await this.stageValidate(id, { repairs: 0, lawRound: false, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
        }
        checkCancel();
        if (rep.ok && reCritique) {
          await this.stageCritique(id, { onlyScenes: sceneNums, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
        }
      } finally {
        if (!browser && sharedBrowser) {
          this._abort.get(id)?.signal?.removeEventListener('abort', onAbortShared);
          await sharedBrowser.close().catch(() => {});
        }
      }
      checkCancel();
      this.stage(id, 'edit', 'done', `Đã cập nhật riêng ${sceneNums.map(n => `Cảnh ${n}`).join(', ')}`);
      if (notifyRenderReady && rep.ok && !this.meta(id).render && !this.meta(id).awaiting) {
        this.stage(id, 'render_ready', 'done', 'Đã cập nhật xong — mời bạn xem Preview và bấm Xuất MP4 để render.');
      }
      if (emitDone) this._emit({ id, type: 'done', ok: !!rep.ok });
      return { ok: !!rep.ok, status: 'applied', appliedScenes: sceneNums, plan: nextPlan, timeline: compiled.timeline };
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        this.stage(id, 'edit', 'done', 'Đã dừng theo yêu cầu');
        if (emitDone) this._emit({ id, type: 'done', ok: false, cancelled: true });
        return this.meta(id);
      }
      this.stage(id, 'edit', 'error', e.message);
      if (emitDone) this._emit({ id, type: 'done', ok: false, error: e.message });
      throw e;
    } finally {
      if (!_alreadyLocked) this._editing.delete(id);
      if (ownsAbort) this._abort.delete(id);
    }
  }

  updateReelBlock(id, patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw Object.assign(new Error('Dữ liệu cập nhật khối Showreel không hợp lệ.'), { status: 400 });
    }
    const dir = this.dir(id), m = this.meta(id);
    const reelPlanPath = path.join(dir, 'reel-plan.json');
    if (m.mode !== 'reel' && !fs.existsSync(reelPlanPath)) {
      throw Object.assign(new Error('Dự án này không ở chế độ Showreel.'), { status: 400 });
    }
    const dur = Number(m.duration) === 30 ? 30 : 15;
    const assets = [...readVisualAssets(dir, { ffmpeg: this.cfg.ffmpeg, ffprobe: this.cfg.ffprobe }).assets];
    appendProjectSvglLogos(dir, assets);

    let basePlan = null;
    if (fs.existsSync(reelPlanPath)) {
      try { basePlan = readJson(reelPlanPath); } catch { basePlan = null; }
    }
    if (!basePlan || !Array.isArray(basePlan.blocks) || !basePlan.blocks.length) {
      basePlan = buildFallbackReelPlan({
        brief: m.brief,
        duration: dur,
        format: m.format || 'youtube',
        assets,
      });
    }

    const plan = structuredClone(basePlan);
    plan.palette = {
      ...DEFAULT_REEL_PALETTE,
      ...(plan.palette && typeof plan.palette === 'object' ? plan.palette : {}),
    };
    plan.bars = barsForDuration(dur);

    let idx = -1;
    if (patch.blockId != null && String(patch.blockId).trim() !== '') {
      const targetId = String(patch.blockId).trim();
      idx = plan.blocks.findIndex(b => b && b.id === targetId);
    } else if (patch.bar != null) {
      const targetBar = Number(patch.bar);
      idx = plan.blocks.findIndex(b => b && b.bar === targetBar);
    }
    if (idx < 0) {
      throw Object.assign(new Error('Không tìm thấy khối Showreel cần chỉnh sửa.'), { status: 404 });
    }

    const target = plan.blocks[idx];
    if (!target.params || typeof target.params !== 'object' || Array.isArray(target.params)) {
      target.params = {};
    }

    if ('text' in patch) {
      if (patch.text == null || String(patch.text).trim() === '') delete target.text;
      else target.text = String(patch.text);
    }
    if ('sub' in patch) {
      if (patch.sub == null || String(patch.sub).trim() === '') delete target.sub;
      else target.sub = String(patch.sub);
    }
    if ('chapter' in patch) {
      if (patch.chapter == null || String(patch.chapter).trim() === '') delete target.chapter;
      else target.chapter = String(patch.chapter).trim();
    }
    if ('ink' in patch) {
      if (patch.ink == null || String(patch.ink).trim() === '') delete target.ink;
      else target.ink = String(patch.ink).trim();
    }
    if ('bg' in patch && patch.bg != null && String(patch.bg).trim() !== '') {
      const nextBg = String(patch.bg).trim();
      if (nextBg !== target.bg && !('ink' in patch)) {
        delete target.ink;
        if (target.params && 'ink' in target.params) delete target.params.ink;
      }
      target.bg = nextBg;
    }
    if ('skill' in patch && patch.skill != null && String(patch.skill).trim() !== '') {
      const nextSkill = String(patch.skill).trim();
      if (nextSkill !== target.skill) {
        delete target.customCode;
      }
      target.skill = nextSkill;
    }
    if ('params' in patch) {
      if (patch.params == null) {
        target.params = {};
      } else if (typeof patch.params === 'object' && !Array.isArray(patch.params)) {
        const nextParams = { ...target.params };
        for (const [k, v] of Object.entries(patch.params)) {
          if (v === null || v === undefined) delete nextParams[k];
          else nextParams[k] = v;
        }
        target.params = nextParams;
      } else {
        throw Object.assign(new Error('Tham số params không hợp lệ.'), { status: 400 });
      }
    }

    if ('userMedia' in patch) {
      if (patch.userMedia === null || patch.userMedia === false) {
        delete target.userMedia;
      } else if (patch.userMedia && typeof patch.userMedia === 'object' && !Array.isArray(patch.userMedia)) {
        const um = patch.userMedia;
        const prevUserAssetId = target.userMedia?.assetId || null;
        const prevEffectiveAssetId = prevUserAssetId || target.media?.assetId || null;
        const hasAssetId = 'assetId' in um;
        const nextAssetId = hasAssetId ? String(um.assetId || '').trim() : prevEffectiveAssetId;
        if (!nextAssetId) {
          throw Object.assign(new Error('Thiếu assetId cho media của khối.'), { status: 400 });
        }
        const switchingAsset = Boolean(prevEffectiveAssetId && nextAssetId !== prevEffectiveAssetId);
        const nextUm = switchingAsset
          ? { assetId: nextAssetId }
          : { ...(target.userMedia && typeof target.userMedia === 'object' ? target.userMedia : {}), assetId: nextAssetId };

        if (switchingAsset || (target.media && target.media.assetId !== nextAssetId)) {
          delete target.media;
        }

        if ('in' in um) {
          if (um.in == null || um.in === '') {
            delete nextUm.in;
            if (target.media && typeof target.media === 'object') delete target.media.in;
          } else {
            const val = Number(um.in);
            if (!Number.isFinite(val) || val < 0) {
              throw Object.assign(new Error('Điểm bắt đầu (in) không hợp lệ.'), { status: 422 });
            }
            nextUm.in = val;
          }
        }
        if ('out' in um) {
          if (um.out == null || um.out === '') {
            delete nextUm.out;
            if (target.media && typeof target.media === 'object') delete target.media.out;
          } else {
            const val = Number(um.out);
            if (!Number.isFinite(val) || val <= 0) {
              throw Object.assign(new Error('Điểm kết thúc (out) không hợp lệ.'), { status: 422 });
            }
            nextUm.out = val;
          }
        }
        if (nextUm.in != null && nextUm.out != null && nextUm.in >= nextUm.out) {
          throw Object.assign(new Error('Đoạn cắt video không hợp lệ: in phải nhỏ hơn out.'), { status: 422 });
        }
        if ('focus' in um) {
          if (um.focus == null) {
            delete nextUm.focus;
          } else {
            const rawArr = Array.isArray(um.focus)
              ? um.focus
              : typeof um.focus === 'object'
                ? [um.focus.x, um.focus.y, um.focus.w, um.focus.h]
                : null;
            if (!rawArr || rawArr.length !== 4 || !rawArr.every(v => Number.isFinite(Number(v)))) {
              throw Object.assign(new Error('Vùng focus phải gồm 4 số [x, y, w, h].'), { status: 422 });
            }
            const [fx, fy, fw, fh] = rawArr.map(Number);
            if (fx < 0 || fy < 0 || fw <= 0 || fh <= 0 || fx + fw > 1.01 || fy + fh > 1.01) {
              throw Object.assign(new Error('Vùng focus nằm ngoài phạm vi 0..1.'), { status: 422 });
            }
            nextUm.focus = [fx, fy, fw, fh];
          }
        }
        if ('frameStyle' in um) {
          if (um.frameStyle == null || um.frameStyle === '') {
            delete nextUm.frameStyle;
          } else if (['device-phone', 'device-browser', 'editorial', 'card', 'perspective-3d'].includes(String(um.frameStyle))) {
            nextUm.frameStyle = String(um.frameStyle);
          } else {
            throw Object.assign(new Error(`Kiểu khung "${um.frameStyle}" không hợp lệ.`), { status: 422 });
          }
        }
        if ('rate' in um) {
          if (um.rate == null || um.rate === '') delete nextUm.rate;
          else {
            const r = Number(um.rate);
            if (!Number.isFinite(r) || r <= 0 || r > 4) {
              throw Object.assign(new Error('Tốc độ phát (rate) không hợp lệ.'), { status: 422 });
            }
            nextUm.rate = r;
          }
        }
        if ('loop' in um) {
          if (um.loop == null) delete nextUm.loop;
          else nextUm.loop = Boolean(um.loop);
        }

        const matchedAsset = assets.find(a => a && a.id === nextAssetId);
        if (matchedAsset && matchedAsset.kind !== 'video') {
          delete nextUm.in;
          delete nextUm.out;
          delete nextUm.rate;
          delete nextUm.loop;
        }
        target.userMedia = nextUm;
      } else {
        throw Object.assign(new Error('Dữ liệu userMedia không hợp lệ.'), { status: 400 });
      }
    }

    if ('span' in patch && patch.span != null) {
      const nextSpan = Number(patch.span);
      if (!Number.isInteger(nextSpan) || nextSpan < 1 || nextSpan > plan.bars) {
        throw Object.assign(new Error(`Số ô nhịp span (${patch.span}) phải là số nguyên từ 1 đến ${plan.bars}.`), { status: 422 });
      }
      if (nextSpan !== target.span) {
        target.span = nextSpan;
        idx = this._rebalanceReelSpans(plan.blocks, idx, plan.bars, plan.palette);
      }
    }

    // If user patched bg on this block and it matches an unlocked neighbor, shift only the unlocked neighbor
    if ('bg' in patch && patch.bg != null) {
      const paletteKeys = Object.keys(plan.palette);
      for (const ni of [idx - 1, idx + 1]) {
        const nb = plan.blocks[ni];
        if (!nb || nb.locked === true) continue;
        const nbColor = String(plan.palette[nb.bg] || nb.bg || '').toUpperCase();
        const curColor = String(plan.palette[plan.blocks[idx].bg] || plan.blocks[idx].bg || '').toUpperCase();
        if (nbColor && curColor && nbColor === curColor) {
          const prevColor = String(plan.palette[plan.blocks[ni - 1]?.bg] || plan.blocks[ni - 1]?.bg || '').toUpperCase();
          const nextColor = String(plan.palette[plan.blocks[ni + 1]?.bg] || plan.blocks[ni + 1]?.bg || '').toUpperCase();
          const alt = paletteKeys.find(k => {
            const hex = String(plan.palette[k] || '').toUpperCase();
            return hex !== prevColor && hex !== nextColor;
          });
          if (alt) {
            nb.bg = alt;
            delete nb.ink;
            if (nb.params && 'ink' in nb.params) delete nb.params.ink;
          }
        }
      }
    }

    const editedContent = ['text', 'sub', 'bg', 'ink', 'chapter', 'skill', 'span', 'params', 'userMedia'].some(k => k in patch);
    if ('locked' in patch) {
      plan.blocks[idx].locked = Boolean(patch.locked);
    } else if (editedContent) {
      plan.blocks[idx].locked = true;
    }

    const checked = validateReelPlan(plan, { duration: dur, assets });
    if (!checked.ok) {
      throw Object.assign(new Error(checked.errors.join('; ')), {
        status: 422,
        code: 'REEL_PLAN_INVALID',
        issues: checked.errors,
      });
    }

    const compiled = compileReelPlan(checked.plan, {
      format: m.format || 'youtube',
      fps: 30,
      assets,
      title: m.title || checked.plan.brand?.name || 'Showreel',
      customBgm: m.customBgm || null,
      musicRhythm: this._resolveMusicRhythm(id, dur),
    });
    const staticErrors = staticCheck(compiled.project);
    if (staticErrors.length) {
      throw Object.assign(new Error(staticErrors.join('; ')), {
        status: 422,
        code: 'REEL_COMPILE_INVALID',
        issues: staticErrors,
      });
    }

    const validation = {
      ok: true,
      errors: [],
      warns: [],
      editFingerprint: editValidationFingerprint(dir, m.format),
      lawLeft: 0,
      motionAudit: { ok: true, source: 'reel-block-patch' },
      scenes: compiled.timeline.scenes.length,
      dur: compiled.timeline.duration,
      at: new Date().toISOString(),
    };
    this._persistReelArtifacts(id, checked.plan, compiled, {
      label: `reel block: ${checked.plan.blocks[idx]?.id || idx + 1}`,
      validation,
    });

    return { plan: checked.plan, ...compiled };
  }

  /** Điểm vào chính: agent loop (mặc định); loop chết → nối pipeline từ pha xong gần nhất. */  async generate(id, opts = {}) {
    const runId = randomUUID(); this._runIds.set(id, runId);
    const span = startSpan({ dir: this.dir(id), runId, phase: 'generate', model: null,
      contextMode: this.cfg.pipelineOptimization?.contextMode || 'legacy' });
    try {
      const mIntake = this.meta(id);
      if (mIntake.mode === 'reel') {
        return await this.stageReelBuild(id, {
          editInstruction: opts?.editInstruction || '',
          callLlm: opts?.callLlm,
          validate: opts?.validate,
        });
      }
      const hasSb = fs.existsSync(path.join(this.dir(id), 'storyboard.json'));
      if (mIntake.briefIntake && !mIntake.briefIntake.complete && !mIntake.autoPilot && !hasSb && (!opts.from || opts.from === 'storyboard'))
        throw new Error('Cần hoàn thiện brief trong chat trước khi dựng video.');
      if (mIntake.briefIntake && !mIntake.briefIntake.complete && (mIntake.autoPilot || hasSb || (opts.from && opts.from !== 'storyboard')))
        this.saveMeta(id, { briefIntake: { ...mIntake.briefIntake, pending: null, complete: true } });
      if (this.cfg.mode === 'pipeline') return await this.generatePipeline(id, opts);
      try { return await runAgentLoop(this, id, opts); }
      catch (e) {
        if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
          this._cancel.delete(id);
          const nextStatus = this.meta(id).validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
          this.saveMeta(id, { status: nextStatus, error: null });
          this._emit({ id, type: 'done', ok: false, cancelled: true });
          return this.meta(id);
        }
        if (this.meta(id).awaiting) return this.meta(id);
        const from = determineResume(this, id);
        if (!from) throw e;
        this.saveMeta(id, { fallback: { reason: String(e.message).slice(0, 200), from, at: new Date().toISOString() } });
        this.log(id, `Agent loop dừng: ${e.message} — nối tiếp pipeline từ pha "${from}"`);
        return await this.generatePipeline(id, { from });
      }
    } catch (error) {
      span.finish({ status: error.code === 'LLM_CALL_TIMEOUT' ? 'timeout' : 'error', errorCode: error.code || error.name });
      throw error;
    } finally {
      const meta = this.meta(id);
      span.finish({ status: meta.awaiting ? 'awaiting_input' : meta.status === 'error' ? 'error' : 'ok', errorCode: meta.error ? 'GENERATION_ERROR' : null });
      this._runIds.delete(id);
    }
  }

  /** Pipeline 7 pha cố định (hoặc từ một bước: 'storyboard' | 'tts' | 'code' | 'validate').
      Đây là đường XÁC ĐỊNH RẺ: server/CLI dùng nó cho `resume` thay vì `generate()`, vì generate mặc
      định chạy orchestrator (một lượt LLM điều phối cho mỗi pha, `from` chỉ là gợi ý trong prompt) —
      chạy tiếp một project kẹt bằng cách hỏi model 8 lần là trả tiền cho việc hệ thống tự biết. */
  async generatePipeline(id, { from = 'storyboard', notifyRenderReady = true, editInstruction = '', callLlm = null, validate = undefined, research = null, backgroundReview = undefined } = {}) {
    this.cancelBackgroundReview(id);
    const mIntake = this.meta(id);
    if (mIntake.mode === 'reel') {
      if (from === 'validate' && fs.existsSync(path.join(this.dir(id), 'project.js'))) {
        const ownsReelAbort = !this._abort.has(id);
        if (ownsReelAbort) {
          this._cancel.delete(id);
          this._abort.set(id, new AbortController());
        }
        try {
          this.saveMeta(id, { status: 'running', error: null, awaiting: null, interrupted: null });
          const rep = await this.stageValidate(id, { repairs: 0, lawRound: false, fast: true });
          if (notifyRenderReady && rep.ok && !this.meta(id).render && !this.meta(id).awaiting) {
            this.stage(id, 'render_ready', 'done', 'Đã tạo xong toàn bộ cảnh — mời bạn xem Preview và bấm nút Xuất MP4 để render.');
          }
          this._emit({ id, type: 'done', ok: !!rep.ok });
          return this.meta(id);
        } catch (e) {
          if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
            if (!ownsReelAbort) throw e;
            this._cancel.delete(id);
            const nextStatus = this.meta(id).validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
            this.saveMeta(id, { status: nextStatus, error: null });
            this._emit({ id, type: 'done', ok: false, cancelled: true });
            return this.meta(id);
          }
          this.saveMeta(id, { status: 'error', error: e.message });
          this.stage(id, 'error', 'error', e.message);
          this._emit({ id, type: 'done', ok: false, error: e.message });
          throw e;
        } finally {
          if (ownsReelAbort) this._abort.delete(id);
        }
      }
      return await this.stageReelBuild(id, { editInstruction, callLlm, validate, notifyRenderReady });
    }
    const hasSb = fs.existsSync(path.join(this.dir(id), 'storyboard.json'));
    if (mIntake.briefIntake && !mIntake.briefIntake.complete && !mIntake.autoPilot && !hasSb && from === 'storyboard')
      throw new Error('Cần hoàn thiện brief trong chat trước khi dựng video.');
    if (mIntake.briefIntake && !mIntake.briefIntake.complete && (mIntake.autoPilot || hasSb || from !== 'storyboard'))
      this.saveMeta(id, { briefIntake: { ...mIntake.briefIntake, pending: null, complete: true } });
    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    const checkCancel = () => {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
    };
    try {
      const manual = this.meta(id);
      if (manual.sceneManifestV1 && manual.editorProtectedFields?.length && from !== 'validate') {
        const dir = this.dir(id);
        if (['storyboard', 'tts'].includes(from)) throw Object.assign(new Error('Video có thuộc tính sửa tay đang được bảo vệ. Hãy bỏ bảo vệ trước khi tạo lại storyboard/giọng đọc; hệ thống dừng trước khi gọi AI hoặc TTS.'), { status: 409, code: 'MANUAL_EDIT_CONFLICT' });
        const storyboard = readJson(path.join(dir, 'storyboard.json')), timeline = readJson(path.join(dir, 'timeline.json'));
        const currentHash = createHash('sha256').update(JSON.stringify({ storyboard, timeline })).digest('hex');
        if (manual.sceneManifestInputHash && currentHash !== manual.sceneManifestInputHash) throw Object.assign(new Error('Storyboard/timeline đã đổi trong khi còn thuộc tính sửa tay được bảo vệ. Gỡ bảo vệ trước khi dựng lại.'), { status: 409, code: 'MANUAL_EDIT_CONFLICT' });
      }
      this.saveMeta(id, { status: 'running', error: null, awaiting: null });
      /* Cổng thành thật: resume vào 'validate' mà không có code thì PHẢI NÉM. Nếu không, bốn pha bên
         dưới vẫn chạy và âm thầm dựng lại cả video (đúng cái giá ~180k token mà Task 4 sinh ra để tránh),
         người dùng bấm "chạy tiếp" rồi nhận một bản khác bản họ đang có. */
      if (from === 'validate' && !fs.existsSync(path.join(this.dir(id), 'project.js')))
        throw new Error('from=validate cần project.js — project này chưa sinh code, dùng from=code');
      checkCancel();
      if (from === 'storyboard') await this.stageStoryboard(id, { research, callLlm });
      checkCancel();
      if (from === 'storyboard' || from === 'tts') {
        await this.stageVoice(id);
        checkCancel();
        await this.stageAnalyze(id);
      }
      /* 'validate' bỏ qua CẢ bốn pha hình thức (storyboard/voice/analyze/timeline) lẫn codegen:
         stageValidate chỉ đọc project.js, stageCritique tự bỏ khi thiếu timeline (đo: nó catch + log),
         nên đường này không chạm vào bất kỳ artefact nào đã có. */
      checkCancel();
      if (from !== 'validate') this.stageTimeline(id);
      /* Bù giây cuối bằng tốc độ đọc, và làm TRƯỚC khi sinh code: tempo đổi độ dài WAV ⇒ đổi timeline
         ⇒ đổi mốc cảnh. Để sau codegen là dựng hình theo đồng hồ của bản giọng sắp bị vặn. */
      checkCancel();
      if (from !== 'validate') await this.applySpeechTempo(id);
      checkCancel();
      if (from !== 'validate') await this.stageCode(id);
      checkCancel();
      const sharedBrowser = await launchBrowser(this.cfg);
      const onAbortShared = () => { sharedBrowser.close().catch(() => {}); };
      this._abort.get(id)?.signal?.addEventListener('abort', onAbortShared, { once: true });
      const runBgReview = (backgroundReview ?? (this.cfg.pipelineBackgroundReview !== false)) && !this.cfg.autoVisualPatch;
      let rep;
      let handoffBrowser = false;
      try {
        rep = await this.stageValidate(id, { lawRound: true, browser: sharedBrowser });
        checkCancel();
        if (rep.ok && runBgReview) {
          const expectedVersion = this.meta(id).versions || 0;
          this._abort.get(id)?.signal?.removeEventListener('abort', onAbortShared);
          handoffBrowser = true;
          this._startBackgroundReview(id, { browser: sharedBrowser, expectedVersion, runAudioReview: true });
        } else {
          // Initial build runs 1-shot critique without burning background auto-patch loops before user preview.
          await this.stageReview(id, { autoPatch: !!this.cfg.autoVisualPatch, browser: sharedBrowser });
        }
      } finally {
        if (!handoffBrowser) {
          this._abort.get(id)?.signal?.removeEventListener('abort', onAbortShared);
          await sharedBrowser.close().catch(() => {});
        }
      }
      this.log(id, productionSummary(this.productionState(id)));
      if (notifyRenderReady && rep.ok && !this.meta(id).render && !this.meta(id).awaiting) {
        if (this.meta(id).status === 'running') this.saveMeta(id, { status: 'ready' });
        this.stage(id, 'render_ready', 'done', 'Đã tạo xong toàn bộ cảnh — mời bạn xem Preview và bấm nút Xuất MP4 để render.');
        this.chatSay(id, '✅ Đã tạo xong toàn bộ cảnh và kiểm tra kỹ thuật xong! Mời bạn xem trước trên khung Preview và bấm nút **Xuất MP4** khi sẵn sàng render.', 'status');
      }
      this._emit({ id, type: 'done', ok: rep.ok }); return this.meta(id);
    } catch (e) {
      if (e.editorial) return this.awaitEditorial(id, e);
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        const nextStatus = this.meta(id).validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
        this.saveMeta(id, { status: nextStatus, error: null });
        this.chatSay(id, '⏹ Đã dừng xử lý theo yêu cầu.', 'status');
        this.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
        this._emit({ id, type: 'done', ok: false, cancelled: true });
        return this.meta(id);
      }
      this.saveMeta(id, { status: 'error', error: e.message }); this.stage(id, 'error', 'error', e.message); this._emit({ id, type: 'done', ok: false, error: e.message }); throw e;
    } finally {
      if (ownsAbort) this._abort.delete(id);
    }
  }

  awaitEditorial(id, e) {
    const message = `Cần duyệt ${e.ownership || 'script'} trước bước tốn phí tiếp theo: ${e.message}`;
    const awaiting = { question: message, at: new Date().toISOString(), reason: 'editorial',
      action: this.meta(id).editorialRepair?.used ? 'provide_source_or_specific_instruction' : 'one_shot_saved_draft_repair' };
    const m = this.saveMeta(id, { status: 'awaiting_input', error: null, awaiting });
    const next = this.meta(id).editorialRepair?.used
      ? ' Lượt sửa cuối đã dùng; hãy gửi nguồn cho dữ kiện chưa có trích dẫn hoặc nêu chỉ dẫn cụ thể. Câu “ok/làm đi” tiếp theo sẽ không gọi model hay TTS.'
      : ' Bạn có thể nói “ok/làm đi” để sửa đúng bản này một lần; hệ thống không tạo lại bản lời mới.';
    const hasMeasuredVo = e.ownership === 'timing' || fs.existsSync(path.join(this.dir(id), 'timeline.json'));
    this.chatSay(id, message + next + (hasMeasuredVo ? ' Video chưa hoàn thành; chưa sinh code hoạt họa.' : ' Video chưa hoàn thành; chưa gọi TTS.'), 'status');
    this.stage(id, 'editorial', 'ask', message); this._emit({ id, type: 'done', ok: false, needsReview: true });
    return m;
  }

  _recoverEditTransaction(id) {
    const previous = recoverEditTransaction(this.dir(id));
    if (previous) { this.saveMeta(id, previous); finishEditRollback(this.dir(id)); }
    return !!previous;
  }

  _prepareEdit(id, instruction, scope = { kind: 'project' }) {
    if (!scope || !['scene', 'project'].includes(scope.kind)) throw Object.assign(new Error('Phạm vi sửa không hợp lệ'), { status: 400 });
    if (!this._editing.has(id)) this._recoverEditTransaction(id);
    const dir = this.dir(id), m = this.meta(id);
    const body = fs.readFileSync(path.join(dir, m.standalone ? 'project.js' : 'body.js'), 'utf8');
    const header = m.standalone ? '/* Project nhập từ file */\n' : fs.readFileSync(path.join(dir, 'header.js'), 'utf8');
    const tl = m.standalone ? { vo: [], scenes: [] } : readJson(path.join(dir, 'timeline.json'));
    const sbPath = path.join(dir, 'storyboard.json');
    const sb = !m.standalone && fs.existsSync(sbPath) ? readJson(sbPath) : undefined;
    let actualScope = { kind: 'project' }, context = null, reason;
    if (scope?.kind === 'scene') {
      if (m.standalone) reason = 'project_imported';
      else {
        const index = Number(scope.sceneIndex);
        if (!Number.isInteger(index) || index < 0 || index >= tl.scenes.length || !sb?.scenes?.[index]) throw Object.assign(new Error('Cảnh được chọn không còn hợp lệ'), { status: 409 });
        if (/toàn bộ\s+(?:video|dự án|các cảnh|clip|bài)|toàn video|mọi cảnh|tất cả(?:\s+các)?\s+cảnh|shared helper|whole video|all scenes/i.test(instruction)) reason = 'shared_change';
        else {
          const sceneRe = new RegExp(`(?:cảnh|scene)\\s*${index + 1}\\b`, 'i');
          const sceneWarns = (Array.isArray(m.validation?.warns) ? m.validation.warns : [])
            .filter(w => typeof w === 'string' && sceneRe.test(w))
            .slice(0, 6);
          const sceneProblems = (Array.isArray(m.critique?.problems) ? m.critique.problems : [])
            .filter(p => Number(p?.scene) === index + 1)
            .slice(0, 5)
            .map(p => ({ severity: p.severity, where: p.where, issue: p.issue, fix: p.fix }));
          context = sceneEditContext(body, index, sb, tl, m.format, header, (sceneWarns.length || sceneProblems.length) ? { warns: sceneWarns, problems: sceneProblems } : null);
        }
        if (context) actualScope = { kind: 'scene', sceneIndex: index };
        else reason ||= 'scene_extraction_failed';
      }
    }
    const visualAssets = readVisualAssets(dir).assets;
    const documentsContext = documentsContextBlock(dir, { maxChars: 3000 });
    const prompt = context ? sceneEditPrompt(context, instruction, visualAssets) : editPrompt({ instruction, code: body, header, tl, sb, assets: visualAssets, documentsContext });
    const messages = [{ role: 'system', content: CODEGEN_SYSTEM }, { role: 'user', content: prompt }];
    const maxAllowed = Math.min(isSelftest ? 24000 : 64000, Math.max(1, Number(this.cfg.router?.maxTokens) || (isSelftest ? 16000 : 64000)));
    const outputMaxTokens = actualScope.kind === 'scene' ? EDIT_OUTPUT_MAX : maxAllowed;
    const codeEstimate = estimateEdit(messages, outputMaxTokens);
    const visionEstimate = this.cfg.sceneEditVisionReview && actualScope.kind === 'scene' ? editVisionEstimate(instruction) : null;
    const estimate = visionEstimate ? { inputTokens: codeEstimate.inputTokens + visionEstimate.inputTokens, outputMaxTokens: codeEstimate.outputMaxTokens + visionEstimate.outputMaxTokens, totalTokens: codeEstimate.totalTokens + visionEstimate.totalTokens, approximate: true, visionReview: visionEstimate } : codeEstimate;
    return { body, tl, sb, scope: actualScope, reason, messages, estimate, codeEstimate, visionEstimate };
  }

  _recoverEditBudget(id) {
    let budget = editBudget(this.meta(id), this.cfg);
    if (!budget.reservedTokens || this._editing.has(id)) return budget;
    const unknown = !budget.reservationCharged ? budget.reservedTokens : 0;
    const committed = budget.inFlight && Number.isInteger(budget.inFlight.baseVersion) && (this.meta(id).versions || 0) > budget.inFlight.baseVersion;
    budget = { ...budget, spentTokens: budget.spentTokens + unknown, reservedTokens: 0, reservationCharged: false,
      ...(unknown ? { lastActualTokens: unknown, lastUsageEstimated: true } : {}),
      pending: budget.pending || (budget.inFlight && !committed ? { ...budget.inFlight, id: randomUUID(), reason: 'interrupted' } : null), inFlight: null };
    this.saveMeta(id, { editBudget: budget });
    return budget;
  }

  preflightEdit(id, instruction, { scope = { kind: 'project' }, extraTokens = 0 } = {}) {
    if (this.meta(id).mode === 'reel') {
      instruction = String(instruction || '').trim();
      if (!instruction) throw Object.assign(new Error('Thiếu yêu cầu chỉnh sửa'), { status: 400 });
      return {
        status: 'ready',
        scope: scope || { kind: 'project' },
        budget: { fits: true, limitTokens: 0, spentTokens: 0, remainingTokens: 0, estimatedTokens: 0 },
      };
    }
    if (this.meta(id).sceneManifestV1) throw Object.assign(new Error('Video này được dựng từ manifest dữ liệu. Yêu cầu AI chỉnh code tự do đang tắt để bảo vệ các trường đã sửa tay.'), { status: 409, code: 'MANIFEST_CODE_EDIT_BLOCKED' });
    if (this._editing.has(id)) throw Object.assign(new Error('Dự án đang có lượt sửa khác'), { status: 409 });
    instruction = String(instruction || '').trim();
    if (!instruction) throw Object.assign(new Error('Thiếu yêu cầu chỉnh sửa'), { status: 400 });
    if (!Number.isSafeInteger(extraTokens) || extraTokens < 0 || extraTokens > 1000000) throw Object.assign(new Error('Ngân sách bổ sung không hợp lệ'), { status: 400 });
    const prepared = this._prepareEdit(id, instruction, scope);
    const budget = this._recoverEditBudget(id);
    const view = budgetView(budget, prepared.estimate, extraTokens);
    const pending = view.fits ? budget.pending : { id: randomUUID(), instruction, scope, at: new Date().toISOString(), reason: 'budget_exceeded' };
    this.saveMeta(id, { editBudget: { ...budget, pending, lastEstimate: prepared.estimate } });
    return { status: view.fits ? 'ready' : 'needs_budget_choice', scope: prepared.scope, reason: prepared.reason || (!view.fits ? 'budget_exceeded' : undefined), budget: view, pendingEditId: pending?.id };
  }

  /** Chỉnh project theo yêu cầu tự nhiên ("làm cảnh 3 kịch tính hơn", "đổi nền cảnh 2 sang xanh"). */
  async edit(id, instruction, { scope = { kind: 'project' }, extraTokens = 0, recordChat = false, owner = 'userEdit', emitDone = true, callLlm = null, validate = undefined } = {}) {
    if (this._editing.has(id)) throw Object.assign(new Error('Dự án đang có lượt sửa khác'), { status: 409 });
    this.cancelBackgroundReview(id);
    if (this.meta(id).mode === 'reel') {
      const cleanInstruction = String(instruction || '').trim();
      if (!cleanInstruction) throw Object.assign(new Error('Thiếu yêu cầu chỉnh sửa'), { status: 400 });
      this._editing.add(id);
      try {
        if (recordChat) {
          this.chatAppend(id, {
            role: 'user',
            text: cleanInstruction,
            ...(scope?.kind === 'scene' && Number.isInteger(scope.sceneIndex) ? { targetScene: scope.sceneIndex + 1 } : {}),
          });
        }
        const reelPlanPath = path.join(this.dir(id), 'reel-plan.json');
        let targetIndexes = [];
        if (fs.existsSync(reelPlanPath)) {
          const existingPlan = readJson(reelPlanPath);
          const blockCount = Array.isArray(existingPlan?.blocks) ? existingPlan.blocks.length : 0;
          if (scope?.kind === 'scene' && Number.isInteger(scope.sceneIndex) && scope.sceneIndex >= 0 && scope.sceneIndex < blockCount) {
            targetIndexes = [scope.sceneIndex];
          } else {
            const activePart = cleanInstruction.replace(/(?:giữ nguyên|không (?:đổi|thay đổi|sửa|chạm|đụng)(?: tới| đến| vào)?)\s+[^.,!;\n]+/gi, ' ');
            const wholeReelIntent = /(?:toàn bộ\s+(?:video|dự án|showreel|clip)|toàn\s+(?:video|showreel)|tất cả(?:\s+các)?\s+(?:cảnh|khối)|mọi\s+(?:cảnh|khối)|đổi\s+phong\s+cách\s+toàn\s+video|làm\s+lại\s+từ\s+đầu|viết\s+lại\s+toàn\s+bộ)/i.test(activePart);
            if (!wholeReelIntent) targetIndexes = extractTargetSceneIndexes(cleanInstruction, blockCount);
          }
        }
        const scopedInstruction = scope?.kind === 'scene' && Number.isInteger(scope.sceneIndex)
          ? `Cảnh ${scope.sceneIndex + 1}: ${cleanInstruction}`
          : cleanInstruction;
        const built = targetIndexes.length >= 1
          ? await this.editReelScenes(id, targetIndexes, scopedInstruction, {
              callCodeLlm: callLlm,
              validate,
              reCritique: validate !== false,
              notifyRenderReady: false,
              emitDone: false,
              _alreadyLocked: true,
            })
          : await this.stageReelBuild(id, {
              editInstruction: scopedInstruction,
              callLlm,
              validate,
              notifyRenderReady: false,
              emitDone: false,
            });
        if (!built?.plan) {
          if (emitDone) this._emit({ id, type: 'done', ok: false, cancelled: true });
          return this.meta(id);
        }
        if (recordChat) {
          this.chatSay(
            id,
            targetIndexes.length >= 1
              ? `Đã cập nhật riêng ${targetIndexes.map(i => `Cảnh ${i + 1}`).join(', ')} (giữ nguyên các cảnh còn lại).`
              : `Đã cập nhật Showreel (${built.plan.blocks.length} khối · ${built.timeline.duration}s) và giữ nguyên các khối đã khóa.`,
            'status',
          );
        }
        const v = this.meta(id).validation || { ok: true };
        if (emitDone) this._emit({ id, type: 'done', ok: !!v.ok });
        return { ...v, status: 'applied', scope: scope || { kind: 'project' }, ...(built.appliedScenes ? { appliedScenes: built.appliedScenes } : {}), plan: built.plan, timeline: built.timeline };
      } catch (e) {
        if (emitDone) this._emit({ id, type: 'done', ok: false, error: e.message });
        throw e;
      } finally {
        this._editing.delete(id);
      }
    }
    this._recoverEditTransaction(id); this._recoverEditBudget(id);
    const dir = this.dir(id), m = this.meta(id);
    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    const checkEditCancel = () => {
      if (this.cancelled(id)) {
        throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
      }
    };
    let reserved = false, editStartSpent = null, anyUsageEstimated = false;
    try {
      checkEditCancel();
      let header, body, tl;
      if (m.standalone) { /* file nhập vào: không có header hệ thống → đưa nguyên file làm "code", header rỗng */
        header = '/* Project nhập từ file — giữ nguyên PROJECT/SS/VO trong file */\n'; body = fs.readFileSync(path.join(dir, 'project.js'), 'utf8'); tl = { vo: [], scenes: [] };
      } else { header = fs.readFileSync(path.join(dir, 'header.js'), 'utf8'); body = fs.readFileSync(path.join(dir, 'body.js'), 'utf8'); tl = readJson(path.join(dir, 'timeline.json')); }
      if (tl.audioPlan && /nhạc|âm thanh|âm lượng|tiếng động|\b(audio|music|sfx|mix)\b/i.test(instruction)
          && !/bố cục|màu|chữ|camera|hình ảnh|geometry|mesh/i.test(instruction)) {
        if (scope?.kind === 'scene') throw new Error('Sửa âm thanh cần dùng luồng chỉnh âm thanh toàn video.');
        this.saveMeta(id, { status: 'running', error: null });
        const names = ['audio-plan.json', 'timeline.json', 'header.js'];
        const backup = names.map(name => [name, fs.readFileSync(path.join(dir, name))]);
        try {
          const prevErrors = new Set(Array.isArray(m.validation?.errors) ? m.validation.errors : []);
          const isLoadOrAudioCrash = msg => /(?:Không nạp được project|Lỗi cú pháp|SyntaxError|ReferenceError|TypeError|Thiếu mảng SCENES|Thiếu hàm score|audioPlan|Lỗi khi chạy score|không hợp lệ.*audio|Cấm dùng)/i.test(String(msg || ''));
          const isVisualOnlyPreexisting = msg => /^(?:Cảnh \d+ khai .+ nhưng không render layer thật|Phong cách .+ nhưng chưa (?:dùng|gọi) )/.test(String(msg || ''));
          await this.stageAudioPlan(id, { instruction }); this._writeProject(id, body, 'audio plan edit');
          const rep = await this.stageValidate(id, { repairs: 0 });
          if (!rep.ok) {
            const blockingErrors = (rep.errors || []).filter(err => (
              isLoadOrAudioCrash(err) || (!prevErrors.has(err) && !isVisualOnlyPreexisting(err))
            ));
            if (blockingErrors.length) {
              throw new Error('Audio plan edit không qua validation: ' + JSON.stringify(blockingErrors));
            }
            const keptCount = (rep.errors || []).length;
            if (keptCount > 0) {
              this.stage(id, 'audio_plan', 'warn', `Đã áp dụng chỉnh sửa âm thanh (giữ nguyên ${keptCount} lỗi hình/style-kit có sẵn trong body.js để sửa riêng).`);
            }
          }
          await this.stageAudioReview(id, { signal: this._abort.get(id)?.signal || null }); this._emit({ id, type: 'done', ok: true }); return rep;
        } catch (e) {
          for (const [name, data] of backup) fs.writeFileSync(path.join(dir, name), data);
          this._writeProject(id, body, 'audio edit: rollback');
          this.saveMeta(id, { validation: m.validation, critique: m.critique, audioPlan: m.audioPlan }); throw e;
        }
      }
      if (owner === 'automatic') {
        this._editing.add(id);
        this.saveMeta(id, { status: 'running', error: null });
        const prepared = this._prepareEdit(id, instruction, { kind: 'project' });
        const r = await this._askRepair(id, prepared.messages, body, 'edit', 2, { patchOnly: patchOnlyFor(body) });
        if (r.text == null) throw new Error('Model không trả bản vá hợp lệ — code được giữ nguyên.');
        const next = r.patched != null ? r.patched : (m.standalone ? extractCode(r.text) : stripHeaderDecls(extractCode(r.text)));
        if (next === body) { this.saveMeta(id, { status: m.status }); return { ...(m.validation || {}), ok: false, noop: true }; }
        this._writeProject(id, next, 'automatic edit: ' + instruction.slice(0, 40));
        const rep = await this.stageValidate(id);
        this._emit({ id, type: 'done', ok: rep.ok }); return rep;
      }
      const preflight = this.preflightEdit(id, instruction, { scope, extraTokens });
      if (preflight.status !== 'ready') { if (emitDone) this._emit({ id, type: 'done', ok: false, needsReview: true }); return { ...preflight, ok: false }; }
      this._editing.add(id);
      const prepared = this._prepareEdit(id, instruction, scope);
      const budget = editBudget(this.meta(id), this.cfg);
      editStartSpent = budget.spentTokens;
      const view = budgetView(budget, prepared.estimate, extraTokens);
      if (!view.fits) return { status: 'needs_budget_choice', ok: false, scope: prepared.scope, budget: view };
      this.saveMeta(id, { status: 'running', error: null, ...(this.meta(id).awaiting?.reason === 'edit_budget' ? { awaiting: null } : {}), editBudget: { ...budget, reservedTokens: budget.reservedTokens + prepared.estimate.totalTokens,
        reservationCharged: false, inFlight: { instruction, scope, baseVersion: m.versions || 0, at: new Date().toISOString() }, pending: null,
        lastEstimate: prepared.estimate, lastOverrideTokens: extraTokens, lastStartedAt: new Date().toISOString() } });
      reserved = true;
      if (recordChat) this.chatAppend(id, { role: 'user', text: instruction, ...(prepared.scope.kind === 'scene' ? { targetScene: prepared.scope.sceneIndex + 1 } : {}) });
      this.stage(id, 'edit', 'start', `Chỉnh sửa: ${instruction}`);
      const sk = PHASE_SKILLS.edit; if (sk?.length) this._emit({ id, type: 'skill', phase: 'edit', skills: sk });
      const targetFnName = prepared.scope.kind === 'scene' ? [`s${prepared.scope.sceneIndex + 1}`, `setup${prepared.scope.sceneIndex + 1}`] : null;
      const r = await this._askRepair(id, prepared.messages, body, 'edit', 2, { patchOnly: prepared.scope.kind === 'scene' || patchOnlyFor(body), targetFnName, allowEmptyPatches: false, llmOptions: { userEdit: true, maxTokens: prepared.codeEstimate.outputMaxTokens, estimate: prepared.codeEstimate } });
      anyUsageEstimated = !!this.meta(id).editBudget?.lastUsageEstimated;
      if (r.text == null) throw new Error(r.reason ? `${r.reason} Code cũ được giữ nguyên.` : 'Model không trả bản vá hợp lệ hoặc không có thay đổi — code được giữ nguyên.');
      let out = extractCode(r.text); if (!m.standalone) out = stripHeaderDecls(out);
      const patched = r.patched;
      /* RAIL CHỐNG VÒNG SỬA VÔ ÍCH: nếu bản mới KHÔNG KHÁC bản trên đĩa thì không có gì để kiểm tra lại —
         một lượt validate là một lượt Chromium vô ích và kết quả tool giống hệt lần trước, đủ để
         orchestrator quay vòng sửa trên đúng một code (đo build 20261013-074913: 5 repair + 3 edit,
         selfRepair 332.348 token, dừng chỉ vì đụng trần P0). */
      const next = patched != null ? patched : out;
      if (next === body) {
        const currentBudget = editBudget(this.meta(id), this.cfg);
        this.saveMeta(id, { status: m.status, editRail: { noop: true, instruction: String(instruction).slice(0, 160), at: new Date().toISOString() },
          editBudget: { ...currentBudget, pending: { id: randomUUID(), instruction, scope, at: new Date().toISOString(), reason: 'no_change' } } });
        this.stage(id, 'edit', 'error', 'RAIL: lượt chỉnh sửa không làm thay đổi code — không validate lại, hãy đổi cách mô tả yêu cầu');
        const v = this.meta(id).validation || { ok: false, errors: [], warns: [] };
        if (emitDone) this._emit({ id, type: 'done', ok: false });
        return { ...v, ok: false, status: 'rejected', noop: true };
      }
      if (prepared.scope.kind === 'scene') {
        guardVisualPatch(body, next, [{ scene: prepared.scope.sceneIndex + 1 }]);
        guardSceneText(body, next, prepared.scope.sceneIndex, instruction);
      }
      const before = this.meta(id), previousFingerprint = editValidationFingerprint(dir, m.format);
      let beforeImage = null, visionReview = 'unreviewed', evidence = null;
      if (prepared.visionEstimate) {
        const b = editBudget(this.meta(id), this.cfg);
        if (b.lastOutputExceeded || b.lastReservationExceeded || b.spentTokens + prepared.visionEstimate.totalTokens > b.limitTokens + extraTokens)
          throw new Error('Lượt sửa vượt dự toán; không gọi model chấm ảnh. Code được giữ nguyên.');
        beforeImage = await this._captureEditScene(id, prepared.scope.sceneIndex);
        evidence = createEditEvidence(dir, prepared.scope.sceneIndex);
        evidence.save('before', beforeImage);
      }
      beginEditTransaction(dir, { ...before, status: m.status, error: m.error });
      let rep;
      try {
        this._writeProject(id, next, 'edit: ' + instruction.slice(0, 60));
        let afterImage = null;
        if (evidence) {
          afterImage = await this._captureEditScene(id, prepared.scope.sceneIndex);
          evidence.save('after', afterImage);
        }
        if (patched != null) this.saveMeta(id, { patched: true });
        rep = await this.stageValidate(id, { repairs: 1, fast: true });
        if (!rep.ok) throw new Error('Bản sửa không qua kiểm tra: ' + JSON.stringify(rep.errors || []));
        const baselineValid = before.validation?.ok && before.validation.editFingerprint === previousFingerprint;
        const editedScenes = prepared.scope?.kind === 'scene' && Number.isInteger(prepared.scope.sceneIndex)
          ? [prepared.scope.sceneIndex + 1]
          : null;
        const visual = compareEditVisualWarnings(baselineValid ? before.validation.warns : null, rep.warns, { editedScenes });
        if (visual.regressions.length) throw new Error('Bản sửa tạo thêm lỗi bố cục; đã giữ bản cũ: ' + visual.regressions.map(item => item.example).join('; '));
        rep.editVisualChecks = { status: visual.checked ? 'no_detected_regression' : 'baseline_unavailable', method: 'layout_warnings' };
        if (prepared.visionEstimate) {
          const b = editBudget(this.meta(id), this.cfg);
          this.saveMeta(id, { editBudget: { ...b, reservedTokens: prepared.visionEstimate.totalTokens, reservationCharged: false } });
          const review = await this._llm(id, 'critic', editVisionMessages(instruction, beforeImage, afterImage), null, 'critic', { userEdit: true, maxTokens: prepared.visionEstimate.outputMaxTokens, estimate: prepared.visionEstimate });
          const reviewBudget = editBudget(this.meta(id), this.cfg);
          if (reviewBudget.lastOutputExceeded || reviewBudget.lastReservationExceeded)
            throw new Error('Lượt kiểm tra hình ảnh vượt giới hạn token; đã giữ bản cũ.');
          const result = parseEditVision(review.text);
          evidence.update({ status: result.regression ? 'rejected' : 'reviewed', review: result });
          if (result.regression) throw new Error('Model phát hiện lỗi hình ảnh nghiêm trọng mới: ' + result.issues.join('; '));
          visionReview = 'reviewed_no_detected_regression';
        }
        if (evidence) evidence.update({ status: 'accepted' });
        commitEditTransaction(dir);
      } catch (error) {
        if (evidence) { try { evidence.update({ status: 'rolled_back', error: error.message }); } catch {} }
        this._recoverEditTransaction(id);
        throw error;
      }
      this.saveMeta(id, { chat: [...(this.meta(id).chat || []), { instruction, at: new Date().toISOString(), ok: rep.ok }] });
      const finalBudget = editBudget(this.meta(id), this.cfg);
      this.saveMeta(id, { editBudget: { ...finalBudget, lastVisualReview: visionReview } });
      if (recordChat) this.chatSay(id, `Đã sửa ${prepared.scope.kind === 'scene' ? `cảnh ${prepared.scope.sceneIndex + 1}` : 'video'} và kiểm tra kỹ thuật; ${visionReview === 'unreviewed' ? 'chưa chấm lại thẩm mỹ' : 'đã so sánh các khung hình trước và sau'}.`, 'status');
      if (emitDone) this._emit({ id, type: 'done', ok: rep.ok }); return { ...rep, status: 'applied', scope: prepared.scope, visualReview: visionReview };
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        this._recoverEditTransaction(id);
        const nextStatus = m.validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
        this.saveMeta(id, { status: nextStatus, error: null });
        this.chatSay(id, '⏹ Đã dừng chỉnh sửa theo yêu cầu.', 'status');
        this.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
        if (emitDone) this._emit({ id, type: 'done', ok: false, cancelled: true });
        return { ok: false, cancelled: true, status: 'cancelled' };
      }
      const b = reserved ? editBudget(this.meta(id), this.cfg) : null;
      this.saveMeta(id, { status: 'error', error: e.message, ...(b ? { editBudget: { ...b, pending: { id: randomUUID(), instruction, scope, at: new Date().toISOString(), reason: 'edit_failed', error: String(e.message || '').slice(0, 300) } } } : {}) });
      this.stage(id, 'error', 'error', e.message); if (emitDone) this._emit({ id, type: 'done', ok: false, error: e.message }); throw e;
    }
    finally {
      if (ownsAbort) this._abort.delete(id);
      if (reserved) {
        const b = editBudget(this.meta(id), this.cfg), turnCharge = Math.max(0, b.spentTokens - editStartSpent);
        this.saveMeta(id, { editBudget: { ...b, reservedTokens: Math.max(0, b.reservedTokens - (b.lastEstimate?.totalTokens || 0)), reservationCharged: false, inFlight: null,
          ...(turnCharge ? { lastActualTokens: turnCharge, lastUsageEstimated: anyUsageEstimated || !!b.lastUsageEstimated } : {}) } });
      }
      this._editing.delete(id);
    }
  }

  async _captureEditScene(id, sceneIndex) { return captureEditScene(this.cfg, id, sceneIndex, this.base); }

  /** Sửa song song nhiều cảnh độc lập rồi ghép vào body.js và validate + re-critique 1 lần chung. */
  async editScenesParallel(id, sceneTasks = [], { reCritique = false, label = 'parallel scene edit', recordChat = false, emitDone = true } = {}) {
    if (this._editing.has(id)) throw Object.assign(new Error('Dự án đang có lượt sửa khác'), { status: 409 });
    this.cancelBackgroundReview(id);
    this._recoverEditTransaction(id);
    const dir = this.dir(id), m = this.meta(id);
    if (m.mode === 'reel') {
      const targetIndexes = [...new Set((sceneTasks || []).map(t => Number(t?.sceneIndex)).filter(Number.isInteger))].sort((a, b) => a - b);
      const combinedInstruction = (sceneTasks || [])
        .map(t => `Cảnh ${Number(t.sceneIndex) + 1}: ${String(t.instruction || '').trim()}`)
        .filter(Boolean)
        .join('\n');
      return await this.editReelScenes(id, targetIndexes, combinedInstruction, { reCritique, notifyRenderReady: false, emitDone });
    }
    if (m.sceneManifestV1) throw Object.assign(new Error('Video dùng manifest dữ liệu; sửa code tự do bị chặn.'), { status: 409, code: 'MANIFEST_CODE_EDIT_BLOCKED' });
    if (m.standalone) throw Object.assign(new Error('Dự án nhập từ file không hỗ trợ sửa từng cảnh song song.'), { status: 400 });

    const body = fs.readFileSync(path.join(dir, 'body.js'), 'utf8');
    const header = fs.readFileSync(path.join(dir, 'header.js'), 'utf8');
    const tl = readJson(path.join(dir, 'timeline.json'));
    const sbPath = path.join(dir, 'storyboard.json');
    const sb = fs.existsSync(sbPath) ? readJson(sbPath) : null;
    if (!sb || !Array.isArray(tl.scenes) || !tl.scenes.length) {
      throw Object.assign(new Error('Thiếu storyboard hoặc timeline để sửa từng cảnh.'), { status: 409 });
    }

    const taskMap = new Map();
    for (const item of sceneTasks || []) {
      const idx = Number(item?.sceneIndex);
      const instr = String(item?.instruction || '').trim();
      if (!Number.isInteger(idx) || idx < 0 || idx >= tl.scenes.length || !sb?.scenes?.[idx] || !instr) continue;
      if (!taskMap.has(idx)) {
        taskMap.set(idx, { sceneIndex: idx, instruction: instr, extraDiagnostics: item?.extraDiagnostics || null });
      }
    }
    const tasks = [...taskMap.values()].sort((a, b) => a.sceneIndex - b.sceneIndex);
    if (!tasks.length) throw Object.assign(new Error('Không có cảnh hợp lệ để chỉnh sửa'), { status: 400 });

    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    this._editing.add(id);
    let sharedBrowser = null;
    try {
      if (recordChat) {
        this.chatAppend(id, {
          role: 'user',
          text: `Sửa song song ${tasks.length} cảnh: ${tasks.map(t => `Cảnh ${t.sceneIndex + 1}`).join(', ')}`,
        });
      }
      this.saveMeta(id, { status: 'running', error: null });
      this.stage(id, 'edit', 'start', `Đang sửa song song ${tasks.length} cảnh (${tasks.map(t => `Cảnh ${t.sceneIndex + 1}`).join(', ')})…`);
      const sk = PHASE_SKILLS.edit; if (sk?.length) this._emit({ id, type: 'skill', phase: 'edit', skills: sk });
      const visualAssets = readVisualAssets(dir).assets;
      const concurrency = this.cfg.pipelineParallelRepairConcurrency || 3;

      const workerResults = await runWithConcurrency(tasks, concurrency, async (task) => {
        const sceneNum = task.sceneIndex + 1;
        try {
          let diagnostics = task.extraDiagnostics;
          if (!diagnostics) {
            const sceneRe = new RegExp(`(?:cảnh|scene)\\s*${sceneNum}\\b`, 'i');
            const sceneWarns = (Array.isArray(m.validation?.warns) ? m.validation.warns : [])
              .filter(w => typeof w === 'string' && sceneRe.test(w))
              .slice(0, 6);
            const sceneProblems = (Array.isArray(m.critique?.problems) ? m.critique.problems : [])
              .filter(p => Number(p?.scene) === sceneNum && (!p?.owner || p.owner === 'visual'))
              .slice(0, 5)
              .map(p => ({ severity: p.severity, where: p.where, issue: p.issue || p.problem, fix: p.fix || p.suggestion }));
            diagnostics = (sceneWarns.length || sceneProblems.length) ? { warns: sceneWarns, problems: sceneProblems } : null;
          }
          const context = sceneEditContext(body, task.sceneIndex, sb, tl, m.format, header, diagnostics);
          if (!context) return { sceneIndex: task.sceneIndex, patchedBody: null, error: 'scene_extraction_failed' };
          const prompt = sceneEditPrompt(context, task.instruction, visualAssets);
          const chunkCaps = sb?.scenes?.length ? collectChunkCapabilities(sb, [task.sceneIndex]) : null;
          const messages = [{ role: 'system', content: scopedCodegenSystem(chunkCaps) }, { role: 'user', content: prompt }];
          const outputMaxTokens = EDIT_OUTPUT_MAX;
          const estimate = estimateEdit(messages, outputMaxTokens);
          const targetFnName = [`s${sceneNum}`, `setup${sceneNum}`];
          const r = await this._askRepair(id, messages, body, 'edit', 2, {
            patchOnly: true,
            targetFnName,
            allowEmptyPatches: false,
            llmOptions: { userEdit: true, maxTokens: outputMaxTokens, estimate, sceneIndexes: [task.sceneIndex] },
          });
          if (r.text == null || r.patched == null) {
            return { sceneIndex: task.sceneIndex, patchedBody: null, error: r.reason || 'Patch không khớp hoặc không có thay đổi' };
          }
          guardVisualPatch(body, r.patched, [{ scene: sceneNum }]);
          guardSceneText(body, r.patched, task.sceneIndex, task.instruction);
          return { sceneIndex: task.sceneIndex, allowedFunctions: targetFnName, patchedBody: r.patched };
        } catch (err) {
          if (this.cancelled(id) || err?.code === 'JOB_CANCELLED' || err?.name === 'AbortError') throw err;
          return { sceneIndex: task.sceneIndex, patchedBody: null, error: err.message };
        }
      }, { shouldAbort: () => this.cancelled(id) });

      let validCandidates = workerResults.filter(r => r?.patchedBody);
      let merged = mergeSceneCandidates(body, validCandidates);
      const failedScenes = [
        ...workerResults.filter(r => !r?.patchedBody).map(r => ({ scene: r.sceneIndex + 1, reason: r?.error || 'no_patch' })),
        ...merged.rejectedScenes.map(r => ({ scene: r.sceneIndex + 1, reason: r.reason })),
      ];

      if (!merged.appliedScenes.length) {
        this.saveMeta(id, { status: m.status });
        this.stage(id, 'edit', 'error', 'Không cảnh nào được cập nhật hợp lệ; giữ nguyên bản hiện tại');
        const v = this.meta(id).validation || { ok: false, errors: [], warns: [] };
        if (emitDone) this._emit({ id, type: 'done', ok: false });
        return { ...v, ok: false, status: 'rejected', noop: true, appliedScenes: [], failedScenes };
      }

      const hasMockValidate = Object.prototype.hasOwnProperty.call(this, 'stageValidate');
      if (!hasMockValidate) {
        sharedBrowser = await launchBrowser(this.cfg);
      }

      const before = this.meta(id), previousFingerprint = editValidationFingerprint(dir, m.format);
      beginEditTransaction(dir, { ...before, status: m.status, error: m.error });
      let rep;
      let appliedSceneNums = merged.appliedScenes.map(idx => idx + 1);
      try {
        this._writeProject(id, merged.body, `${label} (${appliedSceneNums.map(n => `cảnh ${n}`).join(', ')})`);
        rep = await this.stageValidate(id, { repairs: 1, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
        if (!rep.ok && merged.appliedScenes.length > 1) {
          const badGrouped = groupIssuesByScene(rep.errors || [], { body: this.currentBody(id), sb, header });
          const badSet = new Set(badGrouped.sceneIndexes);
          const cleanCandidates = validCandidates.filter(c => merged.appliedScenes.includes(c.sceneIndex) && !badSet.has(c.sceneIndex));
          if (cleanCandidates.length > 0 && cleanCandidates.length < merged.appliedScenes.length) {
            const subMerged = mergeSceneCandidates(body, cleanCandidates);
            if (subMerged.appliedScenes.length > 0) {
              for (const idx of merged.appliedScenes) {
                if (!subMerged.appliedScenes.includes(idx)) failedScenes.push({ scene: idx + 1, reason: 'validation_failed' });
              }
              merged = subMerged;
              validCandidates = cleanCandidates;
              appliedSceneNums = merged.appliedScenes.map(idx => idx + 1);
              this._writeProject(id, merged.body, `${label} isolated (${appliedSceneNums.map(n => `cảnh ${n}`).join(', ')})`);
              rep = await this.stageValidate(id, { repairs: 1, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
            }
          }
        }
        if (!rep.ok) throw new Error('Bản sửa không qua kiểm tra: ' + JSON.stringify(rep.errors || []));

        const baselineValid = before.validation?.ok && before.validation.editFingerprint === previousFingerprint;
        let visual = compareEditVisualWarnings(baselineValid ? before.validation.warns : null, rep.warns, { editedScenes: appliedSceneNums });
        if (visual.regressions.length && appliedSceneNums.length > 1) {
          const regGrouped = groupIssuesByScene(visual.regressions.map(x => x.example), { body: this.currentBody(id), sb, header });
          const regSet = new Set(regGrouped.sceneIndexes);
          const cleanCandidates = validCandidates.filter(c => merged.appliedScenes.includes(c.sceneIndex) && !regSet.has(c.sceneIndex));
          if (cleanCandidates.length > 0 && cleanCandidates.length < merged.appliedScenes.length) {
            const subMerged = mergeSceneCandidates(body, cleanCandidates);
            if (subMerged.appliedScenes.length > 0) {
              for (const idx of merged.appliedScenes) {
                if (!subMerged.appliedScenes.includes(idx)) failedScenes.push({ scene: idx + 1, reason: 'layout_regression' });
              }
              merged = subMerged;
              appliedSceneNums = merged.appliedScenes.map(idx => idx + 1);
              this._writeProject(id, merged.body, `${label} isolated-layout (${appliedSceneNums.map(n => `cảnh ${n}`).join(', ')})`);
              rep = await this.stageValidate(id, { repairs: 1, fast: true, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
              if (!rep.ok) throw new Error('Bản sửa không qua kiểm tra: ' + JSON.stringify(rep.errors || []));
              visual = compareEditVisualWarnings(baselineValid ? before.validation.warns : null, rep.warns, { editedScenes: appliedSceneNums });
            }
          }
        }
        if (visual.regressions.length) {
          throw new Error('Bản sửa tạo thêm lỗi bố cục; đã giữ bản cũ: ' + visual.regressions.map(item => item.example).join('; '));
        }
        commitEditTransaction(dir);
      } catch (error) {
        this._recoverEditTransaction(id);
        throw error;
      }

      if (reCritique && appliedSceneNums.length) {
        if (!this.meta(id).critique && before.critique) {
          this.saveMeta(id, { critique: before.critique });
        }
        await this.stageCritique(id, { onlyScenes: appliedSceneNums, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
      }
      if (tl.audioPlan) {
        await this.stageAudioReview(id, {
          ...(sharedBrowser ? { browser: sharedBrowser } : {}),
          signal: this._abort.get(id)?.signal || null,
        });
      }

      this.saveMeta(id, {
        chat: [...(this.meta(id).chat || []), { instruction: `${label} (${appliedSceneNums.join(',')})`, at: new Date().toISOString(), ok: rep.ok }],
      });
      this.stage(id, 'edit', 'done', `Đã sửa xong ${appliedSceneNums.length} cảnh (${appliedSceneNums.map(n => `Cảnh ${n}`).join(', ')})`);
      if (recordChat) {
        this.chatSay(id, `✅ Đã sửa song song ${appliedSceneNums.map(n => `Cảnh ${n}`).join(', ')} và kiểm tra kỹ thuật xong.`, 'status');
      }
      if (emitDone) this._emit({ id, type: 'done', ok: !!rep.ok });
      return { ...rep, ok: true, status: 'applied', appliedScenes: appliedSceneNums, failedScenes };
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        this._recoverEditTransaction(id);
        const nextStatus = m.validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
        this.saveMeta(id, { status: nextStatus, error: null });
        this.chatSay(id, '⏹ Đã dừng chỉnh sửa theo yêu cầu.', 'status');
        this.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
        if (emitDone) this._emit({ id, type: 'done', ok: false, cancelled: true });
        return { ok: false, cancelled: true, status: 'cancelled' };
      }
      this.saveMeta(id, { status: m.validation?.ok ? 'ready' : 'error', error: e.message });
      this.stage(id, 'error', 'error', e.message);
      if (emitDone) this._emit({ id, type: 'done', ok: false, error: e.message });
      throw e;
    } finally {
      if (sharedBrowser) await sharedBrowser.close().catch(() => {});
      if (ownsAbort) this._abort.delete(id);
      this._editing.delete(id);
    }
  }

  normalizeChatAttachments(attachments) {
    return Array.isArray(attachments)
      ? attachments.slice(0, 8).filter(a => a && a.file).map(a => ({
          id: a.id, kind: a.kind, file: a.file, name: a.name || path.basename(a.file),
          width: a.width, height: a.height, ...(a.duration != null ? { duration: a.duration } : {}),
          ...(a.format ? { format: a.format } : {}),
          ...(a.pages != null ? { pages: a.pages } : {}),
          ...(a.wordCount != null ? { wordCount: a.wordCount } : {}),
          ...(a.charCount != null ? { charCount: a.charCount } : {}),
          ...(a.sizeBytes != null ? { sizeBytes: a.sizeBytes } : {}),
        }))
      : [];
  }

  /** Ghi tin nhắn người dùng vào meta.chat (một lần duy nhất cho mỗi lượt). */
  appendUserChat(id, message, { targetScene = null, attachments = [] } = {}) {
    const savedAttachments = this.normalizeChatAttachments(attachments);
    this.chatAppend(id, {
      role: 'user',
      text: String(message).slice(0, 2000),
      ...(targetScene ? { targetScene: targetScene.index + 1 } : {}),
      ...(savedAttachments.length ? { attachments: savedAttachments } : {}),
    });
    return savedAttachments;
  }

  /** Một lượt hội thoại: user nói → orchestrator trả lời bằng lời và/hoặc gọi tool.
      KHÔNG fallback pipeline (tự dựng lại cả video giữa hội thoại là bất ngờ và tốn model).
      Mỗi lượt chỉ ghi message user một lần (server có thể gọi appendUserChat trước khi vào hàng đợi và truyền userChatRecorded: true). */
  async chat(id, message, { targetScene = null, initialGeneration = false, attachments = [], userChatRecorded = false, callLlm = null, validate = undefined } = {}) {
    const before = this.meta(id), priorChat = Array.isArray(before.chat) ? before.chat : [];
    const savedAttachments = this.normalizeChatAttachments(attachments);
    const noBuildArtifacts = () => ['narrative.json', 'storyboard.json', 'timeline.json', 'header.js', 'project.js', 'out.mp4', 'research.json', 'vo']
      .every(file => !fs.existsSync(path.join(this.dir(id), file)));
    const hadNoPriorTurn = userChatRecorded
      ? (priorChat.length === 1 && priorChat[0]?.role === 'user')
      : priorChat.length === 0;
    const eligibleForEmptyOutputFallback = initialGeneration && !targetScene && hadNoPriorTurn
      && !(before.agent?.actions || []).some(action => action.ok) && noBuildArtifacts();
    try {
      this.saveMeta(id, { status: 'running', error: null });
      if (!userChatRecorded) this.appendUserChat(id, message, { targetScene, attachments: savedAttachments });
      const msgExplicitNoTts = wantsNoTts(message);
      const msgDurMatch = /\b(15|30|45|60)\s*(?:s|sec|giây)\b/i.exec(String(message || ''));
      const requestedReelDur = msgDurMatch
        ? Number(msgDurMatch[1])
        : (REEL_DURATIONS.includes(Number(before.duration)) ? Number(before.duration) : 15);
      const shouldRunReel = before.mode === 'reel';
      if (!shouldRunReel && !before.customVo && msgExplicitNoTts && noBuildArtifacts() && !before.noTts) {
        this.saveMeta(id, { noTts: true, tts: null, ...(msgDurMatch ? { duration: Number(msgDurMatch[1]) } : {}) });
      }
      if (shouldRunReel) {
        const reelPlanExists = fs.existsSync(path.join(this.dir(id), 'reel-plan.json'));
        const isInitialBuild = !reelPlanExists || initialGeneration;
        if (before.mode !== 'reel' || !before.noTts || (isInitialBuild && msgDurMatch && Number(before.duration) !== requestedReelDur)) {
          this.saveMeta(id, { mode: 'reel', noTts: true, tts: null, duration: requestedReelDur });
        }
        const isResumeCmd = /^(?:hãy\s+)?(?:tiếp tục(?:\s+(?:tiến trình|dựng|làm|bước|video))?|chạy tiếp|làm tiếp|dựng tiếp|resume)(?:\s+(?:đi|nốt|cho tôi|giúp tôi))?[.!\s]*$/i.test(String(message || '').trim());
        const rawReelMsg = String(message || '').trim();
        let targetIndexes = [];
        let scopedInstruction = rawReelMsg;
        if (!isInitialBuild && !isResumeCmd && reelPlanExists) {
          const existingPlan = readJson(path.join(this.dir(id), 'reel-plan.json'));
          const blockCount = Array.isArray(existingPlan?.blocks) ? existingPlan.blocks.length : 0;
          const isReelCriticFix = !targetScene
            && /(?:sửa|khắc phục|chỉnh|fix).*(?:chấm ảnh|critic|kiểm tra chất lượng|lỗi (?:hình|bố cục|chất lượng)|cảnh (?:bị )?lỗi|cảnh có vấn đề)/i.test(rawReelMsg);
          if (isReelCriticFix && Array.isArray(before.critique?.problems) && before.critique.problems.length) {
            const visualProbs = before.critique.problems.filter(p => p && p.severity !== 'info' && (!p.owner || p.owner === 'visual'));
            targetIndexes = [...new Set(visualProbs.map(p => Number(p.scene) - 1).filter(idx => Number.isInteger(idx) && idx >= 0 && idx < blockCount))].sort((a, b) => a - b);
            if (targetIndexes.length) {
              scopedInstruction = targetIndexes.map(idx => {
                const probs = visualProbs.filter(p => Number(p.scene) === idx + 1).slice(0, 4);
                return `Cảnh ${idx + 1}: ${probs.map(p => p.problem + (p.suggestion ? ` -> ${p.suggestion}` : '')).join('; ')}`;
              }).join('\n');
            }
          } else if (targetScene && Number.isInteger(targetScene.index) && targetScene.index >= 0 && targetScene.index < blockCount) {
            targetIndexes = [targetScene.index];
            scopedInstruction = `Cảnh ${targetScene.index + 1}: ${rawReelMsg}`;
          } else {
            const activePart = rawReelMsg.replace(/(?:giữ nguyên|không (?:đổi|thay đổi|sửa|chạm|đụng)(?: tới| đến| vào)?)\s+[^.,!;\n]+/gi, ' ');
            const wholeReelIntent = /(?:toàn bộ\s+(?:video|dự án|showreel|clip)|toàn\s+(?:video|showreel)|tất cả(?:\s+các)?\s+(?:cảnh|khối)|mọi\s+(?:cảnh|khối)|đổi\s+phong\s+cách\s+toàn\s+video|làm\s+lại\s+từ\s+đầu|viết\s+lại\s+toàn\s+bộ)/i.test(activePart);
            if (!wholeReelIntent) targetIndexes = extractTargetSceneIndexes(rawReelMsg, blockCount);
          }
        }
        const editInstruction = (!isInitialBuild && !isResumeCmd) ? scopedInstruction : '';
        const built = (!isInitialBuild && !isResumeCmd && targetIndexes.length >= 1)
          ? await this.editReelScenes(id, targetIndexes, scopedInstruction, {
              callCodeLlm: callLlm,
              validate,
              reCritique: validate !== false,
              notifyRenderReady: true,
              emitDone: false,
            })
          : await this.stageReelBuild(id, {
              editInstruction,
              callLlm,
              validate,
              notifyRenderReady: true,
              emitDone: false,
            });
        if (!built?.plan || this.cancelled(id)) return this.meta(id);
        const finalMeta = this.meta(id);
        const sayText = editInstruction
          ? (targetIndexes.length >= 1
              ? `✅ Đã cập nhật riêng ${targetIndexes.map(i => `Cảnh ${i + 1}`).join(', ')} (giữ nguyên toàn bộ các cảnh khác của Showreel). Mời bạn xem trước trên Preview.`
              : `✅ Đã cập nhật Showreel (${built.plan.blocks.length} khối · ${built.timeline.duration}s) và giữ nguyên các khối đã khóa. Mời bạn xem trước trên Preview.`)
          : `✅ Đã tạo xong Showreel ${built.timeline.duration}s (${built.plan.blocks.length} khối · ${built.timeline.bpm} BPM)! Mời bạn xem trước trên khung Preview và bấm nút **Xuất MP4** khi sẵn sàng render.`;
        this.chatSay(id, sayText, 'status');
        this._emit({ id, type: 'done', ok: !!finalMeta.validation?.ok });
        return finalMeta;
      }
      if (initialGeneration && !targetScene && before.userTemplateSnapshot?.id && before.userTemplateMode === 'strict') {
        this.saveMeta(id, { status: 'running', error: null, awaiting: null });
        this.chatSay(id, `Đang nhân bản theo khuôn **${before.userTemplateSnapshot.name || before.userTemplateId}** (giữ khung 100%, chỉ thay nội dung & lời bình mới)…`, 'status');
        const r = await this.generatePipeline(id, { from: 'storyboard', notifyRenderReady: true, callLlm, validate });
        this._emit({ id, type: 'done', ok: !!r.validation?.ok });
        return r;
      }
      if (before.briefIntake && !before.briefIntake.complete && !before.autoPilot && !targetScene) {
        if (isBrainstormOptOut(message)) {
          const completedIntake = {
            ...before.briefIntake,
            audience: before.briefIntake.audience || 'Người xem mục tiêu phù hợp chủ đề',
            outcome: before.briefIntake.outcome || 'Nắm bắt thông điệp cốt lõi và giá trị thực tế',
            pending: null,
            complete: true,
          };
          const finishedBrief = completeBrief(completedIntake);
          this.saveMeta(id, { briefIntake: completedIntake, brief: finishedBrief, brainstormOptOut: true, awaiting: null });
          if (askTechnique(this, id, finishedBrief)) {
            this._emit({ id, type: 'done', ok: false, needsReview: true });
            return this.meta(id);
          }
        } else {
          const intake = applyBriefAnswer(before.briefIntake, message);
          const missing = nextBriefQuestion(intake);
          if (missing) {
            const qid = 'q' + Date.now().toString(36).slice(-6);
            this.saveMeta(id, { briefIntake: { ...intake, pending: missing.field },
              awaiting: { question: missing.text, at: new Date().toISOString(), reason: 'brief', qid,
                ...(missing.options?.length ? { options: missing.options, multi: false, max: 1 } : {}) }, status: 'awaiting_input' });
            this.chatAsk(id, { text: missing.text, options: missing.options || [], qid });
            this.stage(id, 'agent', 'ask', 'Chờ hoàn thiện brief trước khi viết kịch bản hoặc tạo giọng đọc.');
            this._emit({ id, type: 'done', ok: false, needsReview: true });
            return this.meta(id);
          }
          this.saveMeta(id, { briefIntake: { ...intake, pending: null, complete: true }, brief: completeBrief(intake), awaiting: null });
          /* Kết thúc intake không đồng nghĩa được bỏ qua cổng kỹ thuật. Dùng đúng build_video rail của
             orchestrator: nó mở choice cards cho engine trước khi chạy TTS/codegen. */
          askTechnique(this, id, completeBrief(intake));
          this._emit({ id, type: 'done', ok: false, needsReview: true });
          return this.meta(id);
        }
      }
      if (before.awaiting?.reason === 'brief') {
        if (isBrainstormOptOut(message)) {
          this.saveMeta(id, { brainstormOptOut: true });
        } else {
          const cleanChoice = String(message || '').replace(/^Chọn:\s*/i, '').trim().slice(0, 300);
          if (cleanChoice) {
            const prevChoices = Array.isArray(this.meta(id).brainstormChoices) ? this.meta(id).brainstormChoices : [];
            if (!prevChoices.includes(cleanChoice)) {
              this.saveMeta(id, { brainstormChoices: [...prevChoices, cleanChoice].slice(-4) });
            }
          }
        }
      }
      const isAffirmative = /^(?:ok(?:ay)?|yes|đồng ý|làm đi|làm luôn|tiếp tục|cứ làm|được|go ahead|duyệt|bắt đầu dựng|dựng video|dựng đi|🚀 duyệt kịch bản & bắt đầu dựng|duyệt kịch bản)[.!\s]*$/i.test(String(message).trim());
      const hasInterruptedState = !!(before.interrupted || before.status === 'error' || ['storyboard', 'voice', 'analyze', 'timeline', 'code', 'validate', 'render'].includes(before.status));
      const hasStoryboardOnDisk = fs.existsSync(path.join(this.dir(id), 'storyboard.json'));
      const isResumeRequest = /^(?:hãy\s+)?(?:tiếp tục(?:\s+(?:tiến trình|dựng|làm|bước|video))?|chạy tiếp|làm tiếp|dựng tiếp|resume)(?:\s+(?:đi|nốt|cho tôi|giúp tôi))?[.!\s]*$/i.test(String(message).trim())
        || (isAffirmative && hasInterruptedState && hasStoryboardOnDisk);

      if (before.awaiting?.reason === 'story_approval' && isAffirmative) {
        this.saveMeta(id, { awaiting: null, status: 'running' });
        this.chatSay(id, before.noTts ? 'Đã duyệt kịch bản! Tiến hành dựng nhịp, hoạt họa và phối nhạc nền + hiệu ứng…' : 'Đã duyệt kịch bản! Tiến hành tạo giọng đọc và dựng hoạt họa…', 'status');
        const r = await this.generatePipeline(id, { from: 'tts' });
        this._emit({ id, type: 'done', ok: !!r.validation?.ok });
        return r;
      }

      if (isResumeRequest && hasStoryboardOnDisk) {
        const from = before.interrupted?.from || this.resumeFrom(id);
        if (from) {
          const fromNames = { storyboard: 'viết kịch bản', tts: 'tạo giọng đọc', code: 'dựng hoạt họa', validate: 'kiểm tra chất lượng' };
          this.saveMeta(id, { awaiting: null, status: 'running', interrupted: null, error: null });
          this.chatSay(id, `Đang tiếp tục tiến trình từ bước ${fromNames[from] || from}…`, 'status');
          const r = await this.generatePipeline(id, { from });
          this._emit({ id, type: 'done', ok: !!r.validation?.ok });
          return r;
        }
      }

      // Fast-path: when user targets a single scene on an already-generated project, edit that scene directly
      // without paying two extra orchestrator LLM turns.
      const d = this.dir(id);
      const hasReadyCode = ['project.js', 'body.js', 'storyboard.json', 'timeline.json'].every(f => fs.existsSync(path.join(d, f)));
      const msgStr = String(message || '').trim();
      const hasEditVerb = /(?:sửa|khắc phục|chỉnh|đổi|thêm|xóa|xoá|thay|dựng lại|vẽ lại|làm lại|thu gọn|phóng to|dịch|căn|tăng|giảm|bỏ|gắn|chèn|fix|edit|change|rewrite|update|replace|adjust|move|scale|resize)/i.test(msgStr);
      const looksQuestion = /\?\s*$/.test(msgStr) && !hasEditVerb;
      // Ignore preservation clauses like "giữ nguyên giọng đọc, nhạc nền và timeline" when detecting non-scene intents.
      const activeIntentStr = msgStr.replace(/(?:giữ nguyên|không (?:đổi|thay đổi|sửa|chạm|đụng)(?: tới| đến| vào)?)\s+[^.!;\n]+/gi, ' ');
      const isCriticQualityFix = !targetScene
        && /(?:sửa|khắc phục|chỉnh|fix).*(?:chấm ảnh|critic|kiểm tra chất lượng|lỗi (?:hình|bố cục|chất lượng)|cảnh (?:bị )?lỗi|cảnh có vấn đề)/i.test(msgStr);
      const notSceneScopedIntent = /(?:toàn bộ\s+(?:video|dự án|các cảnh|clip|bài)|toàn video|mọi cảnh|tất cả(?:\s+các)?\s+cảnh|xuất mp4|\brender\b|tạo video mới|viết lại từ đầu|(?:đổi|thay|sửa|tạo lại|tăng|giảm|tắt|bật)\s+(?:nhạc|âm thanh|giọng đọc|giọng|lời thoại|kịch bản|storyboard)|\b(?:voice|tts)\b)/i.test(activeIntentStr);
      if (!initialGeneration && !savedAttachments.length && !before.awaiting && !this.meta(id).sceneManifestV1 && hasReadyCode && !looksQuestion) {
        if (isCriticQualityFix && !process.env.MOCK_AGENT && !/selftest/i.test(process.argv[1] || '')) {
          const sb = readJson(path.join(d, 'storyboard.json'));
          const body = fs.readFileSync(path.join(d, 'body.js'), 'utf8');
          const header = fs.readFileSync(path.join(d, 'header.js'), 'utf8');
          const allCritic = (Array.isArray(before.critique?.problems) ? before.critique.problems : [])
            .filter(p => p && p.severity !== 'info');
          const visualCritic = allCritic.filter(p => !p.owner || p.owner === 'visual');
          const nonVisualCritic = allCritic.filter(p => p.owner && p.owner !== 'visual');
          const lawWarns = qualityLawHits(before.validation?.warns || []);
          const groupedVisual = groupIssuesByScene([...visualCritic, ...lawWarns], { body, sb, header });
          if (!groupedVisual.sceneIndexes.length) {
            const note = nonVisualCritic.length
              ? `Hiện chỉ còn lưu ý phần ${[...new Set(nonVisualCritic.map(p => p.owner))].join('/')} (không thuộc lỗi dựng hình từng cảnh): ${nonVisualCritic.slice(0, 3).map(p => `Cảnh ${p.scene}: ${p.problem}`).join('; ')}`
              : 'Hiện chưa ghi nhận lỗi hình ảnh hoặc bố cục nào ở các cảnh để sửa.';
            this.chatSay(id, note, 'say');
            this._emit({ id, type: 'done', ok: true });
            return this.meta(id);
          }
          const sceneTasks = groupedVisual.sceneIndexes.map(sceneIndex => {
            const sceneNum = sceneIndex + 1;
            const crList = visualCritic.filter(p => Number(p.scene) === sceneNum).slice(0, 4);
            const warnList = (groupedVisual.byScene.get(sceneIndex) || []).filter(x => typeof x === 'string').slice(0, 4);
            const bullets = [
              ...crList.map(p => `- [Critic ${p.severity || 'med'}] ${p.problem}${p.suggestion ? ` -> Gợi ý: ${p.suggestion}` : ''}`),
              ...warnList.map(w => `- [Bố cục] ${w}`),
            ];
            return {
              sceneIndex,
              instruction: `Sửa triệt để các vấn đề nhìn thấy ở Cảnh ${sceneNum} (giữ nguyên lời thoại, thời lượng và âm thanh):\n${bullets.join('\n')}`,
              extraDiagnostics: {
                warns: warnList,
                problems: crList.map(p => ({ severity: p.severity, issue: p.problem, fix: p.suggestion })),
              },
            };
          });
          const rep = await this.editScenesParallel(id, sceneTasks, {
            reCritique: visualCritic.length > 0,
            label: 'parallel critic fix',
            recordChat: false,
            emitDone: false,
          });
          if (rep?.noop || !rep?.appliedScenes?.length) {
            this.chatSay(id, 'Chưa áp dụng được bản vá cho các cảnh có vấn đề (mã nguồn được giữ nguyên). Bạn có thể chọn từng cảnh cụ thể để mô tả thêm.', 'say');
            this._emit({ id, type: 'done', ok: false });
            return this.meta(id);
          }
          const parts = [`✅ Đã sửa song song ${rep.appliedScenes.length} cảnh (${rep.appliedScenes.map(n => `Cảnh ${n}`).join(', ')}) và kiểm tra lại.`];
          if (rep.failedScenes?.length) parts.push(`Cảnh chưa đổi được: ${rep.failedScenes.map(f => `Cảnh ${f.scene}`).join(', ')}.`);
          if (nonVisualCritic.length) parts.push(`Lưu ý ${nonVisualCritic.length} góp ý lời/nhịp cần chỉnh riêng ở kịch bản nếu muốn.`);
          this.chatSay(id, parts.join(' '), 'say');
          this._emit({ id, type: 'done', ok: true });
          return this.meta(id);
        }
        if (!notSceneScopedIntent) {
          let directSceneIndex = targetScene && Number.isInteger(targetScene.index) ? targetScene.index : null;
          let uniqueHits = [];
          if (directSceneIndex == null && !process.env.MOCK_AGENT && !/selftest/i.test(process.argv[1] || '')) {
            const sb = readJson(path.join(d, 'storyboard.json'));
            uniqueHits = extractTargetSceneIndexes(msgStr, sb?.scenes?.length || 0);
            if (uniqueHits.length === 1) directSceneIndex = uniqueHits[0];
          }
          if (!targetScene && uniqueHits.length >= 2 && !process.env.MOCK_AGENT && !/selftest/i.test(process.argv[1] || '')) {
            const rep = await this.editScenesParallel(
              id,
              uniqueHits.map(idx => ({ sceneIndex: idx, instruction: message })),
              { reCritique: false, label: 'parallel multi-scene edit', recordChat: false, emitDone: false },
            );
            if (rep?.noop || !rep?.appliedScenes?.length) {
              this.chatSay(id, `Chưa áp dụng được thay đổi cho các cảnh ${uniqueHits.map(i => i + 1).join(', ')} (mã nguồn được giữ nguyên).`, 'say');
              this._emit({ id, type: 'done', ok: false });
              return this.meta(id);
            }
            const failedNote = rep.failedScenes?.length ? ` (chưa sửa được: Cảnh ${rep.failedScenes.map(f => f.scene).join(', ')})` : '';
            this.chatSay(id, `✅ Đã cập nhật song song ${rep.appliedScenes.map(n => `Cảnh ${n}`).join(', ')}${failedNote}. Mời bạn xem trước kết quả.`, 'say');
            this._emit({ id, type: 'done', ok: true });
            return this.meta(id);
          }
          if (Number.isInteger(directSceneIndex)) {
            const sbHash = targetScene?.hash || createHash('sha256').update(fs.readFileSync(path.join(d, 'storyboard.json'))).digest('hex');
            const rep = await this.edit(id, message, { scope: { kind: 'scene', sceneIndex: directSceneIndex, hash: sbHash }, owner: 'userEdit', recordChat: false, emitDone: false });
            if (rep?.status === 'needs_budget_choice') {
              const question = 'Ngân sách sửa video chưa đủ. Yêu cầu đã được lưu; hãy xem ước tính và chọn cách tiếp tục.';
              this.saveMeta(id, { status: 'awaiting_input', awaiting: { question, reason: 'edit_budget', at: new Date().toISOString() } });
              this.chatSay(id, question, 'status');
              this._emit({ id, type: 'done', ok: false, needsReview: true });
              return this.meta(id);
            }
            if (rep?.noop) {
              this.chatSay(id, `Chưa áp dụng được thay đổi cho Cảnh ${directSceneIndex + 1} (mã nguồn được giữ nguyên). Bạn hãy mô tả cụ thể hơn chi tiết cần chỉnh nhé.`, 'say');
              this._emit({ id, type: 'done', ok: false });
              return this.meta(id);
            }
            if (rep?.ok) {
              this.chatSay(id, `✅ Đã cập nhật Cảnh ${directSceneIndex + 1} xong. Mời bạn xem trước kết quả.`, 'say');
              this._emit({ id, type: 'done', ok: true });
              return this.meta(id);
            }
            this.chatSay(id, `Chưa áp dụng được thay đổi cho Cảnh ${directSceneIndex + 1} (đã giữ bản cũ).`, 'error');
            this._emit({ id, type: 'done', ok: false });
            return this.meta(id);
          }
        }
      }

      const r = await runChatTurn(this, id, message, { targetScene });
      this._emit({ id, type: 'done', ok: !r.awaiting, ...(r.awaiting ? { needsReview: true } : {}), ...(r.cancelled ? { cancelled: true } : {}) }); return r;
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        this._cancel.delete(id);
        const nextStatus = this.meta(id).validation?.ok ? 'ready' : (this.resumeFrom(id) || 'created');
        this.saveMeta(id, { status: nextStatus, error: null });
        this.chatSay(id, '⏹ Đã dừng xử lý theo yêu cầu.', 'status');
        this.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
        this._emit({ id, type: 'done', ok: false, cancelled: true });
        return this.meta(id);
      }
      const current = this.meta(id);
      const emptyOutput = e?.name === 'NoOutputGeneratedError'
        || /^No output generated(?:\.|$)/i.test(String(e?.message || ''))
        || e?.message === 'Orchestrator kết thúc mà chưa hoàn tất';
      const noActions = current.agent?.steps === 0 && !(current.agent?.actions || []).some(action => action.ok);
      const providerFailure = findProviderCallFailure(e);
      if (shouldFallbackAfterEmptyOutput({ eligible: eligibleForEmptyOutputFallback, emptyOutput, noActions,
        noArtifacts: noBuildArtifacts(), error: e })) {
        this.chatSay(id, 'Đang chuyển sang chế độ dựng video tự động…', 'status');
        this.stage(id, 'agent', 'progress', 'Đang tiếp tục các bước dựng video…');
        return await this.generatePipeline(id, { from: 'storyboard' });
      }
      const canResume = (before.interrupted || ['storyboard', 'voice', 'analyze', 'timeline', 'code', 'validate', 'render'].includes(before.status) || before.status === 'error' || fs.existsSync(path.join(this.dir(id), 'storyboard.json')))
        && !targetScene && emptyOutput && !providerFailure;
      if (canResume && fs.existsSync(path.join(this.dir(id), 'storyboard.json'))) {
        const from = before.interrupted?.from || this.resumeFrom(id);
        if (from) {
          const fromNames = { storyboard: 'viết kịch bản', tts: 'tạo giọng đọc', code: 'dựng hoạt họa', validate: 'kiểm tra chất lượng' };
          this.chatSay(id, `Hệ thống đang tự động tiếp tục từ bước ${fromNames[from] || from}.`, 'status');
          this.stage(id, 'agent', 'progress', `Đang tiếp tục từ bước ${fromNames[from] || from}.`);
          this.saveMeta(id, { awaiting: null, status: 'running', interrupted: null, error: null });
          const r = await this.generatePipeline(id, { from });
          this._emit({ id, type: 'done', ok: !!r.validation?.ok });
          return r;
        }
      }
      const message = providerFailure ? providerCallFailureMessage(e) : e.message;
      this.saveMeta(id, { status: 'error', error: message });
      this.chatSay(id, 'Không làm được: ' + message, 'error');
      this.stage(id, 'error', 'error', message);
      this._emit({ id, type: 'done', ok: false, error: message });
      if (providerFailure) throw Object.assign(new Error(message, { cause: e }), { code: 'LLM_PROVIDER_UNAVAILABLE' });
      throw e;
    }
  }

  async render(id, opts = {}) {
    /* P0: cổng đặt NGAY ĐÂY nên mọi đường vào (tool của agent, nút Render trên UI, CLI) đều phải qua. */
    const gate = renderBlock(this.meta(id), { force: !!opts.force });
    if (gate) { this.log(id, `Cổng xuất chặn (${gate.code}): ${gate.msg}`); throw new Error(gate.msg); }
    this.stage(id, 'render', 'start', 'Đang render video…');
    if (opts.width == null) { const f = getFormat(this.meta(id).format); opts.width = f.w; opts.height = f.h; }
    this.saveMeta(id, { exportAttempt: { failed: false }, render: null, qa: null });
    const ownsAbort = !this._abort.has(id);
    if (ownsAbort) {
      this._cancel.delete(id);
      this._abort.set(id, new AbortController());
    }
    const renderSignal = this._abort.get(id)?.signal || null;
    let r;
    try { r = await renderProject(this.cfg, id, {
      base: this.base, noTimeline: !!this.meta(id).standalone, signal: renderSignal, ...opts, log: m => this.log(id, m),
      onProgress: p => {
        const message = p.message || (Number.isFinite(p.frame) && Number.isFinite(p.total) ? `Khung ${p.frame}/${p.total}` : 'Đang render video…');
        this._emit({ id, type: 'stage', stage: 'render', status: 'progress', pct: p.pct, eta: p.eta, message });
        opts.onProgress?.(p);
      },
    });
      const criticalErrors = (r.errors || []).filter(e => !/Failed to load resource|favicon|status of 404/i.test(e));
      if (criticalErrors.length || !fs.existsSync(r.out) || fs.statSync(r.out).size <= 0 || r.frames !== Math.round(r.seconds * r.fps))
        throw new Error('Export chưa đủ frame hoặc có lỗi render: ' + (criticalErrors.length ? criticalErrors.join('; ') : `chưa đủ frame (${r.frames}/${Math.round(r.seconds * r.fps)})`));
    } catch (e) {
      if (this.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') {
        if (!ownsAbort) throw e;
        this._cancel.delete(id);
        this.log(id, '⏹ Đã dừng xuất MP4 theo yêu cầu.');
        this.stage(id, 'render', 'done', 'Đã dừng xuất MP4 theo yêu cầu');
        this._emit({ id, type: 'cancelled', reason: 'Đã dừng xuất MP4 theo yêu cầu' });
        return { cancelled: true };
      }
      this.saveMeta(id, { exportAttempt: { failed: true, error: String(e.message).slice(0, 400) } });
      throw e;
    } finally {
      if (ownsAbort && this._abort.get(id)?.signal === renderSignal) {
        this._abort.delete(id);
      }
    }
    const preRenderMeta = this.meta(id);
    const exported = publishMp4ToExports(this.cfg, this.dir(id), id, preRenderMeta);
    const renderMeta = {
      file: 'out.mp4',
      ...(exported ? { exportFile: exported.fileName, exportPath: exported.filePath } : {}),
      verified: true,
      watermark: !!r.watermark,
      version: preRenderMeta.versions || 0,
      frames: r.frames,
      width: r.width,
      height: r.height,
      fps: r.fps,
      samples: r.samples,
      shutter: r.shutter,
      threads: r.threads,
      size: r.size,
      seconds: r.seconds,
      loudness: r.finalLoudness,
      at: new Date().toISOString(),
    };
    this.saveMeta(id, { render: renderMeta });
    this.stageMetrics(id);
    this.stage(id, 'render', 'done', `${path.relative(process.cwd(), r.out)} · ${(r.size / 1e6).toFixed(1)} MB`, { result: r });
    const mAfterRender = this.meta(id);
    this.chatSay(
      id,
      `Video MP4 đã xuất hoàn tất (${r.width}×${r.height} · ${r.fps}fps · ${(r.size / 1e6).toFixed(1)} MB).`,
      'exported_video',
      undefined,
      { videoProjectId: id, render: renderMeta }
    );
    this.chatSay(
      id,
      'Đã kết thúc video này · Sẵn sàng tạo video tiếp theo',
      'session_break',
      undefined,
      {
        collectionId: mAfterRender.collectionId || id,
        sourceVideoId: id,
        creditCost: 10,
      }
    );
    await this.stageQA(id, r);
    return r;
  }

  /* ---------------- 6. QA kỹ thuật sau render (scripts/qa_video.py) ---------------- */
  /** Chạy qa_video.py (chỉ cần ffprobe/ffmpeg): LUFS/true peak, khung đen, đoạn tĩnh, im lặng, nhịp cảnh.
      Lỗi QA không làm render thất bại — chỉ hạ status thành needs_qa_fix. Preset rỗng = tắt. */
  stageQA(id, r) {
    const preset = this.cfg.qa?.preset; if (!preset) return null;
    const dir = path.dirname(r.out), script = path.join(this.cfg.root, 'scripts', 'qa_video.py');
    this.stage(id, 'qa', 'start', 'Đang kiểm tra chất lượng hình ảnh và âm thanh…');
    if (!fs.existsSync(script)) { this._qaDone(id, { ok: null, note: 'không tìm thấy qa_video.py' }); return null; }
    return new Promise(resolve => {
      const args = [script, r.out, '--preset', preset, '--json', path.join(dir, 'qa_report.json'), '--sheet', path.join(dir, 'sheet.png')];
      const env = { ...process.env };
      if (this.cfg.ffmpeg && this.cfg.ffmpeg.includes(path.sep)) env.PATH = path.dirname(this.cfg.ffmpeg) + path.delimiter + (env.PATH || ''); // script gọi ffmpeg/ffprobe từ PATH
      const p = spawn(this.cfg.qa?.python || 'python', args, { env, windowsHide: true });
      let out = '', err = '', timedOut = false, settled = false;
      p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
      const timer = setTimeout(() => { timedOut = true; p.kill(); }, 180000);
      p.on('error', e => { if (settled) return; settled = true; clearTimeout(timer); this._qaDone(id, { ok: null, note: 'Không chạy được QA (python?): ' + e.message }); resolve(null); });
      p.on('close', code => {
        if (settled) return; settled = true;
        clearTimeout(timer);
        if (timedOut) { this._qaDone(id, { ok: null, note: 'QA quá 180 s — bỏ qua' }); return resolve(null); }
        let rep = null; try { rep = JSON.parse(fs.readFileSync(path.join(dir, 'qa_report.json'), 'utf8')); } catch { /* script chết trước khi viết report */ }
        if (!rep) { this._qaDone(id, { ok: null, note: 'qa_video.py không viết được report — ' + (err.trim().split('\n').pop() || 'exit ' + code) }); return resolve(null); }
        this._qaDone(id, { ok: rep.errors.length === 0, report: rep, output: (out + '\n' + err).trim() });
        resolve(rep);
      });
    });
  }
  _qaDone(id, qa) {
    const rep = qa.report;
    this.saveMeta(id, { qa: { ok: qa.ok ?? null, note: qa.note || null, errors: rep?.errors || [], warnings: rep?.warnings || [], report: 'qa_report.json', sheet: 'sheet.png', at: new Date().toISOString() } });
    this.stageMetrics(id);
    if (qa.ok !== true && qa.ok !== false) { this.stage(id, 'qa', 'done', 'Đã bỏ qua bước kiểm tra tự động'); return; }
    if (qa.ok) this.stage(id, 'qa', 'done', `Kiểm tra hoàn tất · ${rep.warnings?.length || 0} lưu ý`, { report: rep });
    else { this.saveMeta(id, { status: 'needs_qa_fix' }); this.stage(id, 'qa', 'error', 'Cần điều chỉnh chất lượng: ' + (rep.errors || []).join('; '), { report: rep }); }
  }
}
