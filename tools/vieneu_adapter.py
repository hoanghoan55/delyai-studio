"""VieNeu-TTS adapter — expose ĐÚNG giao thức TTS mà motion-agent đang gọi (src/tts.mjs):

    GET  /health
    GET  /v1/voices
    POST /v1/text-to-speech/{voiceId}   body {text, language, output_format,
                                          normalize_text, voice_settings}
                                      → trả nguyên bytes WAV (harness có sẵn
                                        fallback ffmpeg nếu định dạng lệch)

Vì nói đúng giao thức cũ, motion-agent KHÔNG sửa dòng nào: chỉ cần .env đổi
    TTS_URL=http://127.0.0.1:8123
    TTS_KEY=            (rỗng)
rồi restart server 3210. KHÔNG cần đặt TTS_VOICE_NAME: harness gọi "motion_agent_voice" và adapter
tự nhóm tên đó thành preset mặc định (VIENEU_DEFAULT_VOICE, mặc định "Trúc Ly" — GET /v1/voices để
xem 25 preset thật; "Ngọc Lan" KHÔNG tồn tại, trước đây docstring này gợi tên bịa ra nên 404).

Giọng người dùng tạo bằng app Gradio (http://localhost:7860, tab Voice Cloning) lưu ở
~/.vieneu/user_voices_v3_turbo.json và DO APP nạp vào engine, không phải SDK — adapter vì vậy phải
gọi apps.user_voices.load_user_voices() (đường repo: VIENEU_REPO, mặc định ../VieNeu-TTS). Thiếu bước
này thì giọng vừa clone "biến mất" dù file của nó nằm đó: /v1/voices chỉ còn 25 preset, ensureVoice
rơi vào giọng đầu danh sách.

Chạy (dùng môi trường Python của bản clone VieNeu-TTS):
    npm run tts:vieneu          # hoặc:
    uv run --project D:/motion-agent/VieNeu-TTS python tools/vieneu_adapter.py

Model cache theo yêu cầu chủ project: HF_HOME mặc định trỏ
D:/VibeCoding_Cache/huggingface — phần đã có trong đó dùng ngay, thiếu file nào
huggingface_hub TỰ TẢI VỀ ĐÚNG ĐÓ (MOSS-Audio-Tokenizer-Nano hiện còn rỗng sẽ
được bơm ở lần khởi động đầu).

license: VieNeu-TTS v3-Turbo là Apache-2.0 (được dùng thương mại — lý do thay
Omnivoice). v4 trên vieneu.io là bản ĐỘC QUYỀN — không dùng trong project này.
"""
from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

# Console Windows mặc định cp1252 — print tiếng Việt làm UnicodeEncodeError
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

os.environ.setdefault("HF_HOME", r"D:\VibeCoding_Cache\huggingface")

PORT = int(os.environ.get("VIENEU_ADAPTER_PORT", "8123"))
# Harness gọi giọng theo tên có sẵn trong config (motion_agent_voice) — VieNeu không có tên đó, nên
# adapter TỰ NHÓ một alias trỏ tới preset mặc định. Không có nó thì ensureVoice rơi vào voices[0]
# ("Adam bựa" — giọng nhại), tức video sản phẩm tự động đọc bằng giọng hài mà không ai chọn.
ALIAS = "motion_agent_voice"
DEFAULT_VOICE = os.environ.get("VIENEU_DEFAULT_VOICE", "Trúc Ly")
# Repo VieNeu-TTS chứa apps/user_voices.py (nơi lưu + nạp giọng người dùng). Adapter này chạy từ
# motion-agent, mặc định repo nằm cạnh nhau: D:/motion-agent/VieNeu-TTS.
VIEONU_REPO = os.environ.get("VIENEU_REPO") or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "VieNeu-TTS"))
RESOLVE: dict[str, str] = {}
USER_NAMES: set[str] = set()
ENGINE = None
VOICES = []
DEVICE = "?"
LOCK = threading.Lock()  # ONNX/PyTorch engine không thread-safe: infer xếp hàng


def label_of(vid: str, label: str) -> str:
    """Nhãn cho /v1/voices: giọng người dùng tự thêm hậu tố '· giọng đã lưu' để phân biệt với preset —
    nhưng CHỈ khi nó chưa có (app ghi description mặc định sẵn là 'giọng đã lưu')."""
    if vid not in USER_NAMES:
        return label
    l = label or ""
    return l if "đã lưu" in l else f"{l or 'giọng'} · giọng đã lưu"


def load_user_voices_into(engine) -> set:
    """Nạp giọng người dùng lưu từ app Gradio (~/.vieneu/user_voices_v3_<turbo|nano>.json).

    Định dạng file thuộc về ỨNG DỤNG chứ không thuộc SDK: `apps.user_voices.load_user_voices()` là nơi
    duy nhất biết cách dựng speaker_emb / codes / style từ JSON. Adapter tự đọc file sẽ thành bản chép
    dễ lệch mỗi lần VieNeu đổi format, nên nối thẳng hàm của họ. Không thấy repo thì NÓI TO một lần lúc
    boot — im lặng chạy 25 preset rồi để user đoán "vì sao giọng tôi biến mất" là cái đã xảy ra thật.
    """
    if os.path.isdir(VIEONU_REPO) and VIEONU_REPO not in sys.path:
        sys.path.insert(0, VIEONU_REPO)
    try:
        from apps.user_voices import load_user_voices
    except Exception as e:
        print(f"[adapter] KHÔNG nạp được giọng người dùng (apps.user_voices; thử repo={VIEONU_REPO}): "
              f"{type(e).__name__}: {e}\n[adapter] → chỉ có preset gốc. Đặt VIENEU_REPO=<đường dẫn VieNeu-TTS> nếu repo nằm chỗ khác.", flush=True)
        return set()
    try:
        names = list(load_user_voices(engine) or [])
    except Exception as e:
        print(f"[adapter] load_user_voices lỗi: {type(e).__name__}: {e}", flush=True)
        return set()
    print(f"[adapter] giọng người dùng đã nạp: {len(names)} → " + (", ".join(names) if names else "(file trống/không có)"), flush=True)
    return set(names)


