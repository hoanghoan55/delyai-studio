/* Một hình ảnh, rất nhiều phép tính — 60s, 84 bpm (1 bar = 2.8571s, 21 bars = 2.8+3.5+3.85+3.5+3.5+3.85), 6 cảnh.
   PROJECT / SS / VO do hệ thống sinh từ độ dài TTS thật — KHÔNG sửa tay.
   VO = các câu thoại {t: giây bắt đầu, d: độ dài, x: lời, s: chỉ số cảnh}. Hình ảnh và SFX bám theo VO.
   PROJECT.intensity[i] = CƯỜNG ĐỘ cảnh i (0..1): biên độ chuyển động + mật độ SFX nhân theo số này; đỉnh nằm ở cảnh cao trào. */
const PROJECT={"title":"Một hình ảnh, rất nhiều phép tính","hud":"Một hình ảnh, rất nhiều phép","font":"Geist","weights":[500,900],"bpm":84,"dur":60,"fps":30,"creative":{"version":3,"intent":"Giúp người xem hiểu cơ chế cốt lõi khiến GPU xử lý đồ họa nhanh mà không cần kiến thức kỹ thuật.","audience":"Người xem phổ thông, không rành phần cứng.","genre":"Giải thích bằng ẩn dụ thị giác và chuyển động đồ họa.","premise":"Hãy hình dung việc tô một bức tranh có rất nhiều điểm: thay vì một người làm lần lượt, nhiều người có thể tô những phần tương tự cùng lúc.","narrative":"Bắt đầu từ điểm ảnh, phóng vào các phép tính màu sắc, rồi biến các phép tính thành những phần việc được xử lý song song. Ẩn dụ xưởng in giữ nội dung trực quan, đồng thời phần hình luôn cho thấy quan hệ giữa công việc nhỏ và hình ảnh tổng thể.","rationale":"Ẩn dụ xưởng in gắn trực tiếp với hình ảnh gồm nhiều điểm ảnh và cho phép biểu diễn rõ sự chuyển đổi từ phép tính riêng lẻ sang xử lý song song. Nó giải thích tốc độ mà không ngụ ý GPU luôn nhanh hơn cho mọi loại công việc.","narration":"voiceover","voiceFraction":0.61,"direction":"Mở bằng một chấm mực đơn độc trên nền giấy rộng. Camera tiến gần để biến chấm thành ô ảnh, rồi trượt qua một lưới phẳng gồm nhiều ô đang nhận màu. Dùng đường nét như sơ đồ in thủ công, không dùng giao diện máy móc. Nhịp đầu chậm để người xem nhận ra đơn vị công việc; giữa phim tăng nhịp khi nhiều ô đổi màu cùng lúc; cuối phim lùi camera, giữ hình ảnh hoàn chỉnh trong một khoảng lặng ngắn. Chữ xuất hiện như tiêu đề in trên giấy, tránh chồng lên lời phụ đề.","alternatives":["Một đội họa sĩ tô đồng thời các ô của bức tranh, với mỗi người nhận một phần việc tương tự.","Một nhà bếp xử lý nhiều đơn hàng giống nhau theo dây chuyền; tập trung vào tổ chức công việc hơn là điểm ảnh.","Một bản nhạc được dựng từ nhiều nhạc công chơi các nhịp lặp cùng lúc; giàu cảm xúc nhưng kém trực tiếp về đồ họa."],"signature":"Phép tính được hình dung thành dấu mực; hình ảnh lớn dần từ các phần việc nhỏ, thay vì minh họa GPU như một con chip phát sáng.","ending":"Kết bằng bức tranh hoàn chỉnh và một câu nhắc rằng tốc độ đến từ việc chia đúng loại công việc cho nhiều đơn vị cùng làm.","constraints":["Không dùng số liệu hiệu năng không được cung cấp.","Ẩn dụ nhiều người tô tranh chỉ diễn tả tính song song, không phải mô tả literal về phần cứng.","Giữ lời đọc phổ thông, giải thích thuật ngữ ngay khi cần."],"facts":["Đồ họa được tạo từ nhiều điểm ảnh.","Việc dựng đồ họa thường bao gồm nhiều phép tính có thể thực hiện trên các phần dữ liệu khác nhau.","GPU được thiết kế để xử lý nhiều phép tính song song.","CPU và GPU phối hợp trong hệ thống; chúng phù hợp với những kiểu công việc khác nhau."],"unknowns":["Không nêu số lượng lõi, tốc độ, mức tăng hiệu năng hoặc so sánh định lượng vì brief không cung cấp dữ liệu cụ thể.","Không mô tả toàn bộ quy trình dựng hình hay khẳng định mọi tác vụ đều chạy song song."]},"renderPlans":[{"engines":["canvas2d","svg"],"reason":"Các hình phẳng và lưới ô phù hợp với vector; Canvas 2D tạo hạt giấy nhẹ.","focal":"Chấm mực ở giữa khung hình.","construction":"Dùng SVG circle và rect với mặt nạ vuông để biến chấm thành ô. Canvas 2D phủ hạt giấy có độ tương phản thấp; nền là một màu giấy duy nhất.","layers":["nền giấy và hạt mịn","chấm mực","lưới ô điểm ảnh","chữ chú thích ngắn"],"animation":"GSAP timeline theo thời gian video: giữ chấm, scale và đổi mask thành ô, rồi stagger các ô lân cận. Không dùng timeline tự chạy ngoài video clock.","transition":"Match cut từ chấm tròn sang một ô vuông trong lưới.","assets":[]},{"engines":["svg","canvas2d"],"reason":"SVG giữ đường viền ô sắc nét; Canvas tạo các vệt mực và kết cấu giấy.","focal":"Dải ô đang được tô màu.","construction":"Tạo lưới bằng các SVG rect có màu giấy và viền mảnh. Mỗi ô có thể chuyển sang màu mực; thêm các path ngắn mô tả thao tác đặt màu, không giả làm dữ liệu kỹ thuật.","layers":["nền giấy","lưới ô phóng lớn","vệt mực chỉ hướng","nhãn nhỏ: tính màu"],"animation":"GSAP stagger chuyển màu theo từng nhóm ô và dịch camera ngang; thay đổi tốc độ vừa phải để người xem nhận ra nhiều phần việc riêng.","transition":"Lưới kéo rộng ra để lộ các hàng ô khác.","assets":[]},{"engines":["svg","canvas2d"],"reason":"Các đường dẫn và nhóm công việc có thể biểu diễn chính xác bằng SVG; GSAP điều phối chuyển động song song.","focal":"Những nhánh đường dẫn nối các nhóm ô với các điểm xử lý.","construction":"Dùng SVG path cho một tuyến và nhiều tuyến phân nhánh, kèm các vòng tròn mực làm điểm xử lý. Các nhóm ô là những cụm rect màu cam. Tránh gắn nhãn số lượng hoặc tốc độ.","layers":["nền giấy có vân","đường dẫn xử lý","cụm ô màu","điểm xử lý","nhãn xử lý lần lượt và xử lý song song"],"animation":"GSAP cho cụm ô đi lần lượt trên tuyến đơn; sau nhịp dừng, các tuyến tách ra và nhiều cụm di chuyển đồng thời. Tất cả thời gian lấy từ clock dựng video.","transition":"Morph các nét lưới thành đường dẫn phân nhánh.","assets":[]},{"engines":["svg","canvas2d"],"reason":"Hình chiếc lá dạng vector có thể ghép từ lưới ô; animation đồng thời làm rõ ý xử lý nhiều phần.","focal":"Bức tranh chiếc lá ghép từ các ô điểm ảnh.","construction":"Định nghĩa silhouette chiếc lá bằng SVG path và dùng clipPath để giới hạn vùng lưới. Mỗi ô trong vùng được tô bằng màu xanh hoặc vàng; một số ô ngoài silhouette vẫn là giấy trống.","layers":["nền giấy","lưới điểm ảnh có clipPath hình lá","các mảng màu xanh và vàng","đường viền silhouette"],"animation":"GSAP stagger đồng thời theo nhiều vùng của chiếc lá, sau đó scale camera ra toàn cảnh. Các ô đổi màu theo vị trí chứ không giả lập phép tính thật.","transition":"Lùi camera để nối từ cấu trúc ô sang hình tổng thể.","assets":[]},{"engines":["svg","canvas2d"],"reason":"Sơ đồ hai vai trò cần đường đi rõ ràng và chuyển động có kiểm soát; không cần mô hình phần cứng giả.","focal":"Hai vùng mang nhãn CPU và GPU cùng luồng công việc giữa chúng.","construction":"Dùng hai vùng chữ nhật phẳng không bo tròn, phân biệt bằng màu giấy và xanh. Vẽ một path nối hai vùng; các cụm ô di chuyển dọc path, sau đó hiện trong khung kết quả.","layers":["nền giấy","vùng CPU: điều phối","vùng GPU: xử lý song song","đường dẫn và cụm công việc","khung hình kết quả"],"animation":"GSAP đưa cụm việc từ vùng CPU sang GPU, cho các cụm xử lý đồng thời, rồi gom vào hình ảnh. Nhãn đứng yên đủ lâu để đọc.","transition":"Đường viền hình ảnh mở thành các nhánh sơ đồ rồi khép lại.","assets":[]},{"engines":["svg","canvas2d"],"reason":"Kết bằng hình ảnh phẳng và khoảng lặng; ít chuyển động giúp ý chính đọng lại.","focal":"Bức tranh chiếc lá ghép từ điểm ảnh.","construction":"Dùng lại lưới SVG và silhouette chiếc lá ở cảnh trước. Giữ màu sắc ổn định; chữ kết là một dòng typography độc lập, đặt dưới hình và trong vùng an toàn.","layers":["nền giấy","bức tranh ghép ô","một vài ô điểm ảnh rời","câu kết"],"animation":"GSAP dissolve đường dẫn thành lưới, lùi camera rất nhẹ, hiện câu kết rồi giữ hình tĩnh. Không tự chạy ngoài video clock.","transition":"Khép bằng một dissolve ngắn và hold có chủ đích.","assets":[]}],"timing":"free","intensity":[0.25,0.4,0.65,0.8,0.5,0.3],"captions":{"y":0.9},"safe":{"top":0.06,"bottom":0.08},"ui":[{"edge":"bottom","frac":0.08,"why":"thanh tiến trình + hàng nút của trình phát (chế độ toàn màn hình)"}],"motion":{"version":3,"camera":"locked","material":"Giấy mịn có hạt rất nhẹ, mực in phẳng, viền than mềm; không dùng ánh sáng giả lập chip.","hud":"none","captions":true,"anticipation":0.05,"omega":24,"hero":"Tấm tranh ghép từ các ô điểm ảnh, được tạo dần bằng những dấu mực.","statement":"","handoffs":[null,null,null,null,null,null]}};
const SS=[0,8,18,29,39,49];          // thời điểm bắt đầu mỗi cảnh
const VO=[{"t":0.2,"d":2.38,"x":"Một hình ảnh trên màn hình được ghép từ rất nhiều điểm ảnh.","s":0},{"t":8.15,"d":2.87,"x":"Để hiện ra đúng màu và hình dạng, các điểm ảnh cần được tính toán.","s":1},{"t":11.32,"d":3.13,"x":"Với đồ họa, có rất nhiều phép tính tương tự trên những phần khác nhau.","s":1},{"t":18.15,"d":2.71,"x":"Nếu phải làm từng phần một, hình ảnh sẽ mất thời gian chờ.","s":2},{"t":21.16,"d":3.5,"x":"GPU chia nhiều phép tính phù hợp cho nhiều đơn vị xử lý cùng lúc.","s":2},{"t":29.15,"d":2.68,"x":"Nhờ vậy, nhiều phần của hình ảnh có thể được dựng cùng lúc.","s":3},{"t":32.13,"d":2.4,"x":"Đó là một lý do GPU xử lý đồ họa nhanh.","s":3},{"t":39.15,"d":5.58,"x":"CPU và GPU phối hợp: CPU điều phối, còn GPU xử lý song song những phần việc phù hợp.","s":4},{"t":45.03,"d":1.63,"x":"Không phải mọi công việc đều giống nhau.","s":4},{"t":49.15,"d":3.33,"x":"Với đồ họa, lợi thế ấy đến từ nhiều phép tính phù hợp được làm cùng lúc.","s":5}];

