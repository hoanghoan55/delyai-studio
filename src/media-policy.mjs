/**
 * Media Policy — one authoritative place that decides WHEN a real image/video is worth putting in a
 * video and WHEN it is not. Pure functions (no I/O) so prompts, the representation planner, the agent
 * and the UI all read the same verdicts.
 *
 * Rules the policy encodes (confirmed with the product owner):
 *  - User-uploaded files are used by default, but each one gets a role (evidence / product / broll /
 *    reference). A file that is unusable (error page, hard-blurry, tiny), a duplicate, or marked
 *    "chỉ tham khảo" is skipped WITH a stated reason. A file the user marks as mandatory is always used.
 *  - Auto-fetched web media is strict: evidence only, never Hook/CTA/abstract/2D scenes.
 */

const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();

const MANDATORY_RE = /\b(bat buoc|phai dung|phai co mat|dung ca|must use|must include|required)\b/;
const REFERENCE_RE = /\b(chi tham khao|chi de tham khao|tham khao thoi|dung de tham khao|reference only|for reference|dung dua vao video|khong dua vao video|khong dung trong video|do not use in video|don't use in video)\b/;

/** Hard resolution floors (shortest side, px). Below these the file looks broken when shown full-screen. */
export const MIN_IMAGE_SHORT_SIDE_HARD = 320;
export const MIN_VIDEO_SHORT_SIDE_HARD = 240;
/** Soft floors: still usable, but flagged as a caution. */
export const MIN_IMAGE_SHORT_SIDE_SOFT = 540;
export const MIN_VIDEO_SHORT_SIDE_SOFT = 480;
export const MIN_VIDEO_DURATION_SEC = 1;

export const ABSTRACT_CONTENT_TYPES = new Set(['abstract', '3d', 'diagram', 'illustration']);
const MEDIA_FRIENDLY_CONTENT_TYPES = new Set(['ui', 'real-world', 'code', 'text']);
const EDGE_BEATS = new Set(['hook', 'cta', 'paradox', 'memory']);

const isUploaded = a => Boolean(a && Array.isArray(a.tags) && a.tags.includes('uploaded'));
const isBriefUrl = a => Boolean(a && Array.isArray(a.tags) && a.tags.includes('brief-url'));
const isAutoSearch = a => Boolean(
  a && !isUploaded(a) && !isBriefUrl(a)
  && ((Array.isArray(a.tags) && a.tags.includes('auto-search')) || String(a.id || '').startsWith('research-')),
);
const noteOf = a => fold(a?.userNote || '');
const baseName = a => String(a?.file || a?.id || '').split('/').pop() || String(a?.id || 'tệp');

export const isMandatoryAsset = a => Boolean(a && (a.mustUse === true || MANDATORY_RE.test(noteOf(a))));
export const isReferenceOnlyAsset = a => Boolean(a && !isMandatoryAsset(a) && (a.referenceOnly === true || REFERENCE_RE.test(noteOf(a))));

const ROLE_LABEL = { evidence: 'bằng chứng', product: 'sản phẩm / chủ thể', broll: 'cảnh phụ (b-roll)', reference: 'tham khảo' };
export const roleLabel = role => ROLE_LABEL[role] || role;

/** evidence | product | broll | reference — what job this file does in the video. */
export function classifyAssetRole(asset) {
  if (!asset) return 'broll';
  if (isReferenceOnlyAsset(asset)) return 'reference';
  if (isAutoSearch(asset)) return 'evidence';
  const role = String(asset.role || '');
  if (role === 'screenshot' || role === 'screen-recording') return 'evidence';
  if (role === 'photo') return asset.kind === 'video' ? 'broll' : 'product';
  if (role === 'footage' || role === 'illustration') return 'broll';
  return asset.kind === 'video' ? 'broll' : 'product';
}

/**
 * Objective quality check. Only `hard` issues cause a skip (and never for mandatory files);
 * `soft` issues are advisory and only lower placement ranking.
 */
export function assessAssetQuality(asset, { aspect = 16 / 9 } = {}) {
  const issues = [];
  let severity = 'none';
  const add = (level, code, msg) => {
    issues.push({ level, code, msg });
    if (level === 'hard') severity = 'hard';
    else if (severity === 'none') severity = 'soft';
  };
  if (!asset) return { ok: false, severity: 'hard', issues: [{ level: 'hard', code: 'missing', msg: 'không tìm thấy tệp' }] };
  if (asset.usable === false) add('hard', 'unusable', 'nội dung không dùng được (trang lỗi/đăng nhập/banner che, hoặc ảnh trống/mờ)');
  if (asset.probeFailed) add('hard', 'probe', 'không đọc được tệp');
  const isVector = /\.svg$/i.test(String(asset.file || ''));
  const w = Number(asset.width), h = Number(asset.height);
  if (!isVector && w > 0 && h > 0) {
    const short = Math.min(w, h);
    const hardMin = asset.kind === 'video' ? MIN_VIDEO_SHORT_SIDE_HARD : MIN_IMAGE_SHORT_SIDE_HARD;
    const softMin = asset.kind === 'video' ? MIN_VIDEO_SHORT_SIDE_SOFT : MIN_IMAGE_SHORT_SIDE_SOFT;
    if (short < hardMin) add('hard', 'low-res', `độ phân giải quá thấp (${Math.round(short)}px)`);
    else if (short < softMin) add('soft', 'low-res-soft', `độ phân giải thấp (${Math.round(short)}px) — dễ bị mờ khi phóng to`);
    const ar = w / h;
    const fit = Math.min(aspect / ar, ar / aspect);
    if (fit < 0.3) add('soft', 'aspect', 'tỉ lệ khung lệch nhiều so với video, sẽ bị viền hoặc cắt');
  }
  if (asset.kind === 'video' && Number(asset.duration) > 0 && Number(asset.duration) < MIN_VIDEO_DURATION_SEC) {
    add('hard', 'too-short', `video quá ngắn (${Number(asset.duration).toFixed(1)}s)`);
  }
  if (asset.vision?.quality === 'poor') add('soft', 'poor-quality', 'AI đánh giá chất lượng ảnh/video kém');
  return { ok: severity === 'none', severity, issues };
}

const summaryKey = a => fold(a?.vision?.summary || '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Ids of near-duplicate uploads to drop (keep the highest-resolution one of each group). */
export function detectDuplicateAssets(assets = []) {
  const groups = new Map();
  for (const a of assets) {
    if (!a || a.kind === undefined) continue;
    const key = summaryKey(a);
    if (key.length < 12) continue;
    const gk = `${a.kind}|${Math.round(a.width || 0)}x${Math.round(a.height || 0)}|${key}`;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(a);
  }
  const dup = new Map();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const keep = [...list].sort((x, y) => Number(isMandatoryAsset(y)) - Number(isMandatoryAsset(x)) || (y.width * y.height || 0) - (x.width * x.height || 0))[0];
    for (const a of list) if (a !== keep && !isMandatoryAsset(a)) dup.set(a.id, keep.id);
  }
  return dup;
}

/**
 * Verdict for every user-uploaded image/video:
 *   { action: 'use' | 'skip' | 'reference', role, reason, mandatory, quality }
 */
export function planUploadedUsage(assets = [], { aspect = 16 / 9 } = {}) {
  const uploaded = assets.filter(a => a && isUploaded(a) && a.role !== 'logo' && ['image', 'video'].includes(a.kind));
  const dupOf = detectDuplicateAssets(uploaded);
  const out = new Map();
  for (const a of uploaded) {
    const mandatory = isMandatoryAsset(a);
    const quality = assessAssetQuality(a, { aspect });
    const role = classifyAssetRole(a);
    const name = baseName(a);
    let action = 'use';
    let reason = '';
    if (isReferenceOnlyAsset(a)) {
      action = 'reference';
      reason = `${name}: chỉ để tham khảo theo ghi chú của bạn nên không đưa vào khung hình`;
    } else if (!mandatory && quality.severity === 'hard') {
      action = 'skip';
      reason = `${name}: ${quality.issues.filter(i => i.level === 'hard').map(i => i.msg).join('; ')}`;
    } else if (dupOf.has(a.id)) {
      action = 'skip';
      reason = `${name}: trùng lặp với ${dupOf.get(a.id)} nên chỉ giữ bản tốt hơn`;
    }
    out.set(a.id, { action, role, reason, mandatory, quality });
  }
  return out;
}

/** Placement fit (higher = better) of a scene for a given media role. */
export function sceneMediaFit(scene = {}, { role = 'product', index = 0, total = 1 } = {}) {
  const plan = scene.render_plan || scene;
  const ct = fold(plan.contentType);
  const beat = fold(scene.beat) || (index === 0 ? 'hook' : index === total - 1 && total > 2 ? 'cta' : '');
  const text = fold([scene.name, scene.visual, plan.focalEntity, plan.visibleEvent].filter(Boolean).join(' '));
  let score = 0;
  if (MEDIA_FRIENDLY_CONTENT_TYPES.has(ct)) score += 2;
  else if (ct === 'data') score -= 1;
  else if (ABSTRACT_CONTENT_TYPES.has(ct)) score -= 2;
  if (/\b(giao dien|dashboard|website|trang web|demo|man hinh|ung dung|app|san pham|product|screenshot|thao tac|review)\b/.test(text)) score += 1;
  if (EDGE_BEATS.has(beat)) {
    if (role === 'evidence') score -= 3;
    else if (role === 'broll') score -= beat === 'cta' ? 1 : 0;
  }
  return score;
}

/** True when auto-fetched (research) media may appear in this scene. */
export function allowsAutoFetchedMedia({ beat = '', contentType = '' } = {}) {
  if (EDGE_BEATS.has(fold(beat))) return false;
  const ct = fold(contentType);
  return !(ABSTRACT_CONTENT_TYPES.has(ct) || ct === 'data');
}

function usedScenesOf(sb, assetId) {
  const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
  const used = [];
  scenes.forEach((sc, i) => {
    const rp = sc?.render_plan || {};
    const rep = rp.representation || {};
    const hit = rep.assetId === assetId
      || rep.mediaShot?.assetId === assetId
      || rep.mediaShot?.compareWith?.assetId === assetId
      || (Array.isArray(sc?.shots) && sc.shots.some(sh => sh?.representation?.assetId === assetId));
    if (hit) used.push(i + 1);
  });
  return used;
}

/** Per-asset decision report persisted in meta and shown in the Asset tab. */
export function buildMediaDecisions({ storyboard = null, assets = [], aspect = 16 / 9 } = {}) {
  const media = assets.filter(a => a && a.role !== 'logo' && ['image', 'video'].includes(a.kind));
  const plan = planUploadedUsage(media, { aspect });
  const decisions = [];
  for (const a of media) {
    const scenes = usedScenesOf(storyboard, a.id);
    const verdict = plan.get(a.id);
    const role = verdict?.role || classifyAssetRole(a);
    const name = baseName(a);
    const cautions = (verdict?.quality || assessAssetQuality(a, { aspect })).issues.filter(i => i.level === 'soft').map(i => i.msg);
    let decision, reason;
    if (scenes.length) {
      decision = 'used';
      reason = `Dùng làm ${roleLabel(role)} ở Cảnh ${scenes.join(', ')}${cautions.length ? ` (lưu ý: ${cautions.join('; ')})` : ''}`;
    } else if (verdict?.action === 'reference') {
      decision = 'reference';
      reason = verdict.reason;
    } else if (verdict?.action === 'skip') {
      decision = 'skipped';
      reason = verdict.reason;
    } else if (isUploaded(a)) {
      decision = 'unused';
      reason = `${name}: chưa có cảnh nào phù hợp để đặt tư liệu này`;
    } else if (isAutoSearch(a)) {
      decision = 'unused';
      reason = `${name}: không có cảnh nào nói đúng về nguồn này nên không đưa vào video`;
    } else {
      decision = 'unused';
      reason = '';
    }
    decisions.push({ assetId: a.id, file: a.file, role, decision, scenes, reason, uploaded: isUploaded(a), mandatory: isMandatoryAsset(a) });
  }
  return decisions;
}

/** One concise Vietnamese chat line when something the user uploaded is NOT in the video. '' otherwise. */
export function summarizeMediaDecisions(decisions = []) {
  const up = decisions.filter(d => d.uploaded);
  const skipped = up.filter(d => d.decision === 'skipped');
  const refs = up.filter(d => d.decision === 'reference');
  const unused = up.filter(d => d.decision === 'unused');
  if (!skipped.length && !refs.length && !unused.length) return '';
  const used = up.filter(d => d.decision === 'used').length;
  const parts = [`Về tư liệu bạn tải lên: đã đưa ${used}/${up.length} tệp vào video`];
  if (skipped.length) parts.push(`bỏ qua — ${skipped.map(d => d.reason).join('; ')}`);
  if (refs.length) parts.push(`chỉ tham khảo — ${refs.map(d => d.reason).join('; ')}`);
  if (unused.length) parts.push(`chưa gắn — ${unused.map(d => d.reason).join('; ')}`);
  return `${parts.join(' · ')}. Muốn ép dùng một tệp, ghi chú "dùng bắt buộc" vào tệp đó (hoặc nhắn mình cảnh cần đặt).`;
}

export const MEDIA_POLICY_PROMPT_VI = `# CHÍNH SÁCH DÙNG ẢNH/VIDEO — KHI NÀO DÙNG, KHI NÀO KHÔNG
## NÊN dùng media thật khi
- Cảnh cần BẰNG CHỨNG có thật (giao diện/trang web/repo/bài báo/số liệu thật): dùng ảnh chụp (image) làm nhân vật chính; chỉ dùng video khi cảnh mô tả đúng thao tác thật trên trang/app đó.
- Cảnh giới thiệu SẢN PHẨM / chủ thể / địa điểm thật mà người dùng đã cung cấp: ảnh hoặc video sản phẩm làm hero (35–55% khung).
- Cảnh cần cảm giác đời thực (b-roll) và có footage khớp đúng chủ đề cảnh.
## KHÔNG dùng media khi
- Hook mở đầu bằng đồ họa/chữ, cảnh CTA kết, cảnh khái niệm trừu tượng, sơ đồ, biểu đồ/dữ liệu: tự dựng đồ họa (svg/canvas2d/d3/three). Ngoại lệ duy nhất: ảnh sản phẩm người dùng tải lên.
- Phong cách 2D / hoạt hình / vẽ tay: chỉ dùng media người dùng tải lên hoặc link người dùng dán; KHÔNG nhét ảnh chụp/video web tự lấy.
- Tư liệu sai chủ đề, trang blog chung chung, trang lỗi/đăng nhập/cookie, ảnh mờ/vỡ/quá nhỏ, logo hay watermark của bên thứ ba, hoặc trùng lặp tư liệu khác.
- Tư liệu người dùng ghi chú "chỉ tham khảo": chỉ lấy thông tin, KHÔNG đưa vào khung hình.
## Vai trò → cách dùng
- evidence (ảnh chụp UI/trang, quay màn hình): chiếu thật; ảnh có thể zoom/spotlight/callout vào vùng nổi bật; video chiếu sạch toàn khung, KHÔNG vẽ đè.
- product (ảnh sản phẩm/chủ thể): hero rõ nét, một chủ thể, chữ đặt ngoài vùng chủ thể.
- broll (footage/minh họa): lớp nền chuyển động, giảm sáng/độ tương phản để chữ đọc được, không giành vai chính với lời thoại.
- Video quảng bá thương hiệu / ra mắt sản phẩm (SaaS, app, API): ưu tiên DỰNG LẠI giao diện sạch bằng kit (ui/chatThread/codeType) thay vì dán ảnh chụp màn hình thô; chỉ dùng ảnh chụp thật khi người dùng tải lên hoặc cần bằng chứng trực tiếp. Ảnh chụp thật vẫn hợp hơn cho video tin tức/review.
## Nguyên tắc trình bày
- Mỗi cảnh tối đa MỘT media hero (thêm một ảnh nữa chỉ khi so sánh trước/sau). Không dùng một tệp ở quá 2 cảnh; media tự lấy tối đa 1–2 cảnh bằng chứng.
- Chữ/phụ đề nằm ngoài vùng thông tin của media; không kéo giãn méo — tỉ lệ khác khung thì dùng frameStyle/fit phù hợp.
- Tệp người dùng ghi "bắt buộc / phải dùng" LUÔN phải xuất hiện, kể cả chất lượng thấp (chọn cảnh tốt nhất, đặt gọn). Hệ thống sẽ tự báo cho người dùng lý do khi một tệp bị bỏ qua — đừng âm thầm bỏ.`;
