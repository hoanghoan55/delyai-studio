import { useMemo, useRef, useState } from 'react';
import { useS } from './state.mjs';
import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconClock,
  IconCopy,
  IconFileText,
  IconFilm,
  IconHeadphones,
  IconPalette,
  IconPaperclip,
  IconSliders,
  IconSpark,
  IconStudio,
  IconWand,
} from './Icons.jsx';

const FORMULA_STEPS = [
  {
    num: '01',
    title: 'Định dạng & Thời lượng',
    tag: '9:16 · 30s hoặc 16:9 · 60s',
    desc: 'Chốt rõ khung dọc (TikTok/Shorts/Reels) hay khung ngang (YouTube) và độ dài mục tiêu để AI chia số cảnh hợp lý ngay từ đầu.',
  },
  {
    num: '02',
    title: '1 Chủ đề + 1 Góc nhìn chính',
    tag: 'Tập trung 1 thông điệp',
    desc: 'Video dưới 60 giây đẹp nhất khi xoay quanh đúng 1 câu chuyện hoặc 1 vấn đề cốt lõi, thay vì nhồi 4-5 ý rời rạc.',
  },
  {
    num: '03',
    title: 'Người xem & Nhịp giọng đọc',
    tag: 'Nhanh trẻ trung / Phân tích sâu',
    desc: 'Nêu rõ ai sẽ xem video (người đi làm, sinh viên, chủ shop...) và giọng điệu mong muốn để lời thoại VieNeu tự nhiên, đúng tệp.',
  },
  {
    num: '04',
    title: 'Phong cách hình ảnh',
    tag: 'Hoạt hình 2D / Biểu đồ / Tin tức',
    desc: 'Chỉ định rõ phong cách như Hoạt hình 2D (Cartoon SVG), Tin tức 24h, Biểu đồ kiến thức hay Demo sản phẩm để hình ảnh đồng bộ.',
  },
  {
    num: '05',
    title: 'Tư liệu thật & Câu chốt CTA',
    tag: 'Link bài báo / Ảnh & Video demo',
    desc: 'Dán link web/bài báo hoặc kéo-thả ảnh, clip màn hình sản phẩm vào ô chat để AI dựng từ dữ kiện thật, tránh số liệu giả.',
  },
];

const COMPARE_CASES = [
  {
    label: 'Giải thích kiến thức / Hoạt hình 2D',
    bad: 'Làm video giải thích AI Agent là gì',
    badReason: 'Quá chung chung: AI không biết thời lượng, phong cách hình ảnh, đối tượng xem hay ví dụ minh họa nào.',
    good: 'Làm video dọc 9:16 dài 30 giây phong cách Hoạt hình 2D (Cartoon SVG) có mascot Robot AI dẫn chuyện, giải thích AI Agent cho người mới chưa biết kỹ thuật. So sánh trực quan giữa Chatbot chỉ trả lời và AI Agent tự đặt vé, gửi mail từng bước. Nhịp nhanh, vui nhộn, kèm bong bóng thoại ngắn và câu chốt kêu gọi lưu video.',
    goodReason: 'Đủ 5 yếu tố: định dạng 9:16 30s, phong cách Hoạt hình 2D có mascot, đối tượng người mới, phép so sánh rõ ràng và CTA.',
  },
  {
    label: 'Demo sản phẩm / App có tư liệu thật',
    bad: 'Giới thiệu website của tôi cho hay vào',
    badReason: 'Thiếu link/ảnh chụp thật và không nói rõ tính năng nào cần phóng to làm điểm nhấn.',
    good: 'Video ngang 16:9 dài 45 giây giới thiệu ứng dụng web của tôi cho creator làm kênh TikTok. Cảnh 1 nêu nỗi đau phải mở 5 phần mềm để dựng 1 video; cảnh 2-3 dùng clip quay màn hình đính kèm, phóng to bước gõ 1 câu lệnh ra kịch bản và xuất MP4; cảnh 4 chốt ưu đãi dùng thử ngay trên trình duyệt.',
    goodReason: 'Chỉ rõ vai trò từng cảnh, gắn đúng tư liệu demo đính kèm và điểm cần zoom nổi bật.',
  },
];