def boot() -> None:
    """Load engine MỘT lần lúc khởi động — mọi request sau chỉ infer."""
    global ENGINE, VOICES, DEVICE, USER_NAMES
    from vieneu import Vieneu

    t0 = time.time()
    ENGINE = Vieneu()  # mặc định v3-Turbo; GPU tự nhận, không có GPU thì ONNX CPU
    USER_NAMES = load_user_voices_into(ENGINE)
    try:
        import torch

        DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        DEVICE = "cpu"
    # list_preset_voices() trả [(label-dẹp "⭐ … — kiểu", TÊN CHUẨN)]. Harness khớp
    # theo voice_id/name nên expose TÊN CHUẨN (infer cũng nhận tên chuẩn này),
    # giữ label ở field riêng cho người xem. list_preset_voices đọc thẳng
    # _preset_voices nên giọng người dùng vừa nạp ở trên TỰ xuất hiện ở đây.
    VOICES = [{"voice_id": vid, "name": vid, "user": vid in USER_NAMES, "label": label_of(vid, label)}
              for label, vid in ENGINE.list_preset_voices()]
    # Đăng ký alias: thêm MỘT mục mang tên harness đang dùng, trỏ về preset mặc định. Sai tên preset
    # thì nói ngay lúc boot chứ để 404 lúc đang dựng video giữa build dài.
    global RESOLVE
    names = [v["voice_id"] for v in VOICES]
    real = DEFAULT_VOICE if DEFAULT_VOICE in names else None
    if real is None:
        real = names[0] if names else None
        print(f"[adapter] VIENEU_DEFAULT_VOICE={DEFAULT_VOICE!r} KHÔNG có trong {len(names)} preset — "
              f"dùng {real!r}. Xem /v1/voices để chọn đúng.", flush=True)
    if real:
        RESOLVE[ALIAS] = real
        VOICES.insert(0, {"voice_id": ALIAS, "name": ALIAS, "label": f"mặc định của harness → {real}"})
    print(
        f"[adapter] engine sẵn sàng sau {time.time() - t0:.1f}s · device={DEVICE} · "
        f"{len(VOICES)} preset giọng · alias {ALIAS!r} → {real!r}",
        flush=True,
    )


def infer_to_wav(text: str, voice: str) -> bytes:
    """infer → bytes WAV 48kHz. vieneu.save là đường ghi chuẩn của SDK — ghi file
    tạm rồi đọc lại, khỏi phụ thuộc thư viện ghi wav ngoài."""
    with LOCK:
        audio = ENGINE.infer(text, voice=voice)
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "out.wav")
        ENGINE.save(audio, p)
        with open(p, "rb") as f:
            return f.read()


class Handler(BaseHTTPRequestHandler):
    def _json(self, code: int, body: dict) -> None:
        b = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/health":
            return self._json(200, {"ok": True, "engine": "vieneu-v3-turbo", "device": DEVICE,
                                    "voices": len(VOICES)})
        if u.path == "/v1/voices":
            return self._json(200, {"voices": VOICES})
        return self._json(404, {"error": "Không có API này: " + u.path})

    def do_POST(self):
        u = urlparse(self.path)
        prefix = "/v1/text-to-speech/"
        if not u.path.startswith(prefix):
            return self._json(404, {"error": "Không có API này: " + u.path})
        voice = unquote(u.path[len(prefix):])
        voice = RESOLVE.get(voice, voice)   # motion_agent_voice → preset thật (nhóm ở boot)
        try:
            n = int(self.headers.get("content-length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception as e:
            return self._json(400, {"error": "Body không phải JSON: " + str(e)})
        text = str(body.get("text") or "").strip()
        if not text:
            return self._json(400, {"error": "Thiếu text"})
        # voice_settings.speed / language / output_format: bỏ qua — chính server
        # OpenAI của VieNeu cũng ignore speed; ngôn ngữ do model tự nhận vi/en.
        if not any(v["voice_id"] == voice for v in VOICES):
            return self._json(404, {"error": f'Không có giọng "{voice}" — xem GET /v1/voices'})
        t0 = time.time()
        try:
            wav = infer_to_wav(text, voice)
        except Exception as e:
            return self._json(500, {"error": f"VieNeu infer lỗi: {type(e).__name__}: {e}"[:300]})
        dur = len(wav) / (48000 * 2)  # ~: 48kHz 16-bit mono
        print(f"[adapter] {voice!r} · {len(text)} ký tự · {time.time() - t0:.2f}s · ~{dur:.2f}s audio", flush=True)
        self.send_response(200)
        self.send_header("content-type", "audio/wav")
        self.send_header("content-length", str(len(wav)))
        self.end_headers()
        self.wfile.write(wav)

    def log_message(self, *a):  # tắt log mặc định ồn ào, đã in dòng đo ở trên
        pass


def main() -> None:
    print(f"[adapter] khởi động — HF_HOME={os.environ['HF_HOME']} · port {PORT}", flush=True)
    print("[adapter] đang load engine (lần đầu có thể tải model còn thiếu)…", flush=True)
    boot()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"[adapter] lắng nghe http://127.0.0.1:{PORT}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
