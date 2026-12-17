/**
 * Thư viện phong cách thị giác (12 nhãn) + mặc định cường độ theo vai kể chuyện.
 * Có hai nơi dùng chung một bảng này:
 *  - prompt kịch bản (storyboardPrompt) bắt model CHỌN một `style_id` thật, không mô tả tự do;
 *  - cổng `styleClash` + QA đo được sự KHÁC BIỆT thật, thứ mà cổng màu (paletteClash) không nhìn ra:
 *    hai video có thể 0/5 hex chung mà vẫn cùng một bố cục card bo tròn.
 * Cột `canvas` = khả thi tới đâu với runtime Canvas2D hiện tại (đừng hứa style runtime không vẽ nổi).
 */
export const STYLES = [
  { id: 'swiss_grid', name: 'Swiss Tech Explainer', canvas: 'full', shape: 'lưới rõ, đường nối mảnh, icon tối giản, khoảng trắng có chủ đích', motion: 'reveal có kiểm soát, vẽ đường dẫn, lắp ráp theo logic', transition: "lưới trượt: khối mới đẩy khối cũ theo trục lưới", avoid: 'mọi cảnh thành một hàng card giống nhau' },
  { id: 'neon_pop', name: 'Neon Pop Tech Promo', canvas: 'full', shape: 'tiêu đề khổng lồ, hình học táo bạo, khối đặc tương phản cao', motion: 'mask chữ, thay đổi tỷ lệ chủ thể, nhịp nhấn chính xác', transition: "chủ thể accent mở thành khung hình kế, không flash mặc định", avoid: 'bounce liên tục, zoom mọi câu thoại' },
  { id: 'blueprint', name: 'Technical Blueprint', canvas: 'full', shape: 'nền lưới bản vẽ, node, nét mảnh, nhãn chú giải, monospace cho nhãn', motion: 'đường → đường cong → polygon → khối phối cảnh; hatching và dashed hidden edges', transition: "đường nối vẽ ra tràn qua ranh giới rồi thành khung cảnh sau", avoid: 'màn hình thành mớ đường nối khó đọc' },
  { id: 'editorial_type', name: 'Editorial Kinetic Typography', canvas: 'full', shape: 'chữ là nhân vật chính, bố cục bất đối xứng, tương phản cỡ chữ lớn', motion: 'chữ đi qua rail/mask, compression, tracking, chuyển thành nét đồ họa theo lời đọc', transition: "chữ co thành rule hoặc cửa sổ mask để sinh chữ kế; không chồng hai tiêu đề", avoid: 'toàn bộ lời bình thành phụ đề khổng lồ' },
  { id: 'neo_brutalist', name: 'Neo-Brutalist Data Story', canvas: 'full', shape: 'mảng màu phẳng, viền dày, bóng cứng, khối bất đối xứng, số lớn', motion: 'chart build, thanh đo tăng giảm, so sánh trước/sau', transition: "khối đặc trượt vào, viền đen giữ nguyên suốt", avoid: 'trang trí làm giảm độ tin cậy số liệu' },
  { id: 'minimal_data', name: 'Minimal Data Visualization', canvas: 'full', shape: 'biểu đồ làm trung tâm, nhãn trực tiếp, không gian thoáng', motion: 'giá trị chạy, nối điểm dữ liệu, tương quan được làm rõ', transition: "trục biểu đồ giữ nguyên, chỉ dữ liệu đổi", avoid: 'hiệu ứng phóng đại khác biệt' },
  { id: 'dark_doc', name: 'Dark Cinematic Documentary', canvas: 'partial', shape: 'nền tối có chiều sâu, ánh sáng chọn lọc, silhouette', motion: 'nhịp chậm có trọng lượng, silhouette và khoảng trống', transition: "silhouette giữ anchor và biến đổi để hé nội dung sau", avoid: 'mọi video thành trailer bí ẩn' },
  { id: 'playful_geo', name: 'Playful Geometric Explainer', canvas: 'full', shape: 'hình khối đơn giản, màu tươi, ẩn dụ trực quan', motion: 'biến hình giữa ẩn dụ, stagger nhẹ, khám phá', transition: "hình trước biến hình thành hình sau", avoid: 'vui nhộn thay cho giải thích' },
  { id: 'retro_terminal', name: 'Retro Terminal / Pixel Interface', canvas: 'full', shape: 'cửa sổ log, con trỏ, HUD, nhãn monospace', motion: 'typing, scan có ý nghĩa, con trỏ điều khiển trạng thái PASS/FAIL', transition: "quét dòng/switch trạng thái FAIL→PASS", avoid: 'glitch không có nghĩa' },
  { id: 'product_ui', name: 'Product UI / Workflow Demo', canvas: 'full', shape: 'cửa sổ ứng dụng, panel, thanh công cụ, trạng thái trước/sau', motion: 'một container morph giữa button, input, player, chart; cursor click/drag; spring tới hạn', transition: "giữ cùng container, đổi kích thước/bo góc, chữ ra trước chữ mới vào", avoid: 'UI giả dày hơn lời bình' },
  { id: 'paper_collage', name: 'Paper Cutout / Analog Collage', canvas: 'partial', shape: 'lớp giấy, hình cắt, bố cục tạp chí (không texture ảnh ngoài — runtime cấm drawImage)', motion: 'nét bút chì resample, hatch reveal, lắp lớp theo mask', transition: "tờ giấy bị lật/xé, lớp sau lộ ra", avoid: 'làm mờ chữ vì "chất giấy"' },
  { id: 'split_compare', name: 'Split-Screen Comparison', canvas: 'full', shape: 'hai/vùng đối chiếu, cùng thước đo, nhãn phân biệt', motion: 'hai phía chạy đồng bộ, difference được tô, rồi về kết luận', transition: "vạch chia mở rộng, hai phía chạy cùng lúc", avoid: 'so sánh giả cân bằng khi dữ liệu không tương đương' },
  { id: 'cartoon_2d', name: 'Hoạt hình 2D (Cartoon SVG)', canvas: 'full', shape: 'nhân vật/mascot SVG đa khớp (V.kit.svgRig / V.kit.cartoonMascot), viền đậm sạch, bong bóng thoại & Comic FX', motion: 'chớp mắt tự động, nhép miệng khớp VO (lipSync), nhún đàn hồi squash-and-stretch, vẫy tay & hiệu ứng 10fps boil', transition: "nhân vật nhảy/chuyển đạo cụ đàn hồi, giữ cùng mascot và bảng màu xuyên suốt", avoid: 'SVG đứng im như sticker phẳng hoặc bong bóng thoại che phụ đề' },
  { id: 'story_chronicle', name: 'Kể chuyện minh họa (OverSimplified / Sử ký 2D)', canvas: 'full', shape: 'nhân vật minh họa viền mực đậm (V.kit.storyActor), phông cảnh sách tranh (storyBackdrop), bản đồ cổ (parchmentMap), đạo cụ biểu tượng (symbolicStill), nhãn pill trắng (storyPill), danh sách X/✓ (storyChecklist), mộc đỏ (storyStamp) và bảng chương đen (chapterCard)', motion: 'đổi 4 góc máy (toàn cảnh/cận mặt/qua vai/sau lưng) qua V.kit.storyCamera, gõ chữ địa danh-năm (placeDateTitle), bật pill tính cách (traitPills), chớp mắt & nhép miệng tự động', transition: 'bảng chương đen PHẦN N có gạch vàng + 1.5s nghỉ thở → gõ địa danh–năm nghiêng máy xuống cảnh mới; chuyển góc cận/qua vai theo nhịp đối thoại', avoid: 'đứng im 1 góc toàn cảnh suốt video, tường chữ dài, neon cyberpunk hay ảnh chụp web lạc tông' },
  { id: 'investigative_dossier', name: 'Hồ sơ điều tra (Dossier 2.5D + 3D Geo)', canvas: 'full', shape: 'địa cầu/đô thị 3D (V.kit.geoEarth3D, V.kit.geoCity3D), kho vật chứng 3D (V.kit.scaleVault3D), bàn hồ sơ (V.kit.deskBackdrop, V.kit.dossierCard, V.kit.scatterSlips, V.kit.stampSlam)', motion: 'zoom kinh-vĩ độ 3D, quét dạ quang, đóng mộc đàn hồi, thả cọc tiền xếp lớp & teletype tọa độ', transition: 'zoom bản đồ → đặt hồ sơ lên bàn → rải chứng cứ → slate đen Noir chốt câu hỏi mở', avoid: 'neon cyberpunk lạc tông, chữ nhỏ mất nét trên nền tối, hoặc bịa dữ kiện điều tra' },
  { id: 'launch_minimal', name: 'Product Launch Minimal (ElevenLabs / Apple)', canvas: 'full', shape: 'nền trắng ngà, chữ đen, một gradient thương hiệu (V.kit.launchMesh / V.kit.voiceOrb), giao diện sản phẩm dựng sạch làm hero, nhãn nhỏ, nhiều khoảng trống', motion: 'chữ hiện khớp giọng (V.kit.transcriptReveal), số đếm (V.kit.metricCounter), cột so sánh mọc lên (V.kit.benchmarkBars), quả cầu thở theo giọng, bộ ba chữ chốt (V.kit.wordTriad)', transition: 'giữ một phần tử (quả cầu/thẻ/khung) biến hình sang cảnh sau bằng V.kit.morphRect hoặc zoom xuyên qua; hầu như không cắt cứng', avoid: 'nhồi nhiều màu, icon trang trí, ảnh chụp màn hình thô mờ, cắt cảnh giật, bịa benchmark' },
];