const SAMPLE_CATEGORIES = [
  { id: 'all', label: 'Tất cả mẫu' },
  { id: 'cartoon', label: 'Hoạt hình 2D SVG' },
  { id: 'knowledge', label: 'Kiến thức & Biểu đồ' },
  { id: 'news', label: 'Tin tức & Báo chí' },
  { id: 'product', label: 'Demo App & Sản phẩm' },
  { id: 'motion', label: 'Motion 15s không lời' },
];

const PROMPT_SAMPLES = [
  {
    id: 'cartoon-explainer',
    category: 'cartoon',
    badge: 'HOẠT HÌNH 2D · SVG',
    title: 'Mascot hoạt hình giải thích kiến thức',
    format: 'tiktok',
    duration: 30,
    stylePreset: 'preset:cartoon_2d',
    why: 'Kích hoạt nhân vật SVG đa khớp chớp mắt, nhép miệng theo giọng đọc VieNeu và hiệu ứng bóng đèn, bong bóng thoại.',
    prompt: 'Làm video dọc 9:16 dài 30 giây phong cách Hoạt hình 2D (Cartoon SVG) có nhân vật mascot dẫn chuyện vui nhộn, nhép miệng theo giọng đọc, giải thích vì sao uống cà phê ngay sau khi ngủ dậy lại dễ gây mệt vào buổi chiều. Dùng bong bóng thoại ngắn, hiệu ứng bóng đèn ý tưởng khi đưa ra khung giờ uống tối ưu (sau khi thức dậy 90 phút) và kết thúc bằng lời nhắc lưu lại mẹo hay.',
  },
  {
    id: 'cartoon-story',
    category: 'cartoon',
    badge: 'HOẠT HÌNH 2D · KỂ CHUYỆN',
    title: 'Kể chuyện lịch sử / bài học sinh động',
    format: 'youtube',
    duration: 60,
    stylePreset: 'preset:cartoon_2d',
    why: 'Tạo mạch kể 4 hồi rõ ràng, phối hợp nhân vật dẫn chuyện cùng đạo cụ minh họa và chuyển cảnh đàn hồi.',
    prompt: 'Làm video ngang 16:9 dài 60 giây phong cách Hoạt hình 2D (Cartoon SVG) kể lại bài học về hiệu ứng lãi kép cho người trẻ mới đi làm. Mở đầu bằng hai nhân vật An và Bình cùng tiết kiệm từ tuổi 25 vs tuổi 35, có biểu cảm bất ngờ khi thấy khoảng cách tài sản ở tuổi 50, kèm bong bóng thoại ngắn và biểu đồ so sánh dễ hiểu ở cảnh kết.',
  },
  {
    id: 'knowledge-finance',
    category: 'knowledge',
    badge: 'KIẾN THỨC & BIỂU ĐỒ · D3',
    title: 'Phân tích tài chính / số liệu trực quan',
    format: 'tiktok',
    duration: 60,
    stylePreset: 'preset:data_viz',
    why: 'Đặt câu hỏi hook mạnh ở 3 giây đầu, có ví dụ đời thực và chỉ định rõ dạng biểu đồ giúp hình ảnh không bị trống chữ.',
    prompt: 'Làm video dọc 9:16 dài 60 giây giải thích vì sao lạm phát khiến tiền gửi tiết kiệm âm thầm mất sức mua, dành cho người trẻ 22-30 tuổi. Mở đầu bằng ví dụ thực tế giá một bát phở tăng sau 5 năm, cảnh giữa dùng biểu đồ cột so sánh giữ tiền mặt vs đầu tư tích lũy đều đặn, tông sáng hiện đại, giọng đọc dứt khoát rõ ràng.',
  },
  {
    id: 'news-brief',
    category: 'news',
    badge: 'TIN TỨC & STICKER · 2D',
    title: 'Bản tin nhanh từ link bài báo',
    format: 'tiktok',
    duration: 45,
    stylePreset: 'preset:sticker_explainer',
    why: 'Cung cấp link thật giúp AI tự đọc đúng số liệu, trích dẫn nguồn và chụp giao diện bài báo chính xác.',
    prompt: 'Làm video điểm tin nhanh 45 giây khung dọc 9:16 theo phong cách bản tin công nghệ hiện đại từ bài viết này (thay bằng link bài báo của bạn): https://vnexpress.net/ - Tóm tắt 3 ý chính quan trọng nhất, nhấn mạnh con số nổi bật bằng chữ lớn, nhịp nhanh dứt khoát và đặt câu hỏi mở để người xem bình luận ở cuối.',
  },
  {
    id: 'product-demo',
    category: 'product',
    badge: 'DEMO APP & GIAO DIỆN · HTML',
    title: 'Giới thiệu phần mềm / Website có clip demo',
    format: 'youtube',
    duration: 45,
    stylePreset: 'preset:ui_demo',
    why: 'Hướng dẫn AI đặt video/ảnh demo làm nhân vật chính (chiếm khung lớn) và phóng to đúng thao tác người xem cần thấy.',
    prompt: 'Làm video ngang 16:9 dài 45 giây giới thiệu công cụ AI hỗ trợ làm việc nhóm cho văn phòng. Mở đầu bằng tình huống quá tải họp hành và ghi chép rời rạc; cảnh 2 và 3 sử dụng ảnh/video giao diện sản phẩm đính kèm trong khung trình duyệt sắc nét, làm nổi bật 3 tính năng tự tóm tắt, giao việc và đồng bộ lịch; kết thúc kêu gọi dùng thử miễn phí.',
  },
  {
    id: 'motion-15s',
    category: 'motion',
    badge: 'SVG MORPH 15S · KHÔNG LỜI',
    title: 'Promo 15s thuần đồ họa & nhịp nhạc',
    format: 'tiktok',
    duration: 15,
    stylePreset: 'preset:shape_morph',
    ttsProviderSel: 'none',
    why: 'Tắt giọng đọc, rút câu chữ về 2-4 từ mỗi cảnh để chuyển động biến hình SVG và hiệu ứng SFX đập khớp nhịp nhạc.',
    prompt: 'Làm video Motion Graphics 15 giây khung dọc 9:16 KHÔNG CẦN giọng đọc (chỉ nhạc nền năng lượng cao và hiệu ứng âm thanh SFX khớp chuyển động) quảng bá khai trương quán cà phê phong cách biến hình SVG Morph hiện đại. Mỗi cảnh chỉ hiện 2-4 từ khóa ngắn cực sắc nét: Rang mộc mỗi sáng - Hương vị nguyên bản - Giảm 30% tuần khai trương - Ghé thử ngay hôm nay.',
  },
];

