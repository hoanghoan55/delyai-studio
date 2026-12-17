#!/usr/bin/env node
/* ARCHIVED v2 specification tests: closed-style/line-quota assertions intentionally superseded by selftest.mjs.
   Historical diagnostics only.
   Tự kiểm tra toàn bộ pipeline với 9router + TTS giả (không cần mạng/API):  npm test   |   npm test -- --render */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
process.env.MOCK_BREAK = '1'; // lần sinh code đầu cố ý có lỗi → kiểm tra vòng tự sửa
const { llm, tts, stt } = await import('./mock-servers.mjs');
const { loadConfig, ROOT } = await import('../src/config.mjs');
const { Agent } = await import('../src/agent.mjs');
const { AUDIO } = await import('../src/presets.mjs');
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const [lp, tp, sp] = [await listen(llm), await listen(tts), await listen(stt)];
const cfg = loadConfig();
cfg.router.url = `http://127.0.0.1:${lp}`; cfg.router.key = 'sk-mock';
/* KHÔNG được để `.env` của người phát triển lọt vào suite: ba trường model đều bị mock ghi đè, nếu không
   check routing sẽ đọc LLM_CODE_MODEL/LLM_CHAT_MODEL thật trên máy và đỏ vì lý do sai (đo thật 11/11:
   "code bị hạ cấp: oc/muse-spark-1.3-contributor-free"). Cùng lý do với dòng cfg.qa bên dưới. */
cfg.router.model = ''; cfg.router.chatModel = ''; cfg.router.codeModel = ''; cfg.tts.url = `http://127.0.0.1:${tp}`; cfg.tts.key = 'tts-mock'; cfg.tts.voiceId = '';
cfg.deepgram = { url: `http://127.0.0.1:${sp}`, key: 'stt-mock', model: 'nova-2', language: 'vi' };
cfg.projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-test-'));
cfg.cacheDir = path.join(cfg.projectsDir, '.cache'); // TTS cache thật sẽ làm STT giả không nhận ra WAV — mỗi lần chạy là một phiên mới
cfg.qa = { preset: 'web', python: process.env.PYTHON_PATH || 'python' }; // khoá preset để check QA không phụ thuộc .env
const logs = []; const ag = new Agent(cfg, { log: m => logs.push(m) });
let n = 0; const pending = []; const check = (name, fn) => { pending.push((async () => { try { await fn(); console.log('✔ ' + name); n++; } catch (e) { console.log('✘ ' + name + '\n    ' + e.message); process.exitCode = 1; } })()); };
/* Hàng đợi độc quyền cho mọi khối ĐỘNG VÀO BIẾN MÔI TRƯỜNG mock (MOCK_AGENT / MOCK_PATCH / MOCK_PROSE).
   check() chạy song song, còn các khối đặt env nằm ở top-level — nên một khối có thể đổi "kịch bản" của
   mock ngay giữa lượt sửa lỗi của check khác. Triệu chứng đo thật: 'vần: fallback' đỏ ngắt quãng với
   "Orchestrator kết thúc mà chưa hoàn tất" (mock trả VĂN XUÔI thay vì code → sửa lỗi hỏng → finish báo
   CHƯA XONG lặp tới trần 20 bước). Không phải nới assert: hai bên phải thật sự không chồng nhau. */
let mockTail = Promise.resolve();
const mockSlot = fn => { const r = mockTail.then(fn); mockTail = r.catch(() => {}); return r; };
try {
  const id = ag.create('Video 30 giây giới thiệu Claude', { duration: 30, language: 'vi' }); await ag.generate(id);
  const m = ag.meta(id), tl = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'timeline.json'), 'utf8')), code = fs.readFileSync(path.join(ag.dir(id), 'project.js'), 'utf8');
  check('kịch bản: 6 cảnh, 15 câu thoại', () => { assert.equal(tl.scenes.length, 6); assert.equal(tl.vo.length, 15); });
  check('timeline: 30 s, mọi cảnh là số nguyên bar', () => { assert.ok(Math.abs(tl.duration - 30) < .01, 'duration=' + tl.duration); tl.scenes.forEach(s => assert.ok(Math.abs(s.dur / tl.bar - Math.round(s.dur / tl.bar)) < 1e-6)); });
  check('giọng đọc: có file WAV cho từng câu', () => tl.vo.forEach(v => assert.ok(fs.existsSync(path.join(ag.dir(id), v.file)))));
  /* E3 — VieNeu là đường chính, OmniVoice/ElevenLabs là provider tùy chọn. Ba provider nói cùng một khung
     NHƯNG lệch ba chỗ (tên header, output_format, tập field voice_settings); chỗ lệch đó phải nằm MỘT
     nguồn để selftest khoá được offline, không cần mạng và không cần key thật. Control hai chiều ở ngay
     trong bảng: studio CÓ language + speed, ElevenLabs KHÔNG được CÓ — một cái bảng sai là một vế đỏ. */
  check('provider TTS: một client cho ba provider, bảng lệch đặt một nguồn', async () => {
    const T = await import('../src/tts.mjs');
    const cfgOf = (url, key = 'sk-test') => ({ tts: { url, key, language: 'vi', speed: 1 } });
    assert.equal(T.providerOf('https://api.elevenlabs.io'), 'elevenlabs', 'ElevenLabs phải nhận ra theo host — không bắt người dùng khai provider');
    assert.equal(T.providerOf('https://API.ElevenLabs.io/v1'), 'elevenlabs', 'host phải không phân biệt hoa thường');
    for (const u of ['https://tts.delyai.site', 'http://127.0.0.1:8123', '']) assert.equal(T.providerOf(u), 'studio', 'OmniVoice/VieNeu phải giữ nguyên đường cũ: ' + u);
    assert.deepEqual(Object.keys(T.authHeaders(cfgOf('https://api.elevenlabs.io'))), ['xi-api-key'], 'ElevenLabs đòi xi-api-key — gửi x-api-key là 401');
    assert.deepEqual(Object.keys(T.authHeaders(cfgOf('http://127.0.0.1:8123'))), ['x-api-key'], 'Studio vẫn dùng x-api-key');
    assert.deepEqual(T.authHeaders(cfgOf('http://127.0.0.1:8123', '')), {}, 'không key thì phải KHÔNG gửi header rỗng');
    const st = T.synthRequest(cfgOf('http://127.0.0.1:8123'), 'Trúc Ly', 'Xin chào').body;
    const el = T.synthRequest(cfgOf('https://api.elevenlabs.io'), 'abc123', 'Xin Chào').body;    assert.equal(st.output_format, 'wav', 'studio nhận wav');
    assert.equal(el.output_format, 'mp3_44100_128', 'ElevenLabs không có output_format "wav" → 422; mp3 đi qua ffmpegToWav sẵn có');
    assert.equal(st.language, 'vi'); assert.ok(!('language' in el), 'ElevenLabs không nhận field language trong body → 422');
    assert.ok(!('normalize_text' in el), 'normalize_text không phải field của ElevenLabs');
    assert.equal(st.voice_settings.speed, 1, 'studio nhận speed');
    assert.ok(!('speed' in el.voice_settings) && !('style' in el.voice_settings), 'voice_settings ElevenLabs là model nghiêm khắc — gửi thừa field là 422');
    assert.equal(T.synthRequest(cfgOf('http://127.0.0.1:8123'), 'Ngọc Linh', 'x').path, '/v1/text-to-speech/Ng%E1%BB%8Dc%20Linh', 'tên giọng tiếng Việt phải được encode lên URL');
    /* TÍN HIỆU THỨ HAI (hàng registry trong .env, cb5a218 — provider chọn qua UI): header:'xi-api-key'
       phải lật CẢ đường dây sang ElevenLabs dù URL là localhost, vì project chọn elevenlabs qua
       cfgFor(id) không bao giờ có host elevenlabs.io. Ngược lại 'bearer' chỉ là nhãn "không phải
       ElevenLabs" — không được biến nó thành Authorization: Bearer. */
    const cfgH = (header, model = '') => ({ tts: { url: 'http://127.0.0.1:8123', key: 'k', language: 'vi', speed: 1, header, model } });
    assert.equal(T.wireOf(cfgH('xi-api-key')), 'elevenlabs', 'registry nói xi-api-key mà bảng vẫn nhìn host → gửi sai header cho provider chọn qua UI');
    assert.equal(T.wireOf(cfgH('bearer')), 'studio', "nhãn 'bearer' không được coi là ElevenLabs");
    assert.equal(T.synthRequest(cfgH('xi-api-key'), 'v', 'x').body.output_format, 'mp3_44100_128', 'header phải đổi cả định dạng audio, không chỉ header');
    assert.ok(!('language' in T.synthRequest(cfgH('xi-api-key'), 'v', 'x').body), 'provider ElevenLabs chọn qua registry cũng không được nhận field language');
    assert.equal(T.synthRequest(cfgH('xi-api-key', 'eleven_multilingual_v2'), 'v', 'x').body.model_id, 'eleven_multilingual_v2', 'model_id phải chảy từ registry vào body');
    assert.ok(!('model_id' in T.synthRequest(cfgH('bearer'), 'v', 'x').body), 'không đặt model thì body không được có model_id');
    const srcT = fs.readFileSync(path.join('src', 'tts.mjs'), 'utf8');
    assert.equal((srcT.match(/output_format: *'wav'/g) || []).length, 0, 'output_format hard-code lọt ra khỏi bảng FMT — bảng thành vô nghĩa');
    /* Adapter VieNeu là provider chính nên hợp đồng của nó cũng phải có người giữ. Bẫy thật đã đo:
       docstring cũ xui đặt TTS_VOICE_NAME=Ngọc Lan — tên đó KHÔNG tồn tại trong 25 preset, gọi vào là
       404 sau 42 ms; và nếu mất alias motion_agent_voice thì ensureVoice rơi vào voices[0] = "Adam bựa". */
    const ad = fs.readFileSync(path.join('tools', 'vieneu_adapter.py'), 'utf8');
    for (const r of ['/health', '/v1/voices', '/v1/text-to-speech/']) assert.ok(ad.includes(r), 'adapter VieNeu thiếu route ' + r + ' mà src/tts.mjs đang gọi');
    assert.ok(ad.includes('motion_agent_voice'), 'adapter mất alias motion_agent_voice → giọng đọc của mọi video là giọng ĐẦU TIÊN trong danh sách');
    assert.ok(!/TTS_VOICE_NAME *= *Ngọc Lan/.test(ad), 'docstring adapter vẫn xui giọng bịa Ngọc Lan');
    /* Giọng người dùng tạo từ app Gradio (7860) sống ở ~/.vieneu/user_voices_v3_turbo.json và DO APP
       nạp vào engine, không phải SDK — adapter quên gọi là giọng clone biến mất khỏi /v1/voices dù file
       của nó nằm ngay đó (đây chính là câu hỏi "sao không thấy giọng Hoàng Hoan"). */
    assert.ok(ad.includes('load_user_voices') && ad.includes('VIENEU_REPO'), 'adapter không còn nạp giọng người dùng → giọng clone từ 7860 vô hình, chỉ còn preset gốc');
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    assert.ok(pkg.scripts['tts:vieneu'] && pkg.scripts['tts:vieneu'].includes('vieneu_adapter.py'), 'không có npm run tts:vieneu → provider chính chỉ bật được bằng lệnh tay, coi như chưa ship');
  });
  {
    const { alignSyllables, syllables } = await import('../src/deepgram.mjs');
    check('vần: đồng hồ vần vào timeline, khôi phục vần STT làm rơi, không rơi vào nội suy', () => {
      const v0 = tl.vo[0], syl = v0.syl;
      assert.ok(Array.isArray(syl) && syl.length, 'timeline.vo[0] thiếu syl — analyze_voice chưa chạy');
      assert.equal(syl.length, syllables(v0.say || v0.x).length, 'số vần phải theo LỜI GỐC chứ không theo STT (mock làm rơi vần đầu)');
      assert.ok(syl[0].t0 >= 0 && syl[0].t0 < syl[1].t0, 'vần bị rơi phải được nội suy TRƯỚC vần kế tiếp');
      for (let i = 1; i < syl.length; i++) assert.ok(syl[i].t0 >= syl[i - 1].t0, 'đồng hồ phải tăng dần tại i=' + i);
      assert.ok(syl[syl.length - 1].t1 <= v0.d + 1e-6, 'vần cuối tràn ra ngoài câu: ' + syl[syl.length - 1].t1 + ' > ' + v0.d);
      const last = syl.length - 1, even = last / syl.length * v0.d;
      assert.ok(Math.abs(syl[last].t0 - even) > .03, 'giống nội suy đều quá → đang dùng fallback: t0_last=' + syl[last].t0 + ' even=' + even.toFixed(3) + ' d=' + v0.d + ' src=' + (ag.meta(id).syllables || {}).src);
      const a = alignSyllables('Thế giới thật', [{ w: 'giới', t0: .2, t1: .4 }, { w: 'thật', t0: .4, t1: .6 }], .7);
      assert.equal(a.length, 3, 'align phải trả đúng số vần của lời gốc');
      assert.equal(a[1].c, 'giới'); assert.equal(a[1].t0, .2, 'vần khớp thì giữ nguyên đồng hồ STT');
      assert.ok(a[0].t0 < .2 && a[0].t0 >= 0, 'vần rơi phải được nội suy: ' + a[0].t0);
    });
    check('vần: fallback khi chưa bật key / STT không gọi được — pipeline vẫn chạy hết', async () => await mockSlot(async () => {
      const off = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-stt-off-')), cacheDir: path.join(os.tmpdir(), 'motion-agent-stt-off-cache-' + Math.random()), deepgram: { ...cfg.deepgram, key: '' } }, { log: () => {} });
      const idOff = off.create('Video 30 giây giới thiệu Claude (stt off)', { duration: 30, language: 'vi' });
      await off.generate(idOff);
      const tOff = JSON.parse(fs.readFileSync(path.join(off.dir(idOff), 'timeline.json'), 'utf8'));
      assert.ok(tOff.vo[0].syl && tOff.vo[0].syl.length, 'fallback phải vẫn sinh đồng hồ nội suy');
      assert.equal(off.meta(idOff).syllables.timed, 0, 'không có key mà vẫn báo có đồng hồ thật');
      assert.equal(off.meta(idOff).validation.ok, true, 'pipeline chết vì thiếu STT: ' + JSON.stringify(off.meta(idOff).validation?.errors).slice(0, 200));
      const bad = new Agent({ ...cfg, projectsDir: off.dir(idOff) + '-bad', cacheDir: path.join(os.tmpdir(), 'motion-agent-stt-bad-' + Math.random()), deepgram: { url: 'http://127.0.0.1:1', key: 'x', model: 'nova-2', language: 'vi' } }, { log: () => {} });
      const idBad = bad.create('Video 30 giây giới thiệu Claude (stt 500)', { duration: 30, language: 'vi' });
      await bad.generate(idBad);
      assert.equal(bad.meta(idBad).syllables.timed, 0, 'STT lỗi mà vẫn báo đồng hồ thật');
      assert.equal(bad.meta(idBad).validation.ok, true, 'STT lỗi phải không được chặn render: ' + JSON.stringify(bad.meta(idBad).validation?.errors).slice(0, 200));
    }));
    check('vần: R.ns/R.st/R.sp có trong runtime, có trong tài liệu và được codegen dạy', async () => {
      const { codegenPrompt } = await import('../src/prompts.mjs');
      const { makeHeader } = await import('../src/timeline.mjs');
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      for (const s of ['R.ns =', 'R.st =', 'R.sp =', 'R.clock =']) assert.ok(rt.includes(s), 'runtime thiếu ' + s);
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      assert.ok(/R\.sp\(i/.test(api) && /R\.ns\(i\)/.test(api), 'runtime-api.md chưa dạy đồng hồ vần');
      assert.ok(/SS\[VO\[i\]\.s\]/.test(api), 'score cần công thức giây tuyệt đối qua VO[i].s');
      const cp = codegenPrompt({ sb: JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8')), tl, header: '' });
      assert.ok(cp.includes('R.sp/R.st'), 'prompt codegen không dạy timing từ khóa');
      const hd = makeHeader({ title: 'x', hud: 'x', font: 'Unbounded', tl });
      assert.ok(/"s":\s*\d/.test(hd), 'header VO thiếu s (chỉ số cảnh) → score không định vị được vần');
      assert.ok(tl.vo.every(v => v.syl && v.syl.length), 'mọi câu phải có đồng hồ trước khi vào codegen');
      /* cưỡng chế: model có thể viết cả video không chạm đồng hồ vần — validator phải bắt được.
         Cổng tính THEO CẢNH (≥ một nửa), không phải "≥1 lời gọi": bản build thật đầu tiên qua cổng
         cũ bằng đúng một cảnh gọi 2 lần cho nhãn hai chữ, tức là hầu như không dùng. */
      const idU = ag.create('Video 30 giây giới thiệu Claude (clock unused)', { duration: 30, language: 'vi' });
      await ag.generate(idU);
      const W = r => (((r.validation || r).warns) || []).filter(x => /R\.ns\/R\.st\/R\.sp/.test(x));
      assert.ok(W(ag.meta(idU)).length, 'code mẫu không dùng đồng hồ vần mà không bị báo: ' + JSON.stringify((ag.meta(idU).validation || {}).warns.map(w => w.slice(0, 60))));
      const pristine = fs.readFileSync(path.join(ag.dir(idU), 'body.js'), 'utf8');
      const nScenes = (pristine.match(/function s\d+\(/g) || []).length;
      assert.ok(nScenes >= 4, 'cần ≥4 cảnh để test ngưỡng một nửa: ' + nScenes);
      const useClock = async k => {
        let b = pristine;
        for (let i = 1; i <= k; i++) {
          const at = b.indexOf(`function s${i}(`); assert.ok(at > 0, 'body thiếu function s' + i);
          const ob = b.indexOf('{', at) + 1;
          b = b.slice(0, ob) + 'R.sp(0,.5);R.ns(0);R.st(0,1);' + b.slice(ob);
        }
        ag._writeProject(idU, b, 'test: dung clock o ' + k + ' canh');
        return ag.stageValidate(idU, { repairs: 0 });
      };
      const rep1 = await useClock(1);
      assert.equal(rep1.ok, true, 'validate sau khi chèn lời gọi clock: ' + JSON.stringify(rep1.errors).slice(0, 200));
      assert.ok(W(rep1).length, 'chạm đồng hồ ở 1/' + nScenes + ' cảnh mà không bị báo — cổng đang đếm tổng lời gọi thay vì theo cảnh: ' + JSON.stringify((rep1.warns || []).map(w => w.slice(0, 70))));
      const repH = await useClock(Math.ceil(nScenes / 2));
      assert.equal(repH.ok, true, 'validate khi một nửa cảnh dùng clock: ' + JSON.stringify(repH.errors).slice(0, 200));
      assert.equal(W(repH).length, 0, 'đã dùng đồng hồ vần ở một nửa cảnh mà vẫn báo: ' + JSON.stringify((repH.warns || []).map(w => w.slice(0, 70))));
    });
    check('âm thanh: SFX đi bus riêng, không bị nuốt theo giường nhạc khi có giọng', () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      assert.ok(/const sfx = ac\.createGain\(\)/.test(rt) && /sfx\.connect\(duckS\)/.test(rt), 'thiếu bus SFX riêng (sfx → duckS → master)');
      assert.ok(/duckSfx \?\? \.5/.test(rt) && /duckS\.gain\.setTargetAtTime/.test(rt), 'duckSfx không bị kéo khi có giọng');
      assert.ok(/carve\.frequency\.value = 2500/.test(rt) && /carveDb \?\? -5/.test(rt), 'nhạc không bị cắt dải 2.5 kHz khi có giọng');
      assert.ok(/K\.BUS = \{ music: mus, sfx \}/.test(rt), 'K.BUS không được phơi ra cho code tự chế');
      const seg = rt.slice(rt.indexOf('K.riser'), rt.indexOf('K.addVoice'));
      assert.ok(!/\.connect\(mus\)/.test(seg) && (seg.match(/, sfx[),]/g) || []).length >= 6, 'preset SFX vẫn đổ về bus nhạc');
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      assert.ok(/K\.BUS\.sfx/.test(api) && /Giường nhạc/.test(api), 'runtime-api chưa dạy hai bus');
    });
    check('âm thanh: mật độ SFX được dạy trong prompt, cues.json sinh từ vòng kiểm tra', async () => {
      const { codegenPrompt } = await import('../src/prompts.mjs');
      const t = codegenPrompt({ sb: JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8')), tl, header: '' });
      assert.ok(/tối đa 3 SFX nổi/.test(t), 'prompt codegen không dạy mật độ SFX mỗi phách');
      const idA = ag.create('Video 30 giây giới thiệu Claude (audio gates)', { duration: 30, language: 'vi' });
      await ag.generate(idA);
      const rep0 = ag.meta(idA).validation;
      assert.ok(!((rep0.warns || []).some(w => /SFX nổi|không có sự kiện nào từ|không có cue SFX/.test(w))), 'project mẫu sạch đã bị cổng âm thanh báo giả: ' + JSON.stringify((rep0.warns || []).map(w => w.slice(0, 70))));
      const cf = path.join(ag.dir(idA), 'cues.json');
      assert.ok(fs.existsSync(cf), 'validate không ghi cues.json');
      const cj = JSON.parse(fs.readFileSync(cf, 'utf8'));
      assert.ok(cj.cues.length > 10, 'cues quá mỏng: ' + cj.cues.length);
      assert.ok(cj.cues.some(c => c.b === 'sfx') && cj.cues.some(c => c.b === 'music'), 'cue sheet phải có cả hai bus: ' + JSON.stringify(cj.cues.slice(0, 3)));
      assert.ok(cj.cues.every(c => Number.isFinite(c.t) && typeof c.k === 'string'), 'cue thiếu t/k hợp lệ');
      const body0 = fs.readFileSync(path.join(ag.dir(idA), 'body.js'), 'utf8');
      const atScore = body0.indexOf('function score'); assert.ok(atScore > 0, 'body thiếu function score');
      const brace = body0.indexOf('{', atScore) + 1;
      ag._writeProject(idA, body0.slice(0, brace) + 'for(let i=0;i<5;i++)K.boom(K.dur*.4+i*.03,.5);' + body0.slice(brace), 'test: dense sfx');
      const repD = await ag.stageValidate(idA, { repairs: 0 });
      assert.equal(repD.ok, true, 'validate khi chèn 5 boom: ' + JSON.stringify(repD.errors).slice(0, 200));
      assert.ok((repD.warns || []).some(w => /SFX nổi/.test(w)), '5 SFX nổi dồn một phách mà không bị báo: ' + JSON.stringify((repD.warns || []).map(w => w.slice(0, 70))));
      /* BÙM Ở MỞ MỖI CẢNH (user báo 11/10, "bỏ tiếng bùm ở mở đầu scene"): build thật đo 182836 = 6/6 ranh
         giới có boom, 134556 = 5/5, 172118 = 5/5 — vì công thức bundle cũ NHẤT boom ở mọi SS[k]. Một cú trầm
         ngay lúc mở mọi cảnh là máy đếm nhịp, không phải điểm nhấn. Hai chiều: code mẫu PHẢI im (nó là nguồn
         mock + thứ model bắt chước), còn bản chép boom vào ranh giới PHẢI bị gọi tên. */
      const { qualityLawHits: qlh } = await import('../src/agent.mjs');
      assert.ok(!(repD.warns || []).some(w => /Tiếng bùm/.test(w)), 'code mẫu vẫn đặt boom ở ranh giới cảnh — đúng cái tiếng user báo: ' + JSON.stringify((repD.warns || []).filter(w => /Tiếng bùm/.test(w)).map(w => w.slice(0, 80))));
      ag._writeProject(idA, body0.slice(0, brace) + 'SS.slice(1).forEach(b=>K.boom(b,.8,.35));' + body0.slice(brace), 'test: bum moi mo canh');
      const repB = await ag.stageValidate(idA, { repairs: 0 });
      const wB = (repB.warns || []).filter(w => /Tiếng bùm/.test(w));
      assert.ok(wB.length, 'boom rơi vào mọi ranh giới cảnh mà cổng im: ' + JSON.stringify((repB.warns || []).map(w => w.slice(0, 60))));
      assert.ok(/\d\/\d ranh giới/.test(wB[0]) && /\ds\b/.test(wB[0]), 'warn phải nêu tỉ lệ ranh giới + các giây cụ thể để vòng sửa biết xoá chỗ nào: ' + wB[0].slice(0, 120));
      assert.ok(qlh(wB).length, 'warn "Tiếng bùm" không khớp QUALITY_LAW → không lượt tự sửa nào chạy theo nó');
      ag._writeProject(idA, 'const SCENES=[{dur:PROJECT.dur,draw:(t)=>{bg("#101820");txt("A",W/2,H/2,U*9,SAND,1)}}];\nfunction score(K){for(let i=0;i<6;i++)K.kick(i*.4,1);}', 'test: ket lang');
      const repT = await ag.stageValidate(idA, { repairs: 0 });
      assert.ok((repT.warns || []).some(w => /không có sự kiện nào từ/.test(w)), 'kết video lặng hoàn toàn mà không bị báo: ' + JSON.stringify((repT.warns || []).map(w => w.slice(0, 70))));
      assert.ok((repT.warns || []).some(w => /không có cue SFX/.test(w)), 'cả video chỉ có giường nhạc mà không bị báo: ' + JSON.stringify((repT.warns || []).map(w => w.slice(0, 70))));
    });
    check('phong cách: style_id là nhãn đóng, visual_direction + intensity chảy tới codegen', async () => {
      const { STYLES, styleIds, styleLibraryBlock, intensityFor } = await import('../src/styles.mjs');
      const { normalizeStoryboard } = await import('../src/agent.mjs');
      const opt = { fonts: ['Unbounded'], language: 'vi' };
      assert.equal(STYLES.length, 12, 'thư viện phải đủ 12 ngôn ngữ thiết kế');
      assert.equal(new Set(styleIds()).size, 12, 'style_id trùng nhau');
      for (const s of STYLES) { assert.ok(s.shape && s.motion && s.transition && s.avoid, 'style ' + s.id + ' thiếu mô tả'); assert.ok(['full', 'partial'].includes(s.canvas), s.id + ' thiếu cột khả thi Canvas2D'); }
      const rawSc = (beat, intensity) => ({
        scenes: [{ name: 'a', beat, lines: [{ text: 'một hai ba' }], ...(intensity === undefined ? {} : { intensity }) }, { name: 'b', beat: 'payoff', lines: [{ text: 'x y' }] }],
        palette: {}, design_system: 'd', motif: 'm',
      });
      assert.equal(normalizeStoryboard({ ...rawSc('reveal'), style_id: 'blueprint' }, opt).style_id, 'blueprint', 'nhãn thật phải được nhận');
      assert.equal(normalizeStoryboard({ ...rawSc('reveal'), style_id: 'phong_cach_bia' }, opt).style_id, null, 'nhãn bịa phải bị bác');
      assert.equal(normalizeStoryboard(rawSc('reveal'), opt).style_id, null, 'thiếu style_id phải để null, không đoán bừa');
      const nDef = normalizeStoryboard(rawSc('reveal'), opt);
      assert.equal(nDef.scenes[0].intensity, .8, 'reveal phải mặc định .8 theo BEAT_INTENSITY');
      assert.equal(nDef.scenes[1].intensity, .9, 'payoff mặc định .9');
      assert.equal(normalizeStoryboard(rawSc('hook', .25), opt).scenes[0].intensity, .25, 'model ghi đè intensity phải được giữ');
      assert.equal(normalizeStoryboard(rawSc('hook', 7), opt).scenes[0].intensity, 1, 'intensity phải kẹp 0..1');
      assert.equal(intensityFor('khong_ro', undefined), .5, 'beat lạ phải về .5');
      const nCam = normalizeStoryboard({ ...rawSc('reveal'), scenes: [{ name: 'a', beat: 'reveal', lines: [{ text: 'x' }], camera: 'push-in ' + 'd'.repeat(200) }, { name: 'b', beat: 'payoff', lines: [{ text: 'y' }] }] }, opt);
      assert.equal(nCam.scenes[0].camera.length, 140, 'camera phải cắt về 140 ký tự, đo: ' + nCam.scenes[0].camera.length);
      assert.equal(nCam.scenes[1].camera, '', 'cảnh không khai camera phải về chuỗi rỗng (không bịa động cơ)');
      const nvd = normalizeStoryboard({ ...rawSc('reveal'), style_id: 'paper_collage' }, opt);
      assert.ok(/giấy/.test(nvd.visual_direction.shape_language), 'visual_direction không lấy mặc định từ style: ' + nvd.visual_direction.shape_language);
      const { storyboardPrompt, codegenPrompt } = await import('../src/prompts.mjs');
      const sp = storyboardPrompt({ brief: 'Video 30 giây giới thiệu Claude', duration: 30, fonts: ['Unbounded'] });
      for (const sid of styleIds()) assert.ok(sp.includes(sid), 'prompt kịch bản không liệt kê ' + sid);
      assert.ok(/Thư viện phong cách/.test(sp) && /CƯỜNG ĐỘ/.test(sp), 'prompt kịch bản thiếu thư viện style hoặc cường độ');
      assert.ok(!/phong_cach_bia/.test(styleLibraryBlock()), 'thư viện tự bịa nhãn ngoài bảng');
      const sb = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8'));
      assert.ok(styleIds().includes(sb.style_id), 'project mock không mang style_id thật: ' + sb.style_id);
      assert.ok(sb.scenes.every(s => Number.isFinite(s.intensity)), 'cảnh thiếu intensity: ' + JSON.stringify(sb.scenes.map(s => s.intensity)));
      const cg = codegenPrompt({ sb, tl, header: '' });
      assert.ok(cg.includes(sb.style_id), 'codegen prompt không truyền style_id đã chọn');
      assert.ok(/CƯỜNG ĐỘ/.test(cg) && /NGÂN SÁCH NHẤN/.test(cg), 'codegen prompt thiếu cường độ hoặc ngân sách nhấn');
      assert.ok(cg.includes('CUE-CAM-DONG-1'), 'động cơ camera của kịch bản không chảy tới codegen');
      assert.ok(sp.includes('camera locked mặc định') && !sp.includes('ÍT NHẤT MỘT NỬA SỐ CẢNH và KHÔNG QUÁ BA PHẦN TƯ'), 'v2 phải bỏ quota camera');
      assert.ok(cg.includes('CUE-CAM-GIA-1'), 'danh sách "cấm" của visual_direction không tới codegen');
    });
    check('nhịp hình: R.pulse/R.nextBeat có trong runtime + được dạy, cổng ĐỘ PHỦ đã bỏ thật', () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      for (const s of ['R.pulse =', 'R.downPulse =', 'R.beatPhase =', 'R.barPhase =', 'R.nextBeat =', 'R.now = T']) assert.ok(rt.includes(s), 'runtime thiếu ' + s);
      assert.ok(!/chạm nhịp hình/.test(rt), 'cổng đo độ phủ pulse còn sót trong validator — chính nó sinh beat-spam');
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      const craft = fs.readFileSync(path.join('src', 'prompts', 'codegen-craft.md'), 'utf8');
      assert.ok(/R\.nextBeat\(t/.test(api) && /R\.pulse\(k=4\)/.test(api), 'runtime-api chưa dạy nhịp hình');
      assert.ok(/không\*\* đo độ phủ/.test(api), 'runtime-api vẫn dạy cổng độ phủ pulse');
      assert.ok(craft.includes('M.land') && craft.includes('Anticipation') && craft.includes('KẾT THÚC chính xác'), 'v2 phải dạy chuyển động kết đúng beat');
      for (const s of ['Không ép một pulse', 'Choreography', 'Camera locked']) assert.ok(craft.includes(s), 'codegen-craft thiếu luật: ' + s);
    });
    check('energy: envelope RMS thuần Node — đỉnh đúng câu có lời, ba đường lỗi phải trả null', async () => {
      const { energyEnvelope } = await import('../src/energy.mjs');
      const { encodeWav } = await import('../src/wav.mjs');
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-energy-')), sr = 8000;
      const tone = (amp, secs) => { const n = Math.round(secs * sr), a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = amp * Math.sin(2 * Math.PI * 220 * i / sr); return encodeWav(a, sr); };
      fs.writeFileSync(path.join(d, 'a.wav'), tone(.5, 1));
      fs.writeFileSync(path.join(d, 'b.wav'), tone(0, 1));
      const e = energyEnvelope([{ t: .5, d: 1, file: 'a.wav' }, { t: 3, d: 1, file: 'b.wav' }], d, { dur: 4 });
      assert.ok(e && e.files === 2 && e.n > 80 && e.n < 88, 'lưới/số file đọc được sai: ' + JSON.stringify(e && { step: e.step, files: e.files, n: e.n }));
      const pk = e.v.indexOf(Math.max(...e.v)) * e.step;
      assert.ok(pk >= .4 && pk <= 1.6, 'đỉnh envelope rơi ngoài câu có tiếng: ' + pk.toFixed(2) + ' s');
      const quiet = e.v.slice(Math.round(3.1 / e.step), Math.round(3.9 / e.step));
      assert.ok(Math.max(...quiet) < .05, 'khoảng lặng giữa hai câu không gần 0 (max ' + Math.max(...quiet).toFixed(3) + ') — đây là RMS của mix chứ không phải giọng');
      assert.ok(e.v.every((x, i) => i === 0 || Math.abs(x - e.v[i - 1]) < .5), 'envelope nhảy cục giữa hai ô 50 ms → nhân vào scale sẽ giật: ' + e.v.slice(18, 24));
      assert.equal(energyEnvelope([], d), null, 'không có câu nào phải trả null để pipeline bỏ qua lớp thở chứ không dựng envelope rỗng');
      assert.equal(energyEnvelope([{ t: 0, d: 1, file: 'khong-co.wav' }], d), null, 'WAV thiếu trên đĩa mà vẫn trả envelope');
      assert.equal(energyEnvelope([{ t: 0, d: 1, file: 'b.wav' }], d), null, 'WAV toàn số 0 → ref = 0, phải trả null chứ không chia ra NaN');
      /* Chữ ký + luật phải sống ở đúng ba chỗ: runtime, danh sách QUALITY_LAW (không có là warn chỉ để đọc),
         và hai tài liệu model thật nạp. thiếu một trong ba là tính năng chưa tới được model. */
      const rtE = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      const { QUALITY_LAW } = await import('../src/agent.mjs');
      assert.ok(/R\.energy =/.test(rtE) && /R\.voiced =/.test(rtE) && /energy\.json/.test(rtE), 'runtime thiếu R.energy/R.voiced hoặc không nạp energy.json');
      assert.ok(QUALITY_LAW.includes('KHÔNG gọi R.energy'), 'luật R.energy không ở trong QUALITY_LAW → không lượt tự sửa nào chạy theo nó');
      const apiE = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8'), craftE = fs.readFileSync(path.join('src', 'prompts', 'codegen-craft.md'), 'utf8');
      assert.ok(/R\.energy\(t\)/.test(apiE) && /R\.voiced\(t\)/.test(apiE), 'runtime-api chưa dạy R.energy/R.voiced');
      assert.ok(craftE.includes('Không bóp chữ theo energy'), 'v2 không được ép nhún theo giọng');
    });
    check('llm: gom reasoning + finish_reason, loi rong noi ly do', async () => {
      /* mini SSE server riêng — không đụng mock step-scripted của các check khác.
         Lệch plan (đo thật): rs.end() sau [DONE] — không đóng thì reader chờ tới idle timeout;
         idleTimeoutMs phải nằm trong router vì chat() đọc cfg.router.idleTimeoutMs. */
      const http = await import('node:http');
      const srv = http.createServer((rq, rs) => {
        rs.writeHead(200, { 'content-type': 'text/event-stream' });
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning: 'Nghi ' }, finish_reason: null }] })}\n\n`);
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning: 'mot chut.' }, finish_reason: null }] })}\n\n`);
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Xin chao' }, finish_reason: null }] })}\n\n`);
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { completion_tokens: 9 } })}\n\n`);
        rs.write('data: [DONE]\n\n');
        rs.end();
      });
      await new Promise(r => srv.listen(0, '127.0.0.1', r));
      const { chat } = await import('../src/llm.mjs');
      const port = srv.address().port, seen = [];
      const cfg2 = { router: { url: `http://127.0.0.1:${port}`, key: 'x', model: 'm', maxTokens: 100, temperature: .7, idleTimeoutMs: 5000 } };
      const r = await chat(cfg2, { messages: [{ role: 'user', content: 'hi' }], stream: true, retries: 0, onReasoning: d => seen.push(d) });
      assert.equal(r.text, 'Xin chao', 'content phải gom như cũ');
      assert.equal(r.reasoning.chars, 14, 'reasoning chars = tổng delta.reasoning'); /* 'Nghi ' 5 + 'mot chut.' 9 = 14, plan ghi 13 không khớp chính chuỗi plan dựng */
      assert.equal(seen.join(''), 'Nghi mot chut.', 'onReasoning nhận từng delta theo đúng thứ tự');
      assert.equal(r.finish, 'stop', 'finish_reason phải được trả ra');
      /* lượt rỗng: chỉ reasoning, finish=length → lỗi phải nói reasoning/finish */
      const srv2 = http.createServer((rq, rs) => {
        rs.writeHead(200, { 'content-type': 'text/event-stream' });
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning: 'aaaa' }, finish_reason: null }] })}\n\n`);
        rs.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }], usage: { completion_tokens: 4, completion_tokens_details: { reasoning_tokens: 4 } } })}\n\n`);
        rs.write('data: [DONE]\n\n');
        rs.end();
      });
      await new Promise(r2 => srv2.listen(0, '127.0.0.1', r2));
      let msg = ''; try { await chat({ router: { url: `http://127.0.0.1:${srv2.address().port}`, key: 'x', model: 'm', maxTokens: 100, temperature: .7, idleTimeoutMs: 5000 } }, { messages: [{ role: 'user', content: 'hi' }], stream: true, retries: 0 }); }
      catch (e) { msg = e.message; }
      assert.ok(/nội dung rỗng/.test(msg) && /length/.test(msg) && /4 ký tự/.test(msg), 'thông báo rỗng phải nêu reasoning + finish_reason: ' + msg);
      srv.close(); srv2.close();
    });
    check('trọng lượng: camera + ngân sách nhấn + khoảng thở + flash + nối tiếng chạy hai chiều', async () => {
      const idB = ag.create('Video 30 giây giới thiệu Claude (trong luong)', { duration: 30, language: 'vi' });
      await ag.generate(idB);
      const W = r => ((r && r.validation) || r || {}).warns || [];
      const has = (ws, re) => ws.some(x => re.test(x));
      const brief = ws => JSON.stringify(ws.map(x => x.slice(0, 46)));
      /* Nối cổng ↔ bộ sửa: mọi warn luật phải được QUALITY_LAW nhận ra, nếu không nó chỉ là log mà không ai sửa. */
      const { qualityLawHits } = await import('../src/agent.mjs');
      const LAW = ws => { assert.ok(qualityLawHits(ws).length, 'warn không khớp QUALITY_LAW → lượt tự sửa luật không chạy: ' + brief(ws)); return ws; };
      /* Bản sửa LUẬT: đường pipeline PHẢI tự hỏi lại đúng một lượt khi code phạm cổng đã đo (đường agent thì
         orchestrator nhận lệnh qua kết quả check_project — assert ở check ai-tools). */
      const pl = new Agent({ ...cfg, mode: 'pipeline', projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-law-')), cacheDir: path.join(os.tmpdir(), 'motion-agent-law-cache-' + Math.random()) }, { log: () => {} });
      const idL = pl.create('Video 30 giây giới thiệu Claude (law round)', { duration: 30, language: 'vi' });
      await pl.generate(idL);
      const ml = pl.meta(idL).qualityLaw;
      assert.ok(ml && ml.fired >= 1, 'đường pipeline không tự sửa theo luật chất lượng (warn chỉ là log): ' + JSON.stringify(ml));
      assert.equal(pl.meta(idL).validation.ok, true, 'lượt sửa luật làm project hỏng mà không hoàn tác: ' + JSON.stringify(pl.meta(idL).validation.errors).slice(0, 200));
      /* Lượt sửa luật PHẢI thấy được code. Gọi với messages rỗng (resumed-run, hoặc mọi caller ngoài pipeline)
         thì harness phải nạp project.js vào hội thoại — đo thật trên build 150604: model bị hỏi sửa code mà
         chỉ thấy mỗi cảnh báo thì trả {"patches":[]}, luật cưỡng chế thành vô hiệu. */
      await pl.stageValidate(idL, { lawRound: true });
      const dumpDir = path.join(pl.dir(idL), 'llm');
      const dump = fs.readdirSync(dumpDir).filter(f => /-repair\.json$/.test(f)).sort().pop();
      const jj = JSON.parse(fs.readFileSync(path.join(dumpDir, dump), 'utf8'));
      assert.ok((jj.messages || []).some(m => /function s\d/.test(String(m.content))), 'lượt sửa luật gọi model mà không kèm code: ' + (jj.messages || []).map(m => m.role + ':' + String(m.content).length).join(', '));
      const w0 = W(ag.meta(idB));
      assert.ok(has(LAW(w0), /Camera điện ảnh có sẵn/), 'project mẫu không có camera mà không bị báo: ' + brief(w0));
      assert.ok(has(w0, /Cú đập chỉ nghe, không thấy/), 'mẫu có cue đập giữa cảnh mà không khai hit nào mà không bị báo: ' + brief(w0));
      /* Đếm ĐÚNG loại cue: build thật 150604 đo ra 29 "cue đập" ảo dương (crash/stab/glitch là lớp dệt của
         bundle chuyển cảnh) trong khi boom/punch/drop giữa cảnh chỉ có 3 và cả 3 đều đã có hit. */
      const nLink = +((w0.find(x => /Cú đập chỉ nghe/.test(x)) || '').match(/\d+/) || [0])[0];
      assert.ok(nLink > 0 && nLink <= 12, 'cổng nối hình–tiếng đếm cả cue dệt/ranh giới: ' + nLink + ' cue (phải ≤12; 29 là số ảo dương đã bắt trên video thật)');
      assert.ok(!has(w0, /chạm nhịp hình/), 'cổng độ phủ pulse vẫn bắn warn: ' + brief(w0));
      const pristine = fs.readFileSync(path.join(ag.dir(idB), 'body.js'), 'utf8');
      const nS = (pristine.match(/function s\d+\(/g) || []).length;
      assert.ok(nS >= 4, 'cần ≥4 cảnh để test ngưỡng một nửa: ' + nS);
      /* Dạng trần (không `R.`): cảnh 4 của code mẫu khai `const R = S*.17` làm bán kính — trong hàm đó
         cái tên R là số, nên `R.cam(...)` nổ TDZ. Đúng cái bẫy tài liệu phải dạy né (xem runtime-api). */
      const CAM = 'cam(t,[{t:0,zoom:1}],()=>{});';
      const hit = (lv, at) => 'cam(t,[{t:0,zoom:1}],()=>{},{hits:[' + at.map(a => '[' + a + ',' + lv + ']').join(',') + ']});';
      const inject = async (mk, tag) => {
        let b = pristine;
        for (let i = 1; i <= nS; i++) {
          const ins = mk(i); if (!ins) continue;
          const at = b.indexOf('function s' + i + '('); assert.ok(at > 0, 'body thiếu function s' + i);
          const ob = b.indexOf('{', at) + 1; b = b.slice(0, ob) + ins + b.slice(ob);
        }
        ag._writeProject(idB, b, 'test: trong luong ' + tag);
        const rep = await ag.stageValidate(idB, { repairs: 0 });
        assert.equal(rep.ok, true, tag + ': validate lỗi ' + JSON.stringify(rep.errors).slice(0, 200));
        return W(rep);
      };
      /* Bản chèn ở ĐẦU cảnh không dùng được cho máy đo điểm ảnh: nền của cảnh vẽ sau sẽ lấp kín nhãn,
         vết mực rỗng → cổng "đè nhau" chết lâm sàng mà test vẫn xanh. Duyệt ngược để chỉ số indexOf
         còn đúng sau mỗi lần cắt dán; đếm ngoặc để tìm đúng dấu } đóng hàm cảnh. */
      const injectEnd = async (mk, tag) => {
        let b = pristine;
        for (let i = nS; i >= 1; i--) {
          const ins = mk(i); if (!ins) continue;
          const at = b.indexOf('function s' + i + '('); assert.ok(at > 0, 'body thiếu function s' + i);
          let d = 0, end = -1;
          for (let p = b.indexOf('{', at); p < b.length; p++) { if (b[p] === '{') d++; else if (b[p] === '}' && !--d) { end = p; break; } }
          assert.ok(end > 0, 'không đóng được function s' + i + ' — đếm ngoặc hỏng');
          b = b.slice(0, end) + ins + b.slice(end);
        }
        ag._writeProject(idB, b, 'test: cuoi canh ' + tag);
        const rep = await ag.stageValidate(idB, { repairs: 0 });
        assert.equal(rep.ok, true, tag + ': validate lỗi ' + JSON.stringify(rep.errors).slice(0, 200));
        return W(rep);
      };
      const half = Math.ceil(nS / 2);
      const c1 = await inject(i => (i === 1 ? CAM : ''), 'cam 1 canh');
      assert.ok(has(LAW(c1), /Camera điện ảnh có sẵn/), 'chỉ 1/' + nS + ' cảnh có cam mà không bị báo');
      assert.ok(!has(await inject(i => (i <= half ? CAM : ''), 'cam mot nua canh'), /Camera điện ảnh có sẵn/), 'đã ' + half + '/' + nS + ' cảnh có cam mà vẫn báo camera');
      const rB = await inject(i => (i === 1 ? hit(5, [1, 2, 3]) : ''), 'ba cu level 5');
      assert.ok(has(LAW(rB), /Ngân sách nhấn: 3 cú level 5/), 'vượt trần level 5 mà không bị báo: ' + brief(rB));
      assert.ok(has(rB, /Nối hình–tiếng/), 'khai hit nhưng không khớp cue đập nào mà không bị báo');
      assert.ok(!has(rB, /Cú đập chỉ nghe, không thấy/), 'cổng "chỉ nghe" phải nhường cổng "nối hình–tiếng" khi đã có hit');
      const rTh = await inject(() => hit(4, [1.2]), 'moi canh deu dap');
      assert.ok(has(LAW(rTh), /không cảnh nào để thở/), 'cả ' + nS + ' cảnh đều cú đập level 4 mà không bị báo');
      const rF = await inject(i => (i === 1 ? hit(4, [1, 1.1, 1.2, 1.3]) : ''), 'bon flash trong 1 giay');
      assert.ok(has(LAW(rF), /An toàn nhạy sáng/), '4 cú flash trong cùng 1 giây mà không bị báo');
      const rK = await inject(i => (i === 2 ? hit(5, [1]) : ''), 'level 5 sai canh');
      assert.ok(has(LAW(rK), /Thứ bậc: cú level 5 đặt ở cảnh 2/), 'cú level 5 ở cảnh intensity .4 mà không bị báo');
      /* DIP (đợt 3): cú level ≥4 mà nền không nhường chỗ thì cả tiếng lẫn hình đều bết. Cổng đọc dip cue
         trong cùng cue sheet. Hai chiều: thiếu dip phải bắn; có dip phải im — chiều im bắt buộc phải vá
         thêm score() vì code mẫu chưa từng có dip nào. */
      assert.ok(has(rK, /Cú đập lớn không có dip/), 'cú level 5 không có dip mà cổng im lặng: ' + brief(rK));
      let bD = pristine;
      { const at = bD.indexOf('function s1('), ob = bD.indexOf('{', at) + 1; bD = bD.slice(0, ob) + hit(5, [1]) + bD.slice(ob); }
      bD = bD.replace(/function score\s*\(\s*K\s*\)\s*\{/, m => m + 'K.dip(.92);');
      assert.ok(bD !== pristine && /K\.dip\(/.test(bD), 'không vá được score() để test chiều sạch của cổng dip');
      ag._writeProject(idB, bD, 'test: dip co');
      const repD = await ag.stageValidate(idB, { repairs: 0 });
      assert.equal(repD.ok, true, 'project có dip bị lỗi: ' + JSON.stringify(repD.errors).slice(0, 160));
      assert.ok(!has(W(repD), /Cú đập lớn không có dip/), 'đã có dip phía trước mà vẫn báo — dương giả: ' + brief(W(repD)));
      const cqD = JSON.parse(fs.readFileSync(path.join(ag.dir(idB), 'cues.json'), 'utf8')).cues || [];
      assert.ok(cqD.some(c => c.k === 'dip'), 'dip không được ghi vào cue sheet → cổng không có gì để đo');
      /* HỞ NỀN (báo cáo thiết kế 182836 mục 3 — dải đen mép cảnh 1/3/5/6/7, đổi bên theo hướng camera).
         Hai chiều: chiều SẠCH chứng minh cam() tự overscan + kẹp pan vá được lỗi thật (nền vẽ NGAY TRONG
         camera ở pan ±14U + xoay ±7° vẫn kín khung — bản cũ lộ hàng trăm px); chiều BẮT chứng minh máy đo
         không mù (một dải trong suốt 12% khung phải bị gọi tên kèm mép + số px). */
      const KEYS_EXT = '[{t:0,x:-14,y:-12,zoom:1,rot:7},{t:3,x:14,y:12,zoom:1,rot:-7}]';
      const bCover = pristine.replace(/function s1\(t\)\{\s*\n\s*bg\(INK\);/, 'function s1(t){\n  cam(t,' + KEYS_EXT + ',()=>{bg(INK);});');
      assert.notEqual(bCover, pristine, 'không vá được cam() quanh nền cảnh 1 — phép thử overscan mất nghĩa');
      ag._writeProject(idB, bCover, 'test: nen trong camera cuc bien');
      const repC = await ag.stageValidate(idB, { repairs: 0 });
      assert.equal(repC.ok, true, 'project camera cực biên lỗi: ' + JSON.stringify(repC.errors).slice(0, 160));
      assert.ok(!has(W(repC), /HỞ NỀN/), 'nền trong cam() ở pan ±14U + xoay 7° vẫn bị báo hở — hoặc fix overscan hỏng, hoặc cổng dương giả: ' + brief(W(repC).filter(x => /HỞ NỀN/.test(x))));
      /* Hở nền còn một nguồn thứ hai mà cam() không với tới: code cảnh tự viết translate/scale rồi VẼ XONG
         mới restore — mọi thứ vẽ sau đó nằm ngoài khung. Build thật của chính runtime cũng phải qua cổng
         này, nên chèn một cảnh dịch hẳn nội dung ra ngoài rồi đòi máy đo gọi tên. */
      {
        const bOff = pristine.replace('function s1(t){', 'function s1(t){\n  ctx.save();ctx.translate(W*.6,H*.6);ctx.scale(.25,.25);');
        const at = bOff.indexOf('cap(t+SS[0]);');
        const bOff2 = at > 0 ? bOff.slice(0, at) + 'ctx.restore();' + bOff.slice(at) : bOff;
        ag._writeProject(idB, bOff2, 'test: ca canh bi keo ra goc');
        const wO = (W(await ag.stageValidate(idB, { repairs: 0 })).filter(x => /HỞ NỀN/.test(x)));
        assert.ok(wO.some(x => /mép TRÁI/.test(x)) && wO.some(x => /mép PHẢI/.test(x)),
          'cả cảnh bị kéo vào góc mà cổng im — chỉ cam() mới được đo: ' + brief(wO));
      }
      /* Dải cắt đặt vào CẢNH CUỐI, không phải cảnh 1: T truyền vào máy đo là giờ tuyệt đối trong khi
         dur là độ dài cục bộ, nên bản so trực tiếp hai số đó bỏ qua mọi cảnh sau cảnh 1 — đúng chỗ báo
         cáo 182836 kêu (cảnh 5–7). Cảnh phải được gọi tên trong warn thì mới chứng minh vòng quét chạy. */
      const bHole = pristine.replace('cap(t+SS[' + (nS - 1) + ']);', 'cap(t+SS[' + (nS - 1) + ']);ctx.clearRect(0,0,W*.12,H);');
      assert.notEqual(bHole, pristine, 'không chèn được dải trong suốt — phép thử dương tính mất nghĩa');
      ag._writeProject(idB, bHole, 'test: nen bi cut mot dai');
      const wH = (W(await ag.stageValidate(idB, { repairs: 0 })).filter(x => /HỞ NỀN/.test(x)));
      assert.ok(wH.length && /mép TRÁI/.test(wH[0]) && /(\d+) px tính từ cạnh/.test(wH[0]), 'dải trong suốt 12% khung mà cổng im — máy đo đang mù: ' + brief(wH));
      assert.ok(wH.every(x => x.startsWith('Cảnh ' + nS + ':')), 'máy đo chỉ quét tới cảnh khác ngoài cảnh 1 (T tuyệt đối đổi với dur cục bộ): ' + brief(wH));
      /* Mỗi mép đúng một dòng: các khóa phụ (|t, |bg, |c) nằm trong cùng Map, lọc sai là một mép nổ ba warn. */
      const sides = wH.map(x => /mép (\S+)/.exec(x)[1]);
      assert.equal(new Set(sides).size, sides.length, 'một mép nổ nhiều cảnh báo (khóa phụ của Map lẫn vào danh sách emit): ' + brief(wH));
      /* Dải thử nghiệm rộng 12% của 960 = 115 px, nhưng phép đo chỉ sâu tới 48 px (chặn chi phí đọc
         pixel) — con số phải nằm trong khoảng đó, không phải một giá trị tuỳ hứng. */
      const depH = +(/mép TRÁI — (\d+) px/.exec(wH[0])[1]);
      assert.ok(depH >= 40 && depH <= 48, 'đo độ sâu hở nền vô lý (' + depH + ', dải thật 115 px, trần đo 48): ' + wH[0]);
      assert.ok(qualityLawHits(wH).length, 'warn hở nền không khớp QUALITY_LAW → không lượt tự sửa nào chạy theo nó');
      /* Không gian + khoá giọng (đợt 3): hai thứ này chỉ chạy ở đường audio THẬT (dry không dựng
         StereoPanner/Convolver), nên để lộ ra đường đó là selftest --render bắt được. Ở đây chỉ cần
         đảm bảo chữ ký API có trong tài liệu và code mẫu dùng chúng.
         PAN bị bỏ khỏi tài liệu (đo 13/10): 50 project có code, 1.061 lời gọi preset âm thanh,
         KHÔNG project nào truyền đối số pan — dạy một tham số mà model chưa bao giờ dùng là chữ
         thuê trong prompt. Runtime vẫn nhận pan (cuối chữ ký K.osc/K.nz/mọi preset) cho ai cần. */
      const rtApi = fs.readFileSync('src/prompts/runtime-api.md', 'utf8'), exSrc = fs.readFileSync('examples/claude_intro_project.js', 'utf8');
      for (const sig of ['K.dip(', 'K.space(', 'K.setKey(', 'K.qt(']) assert.ok(rtApi.includes(sig), 'runtime-api thiếu chữ ký ' + sig);
      assert.ok(!/Tham số `pan`/.test(rtApi), 'runtime-api còn dạy pan dù 0/50 build chưa từng truyền đối số này');
      assert.ok(/space\(\.18\)/.test(exSrc) && /dip\(b-\.12\)/.test(exSrc), 'code mẫu không dùng dip/space — model không có ví dụ nào để bắt chước');
      /* whoosh NHẸ hơn (user báo chói trên 182836): cả preset lẫn công thức dạy phải đổi theo, không chỉ một chỗ */
      const rtSrc = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8'), whoLine = (rtSrc.match(/K\.whoosh = [^\n]*/) || [''])[0];
      assert.ok(/dur = \.45, vol = \.16/.test(whoLine) && /2200/.test(whoLine) && !/3800/.test(whoLine), 'preset whoosh chưa về bản mềm (trần quét 2200 Hz, vol .16): ' + whoLine.slice(0, 90));
      assert.ok(rtApi.includes('Không bundle whoosh/crash mỗi ranh giới') && /whoosh\(b-\.5,\.5,\.16\)/.test(exSrc), 'v2 không ép bundle; sample cũ vẫn giữ SFX mềm');
      /* Bundle không còn boom ở ranh giới — cả ba nơi dạy phải đổi cùng lúc, thiếu một là model chép lại tiếng bùm */
      const pmSrc = fs.readFileSync('src/prompts.mjs', 'utf8');
      for (const [where, txt] of [['runtime-api', rtApi], ['code mẫu', exSrc], ['prompts.mjs', pmSrc]]) {
        assert.ok(!/boom\(b,\s*\.8/.test(txt), where + ' vẫn dạy boom ở ranh giới cảnh (boom(b,.8,…)): ' + (txt.match(/.{0,60}boom\(b,\s*\.8.{0,40}/) || [''])[0]);
      }
      assert.ok(/Tiếng bùm ở mọi mở cảnh/.test(pmSrc) && /Tiếng bùm ở mọi mở cảnh/.test(rtApi), 'chỗ dạy không nêu cổng "Tiếng bùm ở mọi mở cảnh" — model không biết mình đang bị đo');
      assert.ok(/HẸP|kẹp về 1|kẹp trong phần thừa/.test(rtApi) && /overscan/.test(rtApi), 'runtime-api chưa dạy cam() tự overscan + kẹp pan — model sẽ chữa cháy bằng transform tự viết (chính là nguồn lỗi hở nền)');
      /* ĐỢT 4 — hình thở theo GIỌNG ĐỌC. energy.json dựng từ chính WAV lời bình (pure Node, không ffmpeg),
         validator đếm số lời gọi R.energy và đo tương quan chuyển động↔envelope. Envelope phải LÀM được
         cái nó hứa: cao lúc có lời, thấp lúc lặng — nếu không thì mọi hệ số nhân nó đều vô nghĩa. */
      const enP = path.join(ag.dir(idB), 'energy.json');
      assert.ok(fs.existsSync(enP), 'build_timeline không dựng energy.json từ WAV giọng đọc → R.energy luôn trả 0, lớp thở coi như chưa ship');
      const enJ = JSON.parse(fs.readFileSync(enP, 'utf8')), tlB = JSON.parse(fs.readFileSync(path.join(ag.dir(idB), 'timeline.json'), 'utf8'));
      assert.ok(enJ.step === .05 && enJ.n > 100 && enJ.files >= 10, 'envelope sai lưới/số câu: ' + JSON.stringify({ step: enJ.step, n: enJ.n, files: enJ.files, vo: tlB.vo.length }));
      assert.ok(enJ.v.every(x => x >= 0 && x <= 1) && Math.max(...enJ.v) > .7, 'envelope chưa chuẩn hoá về 0..1 quanh đỉnh (đỉnh thật đo được .87 — lưới làm mượt 3 điểm caps đỉnh dưới 1): ' + Math.max(...enJ.v));
      const av = a => a.reduce((x, y) => x + y, 0) / (a.length || 1), inVo = t => tlB.vo.some(v => t >= v.t && t <= v.t + v.d);
      const mIn = av(enJ.v.filter((_, i) => inVo(i * enJ.step))), mOut = av(enJ.v.filter((_, i) => !inVo(i * enJ.step)));
      assert.ok(mIn > .15 && mIn > mOut * 3, 'envelope không phân biệt lúc có lời/không lời (RMS của mix chứ không phải giọng?): trong ' + mIn.toFixed(3) + ' ngoài ' + mOut.toFixed(3));
      const enW = W(ag.meta(idB));
      assert.ok(!has(enW, /KHÔNG gọi R\.energy/), 'code mẫu đã gọi R.energy mà cổng vẫn báo — dương giả: ' + brief(enW));
      const mE = (ag.meta(idB).validation || {}).motion;
      /* calls phải ĐẾM TỪ CODE, không đếm từ chính bộ đo (bug thật: R.energy trong phép tương quan nâng
         ENERGY_USE lên ~1700 lượt, cổng "code không gọi R.energy" không bao giờ bắn). corr thì chỉ là số
         chẩn đoán — đo trên build thật 150604: baseline -0.054 / chèn phần tử theo energy -0.053 /
         chèn phần tử đó biên độ cố định -0.055, ba số một => không đủ sức phân biệt, CẤM đặt ngưỡng cổng. */
      assert.ok(mE && mE.energy && mE.energy.calls > 0 && mE.energy.samples > 10, 'validator không đếm được lời gọi R.energy của code: ' + JSON.stringify(mE && mE.energy));
      assert.ok('corr' in mE.energy, 'motion.energy.corr phải còn được ghi ra làm dữ liệu hiệu chuẩn lần sau');
      /* Chiều bắn: thay mọi lời gọi R.energy(R.now) bằng 0 — cổng PHẢI bắn và qualityLaw phải nhận ra nó,
         nếu không warn chỉ là log mà không lượt sửa nào chạy (bài học cổng dip). */
      const bE = pristine.replace(/R\.energy\(R\.now\)/g, '0');
      assert.notEqual(bE, pristine, 'code mẫu không còn chuỗi R.energy(R.now) để test chiều bắn');
      ag._writeProject(idB, bE, 'test: khong goi energy');
      const wE = W(await ag.stageValidate(idB, { repairs: 0 }));
      assert.ok(has(LAW(wE), /KHÔNG gọi R\.energy/), 'bỏ hết lời gọi R.energy mà warn không bắn hoặc bộ sửa không nhận ra luật: ' + brief(wE));
      assert.ok(((ag.meta(idB).validation || {}).motion || {}).energy.calls === 0, 'đã bỏ lời gọi mà validator vẫn đếm calls > 0 — bộ đếm sai: ' + JSON.stringify(ag.meta(idB).validation.motion.energy));
      const rC = await inject(() => CAM, 'cam deu khong hit');
      assert.ok(!has(rC, /không cảnh nào để thở/) && !has(rC, /Ngân sách nhấn/), 'không khai hit mà vẫn báo ngân sách/thở — dương giả: ' + brief(rC));
      assert.ok(qualityLawHits(rC).length, 'cam đều mà không hit: ít nhất cổng nối hình–tiếng vẫn phải bắn (tiếng đập vẫn không có hình)');
      /* Luật BỐ CỤC (đợt 1.6) đi chung vòng tự sửa với luật chuyển động. Nhãn vẽ nguyên trong dải phụ đề phải
         sinh warn KÈM SỐ ĐO toạ độ — model chỉ sửa trúng chỗ khi biết pill nằm ở đâu, còn "đẩy lên cao hơn"
         thì nó phải đoán (chính là cách 2 warn bố cục sống sót qua build thật 150604). Tên trần vì cảnh 4
         của code mẫu khai `const R` — cùng cái bẫy ở khối CAM trên. */
      const wChe = await inject(() => 'txt("NHAN NAM DUOI PHU DE", W * .5, H * .92, U * 4, "#fff", 1, 900);', 'nhan duoi phu de');
      assert.ok(has(wChe, /bị dải phụ đề che \d+%[\s\S]*TỈ LỆ THEO CHIỀU CAO KHUNG[\s\S]*nhãn đang ở y 0?\.\d+→0?\.\d+, pill phụ đề 0?\.\d+→0?\.\d+/), 'nhãn nằm trong dải phụ đề mà không bị đo, hoặc đo mà không kèm tỉ lệ dùng được: ' + brief(wChe));
      /* Code mẫu vẽ chữ qua helper dùng chung: warn phải nêu CẢ hai dòng — dòng helper (sửa ở đó là đổi mọi
         cảnh) và dòng CẢNH gọi nó (chỗ sửa thật). Build 150604 chỉ ghi một dòng helper, model trả
         {"patches":[]}: thiếu chứng cứ thì luật cưỡng chế cũng vô dụng. */
      assert.ok(/project\.js:\d+ ← gọi từ project\.js:\d+/.test(wChe.filter(x => /dải phụ đề/.test(x)).join('\n')), 'warn bố cục không kèm dòng gọi của cảnh: ' + wChe.filter(x => /dải phụ đề/.test(x)).map(x => x.slice(-70)).join(' || '));
      assert.ok(qualityLawHits(wChe).length, 'warn bố cục không được QUALITY_LAW nhận ra → không có lượt tự sửa');
      assert.equal(qualityLawHits(['Không tạo được contact sheet: lỗi hệ thống']).length, 0, 'warn hạ tầng bị luật nhận ra — vòng sửa LLM sẽ chạy vô ích mỗi lần networking trục trặc');
      /* CHỮ BỊ CẮT CỤT ở mép (đợt 5). Build thật 20261010-203844 cảnh 7: "CTA / 07" thò ra mép trái 30px,
         "MUA NGAY" thò ra mép phải 25px, đứng yên tới 6 khung mà cổng cũ im lặng — vì bản CR4 chỉ kết tội
         khi hộp RƠI TRỌN ra ngoài khung. Chuẩn mới: phần hộp nằm ngoài ≥ 8px VÀ đứng yên ≥ 3 khung. */
      /* Vẽ bằng ctx thô (không qua helper của mock): control phải không phụ thuộc helper `txt` vô tình
         R.fit hay đổi toạ độ — chính bài học từ ca "CHU NGOAI KHUNG" ở khối validator dưới kia. */
      const RAW = "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.textAlign='center';ctx.textBaseline='middle';ctx.globalAlpha=1;ctx.fillStyle='#fff';";
      const wCut = await injectEnd(() => RAW + "ctx.font='900 '+(H*.06)+'px sans-serif';ctx.textAlign='left';ctx.fillText('MEP PHAI',W*.9,H*.5);ctx.restore();", 'nhan cut mep');
      assert.ok(has(wCut, /chữ "MEP PHAI" bị CẮT CỤT một phần — vượt mép PHẢI \d+px \/ hộp \d+px nằm ngoài khung, ĐỨNG YÊN \d+ khung liên tiếp/),
        'nhãn đứng yên cụt ở mép phải mà cổng im — chính là lỗ hổng build 203844: ' + brief(wCut));
      assert.ok(qualityLawHits(wCut).length, 'warn cắt cụt không thuộc QUALITY_LAW → không lượt tự sửa nào chạy theo nó');
      /* Chiều NGƯỢC LẠI là lý do bản CR4 tồn tại: chữ BAY VÀO từ mép có hộp vượt biên là animation hợp lệ
         (project mẫu 'A','C','D' cảnh 1 từng bị báo 191px). dwell một mình KHÔNG đủ — phải buộc hộp
         NGUYÊN VỊ TRÍ giữa các khung, nên control này chạy dọc thật. */
      const wFly = await injectEnd(i => (i === 1 ? RAW + "ctx.font='900 '+(H*.06)+'px sans-serif';ctx.fillText('BAY VAO',W*(1.06-.34*Math.min(1,t/.6)),H*.42);ctx.restore();" : ''), 'chu bay vao');
      assert.ok(!has(wFly, /CẮT CỤT|nằm ngoài khung/), 'chữ đang bay vào từ mép bị kết tội — đúng cái bản CR4 đã tránh: ' + brief(wFly.filter(x => /CẮT|ngoài khung/.test(x))));
      /* HAI CHỮ ĐÈ NHAU — đo bằng VẾT MỰC điểm ảnh (tắt mọi nhãn khác, vẽ riêng từng nhãn, so ảnh).
         Bản hình học hộp đã bỏ ở CR4 vì dương giả; bản "tắt một nhãn rồi so với khung đầy đủ" cũng bỏ:
         nhãn bị che HOÀN TOÀN thì tắt nó ảnh không đổi gì → diff rỗng. */
      /* Nhãn chèn phải TO NHẤT cảnh: máy đo chỉ mở 4 nhãn có diện tích lớn nhất (cap chi phí), nên chữ
         nhỏ hơn vô danh sách đo và control đỏ vì lý do sai chứ không phải cổng mù. */
      const wOv = await injectEnd(i => (i === 1 ? RAW + "ctx.font='900 '+(H*.22)+'px sans-serif';ctx.fillText('DE NHAU A',W*.5,H*.5);ctx.fillStyle='#7ecfff';ctx.fillText('DE NHAU B',W*.5,H*.5+H*.09);ctx.restore();" : ''), 'hai nhan de nhau');
      assert.ok(wOv.some(x => /ĐÈ NHAU \(đo điểm ảnh\)/.test(x) && /"DE NHAU [AB]"[\s\S]{0,140}và "DE NHAU [AB]"/.test(x) && /\d+ px \(= \d+% vết mực của chữ nhỏ hơn\)/.test(x)),
        'hai chữ vẽ trùng nhau mà máy đo điểm ảnh không nêu đúng cặp — cổng đang mù: ' + wOv.filter(x => /ĐÈ/.test(x)).join('\n  '));
      assert.ok(qualityLawHits(wOv).length, 'warn đè nhau không thuộc QUALITY_LAW');
      assert.ok(!has(w0, /ĐÈ NHAU|CẮT CỤT/), 'code mẫu (không đè, không cụt) bị hai cổng mới kết tội — dương giả: ' + brief(w0.filter(x => /ĐÈ NHAU|CẮT CỤT/.test(x))));
      /* Cùng chuỗi + cùng chỗ = viền/bóng đổ CỐ Ý → cặp ĐÓ phải được loại. (Chữ to chèn vào cảnh 1 còn
         đè chữ cái của mock — đó là warn ĐÚNG, nên assert soi đúng cặp BONG TOI–BONG TOI, không soi
         "không có warn nào".) */
      const wShadow = await injectEnd(i => (i === 1 ? RAW + "ctx.font='900 '+(H*.22)+'px sans-serif';ctx.fillText('BONG TOI',W*.5,H*.5);ctx.fillStyle='#000';ctx.fillText('BONG TOI',W*.5+3,H*.5+3);ctx.restore();" : ''), 'bong do');
      assert.ok(!wShadow.some(x => /ĐÈ NHAU/.test(x) && /"BONG TOI"[\s\S]{0,140}và "BONG TOI"/.test(x)),
        'bóng đổ cùng chuỗi bị tính là chữ đè nhau — dương giả sẽ đánh đuổi model khỏi mọi hiệu ứng chữ: ' + wShadow.filter(x => /ĐÈ/.test(x)).join('\n  '));
      /* KHUNG TRỐNG (P2) — hộp CÓ VIỀN mà ruột trơn. Chính lớp lỗi này critic thị giác (P1) gọi tên trên
         ba build mà validator báo lawLeft = 0, nên máy phải tự đo được bằng điểm ảnh, không chờ model
         nhìn ảnh rồi kể. Chỉ kết tội hộp strokeRect: thẻ màu phẳng có chủ đích không bị gọi tên. */
      const BOX = "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.strokeStyle='#b14be5';ctx.lineWidth=4;ctx.strokeRect(W*.03,H*.03,W*.26,H*.22);ctx.restore();";
      const wEmpty = await injectEnd(i => (i === 1 ? BOX : ''), 'hop trong');
      assert.ok(wEmpty.some(x => /KHUNG TRỐNG/.test(x) && /ruột chỉ [\d.]+% pixel khác màu nền/.test(x) && /khung liên tiếp/.test(x) && /project\.js:\d+/.test(x)),
        'hộp viền ruột trơn vẽ nguyên cảnh mà máy đo điểm ảnh im lặng — đúng cái lỗ P2: ' + brief(wEmpty.filter(x => /KHUNG|TRỐNG/.test(x))));
      assert.ok(qualityLawHits(wEmpty).length, 'warn KHUNG TRỐNG không thuộc QUALITY_LAW → không lượt tự sửa nào chạy theo nó');
      /* Chiều PHẢI IM #1: hộp có khối đồ hoạ bên trong (thanh số liệu fillRect). */
      const wFull = await injectEnd(i => (i === 1 ? BOX + "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#2ecc71';ctx.fillRect(W*.05,H*.06,W*.2,H*.14);ctx.restore();" : ''), 'hop co noi dung');
      assert.ok(!has(wFull, /KHUNG TRỐNG/), 'hộp có đồ hoạ bên trong bị kết tội trống — dương giả sẽ buộc model bỏ hết thẻ: ' + brief(wFull.filter(x => /KHUNG/.test(x))));
      /* Chiều PHẢI IM #2: hộp có NHÃN của cảnh rơi vào trong (nội dung xuất hiện muộn cũng an toàn). */
      const wLabel = await injectEnd(i => (i === 1 ? BOX + RAW + "ctx.font='900 '+(H*.04)+'px sans-serif';ctx.fillText('SỐ LIỆU',W*.16,H*.14);ctx.restore();" : ''), 'hop co nhan');
      assert.ok(!has(wLabel, /KHUNG TRỐNG/), 'hộp có chữ của cảnh bên trong vẫn bị gọi là trống: ' + brief(wLabel.filter(x => /KHUNG/.test(x))));
      /* Chiều PHẢI IM #3: thẻ MÀU phẳng (swatch) không viền — chỉ strokeRect mới được đo. */
      const wSwatch = await injectEnd(i => (i === 1 ? "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#b14be5';ctx.fillRect(W*.03,H*.03,W*.26,H*.22);ctx.restore();" : ''), 'the mau');
      assert.ok(!has(wSwatch, /KHUNG TRỐNG/), 'thẻ màu phẳng không viền bị kết tội trống: ' + brief(wSwatch.filter(x => /KHUNG/.test(x))));
      /* CHỮ ĐÈ ĐỒ HOẠ / CHÌM NỀN (P2 ca 2) — đo độ sáng của MÀU CHỮ với đúng pixel nằm dưới hộp chữ,
         bằng khung hình "tắt hết chữ" mà máy ĐÈ NHAU đã vẽ sẵn (không thêm lần vẽ nào). Đây là lớp mà
         critic P1 báo nhiều nhất trên build sạch ("chữ tối chìm dưới phụ đề", "nhãn khó đọc vì đè gói
         tin"), và cổng ĐÈ CHỮ không bắt được vì nền ở đó là ĐỒ HOẠ chứ không phải chữ. */
      const PANEL = "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.fillStyle='#808080';ctx.fillRect(W*.3,H*.28,W*.42,H*.26);";
      const wChim = await injectEnd(i => (i === 1 ? PANEL + "ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 '+(H*.1)+'px sans-serif';ctx.fillStyle='#8a8a8a';ctx.fillText('CHIM NEN',W*.51,H*.41);ctx.restore();" : ''), 'chiim nen');
      assert.ok(wChim.some(x => /chữ "CHIM NEN" ĐÈ ĐỒ HOẠ tại project\.js:\d+/.test(x) && /% hộp chữ chênh dưới \d+ độ sáng so với đúng thứ bên dưới/.test(x)),
        'nhãn cùng độ sáng với khối đồ hoạ ngay dưới nó mà máy đo im lặng — đúng lỗ P2 ca 2: ' + brief(wChim.filter(x => /ĐÈ|CHÌM/.test(x))));
      assert.ok(qualityLawHits(wChim).length, 'warn ĐÈ ĐỒ HOẠ không thuộc QUALITY_LAW → không lượt tự sửa nào chạy theo');
      /* Chiều PHẢI IM: cũng khối đó, chữ TRẮNG (tương phản 127/255) → không được gọi. */
      const wSach = await injectEnd(i => (i === 1 ? PANEL + "ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 '+(H*.1)+'px sans-serif';ctx.fillStyle='#ffffff';ctx.fillText('TREN NAN',W*.51,H*.41);ctx.restore();" : ''), 'chu tuong phan');
      assert.ok(!wSach.some(x => /ĐÈ ĐỒ HOẠ/.test(x) && /"TREN NAN"/.test(x)), 'chữ trắng tương phản rõ trên tấm xám bị kết tội chìm nền — dương giả: ' + brief(wSach.filter(x => /ĐÈ/.test(x))));
      assert.ok(!has(w0, /KHUNG TRỐNG/), 'code mẫu bị cổng KHUNG TRỐNG kết tội: ' + brief(w0.filter(x => /KHUNG/.test(x))));
      const { qualityRepairPrompt } = await import('../src/prompts.mjs');
      const qp = qualityRepairPrompt(['Cảnh 3: chữ "A" bị dải phụ đề che 75% hộp chữ … Số đo: hộp chữ y 900→950, pill phụ đề y 933→1012'], 6, 30);
      assert.match(qp, /Chữ bị dải phụ đề che/, 'prompt sửa luật thiếu lệnh cho bố cục');
      assert.match(qp, /Không được thay đổi lời thoại/, 'prompt sửa luật thiếu ràng buộc lời thoại');
    });
  }
  check('trọng lượng nhìn thấy được: flash không nuốt khung hình, vòng xung chấn có thật trên ảnh', async () => {
    /* Bằng chứng bằng điểm ảnh, không phải bằng số cổng. A/B ngay trong trang: tắt R.__hitFx thì chỉ còn
       shake/punch của camera, bật thì có thêm flash + ring + hạt. Ba phép đo:
       wash  = độ sáng flash cộng thêm toàn khung (phải nhỏ — chớp, không phải mất hình),
       ring  = phần ring + hạt vẽ lên (phải thấy rõ),
       shake = khung hình lệch bao nhiêu so với lúc nghỉ (camera có thật sự rung). */
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-fx-'));
    fs.mkdirSync(path.join(dir, '_fx'), { recursive: true });
    fs.writeFileSync(path.join(dir, '_fx', 'project.js'),
      "const PROJECT={title:'fx',hud:'fx',font:'Unbounded',bpm:128,dur:2,fps:30};const SS=[0];const VO=[];\n" +
      "function score(K){K.kick(0,.4);K.boom(1,1,.8);}\n" +
      "const SCENES=[{dur:2,draw:(t)=>{R.bg('#20242e');\n" +
      "cam(t,[{t:0,zoom:1}],()=>{const c=R.ctx;c.fillStyle='#7A5CFF';c.fillRect(R.W*.4,R.H*.4,R.W*.2,R.H*.2);\n" +
      "c.strokeStyle='#37E0B0';c.lineWidth=R.U;c.strokeRect(R.U*8,R.U*8,R.W-R.U*16,R.H-R.U*16);},{hits:[[1,5,{cx:R.W*.5,cy:R.H*.5,rMax:R.U*40}]]});}}];\n");
    const cfgF = { ...cfg, projectsDir: dir };
    const { startStaticServer, pageUrl, launchBrowser } = await import('../src/browser.mjs');
    const srv = await startStaticServer(cfgF), b = await launchBrowser(cfgF);
    try {
      const page = await b.newPage({ viewport: { width: 640, height: 360 } });
      await page.goto(pageUrl(srv.base, '_fx', { w: 640, h: 360 }, cfgF));
      await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
      const ie = await page.evaluate(() => window.__error || null); assert.ok(!ie, 'project probe lỗi: ' + ie);
      const fx = await page.evaluate(() => {
        const p = window.__p, g = p.canvas.getContext('2d'), W = p.canvas.width, H = p.canvas.height;
        const off = window.__fxOff || (window.__fxOff = MotionRuntime.R.__hitFx);
        const grab = (t, on) => { MotionRuntime.R.__hitFx = on ? off : () => {}; p.drawAt(t, true); const c = new Uint8ClampedArray(g.getImageData(0, 0, W, H).data); MotionRuntime.R.__hitFx = off; return c; };
        const sub = (X, Y) => { let s = 0; for (let i = 0; i < X.length; i += 4) s += Math.abs(X[i] - Y[i]) + Math.abs(X[i + 1] - Y[i + 1]) + Math.abs(X[i + 2] - Y[i + 2]); return s / (X.length / 4) / 3; };
        return { wash: sub(grab(1.02, true), grab(1.02, false)), ring: sub(grab(1.14, true), grab(1.14, false)), shake: sub(grab(.45, false), grab(1.02, false)) };
      });
      assert.ok(fx.wash < 45, 'flash cộng thêm ' + fx.wash.toFixed(1) + '/255 độ sáng toàn khung — trắng xoá là mất nội dung (ngưỡng 45)');
      assert.ok(fx.ring > 4, 'không thấy vòng xung chấn/hạt trên ảnh ở dt=0.14s (độ khác điểm ảnh ' + fx.ring.toFixed(2) + ')');
      assert.ok(fx.shake > 2, 'camera không lệch khung khi rung (độ khác ' + fx.shake.toFixed(2) + ') — khai hits mà hình vẫn đứng');
    } finally { await b.close().catch(() => {}); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  check('validator vẽ + đo đúng tỉ lệ khung hình của format (N3)', async () => {
    /* Build 182836 đo ra: validator dán cứng 960×540 trong khi render nhận getFormat(meta.format).
       Với video dọc, mọi cổng chữ xét duyệt trên khung 16:9 → nhãn thừa sang phải không bị kết tội,
       và warn "TỈ LỆ THEO CHIỀU CAO KHUNG" in ra mẫu số 540 thay vì 960 nên vòng sửa dịch số sai.
       Probe dùng MỘT source code cho ba format: nhãn vẽ toạ độ tuyệt đối (không theo W) nên nó nằm
       TRONG khung ngang nhưng TRÀN khung dọc — đó chính là cặp dương tính/âm tính của phép sửa. */
    const SRC = "const PROJECT={title:'probe ti le khung hinh',hud:'PROBE',font:'Unbounded',bpm:120,dur:4,fps:30};\n" +
      "const SS=[0,1,2,3];const VO=[];\n" +
      "function score(K){K.boom(0,.8,.3);for(let i=1;i<=10;i++)K.kick(i*.35,.4);}\n" +
      "function label(t,lab){const c=R.ctx;c.save();c.setTransform(1,0,0,1,0,0);c.fillStyle='#2a2a44';c.fillRect(0,R.H*.6,R.W,R.H*.4);if(lab){c.textAlign='left';c.textBaseline='middle';c.globalAlpha=1;c.fillStyle='#ffffff';c.font='900 44px sans-serif';c.fillText('NHAN THUA SANG PHAI',240,R.H*.4);}c.restore();}\n" +
      "const SCENES=[0,1,2,3].map(i=>({dur:1,draw:(t)=>{R.bg('#12121c');label(t,i===0);}}));\n";
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-aspect-'));
    const cfgA = { ...cfg, projectsDir: dir };
    const put = (id, format) => {
      fs.mkdirSync(path.join(dir, id), { recursive: true });
      fs.writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({ id, format, duration: 4 }));
      fs.writeFileSync(path.join(dir, id, 'project.js'), SRC);
    };
    put('a_yt', 'youtube'); put('a_tt', 'tiktok'); put('a_sq', 'square');
    const { validateProject } = await import('../src/validate.mjs');
    const { startStaticServer, launchBrowser } = await import('../src/browser.mjs');
    const srv = await startStaticServer(cfgA), b = await launchBrowser(cfgA);
    /* kích thước JPEG đọc thẳng từ header SOF: bằng chứng contact sheet mang đúng tỉ lệ khung, không phải ảnh méo */
    const jpegDims = buf => {
      for (let i = 2; i + 9 < buf.length; i++) {
        if (buf[i] !== 0xff) continue;
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf[i + 5] * 256 + buf[i + 6], w: buf[i + 7] * 256 + buf[i + 8] };
        i += buf[i + 2] * 256 + buf[i + 3];
      }
      return null;
    };
    try {
      const y = await validateProject(cfgA, 'a_yt', { base: srv.base, browser: b });
      const t = await validateProject(cfgA, 'a_tt', { base: srv.base, browser: b });
      const q = await validateProject(cfgA, 'a_sq', { base: srv.base, browser: b });
      assert.deepEqual([y.canvas, t.canvas, q.canvas], ['960x540', '540x960', '540x540'],
        'validator không vẽ theo đúng format (phải là khung CÙNG TỈ LỆ, cạnh ngắn 540): ' + JSON.stringify([y.canvas, t.canvas, q.canvas]));
      for (const [k, r] of [['youtube', y], ['tiktok', t], ['square', q]]) assert.equal((r.errors || []).length, 0, k + ': project probe lỗi: ' + JSON.stringify(r.errors).slice(0, 240));
      const cut = r => (r.warns || []).filter(w => /CẮT CỤT|ngoài khung/.test(w));
      assert.ok(cut(t).some(w => /"NHAN THUA SANG PHAI"/.test(w) && /mép PHẢI/.test(w) && /khung 540×960/.test(w)),
        'nhãn tràn mép phải của KHUNG DỌC mà cổng im lặng — validator vẫn đo trên khung 16:9: ' + JSON.stringify(t.warns).slice(0, 300));
      assert.equal(cut(q).length, 1, 'khung vuông 540×540 cũng hẹp hơn nhãn → phải bắt được đúng một nhãn: ' + JSON.stringify(cut(q)).slice(0, 240));
      /* Chiều NGƯỢC: cùng code, khung ngang thì nhãn đứng yên hoàn toàn trong khung — cổng PHẢI im.
         Không có chiều này thì "sửa tỉ lệ" chỉ là đổi khung cho nó bắn tràn mọi project. */
      assert.equal(cut(y).length, 0, 'nhãn nằm trọn trong khung 960×540 mà vẫn bị kết tội — dương giả: ' + JSON.stringify(y.warns).slice(0, 300));
      const dy = jpegDims(fs.readFileSync(path.join(dir, 'a_yt', 'preview.jpg')));
      const dt = jpegDims(fs.readFileSync(path.join(dir, 'a_tt', 'preview.jpg')));
      assert.ok(dy && dt, 'không đọc được kích thước preview.jpg');
      assert.ok(Math.abs(dy.w / dy.h - 960 / 540) < .02, 'contact sheet youtube lệch 16:9: ' + JSON.stringify(dy));
      assert.ok(Math.abs(dt.w / dt.h - 540 / 960) < .02, 'contact sheet video dọc bị nhét vào ô ngang (ảnh méo): ' + JSON.stringify(dt));
    } finally { await b.close().catch(() => {}); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  check('P3: cổng CHỮ BỊ UI CHE đo chữ đứng yên trong vùng app vẽ đè (dọc + ngang + ba chiều im)', async () => {
    /* Chín tháng đầu, FORMATS[k].safe chỉ được DẠY ở đầu prompt codegen ("không vượt 12% trên / 20% dưới")
       mà không cổng nào đo — một nhãn nằm im dưới hàng nút của TikTok vẫn ship và người xem trên app mất
       đúng chữ đó. Luật không có máy đo thì chỉ là chữ trang trí (bài học đã lặp ở cổng pulse).
       Cổng đo `ui` (vùng app THẬT SỰ vẽ đè) chứ không đo `safe` (lề thiết kế): bản đầu đo `safe` cho mọi
       format và bắn trên CẢ 6/6 build thật cũ — 9/16 hit là chữ ở 6% trên của khung NGANG, nơi YouTube
       không vẽ gì lên. Cổng đúng nhưng nguyên nhân bịa thì vẫn là nhiễu, và model sửa theo lời bịa.
       Probe tự viết PROJECT thay vì dựng qua makeHeader: thêm một lời gọi LLM là lệch hàng đợi mock và làm
       đỏ check khác vì lý do sai (đã ghi ở check 'style:'), còn cổng này chỉ cần điểm ảnh. */
    const label = "function label(t,lab){const c=R.ctx;c.save();c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.font='900 '+Math.round(R.H*.03)+'px sans-serif';" +
      "if(lab==='T')c.fillText('TREN',R.W*.5,R.H*.03);" +
      "if(lab==='D')c.fillText('DUOI',R.W*.5,R.H*.975);" +
      "if(lab==='P')c.fillText('PHAI',R.W*.93,R.H*.45);" +
      "if(lab==='L')c.fillText('TRAI',R.W*.05,R.H*.45);" +
      "if(lab==='G')c.fillText('GIUA',R.W*.5,R.H*.5);" +
      /* CHỮ BAY: biên độ đủ lớn để hộp đổi chỗ >2px giữa hai khung lấy mẫu → dwell không tích luỹ.
         Đây là chiều im mà cổng CẮT CỤT đã phải học (bỏ dwell là dương giả trên project mẫu). */
      "if(lab==='B')c.fillText('BAY',R.W*.5,R.H*(.5+.45*Math.sin(t*3)));" +
      "c.restore();}\n";
    /* `ui` theo TỪNG format đúng như makeHeader chép từ FORMATS. Vùng thật của YouTube chỉ có ĐÁY (thanh
       tiến trình + hàng nút) — đó là chiều ngược quan trọng nhất: cùng nhãn ở 3% trên khung ngang phải IM. */
    const TT_UI = "[{edge:'top',frac:.12,why:'thanh tab'},{edge:'bottom',frac:.2,why:'ten tac gia + loi binh'},{edge:'right',frac:.06,why:'cot nut'},{edge:'left',frac:.06,why:'nut quay lai'}]";
    const YT_UI = "[{edge:'bottom',frac:.08,why:'thanh tien trinh + hang nut'}]";
    const mkSrc = (ui, seq) => "const PROJECT={title:'probe vung ui',hud:'PROBE',font:'Unbounded',bpm:120,dur:" + seq.length + ",fps:30" + (ui ? ',ui:' + ui : '') + "};\n" +
      "const SS=[" + seq.split('').map((_, i) => i).join(',') + "];const VO=[];\n" +
      "function score(K){K.boom(0,.8,.3);for(let i=1;i<=10;i++)K.kick(i*.35,.4);}\n" + label +
      "const SCENES=" + JSON.stringify(seq.split('')) + ".map(k=>({dur:1,draw:(t)=>{R.bg('#12121c');label(t,k);}}));\n";
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-uizone-'));
    const cfgA = { ...cfg, projectsDir: dir };
    const put = (id, format, src) => {
      fs.mkdirSync(path.join(dir, id), { recursive: true });
      fs.writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({ id, format, duration: src.match(/\bSS=\[([\d,]+)\]/)[1].split(',').length }));
      fs.writeFileSync(path.join(dir, id, 'project.js'), src);
    };
    put('s_tt', 'tiktok', mkSrc(TT_UI, 'TDGB'));       // dọc: TRÊN + DƯỚI (+ nhãn giữa và chữ bay phải im)
    put('s_side', 'tiktok', mkSrc(TT_UI, 'PL'));       // dọc: hai cột bên, tách khỏi trần 3 dòng/project
    put('s_yt', 'youtube', mkSrc(YT_UI, 'TDGB'));      // ngang: chỉ ĐÁY, 3% TRÊN phải IM
    put('s_old', 'tiktok', mkSrc('', 'TDGB'));         // project.js dựng trước hôm nay: không có PROJECT.ui
    const { validateProject } = await import('../src/validate.mjs');
    const { startStaticServer, launchBrowser } = await import('../src/browser.mjs');
    const srv = await startStaticServer(cfgA), b = await launchBrowser(cfgA);
    try {
      const law = r => (r.warns || []).filter(w => /CHỮ BỊ UI CHE/.test(w));
      const tt = await validateProject(cfgA, 's_tt', { base: srv.base, browser: b });
      const side = await validateProject(cfgA, 's_side', { base: srv.base, browser: b });
      const yt = await validateProject(cfgA, 's_yt', { base: srv.base, browser: b });
      const old = await validateProject(cfgA, 's_old', { base: srv.base, browser: b });
      for (const [k, r] of [['tiktok', tt], ['tiktok-cot', side], ['youtube', yt], ['project cu', old]]) assert.equal((r.errors || []).length, 0, k + ': probe lỗi: ' + JSON.stringify(r.errors).slice(0, 240));
      const names = r => law(r).map(w => /"([^"]+)"/.exec(w)[1]).sort().join(',');
      assert.equal(names(tt), 'DUOI,TREN', 'video dọc phải gọi tên đúng hai nhãn trong vùng (3% và 97.5% cao khung): ' + JSON.stringify(tt.warns).slice(0, 400));
      assert.equal(names(side), 'PHAI,TRAI', 'hai cột bên của khung dọc (6% mỗi bên) phải bị gọi tên: ' + JSON.stringify(names(side)));
      assert.equal(names(yt), 'DUOI', 'khung NGANG: chỉ đáy là vùng app vẽ đè — nhãn ở 3% TRÊN mà vẫn bị kết tội là gán nguyên nhân sai cho YouTube: ' + JSON.stringify(names(yt)));
      /* Chiều im #3: project cũ không có PROJECT.ui thì cổng PHẢI im lặng (cùng lối với `intensity`)
         chứ không suy diễn vùng cấm từ tỉ lệ khung — suy diễn là dương giả trên mọi project chưa dựng lại. */
      assert.equal(law(old).length, 0, 'project không khai ui mà vẫn bị kết tội: ' + JSON.stringify(law(old)));
      /* Chứng cứ phải SỬA ĐƯỢC: tên vùng + lý do, tỉ lệ hộp chữ bị che, mép vùng theo đơn vị R.H/R.W,
         số dòng gọi và chữ nào. Warn mơ hồ ("đẩy vào trong") là cách hai warn bố cục sống sót qua build. */
      const w = law(tt).find(x => /"DUOI"/.test(x));
      assert.match(w, /vùng DƯỚI — ten tac gia \+ loi binh của nền tảng \(PROJECT\.ui\)/, 'warn không nêu vùng + nguồn số: ' + w);
      assert.match(w, /\d+% hộp chữ nằm trong vùng/, 'warn không nêu tỉ lệ hộp chữ: ' + w);
      assert.match(w, /TỈ LỆ THEO CHIỀU CAO \(đơn vị R\.H\)[\s\S]*nhãn đang ở 0?\.\d+→0?\.\d+, mép vùng an toàn 0?\.\d+/, 'warn không kèm mép vùng theo R.H để model sửa trúng: ' + w);
      assert.match(w, /kết thúc TRƯỚC 0?\.\d+ theo trục R\.H \(y < 0?\.\d+\)/, 'vùng dưới phải khuyên y < mép an toàn: ' + w);
      const wt = law(tt).find(x => /"TREN"/.test(x));
      assert.match(wt, /bắt đầu SAU 0?\.\d+ theo trục R\.H \(y > 0?\.\d+\)/, 'vùng trên phải khuyên y > mép an toàn: ' + wt);
      assert.match(w, /ĐỨNG YÊN \d+ khung liên tiếp/, 'warn không nêu dwell (chứng minh đây không phải chữ đang bay): ' + w);
      assert.match(w, /giữ nguyên lời thoại|đừng xoá chữ/i, 'warn phải chặn đường sửa sai (xoá chữ cho hết warn): ' + w);
      assert.ok(/project\.js:\d+/.test(w), 'warn không kèm số dòng: ' + w);
      const wp = law(side).find(x => /"PHAI"/.test(x));
      assert.match(wp, /TỈ LỆ THEO CHIỀU NGANG \(đơn vị R\.W\)[\s\S]*kết thúc TRƯỚC 0?\.\d+ theo trục R\.W/, 'vùng bên phải phải đo theo R.W và chỉ đúng chiều cần dời: ' + wp);
      assert.match(law(side).find(x => /"TRAI"/.test(x)), /bắt đầu SAU 0?\.\d+ theo trục R\.W/, 'vùng bên trái phải nói chiều ngược lại: ' + law(side).find(x => /"TRAI"/.test(x)));
      const { qualityLawHits } = await import('../src/agent.mjs');
      assert.equal(qualityLawHits(law(tt)).length, law(tt).length, 'CHỮ BỊ UI CHE chưa nằm trong LAW_LAYOUT → không lượt tự sửa nào chạy theo nó: ' + JSON.stringify(law(tt).map(x => x.slice(0, 50))));
      /* Nhãn ở giữa khung không được nhân warn, và mỗi project chỉ ≤3 dòng (trần của mọi cổng chữ):
         vượt trần là cổng chiếm chỗ các luật khác trong RESULT_CAP. */
      for (const [k, r] of [['tiktok', tt], ['cot', side], ['youtube', yt]]) {
        assert.ok(!law(r).some(x => /"GIUA"|"BAY"/.test(x)), k + ': nhãn giữa khung hoặc chữ đang bay bị kết tội: ' + JSON.stringify(law(r).map(x => x.slice(0, 60))));
        assert.ok(law(r).length <= 3, k + ': cổng báo quá 3 dòng cho một project: ' + law(r).length);
      }
    } finally { await b.close().catch(() => {}); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  check('P4: máy đo LẶP chuỗi nguyên văn + nhãn trên màn không được đọc (chẩn đoán, không chặn)', async () => {
    /* src/story.mjs. NGUONG CHON BANG SO DO, khong so tron: chay 56 project (D:/tmp/p4-runs.mjs,
       p4-final.mjs — CHI DOC) cho phan phoi chuoi lien chung dai nhat giua hai canh:
         1 tu 8 project · 2 tu 21 · 3 tu 8 · 4 tu 9 · 5 tu 4 · 6 tu 1 · 7 tu 5 · >=8: 0.
       4-gram tran (ke hoach ban dau cua plan) ban 19/56 va khi soi tung chuoi thi thuat ngu
       ("vi du cua du an") nam ngang cum chep nguyen ("phat nhac toi da muoi lam gio") — do la ly do
       don vi do la CHUOI LIEN TIEP, khong phai so gram trung. Nguong 6 tu + >=3 tu thuc + tha chuoi
       URL: ship ra 6/56 bao, ca sau deu la benh that. */
    const { repeatReport, screenTextReport, REPEAT_MIN } = await import('../src/story.mjs');
    assert.equal(REPEAT_MIN, 6, 'ngưỡng LẶP phải là số ĐO (6 từ), đổi ngưỡng phải đo lại 56 project trước');
    const sc = (...t) => ({ lines: t.map(x => ({ text: x })) });
    const hit = repeatReport({ scenes: [
      sc('Loa phát nhạc tối đa mười lăm giờ cho cả buổi đi chơi dài.'),
      sc('Pin tích hợp cho thời lượng phát nhạc tối đa mười lăm giờ.'),
      sc('Và một cảnh khác hoàn toàn không liên quan gì tới hai cảnh trên.') ] });
    assert.equal(hit.ok, false, 'sáu từ nguyên văn giữa hai cảnh mà máy im — đúng cái bệnh tài liệu 12/10 kể: ' + JSON.stringify(hit));
    assert.equal(hit.repeats[0].words, 7, 'phải đo được ĐÚNG độ dài chuỗi lặp ("phát nhạc tối đa mười lăm giờ" = 7 từ): ' + JSON.stringify(hit.repeats));
    assert.deepEqual([hit.repeats[0].a, hit.repeats[0].b], [1, 2], 'phải gọi tên ĐÚNG hai cảnh để model sửa trúng chỗ: ' + JSON.stringify(hit.repeats));
    assert.match(hit.advice, /phát nhạc tối đa mười lăm giờ/, 'advice phải chép nguyên cụm lặp, không nói chung chung: ' + hit.advice);
    assert.match(hit.advice, /write_storyboard/, 'advice phải chỉ đúng tool sửa được: ' + hit.advice);
    /* CHIU IM — ba duong loi ma cong de mac phai, moi duong mot control:
       (1) 5 từ = thuật ngữ trùng, chưa phải chép câu; (2) chuỗi 6 từ toàn stopword = hai ý khác nhau
           tình cờ cùng cụm trợ từ; (3) chuỗi có URL = hook và CTA cùng đọc một địa chỉ là Ý ĐỒ. */
    assert.equal(repeatReport({ scenes: [sc('Xem lại hướng dẫn cài đặt trong ba bước.'), sc('Làm theo hướng dẫn cài đặt trong năm bước khác.') ] }).ok, true,
      '5 từ chung bị kết tội — ngưỡng 6 là số đo, nới xuống 5 là bắn thuật ngữ: ' + JSON.stringify(repeatReport({ scenes: [sc('Xem lại hướng dẫn cài đặt trong ba bước.'), sc('Làm theo hướng dẫn cài đặt trong năm bước khác.')] }).repeats));
    assert.equal(repeatReport({ scenes: [sc('Thì ra cũng không có gì để mà nói thêm về chuyện.'), sc('Và tất nhiên thì ra cũng không có gì để mà làm.') ] }).ok, true,
      'chuỗi toàn trợ từ 6 từ bị kết tội — phải cần ≥3 từ thuộc nội dung: ' + JSON.stringify(repeatReport({ scenes: [sc('Thì ra cũng không có gì để mà nói thêm về chuyện.'), sc('Và tất nhiên thì ra cũng không có gì để mà làm.')] }).repeats));
    assert.equal(repeatReport({ scenes: [sc('Mở github com hoanghoan55 motion agent rồi chạy npm test.'), sc('Địa chỉ github com hoanghoan55 motion agent ở ngay mô tả.') ] }).ok, true,
      'chuỗi URL bị kết tội trong khi plan nói rõ đây là ý đồ: ' + JSON.stringify(repeatReport({ scenes: [sc('Mở github com hoanghoan55 motion agent rồi chạy npm test.'), sc('Địa chỉ github com hoanghoan55 motion agent ở ngay mô tả.')] }).repeats));
    /* (B) nhan tren man vs loi doc — so BỊ LOAI khoi so sinh: loi spelling ("mười lăm giờ") trong khi
       on ghi "15 GIỜ", so nguyen van thi 108/147 so bi bao "khong duoc doc" = 73% duong gia (do 13/10). */
    const st = screenTextReport({ scenes: [{ lines: [
      { text: 'Loa phát nhạc tối đa mười lăm giờ.', say: 'Loa phát nhạc tối đa mười lăm giờ.', on: '15 GIỜ' },
      { text: 'Chuẩn IP67 giúp loa chống bụi và chịu ngâm nước.', say: 'Chuẩn IP sáu bảy giúp loa chống bụi.', on: 'BỐN CHẾ ĐỘ CHƠI' } ] }] });
    assert.equal(st.items, 1, 'nhãn "15 GIỜ" phải được BỎ QUA (gỡ số còn 1 từ), không phải báo oan: ' + JSON.stringify(st));
    assert.equal(st.unexplained, 1, 'nhãn không được cảnh đọc phải bị đếm: ' + JSON.stringify(st));
    assert.equal(st.examples[0].on, 'BỐN CHẾ ĐỘ CHƠI', 'phải ghi đúng nhãn thiếu giải thích: ' + JSON.stringify(st.examples));
    const stOk = screenTextReport({ scenes: [{ lines: [{ text: 'Chống bụi và ngâm nước chuẩn IP67.', say: 'Chống bụi và ngâm nước.', on: 'CHỐNG BỤI NGÂM NƯỚC' }] }] });
    assert.equal(stOk.unexplained, 0, 'nhãn khớp lời mà vẫn bị đếm là thiếu giải thích: ' + JSON.stringify(stOk));
    /* NOI VONG: stageStoryboard (check 'truyện:' dùng project mẫu id ở trên) phai luong so do vao
       meta.script + long loi chuan doan vao ket qua tool write_storyboard — so khong den duoc mat
       orchestrator thi cung nhu chua do. */
    const ms = ag.meta(id).script;
    assert.ok(ms && ms.repeat && Array.isArray(ms.repeat.repeats) && typeof ms.screen.unexplained === 'number',
      'stageStoryboard không lu meta.script: ' + JSON.stringify(ms));
    assert.ok(logs.some(l => /Kịch bản đo được:/.test(l)), 'không in số đo kịch bản vào nhật ký: ' + logs.slice(-4).join(' / '));
    const { buildTools } = await import('../src/ai-tools.mjs');
    assert.ok(Object.keys(buildTools({}, id, {})).includes('write_storyboard'), 'tool write_storyboard biến mất khỏi map');
    /* Khong chan ship: day la chan doan (bai hoc P1 — mot duong gia ma chan thi nguoi dung tat cong).
       Dung project RIENG (ag.create khong goi LLM) — ghi meta cua project mau `id` chung thi control
       nay chay song song voi check khac se pha dau doc cua ho (bai hoc hang doi mock). */
    const idP4 = ag.create('Video 30 giây (P4 chan doan khong chan)', { duration: 30, language: 'vi' });
    const { renderBlock } = await import('../src/agent.mjs');
    const before = renderBlock(ag.meta(idP4), {});
    ag.saveMeta(idP4, { script: { repeat: { repeats: [{ a: 1, b: 3, words: 9, phrase: 'một cụm chín từ lặp lại nguyên văn' }], max: 9, min: 6, ok: false, advice: 'sửa đi' }, screen: { items: 3, unexplained: 2, pct: .67, examples: [] } } });
    assert.deepEqual(renderBlock(ag.meta(idP4), {}), before, 'máy đo LẶP đang chặn xuất MP4 — plan chốt: P4 là chẩn đoán');
  });
  /* P5 — KHUÔN MẪU VẼ SẴN (R.card / R.stat / R.bars / R.code). Bon mau duoc CHON THEO SO DO, khong
     theo 19 recipe TSX cua skill (Remotion, port sang Canvas 2D khong duoc): do 58 build thi 38/50
     build TU VIET roundRect, 27 TU VIET vong lap + fillRect cho bieu do cot, 25 TU do chu bang
     measureText; va chinh cho tu viet sinh lop loi day nhat (55 lan loi cu phap, 36 "ham khong ton
     tai", 23 NaN khi ve, 28 "dai phu de che", 16 "CAT CUT"). Muc tieu cua plan la body codegen giam
     ky tu it loi cu phap hon — check duoi khoa ca hai chieu: khuon ve DUNG (khong cong nao bat) va
     khuon KHONG lam mu cong (tu viet sai van bat nhu cu). */
  check('P5: khuôn R.card/R.stat/R.bars/R.code vẽ đúng và không làm mù cổng bố cục', async () => {
    const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
    for (const s of ['R.card =', 'R.stat =', 'R.bars =', 'R.code =', 'R.wrap =']) assert.ok(rt.includes(s), 'runtime thiếu khuôn ' + s);
    const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
    for (const s of ['card({', 'stat({', 'bars({', 'code({', 'wrap(']) assert.ok(api.includes(s), 'runtime-api.md chưa dạy khuôn ' + s);
    /* Probe TỰ VIẾT PROJECT (như check P3): them mot loi goi LLM la lech hang doi mock. Toa do co y
       DAT NGOAI vung an toan (x=-W, y=+H, w=2W) — khuon phai kep lai; neu kep sai thi cong do diem
       anh se bat, do chinh la dieu check nay muon thay. */
    const head = "const PROJECT={title:'probe khuon',hud:'P5',font:'Unbounded',bpm:120,dur:2,fps:30," +
      "safe:{top:.12,bottom:.2},captions:{y:.78},ui:[{edge:'bottom',frac:.2,why:'hang nut'}]};\n" +
      "const SS=[0,1];const VO=[];\nfunction score(K){K.boom(0,.8,.3);for(let i=1;i<=6;i++)K.kick(i*.3,.3);}\n";
    const use = head + "const SCENES=[{dur:1,draw:t=>{R.bg('#0d1017');" +
      "R.card({x:-R.W,y:-R.H,w:R.W*3,h:R.H*3,p:E.out(seg(t,0,.8)),title:'THẺ MỘT',accent:'#37d6ff'," +
      "body:'Chống bụi và ngâm nước theo chuẩn IP67, kiểm qua hai nghìn không trăm hai mươi hai lần ép để bảo hành, và một ý nữa cho đủ ba dòng xếp trong cùng một thẻ.',ink:'#fff'});" +
      "R.stat({v:2022,unit:'lần',label:'số lần ép mỗi ngày',x:R.W*.5,y:R.H*1.4,p:seg(t,.1,.8),size:R.U*14});" +
      "R.bars({x:R.W*1.2,y:R.H*.6,w:R.W,h:R.H,p:seg(t,.2,.7),data:[{v:3,label:'MỘT'},{v:9,label:'HAI RẤT DÀI ĐỂ ĐO THU CỠ'},{v:6,label:'BA'},{v:12,label:'BỐN'}],col:['#37d6ff','#ff5a3c'],unit:'%'})" +
      ";R.code({x:R.W*.55,y:-R.H,w:R.W,h:R.H,p:seg(t,.3,.6),title:'terminal',hi:1,lines:['$ npm run render --once','console.log(\"một dòng code rất dài để kiểm tra khuôn có tự thu theo dòng dài nhất hay tràn ra mép\")','$ ffmpeg -i out.mp4']});" +
      "}},{dur:1,draw:t=>{R.bg('#10151f');R.card({x:R.W*.06,y:R.H*.2,w:R.W*.42,h:R.H*.3,p:1,title:'THẺ HAI',body:'một ý khác hẳn để không dính máy đo lặp'});R.stat({v:67,unit:'%',label:'tỉ lệ vượt chuẩn',x:R.W*.62,y:R.H*.42,p:E.out(seg(t,0,1))});}}];\n";
    /* Chiều NGƯỢC: cũng khung cảnh đó nhưng TU VIET the bang strokeRect + nhan tràn mép — cổng phải
       bắt như trước (nếu im thì khuôn đã làm mù cổng, hoặc probe sai). Thẻ phải CỠ THẺ theo định
       nghĩa của noteBox (4%-60% diện tích, cạnh ngắn ≥10% canvas) — hộp 2.6U mà probe đầu tiên vẽ
       bị chính bộ lọc đó bỏ qua, nên máy đếm "tự viết" không hề nháy. */
    const hand = head + "const SCENES=[{dur:1,draw:t=>{R.bg('#0d1017');const c=R.ctx;" +
      "c.save();c.globalAlpha=1;c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.font=R.fnt(R.U*7,900);" +
      "c.fillText('NHÃN TỰ VIẾT RẤT DÀI ĐỂ TRÀN RA KHỎI MÉP PHẢI CỦA KHUNG HÌNH',R.W*.99,R.H*.5);c.restore();" +
      "for(let i=0;i<6;i++){c.save();c.globalAlpha=1;c.strokeStyle='rgba(255,255,255,.75)';c.lineWidth=R.U*.3;" +
      "c.strokeRect(R.W*.04+i*R.W*.03,R.H*(.3+(i%2)*.24),R.W*.34,R.H*.2);c.restore();}}}," +
      "{dur:1,draw:()=>{R.bg('#10151f');}}];\n";
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-p5-'));
    const cfgA = { ...cfg, projectsDir: dir };
    const put = (pid, src) => {
      fs.mkdirSync(path.join(dir, pid), { recursive: true });
      fs.writeFileSync(path.join(dir, pid, 'meta.json'), JSON.stringify({ id: pid, format: 'tiktok', duration: 2 }));
      fs.writeFileSync(path.join(dir, pid, 'project.js'), src);
    };
    put('p5_use', use); put('p5_hand', hand);
    const { validateProject } = await import('../src/validate.mjs');
    const { startStaticServer, launchBrowser } = await import('../src/browser.mjs');
    const srv = await startStaticServer(cfgA), b = await launchBrowser(cfgA);
    try {
      const gate = r => (r.warns || []).filter(w => /CẮT CỤT|ĐÈ NHAU|dải phụ đề|KHUNG TRỐNG|ĐÈ ĐỒ HOẠ|CHỮ BỊ UI CHE|nằm ngoài khung/.test(w));
      const prim = r => (r.warns || []).filter(w => /KHÔNG cảnh nào dùng/.test(w));
      const u = await validateProject(cfgA, 'p5_use', { base: srv.base, browser: b });
      const h = await validateProject(cfgA, 'p5_hand', { base: srv.base, browser: b });
      for (const [k, r] of [['khuon', u], ['tu viet', h]]) assert.equal((r.errors || []).length, 0, k + ': probe lỗi: ' + JSON.stringify(r.errors).slice(0, 300));
      /* (a) Khuon ve DUNG: toa do go ra ngoai khung 3 lan duoc kep ve, chu tu thu co, nen KHONG cong
         nao bat — day la loi ich that cua khuon, khong phai do no an mu cong. */
      assert.equal(gate(u).length, 0, 'khuôn tự kẹp vùng an toàn mà cổng vẫn bắt (hoặc chữ tràn): ' + JSON.stringify(u.warns).slice(0, 500));
      /* (b) Khuon KHONG lam mu cong: cung mot kieu vi pham do TU VIET thi cong phai no. */
      assert.ok(gate(h).length >= 1, 'probe tự viết tràn mép mà cổng im — cổng đã hỏng, không phải khuôn hỏng: ' + JSON.stringify(h.warns).slice(0, 400));
      assert.ok(gate(h).some(w => /CẮT CỤT|nằm ngoài khung/.test(w)), 'phải đúng bệnh CẮT CỤT/nngoài khung cho nhãn tự viết: ' + JSON.stringify(gate(h).map(x => x.slice(0, 70))));
      /* (c) May do dung: dung khuon thi im, tu viet >=8 hop bo goc ma 0 canh dung khuon thi noi.
         day la duong de "co ship that khong" do duoc tren build that, khong phat theo cam giac. */
      assert.equal(prim(u).length, 0, 'probe dùng khuôn mà vẫn bị báo "0 cảnh dùng": ' + JSON.stringify(prim(u)));
      assert.equal(u.motion.hand, 0, 'máy đếm "tự viết" tính cả hộp mà R.card/R.bars tự vẽ (PRIM_DEPTH không tác dụng) — mọi build dùng khuôn sẽ bị nag: ' + JSON.stringify(u.motion));
      assert.ok(h.motion.hand >= 5, 'probe viết 6 thẻ cỡ thật mà máy đếm dưới 5 — ngưỡng 5 (p80 của 10 build thật) sẽ không bao giờ bắn: ' + JSON.stringify(h.motion));
      assert.equal(prim(h).length, 1, 'code tự viết 6 thẻ cỡ thật, 0 cảnh dùng khuôn mà máy im — chưa ship đường đo: ' + JSON.stringify(h.warns.map(x => x.slice(0, 40))));
      assert.match(prim(h)[0], /R\.card\(\{x,y,w,h,p,title,body\}/, 'warn phải chỉ đúng tên khuôn + tham số để model sửa trúng: ' + prim(h)[0]);
      /* (d) So do dung canh dung khuon (motion.prim) phai toi `validation.motion` de build that do duoc. */
      assert.equal(u.motion.prim, 2, 'motion.prim phải đếm 2 cảnh dùng khuôn: ' + JSON.stringify(u.motion));
      for (const k of ['card', 'stat', 'bars', 'code']) assert.ok((u.motion.primCalls[k] || 0) >= 1, 'khuôn ' + k + ' không được đếm — có vẽ thật không? ' + JSON.stringify(u.motion.primCalls));
      assert.equal(h.motion.prim, 0, 'probe tự viết mà đếm được cảnh dùng khuôn: ' + JSON.stringify(h.motion));
      /* (e) Day model GOI khuon chu khong phai chi khai co: day la chuan "capability khong tu chay =
         chua ship", va la thanh phia trai cua muc tieu P5 (it chu tu viet hon). */
      const { codegenPrompt, CODEGEN_SYSTEM } = await import('../src/prompts.mjs');
      const cp5 = codegenPrompt({ sb: JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8')), tl, header: '' });
      for (const s of ['card({', 'stat({', 'bars({', 'code({']) assert.ok(cp5.includes(s), 'codegenPrompt thiếu đường tới khuôn ' + s);
      /* CODEGEN_SYSTEM là SYSTEM riêng, không nằm trong cp — kiểm đúng nơi nó tới model. */
      assert.match(CODEGEN_SYSTEM, /card\(\{\.\.\.\}\)[\s\S]*không ép mọi cảnh/, 'v2 phải cho phép bố cục ngoài card');
    } finally { await b.close().catch(() => {}); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  /* P6 — MỘT DÒNG SỐ ĐO CHO MỖI BUILD (meta.metrics). Plan 12/10 ghi các ngưỡng hiện tại "đang phải
     đoán" vì mỗi số nằm ở một trường khác nhau (drift ở durationDrift, luật ở validation, token ở
     cost, lặp ở script, kỹ thuật ở qa). Gộp thành MỘT dòng máy đọc được thì mới có baseline để so.
     Check này khoá shape + khoá luôn việc in dòng đo ra nhật ký — số không tới mắt người thì cũng như
     chưa ghi (chuẩn "capability không tự chạy = chưa ship"). */
  check('P6: meta.metrics — một dòng số đo cho mọi build, không đoán nữa', async () => {
    const { metricsOf } = await import('../src/agent.mjs');
    const mm = ag.meta(id).metrics;
    assert.ok(mm, 'build mock không có meta.metrics: ' + JSON.stringify(Object.keys(ag.meta(id))));
    assert.equal(mm.scenes, 6, 'phải đếm đúng số cảnh của storyboard mock: ' + JSON.stringify(mm));
    assert.equal(mm.lines, 15, 'phải đếm đúng số câu thoại: ' + JSON.stringify(mm));
    assert.equal(mm.want, 30, 'want = giây người dùng xin: ' + JSON.stringify(mm));
    assert.ok(mm.got > 0, 'got = giây timeline thật: ' + JSON.stringify(mm));
    assert.ok(Number.isFinite(mm.driftPct), 'driftPct phải là số: ' + JSON.stringify(mm));
    for (const k of ['warns', 'lawLeft', 'errors', 'prim', 'hand', 'cam']) assert.ok(typeof mm[k] === 'number', 'thiếu số đo cổng ' + k + ': ' + JSON.stringify(mm));
    assert.ok(mm.tokens.into > 0 && mm.tokens.out > 0, 'sổ token không chảy vào metrics (P0 đo 128,8k/build): ' + JSON.stringify(mm.tokens));
    assert.ok(mm.rounds.repair >= 1, 'MOCK_BREAK buộc một lượt sửa lỗi — rounds.repair phải ≥1: ' + JSON.stringify(mm.rounds));
    assert.equal(mm.mp4, null, 'build chưa render mà metrics báo có MP4: ' + JSON.stringify(mm.mp4));
    /* Project CŨ (dựng trước khi có các trường này) không được làm phép cộng nổ: metricsOf đọc meta
       chứ không giả định trường nào tồn tại — cùng lối với `ui` và `intensity`. */
    const empty = metricsOf({});
    assert.ok(empty && empty.scenes === null && empty.driftPct === null && empty.tokens.into === 0, 'metricsOf({}) phải trả số trung tính: ' + JSON.stringify(empty));
    assert.ok(logs.some(l => /ĐO BUILD:/.test(l)), 'không in dòng số đo vào nhật ký — thread/UI không thấy nó: ' + logs.slice(-6).join(' / '));
  });
  check('code: header hệ thống + không trùng PROJECT/SS/VO', () => { for (const k of ['PROJECT', 'SS', 'VO']) assert.equal((code.match(new RegExp(`const ${k}\\s*=`, 'g')) || []).length, 1, k); });
  check('vòng tự sửa: lỗi NaN được phát hiện rồi sửa xong', () => { assert.ok(logs.some(l => /NaN/.test(l)), 'không thấy log lỗi NaN'); assert.ok(/NaN[^\n]*project\.js:\d+/.test(logs.join('\n')), 'lỗi NaN thiếu số dòng project.js — model sẽ sửa mù'); assert.equal(m.validation.ok, true); assert.equal(m.status, 'ready'); });
  check('preview.jpg được tạo', () => {
    assert.ok(fs.statSync(path.join(ag.dir(id), 'preview.jpg')).size > 10000);
    /* meta.validation phải giữ cả khung validate: mọi số px trong warn bố cục là đơn vị của KHUNG NÀY
       (540×960 với video dọc), không phải khung giao hàng — mất nó thì vòng sửa phải đoán mẫu số.
       Bản đầu của stageValidate lưu tập hợp con và đánh rơi trường này (đo trên build dọc 12/10). */
    assert.equal(m.validation.canvas, '960x540', 'stageValidate không lưu rep.canvas vào meta: ' + JSON.stringify(Object.keys(m.validation)));
  });
  check('font: webfont trong assets/fonts duoc nap that (khong roi vao font du phong)', () => {
    /* Chromium headless tra document.fonts.check() = TRUE với mọi family, kể cả tên bịa — nếu loadFonts
       chờ check() hết true thì FontFace không bao giờ được add, measureText sai và video render bằng
       font dự phòng mà vẫn PASS. Cảnh báo "chưa có trong assets/fonts" chính là dấu hiệu đó. */
    const wf = (m.validation || {}).warns || [];
    assert.ok(!wf.some(w => /Font .* chưa có trong assets\/fonts/.test(w)), 'render rơi vào font dự phòng: ' + JSON.stringify(wf.filter(w => /Font/.test(w))));
  });
  {
    const { buildTimeline, pacingReport, PACE } = await import('../src/timeline.mjs');
    const BAR = 4 * 60 / 128;
    check('nhịp: số bar do NỘI DUNG khoá (model xin 6 → còn 3) + pacingReport bắt khoảng chết', () => {
      const sc = (bars, ds) => ({ name: 'canh', bars, lead: .3, lines: ds.map((d, i) => ({ text: 'c' + i, d, gap: .25, file: 'vo/' + i + '.wav' })) });
      const tight = buildTimeline({ scenes: [sc(6, [2, 2]), sc(6, [1.5])], bpm: 128, fps: 30 });
      assert.equal(tight.scenes[0].bars, 3, 'bar phải theo nội dung (model xin 6): ' + tight.scenes[0].bars);
      assert.equal(tight.scenes[1].bars, 1, 'cảnh 1.8s lời phải còn 1 bar: ' + tight.scenes[1].bars);
      assert.ok(Math.abs(tight.duration - 4 * BAR) < 1e-6, 'duration=' + tight.duration);
      const p = pacingReport(tight);
      assert.ok(p.ok, 'timeline khít mà vẫn bị báo chết nhịp: ' + JSON.stringify(p.bad));
      assert.ok(p.maxGap <= PACE.maxGap, 'khoảng lặng vượt ngưỡng: ' + p.maxGap);
      const hole = pacingReport({ duration: 30, vo: [{ t: 1, d: 2 }, { t: 12, d: 2 }] });
      assert.equal(hole.ok, false, 'phải phát hiện lặng 9s');
      assert.equal(hole.maxGap, 9, 'maxGap=' + hole.maxGap);
      assert.ok(hole.bad.some(s => /lặng/.test(s)) && hole.bad.some(s => /đuôi/.test(s)), JSON.stringify(hole.bad));
    });
    check('thời lượng: durationPlan + cổng trôi dịch đúng nguyên nhân (điều kiện chặn 2 phút)', async () => {
      const { durationPlan, driftGate, speechRateOf } = await import('../src/timeline.mjs');
      const p = durationPlan({ duration: 120, language: 'vi', scenes: 18 });
      /* Assert CŨ (p.wps === 2.9, p.words === 348 cho 120 s) chính là hiện thân của cái lỗi: nó bảo model
         viết ~56 dòng cho 180 s và model tuân thủ đúng 56 dòng → 121.875 s (−32 %). Số cũ của dải dài
         (2,11 / 4,31) lấy từ HAI build ≥90 s — đo lại AGGREGATE trên 21 project 76–120 s có WAV thật
         trong projects/ (Σlời 2092,10/Σdòng 929 · Σtừ 9189/Σvideo 2454,38, lệnh /d/tmp/agg-long-band.mjs). */
      assert.equal(p.wordsPerVideoSec, 3.744, 'dải dài phải dùng aggregate 21 build 76–120 s = 3,744 từ mỗi giây video (cũ 4,31 = n 2): ' + JSON.stringify(p));
      assert.equal(p.words, 449, '120s × 3,744 = 449 từ: ' + JSON.stringify(p));
      assert.equal(p.secPerLine, 2.252, 'dải dài phải là GIÂY ĐỌC THỰC 2,252 (2,11 là n=2; giây-VIDEO/câu của dải này là 2,642 — đo cả hai để không ai trộn đơn vị lần nữa): ' + p.secPerLine);
      assert.ok(p.lines >= 18 && p.perScene >= 1, 'phải đủ dòng cho mỗi cảnh: ' + JSON.stringify(p));
      /* CALIB HAI THÀNH PHẦN (đo lại 13/10 trên 52 project). Bản P3 (2.73 / 2.53 s mỗi câu) ĐÃ NHIỄM
         LƯỚI BAR: speechRateOf cũ chia GIÂY VIDEO cho số dòng, mà giây video = lời + dôi do tròn cảnh
         + khoảng lặng. Số thật: ≤45 s = 1,81 s đọc thực + 1,88 s lưới MỖI CẢNH (2,12 câu/cảnh).
         Vì phần dôi là số TUYỆT ĐỐI theo cảnh nên nó chỉ giết video ngắn: 15 % ở 120 s, 37 % ở 30 s,
         ~65 % ở 15 s. Assert khoá cả con số LẪN nhãn dải — đổi hằng số mà quên đổi chuỗi cơ sở thì
         prompt vẫn nói số cũ (đúng cái bẫy build 180 s từng chết vì "2.9" trong prompt). */
      const p30 = durationPlan({ duration: 30, language: 'vi', scenes: 7 });
      assert.equal(p30.band, 'short', '30 s phải rơi vào dải ≤45 s: ' + JSON.stringify(p30));
      assert.equal(p30.secPerLine, 1.81, 'dải ngắn phải là GIÂY ĐỌC THỰC 1,81 (1,71 median-of-ratios và 2,81 giây-video đều sai đơn vị): ' + JSON.stringify(p30));
      /* C2: ngân sách cho video ngắn phải TRỪ phần lưới bar. Số đo aggregate 30 build ≤45 s: 1,88 s lưới mỗi cảnh,
         2,12 câu mỗi cảnh ⇒ 30 / (1,81 + 1,88/2,12) = 11 câu ≈ 11×1,81 + 5×1,88 = 29,9 s. */
      assert.equal(p30.lines, 11, '30 s phải xin 11 câu theo công thức hai thành phần: ' + JSON.stringify(p30));
      assert.equal(p30.twoTerm, true, 'dải ngắn phải chạy hai thành phần: ' + JSON.stringify(p30));
      assert.equal(p30.sceneEst, 5, '30 s / 2,12 câu mỗi cảnh = 5 cảnh (build thật median đúng 6): ' + p30.sceneEst);
      assert.equal(p30.gridBudget, 9.4, '5 cảnh × 1,88 s lưới = 9,4 s KHÔNG có chữ: ' + p30.gridBudget);
      assert.equal(p30.speechBudget, 20.6, 'ngân sách lời = 30 − 9,4 = 20,6 s: ' + p30.speechBudget);
      assert.equal(p30.linesMax, 13, 'trần = đúng mức cổng 15 % còn tha: floor((30×1,15 − 9,4)/1,81) = 13: ' + p30.linesMax);
      assert.ok(p30.linesMax >= p30.lines, 'trần phải ≥ sàn: ' + p30.lines + '/' + p30.linesMax);
      assert.equal(p30.words, 96, '30 s × 3,197 từ/giây video = 96 từ (bảng cũ 3,36 cho 101): ' + JSON.stringify(p30));
      /* mép dải: 46 s thuộc dải 46–75 s (1,754 s/câu + 2,483 s lưới mỗi cảnh, 3,01 câu/cảnh) và công
         thức hai thành phần vẫn ra 18 câu — khớp con số bản P3 tình cờ đúng, nhưng vì lý do ĐÚNG:
         46 / (1,754 + 2,483/3,01) = 17,8. Giữ 2.11 một thành phần ở đó sẽ đòi 22 câu ≈ 55.7 s = +21 %.
         ≥76 s TRƯỚC ĐÂY cũng bị giữ MỘT THÀNH PHẦN với lý do "2,11 đã hấp thụ lưới" — đo lại 14/10 trên
         19 project 76–120 s (bước 1, script /d/tmp/measure-long-const.mjs): 2,11 khớp GIÂY ĐỌC (Δ 0,059)
         chứ KHÔNG khớp giây-video/câu (Δ 0,474; median video/câu = 2,584). Lời biện hộ sai đơn vị ⇒ dải
         dài là dải cuối chưa trừ lưới. Bằng chứng hiện trường: build 120 s thật 20261013-203317 viết đúng
         ngân sách (60 câu) ra 146 s = +21,7 %, không MP4, 199k token; median dải chỉ +6,3 % vì 12/19
         project viết ÍT hơn ngân sách (median viết/hỏi 0,86) — hai lỗi trừ nhau, không phải chuẩn xác. */
      assert.equal(durationPlan({ duration: 45 }).band, 'short', '45 s vẫn thuộc dải ngắn: ' + durationPlan({ duration: 45 }).band);
      assert.equal(durationPlan({ duration: 46 }).band, 'mid', '46 s phải sang dải 46–75 s: ' + durationPlan({ duration: 46 }).band);
      assert.equal(durationPlan({ duration: 46 }).lines, 18, '46/(1,754+2,483/3,01) = 18 câu (một thành phần theo 2.11 ra 22 ≈ +21 %): ' + durationPlan({ duration: 46 }).lines);
      const p120 = durationPlan({ duration: 120, language: 'vi', scenes: 12 });
      assert.equal(p120.twoTerm, true, 'dải dài phải trừ lưới như hai dải dưới: ' + JSON.stringify(p120));
      assert.equal(p120.lines, 45, '120 / (2,252 + 2,082/5,339) = 120/2,642 = 45,4 → 45 câu — 57 câu cũ là do phần lưới 16,7 s không bị trừ: ' + p120.lines);
      assert.equal(p120.gridBudget, 16.7, '8 cảnh × 2,082 s lưới = 16,7 s KHÔNG có chữ: ' + p120.gridBudget);
      assert.equal(p120.speechBudget, 103.3, 'ngân sách lời = 120 − 16,7 = 103,3 s: ' + p120.speechBudget);
      assert.equal(p120.linesMax, 53, 'trần = floor((120×1,15 − 16,7)/2,252) = 53: ' + p120.linesMax);
      /* Tiên đề phải TỰ CHỨNG MINH được bằng số của chính nó: 45 câu đọc thật + 8 cảnh lưới. */
      assert.ok(Math.abs(45 * p120.secPerLine + p120.gridBudget - 120) <= 2.5,
        'dự đoán 120 s phải nằm trong ±2,5 s (= ±2 %), không phải +21,7 % như build đêm qua: ' + (45 * p120.secPerLine + p120.gridBudget).toFixed(2));
      /* BẤT BIẾN (b): cấm tồn tại "sàn mỗi cảnh" mà model không nào thoả nổi. Trước (a), 120 s đòi TỐI
         THIỂU 57 câu nhưng ép 5 câu/cảnh × 12 cảnh = 60 ⇒ model luôn phá tổng. Sau (a) không cần sửa
         perScene: co `lines`/`linesMax` cùng phía với lưới đã kéo hai đầu về một cửa sổ — assert này
         chính là bằng chứng (b) hết chỗ vi phạm, ở MỌI thời lượng. */
      for (const D of [15, 20, 30, 45, 46, 60, 75, 76, 90, 120]) {
        const q = durationPlan({ duration: D, language: 'vi' });
        assert.ok(q.lines <= q.linesMax, `sàn phải ≤ trần ở ${D}s: ${q.lines}/${q.linesMax}`);
        assert.ok(q.perScene * q.sceneEst <= q.linesMax, `sàn mỗi cảnh tự mâu thuẫn ở ${D}s: ${q.perScene} × ${q.sceneEst} cảnh = ${q.perScene * q.sceneEst} > trần ${q.linesMax} (sàn tổng ${q.lines})`);
      }
      assert.equal(durationPlan({ duration: 76, language: 'vi' }).band, 'long', 'mép trên dải giữa: 76 s phải thuộc dải dài');
      assert.equal(durationPlan({ duration: 76, language: 'vi' }).lines, 29, '76 / (2,252 + 2,082/5,339) = 76/2,642 = 28,77 → 29 câu: ' + durationPlan({ duration: 76, language: 'vi' }).lines);
      /* 180/2.11 = 85 dòng = con số nghiệm thu của plan; build thật đã chết ở 56 dòng */
      const p180 = durationPlan({ duration: 180, language: 'vi' });
      assert.ok(p180.lines >= 80, '180s phải xin ≥80 dòng chứ không phải 56: ' + JSON.stringify(p180));
      /* 120 s phải GIẢM xuống dưới số cũ: chính 57 câu (không trừ lưới) là thứ cho ra 146 s đêm qua. */
      assert.ok(durationPlan({ duration: 120 }).lines === 45, '120 s phải xin 45 câu sau khi trừ lưới (cũ 57): ' + durationPlan({ duration: 120 }).lines);
      /* control tiếng Anh: KHÔNG bịa số — en giữ nguyên 3.2 s/câu + 2.0 từ/giây vì chưa có build thật nào */
      const pe = durationPlan({ duration: 120, language: 'en' });
      assert.equal(pe.lines, 38, 'en 120s phải vẫn ra 38 dòng (chứng minh không đổi hằng số en): ' + JSON.stringify(pe));
      assert.equal(pe.words, 240, 'en 120s phải vẫn ra 240 từ: ' + JSON.stringify(pe));
      /* speechRateOf trên đúng dữ kiện build thật 20261011-013617: 56 dòng / 574 từ / 121.875 s
         (574/121.875 = 4.7097 → làm tròn 3 chữ số = 4.71, khớp số median đã ghi trong log) */
      const ln56 = Array.from({ length: 56 }, (_, i) => ({ text: Array.from({ length: i < 42 ? 10 : 11 }, () => 'chữ').join(' ') }));
      const sb574 = { scenes: [{ name: 'a', lines: ln56.slice(0, 28) }, { name: 'b', lines: ln56.slice(28) }] };
      const r = speechRateOf(sb574, { duration: 121.875 });
      assert.deepEqual(r && { lines: r.lines, words: r.words, secPerLine: r.secPerLine, wordsPerVideoSec: r.wordsPerVideoSec },
        { lines: 56, words: 574, secPerLine: 2.176, wordsPerVideoSec: 4.71 }, 'speechRateOf phải đo lại đúng build thật: ' + JSON.stringify(r));
      assert.equal(speechRateOf({}, {}), null, 'build rỗng phải trả null, không được rơi NaN vào meta');
      assert.equal(speechRateOf(sb574, {}), null, 'thiếu duration phải trả null: ' + JSON.stringify(speechRateOf(sb574, {})));
      assert.equal(speechRateOf({ scenes: [] }, { duration: 30 }), null, '0 dòng phải trả null');
      /* C1 — CONTROL ĐƠN VỊ. Cùng 8 dòng / 4 cảnh, lời đọc 12 s, timeline 20 s (8 s là lưới + lặng).
         Bản cũ trả 20/8 = 2,5 "s mỗi câu" — con số đó KHÔNG PHẢI tốc độ đọc, và vì nó là giây/video
         nên phần lưới bị tính theo dòng thay vì theo cảnh: brief ngắn luôn bị under-ask. */
      const sbD = { scenes: [1, 2, 3, 4].map(() => ({ name: 'c', lines: [{ text: 'a b c', d: 1.5 }, { text: 'd e f', d: 1.5 }] })) };
      const rD = speechRateOf(sbD, { duration: 20, scenes: [{ dur: 5 }, { dur: 5 }, { dur: 5 }, { dur: 5 }], vo: Array.from({ length: 8 }, () => ({ d: 1.5 })) });
      assert.equal(rD.secPerLine, 1.5, 'C1: secPerLine phải là GIÂY ĐỌC THỰC, không phải giây video/dòng: ' + JSON.stringify(rD));
      assert.equal(rD.speechBased, true, 'có độ dài WAV thì phải báo đã đo lời thực');
      assert.equal(rD.overheadPerScene, 2, '(20 − 12) / 4 cảnh = 2 s lưới mỗi cảnh: ' + rD.overheadPerScene);
      assert.equal(rD.linesPerScene, 2, '8 dòng / 4 cảnh = 2: ' + rD.linesPerScene);
      assert.equal(rD.wordsPerVideoSec, +(24 / 20).toFixed(3), 'từ vẫn đếm trên GIÂY VIDEO (advice "thiếu N từ" cần thế): ' + rD.wordsPerVideoSec);
      /* chiều NGƯỢC: project cũ/không WAV → speechBased false, và durationPlan KHÔNG được trừ lưới
         lần hai bằng số đã ngồm lưới. */
      const rOld = speechRateOf({ scenes: [{ name: 'a', lines: [{ text: 'x y' }, { text: 'z w' }] }] }, { duration: 10, scenes: [{}, {}] });
      assert.equal(rOld.speechBased, false, 'không có d từng câu thì phải khai chưa đo lời thực: ' + JSON.stringify(rOld));
      assert.equal(rOld.secPerLine, 5, 'rơi về giây video/dòng NHƯNG overheadPerScene phải null: ' + rOld.secPerLine);
      assert.equal(rOld.overheadPerScene, null, 'overhead phải null chứ không được suy ra 5 s/cảnh: ' + rOld.overheadPerScene);
      /* C2 nói với cả hai phía: ba số của project THẮNG bảng ở mọi dải; riêng dải dài thì bảng giờ cũng
         đã là hai thành phần (đo 14/10) nên "project thắng" chỉ còn nghĩa là thay số, không phải bật tắt. */
      const pR = durationPlan({ duration: 20, language: 'vi', scenes: 7, rate: { secPerLine: 1.5, speechBased: true, overheadPerScene: 2, linesPerScene: 2, wordsPerVideoSec: 3 } });
      assert.equal(pR.lines, Math.round(20 / (1.5 + 2 / 2)), 'rate của project phải thắng bảng (20 / 2,5 = 8 câu): ' + JSON.stringify(pR));
      const pLong = durationPlan({ duration: 120, language: 'vi', scenes: 12, rate: { secPerLine: 1.8, speechBased: true, overheadPerScene: 2, linesPerScene: 4 } });
      assert.equal(pLong.twoTerm, true, 'dải dài mà project tự đo đủ ba số thì dùng số đo (project thắng bảng): ' + JSON.stringify(pLong));
      assert.ok(pLong.lines < 57, 'video đọc nhanh hơn 2,11 thì phải xin ÍT hơn 57 câu, không phải giữ nguyên: ' + pLong.lines);
      /* Control ĐƠN VỊ (sống sót sau khi dải dài chuyển sang hai thành phần): rate mà `speechBased:
         false` là giây VIDEO/dòng — đã ngồm lưới — nên không được thay giây đọc, nếu không là trừ
         lưới hai lần. Đây chính là cái bẫy làm build 180 s chết (prompt nói 2.9, cổng đo 4.71). */
      const pLongVid = durationPlan({ duration: 120, language: 'vi', scenes: 12, rate: { secPerLine: 2.5, speechBased: false, wordsPerVideoSec: 4.31 } });
      assert.equal(pLongVid.secPerLine, 2.252, 'rate giây-VIDEO (speechBased:false) không được thay giây đọc của bảng: ' + JSON.stringify(pLongVid));
      assert.equal(pLongVid.twoTerm, true, 'dải dài giờ LUÔN hai thành phần (aggregate 21 project 76–120 s, 14/10): ' + JSON.stringify(pLongVid));
      /* C4 — pad ĐO THẮNG cận trên. Đúng ca build 13/10: brief 20 s ra 30 s, dôi 10 s, lưới THỰC 8,25 s.
         Không pad → gridPad cận trên 9,375 < 10 ⇒ gán "thua-loi", advice bảo model cắt chữ trong khi
         chỉ 1,75 s là lời. Truyền pad thật → nhãn vẫn thua-loi nhưng advice chia rõ hai phần tội. */
      const padReal = driftGate({ want: 20, got: 30, bar: 1.875, scenes: 5, pad: 8.25 });
      assert.equal(padReal.why, 'thua-loi', 'dôi 10 s > lưới 8,25 s thì phần lời vẫn thừa: ' + JSON.stringify(padReal));
      assert.match(padReal.advice, /~8\.25s là LƯỚI BAR/, 'advice phải nêu đúng phần lưới đã ĐO: ' + padReal.advice);
      assert.match(padReal.advice, /chỉ ~1\.8s là lời thừa/, 'phần lời thừa phải tách khỏi phần lưới: ' + padReal.advice);
      assert.equal(padReal.padMeasured, true, 'pad truyền vào phải được báo là đo thật');
      const noPad = driftGate({ want: 20, got: 30, bar: 1.875, scenes: 5 });
      assert.equal(noPad.pad, 9.375, 'không truyền pad thì lùi về cận trên bar × scenes = 9,375: ' + noPad.pad);
      assert.equal(noPad.padMeasured, false, 'cận trên không được mạo nhận là số đo');
      assert.equal(driftGate({ want: 20, got: 28, bar: 1.875, scenes: 5, pad: 8.25 }).why, 'lam-tron-bar',
        'dôi 8 s nằm trọn trong lưới 8,25 s ⇒ phải gọi là lưới, bảo model cắt chữ là chữa sai chỗ');
      /* chiều 1: thiếu lời → video non. Ước tính "thiếu bao nhiêu từ" phải nói RÕ nó lấy số từ đâu —
         model không phân biệt được "đo của project này" với "hằng số chung" thì vòng tự hiệu định là mù. */
      const non = driftGate({ want: 120, got: 64 });
      assert.equal(non.ok, false); assert.equal(non.why, 'thieu-loi', '64/120 là thiếu lời: ' + JSON.stringify(non));
      assert.match(non.advice, /write_storyboard/, 'lệnh phải chỉ đúng tool sửa được: ' + non.advice);
      assert.match(non.advice, /thiếu ~210 từ/, 'không có rate → ước tính theo bảng dải dài 3,757 từ/giây video (56s × 3,757 = 210): ' + non.advice);
      assert.match(non.advice, /median|hằng số đã đo/, 'advice phải tự xưng nguồn của con số: ' + non.advice);
      const measured = driftGate({ want: 120, got: 64, rate: { wordsPerVideoSec: 6 } });
      assert.match(measured.advice, /thiếu ~336 từ/, 'rate ĐO thật (6 từ/giây video) phải ra 336 từ, không phải 241: ' + measured.advice);
      assert.match(measured.advice, /lượt dựng trước|chính project/, 'advice phải nói con số đo từ project này: ' + measured.advice);
      /* Cổng trôi phải hỏi CÙNG một bảng với prompt: want=30 thiếu 8 s → 8 × 3,197 ≈ 26 từ, không phải
         8 × 4.31 = 34 từ — lời khuyên thừa 26 % chữ cho một video đã đủ lời, và model làm theo thì thành thừa. */
      const g30 = driftGate({ want: 30, got: 22 });
      assert.match(g30.advice, /thiếu ~26 từ/, 'advice dải ngắn phải nhân 3,197 từ/giây video (8 × 3,197 = 26): ' + g30.advice);
      assert.match(g30.advice, /30 build tiếng Việt ≤45 s/, 'advice phải xưng đúng nguồn dải (đo lại 13/10, n=30): ' + g30.advice);
      assert.doesNotMatch(g30.advice, /hai build/, 'advice 30 s mà trích "hai build ≥90 s" là bảng dải chưa nối vào cổng: ' + g30.advice);
      /* số của CHÍNH project vẫn THẮNG bảng theo dải — bảng mới không được đè vòng tự hiệu định */
      assert.match(driftGate({ want: 30, got: 22, rate: { wordsPerVideoSec: 5 } }).advice, /thiếu ~40 từ/,
        'rate 5 từ/giây phải ra 40 từ (8 × 5), không phải 27 theo bảng dải: ' + driftGate({ want: 30, got: 22, rate: { wordsPerVideoSec: 5 } }).advice);
      /* vòng tự hiệu định phải THẬT: cùng một brief, rate làm thay đổi chính con số in ra trong prompt */
      const { storyboardPrompt } = await import('../src/prompts.mjs');
      const minLines = s => +(s.match(/TỐI THIỂU (\d+) câu/) || [])[1];
      const plain = storyboardPrompt({ brief: 'x', duration: 120, format: 'youtube' });
      const faster = storyboardPrompt({ brief: 'x', duration: 120, format: 'youtube', rate: { secPerLine: 1.5 } });
      assert.ok(minLines(faster) > minLines(plain), 'rate phải đổi số dòng prompt xin (1.5 s/câu ⇒ nhiều câu hơn): ' + minLines(plain) + ' → ' + minLines(faster));
      assert.match(plain, /GIÂY VIDEO/, 'prompt phải nói rõ từ được đếm theo giây video: ' + plain.slice(0, 200));
      assert.match(plain, /median 21 build tiếng Việt ≤120 s/, 'prompt 120 s phải nêu cơ sở ĐO của dải dài (21 build, không còn "hai build ≥90 s"): ' + (plain.match(/Cơ sở:[^\n]{0,90}/) || ['(không có cơ sở)'])[0]);
      assert.match(faster, /CHÍNH project này/, 'có rate thì prompt phải xưng nguồn đo của project: ');
      assert.doesNotMatch(faster, /median (HAI BUILD|\d+ build)/, 'có rate mà vẫn nói số từ median chung = vòng lặp trang trí');
      /* Prompt không được tự cãi nhau: trần "1–4 câu mỗi cảnh" (quy tắc 3) mà thấp hơn sàn
         mỗi cảnh của quy tắc 1 thì model luôn chọn phía dễ và cổng thời lượng chặn vô đường sửa. */
      const floor = +plain.match(/mỗi cảnh ≥ (\d+) câu/)[1];
      assert.ok(floor <= 4 || !/Mỗi cảnh 1–4 câu/.test(plain), 'sàn ' + floor + ' câu/cảnh mà quy tắc 3 vẫn trần 1–4: prompt tự mâu thuẫn');
      /* Control SỐ của chỗ (b) Task 7: quy tắc 3 phải chia cho đúng số cảnh quy tắc 2 RA LỆNH. Bản cũ
         chia cho TRẦN cảnh (12) trong khi quy tắc 2 in "8 cảnh" ⇒ "≥ 5 câu mỗi cảnh" × 8 = 40 câu,
         model làm đúng CẢ HAI quy tắc vẫn dưới sàn tổng 45 — hai quy tắc cãi nhau bằng số, và hướng
         lệch là thiếu lời. */
      const r3 = String(plain.split('\n').find(l => l.startsWith('3. ')) || '');
      assert.match(r3, /chia 8 cảnh ở quy tắc 2/, 'quy tắc 3 không nói theo số cảnh của quy tắc 2: ' + r3.slice(0, 140));
      assert.ok(floor * 8 >= 45, 'sàn mỗi cảnh × 8 cảnh phải với tới sàn tổng 45: ' + floor + ' × 8 = ' + (floor * 8));
      const short = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      assert.match(short, /Mỗi cảnh 1–4 câu thoại/, 'video ngắn (sàn ≤4) mà bỏ trần 1–4 là nới ràng buộc không ai đòi');
      /* Chuỗi CƠ SỞ do timeline.mjs soạn theo dải, prompts.mjs không được giữ bản sao cứng: build 180 s
         chết đúng vì bản sao (prompt nói 2.9 từ/giây trong khi cổng đo 4.71). */
      assert.match(short, /TỐI THIỂU 11 câu/, 'prompt 30 s phải xin đúng số dòng của dải ngắn: ' + (short.match(/TỐI THIỂU \d+ câu/g) || []).join(','));
      /* C2 nửa còn lại: SÀN đơn phương là cách build 20 s biến 7 câu được xin thành 10 câu thật —
         "1–4 câu mỗi cảnh" là khoảng mở, model chọn phía dễ và không lệnh nào cấm con số 10. */
      assert.match(short, /TỐI ĐA 13 câu/, 'prompt phải có TRẦN đúng bằng mức cổng 15 % còn tha: ' + (short.match(/TỐI ĐA [^\n,]{0,40}/) || ['(không có trần)'])[0]);
      assert.match(short, /MỖI CẢNH bị lưới bar cộng thêm ~1\.88 s/, 'prompt phải nêu phần lưới bằng số, không chỉ nói "1,81 s mỗi câu": ' + (short.match(/lưới bar[^\n]{0,60}/) || ['(không nêu lưới)'])[0]);
      assert.match(short, /5 cảnh, mỗi cảnh ≈ 6 s/, 'quy tắc 2 phải CHIA theo sceneEst (5 cảnh), không giữ "5–7 cảnh, mỗi cảnh 8–12 s" cho video 30 s: ' + (short.split('\n').find(l => l.startsWith('2. ')) || '').slice(0, 90));
      const p15 = storyboardPrompt({ brief: 'x', duration: 15, format: 'tiktok' });
      assert.match(p15, /TỐI ĐA 6 \(trần TRÙNG sàn/, 'brief 15 s có trần trùng sàn thì phải nói thẳng, in "6–6" model đọc thành khoảng mở: ' + (p15.match(/TỐI ĐA [^\n]{0,50}/) || ['?'])[0]);
      assert.match(p15, /3 cảnh, mỗi cảnh ≈ 5 s/, '15 s không chứa nổi 5 cảnh 8–12 s — quy tắc 2 phải theo phép chia thật: ' + (p15.split('\n').find(l => l.startsWith('2. ')) || '').slice(0, 80));
      assert.match(short, /median 30 build tiếng Việt ≤45 s/, 'prompt video ngắn phải nêu cơ sở ĐÚNG dải: ' + (short.match(/Cơ sở: [^\n]{0,60}/) || ['(không có Cơ sở)'])[0]);
      assert.doesNotMatch(short, /median HAI BUILD|median 21 build/, 'prompt 30 s mà trích cơ sở của DẢI DÀI ("hai build ≥90 s" hoặc "21 build ≤120 s") là calibFor không theo duration');
      assert.match(short, /20261012-103534/, 'cơ sở dải ngắn phải chỉ ra build thật đã đo, không phải median suông');
      /* chiều 2: thừa do làm tròn bar — mỗi cảnh tròn lên tối đa (BAR − 1e-9) giây */
      const over = driftGate({ want: 30, got: 41.25, bar: 1.875, scenes: 6 });
      assert.equal(over.ok, false); assert.equal(over.why, 'lam-tron-bar', 'dôi 11.25s ≈ 6 × 1.875s: ' + JSON.stringify(over));
      assert.match(over.advice, /gộp cảnh|bớt một nhịp/, 'advice phải nói đường sửa bar: ' + over.advice);
      /* chiều 3: trong ngưỡng thì im — cổng chặn mà bắn lung tung là tự khoá khả năng */
      assert.equal(driftGate({ want: 60, got: 64.5 }).ok, true, 'lệch 7.5% phải đạt: ' + JSON.stringify(driftGate({ want: 60, got: 64.5 })));
      assert.equal(driftGate({ want: 0, got: 30 }).ok, true, 'want=0 (CLI không nêu) → không được chặn');
    });
    check('thời lượng: build_timeline nêu lệnh, render chặn khi lệch >15% (force không vượt)', async () => {
      const { buildTools, PRE } = await import('../src/ai-tools.mjs');
      const { runAgentLoop } = await import('../src/orchestrator.mjs');
      const idD = ag.create('Video 120 giây giới thiệu Claude (drift)', { duration: 120, language: 'vi' });
      /* Seed trước khi dựng: prompt của CHÍNH lượt build này phải mang số đo đã lưu — bằng chứng
         stageStoryboard nối `rate: m.speechRate` vào storyboardPrompt. Không gọi LLM thêm lần nào:
         mọi lời gọi thừa sẽ lệch hàng đợi response của mock và làm đỏ check khác vì lý do sai
         (đo thật 12/10: thêm một lượt stageStoryboard → check 'style:' đọc nhầm kịch bản). */
      ag.saveMeta(idD, { speechRate: { lines: 56, words: 447, secPerLine: 1.5, wordsPerVideoSec: 6 } });
      await mockSlot(async () => { await runAgentLoop(ag, idD, {}); });   // mock chỉ dựng ra video ngắn hơn nhiều
      const m = ag.meta(idD);
      assert.equal(m.durationDrift?.want, 120, 'stageTimeline phải ghi durationDrift.want = xin: ' + JSON.stringify(m.durationDrift));
      assert.ok(m.durationDrift.got > 0, 'phải đo được giây thật: ' + JSON.stringify(m.durationDrift));
      /* Vòng tự hiệu định sống bằng meta.speechRate: stageTimeline phải ĐO build vừa dựng và lưu lại,
         nếu không thì lượt write_storyboard sau vẫn hỏi model bằng hằng số đóng băng. */
      assert.ok(m.speechRate && m.speechRate.lines > 0, 'stageTimeline phải lưu speechRate đo thật vào meta: ' + JSON.stringify(m.speechRate));
      assert.ok(m.speechRate.words > 0 && Number.isFinite(m.speechRate.secPerLine) && Number.isFinite(m.speechRate.wordsPerVideoSec),
        'speechRate phải là số đo thật, không NaN: ' + JSON.stringify(m.speechRate));
      assert.notEqual(m.speechRate.secPerLine, 1.5, 'stageTimeline chép lại số đã seed thay vì ĐO lại từ timeline: ' + JSON.stringify(m.speechRate));
      /* Đọc dump prompt của lượt dựng vừa chạy — assert vào hành vi thật, không vào chuỗi trong source. */
      const ldD = path.join(ag.dir(idD), 'llm');
      const dumped = fs.readdirSync(ldD).filter(f => /-storyboard\.json$/.test(f))
        .map(f => JSON.parse(fs.readFileSync(path.join(ldD, f), 'utf8')))
        .map(j => (j.messages || []).map(x => String(x.content)).join('\n')).join('\n');
      assert.match(dumped, /CHÍNH project này/, 'prompt không xưng nguồn số đo của project → stageStoryboard không truyền meta.speechRate vào storyboardPrompt');
      /* 63 = đúng nghiệm của dải dài ĐÃ TRỪ LƯỚI với số đo của project: 63 câu × 1,5 s lời = 94,5 s,
         cộng 12 cảnh × 2,082 s lưới = 25,0 s ⇒ 119,5 s cho một brief 120 s. Con số cũ 80 là công thức
         MỘT thành phần (120/1,5) — nó xin đủ 120 s CHỮ rồi CỘNG lưới lên đầu, ra ~145 s = +21 %. */
      assert.match(dumped, /TỐI THIỂU 63 câu/, 'rate 1,5s/câu LỜI cho 120s phải ra 63 dòng (94,5s lời + 25s lưới), không phải 80: ' + (dumped.match(/TỐI THIỂU \d+ câu/g) || []).join(','));
      assert.match(dumped, /6 từ cho mỗi giây video/, 'rate phải đổi cả mật độ từ in trong prompt: ' + (dumped.match(/[\d.]+ từ cho mỗi giây video/g) || []).join(','));
      assert.notEqual(m.durationDrift.why, 'ok', 'mock dựng non hơn 120s nhiều mà vẫn "ok" thì cổng mù: ' + JSON.stringify(m.durationDrift));
      /* build_timeline phải NÊU đúng đường sửa theo TỪNG nguyên nhân — nếu fallback chung cũng qua được assert thì cổng mù */
      const adv = String(m.durationDrift.advice || '').trim();
      assert.ok(adv.length > 24, 'stageTimeline phải lưu advice của driftGate chứ không chỉ why: ' + JSON.stringify(m.durationDrift));
      const bt = await buildTools(ag, idD, {}).build_timeline.execute({}, {});
      assert.match(bt, /THỜI LƯỢNG[\s\S]*write_storyboard/, 'build_timeline phải nêu lệnh sửa bằng lời');
      assert.ok(bt.includes(adv.slice(0, 48)), 'build_timeline phát fallback chung thay vì advice theo nguyên nhân: ' + bt.slice(0, 200));
      /* Ledger driftTries: build 180 s chết vì rail đếm lượt, không phải vì drift còn lớn — stageTimeline
         PHẢI ghi |drift| mỗi lần dựng timeline để rail tiến bộ của write_storyboard có số đo mà so. */
      {
        const mD = ag.meta(idD);
        assert.ok(Array.isArray(mD.driftTries) && mD.driftTries.length, 'stageTimeline phải ghi |drift| vào ledger driftTries: ' + JSON.stringify(mD.driftTries));
        assert.equal(mD.driftTries.at(-1), Math.abs(mD.durationDrift.pct), 'driftTries cuối phải đúng |durationDrift.pct| của lần chạy này: ' + JSON.stringify(mD.driftTries) + ' vs ' + mD.durationDrift.pct);
      }
      /* force của người dùng xin xuất LAYOUT lỗi, không nhân danh lỗi nội dung → không vượt được */
      assert.match(PRE.render_video(ag, idD, { force: true }), /lỗi nội dung nên force KHÔNG vượt được/, 'force mà vượt được cổng thời lượng là tự mở cửa sau');
      /* control ngược: project không nêu yêu cầu giây (CLI/ingest) thì cổng phải im */
      const idF = ag.create('Video giới thiệu Claude (không nêu giây)', { duration: 0, language: 'vi' });
      ag.saveMeta(idF, { durationDrift: { want: 0, got: 41.25, pct: 0, why: 'ok' } });
      assert.doesNotMatch(String(PRE.render_video(ag, idF, {}) || ''), /thời lượng lệch/, 'want=0 mà chặn là bắn oan (CLI không nêu giây)');
    });
    check('trần 120s (2 phút): clampDuration một nguồn duy nhất, build_video theo giây user nói, cap 24 cảnh', async () => {
      const { MAX_DURATION, clampDuration, normalizeStoryboard } = await import('../src/agent.mjs');
      assert.equal(MAX_DURATION, 120, 'trần 2 phút phải là một hằng số duy nhất');
      assert.equal(clampDuration(120), 120); assert.equal(clampDuration(180), 120, 'xin 3 phút phải kẹp về 2 phút: ' + clampDuration(180)); assert.equal(clampDuration(600), 120, '600 phải kẹp về 120: ' + clampDuration(600));
      assert.equal(clampDuration(5), 10, 'dưới sàn phải về 10'); assert.equal(clampDuration(undefined), 30, 'không nêu thì mặc định 30');
      assert.equal(clampDuration('90'), 90, 'chuỗi từ form/HTTP phải dùng được');
      const idT = ag.create('Video 90 giây về máy đo tim', { duration: clampDuration('90'), language: 'vi' });
      assert.equal(ag.meta(idT).duration, 90, 'create phải nhận đúng giây user nói: ' + ag.meta(idT).duration);
      const opt = { fonts: ['Unbounded'], language: 'vi' };
      const many = { scenes: Array.from({ length: 30 }, (_, i) => ({ name: 'c' + i, beat: i % 2 ? 'payoff' : 'reveal', lines: [{ text: 'đủ chữ cho một câu ' + i }] })), palette: {}, motif: 'm' };
      assert.equal(normalizeStoryboard(many, opt).scenes.length, 24, 'cap cảnh chưa nâng: ' + normalizeStoryboard(many, opt).scenes.length);
      /* server không còn tự viết trần 90 ở hai chỗ — một nguồn duy nhất */
      const srv = fs.readFileSync(path.join('src', 'server.mjs'), 'utf8');
      assert.ok(!/Math\.min\(90,/.test(srv), 'server.mjs vẫn tự viết trần 90 thay vì dùng clampDuration');
    });
    check('codegen cụm: planChunks phủ đủ cảnh theo ngân sách ký tự, assembler chỉ lấy hàm được giao', async () => {
      const { planChunks, assembleChunks, topLevelFunctions, SHARED_CONTRACT } = await import('../src/codegen.mjs');
      const mk = n => ({ scenes: Array.from({ length: n }, (_, i) => ({ name: 'c' + i, lines: [{ text: 'lời đủ dài cho cảnh số ' + i }] })) });
      const tlOf = (n, dur) => ({ duration: n * dur, scenes: Array.from({ length: n }, (_, i) => ({ index: i, dur, bars: 4 })) });
      for (const [n, dur] of [[6, 5], [7, 7.5], [18, 10], [24, 7.5]]) {
        const ch = planChunks(mk(n), tlOf(n, dur));
        assert.deepEqual(ch.flatMap(c => c.scenes), [...Array(n).keys()], `cụm phải phủ đủ ${n} cảnh, không trùng không nhảy: ` + JSON.stringify(ch.flatMap(c => c.scenes)));
        assert.ok(ch.every(c => c.scenes.length && c.names.length === c.scenes.length && c.names.every(x => /^s\d+$/.test(x))), 'có cụm rỗng hoặc names lệch scenes');
        assert.ok(ch.every(c => c.budget <= 24000 || c.scenes.length === 1), 'vượt ngân sách mà không phải cụm đơn cảnh: ' + JSON.stringify(ch.map(c => c.budget)));
      }
      /* KHÔNG hồi quy video ngắn: 30 s vẫn đúng MỘT lượt — chia cụm chỉ để mở trần 2 phút, không phải để thêm tiền cho mọi build */
      assert.equal(planChunks(mk(7), tlOf(7, 5)).length, 1, 'build 30s bị chia cụm vô ích (thêm lượt LLM): ' + JSON.stringify(planChunks(mk(7), tlOf(7, 5)).map(c => c.names)));
      assert.equal(planChunks(mk(18), tlOf(18, 10)).length, 3, '18 cảnh × 10 s phải ra ~3 cụm: ' + planChunks(mk(18), tlOf(18, 10)).length);
      const asm = assembleChunks(
        ['function txt(){a={b:1}}\nconst SCENES=[{draw:s1},{draw:s2}];\nfunction s1(t){/*1*/}\n',
         'function txt(){x="}\\""}\nconst SCENES=[{draw:s2}];\nfunction s2(t){if(t){return {a:2}}}\nfunction s9(t){}\n'],
        [{ names: ['s1'] }, { names: ['s2'] }]);
      assert.equal((asm.match(/function\s+txt/g) || []).length, 1, 'helper dùng chung bị nhân bản: ' + (asm.match(/function\s+txt/g) || []).length);
      assert.equal((asm.match(/const SCENES/g) || []).length, 1, 'SCENES nhân bản là cảnh trước bị nuốt: ' + (asm.match(/const SCENES/g) || []).length);
      assert.ok(/function s1\(t\)/.test(asm) && /function s2\(t\)/.test(asm), 'mất hàm cảnh khi ghép');
      assert.ok(!/function s9\(/.test(asm), 'hàm không được giao vẫn lọt → assembler chưa lọc theo tên');
      /* control cho chính máy đếm ngoặc: } nằm trong chuỗi và trong comment thì KHÔNG được cắt sớm */
      const tricky = 'function z(t){ const s = "}"; /* } */ if (t) { return {a:1} }\n}\nfunction y(){ return 1 }\n';
      const got = topLevelFunctions(tricky);
      assert.deepEqual(got.map(f => f.name), ['z', 'y'], 'máy đếm ngoặc cắt sai: ' + got.map(f => f.name + ':' + f.src.length).join(','));
      assert.ok(/\{\s*a:\s*1\s*\}/.test(got[0].src) && /\}\n\}$/.test(got[0].src.trimEnd()), 'thân hàm z bị cắt cụt: ' + JSON.stringify(got[0].src));
      assert.match(SHARED_CONTRACT, /SCENES/, 'hợp đồng phải nói rõ ai được viết SCENES');
      assert.match(SHARED_CONTRACT, /txt\(/, 'hợp đồng phải nêu helper cấm viết lại');
      /* CHIA CỤM PHẢI CẮT ĐƯỢC BẢNG CẢNH KHỎI PROMPT — nếu sceneTable bỏ qua `only` thì mọi lượt vẫn nhận
         đủ 18 cảnh, chi tiết/lượt không giảm chút nào và toàn bộ lý do của cơ chế này thành trang trí. */
      const { codegenPrompt } = await import('../src/prompts.mjs');
      const sb18 = { title: 't', palette: {}, design_system: 'd', scenes: Array.from({ length: 18 }, (_, i) => ({ name: 'c' + i, beat: 'reveal', number: i + 1, metaphor: 'm' + i, visual: 'HÌNH ' + i + ' '.repeat(200), sfx: 'CUE '.repeat(30), transition: 'W ' + i + ' '.repeat(60), lines: [{ text: 'lời đủ dài cho cảnh số ' + i }] })) };
      const tl18 = { duration: 180, scenes: Array.from({ length: 18 }, (_, i) => ({ index: i, start: i * 10, dur: 10, bars: 4 })), vo: Array.from({ length: 18 }, (_, i) => ({ t: i * 10 + .5, d: 2, x: 'lời đủ dài cho cảnh số ' + i })) };
      const chs18 = planChunks(sb18, tl18);
      const oneShot = codegenPrompt({ sb: sb18, tl: tl18, header: '/*header*/', format: 'youtube' });
      const later = codegenPrompt({ sb: sb18, tl: tl18, header: '/*header*/', format: 'youtube', chunk: chs18[1], contract: SHARED_CONTRACT });
      assert.ok(chs18.length >= 2, '18 cảnh × 10 s mà không chia được cụm thì hai assert dưới vô nghĩa: ' + chs18.length);
      assert.ok(later.length < oneShot.length, `prompt lượt sau (${later.length} ký tự) phải NHỎ HỚT lượt một-mình (${oneShot.length}) — bảng cảnh chưa bị cắt`);
      assert.match(later, /LƯỢT NÀY CHỈ VIẾT/, 'lượt sau không nhận được hợp đồng cụm');
      assert.doesNotMatch(later, /Viết tiếp file: bảng màu/, 'lượt sau vẫn bị dạy viết lại SCENES — hai nguồn lệnh mâu thuẫn nhau');
      assert.ok(chs18[1].names.every(nm => later.includes(nm)), 'danh sách hàm cảnh giao cho lượt sau không xuất hiện trong prompt: ' + chs18[1].names.join(','));
      assert.ok(oneShot.includes('VO[17]'), 'lượt một-mình phải thấy chỉ số VO TOÀN CỤC (18 cảnh): đây là bằng chứng sceneTable đánh số theo video');
      assert.ok(!later.includes('VO[17]') && later.includes('VO[8]'), 'lượt sau phải thấy đúng cảnh của nó với chỉ số TOÀN CỤC, không phải đánh lại từ 0');
    });
    check('codegen cụm: mock build nhiều lượt, body có đúng một SCENES và đủ hàm cảnh', async () => {
      /* Agent + thư mục project RIÊNG, brief có khoá style=/pal= (pattern agP/agS/agT): một lượt storyboard
         KHÔNG khoá sẽ đẩy bộ đếm xoay vòng toàn cục của mock, và check 'style: cổng chống trùng TRƯỜNG PHÁI'
         đọc nhãn/palette xoay theo bộ đếm đó — thêm một build là đổi pha, cổng MÀU xen vào cổng STYLE.
         Cửa sổ 3 project của chính nó cũng rỗng nên không cổng nào bắn thêm. */
      const agC = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-chunks-')), cacheDir: path.join(os.tmpdir(), 'motion-agent-chunks-cache-' + Math.random()) }, { log: () => {} });
      const idC = agC.create('Video 30 giây giới thiệu Claude (cụm) style=editorial_type pal=4', { duration: 30, language: 'vi' });
      const prev = agC.cfg.router.codeChunkChars; agC.cfg.router.codeChunkChars = 4000;   // ép chia cụm trên storyboard mock
      let m;
      try { await mockSlot(async () => { await agC.generate(idC); m = agC.meta(idC); }); }
      finally { agC.cfg.router.codeChunkChars = prev; }   // check khác chạy song song đọc cùng cfg — phải restore
      const body = fs.readFileSync(path.join(agC.dir(idC), 'body.js'), 'utf8');
      assert.ok(m.codeChunks >= 2, 'với maxChars=4000 mà vẫn một lượt thì vòng cụm không chạy: ' + m.codeChunks);
      const calls = fs.readdirSync(path.join(agC.dir(idC), 'llm')).filter(f => f.endsWith('-code.json')).length;
      assert.equal(calls, m.codeChunks, `số lượt code (${calls}) phải bằng số cụm (${m.codeChunks})`);
      assert.equal((body.match(/const\s+SCENES\s*=/g) || []).length, 1, 'SCENES phải đúng MỘT khối (nhân bản là cảnh trước bị nuốt): ' + (body.match(/const\s+SCENES\s*=/g) || []).length);
      const names = [...body.matchAll(/function\s+(s\d+)\s*\(/g)].map(x => x[1]);
      assert.equal(new Set(names).size, names.length, 'hàm cảnh trùng tên qua các cụm: ' + names.join(','));
      assert.ok(names.length >= 2, 'số hàm cảnh quá ít: ' + names.length);
      const reg = /const\s+SCENES\s*=\s*\[([\s\S]*?)\];/.exec(body);   // khối đóng trên dòng riêng (`\n];` ở body.js thật) HOẶC cùng dòng (`}];` — mock/examples)
      assert.ok(reg, 'body phải còn khối const SCENES sau khi ghép');
      const draw = [...reg[1].matchAll(/draw:\s*(s\d+)/g)].map(x => x[1]);
      assert.ok(draw.length >= 2, 'SCENES không đăng ký cảnh nào: ' + reg[1].slice(0, 120));
      draw.forEach(d => assert.ok(names.includes(d), `SCENES tham chiếu ${d} nhưng không cụm nào viết ra — video sẽ lỗi khi chạy`));
      assert.deepEqual(draw.filter((d, k) => draw.indexOf(d) !== k), [], 'SCENES đăng ký trùng hàm cảnh: ' + draw.join(','));
      assert.equal((body.match(/function\s+txt\s*\(/g) || []).length <= 1, true, 'helper dùng chung bị nhân bản qua các cụm');
      assert.equal(m.validation.ok, true, 'validate lỗi sau khi ghép cụm: ' + JSON.stringify(m.validation.errors).slice(0, 200));
      /* P0.2: bối cảnh cụm sau là BẢN TÓM TẮT (tên hàm + SCENES + mẫu ngắn), không phải nguyên văn code
         các cụm trước. Đo bằng dump, vì đây chính là chỗ build 20261012-142126 nổ 784.6k prompt token:
         mỗi cụm +21k token so với cụm một-mình, cụm 10 lên 193.8k. */
      const dumpsC = fs.readdirSync(path.join(agC.dir(idC), 'llm')).filter(f => /-code\.json$/.test(f)).sort()
        .map(f => JSON.parse(fs.readFileSync(path.join(agC.dir(idC), 'llm', f), 'utf8')));
      const charsOf = d => (d.messages || []).reduce((a, m) => a + String(m.content || '').length, 0);
      assert.ok(dumpsC.length >= 2, 'cần ít nhất hai cụm để đo bối cảnh: ' + dumpsC.length);
      const c1 = charsOf(dumpsC[0]);
      for (const [k, d] of dumpsC.entries()) {
        if (k === 0) continue;
        const all = (d.messages || []).map(m => String(m.content || '')).join('\n');
        assert.match(all, /ĐÃ VIẾT XONG/, `cụm ${k + 1} không nhận bản tóm tắt — model sẽ định nghĩa lại helper đã có`);
        assert.ok(/Hàm đang có:.*s1\b/.test(all), `cụm ${k + 1} không thấy danh sách hàm đã viết: ` + all.slice(all.indexOf('Hàm đang có'), 120));        assert.ok(charsOf(d) - c1 < 12000, `cụm ${k + 1} mang ${charsOf(d).toLocaleString('en')} ký tự, vượt cụm đầu ${((charsOf(d) - c1) / 1000).toFixed(1)}k — lịch sử code nguyên văn đang quay lại (mock: mỗi cụm ~18.5k ký tự)`);
      }
      assert.equal(dumpsC.every(d => (d.messages || []).length === 2), true,
        'mỗi cụm phải là MỘT hội thoại sạch (system + prompt), không tích luỹ qua các lượt: ' + dumpsC.map(d => (d.messages || []).length).join(','));
    });
  }
  await ag.edit(id, 'Đổi chữ by Anthropic thành bản đã chỉnh sửa');
  check('chỉnh sửa: áp dụng và vẫn hợp lệ', () => { assert.ok(fs.readFileSync(path.join(ag.dir(id), 'project.js'), 'utf8').includes('bản đã chỉnh sửa')); assert.equal(ag.meta(id).validation.ok, true); assert.equal(ag.meta(id).versions, 3); });
  {
    const o = await import('../src/orchestrator.mjs').catch(() => null);
    check('orchestrator: projectState/determineResume', () => {
      assert.ok(o, 'thiếu src/orchestrator.mjs');
      const st = o.projectState(ag, id);
      assert.ok(/Kịch bản: 6 cảnh/.test(st), 'state=' + st);
      assert.strictEqual(o.determineResume(ag, id), null, 'project đã đủ → null');
      const idR = ag.create('Test resume', { duration: 30, language: 'vi' });
      assert.strictEqual(o.determineResume(ag, idR), 'storyboard');
    });
  }
  {
    const { runAgentLoop } = await import('../src/orchestrator.mjs');
    const idA = ag.create('Video 30 giây giới thiệu Claude (agent)', { duration: 30, language: 'vi' });
    await runAgentLoop(ag, idA, {});
    const mA = ag.meta(idA);
    check('agent loop: happy path tới finish', () => {
      assert.equal(mA.mode, 'agent');
      assert.equal(mA.validation.ok, true);
      assert.ok(mA.agent.steps <= 20, 'steps=' + mA.agent.steps);
      assert.equal(mA.agent.actions.at(-1).tool, 'finish');
    });
  }
  {
    const idG = ag.create('Video 30 giây giới thiệu Claude (fallback)', { duration: 30, language: 'vi' });
    let mG;
    /* env phải ĐẶT BÊN TRONG ô độc quyền: nếu đặt trước rồi mới xếp hàng thì suốt thời gian chờ,
       mọi check song song khác cũng trông thấy kịch bản mock này. */
    await mockSlot(async () => { process.env.MOCK_AGENT = 'garbage'; try { await ag.generate(idG); mG = ag.meta(idG); } finally { delete process.env.MOCK_AGENT; } });
    check('agent loop: rác 3 lượt → fallback pipeline từ storyboard', () => {
      assert.equal(mG.mode, 'agent');
      assert.ok(mG.fallback && mG.fallback.from === 'storyboard', JSON.stringify(mG.fallback));
      assert.equal(mG.validation.ok, true);
    });
  }
  {
    /* BẰNG CHỨNG THẬT buộc phải sửa (Task 7, build 20261013-203317): model bước 1 trả MỘT CÂU HỎI intake
       hợp lệ ("chỉ hiểu Wi-Fi Mesh, hay quyết định và lắp?") — 147 ký tự, 0 tool_call — thì harness coi là
       thất bại ("Orchestrator kết thúc mà chưa hoàn tất") và bulldozer xuống pipeline: dựng cả video không
       có câu trả lời, đốt 199.161 token, rồi bị cổng xuất chặn vì +21,7 % và lawLeft 6. Câu hỏi vẫn nằm
       trong meta.chat (1 tin) — tức hệ thống HỎI rồi TỰ BỎ. Từ đây lượt hỏi là kết quả hợp lệ: dừng, chờ.
       CONTROL NGƯỢC đã có sẵn ở check 'rác 3 lượt' phía trên: text không có `?` vẫn phải fallback pipeline,
       nên đây không phải "mọi text đều được tha". */
    const oQ = await import('../src/orchestrator.mjs');
    check('intake: looksLikeQuestion — `?` thắng, câu trần thuật và rác KHÔNG thắng (control hai chiều)', () => {
      assert.equal(typeof oQ.looksLikeQuestion, 'function', 'thiếu looksLikeQuestion trong orchestrator.mjs');
      assert.equal(oQ.looksLikeQuestion('Video này chiếu cho ai xem, và sau khi xem xong bạn muốn họ làm gì?'), true);
      assert.equal(oQ.looksLikeQuestion('Bạn muốn **A**, hay **B**?'), true, 'dấu ? nằm sau marker markdown vẫn phải nhận ra');
      assert.equal(oQ.looksLikeQuestion('Xin lỗi, mình chưa hiểu yêu cầu của bạn.'), false, 'rác không được coi là câu hỏi — đó chính là đường fallback');
      assert.equal(oQ.looksLikeQuestion('Dựng xong rồi.'), false);
      assert.equal(oQ.looksLikeQuestion(''), false);
    });
    const idQ = ag.create('video 120 giây giải thích Wi-FiMesh cho người dùng phổ thông', { duration: 120, language: 'vi' });
    let mQ, errQ = null;
    await mockSlot(async () => {
      process.env.MOCK_AGENT = 'ask';
      try { mQ = await ag.generate(idQ); } catch (e) { errQ = e; } finally { delete process.env.MOCK_AGENT; }
    });
    check('intake: generate() dừng CHỜ câu trả lời — không fallback, không sinh kịch bản, không đốt tiền', () => {
      assert.equal(errQ, null, 'generate() không được ném khi model hỏi lại: ' + (errQ && errQ.message));
      assert.ok(!mQ.fallback, 'phải KHÔNG có fallback: ' + JSON.stringify(mQ.fallback));
      assert.equal(fs.existsSync(path.join(ag.dir(idQ), 'storyboard.json')), false, 'chưa trả lời mà đã sinh kịch bản = đúng cái đêm 13/10 đã làm');
      assert.ok(mQ.awaiting && /\?/.test(mQ.awaiting.question), 'meta.awaiting.question phải mang câu hỏi: ' + JSON.stringify(mQ.awaiting));
      assert.equal(mQ.status, 'awaiting_input', 'status phải nói rõ đang chờ người dùng, không phải created/needs_fix');
      assert.equal(mQ.chat.at(-1).text.includes('?'), true, 'câu hỏi phải nằm trong thread để UI in ra được');
      assert.equal((mQ.cost?.rounds || {}).storyboard || 0, 0, 'hỏi xong mà đã chạy storyboard là trả tiền cho video sai ý (build 13/10: 199k token)');
    });
  }
  {
    /* CLI là nơi câu hỏi CÓ GIÁ hay KHÔNG: `make` chạy một mình, không có UI để thấy thread. Nếu CLI không
       in câu hỏi và không có đường trả lời thì tính năng "hỏi lại" chỉ sống trong UI = chưa ship.
       Spawn CLI THẬT (không đọc chuỗi tĩnh) với mock đang chạy: env mock ports truyền xuống con,
       MOTION_ENV trỏ file không tồn tại để .env của máy phát triển không lọt vào. */
    const cliEnv = {
      ...process.env, MOTION_ENV: path.join(os.tmpdir(), 'motion-agent-selftest-noenv.env'),
      NINEROUTER_URL: `http://127.0.0.1:${lp}`, NINEROUTER_KEY: 'sk-mock', LLM_MODEL: '', LLM_CHAT_MODEL: '', LLM_CODE_MODEL: '',
      TTS_URL: `http://127.0.0.1:${tp}`, TTS_KEY: 'tts-mock', TTS_VOICE_ID: '', DEEPGRAM_URL: `http://127.0.0.1:${sp}`, DEEPGRAM_KEY: 'stt-mock',
      PROJECTS_DIR: cfg.projectsDir, CACHE_DIR: cfg.cacheDir, QA_PRESET: 'web',
    };
    /* PHẢI là spawn BẤT ĐỒNG BỘ: ba server mock chạy NGAY TRONG tiến trình selftest, mà spawnSync阻塞
       event loop của cha ⇒ con gọi HTTP là chết đói (đo: con in ra "Project: …" rồi treo tới timeout). */
    const run = args => new Promise(res => {
      const p = spawn(process.execPath, [path.join('bin', 'motion-agent.mjs'), ...args], { env: { ...cliEnv, MOCK_AGENT: process.env.MOCK_AGENT }, cwd: ROOT });
      let out = ''; const kill = setTimeout(() => p.kill('SIGKILL'), 120000);
      p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
      p.on('close', code => { clearTimeout(kill); res({ status: code, stdout: out }); });
    });
    let idC = '', outM = '', makeCode = -1;
    await mockSlot(async () => {
      process.env.MOCK_AGENT = 'ask';
      try { const r = await run(['make', 'video 120 giây giải thích Wi-FiMesh cho người dùng phổ thông', '--duration', '120']); outM = r.stdout; makeCode = r.status; idC = (outM.match(/^Project: (\S+)/m) || [])[1] || ''; } finally { delete process.env.MOCK_AGENT; }
    });
    check('CLI make: in đúng câu hỏi + chỉ đường trả lời, exit 0, và KHÔNG sinh kịch bản', () => {
      assert.ok(idC, 'phải in ra id project để trả lời; stdout: ' + outM.slice(0, 300));
      assert.equal(makeCode, 0, '`make` gặp lượt hỏi thì phải thoát 0 chứ không phải crash; stdout: ' + outM.slice(0, 300));
      assert.ok(/chiếu cho ai xem/.test(outM), 'câu hỏi của model phải hiện trong terminal: ' + outM.slice(0, 400));
      assert.ok(/motion-agent chat/.test(outM), 'phải chỉ đúng lệnh trả lời: ' + outM.slice(0, 400));
      assert.equal(fs.existsSync(path.join(ag.dir(idC), 'storyboard.json')), false, 'make mà vẫn dựng khi đang chờ trả lời là chưa sửa');
    });
    let outC = '', codeC = -1;
    await mockSlot(async () => {
      process.env.MOCK_AGENT = 'answer';
      try { const r = await run(['chat', idC, 'Mục đích: để họ tự quyết định có lắp Mesh cho nhà mình']); outC = r.stdout; codeC = r.status; } finally { delete process.env.MOCK_AGENT; }
    });
    check('CLI chat <id> "<trả lời>": nối hội thoại từ terminal và xoá trạng thái chờ', () => {
      assert.equal(codeC, 0, 'verb chat phải chạy được từ terminal; stdout: ' + outC.slice(0, 400));
      const mC = ag.meta(idC);
      assert.ok(!mC.awaiting, 'đã trả lời mà meta.awaiting còn treo là sai trạng thái: ' + JSON.stringify(mC.awaiting));
      assert.ok(/Project có 6 cảnh/.test(outC), 'phải in ra câu trả lời của model: ' + outC.slice(0, 400));
    });
  }
  {
    const { applyPatches, hasPatchBlock } = await import('../src/patch.mjs').catch(() => ({ applyPatches: undefined, hasPatchBlock: undefined })); // lệch plan: catch để thiếu module thành FAIL của check, không chết cả suite
    check('patch: áp đúng find/replace; hỏng một patch → bỏ toàn bộ', () => {
      assert.ok(typeof applyPatches === 'function', 'thiếu src/patch.mjs');
      assert.ok(typeof hasPatchBlock === 'function', 'thiếu hasPatchBlock — không phân biệt được patch lệch với code đầy đủ');
      assert.equal(hasPatchBlock('Sửa:\n```json\n{"patches":[{"find":"a","replace":"b"}]}\n```'), true, 'phải nhận ra khối patch');
      assert.equal(hasPatchBlock('```js\nconst a=1;\n```'), false, 'khối code không phải patch');
      assert.equal(hasPatchBlock('chào bạn'), false, 'text thuần không phải patch');
      const body = 'const a=1;\nctx.arc(NaN,10,5,0,7);\nconst b=2;';
      const ok = applyPatches(body, 'Sửa:\n```json\n{"patches":[{"find":"ctx.arc(NaN,10,5,0,7);","replace":"ctx.arc(10,10,5,0,7);"}]}\n```');
      assert.ok(ok && ok.includes('ctx.arc(10,10,5,0,7);') && ok.includes('const a=1;'), 'patch sai: ' + ok);
      assert.equal(applyPatches(body, '```json\n{"patches":[{"find":"KHÔNG TỒN TẠI","replace":"x"}]}\n```'), null, 'find không khớp phải null');
      assert.equal(applyPatches(body, '```json\n{"patches":[{"find":"const","replace":"x"}]}\n```'), null, 'khớp nhiều chỗ phải null');
      assert.equal(applyPatches(body, '```js\nconst a=1;\n```'), null, 'full code phải null (nhả về đường cũ)');
      assert.equal(applyPatches(body, 'chào bạn không có gì hết'), null, 'không có json phải null');
    });
  }
  {
    const { chatHistory, chatTranscript } = await import('../src/agent.mjs');
    check('chat: schema tin nhắn + normalize meta.chat project cũ', () => {
      const idC = ag.create('Video chat thử', { duration: 30, language: 'vi' });
      ag.chatSay(idC, 'Model nói: mình dựng 6 cảnh nhé.');
      const t = chatHistory(ag.meta(idC));
      assert.equal(t.length, 1); assert.equal(t[0].role, 'agent'); assert.equal(t[0].kind, 'say');
      assert.ok(/mình dựng 6 cảnh/.test(ag.meta(idC).chat[0].text));
      assert.equal(chatTranscript(t).startsWith('agent: '), true);
      // project cũ chỉ có {instruction, at, ok} + agent.actions → thread vẫn đọc được
      const legacy = { chat: [{ instruction: 'đổi nền cảnh 2', at: 'x', ok: true }], agent: { actions: [{ tool: 'revise_project', why: 'w', ok: true, note: 'n' }] }, updatedAt: 'y' };
      const L = chatHistory(legacy);
      assert.equal(L[0].role, 'user'); assert.equal(L[0].text, 'đổi nền cảnh 2');
      assert.equal(L[1].role, 'agent'); assert.equal(L[1].tools[0].tool, 'revise_project');
      // cắt: 60 tin, text ≤ 2000, transcript ≤ 12 tin
      const many = Array.from({ length: 70 }, (_, i) => ({ role: 'user', text: 'm' + i }));
      ag.saveMeta(idC, { chat: many }); assert.equal(ag.chatAppend(idC, { role: 'user', text: 'cuối' }).length, 60);
      ag.chatSay(idC, 'abc'.repeat(700)); assert.ok(ag.meta(idC).chat.at(-1).text.length <= 2000);
      assert.equal(chatTranscript(chatHistory(ag.meta(idC))).split('\n').length, 12);
      assert.equal(ag.cancel(idC), true); assert.equal(ag.cancelled(idC), true);
    });
  }
  {
    const { runAgentLoop } = await import('../src/orchestrator.mjs');
    const idP = ag.create('Video 30 giây giới thiệu Claude (patch)', { duration: 30, language: 'vi' });
    let mP;
    await mockSlot(async () => { process.env.MOCK_PATCH = '1'; try { await runAgentLoop(ag, idP, {}); mP = ag.meta(idP); } finally { delete process.env.MOCK_PATCH; } });
    check('agent loop: repair trả patch JSON → áp đúng chỗ, vẫn PASS', () => {
      assert.equal(mP.validation.ok, true, 'validation=' + JSON.stringify(mP.validation?.errors || []).slice(0, 200));
      assert.equal(mP.patched, true, 'meta.patched !== true — patch chưa từng được dùng');
    });
  }
  {
    /* Hồi quy thật (project 20261010-072622-xin-chao): model trả patch mà "find" lệch → code cũ bị thay
       bằng khối JSON, validate vòng sau báo lỗi cú pháp và đốt một lượt sửa. */
    const idQ = ag.create('Video 30 giây giới thiệu Claude (patch lệch)', { duration: 30, language: 'vi' });
    await ag.generate(idQ);                                  // project sạch: validate PASS
    const good = fs.readFileSync(path.join(ag.dir(idQ), 'body.js'), 'utf8');
    ag._writeProject(idQ, good.replace('const sp=E.back(seg(t,.25,.6));', 'const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);'), 'test: cố ý gây NaN');
    let repQ = null, errQ = null;
    await mockSlot(async () => {
      process.env.MOCK_PATCH = 'miss';
      /* P0: lượt sửa KHÔNG còn nhận hội thoại của caller — chữ ký là stageValidate(id, {repairs}).
         Hành vi cũ (dùng chung một mảng messages, push thêm câu hỏi mỗi vòng) khiến vòng 2 mang theo
         prompt codegen của từng cụm + mọi bản code cũ: build 20261012-122209 đo 430.9k token repair
         = 55 % lượng vào cả build. Bằng chứng đo từ dump, không từ lời kể. */
      try { repQ = await ag.stageValidate(idQ, { repairs: 2 }); }
      catch (e) { errQ = e; } finally { delete process.env.MOCK_PATCH; }
    });
    check('repair: patch lệch → GIỮ code + hỏi lại, không ghi JSON vào project.js', () => {
      assert.ok(!errQ, 'stageValidate không được chết: ' + errQ?.message);
      const body = fs.readFileSync(path.join(ag.dir(idQ), 'body.js'), 'utf8'), proj = fs.readFileSync(path.join(ag.dir(idQ), 'project.js'), 'utf8');
      assert.ok(!/"patches"/.test(body) && !/"patches"/.test(proj), 'khối patch JSON bị ghi vào code: ' + body.slice(0, 120));
      assert.ok(!/```/.test(proj), 'markdown bị ghi vào project.js');
      assert.equal(repQ.ok, true, 'không sửa xong: ' + JSON.stringify(repQ.errors).slice(0, 200));
      const n = fs.readdirSync(path.join(ag.dir(idQ), 'llm')).filter(f => f.endsWith('-repair.json')).length;
      assert.ok(n >= 2, 'phải hỏi model lại ≥2 lượt (patch lệch → hỏi lại), quan sát=' + n);
      assert.ok(logs.some(l => /Patch không khớp/.test(l)), 'thiếu log báo patch lệch');
      /* P0, hai chiều: mỗi lượt sửa dựng lại context từ body.js (lịch sử codegen bị BỎ) nhưng code hiện
         tại PHẢI còn — nếu model sửa mà không thấy code là bệnh cũ của build 150604 (trả {"patches":[]}
         vì hội thoại chỉ có cảnh báo). */
      const dumpsQ = fs.readdirSync(path.join(ag.dir(idQ), 'llm')).filter(f => /-repair\.json$/.test(f))
        .map(f => JSON.parse(fs.readFileSync(path.join(ag.dir(idQ), 'llm', f), 'utf8')));
      for (const [i, d] of dumpsQ.entries()) {
        const ms = d.messages || [];
        assert.ok(String(ms[1]?.content || '').startsWith('Code hiện tại (sau header)'), `lượt sửa #${i + 1} không nạp body.js hiện tại: ` + String(ms[1]?.content).slice(0, 80));
        const copies = ms.filter(m => /function s1\b/.test(String(m.content))).length;
        assert.equal(copies, 1, `lượt sửa #${i + 1} mang ${copies} bản code — mỗi vòng phải dựng lại context từ body.js hiện tại (build 20261012-122209: 430.9k token repair = 55 % cả build)`);
        assert.ok(!ms.some(m => /Kịch bản \+ thời điểm đã khoá/.test(String(m.content))), `lượt sửa #${i + 1} mang theo prompt codegen (lịch sử nhiều cụm) — phải dựng lại context từ body.js`);
        /* Một lượt sửa có tối đa HAI lần hỏi (patch không khớp → đòi lại), nên hội thoại không được
           vượt 6 tin. Lịch sử codegen kiểu cũ cộng thêm ~2 tin/mỗi lượt sửa → con số này bắt được. */
        assert.ok(ms.length <= 6, `hội thoại sửa vượt ${ms.length} tin — đang tích luỹ qua các lượt: ` + ms.map(m => m.role + ':' + String(m.content).length).join(', '));
      }
      /* Sổ chi phí (P0): đo từ usage của CHÍNH lời gọi, đếm RIÊNG vòng tự sửa. */
      const costQ = ag.meta(idQ).cost;
      assert.ok(costQ && costQ.into > 0, 'meta.cost.into chưa được ghi: ' + JSON.stringify(costQ));
      assert.ok((costQ.selfRepair || 0) > 0, 'meta.cost.selfRepair chưa đếm vòng repair: ' + JSON.stringify(costQ));
      assert.ok((costQ.rounds?.repair || 0) >= 2, 'phải đếm số lượt theo vai (2 lượt sửa ở đây): ' + JSON.stringify(costQ.rounds));
    });
  }
  {
    /* Hồi quy thật, xảy ra ngay trong vòng sửa luật trên build 150604: model trả VĂN XUÔI ("gửi giúp nội dung
       project.js quanh dòng 66") thay vì code. extractCode không thấy khối ```js thì trả nguyên câu chữ, và
       bên gọi ghi thẳng vào project.js → validate báo dự án lỗi → hoàn tác, mất luôn lượt sửa. */
    const { CODEGEN_SYSTEM } = await import('../src/prompts.mjs');
    const idR = ag.create('Video 30 giây giới thiệu Claude (van xoi)', { duration: 30, language: 'vi' });
    await ag.generate(idR);
    const goodR = fs.readFileSync(path.join(ag.dir(idR), 'body.js'), 'utf8');
    ag._writeProject(idR, goodR.replace('const sp=E.back(seg(t,.25,.6));', 'const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);'), 'test: cố ý gây NaN');
    let repR = null, errR = null;
    await mockSlot(async () => {
      process.env.MOCK_PROSE = '1';
      try { repR = await ag.stageValidate(idR, { repairs: 2 }); }
      catch (e) { errR = e; } finally { delete process.env.MOCK_PROSE; }
    });
    check('repair: model trả văn xuôi → GIỮ code + hỏi lại, không ghi lời nói vào project.js', async () => {
      assert.ok(!errR, 'stageValidate không được chết: ' + errR?.message);
      const proj = fs.readFileSync(path.join(ag.dir(idR), 'project.js'), 'utf8');
      assert.ok(!/Mình sẽ kiểm tra|Bạn gửi giúp/.test(proj), 'văn xuôi bị ghi vào project.js: ' + proj.slice(0, 140));
      assert.ok(logs.some(l => /không phải code/.test(l)), 'thiếu log chặn văn xuôi (không có lời nào trong log)');
      assert.equal(repR.ok, true, 'hỏi lại xong mà không sửa được: ' + JSON.stringify(repR.errors).slice(0, 180));
      const { looksLikeCode } = await import('../src/agent.mjs');
      assert.ok(!looksLikeCode('Mình sẽ kiểm tra project.js và chỉ đề xuất patch cho các lỗi được nêu, giữ nguyên thoại và thời lượng cảnh.'), 'văn xuôi mà looksLikeCode coi là code → vẫn ghi vào project.js');
      assert.ok(looksLikeCode('const a=1;\nfunction f(t){ return a*t; }\n'), 'code hợp lệ mà looksLikeCode từ chối → mất lượt sửa thật');
    });
  }
  {
    /* RAIL CHỐNG VÒNG SỬA VÔ ÍCH (13/10). Nguồn số: build thật 20261013-074913 (model gemini-3.8-flash-high)
       có 5 lượt repair và dump llm/ chứa HAI lần "Patch không khớp"; lượt 3 và 5 mang 63.942 / 67.148 token
       vào cho CÙNG một lỗi. Bản chất: nếu lượt sửa KHÔNG ghi gì lên đĩa thì disk không đổi → validate lại
       tất yếu trả đúng lỗi cũ → lượt sửa kế lại trả đúng patch cũ. Vòng đó chỉ dừng vì đụng trần ngân sách
       P0 (selfRepair 332.348 > 250.000) chứ không phải vì nó tiến. */
    const brk = s => s.replace('const sp=E.back(seg(t,.25,.6));', 'const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);');
    const idDead = ag.create('Video 30 giây giới thiệu Claude (patch khong bao gio khop)', { duration: 30, language: 'vi' });
    await ag.generate(idDead);
    const broken = brk(fs.readFileSync(path.join(ag.dir(idDead), 'body.js'), 'utf8'));
    ag._writeProject(idDead, broken, 'test: cố ý gây NaN');
    let repDead = null, errDead = null;
    await mockSlot(async () => {
      process.env.MOCK_PATCH = 'dead';
      try { repDead = await ag.stageValidate(idDead, { repairs: 3 }); }
      catch (e) { errDead = e; } finally { delete process.env.MOCK_PATCH; }
    });
    check('rail chống vòng sửa vô ích: lượt không ghi gì → dừng ngay, không đốt lượt sau', () => {
      assert.ok(!errDead, 'stageValidate không được chết: ' + errDead?.message);
      const n = fs.readdirSync(path.join(ag.dir(idDead), 'llm')).filter(f => f.endsWith('-repair.json')).length;
      assert.equal(n, 2, 'patch luôn lệch → MỘT vòng sửa (tối đa 2 lần hỏi trong _askRepair) là đủ bằng chứng; quan sát=' + n + ' lượt repair — vẫn đang validate lại và hỏi lại trên code không đổi');
      const rail = ag.meta(idDead).repairRail;
      assert.ok(rail && rail.stopped, 'thiếu meta.repairRail {stopped:true}: ' + JSON.stringify(rail));
      assert.equal(rail.at, 1, 'phải dừng ở vòng sửa 1 (repairs=3): ' + JSON.stringify(rail));
      assert.equal(rail.reason, 'patch-lech', 'reason phải nói rõ là patch không khớp: ' + JSON.stringify(rail));
      assert.ok(logs.some(l => /RAIL:/.test(l) && /không thay đổi code/.test(l)), 'thiếu dòng RAIL trong nhật ký');
      assert.equal(fs.readFileSync(path.join(ag.dir(idDead), 'body.js'), 'utf8'), broken, 'rail phải DỪNG chứ không được sửa code thành thứ khác');
      assert.equal(repDead.ok, false, 'project vẫn lỗi là đúng — rail không được giả vờ đã sửa');
    });
    /* CONTROL CHIỀU NGƯỢC: khi lượt sửa THAY ĐỔI code thì rail PHẢI im, nếu không nó cắt luôn đường sửa
       hợp lệ (chính là đường mà check 'repair: patch lệch' phía trên đang dựa vào). */
    const idOk = ag.create('Video 30 giây giới thiệu Claude (patch lech mot lan roi sua duoc)', { duration: 30, language: 'vi' });
    await ag.generate(idOk);
    ag._writeProject(idOk, brk(fs.readFileSync(path.join(ag.dir(idOk), 'body.js'), 'utf8')), 'test: cố ý gây NaN');
    let repOk = null;
    await mockSlot(async () => {
      process.env.MOCK_PATCH = 'miss';
      try { repOk = await ag.stageValidate(idOk, { repairs: 3 }); } finally { delete process.env.MOCK_PATCH; }
    });
    check('rail chống vòng sửa vô ích — chiều ngược: sửa có kết quả thì không được chặn', () => {
      assert.equal(repOk.ok, true, 'đường sửa hợp lệ bị hỏng: ' + JSON.stringify(repOk?.errors || []).slice(0, 180));
      const rail = ag.meta(idOk).repairRail;
      assert.ok(!rail || !rail.stopped, 'rail bắn cả khi code đã đổi: ' + JSON.stringify(rail));
    });
  }
  {
    const { runAgentLoop } = await import('../src/orchestrator.mjs'); // lệch plan: khối rail dùng lại binding — const của khối happy không thấy được qua scope
    const idR = ag.create('Video 30 giây giới thiệu Claude (rail)', { duration: 30, language: 'vi' });
    let mR;
    await mockSlot(async () => { process.env.MOCK_AGENT = 'rail'; try { await runAgentLoop(ag, idR, {}); mR = ag.meta(idR); } finally { delete process.env.MOCK_AGENT; } });
    check('agent loop: rail chặn render sớm rồi tự đi tiếp', () => {
      assert.equal(mR.validation.ok, true);
      assert.ok(mR.agent.actions.some(a => a.ok === false && /RAIL/.test(a.note)), 'không thấy action bị RAIL');
    });
  }
  {
    const agP = new Agent({ ...cfg, mode: 'pipeline' }, { log: m => logs.push(m) });
    const idP = agP.create('Video 30 giây giới thiệu Claude (pipeline)', { duration: 30, language: 'vi' });
    await agP.generate(idP);
    check('pipeline mode: hành vi cũ nguyên vẹn, không ghi mode', () => {
      assert.equal(agP.meta(idP).validation.ok, true);
      assert.equal(agP.meta(idP).mode, undefined);
    });
  }
  const call = label => { const f = fs.readdirSync(path.join(ag.dir(id), 'llm')).find(x => x.endsWith(`-${label}.json`)); return JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'llm', f), 'utf8')); };
  check('camera + SFX: cam/K.riser có trong runtime, prompt codegen dạy dùng', () => {
    const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
    assert.ok(rt.includes('R.cam =') && rt.includes('K.riser') && rt.includes('K.punch') && rt.includes('K.shimmer'), 'runtime thiếu cam/SFX preset');
    const cp = call('code').messages[1].content;
    assert.ok(cp.includes('cam(t,') && cp.includes('riser') && cp.includes('Camera'), 'prompt codegen chưa dạy camera/SFX');
  });
  {
    const { makeHeader } = await import('../src/timeline.mjs');
    const { codegenPrompt, storyboardPrompt } = await import('../src/prompts.mjs');
    const sbM = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8')), tlM = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'timeline.json'), 'utf8'));
    check('captions: runtime vẽ phụ đề ngoài camera, header ghi captions', () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      assert.ok(rt.includes('_captions'), 'runtime thiếu lớp _captions');
      const dm = /drawAt\(T[^]*?\n  \}/.exec(rt);
      assert.ok(dm && dm[0].indexOf('_captions') < dm[0].indexOf('_hud'), 'drawAt phải gọi _captions trước _hud');
      const hd = makeHeader({ title: 'x', hud: 'x', font: 'Unbounded', tl: tlM });
      assert.ok(hd.includes('"captions"'), 'makeHeader thiếu captions trong PROJECT');
      assert.ok(hd.includes('"intensity"'), 'makeHeader thiếu PROJECT.intensity — cổng thứ bậc (cú level 5 đặt sai cảnh) không có dữ liệu để đo');
      const hdOld = makeHeader({ title: 'x', hud: 'x', font: 'Unbounded', tl: { ...tlM, scenes: tlM.scenes.map(s => ({ ...s, intensity: undefined })) } });
      assert.ok(!hdOld.includes('"intensity"'), 'project cũ không có intensity vẫn bị nhét mảng — cổng thứ bậc sẽ dương giả');
      assert.ok(!codegenPrompt({ sb: sbM, tl: tlM, header: '' }).includes('helper (cap'), 'codegenPrompt còn dạy viết helper cap');
      assert.ok(/TUYỆT ĐỐI không định nghĩa `cap\(\)`/.test(codegenPrompt({ sb: sbM, tl: tlM, header: '' })), 'codegenPrompt thiếu lệnh cấm tự vẽ phụ đề');
    });
    check('camera: API 4 tham số + bảng động cơ + ngân sách nhấn trong prompt, hết rubric toàn lệnh cấm', () => {
      const cp = codegenPrompt({ sb: sbM, tl: tlM, header: '' });
      assert.ok(cp.includes('cam(t, keys, draw, opts)'), 'thiếu lệnh bọc cảnh vào cam 4 tham số');
      assert.ok(!cp.includes('TỐI ĐA MỘT chuyển động camera mỗi cảnh'), 'rubric cũ (toàn lệnh cấm, không có động cơ) còn sót');
      for (const s of ['Camera locked', 'NGÂN SÁCH NHẤN', 'zero hits', 'M.spring']) assert.ok(cp.includes(s), 'tay nghề thiếu ' + s);
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      for (const s of ['cam(t, keys, draw, opts)', 'opts.hits', 'opts.handheld', 'khuỵu anticipation']) assert.ok(api.includes(s), 'runtime-api thiếu tài liệu cam: ' + s);
      assert.ok(api.includes('rot` theo **ĐỘ**'), 'runtime-api không nói rot tính theo độ');
      assert.ok(api.includes("Đừng đặt tên biến là `R`"), 'runtime-api chưa dạy bẫy che R (const R = bán kính làm s4 nổ TDZ)');
    });
    check('kịch bản: schema on/sfx/bgm/style/design_system chảy tới prompt codegen', () => {
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      for (const s of ['"on"', 'design_system', '"sfx"', '"bgm"', '"style"']) assert.ok(sp.includes(s), 'storyboardPrompt thiếu ' + s);
      const cp = codegenPrompt({ sb: sbM, tl: tlM, header: '' });
      for (const s of ['CUE-ON-GIA', 'CUE-SFX-GIA', 'CUE-BGM-GIA', 'CUE-STYLE-GIA', 'CUE-DESIGN-GIA']) assert.ok(cp.includes(s), 'codegenPrompt mất ' + s);
    });
    check('truyện: motif/beat/number/metaphor chảy tới codegen + tài liệu phong cách được bơm', () => {
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      for (const s of ['"motif"', '"beat"', '"number"', '"metaphor"', 'hook-paradox', 'danh sách tính năng', 'à, ra là vậy', 'Bảy thành phần của một explainer thắng']) assert.ok(sp.includes(s), 'storyboardPrompt thiếu ' + s);
      const sb3 = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8'));
      assert.equal(sb3.motif, 'CUE-MOTIF-GIA', 'normalizeStoryboard làm mất motif');
      assert.ok(sb3.scenes.every(sc => sc.beat && sc.number && sc.metaphor), 'normalizeStoryboard làm mất beat/number/metaphor');
      const cp3 = codegenPrompt({ sb: sb3, tl: tlM, header: '' });
      for (const s of ['CUE-MOTIF-GIA', 'CUE-SO-GIA-1', 'CUE-ANDU-GIA', 'hook-paradox', 'Truyện:']) assert.ok(cp3.includes(s), 'codegenPrompt mất ' + s);
    });
    check('luận điểm + cung: thesis/arc sống từ schema tới codegen, không chỉ là chữ dạy', async () => {
      const { normalizeStoryboard } = await import('../src/agent.mjs');
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      /* Schema + quy tắc. 'danh sách tính năng' là cụm bị MẤT trong bản Haiku (rule 13 viết lại) và
         làm đỏ check 'truyện:' — ở đây nó là assert chủ đích, không phải tình cờ. */
      for (const s of ['"thesis"', '"arc"', '0. Chốt "thesis" và "arc" TRƯỚC mọi cảnh',
        '21. Mỗi cảnh thêm đúng MỘT ý mới', '22. Tên chủ thể (sản phẩm, công cụ, khái niệm) viết GIỐNG NHAU',
        '23. Trước khi trả JSON, tự trả lời năm câu ở mục 8', 'danh sách tính năng',
        '## 0. Trước khi chia cảnh: luận điểm và cung', '## 8. Tự kiểm trước khi nộp kịch bản'])
        assert.ok(sp.includes(s), 'prompt kịch bản thiếu: ' + s);
      /* Câu thoại phải là CÂU, không phải nhãn — hai quy tắc sửa đồng thời một triệu chứng. */
      assert.match(sp, /Mỗi câu là một câu nói đầy đủ/, 'quy tắc 3 chưa đổi sang câu nói đầy đủ');
      assert.match(sp, /Cảnh đầu = hook: tên chủ thể/, 'quy tắc 2 chưa bắt cảnh 1 nêu tên chủ thể');
      /* normalizeStoryboard là whitelist: không thêm vào đây thì model có trả đúng cũng bị ném. */
      const raw = { scenes: [{ name: 'a', lines: [{ text: 'một hai ba' }] }, { name: 'b', lines: [{ text: 'bốn năm sáu' }] }], palette: {}, design_system: 'd', motif: 'm',
        thesis: 'T'.repeat(300), arc: ['  bước 1  ', '', 'B'.repeat(200), ...Array.from({ length: 8 }, (_, i) => 'x' + i)] };
      const nt = normalizeStoryboard(raw, { fonts: ['Unbounded'], language: 'vi' });
      assert.equal(nt.thesis.length, 240, 'thesis phải cắt về 240: ' + nt.thesis.length);
      assert.equal(nt.arc.length, 6, 'arc phải cắt về 6 bước: ' + nt.arc.length);
      assert.equal(nt.arc[0], 'bước 1', 'arc phải trim từng mục: ' + JSON.stringify(nt.arc[0]));
      assert.equal(nt.arc[1].length, 160, 'mục arc cắt về 160: ' + nt.arc[1].length);
      assert.equal(normalizeStoryboard({ scenes: raw.scenes, palette: {}, design_system: 'd' }, { fonts: ['Unbounded'] }).arc.length, 0, 'arc không phải mảng mà thành danh sách bịa');
      /* Flow THẬT (project mock dựng ở đầu suite, không gọi LLM thêm lần nào):
         model trả → normalize giữ → storyboard.json có → stageStoryboard in nhật ký → codegen đọc. */
      const sb9 = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8'));
      assert.ok(String(sb9.thesis).startsWith('CUE-LUAN-GIA'), 'normalizeStoryboard làm mất thesis: ' + JSON.stringify(sb9.thesis));
      assert.ok(sb9.arc.includes('CUE-CUNG-1'), 'normalizeStoryboard làm mất arc: ' + JSON.stringify(sb9.arc));
      assert.ok(logs.some(l => l.startsWith('Luận điểm: ') && l.includes('CUE-LUAN-GIA') && l.includes('CUE-CUNG-1')),
        'stageStoryboard không in luận điểm + cung vào nhật ký project (người dùng không thấy kịch bản đã chốt gì)');
      const cp9 = codegenPrompt({ sb: sb9, tl: tlM, header: '' });
      assert.ok(/LUẬN ĐIỂM/.test(cp9) && cp9.includes('CUE-LUAN-GIA'), 'codegenPrompt không nhận luận điểm — trường chỉ để trang trí');
      assert.ok(cp9.includes('CUE-CUNG-1') && cp9.includes('CUNG:'), 'codegenPrompt không nhận cung — coder không biết mạch lập luận');
      /* cung rỗng thì dòng CUNG phải biến mất chứ không in "CUNG: " suông */
      const cp9b = codegenPrompt({ sb: { ...sb9, arc: [] }, tl: tlM, header: '' });
      assert.ok(!/CUNG: /.test(cp9b), 'arc rỗng mà vẫn in dòng CUNG: ' + (cp9b.match(/CUNG: .*/) || [])[0]);
    });
    check('thiết kế: design_system là tuyên ngôn trường phái, chảy tới codegen', async () => {
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      assert.ok(sp.includes('TUYÊN NGÔN THIẾT KẾ'), 'storyboardPrompt chưa đòi tuyên ngôn thiết kế');
      for (const s of ['tên trường phái', 'không gian & hình khối', 'màu & chất liệu', 'thị giác thứ bậc']) assert.ok(sp.includes(s), 'thiếu khía cạnh của tuyên ngôn: ' + s);
      const cp4 = codegenPrompt({ sb: { ...sbM, design_system: 'Brutalist Joy — 5 khía cạnh' }, tl: tlM, header: '' });
      assert.ok(cp4.includes('TUYÊN NGÔN THIẾT KẾ') && cp4.includes('trường phái, không phải gợi ý'), 'codegenPrompt không nâng design_system thành bắt buộc');
      /* Ba cổng điểm ảnh phải được DẠY ở cả hai nơi: prompt codegen (biết mình bị đo) và qualityRepairPrompt
         (biết cách sửa). Thiếu một là model bị đo mà không hiểu, hoặc hiểu mà không biết sửa ở đâu. */
      /* Sáu cổng điểm ảnh phải được DẠY ở cả hai nơi: prompt codegen (biết mình bị đo) và qualityRepairPrompt
         (biết cách sửa). Thiếu một là model bị đo mà không hiểu, hoặc hiểu mà không biết sửa ở đâu.
         13/10 thêm CHỮ BỊ UI CHE (P3 ca 2) — danh sách cũ chỉ ba tên nên hai luật P2 từng bị xoá khỏi
         prompt mà check vẫn xanh. */
      const GATES = ['CẮT CỤT', 'ĐÈ NHAU', 'dải phụ đề che', 'KHUNG TRỐNG', 'ĐÈ ĐỒ HOẠ', 'CHỮ BỊ UI CHE'];
      assert.ok(GATES.every(k => cp4.includes(k)), 'codegenPrompt chưa nêu đủ sáu cổng đo chữ: ' + GATES.filter(k => !cp4.includes(k)).join(','));
      const rtApi5 = fs.readFileSync('src/prompts/runtime-api.md', 'utf8');
      /* Trước 13/10 tài liệu ghi lề CỨNG (`x ∈ [W*.04, W*.96]`, `y ∈ [H*.06, H*.84]`) — đó là số của RIÊNG
         khung ngang, trong khi vùng app đè theo format (TikTok 12/20/6). Số bây giờ sống trong PROJECT
         (`ui` = vùng app đè thật, có máy đo; `safe` = lề thiết kế), nên tài liệu phải DẠY ĐỌC HAI TRƯỜNG đó
         chứ không chép một bộ số. Assert đổi theo cơ chế, giữ nguyên ý "model không được đoán lề".
         (KHUNG TRỐNG/ĐÈ ĐỒ HOẠ không thuộc câu này — đó là luật hộp và tương phản, không phải lề chữ.) */
      const TEXT_GATES = ['CẮT CỤT', 'ĐÈ NHAU', 'dải phụ đề che', 'CHỮ BỊ UI CHE'];
      assert.ok(/Vùng an toàn chữ/.test(rtApi5) && /PROJECT\.ui/.test(rtApi5) && /PROJECT\.safe/.test(rtApi5) && TEXT_GATES.every(k => rtApi5.includes(k)),
        'runtime-api chưa nêu đủ bốn cổng lề chữ + hai trường số đo — model sẽ đoán lề: ' + TEXT_GATES.filter(k => !rtApi5.includes(k)).join(','));
      const { qualityRepairPrompt: qrp5 } = await import('../src/prompts.mjs');
      const qp5 = qrp5(['Cảnh 1: hai chữ ĐÈ NHAU (đo điểm ảnh) — "A" tại project.js:9 và "B" tại project.js:10 cùng tô lên 5000 px (= 40% vết mực của chữ nhỏ hơn)'], 6, 30);
      assert.match(qp5, /ĐÈ NHAU/, 'qualityRepairPrompt thiếu luật chữ đè nhau');
      assert.ok(sbM.design_system.length <= 900, 'trần ký tự của design_system thay đổi — kiểm tra lại normalizeStoryboard');
    });
    check('màu: palette là placeholder trong schema + cổng chống trùng màu hỏi lại đúng một lần', async () => {
      const { paletteClash } = await import('../src/agent.mjs');
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      assert.ok(!sp.includes('#14101F'), 'storyboardPrompt vẫn nhét bảng màu mẫu vào schema — model sẽ bê nguyên bộ đó (lỗi 9/9 project)');
      assert.ok(sp.includes('#RRGGBB'), 'palette trong schema phải là placeholder');
      assert.ok(/CHỮ KÝ THỊ GIÁC/.test(sp), 'thiếu quy tắc chọn bảng màu theo đề tài');
      const sp2 = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube', avoid: [{ title: 'Video A', hexes: ['#0B2F4A', '#F2FFF9', '#00C48C'] }] });
      assert.ok(sp2.includes('#0B2F4A') && /cấm lặp lại/.test(sp2), 'danh sách bảng màu đã dùng không chảy tới prompt');
      const same5 = { ink: '#0b2f4a', paper: '#F2FFF9', accent1: '#00C48C', accent2: '#FFD166', accent3: '#EF476F' };
      assert.equal(paletteClash(same5, [{ palette: same5, title: 'A' }]).same, 5, 'trùng nguyên bộ phải bị bắt');
      assert.equal(paletteClash({ ink: '#111111', paper: '#222222', accent1: '#333333', accent2: '#FFD166', accent3: '#EF476F' }, [{ palette: same5 }]), null, '2/5 mã trùng chưa phải lặp lại — không được hỏi lại vặt');
      /* cổng chạy thật, trong thư mục projects riêng để check song song không đẩy project khác khỏi cửa sổ 3 */
      const agP = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-pal-')) }, { log: m => logs.push(m) });
      const sb1 = await agP.stageStoryboard(agP.create('Video MOCK-MAU-CU thứ nhất', { duration: 30, language: 'vi' }));
      assert.equal(sb1.palette.ink, '#14101F', 'kịch bản thử nghiệm phải khớp màu mẫu');
      const n = logs.length;
      const sb2 = await agP.stageStoryboard(agP.create('Video MOCK-MAU-CU thứ hai', { duration: 30, language: 'vi' }));
      assert.notEqual(sb2.palette.ink, sb1.palette.ink, 'cổng trùng màu đã không đổi bảng màu: ' + JSON.stringify(sb2.palette));
      assert.ok(logs.slice(n).some(l => /Bảng màu trùng/.test(l)), 'thiếu log nêu lý do hỏi lại: ' + JSON.stringify(logs.slice(n)));
    });
    check('style: cổng chống trùng TRƯỜNG PHÁI bắn đúng hai chiều, hỏi lại đúng một lần', async () => {
      const { styleClash } = await import('../src/agent.mjs');
      assert.ok(styleClash('swiss_grid', [{ style: 'swiss_grid', title: 'A' }]), 'trùng nhãn mà không bị bắt');
      assert.equal(styleClash('blueprint', [{ style: 'swiss_grid', title: 'A' }]), null, 'khác nhãn mà vẫn bắn — sẽ hỏi lại vặt');
      assert.equal(styleClash('', [{ style: 'swiss_grid', title: 'A' }]), null, 'project chưa có style_id không được tính là trùng');
      const spS = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube', avoid: [{ title: 'Video A', style: 'swiss_grid', hexes: ['#0B2F4A'], design: 'Swiss Tech Explainer là trườ' }] });
      assert.ok(/Chữ ký thị giác/.test(spS) && spS.includes('swiss_grid'), 'danh sách style đã dùng không chảy tới prompt');
      assert.ok(/style_id` là chữ ký của CẢ video/.test(spS), 'thiếu quy tắc xoay trường phái trong prompt kịch bản');
      /* Cổng chạy thật trên project thật. Mock chốt nhãn bằng khoá `style=` trong brief (không dùng env:
         env toàn cục trong khi các check chạy song song — bản đầu của check này đỏ vì ăn log của check khác).
         Ba project dùng ba bảng màu khác nhau (khoá `pal=`) để cổng MÀU không xen vào cổng STYLE. */
      const agS = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-style-')) }, { log: () => {} });
      const idA = agS.create('Video STYLE-A style=swiss_grid pal=0', { duration: 30, language: 'vi' });
      const sA = await agS.stageStoryboard(idA);
      assert.equal(sA.style_id, 'swiss_grid', 'mock phải chốt đúng nhãn mà brief yêu cầu');
      assert.equal(agS.meta(idA).styleLaw, undefined, 'project đầu tiên (chưa có video nào gần đây) mà cổng đã bắn');
      const idB = agS.create('Video STYLE-B style=swiss_grid pal=1', { duration: 30, language: 'vi' });
      const sB = await agS.stageStoryboard(idB);
      const law = agS.meta(idB).styleLaw;
      assert.ok(law && law.fired === 1 && law.from === 'swiss_grid' && law.changed === true, 'cổng không bắn khi trùng nhãn, hoặc bắn mà không đổi được nhãn: ' + JSON.stringify(law));
      assert.notEqual(sB.style_id, 'swiss_grid', 'model đã chịu đổi nhãn mà kịch bản vẫn giữ nhãn cũ');
      const idC = agS.create('Video STYLE-C style=dark_doc pal=2', { duration: 30, language: 'vi' });
      const sC = await agS.stageStoryboard(idC);
      assert.equal(sC.style_id, 'dark_doc', 'nhãn không trùng ai trong cửa sổ gần nhất — cổng không được đụng vào kịch bản');
      assert.equal(agS.meta(idC).styleLaw, undefined, 'cổng bắn cả khi không trùng — mỗi lần bắn là một lượt LLM đốt không');
    });
    check('intake style: ba phương án luôn có, ý người dùng THẮNG cổng xoay vòng, mặc định auto vẫn bị cổng chặn', async () => {
      const { styleShortlist, styleIds } = await import('../src/styles.mjs');
      const { ORCHESTRATOR_SYSTEM, orchestratorPrompt, chatPrompt } = await import('../src/prompts.mjs');
      /* (1) Bộ đề xuất là hàm THUẦN: không tốn một lượt LLM nào, không bao giờ rỗng (đề xuất là bắt buộc,
         chỉ chặn để hỏi mới bị cấm), và loại nhãn của video gần đây đúng như cổng xoay vòng đã làm. */
      const briefK = 'Video giải thích cách một app gọi API, cho lập trình viên xem';
      const l1 = styleShortlist(briefK, []);
      assert.equal(l1.length, 3, 'phải nêu đúng ba phương án: ' + JSON.stringify(l1));
      assert.ok(l1.every(s => styleIds().includes(s.id) && s.why), 'phương án phải là nhãn thật + có một dòng vì sao: ' + JSON.stringify(l1));
      assert.equal(new Set(l1.map(s => s.id)).size, 3, 'ba phương án trùng nhau: ' + JSON.stringify(l1));
      const l2 = styleShortlist(briefK, l1.map(s => ({ style: s.id })));
      assert.ok(l2.every(s => !l1.some(x => x.id === s.id)), 'đề xuất không loại nhãn video gần đây: ' + JSON.stringify(l1.map(s => s.id)) + ' → ' + JSON.stringify(l2.map(s => s.id)));
      assert.ok(styleShortlist('', []).length === 3, 'brief rỗng mà thiếu phương án — đường CLI/dự án cũ không được vỡ');
      const dataShort = styleShortlist('Báo cáo số liệu doanh thu, biểu đồ tăng trưởng theo quý', []);
      assert.ok(['neo_brutalist', 'minimal_data', 'split_compare', 'swiss_grid'].includes(dataShort[0].id), 'brief số liệu mà xếp đầu là `' + dataShort[0].id + '` — từ khoá không chạy: ' + JSON.stringify(dataShort.map(s => s.id)));
      /* (2) Chữ dạy phải tới được model ở CẢ HAI đường (agent loop + chat) và khối ĐÃ CHỐT phải thắng lời xoay vòng. */
      const opts = [{ id: 'blueprint', name: 'Technical Blueprint', why: 'nền lưới bản vẽ, node, nét mảnh' }];
      const cp3 = chatPrompt({ message: 'x', styles: opts });
      assert.ok(/Ba phương án chữ ký thị giác/.test(cp3) && cp3.includes('`blueprint`'), 'chatPrompt không chuyển ba phương án tới model — intake sẽ không nêu được gì');
      assert.ok(/ĐỪNG liệt kê danh sách này thành lời/.test(cp3), 'chatPrompt chưa cấm model kể lại danh sách trong khi harness đã nói (sẽ đúp bóng): ' + (cp3.match(/args.style[^\n]*/) || [''])[0]);
      assert.ok(/không dừng chờ|đừng dừng chờ/i.test(cp3), 'chatPrompt thiếu quy tắc "đề xuất nhưng không chặn"');
      assert.ok(/Ba phương án chữ ký thị giác/.test(orchestratorPrompt({ brief: 'x', styles: opts })), 'orchestratorPrompt (đường generate/CLI) không có khối đề xuất');
      assert.ok(/args\.style|"style"/.test(ORCHESTRATOR_SYSTEM), 'ORCHESTRATOR_SYSTEM chưa dạy build_video nhận args.style');
      /* (2b) Phần NÓI là của HARNESS: smoke thật 182836 — model truyền args.style đúng (editorial_type)
          nhưng thread không có một chữ nào về phương án, người dùng thấy video ra mà không từng được chọn.
          Prompt-only đã được chứng minh là không đủ, nên styleAnnounce phải do máy phát. */
      assert.ok(/harness tự nói vào thread/i.test(cp3 + orchestratorPrompt({ brief: 'x', styles: opts })) && /TỰ nói vào thread/.test(ORCHESTRATOR_SYSTEM), 'contract mới (harness phát phần style) chưa vào prompt — model sẽ kể lại, hoặc im cả hai');
      /* (2c) Chấm trên LỜI NGƯỜI DÙNG, không chỉ bản tóm tắt của model: brief viết lại làm rơi đúng những
          chữ định hướng style mà người dùng đã nói ("dashboard" → product_ui). */
      const agW = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-words-')) }, { log: () => {} });
      const idW = agW.create('Video 30 giây về nhà thông minh', { duration: 30, language: 'vi' });
      agW.saveMeta(idW, { brief: 'Video 30 giây giải thích lợi ích của cảm biến trong nhà', chat: [{ role: 'user', text: 'Motion Graphics: Biểu đồ động, dashboard, timeline dữ liệu' }] });
      const { styleOptions } = await import('../src/ai-tools.mjs');
      const wOpt = styleOptions(agW, idW);
      assert.ok(wOpt.some(s => s.id === 'product_ui'), 'shortlist bỏ sót chữ "dashboard" người dùng đã nói (đang chấm trên brief của model): ' + JSON.stringify(wOpt.map(s => s.id)));
      assert.ok(!styleOptions(agW, idW).every(s => s.id === 'swiss_grid'), 'ba phương án trùng một nhãn');
      const spPin = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube', pinned: { id: 'blueprint', name: 'Technical Blueprint', from: 'chat' }, avoid: [{ title: 'A', style: 'blueprint', hexes: ['#000000'], design: 'x' }] });
      assert.ok(/PHONG CÁCH ĐÃ CHỐT: `blueprint`/.test(spPin) && /thắng mọi quy tắc xoay vòng/.test(spPin), 'style đã chốt không thắng được lời xoay vòng trong prompt kịch bản');
      assert.ok(/NGOẠI LỆ tuyệt đối/.test(storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' })), 'quy tắc xoay vòng (20) không nêu ngoại lệ "ý người dùng thắng"');
      /* (3) Hai chiều ưu tiên chạy THẬT trên project, thư mục tạm riêng cho check song song. */
      const tlog = [];
      const agT = new Agent({ ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-pin-')) }, { log: m => tlog.push(m) });
      const s0 = await agT.stageStoryboard(agT.create('Video PIN-0 style=dark_doc pal=0', { duration: 30, language: 'vi' }));
      assert.equal(s0.style_id, 'dark_doc', 'mock không thuận theo khoá style của brief — check này mất nghĩa');
      /* chiều user-chọn: pin trùng nhãn video trước → GIỮ nguyên nhãn, cổng im, không đốt lượt hỏi lại */
      const idP = agT.create('Video PIN-1 style=swiss_grid pal=1', { duration: 30, language: 'vi' });
      agT.saveMeta(idP, { stylePin: { id: 'dark_doc', from: 'chat', options: ['dark_doc', 'blueprint', 'editorial_type'] } });
      const sP = await agT.stageStoryboard(idP);
      assert.equal(sP.style_id, 'dark_doc', 'người dùng chốt dark_doc mà kịch bản ra ' + sP.style_id + ' — ý user không thắng cổng');
      assert.equal(agT.meta(idP).styleLaw, undefined, 'cổng xoay vòng vẫn bắn dù style đã chốt trong hội thoại: ' + JSON.stringify(agT.meta(idP).styleLaw));
      assert.ok(tlog.some(l => /đã chốt trong hội thoại — bỏ qua cổng xoay vòng style/.test(l)), 'không log lý do cổng im — lần sau không ai biết vì sao video trùng trường phái mà không bị chặn');
      /* chiều model-cãi: mock cố tình trả nhãn khác (NOPIN) → phải hỏi lại ĐÚNG MỘT lần và kết cục vẫn là nhãn của user.
         Hai nhánh cuối (thuận sau hỏi lại / khoá nhãn) tuỳ mock quay ra gì, nên assert KẾT QUẢ chứ không assert nhánh. */
      const n0 = tlog.length;
      const idN = agT.create('Video PIN-2 NOPIN style=swiss_grid pal=2', { duration: 30, language: 'vi' });
      agT.saveMeta(idN, { stylePin: { id: 'editorial_type', from: 'chat', options: ['editorial_type'] } });
      const sN = await agT.stageStoryboard(idN);
      assert.equal(sN.style_id, 'editorial_type', 'model cãi pin mà kết cục không ra nhãn của người dùng: ' + sN.style_id);
      assert.equal(tlog.slice(n0).filter(l => /Model trả .* trong khi người dùng đã chốt/.test(l)).length, 1, 'không hỏi lại đúng một lần khi model cãi pin: ' + JSON.stringify(tlog.slice(n0).filter(l => /chốt/.test(l))));
      assert.equal(agT.meta(idN).styleLaw, undefined, 'pin từ hội thoại mà vẫn bị ghi styleLaw (cổng xoay vòng đã chạy)');
      /* chiều auto: mặc định của hệ thống KHÔNG phải ý người dùng → cổng xoay vòng vẫn phải chạy,
         không thì "tự chọn số 1" trở thành đường lách để video nào cũng cùng một trường phái. */
      const idA = agT.create('Video PIN-3 style=dark_doc pal=3', { duration: 30, language: 'vi' });
      agT.saveMeta(idA, { stylePin: { id: 'dark_doc', from: 'auto', options: ['dark_doc'] } });
      const sA = await agT.stageStoryboard(idA);
      const lawA = agT.meta(idA).styleLaw;
      assert.ok(lawA && lawA.fired === 1 && lawA.from === 'dark_doc', 'mặc định auto mà cổng im — pin giả đang vượt cổng: ' + JSON.stringify(lawA));
      assert.notEqual(sA.style_id, 'dark_doc', 'cổng bắn nhưng kịch bản vẫn giữ nhãn trùng video trước');
    });
    check('codegen prompt: digest tay nghề thay file mẫu (bỏ 14.7k ký tự, hết chỗ để chép hình thức)', () => {
      const cp = codegenPrompt({ sb: sbM, tl: tlM, header: '' });
      const exBody = fs.readFileSync(path.join('examples', 'claude_intro_project.js'), 'utf8').slice(2000, 2400);
      assert.ok(!cp.includes(exBody), 'vẫn còn nguyên file mẫu trong prompt — model sẽ chép lại tên hàm/bố cục');
      assert.ok(!/const ANS=|CORAL2=/.test(cp), 'còn mã của file mẫu trong prompt');
      assert.ok(cp.includes('Tay nghề vẽ cảnh'), 'thiếu block tay nghề');      for (const s of ['chuỗi trạng thái', 'Choreography', 'Mỹ thuật có hệ thống', 'Camera và hiệu ứng', 'Render và kiểm tra']) assert.ok(cp.includes(s), 'thiếu mục tay nghề: ' + s);
      assert.ok(/không định nghĩa `cap\(\)`/.test(cp), 'đổi sang digest rồi phải còn lệnh cấm tự vẽ phụ đề (trước đây nó gắn với lời cảnh báo về file mẫu)');
      /* Trần ký tự chỉ là chỉ điểm: cái cần chặn là file mẫu quay lại (assert ở trên), không phải mọi lần
         dạy thêm. P2 cắt mẫu 19.4 KB → ~25.5k; đợt AT/SR thêm ~2.8k chữ dạy (bus SFX, nhịp hình, cường độ,
         style_id) → 28.4k; đợt 1.5 thêm ~4.8k cho camera + trọng lượng cú đập (HỢP ĐỒNG cam 4 tham số,
         BẢNG ĐỘNG CƠ 8 kiểu, thang level, ngân sách nhấn, Intent Gate/phân vai lớp) — đã trừ ~1.2k trùng lặp
         (SFX recipes ở tay nghề, block phụ đề cuối runtime-api, rubric camera cũ) nên vẫn còn 33.2k;
         đợt 1.6 thêm ~0.4k cho luật bố cục trong prompt sửa; ĐỢT 3 thêm ~1.4k chữ dạy mix
         (K.dip/K.space/K.setKey/K.qt + quy tắc pan theo x) → 34,997; ĐỢT 4 thêm ~0.9k dạy R.energy/R.voiced
         (đã cắt ~0.55k trùng giữa runtime-api và codegen-craft) → 35,889; C1 thêm ~0.6k cho QUY TẮC CAMERA
         MỚI (overscan + kẹp pan — model không được chữa cháy hở nền bằng transform tự viết) + dòng whoosh
         bản mềm, đo thật: 36,477. ĐỢT 5 thêm ~0.34k cho hai cổng chữ mới (CẮT CỤT đứng yên ở mép + ĐÈ NHAU
         đo điểm ảnh) — đã gộp hai bullet "Đọc được"/"Vùng an toàn chữ" làm một và để số đo nằm lại MỘT chỗ
         (mục Vùng an toàn chữ của runtime-api). Trần 36,900 vẫn đỏ: prompt nhét kèm "màu/kiểu đã dùng ở
         video gần nhất" ĐỌC TỪ THƯ MỤC PROJECT của chính lần chạy, nên độ dài dịch theo thứ tự check song
         song hoàn thành — đo hai lần trong cùng một lượt: 36,817 và 36,975. Nâng lên 37,200 để chứa biên độ
         đó; cái trần này canh BLOCK LỚN bị chép lại (hàng nghìn ký tự), không phải vài trăm.
         12/10 nâng 37,200 → 37,600: codegenPrompt nay in thêm LUẬN ĐIỂM + CUNG của kịch bản (đo 37,313 cho
         project mock) — hai trường đó phải tới người viết code thì "chữ và hình nói cùng một thứ" mới còn
         tác dụng ở tầng codegen; đây là chữ dạy ~190 ký tự, không phải block chép được.
         Nâng trần KÈM LÝ DO; muốn cắt thì cắt chỗ trùng, đừng cắt luật mới ship.
         13/10 nâng 37,600 → 37,900: P3 tách "vùng app THẬT SỰ vẽ đè" (có máy đo) khỏi "lề thiết kế" trong
         đầu prompt — bản một dòng cũ chỉ nói lề, mà chính lề đó bị cổng mới đo nên model phải biết vùng
         nào là luật cứng. Đo: 37,677 cho project mock.
         13/10 nâng 37,900 → 39,300: P5 dạy BỐN khuôn vẽ sẵn (R.card/R.stat/R.bars/R.code + R.wrap).
         Đây là lần đầu trần prompt bị nâng cho MỘT THỨ GIẢM CHI PHÍ ở phía bên kia: chính prompt đó
         cắt bỏ phần code model vẫn tự viết tay — đo 58 build thì 38/50 tự viết bo góc, 27 tự viết
         vòng lặp vẽ cột, 25 tự measureText, và chỗ tự viết sinh lớp lỗi dày nhất (55 lỗi cú pháp,
         36 "hàm không tồn tại", 23 NaN). Số ký tự body THẬT sẽ quyết định thương vụ này có lời không
         (đo ở build thật, ghi README), còn cái trần này vẫn canh đúng thứ nó canh: block chép được. Đo thật cho project mock: 39,039 ký tự — trần 39,300 chừa 261.
         13/10 nâng 39,300 → 39,900: đổi NHỊP TIM MẶC ĐỊNH của cảnh từ mỗi phách (R.pulse = 2,13 cú/giây ở
         128 bpm) sang đầu ô nhịp (R.downPulse = 0,53). 579 ký tự cho ba chỗ dạy + một dòng ví dụ, không có
         block chép được nào quay lại. Đây là chỗ đắt nhất để cắt trong số các lần nâng trần (prompt codegen
         trả cho MỖI lượt viết code), nhưng dòng ví dụ chính là thứ model chép nguyên văn — đo build thật
         13/10: 3/3 cảnh viết `const p = R.pulse(4) * PROJECT.intensity[i]` — sửa luật mà để nguyên ví dụ thì
         video vẫn rung 2,13 lần mỗi giây như cũ. */
      assert.ok(/R\.energy\(R\.now\)/.test(cp), 'prompt codegen không dạy R.energy — lớp thở theo giọng đọc không tới được model, coi như chưa ship');
      assert.ok(cp.includes('Không ép một pulse mỗi cảnh'), 'v2 phải bỏ pulse theo quota');
      assert.ok(cp.length < 39900, 'prompt codegen phình lên ' + cp.length + ' ký tự — xem có ai vừa nhét lại block chép được, hay chỉ là dạy thêm');
    });
    check('validator đo hộp chữ: bắt chữ ngoài khung + chữ trúng dải phụ đề, không báo giả', async () => {
      const idO = ag.create('Video 30 giây giới thiệu Claude (chu de nhau)', { duration: 30, language: 'vi' });
      await ag.generate(idO);
      const clean = (ag.meta(idO).validation || {}).warns || [];
      assert.ok(!clean.some(w => /nằm ngoài khung/.test(w)), 'báo giả chữ ngoài khung trên project mẫu: ' + JSON.stringify(clean.filter(w => /nằm ngoài khung/.test(w))));
      /* examples/claude_intro_project.js:18 có hàm cap() TỰ vẽ lời bình vào đúng dải phụ đề của runtime
         (di sản trước khi có lớp _captions) — máy đo phải thấy nó, không thấy là máy đo đã hỏng. */
      assert.ok(clean.some(w => /bị dải phụ đề che/.test(w)), 'không bắt được cap() chồng dải phụ đề của project mẫu: ' + JSON.stringify(clean).slice(0, 300));
      const body = fs.readFileSync(path.join(ag.dir(idO), 'body.js'), 'utf8'), at = body.indexOf('function s1(');
      assert.ok(at > 0, 'không tìm thấy hàm cảnh s1 để chèn chữ ngoài khung');
      const brace = body.indexOf('{', at) + 1;
      ag._writeProject(idO, body.slice(0, brace) + "ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.font='700 '+(H*.1)+'px sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';ctx.globalAlpha=1;ctx.fillText('CHU NGOAI KHUNG', W*1.6, H*.5);ctx.restore();" + body.slice(brace), 'test: chen chu ngoai khung');
      const rep = await ag.stageValidate(idO, { repairs: 0 });
      const outW = (rep.warns || []).filter(w => /nằm ngoài khung/.test(w));
      assert.ok(outW.some(w => /project\.js:\d+/.test(w)), 'không phát hiện chữ nằm ngoài khung (phải kèm số dòng): ' + JSON.stringify(rep.warns || []).slice(0, 300));
      /* Một nhãn vẽ ở MỌI khung của cảnh chỉ được báo MỘT dòng (giữ khung lệch nhiều nhất) — bản cũ in
         3–4 dòng gần giống nhau cho cùng một chữ, chiếm hết bộ đếm và che mất nhãn khác. */
      assert.equal(outW.length, 1, 'nhãn ngoài khung bị báo ' + outW.length + ' dòng cho cùng một chữ — phải gom lại còn một');
      assert.match(outW[0], /vượt mép (PHẢI|TRÁI|TRÊN|DƯỚI) \d+px/, 'warn ngoài khung không nêu mép + số pixel thừa — lệnh sửa quá mơ hồ: ' + outW[0]);
      assert.equal(rep.ok, true, 'lỗi bố cục chỉ là warn — không được chặn cổng PASS: ' + JSON.stringify(rep.errors));
    });
    check('nhịp đập đo bằng TẦN SỐ: R.pulse suốt cảnh bị báo Hz, R.downPulse thì không', async () => {
      const idB = ag.create('Video 30 giây giới thiệu Claude (chu de nhau)', { duration: 30, language: 'vi' });
      await ag.generate(idB);
      const base = fs.readFileSync(path.join(ag.dir(idB), 'body.js'), 'utf8'), at = base.indexOf('function s1(');
      assert.ok(at > 0, 'không tìm thấy hàm cảnh s1 để chèn nguồn nhịp');
      const brace = base.indexOf('{', at) + 1;
      /* Hai nguồn chỉ khác nhau ở TẦN SỐ, nên control phải chạy trên đúng một cảnh, đúng một cách vẽ:
         vẽ 2×2 px để lời gọi R.pulse có thật trên màn hình (không phải code chết), biên độ không đáng kể
         nên không kéo theo các cổng điểm ảnh khác. */
      const inj = src => base.slice(0, brace) + '  const __p = ' + src + '; ctx.save(); ctx.globalAlpha = Math.min(.02, Math.abs(__p) * .02); ctx.fillStyle = "#fff"; ctx.fillRect(W * .5, H * .5, 2, 2); ctx.restore();' + base.slice(brace);
      const run = async src => {
        ag._writeProject(idB, inj(src), 'test: do nhip dap');
        const r = await ag.stageValidate(idB, { repairs: 0 });
        return { w: (r.warns || []).filter(x => /Nhịp đập /.test(x)), cov: (r.motion || {}).beatCov, hz: (r.motion || {}).beatHz, bpm: (r.audio || {}).bpm };
      };
      const kick = await run('R.pulse(4) * 0.5');
      assert.equal(kick.bpm, 128, 'project mẫu phải 128 bpm để đối chiếu Hz: ' + kick.bpm);
      assert.equal(kick.hz, +(128 / 60).toFixed(2), 'motion.beatHz phải ra 2.13 (mỗi phách): ' + kick.hz);
      assert.ok(kick.cov && kick.cov['1'] && kick.cov['1'].kick >= .6, 'R.pulse gọi suốt cảnh mà beatCov.cảnh1.kick < .6 — bộ đo đã mù: ' + JSON.stringify(kick.cov));
      assert.equal(kick.w.length, 1, 'không báo "Nhịp đập … Hz" khi code đập mọi phách cả cảnh: ' + JSON.stringify(kick.w).slice(0, 220));
      assert.match(kick.w[0], /cảnh 1/, 'warn phải nêu đúng cảnh: ' + kick.w[0]);
      const bar = await run('R.downPulse(3) * 0.5');
      assert.equal(bar.w.length, 0, 'R.downPulse (0,53 Hz) bị báo nhầm — đường hợp lệ duy nhất cũng đóng, model sẽ quay vòng vô ích: ' + JSON.stringify(bar.w).slice(0, 220));
      assert.ok(bar.cov['1'].bar >= .6 && bar.cov['1'].kick === 0, 'beatCov phải TÁCH được hai nguồn nhịp: ' + JSON.stringify(bar.cov));
      /* CỐ Ý không vào QUALITY_LAW: thêm một luật chặn ship là thêm một vòng tự sửa đốt token (đo 13/10:
         mỗi lượt viết lại kịch bản 40–90k token), mà "đập bao nhiêu là đủ" do người xem quyết. */
      const { QUALITY_LAW } = await import('../src/agent.mjs');
      assert.ok(!QUALITY_LAW.some(k => /Nhịp đập/.test(k)), 'warn nhịp đập phải là CẢNH BÁO, chưa được vào QUALITY_LAW');
    });
    check('ngân sách nhấn thang theo giây + dwell CẮT CỤT vẫn tính bằng giây khi bước mẫu thưa ra', async () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      /* Đọc THẲNG công thức từ nguồn (mock chỉ dựng ~7 cảnh nên
         this.total không bao giờ tới trần; phép đo tích hợp thật để ở Task 5). */
      const pick = name => { const m = new RegExp('const ' + name + ' = \\([^\\n]*\\) => [^\\n]*').exec(rt); assert.ok(m, `runtime chưa có ${name} ở dạng một dòng (mới xuống dòng là đo sai chỗ)`); return m[0].replace('const ' + name + ' = ', '').replace(/;$/, ''); };
      const f = new Function('total', 'const fn = ' + pick('hitBudget') + '; return fn(total)');
      assert.deepEqual(f(30), { maxL5: 1, maxBig: 3 }, '30s phải giữ nguyên sàn cũ (không cho phép check nào tự nới): ' + JSON.stringify(f(30)));
      assert.deepEqual(f(90), { maxL5: 2, maxBig: 8 }, '90s: ' + JSON.stringify(f(90)));
      assert.deepEqual(f(180), { maxL5: 3, maxBig: 15 }, '180s: ' + JSON.stringify(f(180)));
      assert.ok(f(180).maxL5 <= 4, 'level 5 phải hiếm ngay cả ở 180s: ' + f(180).maxL5);
      const g = new Function('total', 'const fn = ' + pick('sampleStep') + '; return fn(total)');
      assert.equal(g(30), .25, '≤60s phải giữ đúng bước mẫu cũ 0.25s (Đợt 5 đã calib trên nó)');
      assert.equal(g(60), .25); assert.equal(g(120), .5); assert.equal(g(180), .75, '180s: 240 khung, không phải 720');
      /* dwell phải quy về GIÂY: 0.75s bất kể bước mẫu — nếu vẫn neo vào số khung cố định thì thưa khung là cổng mù */
      assert.match(rt, /const CLIP_DWELL = Math\.max\(1, Math\.round\(\.75 \/ step\)\)/, 'CLIP_DWELL vẫn tính bằng số khung cố định — bước mẫu thưa ra thì cổng CẮT CỤT mù');
      /* một luật chỉ được SỐNG Ở MỘT CHỖ: hai bản của cùng ngân sách nhấn đã lệch thật (craft dạy "hai và sáu"
         trong khi validator dùng công thức theo giây — model nhận hai lệnh mâu thuẫn trong cùng một prompt). */
      const craft = fs.readFileSync(path.join('src', 'prompts', 'codegen-craft.md'), 'utf8');
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      assert.doesNotMatch(craft, /hai và sáu/, 'codegen-craft vẫn dạy bậc thang cũ (≤30: 1/3, còn lại: 2/6) — model nhận hai lệnh mâu thuẫn trong cùng một prompt');
      assert.match(craft, /zero hits là hợp lệ/, 'v2 không có quota hit');
      assert.ok(!craft.includes('min(4, ceil(s/75))'), 'v2 không dạy ngân sách cũ như quota bắt buộc');
      /* Nhịp tim mặc định phải là ĐẦU Ô NHỊP (0,53 cú/giây) chứ không phải mỗi PHÁCH (2,13). LOCK NÀY
         là chỗ duy nhất chặn hồi quy: đo build thật 13/10 thì 3/3 cảnh chép NGUYÊN VĂN dòng ví dụ trong
         tay nghề (`const p = R.pulse(4) * PROJECT.intensity[i]`), tức dòng ví dụ chính là mặc định —
         sửa luật mà để nguyên ví dụ thì không đổi gì cả. */
      assert.match(craft, /Không ép một pulse mỗi cảnh/, 'v2 không ép pulse');
      assert.doesNotMatch(craft + api, /const p = R\.pulse\(4\)/, 'ví dụ nhịp tim đã quay về R.pulse(4) = 2,13 cú mỗi giây (nguyên nhân "rung gây chóng mặt")');
      const pmSrc = fs.readFileSync(path.join('src', 'prompts.mjs'), 'utf8');
      assert.ok(pmSrc.includes('không có quota cam()'), 'v2 không dạy quota camera');
      assert.ok(!craft.includes('const p = R.pulse'), 'v2 không chứa ví dụ nhún mọi beat');
    });
    check('storyboard: transition + quy tac nhip do chay toi prompt codegen', () => {
      const sp = storyboardPrompt({ brief: 'x', duration: 30, format: 'youtube' });
      assert.ok(sp.includes('"transition"'), 'storyboardPrompt thiếu trường transition');
      assert.ok(sp.includes('Hold có mục đích'), 'v2 phải cho phép khoảng nghỉ có ý nghĩa');
      const sb2 = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8'));
      assert.ok(sb2.scenes.every(sc => typeof sc.transition === 'string' && sc.transition.length > 0), 'normalizeStoryboard làm mất transition');
      const cp2 = codegenPrompt({ sb: sb2, tl: tlM, header: '' });
      assert.ok(cp2.includes('CUE-TRANSITION-GIA'), 'sceneTable không in transition');
      assert.ok(cp2.includes('Choreography'), 'v2 phải dạy choreography');
      const rt = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      assert.ok(rt.includes('siren') && rt.includes('stamp') && rt.includes('typing'), 'runtime-api thiếu SFX mở rộng');
    });
    check('score v2: âm thanh theo sự kiện, không ép bundle hoặc boom cuối', () => {
      const cp = codegenPrompt({ sb: sbM, tl: tlM, header: '' });
      assert.ok(cp.includes('không whoosh+crash ở mỗi cảnh'));
      assert.ok(cp.includes('không bắt buộc boom/drop cuối'));
      assert.ok(cp.includes('mỗi phách tối đa 3 SFX nổi'));
    });
    check('mix: BGM manh hon - musicGain .30 duck .45 (chong BGM nho)', () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      assert.ok(/hasVo \? \.30 : \.62/.test(rt), 'musicGain khi co VO phai .30: ' + (rt.match(/hasVo \? [\d.]+ : [\d.]+/g) || []).join(', '));
      assert.ok(!/hasVo \? \.18/.test(rt), 'con sot musicGain .18 cu');
      assert.ok(/duck \?\? \.45/.test(rt) || /duck: o\.duck \?\? \.45/.test(rt), 'duck phai .45');
      assert.ok(!/duck \?\? \.55/.test(rt), 'con sot duck .55 cu');
      const env = fs.readFileSync('.env.example', 'utf8');
      assert.ok(/0\.30/.test(env) || /mặc định 0\.30/.test(env), '.env.example comment chua cap nhat 0.30');
    });
    check('ai-tools: execute boc rail pre limit cancel, finish gate', async () => {
      const { buildTools, PRE } = await import('../src/ai-tools.mjs');
      const idF = ag.create('Video ai-tools thử', { duration: 30, language: 'vi' });   // id riêng — không đụng project `id` của suite
      const fresh = buildTools(ag, idF, {});                       // project trống
      assert.ok(/cảnh/.test(await fresh.write_storyboard.execute({}, {})), 'write_storyboard phải chạy được trên project trống (qua mock)');
      assert.match(await fresh.finish.execute({}, {}), /CHƯA XONG/, 'finish trên project trống phải CHƯA XONG');
      assert.match(await fresh.build_video.execute({}, {}), /CHƯA ĐỦ ĐIỀU KIỆN/, 'build_video phải bị chặn khi project đã có kịch bản');
      const gen = buildTools(ag, id, {});                          // project đã generate ở đầu suite
      assert.match(await gen.finish.execute({}, {}), /HOÀN TẤT/, 'finish trên project đã validate phải HOÀN TẤT');
      assert.match(await fresh.check_project.execute({}, {}), /CHƯA ĐỦ ĐIỀU KIỆN/, 'thiếu pre-condition');
      let cpTxt = '';
      for (let i = 0; i < 3; i++) cpTxt = await gen.check_project.execute({}, {});
      /* Warn để tự đọc là model né được (camera 0/3 build thật). Result của check_project phải NÊU THÀNH LỆNH. */
      assert.match(cpTxt, /PHẠM LUẬT CHẤT LƯỢNG/, 'check_project không nêu lệnh sửa luật chất lượng: ' + cpTxt.slice(0, 200));
      /* Bằng chứng phải còn NGUYÊN VẸN trong cap: thêm chữ vào phần lệnh là cảnh báo luật thứ hai
         bị cắt giữa toạ độ (đo 12/10: prefix 383 + 2×320 = 1029 → mất 129 ký tự cuối của bullet 2).
         Đuôi "cảnh báo khác" bị cắt là chấp nhận được (thứ yếu) — nên đo số dòng project.js còn lại,
         không đo độ dài chuỗi. */
      assert.ok((cpTxt.match(/project\.js:\d+/g) || []).length >= 2, 'check_project phải còn nguyên toạ độ của ≥2 cảnh báo luật trong cap: ' + cpTxt.length + ' ký tự · đuôi ' + JSON.stringify(cpTxt.slice(-90)));
      assert.match(cpTxt, /revise_project/, 'lệnh sửa luật phải chỉ đích tool revise_project để orchestrator gọi');
      assert.match(await gen.check_project.execute({}, {}), /3 LẦN/, 'phải chặn lượt gọi thứ 4');
      /* Ledger lawTries: rail tiến bộ của revise/check đo bằng SỐ LỖI CÒN LẠI chứ không đếm lượt, nên
         stageValidate phải ghi lawLeft mỗi vòng — số đo cuối của ledger PHẢI khớp validation.lawLeft. */
      {
        const mId = ag.meta(id);
        assert.ok(Array.isArray(mId.lawTries) && mId.lawTries.length, 'stageValidate phải ghi số lỗi luật vào ledger lawTries: ' + JSON.stringify(mId.lawTries));
        assert.equal(mId.lawTries.at(-1), mId.validation.lawLeft, 'lawTries cuối phải đúng validation.lawLeft của lần chạy này: ' + JSON.stringify(mId.lawTries) + ' vs ' + mId.validation.lawLeft);
      }
      /* CỔNG XUẤT MP4 (đợt 5). Build thật 20261010-203844: vòng luật chạy 3 lần, `left:1`, mà
         validation.ok vẫn true → render_video vẫn xuất 9.4 MB có chữ nằm trong dải phụ đề.
         validation.ok GIỮ nguyên nghĩa kỹ thuật (project chạy được); số lỗi bố cục còn lại là lawLeft,
         và render_video chặn theo nó. Đường thoát duy nhất là force — tức người dùng phải quyết. */
      assert.ok((ag.meta(id).validation.lawLeft || 0) > 0, 'check_project phạm luật mà validation.lawLeft không được ghi → cổng xuất không có gì để chặn');
      assert.match(PRE.render_video(ag, id, {}), /lỗi chất lượng/, 'còn lỗi chất lượng mà render_video không bị chặn');
      assert.match(PRE.render_video(ag, id, {}), /force/, 'lệnh chặn phải nêu đường thoát duy nhất (force, chỉ khi người dùng đồng ý)');
      assert.equal(PRE.render_video(ag, id, { force: true }), null, 'force:true mà vẫn chặn là tự khoá khả năng xuất video của chính harness');
      assert.equal(PRE.render_video(ag, idF, {}), 'chưa validate PASS — gọi check_project trước', 'project chưa validate phải báo đúng lý do cũ');
      const idX = ag.create('Video ai-tools dừng', { duration: 30, language: 'vi' });
      ag.cancel(idX);
      assert.match(await buildTools(ag, idX, {}).write_storyboard.execute({}, {}), /ĐÃ DỪNG/, 'tool phải dừng khi project bị cancel');
    });
    /* RAIL ĐO TIẾN BỘ — mọi thứ ở đây đều THUẦN (progressRail/progressOf/PROGRESS/PRE.read meta), không gọi
       LLM: thêm một lượt model là lệch hàng đợi response của mock và làm đỏ check khác vì lý do sai. */
    check('rail tiến bộ: progressRail/progressOf/PROGRESS + cổng lawTries + prompt', async () => {
      const { MAX_PER_TOOL, PROGRESS, progressOf, progressRail, PRE, buildTools } = await import('../src/ai-tools.mjs');
      const { ORCHESTRATOR_SYSTEM } = await import('../src/prompts.mjs');
      /* build 120 s (20261012-081043) dừng ở 2 lỗi vì prompt dạy "đừng sửa vòng hai"; lượt thứ ba vốn
         còn suất (lawTries đang giảm) mới đưa về 0. Trần đếm lượt 3 phải còn NGUYÊN cho vòng không đo. */
      assert.equal(MAX_PER_TOOL, 3, 'trần đếm lượt phải còn nguyên cho mọi tool khác');
      assert.equal(PROGRESS.write_storyboard.key, 'driftTries');
      assert.equal(PROGRESS.write_storyboard.cap, 5);
      assert.equal(PROGRESS.write_storyboard.eps, .03);
      assert.equal(PROGRESS.revise_project.key, 'lawTries');
      assert.equal(PROGRESS.check_project.key, 'lawTries');
      assert.equal(progressOf('write_storyboard', { durationDrift: { pct: -.32 } }), .32, 'drift phải lấy |%|');
      assert.equal(progressOf('revise_project', { validation: { lawLeft: 3 } }), 3);
      // tool ngoài hai vòng đo → rail im lặng, trần cũ trong wrap mới là thứ chặn
      assert.equal(progressRail('make_voice', {}, 3), null, 'tool ngoài PROGRESS không do rail quyết');
      /* So HAI SỐ ĐO KỀ NHAU trong ledger — KHÔNG so số đo hiện tại với phần tử cuối của ledger, vì
         stageTimeline/stageValidate append CHÍNH số đo đó ở cuối bước: `driftTries.at(-1) ===
         |durationDrift.pct|` và `lawTries.at(-1) === validation.lawLeft` (hai assert ngay phía trên khoá
         sẵn điều đó). Vì vậy bản cũ của rail so một mẫu với chính nó ⇒ "không giảm" MUÔN MUÔN, nhánh
         "còn tiến bộ thì mở tới cap 5" là code chết. Build 120 s 20261012-081043 dừng ở 2 lỗi luật là
         nạn nhân thật; đo 13/10: lawTries [3,3,3,3,3,3,3] và [1,0,1,1], driftTries [0.25,0.125,0.125]. */
      // (a) trạng thái THẬT sau một lượt sửa tiến bộ: ledger [42,32] + số đo hiện tại = 32 → phải mở lượt 4
      assert.equal(progressRail('write_storyboard', { driftTries: [.42, .32], durationDrift: { pct: -.32 } }, 3), null, '42% → 32% là đang giảm — rail cũ so 32 với 32 nên chặn nhầm (build 081043)');
      // (b) cùng một cảnh cho vòng luật
      assert.equal(progressRail('revise_project', { lawTries: [4, 2], validation: { lawLeft: 2 } }, 3), null, '4 → 2 còn giảm phải được sửa tiếp');
      // (c) CONTROL: một số đo đơn lẻ KHÔNG chứng minh được tiến bộ → phải chặn, và nói rõ vì sao
      const oneShot = progressRail('write_storyboard', { driftTries: [.42], durationDrift: { pct: -.32 } }, 3);
      assert.match(oneShot, /chưa có hai số đo kế nhau/, 'ledger một phần tử mà mở đường là rail đoán, không phải đo: ' + String(oneShot).slice(0, 120));
      // (d) giậm chân: 3 → 3 chặn và nêu đủ hai số đo
      assert.match(progressRail('revise_project', { lawTries: [3, 3], validation: { lawLeft: 3 } }, 3), /ĐÃ GỌI revise_project 3 LẦN/, 'tiền tố đếm lượt phải còn nguyên');
      assert.match(progressRail('revise_project', { lawTries: [3, 3], validation: { lawLeft: 3 } }, 3), /3 → 3 là không giảm/, 'phải in hai số đo để model biết mình giậm chân');
      // (e) TỆ hơn cũng phải chặn (đây đúng là defect rail đếm lượt từng mở: 0.406 → 0.5)
      assert.match(progressRail('write_storyboard', { driftTries: [.406, .5], durationDrift: { pct: -.5 } }, 3), /41% → 50% là không giảm/, 'bước cuối làm số TỆ hơn mà mở đường là rail đang thưởng cho chiều sai');
      // (f) eps: nhích 2% (< 3%) chưa phải tiến bộ
      assert.match(progressRail('write_storyboard', { driftTries: [.32, .30], durationDrift: { pct: -.30 } }, 3), /là không giảm/, 'nhích nhỏ hơn eps .03 phải tính là giậm chân');
      // (g) hết suất mở thêm (cap 5) kể cả khi số đo đang giảm, và nêu SỐ ĐO CUỐI chứ không đoán
      const capped = progressRail('write_storyboard', { driftTries: [.42, .32, .25, .2, .1], durationDrift: { pct: -.1 } }, 5);
      assert.match(capped, /hết suất mở thêm/, 'qua cap phải chặn hết');
      assert.match(capped, /10 %|10%/, 'cap phải nói số đo hiện tại (10 %), không được để trống: ' + String(capped).slice(0, 140));
      // revise_project: đi ngang 2 → 2 thì chặn
      assert.match(progressRail('revise_project', { lawTries: [2, 2], validation: { lawLeft: 2 } }, 3), /ĐÃ GỌI revise_project 3 LẦN/, 'luật giậm chân phải chặn');
      // về 0 lỗi mà vẫn nài tới cap → chặn "hết suất" (project sạch luật thì không việc gì phải sửa)
      assert.match(progressRail('revise_project', { validation: { lawLeft: 0 } }, 5), /hết suất mở thêm/, 'tới cap phải chặn');
      // cổng lawTries của render_video: ĐANG GIẢM → sửa tiếp; ĐỨNG YÊN → chỉ người dùng được force
      const idR = ag.create('Rail lawTries render', { duration: 30, language: 'vi' });
      ag.saveMeta(idR, { durationDrift: { want: 30, got: 30, pct: 0, why: 'ok' }, validation: { ok: true, lawLeft: 2 }, lawTries: [4, 2] });
      assert.match(PRE.render_video(ag, idR, {}), /ĐANG GIẢM/, 'xu hướng giảm phải mở đường sửa tiếp thay vì hỏi force');
      assert.match(PRE.render_video(ag, idR, {}), /ĐỪNG hỏi force/);
      ag.saveMeta(idR, { validation: { ok: true, lawLeft: 4 }, lawTries: [4, 4] });
      assert.match(PRE.render_video(ag, idR, {}), /ĐỨNG YÊN/, 'luật đi ngang phải báo đứng yên');
      assert.match(PRE.render_video(ag, idR, {}), /chỉ người dùng mới được quyền force/);
      /* wrap() PHẢI hỏi rail. Chọn đường BỊ chặn để đo: nó dừng trước RUN nên không gọi mock —
         thêm một lượt model là làm lệch hàng đợi response và đỏ check khác vì lý do sai. */
      const idW = ag.create('Rail trong wrap', { duration: 30, language: 'vi' });
      fs.writeFileSync(path.join(ag.dir(idW), 'project.js'), 'const PROJECT={};');   // để PRE.revise_project đi qua
      ag.saveMeta(idW, { validation: { ok: true, lawLeft: 2 }, lawTries: [2, 2] });
      const wBlocked = await buildTools(ag, idW, { counts: { revise_project: 3 }, actions: [] }).revise_project.execute({ instruction: 'sửa chữ bị che' }, {});
      assert.match(wBlocked, /ĐÃ GỌI revise_project 3 LẦN/, 'wrap không hỏi rail → còn chặn bằng đếm lượt, sửa đang tiến bộ không có đường đi: ' + String(wBlocked).slice(0, 120));
      assert.match(wBlocked, /2 → 2/, 'rail phải in hai số đo để model biết mình giậm chân: ' + String(wBlocked).slice(0, 160));
      // prompt không còn dạy "đừng sửa vòng hai", thay bằng luật lặp theo số đo, vẫn giữ literal mock cần
      assert.ok(!ORCHESTRATOR_SYSTEM.includes('đừng sửa vòng hai'), 'prompt cũ vẫn dạy dừng ở lượt hai');
      assert.ok(ORCHESTRATOR_SYSTEM.includes('CÒN GIẢM'), 'prompt chưa dạy luật lặp khi số đo còn giảm');
      assert.ok(ORCHESTRATOR_SYSTEM.includes('ĐẠO DIỄN SẢN XUẤT'), 'mock định danh orchestrator bằng literal này');
    });
    check('P0: lượt sửa không mang lịch sử codegen · cổng ship một nguồn · sổ chi phí + trần tự sửa', async () => {
      const { renderBlock, overBudget } = await import('../src/agent.mjs');
      const { PRE } = await import('../src/ai-tools.mjs');
      /* P0-1 (lượt sửa không mang lịch sử codegen) đo ở check 'repair: patch lệch…' bằng marker độc hại —
         ở đó có sẵn lời gọi mock, không thêm lượt nào vào hàng đợi. Phần còn lại của check này là P0-2/P0-3. */
      /* 2) Sổ chi phí đo từ usage của CHÍNH lời gọi (selfRepair/rounds.repair đã đo ở check 'repair: patch
         lệch…' vì chỉ dự án đó chắc chắn có vòng sửa; ở đây đo phần dùng chung cho mọi pha). */
      const cost = ag.meta(id).cost;
      assert.ok(cost && cost.into > 0, 'meta.cost.into chưa được ghi: ' + JSON.stringify(cost));
      assert.ok(cost.out > 0 && cost.rounds && Object.keys(cost.rounds).length, 'phải có cả lượng ra và số lượt theo vai: ' + JSON.stringify(cost));
      /* Sổ chi phí và BẰNG CHỨNG phải cùng một nguồn: meta.cost.into khớp từng token với tổng dump.
         hai chỗ đếm khác nhau là cách rẻ nhất để có một con số xanh mà sai (orchestrator đi qua
         streamText chứ không qua chat(), nên dễ bị quên ghi nhất). */
      const LL = path.join(ag.dir(id), 'llm');
      const sumDump = fs.readdirSync(LL).map(f => JSON.parse(fs.readFileSync(path.join(LL, f), 'utf8')))
        .reduce((a, j) => a + (((j.usage || {}).prompt_tokens) || ((j.usage || {}).inputTokens) || 0), 0);
      assert.equal(cost.into, sumDump, 'meta.cost.into khác tổng dump — sổ chi phí và bằng chứng không cùng nguồn: ' + cost.into + ' vs ' + sumDump);
      assert.ok((cost.rounds.orchestrator || 0) >= 1, 'đường streamText (điều phối) phải vào sổ, không chỉ chat(): ' + JSON.stringify(cost.rounds));
      /* 3) Cổng ship MỘT NGUỒN: cùng một meta thì tool và Agent.render phải quyết định giống nhau.
         Lỗi thật: 20261012-103534 bị render_video(RAIL) chặn (+25 %) mà out.mp4 vẫn tồn tại qua UI. */
      const clean = { durationDrift: { want: 120, got: 114, pct: -.05 }, validation: { ok: true, lawLeft: 0 } };
      assert.equal(renderBlock(clean), null, 'project đạt chuẩn mà vẫn bị chặn là mất khả năng xuất video');
      const drift = { durationDrift: { want: 30, got: 37.5, pct: .25, why: 'lam-tron-bar' }, validation: { ok: true, lawLeft: 0 } };
      assert.equal(renderBlock(drift, { force: true }).code, 'drift', 'force của người dùng KHÔNG vượt được trôi thời lượng (lỗi nội dung, không phải bố cục)');
      const law = { durationDrift: { want: 120, got: 114, pct: -.05 }, validation: { ok: true, lawLeft: 2 } };
      assert.equal(renderBlock(law).code, 'law', 'còn lỗi bố cục phải chặn');
      assert.equal(renderBlock(law, { force: true }), null, 'force tường minh phải mở được cổng bố cục — người dùng quyết');
      assert.equal(renderBlock({}).code, 'unvalidated', 'chưa validate mà cho xuất là vô nghĩa');
      const fakeMeta = m => ({ meta: () => m });
      assert.match(String(PRE.render_video(fakeMeta(drift), 'x', { force: true })), /lỗi nội dung/, 'PRE và renderBlock cãi nhau: tool nói một đằng, cổng máy một nẻo');
      assert.equal(PRE.render_video(fakeMeta(law), 'x', { force: true }), null, 'PRE không dùng force đúng như renderBlock');
      /* 4) Trần ngân sách tự sửa: N2 mở tới 5 lượt khi số còn GIẢM, nhưng "còn giảm" không được nghĩa là
         "đốt tiếp". Chặn PHẢI xảy ra trước khi gọi mạng — dump tồn tại là tiền đã mất. */
      const idB = ag.create('Video 30 giây giới thiệu Claude (ngân sách)', { duration: 30, language: 'vi' });
      ag.saveMeta(idB, { cost: { into: 1, out: 1, selfRepair: 10, rounds: { repair: 1 } } });
      const savedBudget = ag.cfg.repairTokenBudget; ag.cfg.repairTokenBudget = 5;
      let budgetErr = null;
      try { await ag._llm(idB, 'repair', [{ role: 'user', content: 'x' }]); } catch (e) { budgetErr = e; }
      ag.cfg.repairTokenBudget = savedBudget;
      assert.match(String(budgetErr && budgetErr.message), /HẾT NGÂN SÁCH TỰ SỬA/, 'vượt trần mà vẫn gọi model = không ai giữ chi phí');
      assert.equal(fs.readdirSync(path.join(ag.dir(idB), 'llm')).filter(f => f.endsWith('.json')).length, 0,
        'rail phải chặn TRƯỚC khi gọi mạng (có dump = đã tốn token)');
      /* Trần CHỈ áp cho vòng tự sửa (repair|edit). Gọi `_llm('storyboard')` để chứng minh điều đó sẽ ăn
         một slot hàng đợi mock và làm đỏ check khác vì lý do sai (bài học N1) — nên đo bằng hàm quyết định. */
      assert.ok(overBudget({ repairTokenBudget: 5 }, { cost: { selfRepair: 10 } }), 'repair vượt trần mà overBudget im lặng');
      assert.equal(overBudget({ repairTokenBudget: 5 }, { cost: { selfRepair: 10 } }, 'storyboard'), false, 'trần tự sửa mà chặn cả pha kịch bản là phá build');
      assert.equal(overBudget({ repairTokenBudget: 5 }, { cost: { selfRepair: 3 } }, 'edit'), false, 'chưa vượt trần mà chặn là bỏ oan lượt sửa còn tiến bộ');
      assert.ok(overBudget({}, { cost: { selfRepair: 1100000 } }, 'repair'), 'trần mặc định 1M phải có hiệu lực khi .env không đặt');
      assert.equal(overBudget({}, { cost: { selfRepair: 900000 } }, 'repair'), false, 'dưới trần mặc định mà chặn là quá tay');
      /* 5) Cổng phải bite trên ĐƯỜNG THẲNG — đây mới là bug P0, không phải lý thuyết: dự án
         20261012-103534 bị render_video(RAIL) chặn (+25 %) mà out.mp4 9.2 MB vẫn tồn tại vì UI/CLI gọi
         thẳng Agent.render(). Gate là câu lệnh ĐẦU của render() nên phép thử này không bật browser. */
      const idG = ag.create('Video 30 giây (cong render)', { duration: 30, language: 'vi' });
      ag.saveMeta(idG, { validation: { ok: true, lawLeft: 2 } });
      const gLaw = await ag.render(idG, { width: 540, height: 960 }).then(() => null, e => e);
      assert.match(String(gLaw && gLaw.message), /lỗi chất lượng/, 'Agent.render đi vòng qua cổng bố cục — đúng bug 203844/103534');
      ag.saveMeta(idG, { validation: { ok: true, lawLeft: 0 }, durationDrift: { want: 30, got: 37.5, pct: .25, why: 'lam-tron' } });
      const gDrift = await ag.render(idG, { width: 540, height: 960, force: true }).then(() => null, e => e);
      assert.match(String(gDrift && gDrift.message), /thời lượng lệch/, 'force mở được cổng bố cục thì phải KHÔNG mở được cổng thời lượng');
      /* 6) Nửa còn lại của "bịt lỗ token repair": lịch sử đã cắt, nhưng lượt sửa vẫn được PHÉP in lại
         cả file. Build thật 20261012-142126 (10 cảnh, body 92 KB) treo 41 phút ở đúng một lượt repair vì
         model chọn cách "trả TOÀN BỘ code" = ~30k token output. File lớn thì patch là đường duy nhất. */
      const { repairPrompt, PATCH_ONLY_MIN_CHARS } = await import('../src/prompts.mjs');
      const { patchOnlyFor } = await import('../src/agent.mjs');
      assert.equal(patchOnlyFor('x'.repeat(PATCH_ONLY_MIN_CHARS + 1)), true, 'body vượt ngưỡng mà vẫn mời trả cả file — đúng cái làm build 142126 treo');
      assert.equal(patchOnlyFor('x'.repeat(1000)), false, 'file nhỏ mà bắt dùng patch là tự cắt cách sửa hợp lệ (patch lệch sẽ đốt lượt sửa nhiều hơn)');
      const askBig = repairPrompt(['Lỗi A'], [], { patchOnly: true });
      assert.match(askBig, /CHỈ trả patch/, 'prompt file lớn phải nói thẳng patch là hình thức duy nhất');
      assert.ok(!/TOÀN BỘ phần code/.test(askBig), 'prompt file lớn vẫn mời in lại cả file: ' + askBig.slice(-260));
      const askSmall = repairPrompt(['Lỗi A'], []);
      assert.match(askSmall, /TOÀN BỘ phần code/, 'file nhỏ mà mất đường trả cả file là hỏng (model sửa rải khắp không nổi bằng patch)');
      const lawBig = (await import('../src/prompts.mjs')).qualityRepairPrompt(['luật X'], 10, 120, { patchOnly: true });
      assert.ok(!/TOÀN BỘ phần code/.test(lawBig), 'vòng sửa LUẬT cũng chạy trên file lớn — phải chặn in lại cả file ở đó nữa');
      assert.match(lawBig, /CHỈ trả patch/, 'vòng sửa luật thiếu đường patch duy nhất');
    });
    check('LLM có trần TỔNG thời gian: stream treo bị cắt chứ không ngồi vô hạn', async () => {
      /* Đo thật 12/10: một lượt repair mở lúc 21:34 vẫn chưa trả vào lúc 22:15 — idle timer (120 s)
         không bắt được vì proxy vẫn nhỏ giọt byte giữ kết nối, và không có trần nào cho TỔNG thời gian.
         Hệ quả: một build đứng yên vô hạn, người dùng chỉ còn cách giết server (mất luôn build). */
      const { chat } = await import('../src/llm.mjs');
      const cfgHang = { ...ag.cfg, router: { ...ag.cfg.router, callTimeoutMs: 1500, idleTimeoutMs: 60000 } };
      const cfgOk = { ...ag.cfg, router: { ...ag.cfg.router, callTimeoutMs: 900000, idleTimeoutMs: 60000 } };
      let hangErr = null, hangMs = 0, okMs = 0;
      await mockSlot(async () => {
        process.env.MOCK_HANG = '1';
        const t0 = Date.now();
        try { await chat(cfgHang, { messages: [{ role: 'user', content: 'x' }], model: 'mock/gpt-lite', retries: 0 }); }
        catch (e) { hangErr = e; }
        hangMs = Date.now() - t0;
        delete process.env.MOCK_HANG;
        const t1 = Date.now();
        const ok = await chat(cfgOk, { messages: [{ role: 'user', content: 'Validator chạy thử project: lỗi A' }], model: 'mock/gpt-lite' });
        okMs = Date.now() - t1; void ok;
      });
      assert.ok(hangErr, 'stream treo mà chat() không chết = đúng cái bug build 142126 gặp phải');
      assert.match(String(hangErr.message), /treo|LLM_CALL_TIMEOUT/i, 'lỗi phải chỉ rõ trần tổng thời gian: ' + hangErr.message);
      assert.ok(hangMs < 20000, 'phải cắt sau 1.5 s, quan sát=' + hangMs + 'ms (retry dồn dập sẽ biến một treo thành nhiều treo)');
      assert.ok(okMs < 30000, 'trần mới làm lời gọi BÌNH THƯỜNG chậm/expired: ' + okMs + 'ms');
    });
    check('P1 critic: bài thi chỉ có ẢNH + chữ của cảnh (không có code), parse ba shape, văn xuôi = rỗng', async () => {
      const { critiquePrompt, parseCritique, CRITIC_SENTINEL, CRITIC_SYSTEM } = await import('../src/critique.mjs');
      const scenes = [
        { name: 'A', say: ['câu một của cảnh A'], on: ['NHÃN MỘT'], visual: 'biểu đồ cột mọc theo lời' },
        { name: 'B', say: ['câu hai'], on: [], visual: 'khung viền rỗng' },
      ];
      const p = critiquePrompt({ title: 'T', thesis: 'X', scenes });
      assert.ok(p.includes('câu một của cảnh A') && p.includes('NHÃN MỘT') && p.includes('biểu đồ cột mọc theo lời'),
        'critic phải thấy đúng thứ đang được nói/vẽ để chấm, quan sát=' + p.slice(0, 200));
      assert.ok(!/function s1/.test(p), 'critic thấy CODE — nó phải chấm ẢNH, không phải đọc source (nguồn lỗi: tự khen bài mình viết)');
      assert.match(CRITIC_SYSTEM, /KHÔNG viết code/i, 'đề bài (system) phải cấm critic viết code');
      assert.ok(!/function s1/.test(CRITIC_SYSTEM + p), 'critic thấy MỘT HÀM CẢNH — nó phải chấm ẢNH, không đọc source');
      assert.ok(CRITIC_SENTINEL && CRITIC_SYSTEM.includes(CRITIC_SENTINEL), 'system critic phải chứa sentinel để mock định tuyến đúng');
      /* Mock route trên ĐÚNG chuỗi sentinel: đổi sentinel ở critique.mjs mà quên mock thì mọi test critic
         âm thầm rơi sang nhánh codegen và vẫn "xanh". */
      assert.ok(fs.readFileSync('scripts/mock-servers.mjs', 'utf8').includes(CRITIC_SENTINEL),
        'mock-servers không còn định tuyến theo sentinel hiện tại (' + CRITIC_SENTINEL + ')');
      /* parse đủ ba hình thức model thật trả */
      const a = parseCritique('```json\n{"problems":[{"scene":1,"problem":"khung trống","severity":"high","suggestion":"vẽ số liệu thật"}]}\n```');
      assert.equal(a.length, 1, 'khối ```json bị bỏ: ' + JSON.stringify(a));
      assert.deepEqual({ ...a[0] }, { scene: 1, problem: 'khung trống', severity: 'high', suggestion: 'vẽ số liệu thật' });
      const b = parseCritique('[{"scene":2,"problem":"chữ đè biểu đồ"}]');
      assert.equal(b.length, 1, 'mảng trần bị bỏ: ' + JSON.stringify(b));
      assert.ok(['info', 'low', 'med', 'medium', 'high'].includes(b[0].severity), 'severity phải có nhãn đóng: ' + b[0].severity);
      assert.deepEqual(parseCritique('Mình thấy video khá ổn, không phát hiện lỗi gì.'), [], 'văn xuôi mà sinh lỗi = dương giả');
      assert.deepEqual(parseCritique('{"problems":[{"problem":"thiếu số cảnh"}]}'), [], 'problem không trỏ cảnh thì vô dụng với vòng sửa');
      assert.deepEqual(parseCritique(''), [], 'rỗng phải ra mảng rỗng');
      assert.deepEqual(parseCritique('{"problems":[{"scene":99,"problem":"ma"}]}', 2), [], 'bịa cảnh ngoài phạm vi phải bị bỏ');
      assert.equal(parseCritique('[{"scene":2,"problem":"ổn"}]', 6).length, 1, 'cảnh hợp lệ trong phạm vi mà bị bỏ là sai');
    });
    check('P1 critic: chạy thật ghi meta.critique + NOT chặn render + cost đếm riêng', async () => {
      /* Chế độ đầu là CHẨN ĐOÁN (quyết định 2 của plan): lỗi của critic đi vào thread + meta chứ không
         chặn ship, vì báo oan mà chặn thì người dùng phải tắt cổng — bài học CR4. */
      const { renderBlock } = await import('../src/agent.mjs');
      const idK = ag.create('Video 30 giây giới thiệu Claude (critic)', { duration: 30, language: 'vi' });
      await ag.generate(idK);
      const before = JSON.stringify(ag.meta(idK).cost || {});
      const gBefore = JSON.stringify(renderBlock(ag.meta(idK)));
      await mockSlot(async () => { await ag.stageCritique(idK); });
      const c = ag.meta(idK).critique;
      assert.ok(c && Array.isArray(c.problems), 'meta.critique.problems phải tồn tại sau stageCritique: ' + JSON.stringify(c));
      assert.ok(c.problems.length, 'mock trả 2 vấn đề mà mảng rỗng — đường nối model → parse → meta đứt');
      assert.ok(c.problems.every(x => x.scene >= 1), 'mọi problem phải trỏ cảnh: ' + JSON.stringify(c.problems));
      /* Cổng ship KHÔNG được thay đổi vì critic: so quyết định TRƯỚC/SAU thay vì đòi null — dự án mock
         này mang lawLeft>0 từ cổng P0 sẵn có, đòi null là test bắt critic chịu lỗi của validator. */
      assert.equal(JSON.stringify(renderBlock(ag.meta(idK))), gBefore, 'critic làm đổi quyết định ship — P1 phải CHẨN ĐOÁN, không chặn');
      /* Chiều ngược lại mới là điều kiện chặn: dự án SẠCH + critic báo lỗi → cổng vẫn mở (chưa qua control set). */
      ag.saveMeta(idK, { validation: { ok: true, lawLeft: 0 }, durationDrift: { want: 30, got: 30.4, pct: .013, why: 'lam-tron' } });
      assert.equal(renderBlock(ag.meta(idK)), null, 'critic CHẨN ĐOÁN mà đã chặn ship là bật cổng chưa qua control set');
      const cost = ag.meta(idK).cost;
      assert.ok((cost.rounds.critic || 0) >= 1, 'lượt critic phải vào sổ chi phí: ' + JSON.stringify(cost.rounds));
      assert.equal(cost.selfRepair, JSON.parse(before).selfRepair, 'critic là sản xuất, không được tính vào ngân sách TỰ SỬA');
      const frames = fs.readdirSync(path.join(ag.dir(idK), 'critic')).filter(f => /\.jpg$/.test(f));
      assert.ok(frames.length >= 2, 'phải lưu khung hình đã chấm để người dùng đối chiếu: ' + frames.join(','));
    });
    check('P1 critic: khung chụp theo HÌNH THẬT + đúng TỈ LỆ (hai nguồn báo oan đo 12/10)', async () => {
      /* Đo trên 6 project thật: bản đầu chụp bằng viewport vuông 640×640 và lấy biên cảnh từ timeline.json.
         Với TikTok 9:16 nó bóp méo hình rồi kêu "chữ cắt mép" (OAN do mình gây ra); với build
         20261011-013617 (timeline 9.38s/cảnh, SCENES thật 7.5s/cảnh) ảnh "cảnh 6" rơi vào cảnh 8 — critic
         báo ĐÚNG nhưng gán SAI cảnh. Cả hai phải có bằng chứng trong test, không phải lời hứa. */
      const { captureFrames, jpegSize } = await import('../src/critique.mjs');
      const { canvasFor } = await import('../src/validate.mjs');
      const idK2 = ag.create('Video 30 giây giới thiệu Claude (critic-frame)', { duration: 30, language: 'vi' });
      await ag.generate(idK2);
      const dirK = ag.dir(idK2);
      const tl0 = JSON.parse(fs.readFileSync(path.join(dirK, 'timeline.json'), 'utf8'));
      /* Biên cảnh THẬT nằm trong project.js (mảng SCENES), không phải timeline.json. */
      const blk = /const SCENES\s*=\s*\[([\s\S]*?)\];/.exec(fs.readFileSync(path.join(dirK, 'project.js'), 'utf8'));
      assert.ok(blk, 'project.js mock không có mảng SCENES — phép thử này mất chỗ đo');
      const realDurs = [...blk[1].matchAll(/dur:\s*([0-9.]+)/g)].map(m => +m[1]);
      const realStarts = realDurs.map((d, i) => +realDurs.slice(0, i).reduce((a, b) => a + b, 0).toFixed(2));
      /* Bịa timeline: mọi cảnh DÀI hơn 1.4 lần → nếu còn chụp theo timeline là sai cảnh ngay. */
      const fake = []; let acc = 0;
      for (const s of tl0.scenes) { fake.push({ ...s, start: +acc.toFixed(2), dur: +(s.dur * 1.4).toFixed(2) }); acc += s.dur * 1.4; }
      const fakeTl = { ...tl0, scenes: fake };
      const r16 = await mockSlot(async () => await captureFrames(ag.cfg, idK2, {
        tl: fakeTl, starts: fake.map(s => s.start), dur: fake.map(s => s.dur), fps: tl0.fps || 30 }));
      assert.ok(Array.isArray(r16.files) && r16.files.length === fake.length, 'phải trả đủ một khung cho mỗi cảnh: ' + r16.files.length);
      assert.ok(r16.drift >= 1, 'timeline lệch tới ' + (fake[fake.length - 1].start - realStarts[realStarts.length - 1]).toFixed(1) + 's mà không báo lệch = im mồm che bug');
      r16.starts.forEach((s, i) => assert.ok(Math.abs(s - realStarts[i]) < .02,
        `cảnh ${i + 1}: chụp ở biên timeline (${fake[i].start}) thay vì biên hình thật (${realStarts[i]}) — quan sát=${s}`));
      r16.files.forEach((f, i) => assert.ok(f.at >= realStarts[i] - .02 && f.at < realStarts[i] + realDurs[i],
        `khung cảnh ${i + 1} rơi ngoài cảnh thật của nó (at=${f.at}, cửa sổ ${realStarts[i]}..${(realStarts[i] + realDurs[i]).toFixed(2)})`));
      /* Tỉ lệ khung: đo ĐIỂM ẢNH của JPEG, không đọc lời log. */
      const doc16 = fs.readFileSync(path.join(dirK, r16.files[0].file));
      const sz16 = jpegSize(doc16);
      assert.ok(sz16 && sz16.w > sz16.h, 'video youtube 16:9 mà khung chụp vuông/dọc = bóp hình: ' + JSON.stringify(sz16));
      ag.saveMeta(idK2, { format: 'tiktok' });
      assert.deepEqual(canvasFor(dirK), { CW: 540, CH: 960, key: 'tiktok' }, 'canvasFor không chuẩn hoá theo cạnh ngắn 540 cho 9:16');
      const rV = await mockSlot(async () => await captureFrames(ag.cfg, idK2, {
        tl: fakeTl, starts: fake.map(s => s.start), dur: fake.map(s => s.dur), fps: tl0.fps || 30 }));
      const szV = jpegSize(fs.readFileSync(path.join(dirK, rV.files[0].file)));
      assert.ok(szV && szV.h > szV.w && szV.w === 540 && szV.h === 960,
        'TikTok phải chấm đúng khung DỌC 540×960 — bản vuông 640×640 từng làm model kêu oan "chữ cắt mép": ' + JSON.stringify(szV) + ' shape=' + rV.shape);
    });
    check('model theo pha: LLM_CODE_MODEL tách code/repair/edit khỏi kịch bản', async () => {
      /* Lý do có thật: LLM_MODEL=DELYAI quay pool NGẪU NHIÊN, ba build liên tiếp ba backend
         (muse-spark / DeepSeek-V4-Flash / gpt-6-luna). Build muse: code tốt nhưng lời thoại cụt
         (7.3 từ/câu, lời phủ 72%) — muốn giữ muse cho pha code mà không phải chịu nó ở pha kịch bản
         thì phải có ba vai, không phải một. */
      const { resolveModelFor } = await import('../src/llm.mjs');
      const c = { router: { model: 'MANH', chatModel: 'NHE', codeModel: 'RIENG' } };
      assert.equal(await resolveModelFor(c, 'chat'), 'NHE', 'vai hội thoại phải dùng LLM_CHAT_MODEL');
      assert.equal(await resolveModelFor(c, 'code'), 'RIENG', 'vai code phải dùng LLM_CODE_MODEL');
      assert.equal(await resolveModelFor(c, 'heavy'), 'MANH', 'kịch bản vẫn phải là LLM_MODEL');
      const khongCode = { router: { model: 'MANH', chatModel: 'NHE' } };
      assert.equal(await resolveModelFor(khongCode, 'code'), 'MANH', 'không đặt LLM_CODE_MODEL thì code về LLM_MODEL — hành vi cũ phải nguyên vẹn');
      const src = fs.readFileSync('src/agent.mjs', 'utf8');
      assert.match(src, /label === 'code'[\s\S]{0,80}label === 'repair'[\s\S]{0,80}label === 'edit'[\s\S]{0,40}\? 'code'/, 'agent không đưa cả ba pha code/repair/edit về kind "code" — tách model sẽ hỏng nửa đường');
      assert.match(fs.readFileSync('src/config.mjs', 'utf8'), /LLM_CODE_MODEL/, 'config không đọc LLM_CODE_MODEL');
      assert.match(src, /models: \{/, 'meta không ghi model theo từng pha — "model nào viết kịch bản?" sẽ lại chỉ là suy đoán');
    });
    check('wipe: 0.15s moi phia thay vi 0.4s - giam khoang chet giua canh', () => {
      const rt = fs.readFileSync(path.join('web', 'runtime.js'), 'utf8');
      const wm = /_wipes\(ctx, T\) \{[\s\S]*?\n  \}/.exec(rt);
      assert.ok(wm, 'không tìm thấy method _wipes');
      assert.ok(/\.15/.test(wm[0]), '_wipes thiếu hằng .15: ' + wm[0].slice(0, 300));
      assert.ok(!/\.4[^0-9]/.test(wm[0]), '_wipes còn hằng .4 cũ: ' + wm[0].slice(0, 300));
      const api = fs.readFileSync(path.join('src', 'prompts', 'runtime-api.md'), 'utf8');
      assert.ok(api.includes('0.15 s'), 'runtime-api.md chưa cập nhật 0.15 s');
      assert.ok(!/0\.4 s phủ trước/.test(api), 'runtime-api.md còn mô tả 0.4 s cũ');
    });
  }
  {
    const { FORMATS, getFormat } = await import('../src/presets.mjs');
    check('preset: 3 nền tảng, mặc định youtube', () => {
      assert.equal(getFormat('tiktok').h, 1920); assert.equal(getFormat('nope'), FORMATS.youtube);
      assert.equal(FORMATS.square.aspect, '1/1'); assert.equal(FORMATS.youtube.w, 1920);
    });
  }
  {
    const { storyboardPrompt, codegenPrompt } = await import('../src/prompts.mjs');
    const idF = ag.create('Video TikTok thử định dạng', { duration: 30, language: 'vi', format: 'tiktok' });
    const sbM = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'storyboard.json'), 'utf8'));
    const tlM = JSON.parse(fs.readFileSync(path.join(ag.dir(id), 'timeline.json'), 'utf8'));
    check('format: meta.format lưu + chảy vào prompt storyboard/codegen', () => {
      assert.equal(ag.meta(idF).format, 'tiktok');
      assert.ok(storyboardPrompt({ brief: 'x', duration: 30, format: 'tiktok' }).includes('9:16'), 'storyboardPrompt thiếu format');
      assert.ok(codegenPrompt({ sb: sbM, tl: tlM, header: '', format: 'tiktok' }).includes('1080×1920'), 'codegenPrompt thiếu kích thước dọc');
      assert.ok(codegenPrompt({ sb: sbM, tl: tlM, header: '', format: 'youtube' }).includes('1920×1080'), 'codegenPrompt mất kích thước ngang');
    });
  }
  check('UI: thread chat, chip tham số, fallback, QA', () => {
    const ui = fs.readFileSync(path.join('web', 'src', 'Chat.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join('web', 'src', 'state.mjs'), 'utf8') + '\n' + fs.readFileSync(path.join('web', 'src', 'api.mjs'), 'utf8');
    for (const s of ['thread', 'composer', 'msg', 'stop', "'/api/chat'", 'MessageBubble', 'fallback', 'meta.qa']) assert.ok(ui.includes(s), 'thiếu ' + s);
    for (const s of ['newCard', 'agentCard', 'renderStages(', 'renderHist(']) assert.ok(!ui.includes(s), 'còn sót ' + s);
    assert.ok(ui.includes("ev.type === 'chat'") || ui.includes("type === 'chat'"), 'SSE không xử lý event chat');
    const oc = fs.readFileSync(path.join('src', 'ai-tools.mjs'), 'utf8');
    assert.ok(/pushAction\(actions, \{ tool: name, why: note \}, [^,]+, out, Date\.now\(\) - t0\)/.test(oc), 'ai-tools chưa đo thời lượng tool (Date.now() - t0)');
  });
  check('prompt hoi thoai: chatPrompt duoc export, ORCHESTRATOR_SYSTEM theo tool-calling', async () => {
    const p = fs.readFileSync(path.join('src', 'prompts.mjs'), 'utf8');
    const { ORCHESTRATOR_SYSTEM, orchestratorPrompt, chatPrompt } = await import('../src/prompts.mjs');
    assert.ok(/export function chatPrompt\(/.test(p), 'thiếu chatPrompt export');
    assert.ok(ORCHESTRATOR_SYSTEM.includes('ĐẠO DIỄN SẢN XUẤT'), 'ORCHESTRATOR_SYSTEM thiếu literal ĐẠO DIỄN SẢN XUẤT (mock nhận diện orchestrator)');
    for (const s of ['MỘT khối json', '{"tool"', '"say"', '"why"']) assert.ok(!ORCHESTRATOR_SYSTEM.includes(s), 'ORCHESTRATOR_SYSTEM còn giao thức JSON cũ: ' + s);
    for (const s of ['function call', 'KHÔNG gọi tool', 'chỉ hỏi']) assert.ok(ORCHESTRATOR_SYSTEM.includes(s), 'ORCHESTRATOR_SYSTEM thiếu quy tắc tool-calling: ' + s);
    assert.ok(ORCHESTRATOR_SYSTEM.includes('validate PASS'), 'ORCHESTRATOR_SYSTEM thiếu điều kiện finish');
    const op = orchestratorPrompt({ brief: 'b', language: 'vi', duration: 30 });
    assert.ok(op.includes('# Bắt đầu: gọi tool đầu tiên cần thiết'), 'orchestratorPrompt còn dòng "trả khối json" cũ');
    assert.ok(!op.includes('khối json'), 'orchestratorPrompt còn hướng dẫn trả JSON');
    assert.ok(chatPrompt({ message: 'x', history: 'user: y', brief: 'b', language: 'vi', duration: 30, format: 'youtube', state: 's' }).includes('# Người dùng vừa nói'), 'chatPrompt thiếu khối message hiện tại');
  });
  check('intake: build_video + luật 3 mảnh ghép + khối "Hội thoại làm rõ"', async () => {
    const { ORCHESTRATOR_SYSTEM, chatPrompt, storyboardPrompt } = await import('../src/prompts.mjs');
    const { buildTools } = await import('../src/ai-tools.mjs');
    const cp = chatPrompt({ message: 'x', history: '(chưa có hội thoại)', brief: 'b', language: 'vi', duration: 30, format: 'youtube', state: 's' });
    assert.ok(ORCHESTRATOR_SYSTEM.includes('build_video'), 'ORCHESTRATOR_SYSTEM thiếu tool build_video');
    assert.ok(ORCHESTRATOR_SYSTEM.includes('BA MẢNH GHÉP'), 'ORCHESTRATOR_SYSTEM thiếu luật 3 mảnh ghép');
    assert.ok(Object.keys(buildTools({}, 'id-khong-dung', {})).includes('build_video'), 'buildTools thiếu build_video');
    for (const s of ['3 mảnh ghép', 'chủ đề', 'đối tượng', 'mục đích', 'build_video', 'KHÔNG gọi tool nào']) assert.ok(cp.includes(s), 'chatPrompt thiếu ' + s);
    const withD = storyboardPrompt({ brief: 'b', dialogue: 'user: cho lập trình viên Việt Nam' });
    assert.ok(withD.includes('# Hội thoại làm rõ'), 'storyboardPrompt thiếu khối hội thoại');
    assert.ok(withD.includes('cho lập trình viên Việt Nam'), 'khối hội thoại không truyền nội dung vào prompt');
    assert.ok(!storyboardPrompt({ brief: 'b' }).includes('# Hội thoại làm rõ'), 'project không có hội thoại vẫn nhận khối hội thoại');
  });
  check('lỗi dịch vụ: body HTML của CDN không tràn vào thread hội thoại', () => {
    const t = fs.readFileSync(path.join('src', 'tts.mjs'), 'utf8');
    assert.ok(/trang lỗi HTML/.test(t), 'explain() chưa gom body HTML thành một dòng gọn');
    assert.ok(!/const b = String\(body \|\| ''\)\.slice/.test(t), 'explain() vẫn nhét nguyên body vào thông báo lỗi');
  });
  check('tts: 3 provider (omnivoice/vieneu/elevenlabs) — ttsProviders từ env, header xi-api-key, body có model_id', async () => {
    /* mini server nội bộ kiểu check 'llm: gom reasoning' — không đụng mock TTS chung.
       Đợt 1 chỉ là cấu trúc: ttsProviders trong config + 2 chỗ nhỏ trong tts.mjs (auth xi-api-key, model_id).
       Pipeline vẫn lấy cfg.tts như cũ (cfgFor là đợt 2). */
    const http = await import('node:http');
    const { encodeWav } = await import('../src/wav.mjs');
    const tone = () => { const sr = 16000, n = sr >> 1, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = .4 * Math.sin(2 * Math.PI * 220 * i / sr); return encodeWav(a, sr); };
    const hits = { A: [], B: [] };
    const mkSrv = tag => http.createServer(async (rq, rs) => {
      const u = new URL(rq.url, 'http://x'); let b = ''; for await (const c of rq) b += c;
      hits[tag].push({ method: rq.method, path: u.pathname, headers: rq.headers, body: b ? JSON.parse(b) : null });
      if (rq.method === 'GET' && u.pathname === '/v1/voices') { rs.writeHead(200, { 'content-type': 'application/json' }); return rs.end(JSON.stringify({ voices: [{ voice_id: 'v' + tag, name: 'Giọng ' + tag }] })); }
      rs.writeHead(200, { 'content-type': 'audio/wav' }); return rs.end(tone());
    });
    const [sA, sB] = [mkSrv('A'), mkSrv('B')];
    await Promise.all([new Promise(r => sA.listen(0, '127.0.0.1', r)), new Promise(r => sB.listen(0, '127.0.0.1', r))]);
    try {
      const { synthesize, listVoices, ensureVoice } = await import('../src/tts.mjs');
      const tts2 = port => ({ url: `http://127.0.0.1:${port}`, key: 'kB' , voiceId: 'vB', voiceName: '', language: 'vi', speed: 1, header: 'xi-api-key', model: 'eleven_multilingual_v2' });
      const cfgA = { tts: { url: `http://127.0.0.1:${sA.address().port}`, key: 'kA', voiceId: 'vA', voiceName: '', language: 'vi', speed: 1, header: 'bearer' } };
      const cfgB = { tts: tts2(sB.address().port) };
      const voices = await listVoices(cfgA);
      assert.deepEqual(voices, [{ voice_id: 'vA', name: 'Giọng A' }], 'listVoices phải hỏi đúng URL provider A');
      await synthesize(cfgA, 'vA', 'Câu A');
      const postA = hits.A.find(h => h.method === 'POST');
      assert.ok(postA && postA.path === '/v1/text-to-speech/vA', 'synthesize(cfgA) phải POST tới URL của A');
      assert.equal(postA.headers['x-api-key'], 'kA', 'provider thường vẫn giữ auth x-api-key như cũ');
      assert.ok(!postA.body.model_id, 'provider không đặt model thì body không có model_id');
      /* Rơi vào voices[0] phải NÓI RA, không được im lặng. Đo thật trên máy dev: .env khai
         TTS_VIENEU_VOICE_NAME="Hoàng Hoan" — tên đó KHÔNG có trong 25 preset — ensureVoice lặng lẽ trả
         "Adam bựa" và video sản phẩm đọc bằng giọng nhại, không một dòng báo. Hai chiều: tên sai phải
         cảnh báo kèm danh sách tên thật; tên ĐÚNG thì phải im (chặn warn giả). */
      const warnLines = [];
      await ensureVoice({ tts: { ...cfgA.tts, voiceId: '', voiceName: 'Hoàng Hoan' } }, m => warnLines.push(m));
      assert.ok(warnLines.some(w => /KHÔNG có trong thư viện/.test(w) && /Giọng A/.test(w)), 'giọng sai tên rơi thầm vào giọng đầu danh sách: ' + JSON.stringify(warnLines));
      const quietLines = [];
      await ensureVoice({ tts: { ...cfgA.tts, voiceId: '', voiceName: 'Giọng A' } }, m => quietLines.push(m));
      assert.ok(quietLines.length === 1 && !/KHÔNG có trong thư viện/.test(quietLines[0]), 'giọng khớp tên mà vẫn cảnh báo — warn giả: ' + JSON.stringify(quietLines));
      const nA = hits.A.length;
      await synthesize(cfgB, 'vB', 'Câu B');
      assert.equal(hits.A.length, nA, 'request của provider B không được rơi vào server A');
      const postB = hits.B.find(h => h.method === 'POST');
      assert.ok(postB && postB.path === '/v1/text-to-speech/vB', 'synthesize(cfgB) phải POST tới đúng URL của B');
      assert.equal(postB.headers['xi-api-key'], 'kB', 'ElevenLabs phải nhận header xi-api-key');
      assert.ok(!postB.headers.authorization && !postB.headers['x-api-key'], 'không được gửi kèm authorization/x-api-key cũ khi header là xi-api-key');
      assert.equal(postB.body.model_id, 'eleven_multilingual_v2', 'body phải có model_id khi cfg.tts.model được đặt');

      /* cấu trúc ttsProviders: file env tạm qua MOTION_ENV để không phụ thuộc .env máy dev */
      const withEnv = txt => { const f = path.join(os.tmpdir(), `motion-agent-tts-prov-${process.pid}-${Math.random().toString(36).slice(2)}.env`); fs.writeFileSync(f, txt); return f; };
      const envFull = withEnv([
        'TTS_URL=https://tts-old.example', 'TTS_KEY=k-old', 'TTS_VOICE_ID=ov1', 'TTS_VOICE_NAME=old_voice', 'TTS_SPEED=1.2',
        'TTS_PROVIDER=vieneu',
        'TTS_OMNIVOICE_URL=http://omni.example', 'TTS_OMNIVOICE_KEY=k-omni',
        'TTS_VIENEU_URL=http://127.0.0.1:9', 'TTS_VIENEU_VOICE_NAME=vieneu-p25', 'TTS_VIENEU_VOICE_ID=vp-25',
        'TTS_ELEVEN_URL=https://api.elevenlabs.io', 'TTS_ELEVEN_KEY=k-eleven', 'TTS_ELEVEN_MODEL=eleven_multilingual_v2',
      ].join('\n'));
      const oldME = process.env.MOTION_ENV; process.env.MOTION_ENV = envFull;
      try {
        const c2 = loadConfig();
        assert.ok(c2.ttsProviders, 'loadConfig phải trả ttsProviders');
        assert.deepEqual(Object.keys(c2.ttsProviders).sort(), ['elevenlabs', 'omnivoice', 'vieneu'], 'nhóm có URL mới được tồn tại');
        const v = c2.ttsProviders.vieneu;
        assert.deepEqual([v.id, v.label, v.url, v.voiceId, v.voiceName, v.header], ['vieneu', 'VieNeu (local)', 'http://127.0.0.1:9', 'vp-25', 'vieneu-p25', 'bearer'], 'entry vieneu sai shape');
        const el = c2.ttsProviders.elevenlabs;
        assert.deepEqual([el.id, el.url, el.key, el.model, el.header], ['elevenlabs', 'https://api.elevenlabs.io', 'k-eleven', 'eleven_multilingual_v2', 'xi-api-key'], 'entry elevenlabs sai shape');
        const om = c2.ttsProviders.omnivoice;
        assert.deepEqual([om.id, om.url, om.key, om.header], ['omnivoice', 'http://omni.example', 'k-omni', 'bearer'], 'entry omnivoice sai shape');
        assert.equal(c2.ttsProvider, 'vieneu', 'TTS_PROVIDER phải ra cfg.ttsProvider (chưa chọn theo project)');
        /* back-compat: cfg.tts cũ đọc TTS_URL/TTS_KEY/… nguyên vẹn, là provider default */
        assert.deepEqual([c2.tts.url, c2.tts.key, c2.tts.voiceId, c2.tts.voiceName, c2.tts.speed], ['https://tts-old.example', 'k-old', 'ov1', 'old_voice', 1.2], 'biến TTS_* cũ phải hoạt động y nguyên');
        /* TTS_PROVIDER trỏ nhóm KHÔNG có URL → nhóm đó không tồn tại, về default */
        const envHalf = withEnv(['TTS_PROVIDER=elevenlabs', 'TTS_VIENEU_URL=http://127.0.0.1:9'].join('\n'));
        process.env.MOTION_ENV = envHalf;
        const c3 = loadConfig();
        assert.deepEqual(Object.keys(c3.ttsProviders), ['vieneu'], 'nhóm không có URL phải biến mất dù TTS_PROVIDER có nhắc');
        fs.rmSync(envHalf, { force: true });
      } finally {
        if (oldME === undefined) delete process.env.MOTION_ENV; else process.env.MOTION_ENV = oldME;
        fs.rmSync(envFull, { force: true });
      }
    } finally { sA.close(); sB.close(); }
  });
  check('skills: 7 gói đầy đủ, quy tắc lời đọc + rubric QA nằm trong prompt thật', () => {
    const dirs = fs.readdirSync(path.join(cfg.root, 'skills')).filter(d => fs.existsSync(path.join(cfg.root, 'skills', d, 'SKILL.md')));
    assert.equal(dirs.length, 7, 'skills=' + dirs.length);
    assert.ok(call('storyboard').messages[1].content.includes('tám mươi lăm phần trăm'), 'thiếu quy tắc say tiếng Việt');
    assert.ok(call('code').messages[1].content.includes('rubric QA'), 'thiếu rubric QA');
  });
  {
    const { resolveModelFor } = await import('../src/llm.mjs');
    check('model: dieu phoi di qua LLM_CHAT_MODEL, code van model manh', async () => {
      const c2 = { router: { ...cfg.router, model: '', chatModel: 'mock/gpt-lite' } };
      assert.equal(await resolveModelFor(c2, 'chat'), 'mock/gpt-lite', 'kind chat phải trả chatModel');
      assert.equal(await resolveModelFor(c2, 'heavy'), 'mock/claude-sonnet', 'kind heavy phải bỏ qua chatModel');
      assert.equal(await resolveModelFor({ router: { ...cfg.router, model: 'DELYAI', chatModel: '' } }, 'chat'), 'DELYAI', 'chatModel trống → hành vi cũ');
      const idM = ag.create('Video chat thử model', { duration: 30, language: 'vi' });
      ag.saveMeta(idM, { id: idM }); const prev = cfg.router.chatModel; cfg.router.chatModel = 'mock/gpt-lite';
      try { await ag.generate(idM); } finally { cfg.router.chatModel = prev; }
      const md = l => JSON.parse(fs.readFileSync(path.join(ag.dir(idM), 'llm', fs.readdirSync(path.join(ag.dir(idM), 'llm')).find(x => x.endsWith('-' + l + '.json'))), 'utf8')).model;
      assert.equal(md('orchestrator'), 'mock/gpt-lite', 'orchestrator không dùng model nhẹ: ' + md('orchestrator'));
      assert.equal(md('code'), 'mock/claude-sonnet', 'code bị hạ cấp: ' + md('code'));
    });
  }
  {
    const { runChatTurn } = await import('../src/orchestrator.mjs');
    const { chatPrompt } = await import('../src/prompts.mjs');
    const { chatHistory } = await import('../src/agent.mjs');
    /* MOCK_AGENT là biến toàn cục của process → hai lượt hội thoại chạy song song sẽ đè mode của nhau.
       withMock xếp hàng (chuỗi promise) để mỗi lượt độc chiếm cửa sổ env, và luôn xoá cờ trong finally. */
    let mockQ = Promise.resolve();
    const withMock = (mode, fn) => { const p = mockQ.then(async () => { process.env.MOCK_AGENT = mode; try { return await fn(); } finally { delete process.env.MOCK_AGENT; } }); mockQ = p.catch(() => {}); return p; };
    check('hoi thoai: luot chi tra loi (finish+say) khong dong tool', async () => {
      const idC = ag.create('Video chat thread', { duration: 30, language: 'vi' }); await ag.generate(idC);
      const before = ag.meta(idC).versions, ev = [];
      const a2 = new Agent({ ...cfg }, { log: () => {}, emit: e => ev.push(e) });
      try { await withMock('answer', () => runChatTurn(a2, idC, 'Video này mấy cảnh?')); } finally { delete process.env.MOCK_AGENT; }
      const th = chatHistory(a2.meta(idC));
      assert.equal(th.at(-1).role, 'agent'); assert.ok(/6 cảnh/.test(th.at(-1).text), JSON.stringify(th.at(-1)));
      assert.ok(ev.some(e => e.type === 'chat'), 'không emit event chat');
      assert.equal(a2.meta(idC).agent.steps, 1, 'lượt trả lời phải tốn đúng 1 bước');
      assert.equal(a2.meta(idC).versions, before, 'không được sửa code');
      assert.ok(!(a2.meta(idC).chat.at(-1).tools || []).length, 'lượt chỉ trả lời mà vẫn gắn chip tool vào bong bóng');
      assert.ok(chatPrompt({ message: 'x', history: 'user: y', brief: 'b', language: 'vi', duration: 30, format: 'youtube', state: 's' }).includes('# Người dùng vừa nói'));
    });
    check('hoi thoai: luot chi tra loi bang text khong tool van hop le (khong bi coi la loi)', async () => {
      const idC = ag.create('Video chat text answer', { duration: 30, language: 'vi' }); await ag.generate(idC);
      const a4 = new Agent({ ...cfg }, { log: () => {} });
      let mX;
      try { await withMock('textanswer', () => a4.chat(idC, 'chào bạn')); mX = a4.meta(idC); } finally { delete process.env.MOCK_AGENT; }
      const th = chatHistory(mX);
      assert.equal(th.at(-1).role, 'agent', 'thiếu câu trả lời: ' + JSON.stringify(th.at(-1)));
      assert.ok(/chủ đề gì/.test(th.at(-1).text || ''), 'text không khớp kịch bản textanswer');
      assert.ok(!th.some(x => x.kind === 'error'), 'lượt text-only bị coi là lỗi: ' + JSON.stringify(th.filter(x => x.kind === 'error')));
      assert.notEqual(mX.status, 'error', 'status không được là error');
      assert.equal(mX.status, 'ready', 'project đã validate → status phải về ready, không kẹt running');
    });
    /* check escalation đã xoá (M2): tool-calling native không còn lớp parse-fail để thăng cấp model. */
  }
  await Promise.all(pending); // check async (model:, hoi thoai:) chạy xong trước khi khối --render đổi biến MOCK_* — tránh cờ mock rò rỉ sang nhau
  check('agent: emit thinking + skill, meta.chat co thinking', async () => {
    const ags = fs.readFileSync(path.join('src', 'agent.mjs'), 'utf8');
    assert.ok(/type: 'thinking'/.test(ags), 'chưa phát event thinking');
    assert.ok(/type: 'skill'/.test(ags), 'chưa phát event skill');
    assert.ok(/PHASE_SKILLS/.test(ags), 'thiếu map PHASE_SKILLS');
    const { PHASE_SKILLS } = await import('../src/agent.mjs');
    for (const [phase, list] of Object.entries(PHASE_SKILLS))
      for (const s of list) assert.ok(fs.existsSync(path.join(cfg.root, s.id)), `skill ${phase}:${s.id} không tồn tại — liệt kê khối không nạp là nói dối`);
    assert.ok(fs.existsSync(path.join(cfg.root, 'scripts', 'qa_video.py')), 'QA script runtime phải còn ở scripts/ sau khi archive skills');
    assert.ok(PHASE_SKILLS.storyboard?.some(s => /vietnamese-vo-guide\.md$/.test(s.id)), 'storyboard phải nạp hướng dẫn VO tiếng Việt (voGuide, prompts.mjs:168)');
    assert.ok(PHASE_SKILLS.code?.some(s => /codegen-craft/.test(s.id)), 'code phải nạp codegen-craft (prompts.mjs:198)');
    const orc = fs.readFileSync(path.join('src', 'orchestrator.mjs'), 'utf8');
    assert.ok(/type: 'thinking'/.test(orc), 'turn() chưa phát thinking khi model chat stream reasoning');
  });
  {
    const { startServer } = await import('../src/server.mjs');
    check('http: POST /api/chat = intake hai pha (hỏi rồi dựng), va cancel', async () => {
      const srv = await startServer({ ...cfg, port: 0, host: '127.0.0.1' });
      const port = srv.address().port;
      const post = async (p, b) => { const r = await fetch(`http://127.0.0.1:${port}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, j: await r.json().catch(() => ({})) }; };
      const wait = async (id, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const g = await (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json(); if (!g.running) return g; await new Promise(r => setTimeout(r, 150)); } throw new Error('job không kết thúc'); };
      try {
        assert.equal((await post('/chat', { message: '   ' })).code, 400, 'message rỗng phải 400');
        /* PHA 1: "xin chào" tạo project nhưng agent phải HỎI LẠI, không được dựng */
        process.env.MOCK_AGENT = 'intake'; let gi, idN;
        try {
          const nc = await post('/chat', { message: 'xin chào', duration: 30, format: 'youtube', language: 'vi' });
          assert.equal(nc.code, 202, 'create phải trả 202: ' + JSON.stringify(nc.j)); idN = nc.j.id; assert.ok(idN, 'create không trả id');
          gi = await wait(idN);
        } finally { delete process.env.MOCK_AGENT; }
        assert.equal(gi.storyboard, null, 'gửi "xin chào" vẫn sinh kịch bản — intake hỏng: ' + JSON.stringify(gi.chat).slice(0, 200));
        assert.equal(gi.chat.filter(x => x.role === 'user').length, 1, 'message user lúc tạo thiếu hoặc ghi đúp: ' + JSON.stringify(gi.chat).slice(0, 200));
        assert.equal(gi.chat.at(-1).role, 'agent', 'lượt intake thiếu câu trả lời: ' + JSON.stringify(gi.chat).slice(0, 200));
        assert.match(gi.chat.at(-1).text, /\?\s*$/, 'lượt intake phải hỏi lại một câu: ' + gi.chat.at(-1).text);
        assert.notEqual(gi.meta.status, 'error', 'lượt text-only bị coi là lỗi: ' + gi.meta.error);
        assert.ok(!(gi.meta.agent?.actions || []).some(a => a.ok), 'lượt intake vẫn chạy tool: ' + JSON.stringify(gi.meta.agent?.actions));
        /* PHA 2: người dùng trả lời đủ 3 mảnh ghép → build_video dựng cả pipeline qua cùng endpoint */
        process.env.MOCK_AGENT = 'build'; let gb;
        try { assert.equal((await post('/chat', { id: idN, message: 'video giới thiệu harness motion-agent cho lập trình viên Việt Nam, xem xong muốn tự tạo video đầu tiên' })).code, 202); gb = await wait(idN); } finally { delete process.env.MOCK_AGENT; }
        assert.ok(gb.storyboard && gb.storyboard.scenes.length === 6, 'build_video không ra kịch bản: ' + JSON.stringify(gb.meta.agent?.actions));
        assert.equal(gb.meta.validation?.ok, true, 'build_video chưa PASS: ' + JSON.stringify(gb.meta.validation?.errors || []).slice(0, 200));
        assert.equal(gb.meta.status, 'ready', 'status=' + gb.meta.status + ' error=' + gb.meta.error);
        assert.match(gb.meta.brief, /lập trình viên/, 'brief không được cập nhật từ args.brief: ' + gb.meta.brief);
        assert.equal((gb.meta.agent?.actions || []).filter(a => a.tool === 'build_video' && a.ok).length, 1, 'thiếu lượt build_video ok: ' + JSON.stringify(gb.meta.agent?.actions));
        /* Đợt 4: mock (giống orchestrator thật) nêu ba phương án rồi chốt args.style → build_video PHẢI ghi
           pin from 'chat' và nhãn đó phải sống tới storyboard. Đây là đầu-cuối của cả dây intake style. */
        assert.deepEqual(gb.meta.stylePin && { id: gb.meta.stylePin.id, from: gb.meta.stylePin.from }, { id: 'retro_terminal', from: 'chat' }, 'build_video không nhận args.style: ' + JSON.stringify(gb.meta.stylePin));
        assert.equal(gb.storyboard.style_id, 'retro_terminal', 'style đã chốt không vào được kịch bản: ' + gb.storyboard.style_id);
        assert.equal(gb.meta.styleLaw, undefined, 'có pin từ hội thoại mà cổng xoay vòng vẫn bắn');
        /* Dòng đề xuất phải do HARNESS nói vào thread — đúng cái build thật 182836 thiếu (model chọn style
           trong im lặng, người dùng không thấy phương án nào để mà đổi). */
        const ann = (gb.chat || []).filter(c => c.role === 'agent' && /Chữ ký thị giác: `retro_terminal`/.test(c.text));
        assert.equal(ann.length, 1, 'thread thiếu (hoặc đúp) dòng đề xuất style của harness: ' + JSON.stringify((gb.chat || []).map(c => c.role + ':' + String(c.text).slice(0, 44))));
        assert.ok(/phương án còn lại/.test(ann[0].text) && /đổi sang/.test(ann[0].text), 'dòng đề xuất thiếu phương án thay thế hoặc cách đổi: ' + ann[0].text);
        const ld = path.join(ag.dir(idN), 'llm');
        const sbDump = JSON.parse(fs.readFileSync(path.join(ld, fs.readdirSync(ld).find(f => f.endsWith('-storyboard.json'))), 'utf8'));
        assert.ok(/# Hội thoại làm rõ/.test(sbDump.messages[1].content), 'prompt kịch bản thiếu khối hội thoại intake');
        assert.ok(/muốn tự tạo video đầu tiên/.test(sbDump.messages[1].content), 'câu trả lời intake không tới prompt kịch bản');

        /* CỔNG XUẤT phải BÁO cho client khi nó chặn. Đường cũ: job() chỉ console.error ở server, nên
           "Xuất video" trên project còn lỗi bố cục cho ra đúng một thanh tiến trình dừng ở "Đang chuẩn
           bị…" — đo 12/10 khi probe UI thật (lawLeft=2): MP4 đúng là không sinh, nhưng người dùng
           không được nói vì sao, và không có đường nào để họ quyết định "vẫn xuất". */
        ag.saveMeta(idN, { validation: { ...(ag.meta(idN).validation || {}), ok: true, lawLeft: 2 } });
        const outN = path.join(ag.dir(idN), 'out.mp4');
        if (fs.existsSync(outN)) fs.unlinkSync(outN);
        const evRes = await fetch(`http://127.0.0.1:${port}/api/projects/${idN}/events`);
        const rc = await post(`/projects/${idN}/render`, { size: '720p' });
        assert.equal(rc.code, 202, 'POST /render phải 202 rồi lỗi nằm ở job (không phải HTTP 4xx): ' + rc.code);
        const rd = evRes.body.getReader(), dec = new TextDecoder();
        let buf = '', jobErr = null; const tE = Date.now() + 25000;
        while (Date.now() < tE && !jobErr) {
          const { done, value } = await rd.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          for (const line of buf.split('\n')) { if (!line.startsWith('data:')) continue; try { const e = JSON.parse(line.slice(5).trim()); if (e.type === 'job' && e.status === 'error') jobErr = e.error; } catch { /* chưa đủ dòng */ } }
          if (buf.length > 8000) buf = buf.slice(-2000);
        }
        await rd.cancel().catch(() => {});
        assert.ok(jobErr, 'cổng chặn mà client không nhận được lỗi — UI sẽ im lặng ở "Đang chuẩn bị…"');
        assert.match(String(jobErr), /lỗi chất lượng/, 'thông báo phải nói vì sao bị chặn: ' + jobErr);
        assert.equal(fs.existsSync(outN), false, 'đã chặn mà vẫn có out.mp4 = cổng đi vòng');

        const idC = ag.create('Video chat http', { duration: 30, language: 'vi' }); await ag.generate(idC);
        process.env.MOCK_AGENT = 'answer'; let t, g2;
        try { t = await post('/chat', { id: idC, message: 'Mấy cảnh?' }); g2 = await wait(idC); } finally { delete process.env.MOCK_AGENT; }
        assert.equal(t.code, 202);
        const us = g2.chat.filter(x => x.role === 'user');
        assert.equal(us.length, 1, 'message user bị ghi đúp: ' + JSON.stringify(us));
        assert.ok(/Mấy cảnh/.test(us[0].text));
        assert.ok(g2.chat.some(x => x.role === 'agent' && /6 cảnh/.test(x.text)), 'thread thiếu câu trả lời: ' + JSON.stringify(g2.chat).slice(0, 240));

        assert.equal((await post('/chat', { id: 'khong-ton-tai-abc', message: 'x' })).code, 404);
        const c = await post(`/projects/${idC}/cancel`, {});
        assert.equal(c.code, 200); assert.equal(c.j.cancelling, true);
        // đường cũ của CLI/UI phải còn nguyên: /api/projects và /edit vẫn được dispatch (400 chứ không 404)
        assert.equal((await post('/projects', { brief: '   ' })).code, 400, 'POST /api/projects bị chặn route chat che mất');
        assert.equal((await post(`/projects/${idC}/edit`, {})).code, 400, 'POST /edit không còn chặn thiếu instruction');
        assert.ok((await (await fetch(`http://127.0.0.1:${port}/api/projects`)).json()).some(p => p.id === idC), 'danh sách project thiếu project vừa chat');
      } finally { srv.close(); srv.closeAll?.(); }
    });
    await Promise.all(pending); // http: chạy một mình, không tranh MOCK_AGENT/MOCK_AGENT_RENDER với khối --render
    /* safeJoin là cổng chống path traversal của MỌI file tĩnh (preview.jpg, out.mp4, project.js).
       Bug đo 13/10: `path.join/normalize` đổi dấu gạch về `path.sep` của hệ điều hành, còn `root` thô
       thì không — nên PROJECTS_DIR ghi kiểu gạch chéo (`D:/tmp/x` trong .env Windows, hoặc mọi đường
       dẫn container) làm `startsWith(root + path.sep)` SAI với mọi file hợp lệ ⇒ server trả 403 cho
       toàn bộ asset của mọi project. Control hai chiều: file thường phải qua, mọi kiểu `..` phải chết. */
    check('http: safeJoin so đúng trên cả hai kiểu đường dẫn, vẫn chặn vượt root', async () => {
      const { safeJoin } = await import('../src/http.mjs');
      const base = path.resolve(process.cwd(), 'tmp-x', 'projects');
      const slashRoot = base.split(path.sep).join('/');      // kiểu .env Windows / Linux
      const nativeRoot = base;                                // kiểu hệ điều hành sinh ra
      for (const root of [slashRoot, nativeRoot]) {
        const f = safeJoin(root, 'abc/project.js');
        assert.ok(f, `root "${root}": file hợp lệ bị từ chối = 403 hàng loạt cho mọi asset`);
        assert.ok(f.endsWith(path.join('abc', 'project.js')), `ghép sai đường: ${f}`);
        assert.ok(path.isAbsolute(f), 'safeJoin phải trả đường dẫn tuyệt đối để fs đọc được: ' + f);
      }
      const escapes = ['../escape.js', 'a/../../escape.js', '..%2F..%2Fescape.js', '..' + path.sep + 'escape.js',
        'abc/..' + path.sep + '..' + path.sep + 'escape.js'];
      for (const root of [slashRoot, nativeRoot])
        for (const bad of escapes)
          assert.equal(safeJoin(root, bad), null, `root "${root}" để "${bad}" vượt ra ngoài — cổng chống traversal đã hỏng`);
      /* đường dẫn tuyệt đối nằm ngoài root cũng phải chết, kể cả khi root tương đối (cfg.projectsDir
         mặc định là 'projects' — tương đối mà so sai thì mọi thứ ngoài cwd lọt qua) */
      assert.equal(safeJoin(nativeRoot, path.resolve(base, '..', 'outside.js')), null, 'tuyệt đối ngoài root phải null');
      const rel = safeJoin('projects', 'abc/out.mp4');
      assert.ok(rel && path.isAbsolute(rel) && rel.endsWith(path.join('projects', 'abc', 'out.mp4')), 'root tương đối phải resolve vào trong projects/: ' + rel);
      assert.equal(safeJoin('projects', '../etc/passwd'), null, 'root tương đối mà cho ../ thoát là hỏng');
    });
    /* Task 5: `revise_project` từng in "đã sửa và validate PASS" khi lawLeft còn 7 (đo build
       20261013-132734) — model tưởng việc đã xong trong khi cổng MP4 vẫn chặn. Đo bằng reviseReport
       THUẦN, không gọi a.edit: thêm một lượt model là lệch hàng đợi response của mock và làm đỏ
       check khác vì lý do sai (bài học đã ghi ở rail tiến bộ). */
    check('revise_project: không báo PASS khi còn lỗi bố cục', async () => {
      const { reviseReport } = await import('../src/ai-tools.mjs');
      const srcTxt = fs.readFileSync(path.join(cfg.root, 'src', 'ai-tools.mjs'), 'utf8');
      // chiều báo đúng: ok kỹ thuật + còn luật => không được có chữ PASS, phải nêu ĐÚNG số lỗi
      const still = reviseReport({ ok: true, errors: [], lawLeft: 7 });
      assert.ok(!/validate PASS/.test(still), 'còn 7 lỗi bố cục mà báo PASS: ' + still);
      assert.match(still, /CÒN 7 LỖI BỐ CỤC/, 'phải nêu đúng số lỗi còn lại: ' + still);
      assert.match(still, /cổng xuất MP4 vẫn chặn/, 'phải nói hệ quả (không ship được), không chỉ đưa số');
      assert.match(still, /check_project/, 'phải chỉ bước kế tiếp, nếu không model đứng yên');
      // chiều PASS thật: lawLeft = 0 thì phải giữ nguyên literal cũ (assert khác đang khoá nó)
      assert.equal(reviseReport({ ok: true, errors: [], lawLeft: 0 }), 'đã sửa và validate PASS');
      // chiều lỗi kỹ thuật: giữ nguyên literal cũ
      assert.equal(reviseReport({ ok: false, errors: ['a', 'b'], lawLeft: 0 }), 'sửa xong nhưng còn 2 lỗi');
      // và RUN phải đi qua hàm này — nếu ai đó phục lại literal trong RUN thì check này phải đỏ
      const runBlock = srcTxt.slice(srcTxt.indexOf('revise_project: async'), srcTxt.indexOf('const RAIL_CANCEL'));
      assert.ok(/reviseReport\(/.test(runBlock), 'RUN của revise_project không còn gọi reviseReport ⇒ cổng PASS/PASS-giả trở lại');
      assert.ok(!/'đã sửa và validate PASS'/.test(runBlock), 'literal PASS quay lại trong RUN là chỗ đã nói dối build 132734');
    });
    /* Task 6 (C5): oversound phải biết NGAY KHI VIẾT XONG — build 20 s (bench/baseline-real.json) trả
       306.002 token vào vì MỖI lượt write_storyboard kéo theo TTS + codegen + validate (~180k token
       việc phí phía sau). Kiểm chứng bằng HÀM THUẦN: không thêm lượt LLM nào (bài học rail tiến bộ —
       một lượt model phụ là lệch hàng đợi response của mock và làm đỏ check khác vì lý do sai). */
    check('C5 wordBudgetOf: đếm câu storyboard so trần durationPlan + đủ nhánh null', async () => {
      const { wordBudgetOf } = await import('../src/agent.mjs');
      /* 4 cảnh × 4 câu = 16 câu cho video 20 s. Trần linesMax của chính durationPlan là 9 — bản plan
         dùng 3×3=9 câu và assert want < 9, SAI số (đo: want đúng bằng 9 ⇒ over 1.0, không oversound),
         nên số liệu test phải dày hơn thật chứ không nới công thức. */
      const sb = { scenes: [0, 1, 2, 3].map(() => ({ lines: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }] })) };
      const wb = wordBudgetOf({ duration: 20, storyboard: sb, speechRate: { secPerLine: 1.81, speechBased: true } });
      assert.equal(wb.got, 16, 'got phải là TỔNG câu trên mọi cảnh (4 cảnh × 4 câu): ' + wb.got);
      assert.ok(wb.want > 0 && wb.want < 16, `20 s không gánh nổi 16 câu: want=${wb.want}`);
      assert.equal(wb.over, +(16 / wb.want).toFixed(2), 'over = got / want');
      assert.ok(wb.over > 1.15 && wb.cut === 16 - wb.want, `phải nói CẮT bao nhiêu câu: over=${wb.over} cut=${wb.cut}`);
      // Đủ nhánh null — "cổng im lặng" là hành vi ĐÚNG, không phải hỏng, và không được chia 0.
      assert.equal(wordBudgetOf({ duration: 20, storyboard: { scenes: [] } }), null, 'storyboard rỗng thì cổng im, không chia 0');
      assert.equal(wordBudgetOf({ duration: 20, storyboard: null }), null, 'không có storyboard thì im');
      assert.equal(wordBudgetOf({ duration: 0, storyboard: sb }), null, 'không có duration thì im');
      assert.equal(wordBudgetOf({ duration: 20, storyboard: { scenes: [{ lines: [] }] } }), null, '0 câu thì im');
      assert.equal(wordBudgetOf({}), null, 'gọi rỗng không được ném');
      // cảnh thiếu lines / lines không phải mảng => không được ra NaN
      const partial = wordBudgetOf({ duration: 20, storyboard: { scenes: [{}, { lines: [{ text: 'x' }] }] } });
      assert.equal(partial.got, 1, 'cảnh thiếu lines phải tính 0 câu, không NaN: ' + partial.got);
      assert.ok(Number.isFinite(partial.over) && partial.cut === 0, `trong ngân sách thì cut=0: over=${partial.over} cut=${partial.cut}`);
      // Wiring tĩnh: stageStoryboard phải ghi meta.wordBudget (đây là thứ PRE đọc sau này).
      const srcTxt = fs.readFileSync(path.join(cfg.root, 'src', 'agent.mjs'), 'utf8');
      const block = srcTxt.slice(srcTxt.indexOf('async stageStoryboard'), srcTxt.indexOf('async stageVoice'));
      assert.match(block, /wordBudgetOf\(/, 'stageStoryboard không gọi wordBudgetOf ⇒ meta.wordBudget không bao giờ tồn tại');
      assert.match(block, /saveMeta\(id, \{ wordBudget/, 'stageStoryboard không ghi meta.wordBudget');
    });
    /* ĐIỀU KIỆN CHẶN (đổi so với plan, đã đo trên mock): chỉ chặn khi oversound **và** phần THỜI LƯỢNG
       ra ngoài dải 50 % của đơn hàng — bằng chứng là drift ĐÃ ĐO hoặc ước lượng video trước TTS. Plan
       đòi chặn ngay khi oversound ⇒ hàng chục check dựng video bằng mock đỏ, vì kịch bản mock 15 câu
       luôn dày hơn trần của 15–20 s. Tiền thật bị đốt ở các lượt VIẾT LẠI một kịch bản đã chứng minh là
       quá dài (build 20 s: 5 storyboard). Chủ trương 18/10: trong dải 50 % thì không hỏi, không cắt. */
    check('C5 wordGate: chặn khi oversound VÀ video ngoài dải 50%, im khi chưa có bằng chứng', async () => {
      const { wordGate, PRE } = await import('../src/ai-tools.mjs');
      const over = { want: 6, got: 9, over: 1.5, cut: 3 };
      const driftLong = { want: 20, got: 32, pct: .6, why: 'thừa lời' };
      // chiều CHẶN: oversound + chính project này đo nó dài hơn 60 % (ngoài dải)
      const msg = wordGate({ duration: 20, wordBudget: over, durationDrift: driftLong });
      assert.match(String(msg), /CẮT BỚT 3 CÂU/, 'oversound đã chứng minh mà cho đọc giọng = đốt TTS + codegen: ' + msg);
      assert.match(String(msg), /write_storyboard/, 'phải chỉ đường thoát là viết kịch bản, không phải sửa code');
      // chiều IM 1: oversound nhưng CHƯA từng đo drift ⇒ lượt dựng đầu, chưa có bằng chứng tốn tiền
      assert.equal(wordGate({ duration: 20, wordBudget: over }), null, 'chặn từ lượt đầu là cãi nhau với mock và với cả bản nháp đúng');
      // chiều IM 2: drift ÂM (video NGẮN hơn xin) ⇒ cắt câu là làm bệnh nặng thêm
      assert.equal(wordGate({ duration: 20, wordBudget: over, durationDrift: { want: 20, got: 17, pct: -.15, why: 'thiếu lời' } }), null, 'video đang THIẾU lời mà bảo cắt câu là sửa sai bằng sai khác');
      // chiều IM 3: drift dài nhưng còn TRONG dải 50 % của đơn hàng
      assert.equal(wordGate({ duration: 20, wordBudget: over, durationDrift: { want: 20, got: 22.9, pct: .145, why: 'ok' } }), null, '+14,5 % thì chủ trương 18/10 là đi thẳng, đừng chặn');
      // chiều IM 4: +30 % video vẫn là TRONG dải — số câu vượt trần tự nó KHÔNG còn là án
      assert.equal(wordGate({ duration: 20, wordBudget: { want: 20, got: 23, over: 1.15, cut: 3 }, durationDrift: { want: 20, got: 26, pct: .3, why: 'thừa lời' } }), null,
        'drift đã đo +30 % mà vẫn chặn + hỏi là đúng cái vòng lặp chủ trương 18/10 bãi bỏ');
      assert.match(String(wordGate({ duration: 20, wordBudget: { want: 20, got: 24, over: 1.6, cut: 4 }, durationDrift: driftLong })), /CẮT BỚT 4 CÂU/, '32s/20s = +60 % > 50 % thì PHẢI chặn');
      // chiều IM 5: project chưa có wordBudget = TOÀN BỘ project cũ + mọi build mock ⇒ cổng tuyệt đối im
      assert.equal(wordGate({ duration: 20, durationDrift: driftLong }), null, 'thiếu số đo mà chặn là chặn bừa');
      assert.equal(wordGate({}), null, 'meta rỗng không được ném');
      // Nối vào PRE thật (agent thật, không lượt LLM nào): make_voice + write_code cùng một cổng.
      const idC = ag.create('C5 cổng từ', { duration: 20, language: 'vi' });
      fs.writeFileSync(path.join(ag.dir(idC), 'storyboard.json'), JSON.stringify({ scenes: [{ lines: [{ text: 'a' }] }] }));
      ag.saveMeta(idC, { wordBudget: over, durationDrift: driftLong });
      assert.match(String(PRE.make_voice(ag, idC)), /CẮT BỚT 3 CÂU/, 'PRE.make_voice chưa đi qua wordGate');
      assert.match(String(PRE.write_code(ag, idC)), /CẮT BỚT 3 CÂU/, 'PRE.write_code chưa đi qua wordGate (chặn một phía là vòng lặp)');
      // Đường thoát: write_storyboard KHÔNG bao giờ bị cổng này chặn — nếu chặn thì project hết cửa.
      assert.equal(PRE.write_storyboard(ag, idC, {}), null, 'chặn write_storyboard là nhốt project trong ngõ cụt');
      // Và với project mock (không có wordBudget) make_voice giữ nguyên hành vi cũ: không phải chuỗi chặn
      const idN = ag.create('C5 chưa có số đo', { duration: 20, language: 'vi' });
      fs.writeFileSync(path.join(ag.dir(idN), 'storyboard.json'), JSON.stringify({ scenes: [{ lines: [{ text: 'a' }] }] }));
      assert.equal(PRE.make_voice(ag, idN), null, 'build mock mà bị C5 chặn thì mọi check dựng video đỏ');
    });
    /* Task 1 (xóa project): MỘT cổng cho ba đường vào — Agent.remove là nguồn sự thật, server và CLI
       chỉ gọi nó. Thư mục tạm riêng (os.tmpdir) vì xóa là hành động không hoàn tác. */
    check('xóa project: API DELETE + cổng đang chạy + CLI rm', async () => {
      const { Agent } = await import('../src/agent.mjs');
      const { startServer } = await import('../src/server.mjs');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-rm-'));
      const cfgR = { ...cfg, projectsDir: dir, cacheDir: path.join(dir, '.cache'), port: 0, host: '127.0.0.1' };
      const srv = await startServer(cfgR);
      const port = srv.address().port; // srv.port KHÔNG tồn tại trên http.Server (port=0 → hệ điều hành cấp)
      try {
        const a = new Agent(cfgR, { log: () => {} });
        const del = id => fetch(`http://127.0.0.1:${port}/api/projects/${id}`, { method: 'DELETE' });
        // chiều 1: xóa sạch cả thư mục, xóa lần hai 404
        const id1 = a.create('Xóa project qua API', { duration: 15, language: 'vi' });
        const r1 = await del(id1);
        assert.equal(r1.status, 200, 'DELETE project hợp lệ phải 200');
        assert.deepEqual(await r1.json(), { removed: id1 }, '200 phải nói đã xóa id nào');
        assert.ok(!fs.existsSync(a.dir(id1)), 'thư mục vẫn còn trên đĩa sau DELETE');
        assert.equal((await del(id1)).status, 404, 'xóa lần hai phải 404 chứ không im lặng 200');
        // chiều 2: id lạ không được thoát khỏi projectsDir (dir() chặn regex)
        assert.equal((await del('..')).status, 404, 'id lạc phải 404');
        /* Điều khiển THẬT cho chiều 2: URL tự chuẩn hoá `/api/projects/..` thành `/api/` nên HTTP
           không bao giờ chuyển được '..' tới route — phải gọi remove() thẳng (đường CLI đi qua đây). */
        const stErr = (() => { try { a.remove('..'); return 'xóa-lậu'; } catch (e) { return e.status; } })();
        assert.equal(stErr, 404, 'remove("..") phải 404 chứ không đệ quy xóa thư mục cha: ' + stErr);
        assert.ok(fs.existsSync(dir), 'remove("..) đã xóa projectsDir — mất trọn dữ án của người dùng');
        // chiều 3: đang chạy thì KHÔNG xóa — đây là cổng an toàn, không phải UI cosmetics
        const id2 = a.create('Xóa khi đang chạy', { duration: 15, language: 'vi' });
        /* async arrow, KHÔNG `() => Promise.resolve(a.remove(...))`: remove() ném ĐỒNG BỘ nên nguyên bản
           plan làm vế này lọt lỗi ra ngoài assert.rejects (đo Node 22: "LEAKED -> Project đang chạy…"). */
        await assert.rejects(async () => Promise.resolve(a.remove(id2, { running: true })).then(x => { if (x !== true) throw new Error('remove trả về lạ'); }),
          /đang chạy/i, 'remove(running:true) phải ném lỗi đang chạy');
        assert.equal((() => { try { a.remove(id2, { running: true }); return 'xóa-lậu'; } catch (e) { return e.status; } })(), 409, 'cổng 409 phải mang status để server dịch ra HTTP');
        assert.ok(fs.existsSync(a.dir(id2)), 'project đang chạy mà vẫn bị xóa thư mục = mất job của người dùng');
        assert.equal(a.remove(id2), true, 'remove khi không chạy phải xóa được');
        await new Promise(r => setTimeout(r, 50));
      } finally { srv.close(); srv.closeAll?.(); fs.rmSync(dir, { recursive: true, force: true }); }
    });
    /* Task 4 (chạy tiếp): `resumeFrom` là HÀM THUẦN (không fs, không mạng) nên hai chiều của nó test
       được ngay tại đây bằng đúng bộ artefact đã đo 13/10 trên 8 project kẹt. Cổng thật nằm ở chỗ khác
       (generatePipeline) — check phía dưới chứng minh cổng ĐÓ rẻ thật. */
    check('resume: điểm nối chọn theo artefact có thật, không theo status', async () => {
      const { resumeFrom } = await import('../src/agent.mjs');
      const has = set => n => set.includes(n);
      assert.equal(resumeFrom({}, has([])), 'storyboard', 'chưa có gì thì phải viết lại kịch bản, không được nhảy straight to code');
      assert.equal(resumeFrom({}, has(['storyboard.json'])), 'tts', 'có kịch bản mà chưa có lời đọc -> bước kế là TTS');
      assert.equal(resumeFrom({ syllables: { lines: 3 } }, has(['storyboard.json', 'vo', 'timeline.json'])), 'code', 'có tiếng + timeline -> thiếu đúng phần code');
      assert.equal(resumeFrom({}, has(['storyboard.json', 'vo', 'timeline.json'])), 'tts',
        'thư mục vo/ tồn tại nhưng meta KHÔNG có syllables/pacing = TTS chết giữa đường, phải đọc lại giọng chứ không sinh code trên tiếng thiếu');
      /* chiều ngược lại của cùng cái bẫy: chỉ có pacing (chưa từng đọc xong? KHÔNG — pacing do
         stageTimeline ghi SAU TTS) vẫn đủ để coi tiếng đã xong; còn vo/ suông thì không. */
      assert.equal(resumeFrom({ pacing: { ok: true } }, has(['storyboard.json', 'vo', 'timeline.json'])), 'code',
        'meta có pacing = TTS đã xong, bước còn thiếu là code');
      assert.equal(resumeFrom({ syllables: { lines: 3 } }, has(['storyboard.json', 'timeline.json', 'project.js'])), 'validate',
        'có project.js rồi mà còn sinh code lại = đốt ~180k token cho thứ đã có (đo build 20261012-081043)');
      assert.equal(resumeFrom({}, has(['storyboard.json', 'vo', 'timeline.json', 'project.js'])), 'validate',
        'project.js đã nằm đó là đủ: validate không cần syllables mới được chạy');
      /* hàm phải THUẦN: meta null/không có trường nào cũng không được ném (server gọi với meta đọc từ đĩa,
         project hỏng meta vẫn phải có điểm nối). */
      assert.equal(resumeFrom(null, has([])), 'storyboard', 'resumeFrom phải chịu được meta null');
      assert.equal(resumeFrom(undefined, has(['project.js'])), 'validate', 'resumeFrom phải chịu được meta undefined');
      /* CLI cùng một nguồn số với server: `rebuild <id> --resume` phải in ĐIỂM NỐI đã chọn (người dùng
         cần biết hệ thống sắp đốt bước nào trước khi nó đốt) và phải gọi đúng resumeFrom. */
      const bin = fs.readFileSync(path.join('bin', 'motion-agent.mjs'), 'utf8');
      assert.match(bin, /f\.resume/, 'CLI không nhận --resume — Task 4 mới chỉ có trên server');
      assert.match(bin, /resumeFrom\(/, 'CLI tự đoán điểm nối thay vì dùng resumeFrom = hai nguồn quyết định khác nhau');
      assert.match(bin, /Nối từ: '?\s*\+?\s*from|Nối từ: \$\{from\}/, 'CLI phải in điểm nối đã chọn');
      assert.match(bin, /rebuild <id> \[--resume/, 'HELP chưa nêu --resume — tính năng không ai biết thì coi như chưa ship');
    });
    /* Task 4, nửa HÀNH VI: `from:'validate'` phải bỏ storyboard + voice + analyze + timeline + codegen.
       Bằng chứng RẺ thật (không phải "chạy xong là đạt"):
         · codegen là nơi duy nhất ghi dump `llm/<ts>-code.json` → sau resume vẫn phải KHÔNG có file nào;
         · điều khiển ngược trên CÙNG fixture với from:'code' → PHẢI sinh đúng một dump -code.json,
           nếu không assert trên chỉ xanh vì codegen chưa bao giờ chạy ở cả hai nhánh;
         · storyboard.json không bị chạm (mtime giữ nguyên) — stageVoice/stageAnalyze ghi lại file này;
         · thư mục vo/ không được sinh ra.
       mockSlot: check này gọi mock (vòng sửa luật) nên phải độc chiếm MOCK_* như mọi check động khác. */
    check('resume: generatePipeline({from:"validate"}) chạy thẳng validate, không codegen (có control ngược)', async () => {
      await mockSlot(async () => {
        const { Agent } = await import('../src/agent.mjs');
        /* Storyboard THẬT (lines có d > 0) chứ không `{scenes:[]}`: với scenes rỗng thì stageTimeline +
           stageCode chạy 0 lượt và cũng không sinh dump nào, nên điều khiển ngược bên dưới sẽ xanh giả.
           Đây đúng hình hài project kẹt ở pha `code` đo 13/10 (storyboard + vo + timeline + project.js). */
        const sbFix = { title: 'Resume', bpm: 128, font: 'Unbounded', scenes: [0, 1].map(k => ({
          name: 'c' + (k + 1), intensity: 3, lines: [{ text: 'Câu một của cảnh ' + (k + 1), say: 'one', d: 1.6, file: 'vo/a.wav' }, { text: 'Câu hai của cảnh ' + (k + 1), say: 'two', d: 1.4, file: 'vo/b.wav' }],
        })) };
        const mk = () => {
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-resume-'));
          const a = new Agent({ ...cfg, projectsDir: dir, cacheDir: path.join(dir, '.cache') }, { log: () => {} });
          const id = a.create('Resume validate', { duration: 15, language: 'vi' });
          const d = a.dir(id);
          fs.writeFileSync(path.join(d, 'project.js'), fs.readFileSync(path.join(cfg.root, 'examples', 'claude_intro_project.js'), 'utf8'));
          fs.writeFileSync(path.join(d, 'storyboard.json'), JSON.stringify(sbFix));
          return { a, id, d, dir };
        };
        const codeDumps = d => fs.readdirSync(path.join(d, 'llm')).filter(f => f.endsWith('-code.json'));
        const { a, id, d, dir } = mk();
        const sbMTime = fs.statSync(path.join(d, 'storyboard.json')).mtimeMs;
        const t0 = Date.now();
        await a.generatePipeline(id, { from: 'validate' });
        const m = a.meta(id);
        assert.ok(m.validation, 'from=validate phải chạy stageValidate và ghi meta.validation');
        assert.equal(codeDumps(d).length, 0, 'from=validate mà vẫn có dump -code.json trong llm/ = đã sinh code lại (đốt token cho thứ đã có trên đĩa)');
        assert.equal(fs.statSync(path.join(d, 'storyboard.json')).mtimeMs, sbMTime, 'storyboard.json bị ghi lại — từ validate không được đụng bước giọng đọc/phân tích');
        assert.ok(!fs.existsSync(path.join(d, 'vo')), 'vo/ bị tạo mới — đường resume đã chạy lại TTS');
        assert.equal(m.status, m.validation.ok ? 'ready' : 'needs_fix', 'status phải theo kết quả validate, không phải theo lời kể: ' + m.status);
        const spentV = (m.cost || {}).into || 0, secsV = Date.now() - t0;
        /* ĐIỀU KHIỂN NGƯỢC trên cùng fixture: from:'code' phải sinh dump codegen, nếu không cả bốn assert
           trên xanh vì codegen chưa từng chạy ở đâu cả (check rỗng). */
        const c2 = mk();
        await c2.a.generatePipeline(c2.id, { from: 'code' });
        const dumpsCode = codeDumps(c2.d);
        assert.ok(dumpsCode.length >= 1, 'control hỏng: from=code không tạo dump -code.json thì assert "from=validate không tạo dump" vô nghĩa');
        const spentC = (c2.a.meta(c2.id).cost || {}).into || 0;
        assert.ok(spentC > spentV, `đường code phải ĐẮT hơn đường validate (into ${spentC} <= ${spentV}) — chứng tỏ validate thật sự bỏ qua codegen`);
        /* from:'validate' mà chưa có project.js ⇒ PHẢI NÉM, không được âm thầm vẽ lại cả thế giới. */
        const c3 = mk();
        fs.rmSync(path.join(c3.d, 'project.js'));
        await assert.rejects(async () => c3.a.generatePipeline(c3.id, { from: 'validate' }), /project\.js/,
          'resume=validate trên project chưa có code phải ném lỗi rõ, không được chạy lại từ đầu');
        assert.ok(!fs.existsSync(path.join(c3.d, 'vo')), 'lỗi phải bắn TRƯỚC khi tốn một lượt TTS');
        for (const x of [dir, c2.dir, c3.dir]) fs.rmSync(x, { recursive: true, force: true });
        /* vẾ HTTP (plan Task 4 Step 6): server phải TỰ suy ra điểm nối từ artefact — người dùng không
           biết pipeline có mấy pha, không thể bắt họ chọn. Ở lại trong mockSlot vì job của server cũng
           gọi mock. */
        const { startServer } = await import('../src/server.mjs');
        const dirH = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-resume-http-'));
        const cfgR = { ...cfg, projectsDir: dirH, cacheDir: path.join(dirH, '.cache'), port: 0, host: '127.0.0.1' };
        const srv = await startServer(cfgR);
        const port = srv.address().port; // plan ghi `srv.port` — http.Server KHÔNG có trường này
        try {
          const aH = new Agent(cfgR, { log: () => {} });
          const post = async (id, b) => { const r = await fetch(`http://127.0.0.1:${port}/api/projects/${id}/resume`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }); return { code: r.status, j: await r.json().catch(() => ({})) }; };
          const idS = aH.create('Resume http created', { duration: 15, language: 'vi' });
          const rS = await post(idS);
          assert.equal(rS.code, 202, 'resume phải nhận việc bằng 202: ' + JSON.stringify(rS.j));
          assert.equal(rS.j.from, 'storyboard', 'project created (chưa có storyboard.json) mà resume ở bước khác là sai: ' + rS.j.from);
          assert.equal(rS.j.id, idS, '202 phải trả lại id');
          const rr = await fetch(`http://127.0.0.1:${port}/api/projects/khong-ton-tai/resume`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
          assert.equal(rr.status, 404, 'resume id lạ phải 404');
          const r2 = await post(idS);
          assert.equal(r2.code, 409, 'resume chồng lên job đang chạy phải 409 (không xếp hai job một project): ' + r2.code);
          const waitEnd = async id => { const t0 = Date.now(); while (Date.now() - t0 < 90000) { const g = await (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json(); if (!g.running) return g; await new Promise(r => setTimeout(r, 250)); } throw new Error('job resume không kết thúc'); };
          const gS = await waitEnd(idS);
          assert.equal(gS.meta.validation?.ok, true, 'resume từ project created phải đi hết pipeline mock: ' + JSON.stringify(gS.meta.validation?.errors || []).slice(0, 200));
          /* from tường minh THẮNG artefact, và trên project chưa có code thì nó phải chết NGAY bằng lỗi rõ
             (không được âm thầm vẽ lại cả thế giới để rồi báo "đã xong"). */
          const idE = aH.create('Resume http ep from', { duration: 15, language: 'vi' });
          const re = await post(idE, { from: 'validate' });
          assert.equal(re.j.from, 'validate', 'from người dùng gửi phải được tôn trọng: ' + JSON.stringify(re.j));
          const gE = await waitEnd(idE);
          assert.equal(gE.meta.status, 'error', 'resume=validate trên project chưa có project.js mà không báo lỗi = nói dối');
          assert.match(String(gE.meta.error), /project\.js/, 'lỗi phải nêu project.js để người dùng đổi điểm nối: ' + gE.meta.error);
          assert.ok(!fs.existsSync(path.join(aH.dir(idE), 'vo')), 'job lỗi mà vẫn sinh vo/ = đã âm thầm chạy lại TTS');
        } finally { srv.close(); srv.closeAll?.(); await new Promise(r => setTimeout(r, 400)); fs.rmSync(dirH, { recursive: true, force: true }); }
      });
    });
    /* Task 2 (giấy phép): ba assert, tất cả ĐỘC LẬP với đĩa — `assets/fonts/*.ttf` bị gitignore nên
       mọi kiểm tra dựa trên đĩa sẽ đỏ trên CI. Ở đây chỉ đọc file được git track: LICENSE,
       fonts.json, scripts/fetch-fonts.mjs. */
    check('giấy phép: LICENSE ton tai + fonts.json va bo tai font chua lech nhau', () => {
      const root = cfg.root;
      assert.ok(fs.existsSync(path.join(root, 'LICENSE')), 'thiếu LICENSE — không có giấy phép thì mọi đường bán/cho thuê đều rủi ro (R1)');
      const lic = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
      assert.match(lic, /MIT License/, 'LICENSE phải nói rõ loại giấy phép');
      assert.match(lic, /fonts\/fonts\.json/, 'LICENSE phải chỉ ra chỗ khai giấy phép font (OFL không phải MIT)');
      const f = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'fonts', 'fonts.json'), 'utf8'));
      const fams = Object.keys(f);
      assert.ok(fams.length >= 1, 'fonts.json rỗng');
      for (const k of fams) {
        assert.ok(/SIL Open Font License/i.test(f[k].license || ''), `font "${k}" phải ghi SIL Open Font License (OFL), không phải MIT — nhầm một chữ là vi phạm`);
        assert.match(f[k].source || '', /^https:\/\/github\.com\//, `font "${k}" thiếu source trỏ về repo nguồn`);
        assert.ok(f[k].file && f[k].weight, `font "${k}" thiếu file/weight`);
      }
      /* ĐÂY LÀ LỆCH THẬT đo 13/10: fetch-fonts.mjs:13 tải "Be Vietnam Pro" nhưng fonts.json không family
         nào tên vậy. Một hướng assert thôi (fonts.json ⊆ bộ tải) — hướng ngược lại sẽ chặn việc chủ project
         tải font mà chưa đăng ký, và đó không phải lỗi giấy phép. */
      const man = fs.readFileSync(path.join(root, 'scripts', 'fetch-fonts.mjs'), 'utf8');
      const inFetcher = new Set([...man.matchAll(/family:\s*'([^']+)'/g)].map(m => m[1]));
      for (const k of fams) assert.ok(inFetcher.has(k), `fonts.json khoe font "${k}" mà scripts/fetch-fonts.mjs không tải bao giờ`);
      /* Bộ tải phải ghi GIẤY PHÉP cùng manifest, nếu không lần `npm run fonts` kế tiếp sẽ xóa sạch field
         license/source vừa thêm (đo: dòng 28 ghi `{ file, weight }` đúng hai chữ). */
      assert.match(man, /man\[f\.family\]\s*=\s*\{[^}]*license:\s*f\.license/, 'fetch-fonts.mjs ghi manifest mà bỏ license → giấy phép bay ở lần tải sau');
      assert.match(man, /man\[f\.family\]\s*=\s*\{[^}]*source:\s*f\.source/, 'fetch-fonts.mjs ghi manifest mà bỏ source → không ai còn truy được gốc');
    });
    /* ĐỢT 2 (3-provider): chọn provider TTS THEO PROJECT — chạy sau Promise.all để độc chiếm MOCK_AGENT,
       không đua song song với check http phía trên (env toàn cục). */
    check('tts đợt 2: cfgFor(id) chọn provider theo meta.tts của từng project; /api/chat nhận ttsProvider; /api/config trả ttsProviders', async () => {
      const http = await import('node:http');
      const { encodeWav } = await import('../src/wav.mjs');
      const tone = () => { const sr = 16000, n = sr >> 1, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = .4 * Math.sin(2 * Math.PI * 220 * i / sr); return encodeWav(a, sr); };
      const hits = { A: [], B: [], C: [] };
      const mkSrv = tag => http.createServer(async (rq, rs) => {
        const u = new URL(rq.url, 'http://x'); let b = ''; for await (const c of rq) b += c;
        hits[tag].push({ method: rq.method, path: u.pathname, headers: rq.headers, body: b ? JSON.parse(b) : null });
        if (rq.method === 'GET' && u.pathname === '/v1/voices') { rs.writeHead(200, { 'content-type': 'application/json' }); return rs.end(JSON.stringify({ voices: [{ voice_id: 'v' + tag, name: 'Giọng ' + tag }] })); }
        rs.writeHead(200, { 'content-type': 'audio/wav' }); return rs.end(tone());
      });
      const [sA, sB, sC] = [mkSrv('A'), mkSrv('B'), mkSrv('C')];
      await Promise.all([sA, sB, sC].map(s => new Promise(r => s.listen(0, '127.0.0.1', r))));
      const cfgP = {
        ...cfg, projectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'motion-agent-tts-proj-')), cacheDir: path.join(os.tmpdir(), 'motion-agent-tts-proj-cache-' + Math.random()),
        tts: { ...cfg.tts, url: `http://127.0.0.1:${sA.address().port}` }, ttsProvider: 'vieneu',
        ttsProviders: {
          vieneu: { id: 'vieneu', label: 'VieNeu (local)', url: `http://127.0.0.1:${sB.address().port}`, key: 'kB', voiceId: '', voiceName: 'vieneu-p25', model: '', header: 'bearer' },
          elevenlabs: { id: 'elevenlabs', label: 'ElevenLabs', url: `http://127.0.0.1:${sC.address().port}`, key: 'kC', voiceId: 'vC', voiceName: '', model: 'eleven_multilingual_v2', header: 'xi-api-key' },
        },
      };
      try {
        const a2 = new Agent(cfgP, { log: () => {} });
        /* create: opts.tts ghi meta.tts khi provider hợp lệ; provider lạ bị bỏ qua */
        const idV = a2.create('Video chon vieneu', { duration: 30, language: 'vi', tts: { provider: 'vieneu', voiceId: 'vb-x' } });
        assert.equal(a2.meta(idV).tts.provider, 'vieneu', 'create phải ghi meta.tts.provider');
        const idK = a2.create('Video provider la', { duration: 30, language: 'vi', tts: { provider: 'khong-ton-tai' } });
        assert.equal(a2.meta(idK).tts, undefined, 'provider không có trong cfg.ttsProviders phải bị bỏ qua');
        /* cfgFor: bản merge MỚI, không mutate this.cfg; voiceId meta.tts thắng preset provider */
        const before = JSON.stringify(a2.cfg.tts) + JSON.stringify(a2.cfg.ttsProviders);
        const cv = a2.cfgFor(idV);
        assert.equal(cv.tts.url, cfgP.ttsProviders.vieneu.url, 'cfgFor phải trỏ URL provider vieneu');
        assert.equal(cv.tts.voiceId, 'vb-x', 'voiceId do meta.tts đặt phải thắng preset của provider');
        assert.equal(cv.tts.voiceName, 'vieneu-p25', 'voiceName lấy từ provider khi meta.tts không đặt');
        assert.equal(cv.tts.header, 'bearer', 'header phải chảy từ provider');
        assert.equal(cv.tts.language, cfgP.tts.language, 'cfgFor chỉ đè phần TTS, giữ nguyên phần còn lại');
        assert.equal(a2.cfgFor(idK), a2.cfg, 'provider lạ → cfgFor phải trả nguyên this.cfg');
        assert.equal(JSON.stringify(a2.cfg.tts) + JSON.stringify(a2.cfg.ttsProviders), before, 'cfgFor làm hỏng this.cfg — nhiều project song song sẽ nhiễm nhau');
        /* stageVoice đi qua provider CỦA PROJECT: POST rơi vào server B, không phải default A */
        const sb1 = { title: 'x', scenes: [{ name: 'Cảnh 1', lines: [{ text: 'Xin chào' }] }] };
        fs.writeFileSync(path.join(a2.dir(idV), 'storyboard.json'), JSON.stringify(sb1));
        await a2.stageVoice(idV);
        const postB = hits.B.find(h => h.method === 'POST');
        assert.ok(postB && postB.path === '/v1/text-to-speech/vb-x', 'stageVoice phải tổng hợp qua URL provider của project: ' + JSON.stringify(hits.B.map(h => h.method + ' ' + h.path)));
        assert.equal(hits.A.length, 0, 'project chọn vieneu mà request vẫn rơi vào provider default');
        /* provider elevenlabs: header xi-api-key + model_id chảy từ cfgFor tới server C */
        const idE = a2.create('Video chon eleven', { duration: 30, language: 'vi', tts: { provider: 'elevenlabs' } });
        const ce = a2.cfgFor(idE);
        assert.equal(ce.tts.header, 'xi-api-key', 'cfgFor phải mang header của elevenlabs');
        assert.equal(ce.tts.model, 'eleven_multilingual_v2', 'cfgFor phải mang model của elevenlabs');
        fs.writeFileSync(path.join(a2.dir(idE), 'storyboard.json'), JSON.stringify(sb1));
        await a2.stageVoice(idE);
        const postC = hits.C.find(h => h.method === 'POST');
        assert.ok(postC && postC.path === '/v1/text-to-speech/vC', 'voiceId preset của elevenlabs phải dùng khi meta.tts không đặt');
        assert.equal(postC.headers['xi-api-key'], 'kC', 'header xi-api-key không tới được provider');
        assert.equal(postC.body.model_id, 'eleven_multilingual_v2', 'model_id phải theo provider');
        /* server: /api/config trả danh sách; /api/chat nhận ttsProvider ở CẢ HAI nhánh */
        const srv = await startServer({ ...cfgP, port: 0, host: '127.0.0.1' });
        const port = srv.address().port;
        const post = async (p, b) => { const r = await fetch(`http://127.0.0.1:${port}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, j: await r.json().catch(() => ({})) }; };
        const wait = async (id, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const g = await (await fetch(`http://127.0.0.1:${port}/api/projects/${id}`)).json(); if (!g.running) return g; await new Promise(r => setTimeout(r, 150)); } throw new Error('job không kết thúc'); };
        try {
          const conf = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
          assert.deepEqual(conf.ttsProviders, [{ id: 'vieneu', label: 'VieNeu (local)', voice: 'vieneu-p25' }, { id: 'elevenlabs', label: 'ElevenLabs', voice: 'vC' }], '/api/config phải trả đủ 2 provider');
          assert.equal(conf.ttsProvider, 'vieneu', '/api/config phải trả provider mặc định');
          /* nhánh KHÔNG id (tạo mới): ttsProvider → meta.tts của project mới */
          process.env.MOCK_AGENT = 'intake'; let idN, gn;
          try {
            const r = await post('/chat', { message: 'xin chào', ttsProvider: 'elevenlabs' });
            assert.equal(r.code, 202, 'tạo project phải 202: ' + JSON.stringify(r.j)); idN = r.j.id;
            gn = await wait(idN);
          } finally { delete process.env.MOCK_AGENT; }
          assert.equal(gn.meta.tts?.provider, 'elevenlabs', 'nhánh TẠO MỚI phải nhận ttsProvider → meta.tts');
          /* nhánh CÓ id: đổi provider TRƯỚC khi job chạy; provider lạ bỏ qua im lặng */
          process.env.MOCK_AGENT = 'answer'; let g2;
          try { assert.equal((await post('/chat', { id: idN, message: 'Mấy cảnh?', ttsProvider: 'vieneu' })).code, 202); g2 = await wait(idN); } finally { delete process.env.MOCK_AGENT; }
          assert.equal(g2.meta.tts.provider, 'vieneu', 'project đã có phải đổi được provider qua /api/chat');
          process.env.MOCK_AGENT = 'answer'; let g3;
          try { assert.equal((await post('/chat', { id: idN, message: 'Thế giọng đọc?', ttsProvider: 'khong-ton-tai' })).code, 202); g3 = await wait(idN); } finally { delete process.env.MOCK_AGENT; }
          assert.equal(g3.meta.tts.provider, 'vieneu', 'provider lạ phải bị bỏ qua im lặng, không đè meta.tts');
        } finally { srv.close(); srv.closeAll?.(); }
      } finally { sA.close(); sB.close(); sC.close(); }
    });
    await Promise.all(pending);
  }
  if (process.argv.includes('--render')) {
    const { runAgentLoop } = await import('../src/orchestrator.mjs');
    const { chatHistory } = await import('../src/agent.mjs');
    const idV = ag.create('Video 30 giây giới thiệu Claude (agent render)', { duration: 30, language: 'vi' });
    process.env.MOCK_AGENT_RENDER = '1';
    /* force:true vì code MẪU của mock phạm luật chất lượng (camera 0/6, chữ trong dải phụ đề) — cổng xuất
       MP4 mới (đợt 5) sẽ chặn, và check này đo đường RENDER chứ không đo cổng. Cổng được đo riêng ở
       check 'ai-tools: …' bằng PRE.render_video cả hai chiều (chặn / force). */
    process.env.MOCK_RENDER_SIZE = '{"width":640,"height":360,"force":true}';
    let mV;
    try { await ag.generate(idV); mV = ag.meta(idV); } finally { delete process.env.MOCK_AGENT_RENDER; delete process.env.MOCK_RENDER_SIZE; }
    check('agent loop: render_video + QA gate trong loop', () => {
      assert.ok(mV.render && mV.render.size > 100000, 'thiếu render: ' + JSON.stringify(mV.render));
      assert.strictEqual(mV.qa.ok, true, 'qa.ok=' + JSON.stringify(mV.qa?.ok) + (mV.qa?.note ? ' note=' + mV.qa.note : ' errors=' + JSON.stringify(mV.qa?.errors)));
      assert.equal(mV.agent.actions.some(a => a.tool === 'render_video' && a.ok), true);
    });
    const idT = ag.create('Video TikTok 9:16 (render dọc)', { duration: 30, language: 'vi', format: 'tiktok' });
    await runAgentLoop(ag, idT, {});
    /* force: code MẪU của mock phạm luật bố cục (camera 0/6 + chữ trong dải phụ đề) nên cổng xuất mới
       (đợt 5 + P0) chặn; check này đo ĐƯỜNG RENDER dọc, còn cổng đã được đo hai chiều ở check P0
       ('render()' thẳng máy cũng bite) và ở PRE.render_video. */
    const rT = await ag.render(idT, { width: 540, height: 960, force: true });
    check('render dọc 9:16 + QA', () => {
      assert.equal(rT.width, 540); assert.equal(ag.meta(idT).format, 'tiktok');
      assert.strictEqual(ag.meta(idT).qa.ok, true, 'qa.ok=' + JSON.stringify(ag.meta(idT).qa?.ok));
      /* Dải màu phải là LIMITED. Khung hình vào ffmpeg qua pipe là MJPEG (full-range) nên chỉ khai
         -pix_fmt yuv420p là KHÔNG đủ: ffprobe vẫn báo yuvj420p, black bị nâng, và qa_video.py chỉ WARN
         nên dễ lọt qua mắt "QA PASS". Đo thật 10/10 — build 150604 mang yuvj420p suốt nhiều đợt. */
      const ff = cfg.ffmpeg || 'ffmpeg';
      const probe = spawnSync(path.join(path.dirname(ff), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'),
        ['-v', 'error', '-show_entries', 'stream=codec_type,pix_fmt,color_range,sample_rate', '-of', 'default=nw=1', rT.out], { encoding: 'utf8' });
      assert.equal(probe.status, 0, 'ffprobe không chạy được (' + (probe.stderr || '').slice(0, 120) + ') — không đo được dải màu');
      const tag = probe.stdout.trim().replace(/\s*\n\s*/g, ' ');
      assert.match(probe.stdout, /pix_fmt=yuv420p/, 'video không phải yuv420p: ' + tag);
      assert.match(probe.stdout, /color_range=tv/, 'video không gắn dải tv: ' + tag);
      /* Đợt 3: chuẩn nền tảng phải nằm trong preset, không phải hằng số chết trong render.mjs. */
      assert.match(probe.stdout, /sample_rate=48000/, 'audio không phải 48 kHz theo AUDIO.sr: ' + tag);
      const fl = rT.finalLoudness;
      assert.ok(fl && Number.isFinite(fl.lufs), 'không đo được loudness file ra: ' + JSON.stringify(fl));
      /* Cái phải giữ được là HAI PASS còn sống (đo thật, linear) và trần peak — còn LUFS thì bị chính
         trần TP kẹp: mix dày đỉnh không thể lên tới −14 LUFS mà vẫn dưới −1.8 dBTP, ffmpeg hạ gain đường
         thẳng xuống. Số đo: mock 9:16 ra −13.2 LUFS (đích −14) vì TP chạm trần. QA đã có cổng ±2 LU. */
      assert.ok(rT.loudnorm?.linear === true, 'loudnorm rơi về một pass (bộ giới hạn thích ứng): ' + JSON.stringify(rT.loudnorm));
      assert.ok(Math.abs(fl.lufs - AUDIO.lufs) <= 1.0, 'LUFS file ra ' + fl.lufs + ' lệch đích ' + AUDIO.lufs + ' quá 1.0 LU');
      assert.ok(fl.peak <= -1.4, 'true peak ' + fl.peak + ' dBFS — nền tảng nén lại sẽ méo (đích TP ' + AUDIO.tp + ')');
      /* P6: dòng ĐO BUILD phải sống trên ĐƯỜNG RENDER THẬT, không chỉ trên giấy. `stageMetrics` được
         gọi ở validate, render và QA; check này là chỗ duy nhất có đủ cả ba nguồn trong một meta, nên
         nó là bằng chứng duy nhất cho hai điểm gọi sau render + sau QA. Không assert ở đây thì lời
         "build nào cũng có một dòng" chỉ là lời kể. */
      const mmT = ag.meta(idT).metrics || {};
      assert.ok(mmT.mp4 && mmT.mp4.size === rT.size, 'metrics.mp4 thiếu/sai — điểm gọi sau render chưa chạy: ' + JSON.stringify(mmT.mp4));
      assert.equal(mmT.mp4.seconds, rT.seconds, 'metrics.mp4.seconds ' + mmT.mp4.seconds + ' != render ' + rT.seconds);
      assert.equal(mmT.qa, true, 'metrics.qa không phản chiếu qa.ok — điểm gọi sau QA chưa chạy: ' + JSON.stringify(mmT.qa));
      assert.ok(mmT.at && mmT.scenes >= 1 && mmT.want === 30, 'metrics trên build render thiếu số nền: ' + JSON.stringify({ at: mmT.at, scenes: mmT.scenes, want: mmT.want }));
    });
    const idCE = ag.create('Video chat sua code (render)', { duration: 30, language: 'vi' });
    await ag.generate(idCE);
    const vBefore = ag.meta(idCE).versions;
    process.env.MOCK_AGENT = 'chatedit';
    let mCE; try { await ag.chat(idCE, 'làm nền cảnh 2 tối hơn'); mCE = ag.meta(idCE); } finally { delete process.env.MOCK_AGENT; }
    check('chat: luot sua code qua thread chay het validate', () => {
      const last = chatHistory(mCE).filter(x => x.role === 'agent').at(-1);
      assert.ok(last && last.tools && last.tools[0].tool === 'revise_project', 'tools=' + JSON.stringify(last && last.tools));
      assert.equal(last.tools[0].ok, true, 'revise_project fail: ' + last.tools[0].note);
      assert.ok(mCE.versions > vBefore, 'versions không tăng');
      assert.equal(mCE.validation.ok, true, 'validate sau lượt chat=' + JSON.stringify(mCE.validation?.errors).slice(0, 200));
      assert.ok(/đổi nền cảnh 2/.test(last.text || '') || /tối hơn/.test(last.text || ''), 'lượt sửa nhưng thiếu message say: ' + JSON.stringify(last.text));
    });
    const { renderProject } = await import('../src/render.mjs');
    check('render fail nhanh khi ffmpeg sai duong dan (khong treo bat ket)', async () => {
      const t0 = Date.now(); let err = null;
      try { await renderProject({ ...cfg, ffmpeg: 'ffmpeg-khong-ton-tai-xyz' }, idT, { width: 320, height: 240, fps: 10, out: path.join(ag.dir(idT), 'bad-render.mp4') }); }
      catch (e) { err = e; }
      const dt = Date.now() - t0;
      assert.ok(err, 'phải ném lỗi khi ffmpeg không tồn tại');
      assert.ok(/ffmpeg/i.test(err.message), 'lỗi không nêu ffmpeg: ' + err.message);
      assert.ok(dt < 90000, 'cần ' + (dt / 1000).toFixed(1) + 's — render đang treo thay vì báo lỗi');
    });
  }
  await Promise.all(pending);
} catch (e) { console.log('✘ pipeline: ' + e.message); logs.slice(-8).forEach(l => console.log('   ' + l)); process.exitCode = 1; }
fs.rmSync(cfg.projectsDir, { recursive: true, force: true });
console.log(process.exitCode ? '\nCó lỗi.' : `\nTất cả ${n} kiểm tra đạt.`); llm.close(); tts.close(); process.exit(process.exitCode || 0);