export const styleIds = () => STYLES.map(s => s.id);
export const styleById = id => STYLES.find(s => s.id === id) || null;

/** Vai kể chuyện (CR2) → cường độ 0..1. Model được ghi đè, nhưng phải có số để codegen không đoán.
    Cùng một số này điều khiển MẬT ĐỘ nhạc/SFX và BIÊN ĐỘ hình — hai thứ phải đập cùng lúc. */
export const BEAT_INTENSITY = {
  hook: .55, paradox: .5, memory: .4, problem: .6, obstacle: .55, reveal: .8, tradeoff: .65, payoff: .9, cta: .75,
};
export const intensityFor = (beat, raw) => {
  const v = Number(raw);
  if (Number.isFinite(v) && raw !== null && raw !== '') return Math.min(1, Math.max(0, v));
  return BEAT_INTENSITY[String(beat || '').trim()] ?? .5;
};

/** Khối mô tả style in vào prompt kịch bản — ngắn, đủ để model chọn và để model codegen thi hành. */
export const styleLibraryBlock = () => STYLES.map(s =>
  `- \`${s.id}\` (${s.name}) · Canvas2D: ${s.canvas} — hình: ${s.shape}; chuyển động: ${s.motion}; chuyển cảnh: ${s.transition}; tránh: ${s.avoid}`).join('\n');