const INK = '#182321';
const PAPER = '#F2EEDF';
const ORANGE = '#E8744F';
const GREEN = '#4C8A7A';
const GOLD = '#D4B65C';
const MUTED = '#A9A38F';

function setup(V) {
  const paperSvg = (variant) => `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <rect width="960" height="540" fill="${PAPER}"/>
    <path d="M0 ${variant ? 82 : 94}H960 M0 444H960" stroke="${INK}" stroke-opacity=".09" stroke-width="1"/>
    <path d="M48 0V540 M912 0V540" stroke="${INK}" stroke-opacity=".07" stroke-width="1"/>
    <circle cx="48" cy="94" r="2" fill="${ORANGE}" fill-opacity=".45"/>
    <circle cx="912" cy="444" r="2" fill="${GREEN}" fill-opacity=".5"/>
  </svg>`;
  for (let i = 0; i < 6; i++) V.svg(`print-paper-${i}`, paperSvg(i % 2));
}

const inkGrid = (cx, cy, cols, rows, cell, gap, colors, phase = 0, alpha = 1) => {
  const totalW = cols * cell + (cols - 1) * gap;
  const totalH = rows * cell + (rows - 1) * gap;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = cx - totalW / 2 + i * (cell + gap);
      const y = cy - totalH / 2 + j * (cell + gap);
      const wave = (i * 3 + j * 5 + phase) % 7;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors[wave % colors.length];
      rr(x, y, cell, cell, Math.min(3, cell * .12));
      ctx.fill();
      ctx.globalAlpha = alpha * .48;
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1, U * .12);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
};

