/**
 * System-supported visual design styles mapped directly to `src/prompts/style-guides.json`
 * and validated runtime render engines in `src/engines.mjs`.
 */

export const STYLE_PRESET_GROUPS = [
  {
    group: '1 · Diễn hoạt vật thể (Không chữ slide)',
    presentationMode: 'world_action',
    items: [
      {
        id: 'world_3d',
        presentationMode: 'world_action',
        is3D: true,
        beta: true,
        label: '3D Mô phỏng & Vật thể khớp lời (Không chữ slide)',
        shortLabel: '3D Mô phỏng & Vật thể',
        summary: 'Dựng hiện trường & vật thể 3D diễn hoạt khớp lời, cắt cảnh từ toàn cảnh đến mặt cắt xuyên lớp.',
        hint: 'mô phỏng thế giới và vật thể 3D diễn hoạt khớp trực tiếp với lời đọc, KHÔNG chữ tiêu đề slide (style_guides: ["world_3d"], visualPresentation: "world_action", engine ưu tiên: three), dựng bối cảnh môi trường liên tục (đất trời, công trường/hiện trường thực tế, không đặt trên nền gradient web), cắt nhiều góc máy toàn cảnh → cận chi tiết → mặt cắt xuyên lớp (cross-section) khớp từng cụm lời',
      },
      {
        id: 'blocky_3d',
        presentationMode: 'world_action',
        is3D: true,
        beta: true,
        label: 'Truyện 3D Blocky (Không chữ slide)',
        shortLabel: 'Truyện 3D Blocky',
        summary: 'Nhân vật khối phong cách Roblox có biểu cảm, bối cảnh 3D theo cốt truyện và bảng lệnh gọn gàng.',
        hint: 'truyện 3D phong cách Roblox / Blocky R6 có biểu cảm khuôn mặt thật, KHÔNG chữ tiêu đề slide (style_guides: ["blocky_3d"], visualPresentation: "world_action", engine ưu tiên: three + canvas2d), dùng V.kit.blockyActor + V.kit.poseBlockyActor (đủ tư thế hành động và đời thường như usePhone, sit, sleep, tired), đạo cụ V.kit.storyProp3D và bối cảnh V.kit.stageBackdrop đúng chủ đề câu chuyện (vd: bedroomNight, officeDay, officeRainNight, cafeInterior, vibrantDay...), bảng lệnh V.kit.holoPanel3D gọn gàng và ánh sáng chống cháy Bloom',
      },
      {
        id: 'cartoon_2d',
        presentationMode: 'world_action',
        label: 'Hoạt hình 2D (Cartoon SVG · Không chữ slide)',
        shortLabel: 'Hoạt hình 2D Vector',
        summary: 'Nhân vật SVG kiểu Kurzgesagt / Duolingo tự chớp mắt, nhép miệng theo giọng đọc và hiệu ứng comic.',
        hint: 'hoạt hình 2D vector sinh động kiểu Kurzgesagt / Duolingo, KHÔNG chữ slide thuyết trình (style_guides: ["cartoon_2d"], visualPresentation: "world_action", engine ưu tiên: svg + canvas2d), sử dụng nhân vật SVG đa khớp V.kit.svgRig / V.kit.cartoonMascot biết tự chớp mắt (blink:true), nhép miệng khớp giọng đọc (lipSync:true), nhún đàn hồi squash-and-stretch (breath:true) kết hợp sân khấu V.kit.cartoonStage và hiệu ứng Comic FX (V.kit.speechBubble, V.kit.comicBurst, V.kit.boilPath)',
      },
      {
        id: 'stickman_cartoon',
        presentationMode: 'world_action',
        label: 'Hoạt hình Stickman 2D (Action & Comedy)',
        shortLabel: 'Stickman 2D Hành động',
        summary: 'Người que đa tư thế giàu biểu cảm hài kịch, kèm hiệu ứng va chạm trên bối cảnh đồng nhất.',
        hint: 'hoạt hình 2D người que hành động / hài kịch, KHÔNG chữ slide (style_guides: ["stickman_cartoon"], visualPresentation: "world_action", engine ưu tiên: canvas2d + svg), dùng nhân vật khớp xương chuẩn V.kit.stickRig (16 pose, 12 biểu cảm mặt), hiệu ứng V.kit.cartoonFx phù hợp ngữ cảnh trên bối cảnh thống nhất V.kit.worldStage hoặc V.kit.desktopStage đúng chủ đề câu chuyện (không biến thành slide nền trắng)',
      },
      {
        id: 'frame_by_frame',
        presentationMode: 'world_action',
        label: 'Vẽ tay 2D (Frame-by-Frame)',
        shortLabel: 'Vẽ tay 2D',
        summary: 'Nét vẽ hữu cơ mộc mạc theo nhịp khung tay (on twos), hợp kể chuyện gần gũi và giàu cảm xúc.',
        hint: 'hoạt hình 2D phong cách vẽ tay hữu cơ diễn hoạt khớp lời (style_guides: ["frame_by_frame"], visualPresentation: "world_action", engine ưu tiên: canvas2d + svg), nét vẽ có sắc thái tự nhiên, tiết tấu pose theo nhịp (on twos) và cảm xúc kể chuyện gần gũi',
      },
      {
        id: 'pixel_art',
        presentationMode: 'world_action',
        label: 'Pixel Art 2D (Retro)',
        shortLabel: 'Pixel Art 2D',
        summary: 'Đồ họa lưới retro sắc cạnh kiểu game cổ điển, bảng màu giới hạn và hành động khớp lời.',
        hint: 'đồ họa Pixel Art 2D chuẩn lưới retro diễn hoạt cảnh game (style_guides: ["pixel_art"], visualPresentation: "world_action", engine ưu tiên: canvas2d), sprite sắc cạnh scale nearest-neighbor, bảng màu giới hạn theo bậc sáng tối và hành động khớp lời',
      },
    ],
  },
  {
    group: '2 · Đồ họa chữ, Slide & Thuyết trình',
    presentationMode: 'editorial_slide',
    items: [
      {
        id: 'tactile_3d',
        presentationMode: 'editorial_slide',
        is3D: true,
        beta: true,
        label: '3D Điện ảnh & Chữ giới thiệu (Three.js)',
        shortLabel: '3D Điện ảnh & Tiêu đề',
        summary: 'Chủ thể 3D vật liệu PBR và ánh sáng studio có chiều sâu, tách rõ phần hình và chữ tiêu đề.',
        hint: 'đồ họa 3D điện ảnh có chiều sâu vật liệu PBR kèm chữ tiêu đề giới thiệu (style_guides: ["tactile_3d"], visualPresentation: "editorial_slide", engine ưu tiên: three), sử dụng ánh sáng studio key/rim/fill, sân khấu gọn gàng tách vùng chữ & hình rõ nét',
      },
      {
        id: 'isometric',
        presentationMode: 'editorial_slide',
        is3D: true,
        beta: true,
        label: '3D Đẳng trục (Isometric 2.5D)',
        shortLabel: '3D Đẳng trục (Isometric)',
        summary: 'Góc nhìn 3D trục song song 30° rõ cấu trúc lớp, hợp giải thích kiến trúc, quy trình và hệ thống.',
        hint: 'mô hình không gian 3D đẳng trục Isometric 2.5D kèm nhãn dẫn callout (style_guides: ["isometric"], visualPresentation: "editorial_slide", engine ưu tiên: three), camera trục song song góc 30°, kiến trúc/sơ đồ lớp rõ ràng và luồng dữ liệu bám đúng đường dẫn',
      },
      {
        id: 'launch_minimal',
        presentationMode: 'editorial_slide',
        label: 'Ra mắt sản phẩm tối giản (ElevenLabs / Apple)',
        shortLabel: 'Ra mắt sản phẩm tối giản',
        summary: 'Kiểu ElevenLabs / Apple: nền sáng thanh lịch, giao diện làm tâm điểm, chữ hiện khớp giọng.',
        hint: 'video ra mắt sản phẩm / SaaS tối giản kiểu ElevenLabs / Apple (style_guides: ["launch_minimal"], visualPresentation: "editorial_slide", engine ưu tiên: canvas2d + html + svg), nền trắng ngà với một dải gradient thương hiệu V.kit.launchMesh, giao diện sản phẩm làm hero, chữ khớp giọng V.kit.transcriptReveal và các khối dữ liệu/logo V.kit phù hợp nội dung thực tế, nối cảnh liền mạch không cắt cứng',
      },
      {
        id: 'investigative_dossier',
        presentationMode: 'editorial_slide',
        is3D: true,
        beta: true,
        label: 'Hồ sơ điều tra (Vox / Johnny Harris)',
        shortLabel: 'Hồ sơ điều tra',
        summary: 'Kiểu Johnny Harris / Vox: bản đồ 3D, bàn hồ sơ, bút dạ quang, dấu mộc và hiệu ứng foley.',
        hint: 'phim tài liệu điều tra kiểu Johnny Harris / Vox (style_guides: ["investigative_dossier"], visualPresentation: "editorial_slide", engine ưu tiên: three + canvas2d + d3), chọn lọc khối V.kit theo đúng chủ đề: bản đồ địa lý 3D (geoEarth3D / geoCity3D), bàn hồ sơ & dạ quang/dấu mộc (deskBackdrop, dossierCard, markerHighlight, stampSlam, scatterSlips), quy mô 3D (scaleVault3D khi minh họa quy mô tài chính) và thẻ Noir (docTitleCard) + SFX foley',
      },
      {
        id: 'story_chronicle',
        presentationMode: 'editorial_slide',
        label: 'Kể chuyện sử ký có thẻ (OverSimplified 2D)',
        shortLabel: 'Kể chuyện sử ký',
        summary: 'Kiểu OverSimplified 2D: chia chương theo địa danh, nhân vật đổi 4 góc máy, checklist và bản đồ cổ.',
        hint: 'kể chuyện minh họa theo chương có thẻ địa danh & checklist kiểu OverSimplified (style_guides: ["story_chronicle"], visualPresentation: "editorial_slide", engine ưu tiên: canvas2d + svg), dùng bối cảnh V.kit.storyBackdrop, nhân vật đổi 4 góc máy full/closeup/overShoulder/back V.kit.storyActor và các thẻ V.kit phù hợp nội dung (chapterCard, placeDateTitle, traitPills, storyChecklist, storyStamp, parchmentMap, symbolicStill)',
      },
      {
        id: 'data_viz',
        presentationMode: 'editorial_slide',
        label: 'Biểu đồ & Số liệu (D3)',
        shortLabel: 'Biểu đồ & Số liệu',
        summary: 'Biểu đồ D3 chính xác với trục số, đơn vị rõ ràng và nhấn mạnh điểm dữ liệu quan trọng.',
        hint: 'đồ họa dữ liệu và biểu đồ tương tác chính xác (visualPresentation: "editorial_slide", engine ưu tiên: d3 + svg + canvas2d, dùng V.d3 scaleLinear/scaleBand/arc/line), trục số và đơn vị rõ ràng, nhấn mạnh số liệu quan trọng và chuyển động số liệu mượt',
      },
      {
        id: 'ui_demo',
        presentationMode: 'editorial_slide',
        label: 'Demo App & Giao diện (HTML)',
        shortLabel: 'Demo App & Giao diện',
        summary: 'Khung trình duyệt/điện thoại sắc nét, con trỏ tương tác và phóng to đúng thao tác nổi bật.',
        hint: 'trình diễn ứng dụng và giao diện phần mềm sắc nét (visualPresentation: "editorial_slide", engine ưu tiên: html + canvas2d + svg), dựng khung trình duyệt/điện thoại, thẻ tính năng rõ ràng, con trỏ tương tác và phóng to đúng thao tác chính',
      },
      {
        id: 'sticker_explainer',
        presentationMode: 'editorial_slide',
        label: 'Sticker Infographic (2D)',
        shortLabel: 'Sticker Infographic',
        summary: 'Vật thể cắt viền sáng, sơ đồ nối nhân quả và dữ liệu chuyển camera mượt trên canvas rộng.',
        hint: 'giải thích trực quan kiểu Sticker Infographic (style_guides: ["sticker_explainer"], visualPresentation: "editorial_slide", engine ưu tiên: canvas2d + svg + image), kết hợp vật thể cắt viền sáng, sơ đồ nối nhân quả và dữ liệu trên canvas rộng có chuyển camera mượt',
      },
      {
        id: 'collage',
        presentationMode: 'editorial_slide',
        label: 'Cắt dán tạp chí (Collage)',
        shortLabel: 'Cắt dán tạp chí',
        summary: 'Mixed-media với lớp giấy cắt, ảnh biên tập và họa tiết vector chồng lớp có chiều sâu.',
        hint: 'nghệ thuật cắt dán Mixed-Media Collage (style_guides: ["collage"], visualPresentation: "editorial_slide", engine ưu tiên: canvas2d + image + svg), các lớp giấy cắt, ảnh biên tập và họa tiết vector chồng lớp có chiều sâu bóng nhẹ',
      },
      {
        id: 'variety_captions',
        presentationMode: 'editorial_slide',
        label: 'Chú thích cảm xúc (Captions)',
        shortLabel: 'Chú thích cảm xúc',
        summary: 'Chữ nhấn viền đậm, bong bóng và doodle bám nhịp biểu cảm mà không che phụ đề đáy.',
        hint: 'đồ họa chữ nhấn cảm xúc kiểu Variety Captions (style_guides: ["variety_captions"], visualPresentation: "editorial_slide", engine ưu tiên: canvas2d + svg + image), cụm chữ đậm viền rõ, bong bóng và doodle bám nhịp biểu cảm mà không đè lớp phụ đề đáy',
      },
      {
        id: 'flat_vector',
        presentationMode: 'editorial_slide',
        label: 'Vector phẳng 2D (SVG)',
        shortLabel: 'Vector phẳng 2D',
        summary: 'Hình khối sạch sẽ, bảng màu gọn và chuyển động đàn hồi hiện đại, dễ xem.',
        hint: 'vector phẳng 2D sắc nét hiện đại (style_guides: ["flat_vector"], visualPresentation: "editorial_slide", engine ưu tiên: svg + canvas2d), hình khối hình học rõ nét, bảng màu sạch giới hạn, biểu tượng đồng nhất và chuyển động đàn hồi gọn gàng',
      },
      {
        id: 'line_art',
        presentationMode: 'editorial_slide',
        label: 'Nét vẽ 2D (Line Art SVG)',
        shortLabel: 'Nét vẽ Line Art',
        summary: 'Minh họa đường nét tinh tế với hiệu ứng vẽ dần theo nhịp trên nền thoáng tối giản.',
        hint: 'minh họa đường nét 2D tinh tế (style_guides: ["line_art"], visualPresentation: "editorial_slide", engine ưu tiên: svg + canvas2d), hệ nét chính/phụ đồng nhất, hiệu ứng vẽ nét theo tiến trình (stroke draw-on) kết hợp điểm nhấn màu chọn lọc trên nền thoáng',
      },
      {
        id: 'shape_morph',
        presentationMode: 'editorial_slide',
        label: 'Biến hình Vector (SVG Morph)',
        shortLabel: 'Biến hình Vector',
        summary: 'Hình khối chính biến đổi mượt giữa các ý niệm, tạo dòng chuyển động liền mạch.',
        hint: 'chuyển động biến hình vector liền mạch (style_guides: ["shape_morph"], visualPresentation: "editorial_slide", engine ưu tiên: svg + canvas2d), silhouette chính biến đổi hình dạng mượt giữa các ý niệm thay vì cắt rời rạc',
      },
      {
        id: 'bauhaus',
        presentationMode: 'editorial_slide',
        label: 'Hình học Bauhaus (SVG)',
        shortLabel: 'Hình học Bauhaus',
        summary: 'Lưới module sắc nét, màu cơ bản tương phản cao và chữ hình học mạnh mẽ.',
        hint: 'thiết kế đồ họa hình học Bauhaus (style_guides: ["bauhaus"], visualPresentation: "editorial_slide", engine ưu tiên: svg + canvas2d), lưới module sắc nét, màu cơ bản tương phản cao, chữ hình học mạnh và chuyển động theo trục có điểm dừng',
      },
      {
        id: 'aurora_glass',
        presentationMode: 'editorial_slide',
        label: 'Kính mờ (Aurora Glass)',
        shortLabel: 'Kính mờ Aurora Glass',
        summary: 'Thẻ glassmorphism có chiều sâu parallax trên nền cực quang mượt, chữ rõ nét.',
        hint: 'giao diện kính mờ hiện đại trên nền cực quang mượt (style_guides: ["aurora_glass"], visualPresentation: "editorial_slide", engine ưu tiên: shader + canvas2d + svg), thẻ glassmorphism tinh tế có chiều sâu parallax, viền sáng nhẹ và chữ tương phản cao',
      },
      {
        id: 'liquid_motion',
        presentationMode: 'editorial_slide',
        label: 'Sóng lỏng (GLSL Shader)',
        shortLabel: 'Sóng lỏng Shader',
        summary: 'Bề mặt sóng và dòng chảy hữu cơ chuyển động mượt theo nhạc/lời trên nền thoáng.',
        hint: 'chuyển động hữu cơ dòng chảy và bề mặt lỏng (style_guides: ["liquid_motion"], visualPresentation: "editorial_slide", engine ưu tiên: shader + svg + canvas2d), sóng mềm/metaball mượt theo thời gian xác định và nền thoáng giữ chữ dễ đọc',
      },
      {
        id: 'cyberpunk_hud',
        presentationMode: 'editorial_slide',
        is3D: true,
        beta: true,
        label: '3D / HUD Công nghệ',
        shortLabel: 'HUD Công nghệ 3D',
        summary: 'Không gian khối 3D kết hợp vòng đo, reticle khóa mục tiêu và dữ liệu kỹ thuật sắc nét.',
        hint: 'giao diện kỹ thuật và không gian Cyberpunk HUD (style_guides: ["cyberpunk_hud"], visualPresentation: "editorial_slide", engine ưu tiên: three + canvas2d + svg + shader), chủ thể nổi khối kết hợp vòng đo, reticle khóa mục tiêu và dữ liệu kỹ thuật sắc nét',
      },
      {
        id: 'synthwave',
        presentationMode: 'editorial_slide',
        is3D: true,
        beta: true,
        label: 'Retro 80s (Synthwave 3D)',
        shortLabel: 'Retro 80s Synthwave',
        summary: 'Phối cảnh đường chân trời thập niên 80, vật liệu chrome và ánh sáng neon có kiểm soát.',
        hint: 'phong cách Retro thập niên 80 Synthwave (style_guides: ["synthwave"], visualPresentation: "editorial_slide", engine ưu tiên: three + shader + canvas2d), phối cảnh đường chân trời, vật liệu chrome/neon có kiểm soát và chiều sâu ánh sáng rõ',
      },
    ],
  },
];

export const STYLE_PRESETS = STYLE_PRESET_GROUPS.flatMap(g => g.items);

const STYLE_PRESET_BY_ID = new Map(STYLE_PRESETS.map(item => [item.id, item]));

export function findStylePreset(styleKey) {
  if (typeof styleKey !== 'string' || !styleKey) return null;
  const presetId = styleKey.startsWith('preset:') ? styleKey.slice('preset:'.length) : styleKey;
  return STYLE_PRESET_BY_ID.get(presetId) || null;
}

export function is3DStylePreset(styleOrKey) {
  const preset = typeof styleOrKey === 'string' ? findStylePreset(styleOrKey) : styleOrKey;
  return Boolean(preset?.is3D);
}

export function normalizeStylePresetValue(rawStyle) {
  if (typeof rawStyle !== 'string' || !rawStyle || rawStyle === 'modern' || rawStyle.startsWith('saved:')) return '';
  if (rawStyle.startsWith('preset:')) return findStylePreset(rawStyle) ? rawStyle : '';
  return rawStyle;
}