const PRO_TIPS = [
  {
    icon: IconPalette,
    title: 'Muốn có Hoạt hình 2D SVG sinh động',
    points: [
      'Chọn sẵn Phong cách: Hoạt hình 2D (Cartoon SVG) ở thanh công cụ ngay dưới ô nhập chat.',
      'Ghi rõ muốn nhân vật nào dẫn chuyện (Robot AI, Chim giải thích, Mascot năng động) và cảm xúc cần nhấn (!, ?, bóng đèn ý tưởng, WOW!).',
      'Giữ lời thoại gọn nhịp để hiệu ứng nhép miệng theo giọng đọc và bong bóng thoại hiển thị thoáng, không đè phụ đề.',
    ],
  },
  {
    icon: IconPaperclip,
    title: 'Mẹo đính kèm ảnh & video demo sản phẩm',
    points: [
      'Kéo-thả ảnh chụp màn hình hoặc clip quay màn hình (5–15 giây, rõ nét) trực tiếp vào ô chat trước khi gửi.',
      'Ghi rõ cảnh nào dùng ảnh/clip nào (ví dụ: "Cảnh 2 dùng video demo, tập trung vào phần bấm nút Xuất MP4").',
      'Không cần mô tả lại chi tiết nhỏ trên giao diện nếu đã có ảnh thật; AI sẽ tự bọc khung trình duyệt và thêm tiêu điểm.',
    ],
  },
  {
    icon: IconHeadphones,
    title: 'Tải giọng đọc (VO) & Nhạc nền (BGM) bám nhịp',
    points: [
      'Bấm nút Âm thanh ở thanh công cụ dưới ô chat để chọn giọng AI VieNeu hoặc tải file MP3 / WAV / M4A làm Giọng đọc (VO riêng) hay Nhạc nền.',
      'Hoặc kéo-thả file âm thanh thẳng vào khung chat rồi chọn vai trò Giọng đọc hoặc Nhạc nền ngay trên thanh gợi ý.',
      'Khi dùng VO tải lên, thời lượng video tự khóa khớp theo file và hệ thống tự phân tích BPM nhạc nền tích hợp để code bám nhịp.',
    ],
  },
  {
    icon: IconSliders,
    title: 'Sửa từng cảnh nhanh & tránh lỗi rối hình',
    points: [
      'Khi Preview đã ổn 80%, bấm chọn đúng cảnh trên Timeline bên dưới và yêu cầu sửa cục bộ để giữ nguyên các cảnh còn lại.',
      'Tránh viết prompt quá ngắn 3–4 từ hoặc nhồi quá nhiều chữ trong 15 giây (15s chỉ nên có 3–4 cảnh, mỗi cảnh 1 ý).',
      'Không cần yêu cầu "chèn phụ đề" vào hình vì Studio đã có lớp phụ đề đồng bộ giọng đọc ở đáy khung hình.',
    ],
  },
];

