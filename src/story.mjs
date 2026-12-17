/* Máy đo KỊCH BẢN (P4, 13/10) — thuần Node, không điểm ảnh, không lời gọi model.
   Lý do tồn tại: tài liệu chẩn đoán 12/10 kể hai triệu chứng "lặp để lấp thời lượng" và "mục trên màn
   không được giải thích", `storyboardPrompt` đã có quy tắc 21–22 nhưng chưa cái nào có số đo — luật
   không có máy đo thì chỉ là chữ trang trí (bài học đã lặp ở cổng pulse và ở vùng an toàn UI).

   NGƯỠNG CHỌN BẰNG ĐO, không phải số tròn: 13/10 chạy trên 56 project có `storyboard.json`
   (script D:/tmp/p4-runs.mjs + p4-final.mjs, chỉ đọc):
   · 4-gram trần bắn 19/56 project, và khi soi TỪNG chuỗi thì hai loại lẫn lộn: "ví dụ của dự án"
     (thuật ngữ, vô hại) ngang hàng với "phát nhạc tối đa mười lăm giờ" (cả cụm vị trí chép nguyên).
     Nên đơn vị đo là CHUỖI LIÊN TIẾP CHUNG DÀI NHẤT giữa hai cảnh, không phải số gram trùng.
   · Phân phối chuỗi dài nhất: 1 t 8 project · 2 t 21 · 3 t 8 · 4 t 9 · 5 t 4 · 6 t 1 · 7 t 5, KHÔNG có
     project nào ≥8. Ngưỡng 6 từ cắt đúng phần đuôi bệnh (6/56 project, cả 6 đều là cụm chép nguyên)
     mà không chạm vùng thuật ngữ. Chuỗi có mảnh URL (github/com/slash/cham) được tha: hook và CTA
     cùng đọc một địa chỉ là Ý ĐỒ, không phải lấp thời lượng (đo: 142126 c3/c10). */
const NORM = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
/* Stopword tiếng Việt + Anh: chuỗi toàn từ loại này không phải một Ý để lặp. Bản đầu thiếu
   ra / cũng / gì / để / vẫn / còn… nên chuỗi 8 từ TRỢ TỪ "thì ra cũng không có gì để mà" vẫn đủ
   3 từ "nội dung" và bị kết tội — control trong selftest bắt đúng chỗ đó. Mở rộng STOP buộc phải
   ĐO LẠI 56 project: sáu chuỗi bệnh thật vẫn phải được bắt (chuỗi "hai nghìn không trăm hai mươi
   hai" chỉ còn đúng 3 từ nội dung — sát trần, đừng bỏ thêm từ số vào danh sách này). */
const STOP = new Set(('và của là với cho trong này đó kia ấy các một những thì mà hay hoặc không có được sẽ đã đang ' +
  'tới từ như ra cũng gì để nên vì bởi khi hãy quá rất vẫn còn cứ mới sắp vừa lỡ nữa nhiên vậy nếu tuy ' +
  'as the of and to in a an is are for with that this these on by it its you your we our they be').split(' '));
const URLISH = /(^|\s)(com|www|http|https|slash|cham|github|youtu|be|link|đường dẫn|duong dan)(\s|$)/i;
export const REPEAT_MIN = 6;

/** Chuỗi từ liên tiếp dài nhất xuất hiện nguyên văn ở cả hai cảnh. */
function longestRun(a, b, cap = 12) {
  let best = 0, at = '';
  for (let i = 0; i < b.length; i++) {
    for (let n = Math.min(cap, b.length - i); n > best; n--) {
      const seg = b.slice(i, i + n).join(' ');
      if (!seg) continue;
      const sa = ' ' + a.join(' ') + ' ';
      if (sa.includes(' ' + seg + ' ')) { if (n > best) { best = n; at = seg; } break; }
    }
  }
  return { best, at };
}

/** @returns {{repeats:[{a:number,b:number,words:number,phrase:string}], max:number, ok:boolean, advice:string}}
    `advice` rỗng khi ok — cùng khuông với driftGate/pacingReport để orchestrator chỉ cần đọc một trường. */
export function repeatReport(sb, { min = REPEAT_MIN, minContent = 3 } = {}) {
  const scenes = ((sb && sb.scenes) || []).map(s => (s.lines || []).flatMap(l => NORM(l.text || l.say)));
  const repeats = [];
  for (let i = 0; i < scenes.length; i++) for (let j = i + 1; j < scenes.length; j++) {
    if (!scenes[i].length || !scenes[j].length) continue;
    const r = longestRun(scenes[i], scenes[j]);
    if (r.best < min) continue;
    /* Chuỗi phải chứa >= 3 TU THUOC NOI DUNG: "mà không có thì cũng là" đủ 6 từ nhưng toàn
       stopword — hai câu kiểu đó vẫn có thể là hai ý khác nhau. Số đo 13/10: sáu chuỗi bệnh thật
       (phát nhạc tối đa mười lăm giờ / lên giường sớm hơn ba mươi phút …) đều >= 3 tu thuc. */
    const content = r.at.split(/\s+/).filter(w => w.length > 1 && !STOP.has(w) && !/^[\d.,]+$/.test(w));
    if (content.length < minContent) continue;
    if (URLISH.test(' ' + r.at + ' ')) continue;
    repeats.push({ a: i + 1, b: j + 1, words: r.best, phrase: r.at });
  }
  repeats.sort((x, y) => y.words - x.words);
  const max = repeats.length ? repeats[0].words : 0;
  const advice = repeats.length
    ? `cảnh ${repeats.map(r => `${r.a}↔${r.b} (${r.words} từ)`).join(', ')} lặp NGUYÊN Văn cụm — "${repeats[0].phrase}" — viết lại MỘT trong hai bằng ý mới (quy tắc 21: mỗi cảnh một ý, không lặp để lấp thời lượng), rồi write_storyboard`
    : '';
  return { repeats, max, min, ok: !repeats.length, advice };
}

/** Chữ trên màn (`line.on`) có được chính cảnh đó đọc lên không?
    CHỈ ĐO TỪ, bỏ token có chữ số: lời đọc tiếng Việt spelling số ("mười lăm giờ") trong khi `on` ghi
    "15 GIỜ" — so nguyên văn thì 108/147 số bị báo "không được đọc" = 73 % dương giả (đo 13/10).
    Đây LÀ DIAGNOSTIC, không bật thành luật chặn: median project có 28 % nhãn không khớp lời (19 % ở
    build sau vòng kịch bản, 32 % trước đó), và nhãn kiểu "BẮT ĐẦU HÔM NAY" là CTA hợp lệ không cần đọc. */
export function screenTextReport(sb, { minWords = 2, matched = .5 } = {}) {
  const out = [];
  let items = 0;
  ((sb && sb.scenes) || []).forEach((s, i) => {
    const spoken = new Set((s.lines || []).flatMap(l => NORM(l.say || l.text)).filter(w => w.length > 1 && !STOP.has(w) && !/\d/.test(w)));
    for (const l of s.lines || []) {
      const on = String(l.on || '').trim();
      const words = NORM(on).filter(w => w.length > 1 && !STOP.has(w) && !/\d/.test(w));
      if (words.length < minWords) continue;                       // nhãn 1 từ = nhất khi, không đòi đọc
      items++;
      const hit = words.filter(w => spoken.has(w)).length / words.length;
      if (hit < matched) out.push({ scene: i + 1, on: on.slice(0, 40), pct: +hit.toFixed(2) });
    }
  });
  return { items, unexplained: out.length, pct: items ? +(out.length / items).toFixed(2) : 0, examples: out.slice(0, 4) };
}
