/* Menu kỹ thuật dựng hình cho câu hỏi trước khi tạo video.
   ENGINES ở src/creative.mjs là enum duy nhất mà validator đo được (web/studio.js đánh dấu
   `used(name)` cho TỪNG engine một), nên danh sách dưới đây không được phép có tên ngoài enum đó —
   một lựa chọn không đo được sẽ biến câu trả lời của người dùng thành lỗi "khai X nhưng không render
   layer thật" ở check_project. */
import { ENGINES } from './creative.mjs';

export const MAX_ENGINES = 2;

/** `keys` là từ khoá CHUẨN HOÁ (không dấu, chữ thường) khớp trên lời người dùng, không phải trên
    brief do model viết lại — bài học từ styleShortlist: bản tóm tắt làm rơi đúng chữ người dùng nói. */
export const ENGINE_MENU = [
  { id: 'canvas2d', label: 'Canvas 2D', sub: 'chữ lớn, biểu đồ phẳng, card, motion đồ hoạ',
    keys: ['canvas', '2d', 'phang', 'flat', 'card', 'the', 'typography', 'chu', 'minh hoa'] },
  { id: 'three', label: 'Three.js 3D', sub: 'không gian, sản phẩm, mô hình, camera thật',
    keys: ['3d', 'three', 'threejs', 'khong gian', 'san pham', 'mo hinh', 'kien truc', 'robot', 'chip', 'gpu'] },
  { id: 'd3', label: 'D3 data-viz', sub: 'biểu đồ dựng từ số liệu thật',
    keys: ['bieu do', 'du lieu', 'data', 'chart', 'statistic', 'so lieu', 'dashboard'] },
  { id: 'svg', label: 'SVG', sub: 'đường nét, mask, path vẽ theo thời gian',
    keys: ['svg', 'icon', 'logo', 'line art', 'duong net', 'vector', 'so do', 'sdo'] },
  { id: 'shader', label: 'GLSL shader', sub: 'trường màu, hạt, hiệu ứng điểm ảnh',
    keys: ['shader', 'glsl', 'particle', 'noise', 'song', 'truong mau', 'hoan my'] },
  { id: 'html', label: 'HTML / UI', sub: 'dựng lại giao diện web, app, landing',
    keys: ['ui', 'giao dien', 'web', 'app', 'landing', 'man hinh'] },
  { id: 'image', label: 'Ảnh thật', sub: 'spotlight ảnh, Ken Burns, tư liệu',
    keys: ['anh', 'photo', 'image', 'chup', 'gallery', 'tu lieu'] },
  { id: 'video', label: 'Footage', sub: 'clip thao tác, màn quay thật',
    keys: ['footage', 'clip', 'quay', 'screen record'] },
  { id: 'lottie', label: 'Lottie', sub: 'animation vector có sẵn tệp', keys: ['lottie'] },
];

const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
/* Khớp CẢ TỪ, không khớp chuỗi con: 'hat' là một phần của "that", 'anh' của "bảng" — substring
   biến mọi brief tiếng Việt thành dương tính giả (đo ngay lần chạy đầu: 'shader' ăn điểm vì chữ
   "thật"). Ký tự không phải chữ-số coi như khoảng trắng nên "3D," vẫn khớp key '3d'. */
const wordify = t => ' ' + norm(t).replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ') + ' ';

/* Trọng số nghịch: "dashboard" chỉ một mục có (tín hiệu mạnh), "du lieu" chạm nhiều mục (yếu). */
const KEY_W = (() => { const c = {}; for (const e of ENGINE_MENU) for (const k of e.keys) c[k] = (c[k] || 0) + 1; return c; })();

/** Ba phương án kỹ thuật hợp một lời yêu cầu. Không có từ khoá nào chạm vẫn trả đủ n theo thứ tự
    menu — đề xuất là bắt buộc, để người dùng trông thấy khoảng trống mới là thứ bị cấm.
    `haveKinds` = các kind asset có thật trong project (readVisualAssets). image/video/lottie bị loại
    khi không có tệp: mời một kỹ thuật mà project không thể hiện thực được thì validator sẽ kết luận
    "khai X nhưng không render layer thật" và đốt vòng tự sửa. */
const NEEDS_FILE = ['image', 'video', 'lottie'];
export function engineShortlist(text, n = 3, haveKinds = []) {
  const have = new Set(haveKinds || []);
  const pool = ENGINE_MENU.filter(e => !NEEDS_FILE.includes(e.id) || have.has(e.id));
  const b = wordify(text);
  const scored = pool.map((e, i) => ({
    e, i, hit: e.keys.reduce((a, k) => a + (b.includes(wordify(k)) ? 1 / (KEY_W[k] || 1) : 0), 0),
  }));
  scored.sort((x, y) => y.hit - x.hit || x.i - y.i);
  return scored.slice(0, n).map(({ e, hit }) => ({ id: e.id, label: e.label, sub: e.sub, hit }));
}

export const engineLabel = id => (ENGINE_MENU.find(e => e.id === id) || {}).label || id;

/** Một danh sách engine do người dùng/model trả về → chỉ giữ tên có thật, tối đa MAX_ENGINES. */
export const pickEngines = raw => (Array.isArray(raw) ? raw : [raw]).map(x => String(x || '').trim())
  .filter(x => ENGINES.includes(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, MAX_ENGINES);

/** Ép kế hoạch dựng theo danh sách người dùng đã chốt. Cắt ở ĐÂY (sau normalizeStoryboard) vì
    render_plan của cảnh và từng shot đi qua hai đường khác nhau, còn codegen + validator chỉ đọc
    kết quả cuối. Model khai engine ngoài danh sách → thay bằng danh sách đã chốt, kể cả khi giao
    thoa rỗng: ý người dùng thắng ý model, đó là toàn bộ lý do của câu hỏi. */
export function pinEngines(sb, pinned) {
  const want = pickEngines(pinned);
  if (!want.length || !Array.isArray(sb?.scenes)) return sb;
  const clamp = plan => {
    if (!plan || typeof plan !== 'object') return plan;
    /* Giao lấy tay, KHÔNG qua pickEngines: hàm đó cắt trần 2 phần tử nên ăn mất phương án của
       người dùng khi phép hợp có cả engine ngoài danh sách chốt. */
    const kept = (plan.engines || []).map(x => String(x).trim()).filter(e => want.includes(e));
    return { ...plan, engines: kept.length ? kept : want };
  };
  return { ...sb, scenes: sb.scenes.map(s => ({ ...s, ...(s.render_plan ? { render_plan: clamp(s.render_plan) } : {}),
    ...(Array.isArray(s.shots) ? { shots: s.shots.map(sh => clamp(sh)) } : {}) })) };
}