const TOC_ITEMS = [
  { id: 'pg-formula', num: '01', label: 'Công thức 5 bước' },
  { id: 'pg-compare', num: '02', label: 'So sánh Trước / Sau' },
  { id: 'pg-samples', num: '03', label: 'Kho mẫu 1-Click' },
  { id: 'pg-builder', num: '04', label: 'Ghép Prompt nhanh' },
  { id: 'pg-tips', num: '05', label: 'Mẹo nâng cao' },
];

const BUILDER_STYLES = [
  { id: 'world_3d', label: '3D Mô phỏng & Vật thể khớp lời (Không chữ slide)', preset: 'preset:world_3d', phrase: 'phong cách 3D Mô phỏng & Vật thể khớp lời (KHÔNG dùng chữ tiêu đề slide), dựng bối cảnh môi trường 3D liên tục, chuyển động vật lý và đa góc quay bám sát từng lời nói' },
  { id: 'cartoon_2d', label: 'Hoạt hình 2D (Cartoon SVG)', preset: 'preset:cartoon_2d', phrase: 'phong cách Hoạt hình 2D (Cartoon SVG) có nhân vật mascot dẫn chuyện vui nhộn, nhép miệng khớp giọng đọc và hiệu ứng bong bóng thoại, Comic FX' },
  { id: 'tactile_3d', label: '3D Điện ảnh & Chữ giới thiệu (Three.js)', preset: 'preset:tactile_3d', phrase: 'phong cách 3D Điện ảnh (Three.js) có chiều sâu không gian, ánh sáng studio và chữ tiêu đề giới thiệu rõ nét' },
  { id: 'isometric', label: '3D Đẳng trục (Isometric 2.5D)', preset: 'preset:isometric', phrase: 'phong cách 3D Đẳng trục Isometric 2.5D góc nhìn trục song song rõ lớp và luồng kết nối trực quan' },
  { id: 'flat_vector', label: 'Vector phẳng 2D (SVG)', preset: 'preset:flat_vector', phrase: 'phong cách Vector phẳng 2D (SVG) tối giản sạch sẽ, hình khối hình học rõ nét và chuyển động đàn hồi mượt' },
  { id: 'data_viz', label: 'Biểu đồ & Số liệu (D3)', preset: 'preset:data_viz', phrase: 'phong cách đồ họa dữ liệu và biểu đồ chuyển động D3 sắc nét, nhấn mạnh số liệu có đơn vị rõ ràng' },
  { id: 'ui_demo', label: 'Demo App & Giao diện (HTML)', preset: 'preset:ui_demo', phrase: 'phong cách trình diễn giao diện phần mềm HTML sắc nét, khung trình duyệt/điện thoại rõ ràng và phóng to đúng thao tác' },
  { id: 'aurora_glass', label: 'Kính mờ (Aurora Glass)', preset: 'preset:aurora_glass', phrase: 'phong cách kính mờ Aurora Glassmorphism hiện đại, nền cực quang dịu mắt và thẻ thông tin có chiều sâu' },
  { id: 'motion_notts', label: 'Motion không lời (SVG Morph)', preset: 'preset:shape_morph', noTts: true, phrase: 'KHÔNG CẦN giọng đọc (chỉ nhạc nền năng lượng cao và SFX khớp chuyển động), biến hình SVG Morph mượt với chữ ngắn 2-4 từ mỗi cảnh' },
];