const leafTile = (x, y, size, i, j, alpha = 1) => {
  const nx = (i - 5.5) / 5.5;
  const ny = (j - 4.5) / 4.5;
  const inside = nx * nx * .72 + ny * ny + nx * ny * .28 < .92;
  if (!inside) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = (i + j) % 5 === 0 ? GOLD : ((i + 2 * j) % 4 === 0 ? ORANGE : GREEN);
  rr(x, y, size, size, 2);
  ctx.fill();
  ctx.globalAlpha = alpha * .58;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, U * .12);
  ctx.stroke();
  ctx.globalAlpha = 1;
};

const title = (s, y, size = U * 4.3, color = INK, alpha = 1) => {
  txt(nfc(s), W * .5, y, fit(nfc(s), size, W * .78, 900), color, alpha, 900, 'center');
};

const paper = (index) => {
  bg(PAPER);
  V.drawSVG(`print-paper-${index}`, { x: 0, y: 0, w: W, h: H, alpha: .34 });
};

function s1(t) {
  const rig = { z: 1, spread: 0, dot: 1 };
  V.seek('s1-print-motion', t, tl => {
    tl.fromTo(rig, { z: 1, spread: 0, dot: 1 }, { z: 1.52, spread: 1, dot: 0, duration: 7.5, ease: 'power2.inOut' }, 0);
  });
  cam(t, [{ t: 0, zoom: 1 }, { t: 7.7, zoom: 1.08 }], () => {
    paper(0);
    const p = clamp(rig.spread);
    const unit = U * lerp(3, 8, p);
    const cx = W * .5, cy = H * .49;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(cx, cy, U * 2.25 * rig.dot + unit * .48 * (1 - rig.dot), 0, TAU);
    ctx.fill();
    if (p > .08) {
      inkGrid(cx, cy, 7, 5, unit, U * .34, [INK, GREEN, ORANGE, GOLD], 0, p);
      for (let i = 0; i < 7; i++) {
        const a = E.out(clamp((t - 2.1 - i * .16) / .45));
        if (a > 0) {
          ctx.globalAlpha = a * .7;
          ctx.fillStyle = INK;
          ctx.beginPath();
          ctx.arc(cx - U * 30 + i * U * 10, cy + U * 42, U * 1.05, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    title('Rất nhiều điểm ảnh', H * .19, U * 4.1, INK, E.out(clamp(t / .55)));
    ctx.fillStyle = MUTED;
    txt('một dấu mực → một ô ảnh', W * .5, H * .75, U * 2.25, MUTED, .9, 500, 'center');
  });
}

function s2(t) {
  const rig = { x: 0, p: 0 };
  V.seek('s2-print-motion', t, tl => {
    tl.fromTo(rig, { x: 0, p: 0 }, { x: 1, p: 1, duration: 9.5, ease: 'power1.inOut' }, 0);
  });
  cam(t, [{ t: 0, x: -3, zoom: 1.04 }, { t: 9.7, x: 3, zoom: 1.04 }], () => {
    paper(1);
    title('Mỗi ô cần tính màu', H * .18, U * 4.1);
    const cols = 9, rows = 5, cell = U * 7.2, gap = U * .48;
    const tw = cols * cell + (cols - 1) * gap;
    const cx = W * .5 + lerp(U * 13, -U * 13, rig.x);
    const cy = H * .49;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = cx - tw / 2 + i * (cell + gap);
      const y = cy - (rows * cell + (rows - 1) * gap) / 2 + j * (cell + gap);
      const done = E.out(clamp((t - .55 - (i + j * 2) * .105) / .48));
      ctx.fillStyle = PAPER;
      rr(x, y, cell, cell, 2); ctx.fill();
      ctx.strokeStyle = INK; ctx.globalAlpha = .5; ctx.lineWidth = U * .16; ctx.stroke();
      ctx.globalAlpha = done;
      ctx.fillStyle = [ORANGE, GREEN, GOLD][(i + j) % 3];
      rr(x + U * .55, y + U * .55, cell - U * 1.1, cell - U * 1.1, 2); ctx.fill();
      ctx.globalAlpha = 1;
      if (done > .55 && (i + j) % 4 === 0) {
        ctx.strokeStyle = INK; ctx.lineWidth = U * .23;
        ctx.beginPath(); ctx.moveTo(x + cell * .35, y + cell * .52); ctx.lineTo(x + cell * .65, y + cell * .52); ctx.stroke();
      }
    }
    txt('tính màu', W * .5, H * .73, U * 2.7, ORANGE, E.out(clamp((t - 1.1) / .6)), 900, 'center');
    title('Nhiều phần việc tương tự', H * .29, U * 3.2, INK, E.out(clamp((t - 3.15) / .5)));
  });
}

function s3(t) {
  const rig = { branch: 0, move: 0 };
  V.seek('s3-print-motion', t, tl => {
    tl.fromTo(rig, { branch: 0, move: 0 }, { branch: 1, move: 1, duration: 10.5, ease: 'power2.inOut' }, 0);
  });
  cam(t, [{ t: 0, zoom: 1.04 }, { t: 10.7, zoom: 1 }], () => {
    paper(2);
    title('Một đường việc, rồi nhiều nhánh', H * .17, U * 3.6);
    const left = W * .18, mid = W * .5, right = W * .82, cy = H * .51;
    ctx.strokeStyle = INK; ctx.lineWidth = U * .34; ctx.globalAlpha = .68;
    ctx.beginPath(); ctx.moveTo(left, cy); ctx.lineTo(mid, cy); ctx.stroke();
    for (let k = 0; k < 5; k++) {
      const yy = cy + (k - 2) * U * 13;
      const a = E.out(clamp((rig.branch - .18) / .55));
      ctx.globalAlpha = .68 * a;
      ctx.beginPath(); ctx.moveTo(mid, cy); ctx.lineTo(lerp(mid, right, a), lerp(cy, yy, a)); ctx.lineTo(right, yy); ctx.stroke();
      ctx.fillStyle = ORANGE;
      const px = lerp(left, mid, (t * .28 + k * .18) % 1);
      ctx.beginPath(); ctx.arc(px, cy, U * 1.55, 0, TAU); ctx.fill();
      if (a > .1) {
        const q = (t * .34 + k * .21) % 1;
        ctx.fillStyle = k % 2 ? GOLD : GREEN;
        ctx.beginPath(); ctx.arc(lerp(mid, right, q), lerp(cy, yy, q), U * 1.5, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(mid, cy, U * 3.4, 0, TAU); ctx.fill();
    txt('từng phần một', W * .28, H * .69, U * 2.45, INK, E.out(clamp(t / .5)), 700, 'center');
    txt('cùng lúc', W * .72, H * .69, U * 3.2, GREEN, E.out(clamp((t - 3.1) / .55)), 900, 'center');
    title('GPU chia việc phù hợp', H * .26, U * 3.45, INK, E.out(clamp((t - 3.2) / .5)));
  });
}

function s4(t) {
  const rig = { reveal: 0, scale: 1 };
  V.seek('s4-print-motion', t, tl => {
    tl.fromTo(rig, { reveal: 0, scale: 1.22 }, { reveal: 1, scale: 1, duration: 9.5, ease: 'power2.inOut' }, 0);
  });
  cam(t, [{ t: 0, zoom: 1.16 }, { t: 9.7, zoom: 1 }], () => {
    paper(3);
    title('Nhiều phép tính song song', H * .17, U * 3.6);
    const size = U * 5.6 * rig.scale, gap = U * .25;
    const cx = W * .5, cy = H * .51;
    for (let j = 0; j < 10; j++) for (let i = 0; i < 12; i++) {
      const stagger = (i * 7 + j * 3) % 17;
      const a = E.out(clamp((t - stagger * .075) / 1.25)) * rig.reveal;
      const x = cx + (i - 5.5) * (size + gap);
      const y = cy + (j - 4.5) * (size + gap);
      leafTile(x, y, size, i, j, a);
    }
    ctx.globalAlpha = .5;
    ctx.strokeStyle = INK; ctx.lineWidth = U * .24;
    ctx.beginPath(); ctx.moveTo(cx - U * 27, cy + U * 1); ctx.quadraticCurveTo(cx + U * 2, cy - U * 10, cx + U * 29, cy - U * 29); ctx.stroke();
    ctx.globalAlpha = 1;
    txt('nhiều phần của hình ảnh được dựng cùng lúc', W * .5, H * .75, fit('nhiều phần của hình ảnh được dựng cùng lúc', U * 2.65, W * .82, 700), INK, E.out(clamp((t - 1.1) / .6)), 700, 'center');
  });
}

function s5(t) {
  const rig = { slide: 0, send: 0 };
  V.seek('s5-print-motion', t, tl => {
    tl.fromTo(rig, { slide: 0, send: 0 }, { slide: 1, send: 1, duration: 9.5, ease: 'power1.inOut' }, 0);
  });
  cam(t, [{ t: 0, x: -2, zoom: 1 }, { t: 5, x: 2, zoom: 1 }, { t: 9.7, x: 0, zoom: 1 }], () => {
    paper(4);
    title('CPU điều phối · GPU xử lý song song', H * .16, U * 3.25);
    const y = H * .43, h = U * 22;
    const x1 = W * .16, w1 = W * .26, x2 = W * .57, w2 = W * .28;
    ctx.fillStyle = '#E7E2D2'; ctx.fillRect(x1, y, w1, h);
    ctx.strokeStyle = INK; ctx.lineWidth = U * .2; ctx.strokeRect(x1, y, w1, h);
    ctx.fillStyle = '#DCE8DF'; ctx.fillRect(x2, y, w2, h);
    ctx.strokeStyle = GREEN; ctx.lineWidth = U * .28; ctx.strokeRect(x2, y, w2, h);
    txt('CPU', x1 + w1 / 2, y + U * 7, U * 4.5, INK, 1, 900, 'center');
    txt('điều phối', x1 + w1 / 2, y + U * 14, U * 2.7, INK, 1, 500, 'center');
    txt('GPU', x2 + w2 / 2, y + U * 7, U * 4.5, GREEN, 1, 900, 'center');
    txt('xử lý các phần việc phù hợp', x2 + w2 / 2, y + U * 14, fit('xử lý các phần việc phù hợp', U * 2.25, w2 - U * 2, 500), INK, 1, 500, 'center');
    ctx.strokeStyle = ORANGE; ctx.lineWidth = U * .35;
    ctx.beginPath(); ctx.moveTo(x1 + w1, y + h / 2); ctx.lineTo(x2, y + h / 2); ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const q = (t * .38 + k * .24) % 1;
      const px = lerp(x1 + w1, x2, q);
      ctx.fillStyle = [ORANGE, GOLD, GREEN][k % 3];
      rr(px - U * 1.5, y + h / 2 - U * 1.5 + (k - 1.5) * U * .35, U * 3, U * 3, U * .3); ctx.fill();
    }
    const leaves = E.out(clamp((t - 4.3) / 1.2));
    for (let j = 0; j < 5; j++) for (let i = 0; i < 7; i++) {
      leafTile(W * .5 + (i - 3) * U * 3.1, H * .72 + (j - 2) * U * 3.1, U * 2.7, i + 2, j + 2, leaves);
    }
    txt('Không phải mọi công việc đều giống nhau', W * .5, H * .82, fit('Không phải mọi công việc đều giống nhau', U * 2.5, W * .78, 700), INK, E.out(clamp((t - 6.05) / .5)), 700, 'center');
  });
}

function s6(t) {
  const rig = { reveal: 0, scale: 1 };
  V.seek('s6-print-motion', t, tl => {
    tl.fromTo(rig, { reveal: 0, scale: 1.06 }, { reveal: 1, scale: 1, duration: 5, ease: 'power2.out' }, 0);
  });
  cam(t, [{ t: 0, zoom: 1.04 }, { t: 5.2, zoom: 1 }, { t: 10.8, zoom: 1 }], () => {
    paper(5);
    const size = U * 5.3 * rig.scale;
    const cx = W * .5, cy = H * .47;
    for (let j = 0; j < 10; j++) for (let i = 0; i < 12; i++) {
      const a = E.out(clamp((t - ((i * 5 + j * 9) % 13) * .055) / 1.2)) * rig.reveal;
      leafTile(cx + (i - 5.5) * (size + U * .28), cy + (j - 4.5) * (size + U * .28), size, i, j, a);
    }
    for (let k = 0; k < 4; k++) {
      const x = W * .76 + k * U * 7;
      const y = H * .66 + (k % 2) * U * 7;
      ctx.fillStyle = [ORANGE, GREEN, GOLD, INK][k];
      rr(x, y, U * 4.7, U * 4.7, 2); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = U * .16; ctx.stroke();
    }
    title('Nhiều phép tính, cùng lúc', H * .77, U * 3.7, INK, E.out(clamp((t - 3.2) / .65)));
  });
}

const SCENES = [
  { dur: 8, engines: ['canvas2d', 'svg'], animation: 'gsap', draw: s1 },
  { dur: 10, engines: ['svg', 'canvas2d'], animation: 'gsap', draw: s2 },
  { dur: 11, engines: ['svg', 'canvas2d'], animation: 'gsap', draw: s3 },
  { dur: 10, engines: ['svg', 'canvas2d'], animation: 'gsap', draw: s4 },
  { dur: 10, engines: ['svg', 'canvas2d'], animation: 'gsap', draw: s5 },
  { dur: 11, engines: ['svg', 'canvas2d'], animation: 'gsap', draw: s6 }
];

function score(K) {
  K.space(.12);
  K.setKey(45, 'minor');
  const bt = K.BT;
  for (let t = 0; t < K.dur; t += bt * 2) {
    const scene = t < 8 ? 0 : t < 18 ? 1 : t < 29 ? 2 : t < 39 ? 3 : t < 49 ? 4 : 5;
    const level = [0.12, 0.17, 0.21, 0.24, 0.16, 0.1][scene];
    K.pluck(t, [55, 43.65, 65.41, 49][Math.floor(t / K.BAR) % 4], level);
    if (scene >= 2 && scene <= 3 && t % K.BAR < .01) K.hat(t, .045);
  }
  K.blip(.2, 659.25, .09, .16);
  K.whoosh(20.9, .55, .09);
  K.whoosh(28.65, .65, .08);
  K.stab(49.15, .7, .055);
}