/* Từ khoá CHẠM BRIEF cho bộ xếp hạng bên dưới. Đây là cột "khi nào thì hợp" của chính 12 nhãn, không phải
   dữ liệu mới: nhờ nó harness đề xuất được ba phương án mà không cần thêm một lượt LLM (và không cần mạng).
   Đếm từ khoá KHÁC nhau xuất hiện trong brief, hoà thì theo thứ tự STYLES — kết quả tất định, test được. */
const KEYS = {
  swiss_grid: ['công nghệ', 'doanh nghiệp', 'nội bộ', 'quy trình', 'tài liệu', 'chuyên nghiệp', 'sản phẩm'],
  neon_pop: ['quảng cáo', 'promo', 'ra mắt', 'thương hiệu', 'sự kiện', 'giới trẻ', 'năng lượng', 'bán'],
  blueprint: ['kiến trúc', 'hệ thống', 'sơ đồ', 'luồng', 'kỹ thuật', 'tích hợp', 'mạng', 'bản vẽ'],
  editorial_type: ['quan điểm', 'triết lý', 'câu chuyện', 'bài học', 'thay đổi', 'con người', 'tuyên ngôn'],
  neo_brutalist: ['số liệu', 'dữ liệu', 'báo cáo', 'doanh thu', 'tăng trưởng', 'tương phản', 'thị trường'],
  minimal_data: ['biểu đồ', 'thống kê', 'dữ liệu', 'chỉ số', 'kpi', 'nghiên cứu', 'phân tích'],
  dark_doc: ['điều tra', 'rủi ro', 'hậu quả', 'bí ẩn', 'tài liệu', 'nguy hiểm', 'xung đột', 'bên lề'],
  playful_geo: ['giải thích', 'cơ bản', 'học', 'trẻ', 'ẩn dụ', 'dễ hiểu', 'cách hoạt động', 'hướng dẫn'],
  retro_terminal: ['lập trình', 'code', 'kỹ sư', 'terminal', 'api', 'bug', 'tự động hoá', 'dev'],
  product_ui: ['ứng dụng', 'giao diện', 'app', 'phần mềm', 'tính năng', 'dashboard', 'demo', 'workflow'],
  paper_collage: ['nghệ thuật', 'thủ công', 'tạp chí', 'cảm xúc', 'cộng đồng', 'di sản', 'sáng tạo'],
  split_compare: ['so sánh', 'trước sau', 'đối chiếu', 'ưu nhược', 'hai lựa chọn', 'vs', 'a/b'],
  cartoon_2d: ['hoạt hình', 'cartoon', 'mascot', 'nhân vật', 'svg', 'kurzgesagt', 'duolingo', 'kể chuyện', 'vui nhộn'],
  story_chronicle: ['kể chuyện', 'tiểu sử', 'cuộc đời', 'giai thoại', 'danh nhân', 'oversimplified', 'sử ký', 'nhân vật lịch sử', 'câu chuyện về'],
  investigative_dossier: ['điều tra', 'hồ sơ', 'vụ án', 'đại án', 'phanh phui', 'johnny harris', 'vox', 'rửa tiền', 'tài liệu', 'bản đồ'],
  launch_minimal: ['ra mắt', 'launch', 'saas', 'api', 'sdk', 'elevenlabs', 'apple', 'tính năng mới', 'nền tảng', 'tối giản', 'phần mềm', 'chatbot', 'ứng dụng', 'startup'],
};
const normKey = s => String(s || '').toLowerCase().normalize('NFC');
/* Trọng số = 1 / số nhãn cùng có từ khoá đó: "dashboard" chỉ product_ui có (tín hiệu mạnh), còn "dữ liệu"
   xuất hiện ở hai nhãn (tín hiệu yếu). Đếm số lần chạm thuần thì một từ generic đủ để đẩy nhãn đặc hiệu
   ra khỏi top 3 — đo thật: brief "Biểu đồ động, dashboard, timeline dữ liệu" KHÔNG có product_ui trong ba
   phương án. */