const BUILDER_AUDIENCES = [
  'người trẻ trên TikTok / Reels',
  'người đi làm bận rộn',
  'chủ shop / doanh nghiệp nhỏ',
  'người mới bắt đầu chưa rành kỹ thuật',
  'học sinh / sinh viên',
];

const FORMAT_META = {
  tiktok: { label: '9:16 Dọc', text: 'khung dọc 9:16' },
  youtube: { label: '16:9 Ngang', text: 'khung ngang 16:9' },
  square: { label: '1:1 Vuông', text: 'khung vuông 1:1' },
};

export function PromptGuide({ onApplyPrompt, onBackToStudio }) {
  useS();
  const [activeCat, setActiveCat] = useState('all');
  const [activeSection, setActiveSection] = useState('pg-formula');
  const [copiedId, setCopiedId] = useState('');
  const scrollRef = useRef(null);

  // Mini interactive prompt builder state
  const [topic, setTopic] = useState('Cách dùng AI tiết kiệm 2 giờ làm việc mỗi ngày');
  const [bStyle, setBStyle] = useState('cartoon_2d');
  const [bFormat, setBFormat] = useState('tiktok');
  const [bDuration, setBDuration] = useState(30);
  const [bAudience, setBAudience] = useState(BUILDER_AUDIENCES[1]);
  const [bCta, setBCta] = useState('lưu video và dùng thử ngay hôm nay');

  const filteredSamples = useMemo(
    () => (activeCat === 'all' ? PROMPT_SAMPLES : PROMPT_SAMPLES.filter(item => item.category === activeCat)),
    [activeCat],
  );

  const selectedStyleObj = BUILDER_STYLES.find(x => x.id === bStyle) || BUILDER_STYLES[0];
  const builtPrompt = useMemo(() => {
    const cleanTopic = topic.trim() || '[điền chủ đề video của bạn]';
    const cleanCta = bCta.trim();
    const fmtText = FORMAT_META[bFormat]?.text || 'khung dọc 9:16';
    const parts = [
      `Làm video ${fmtText} dài ${bDuration} giây về chủ đề "${cleanTopic}" dành cho ${bAudience}.`,
      `Dựng theo ${selectedStyleObj.phrase}.`,
      'Mở đầu 3 giây đầu bằng câu hook ngắn gọn đánh đúng sự tò mò, phần giữa chia rõ 3 ý chính trực quan dễ nhớ',
      cleanCta ? `và kết thúc bằng lời kêu gọi ${cleanCta}.` : 'và kết thúc bằng thông điệp đọng lại rõ ràng.',
    ];
    return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
  }, [topic, bFormat, bDuration, bAudience, selectedStyleObj, bCta]);

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(cur => (cur === id ? '' : cur)), 1800);
    } catch (_) {}
  };

  const scrollToSection = id => {
    setActiveSection(id);
    const container = scrollRef.current;
    const target = container?.querySelector(`#${id}`);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const top = container.scrollTop + 96;
    let current = TOC_ITEMS[0].id;
    for (const item of TOC_ITEMS) {
      const el = container.querySelector(`#${item.id}`);
      if (el && el.offsetTop <= top) current = item.id;
    }
    setActiveSection(prev => (prev === current ? prev : current));
  };

  return (
    <main className="prompt-guide-page pg-workspace" aria-label="Hướng dẫn viết Prompt chuẩn">
      <aside className="pg-toc-rail" aria-label="Mục lục hướng dẫn">
        <div className="pg-toc-head">MỤC LỤC</div>
        <nav className="pg-toc-nav">
          {TOC_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              className={'pg-toc-btn' + (activeSection === item.id ? ' active' : '')}
              onClick={() => scrollToSection(item.id)}
            >
              <span className="pg-toc-num num">{item.num}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="pg-toc-foot">
          <button type="button" className="pg-toc-back" onClick={onBackToStudio}>
            <IconStudio size={14} />
            <span>Quay lại Studio</span>
          </button>
        </div>
      </aside>

      <div className="pg-main-scroll" ref={scrollRef} onScroll={handleScroll}>
        <div className="prompt-guide-shell">
          {/* Hero */}
          <header className="pg-hero">
            <div className="pg-hero-copy">
              <span className="pg-kicker">
                <IconSpark size={13} />
                <span>Cẩm nang Prompt · Delyai Studio</span>
              </span>
              <h1>Viết Prompt chuẩn để ra video đẹp ngay từ lần đầu</h1>
              <p>
                Một câu lệnh rõ định dạng, đối tượng xem, phong cách hình ảnh và tư liệu thật giúp đội ngũ AI dựng kịch bản chắc, chuyển động đúng ý và giảm tối đa số lần phải chỉnh sửa.
              </p>
              <div className="pg-hero-actions">
                <button type="button" className="pg-btn-primary" onClick={onBackToStudio}>
                  <IconStudio size={15} />
                  <span>Quay lại Studio ngay</span>
                </button>
                <button type="button" className="pg-btn-secondary" onClick={() => scrollToSection('pg-builder')}>
                  <IconWand size={15} />
                  <span>Ghép nhanh Prompt</span>
                </button>
                <button type="button" className="pg-btn-secondary" onClick={() => scrollToSection('pg-samples')}>
                  <IconFileText size={15} />
                  <span>Xem kho mẫu 1-Click</span>
                </button>
              </div>
            </div>

          <div className="pg-hero-card" aria-label="Tóm tắt công thức nhanh">
            <div className="pg-hero-card-head">
              <strong>Công thức 1 dòng dễ nhớ</strong>
              <span>Áp dụng cho mọi thể loại</span>
            </div>
            <div className="pg-formula-chips">
              <span>[Khung hình + Thời lượng]</span>
              <em>+</em>
              <span>[Chủ đề &amp; Góc nhìn]</span>
              <em>+</em>
              <span>[Đối tượng xem]</span>
              <em>+</em>
              <span>[Phong cách hình ảnh]</span>
              <em>+</em>
              <span>[Link/Ảnh demo + CTA]</span>
            </div>
            <p className="pg-hero-card-note">
              Mẹo nhỏ: Nếu muốn video sinh động như hoạt hình 2D, chỉ cần chọn phong cách <strong>Hoạt hình 2D (Cartoon SVG)</strong> hoặc bấm 1 mẫu bất kỳ bên dưới để áp dụng tự động.
            </p>
          </div>
        </header>

        {/* Section 1: 5-step formula */}
        <section className="pg-section" id="pg-formula">
          <div className="pg-section-head">
            <div>
              <span className="pg-eyebrow">Phần 01</span>
              <h2>5 yếu tố tạo nên một Prompt chất lượng cao</h2>
            </div>
            <p>Không cần viết dài hàng trang. Chỉ cần đủ 5 mảnh ghép ngắn gọn này là AI hiểu chính xác bố cục bạn muốn.</p>
          </div>
          <div className="pg-formula-grid">
            {FORMULA_STEPS.map(step => (
              <article key={step.num} className="pg-formula-card">
                <div className="pg-formula-top">
                  <span className="pg-step-num num">{step.num}</span>
                  <span className="pg-step-tag">{step.tag}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Section 2: Before / After */}
        <section className="pg-section" id="pg-compare">
          <div className="pg-section-head">
            <div>
              <span className="pg-eyebrow">Phần 02</span>
              <h2>So sánh Prompt mơ hồ và Prompt chuẩn</h2>
            </div>
            <p>Chỉ cần thêm 2-3 chi tiết cụ thể về người xem, phong cách và cấu trúc cảnh, chất lượng video sẽ khác biệt rõ rệt.</p>
          </div>
          <div className="pg-compare-list">
            {COMPARE_CASES.map((item, idx) => (
              <div key={idx} className="pg-compare-row">
                <div className="pg-compare-label">{item.label}</div>
                <div className="pg-compare-cols">
                  <div className="pg-compare-box is-bad">
                    <span className="pg-compare-badge is-bad">Chưa nên viết</span>
                    <blockquote>{item.bad}</blockquote>
                    <p>{item.badReason}</p>
                  </div>
                  <div className="pg-compare-box is-good">
                    <span className="pg-compare-badge is-good">Nên viết như này</span>
                    <blockquote>{item.good}</blockquote>
                    <p>{item.goodReason}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: 1-Click Prompt Library */}
        <section className="pg-section" id="pg-samples">
          <div className="pg-section-head">
            <div>
              <span className="pg-eyebrow">Phần 03</span>
              <h2>Kho Prompt mẫu theo thể loại (Dùng ngay 1-Click)</h2>
            </div>
            <p>Bấm "Dùng mẫu này" để tự động điền sẵn prompt, tỉ lệ khung hình, thời lượng và phong cách vào Studio.</p>
          </div>

          <div className="pg-filter-bar" role="tablist" aria-label="Lọc mẫu prompt theo thể loại">
            {SAMPLE_CATEGORIES.map(cat => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCat === cat.id}
                className={'pg-filter-pill' + (activeCat === cat.id ? ' active' : '')}
                onClick={() => setActiveCat(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="pg-samples-grid">
            {filteredSamples.map(sample => (
              <article key={sample.id} className="pg-sample-card">
                <div className="pg-sample-top">
                  <span className="pg-sample-badge">{sample.badge}</span>
                  <span className="pg-sample-meta num">
                    <IconClock size={12} />
                    <span>{FORMAT_META[sample.format]?.label || sample.format} · {sample.duration}s</span>
                  </span>
                </div>
                <h3>{sample.title}</h3>
                <p className="pg-sample-prompt">{sample.prompt}</p>
                <p className="pg-sample-why"><strong>Hiệu quả:</strong> {sample.why}</p>
                <div className="pg-sample-actions">
                  <button
                    type="button"
                    className="pg-btn-primary sm"
                    onClick={() => onApplyPrompt({
                      prompt: sample.prompt,
                      format: sample.format,
                      duration: sample.duration,
                      stylePreset: sample.stylePreset,
                      ttsProviderSel: sample.ttsProviderSel,
                    })}
                  >
                    <span>Dùng mẫu này</span>
                    <IconArrowRight size={13} />
                  </button>
                  <button
                    type="button"
                    className="pg-btn-ghost sm"
                    onClick={() => copyText(sample.id, sample.prompt)}
                  >
                    {copiedId === sample.id ? <IconCheck size={13} /> : <IconCopy size={13} />}
                    <span>{copiedId === sample.id ? 'Đã sao chép' : 'Sao chép'}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Section 4: Interactive Prompt Builder */}
        <section className="pg-section" id="pg-builder">
          <div className="pg-section-head">
            <div>
              <span className="pg-eyebrow">Phần 04</span>
              <h2>Công cụ ghép nhanh Prompt chuẩn</h2>
            </div>
            <p>Điền chủ đề của bạn và chọn cấu hình bên dưới, hệ thống tự ghép sẵn câu lệnh chuẩn để đưa thẳng vào Studio.</p>
          </div>

          <div className="pg-builder-card">
            <div className="pg-builder-controls">
              <label className="pg-field pg-field-wide">
                <span>Chủ đề video của bạn</span>
                <input
                  type="text"
                  value={topic}
                  onChange={e => setTopic(e.target.value)}
                  placeholder="Ví dụ: 3 thói quen quản lý tiền cho người mới đi làm..."
                />
              </label>
              <label className="pg-field">
                <span>Phong cách hình ảnh</span>
                <select value={bStyle} onChange={e => setBStyle(e.target.value)}>
                  {BUILDER_STYLES.map(st => (
                    <option key={st.id} value={st.id}>{st.label}</option>
                  ))}
                </select>
              </label>
              <label className="pg-field">
                <span>Khung hình</span>
                <select value={bFormat} onChange={e => setBFormat(e.target.value)}>
                  <option value="tiktok">9:16 Dọc (TikTok / Shorts)</option>
                  <option value="youtube">16:9 Ngang (YouTube)</option>
                  <option value="square">1:1 Vuông (Facebook / IG)</option>
                </select>
              </label>
              <label className="pg-field">
                <span>Thời lượng</span>
                <select
                  value={bDuration}
                  onChange={e => setBDuration(+e.target.value)}
                >
                  {(selectedStyleObj.noTts ? [15, 30] : [15, 30, 45, 60, 90]).map(d => (
                    <option key={d} value={d}>{d} giây</option>
                  ))}
                </select>
              </label>
              <label className="pg-field">
                <span>Đối tượng người xem</span>
                <select value={bAudience} onChange={e => setBAudience(e.target.value)}>
                  {BUILDER_AUDIENCES.map(aud => (
                    <option key={aud} value={aud}>{aud}</option>
                  ))}
                </select>
              </label>
              <label className="pg-field pg-field-wide">
                <span>Lời kêu gọi cuối video (CTA)</span>
                <input
                  type="text"
                  value={bCta}
                  onChange={e => setBCta(e.target.value)}
                  placeholder="Ví dụ: bình luận câu hỏi hoặc bấm dùng thử miễn phí"
                />
              </label>
            </div>

            <div className="pg-builder-output">
              <div className="pg-builder-output-head">
                <strong className="pg-output-title">
                  <i className="pd-ts-dot" aria-hidden="true" />
                  <span>Prompt sẵn sàng</span>
                </strong>
                <span className="mono num">{builtPrompt.length} ký tự</span>
              </div>
              <p className="pg-builder-preview">{builtPrompt}</p>
              <div className="pg-builder-actions">
                <button
                  type="button"
                  className="pg-btn-primary"
                    onClick={() => onApplyPrompt({
                    prompt: builtPrompt,
                    format: bFormat,
                    duration: selectedStyleObj.noTts && bDuration > 30 ? 30 : bDuration,
                    stylePreset: selectedStyleObj.preset,
                    ttsProviderSel: selectedStyleObj.noTts ? 'none' : undefined,
                  })}
                >
                  <IconFilm size={15} />
                  <span>Đưa vào Studio ngay</span>
                  <IconArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="pg-btn-ghost"
                  onClick={() => copyText('builder', builtPrompt)}
                >
                  {copiedId === 'builder' ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  <span>{copiedId === 'builder' ? 'Đã sao chép' : 'Sao chép Prompt'}</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Pro tips */}
        <section className="pg-section" id="pg-tips">
          <div className="pg-section-head">
            <div>
              <span className="pg-eyebrow">Phần 05</span>
              <h2>Mẹo nâng cao dành riêng cho Delyai Studio</h2>
            </div>
            <p>Khai thác tối đa Hoạt hình 2D SVG, tư liệu ảnh/video thật và tính năng chỉnh sửa từng cảnh.</p>
          </div>

          <div className="pg-tips-grid">
            {PRO_TIPS.map((tip, idx) => {
              const IconComp = tip.icon;
              return (
                <article key={idx} className="pg-tip-card">
                  <div className="pg-tip-head">
                    <span className="pg-tip-icon"><IconComp size={16} /></span>
                    <h3>{tip.title}</h3>
                  </div>
                  <ul>
                    {tip.points.map((pt, pIdx) => (
                      <li key={pIdx}>{pt}</li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </section>
        </div>
      </div>
    </main>
  );
}