const KEY_W = (() => { const c = {}; for (const ks of Object.values(KEYS)) for (const k of ks) c[k] = (c[k] || 0) + 1; return c; })();

/** Ba phương án chữ ký thị giác cho một brief, loại các nhãn video gần nhất đã dùng.
    Không có từ khoá nào chạm → vẫn trả đủ n theo thứ tự thư viện (không bao giờ rỗng: đề xuất là bắt buộc,
    chặn để hỏi mới là thứ bị cấm). */
export const styleShortlist = (brief, avoid = [], n = 3) => {
  const b = normKey(brief), bad = new Set(avoid.map(a => (typeof a === 'string' ? a : a && a.style)).filter(Boolean));
  const scored = STYLES.map((s, i) => ({
    s, i,
    hit: (KEYS[s.id] || []).reduce((acc, k) => acc + (b.includes(normKey(k)) ? 1 / (KEY_W[k] || 1) : 0), 0),
  }));
  const ok = scored.filter(x => !bad.has(x.s.id));
  const pool = (ok.length >= n ? ok : scored).slice();
  pool.sort((a, b2) => b2.hit - a.hit || a.i - b2.i);
  return pool.slice(0, n).map(x => ({ id: x.s.id, name: x.s.name, why: x.s.shape.split(/[,;]/)[0].trim(), hit: x.hit }));
};

