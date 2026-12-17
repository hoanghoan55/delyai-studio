"""
VieNeu-TTS Serverless trên Modal.com (tối ưu chi phí, cold-start nhanh, tương thích 100% src/tts.mjs).

Kiến trúc mặc định (`MODAL_TTS_PROFILE=cpu_turbo`):
- Chạy VieNeu-TTS v3-Turbo qua ONNX Runtime thuần CPU (torch-free, ~0.55 GB model).
- Rẻ hơn ~6.5x/giây so với GPU T4 trên Modal ở workload tạo từng đoạn thoại video ngắn,
  đặc biệt trong thời gian chờ `scaledown_window`.
- Bật CPU Memory Snapshot (`enable_memory_snapshot=True`) + bake weights sẵn vào Docker Image
  (`/models/hf` + `HF_HUB_OFFLINE=1`) → không tải model lại từ HuggingFace khi wake từ 0.
- `min_containers=0` ($0 khi không có request), `cpu=(0.25, 4.0)` & `memory=(1024, 3072)`
  tận dụng quy tắc tính phí `max(request, actual)` của Modal (nhảy lên tối đa 4 core vật lý lúc infer,
  hạ về sàn thấp khi rảnh chờ scale-down).
- `@modal.concurrent(max_inputs=4, target_inputs=2)` gộp request song song vào 1 container duy nhất
  (không spawn thêm container thừa khi `synthesizeAll` chạy `concurrency=2`), `max_containers=6` (mặc định, cấu hình qua `MODAL_TTS_MAX_CONTAINERS`) vừa đủ mở rộng khi launch vừa khóa trần chi phí.

Triển khai nhanh:
  1. Tạo secret khóa API trên Modal (bắt buộc để khóa endpoint public):
       modal secret create vieneu-tts-key TTS_KEY=<chuoi-bi-mat-cua-ban>
  2. Deploy lên Modal:
       modal deploy tools/modal_vieneu_tts.py
  3. Lấy URL `.modal.run` in ra sau bước deploy, cấu hình trên Railway:
       TTS_URL=https://...modal.run
       TTS_KEY=<chuoi-bi-mat-cua-ban>
       TTS_VOICE_ID=Trúc Ly
       PIPELINE_SPEECH_REUSE=1
"""


import hmac
import io
import json
import os
import threading
import time
import unicodedata
from typing import Any, Callable, Optional
from urllib.parse import unquote

import modal

APP_NAME = os.environ.get("MODAL_TTS_APP", "vieneu-tts-api")
PROFILE = os.environ.get("MODAL_TTS_PROFILE", "cpu_turbo").strip().lower()
PRECISION = os.environ.get("VIENEU_PRECISION", "fp32").strip().lower()
DEFAULT_VOICE = os.environ.get("VIENEU_DEFAULT_VOICE", "Trúc Ly").strip()
SECRET_NAME = os.environ.get("MODAL_TTS_SECRET", "vieneu-tts-key").strip()
SCALEDOWN_SECONDS = max(2, int(os.environ.get("MODAL_TTS_SCALEDOWN_SECONDS", "20")))
MAX_CONTAINERS = max(1, int(os.environ.get("MODAL_TTS_MAX_CONTAINERS", "6")))
MAX_TEXT_CHARS = max(200, int(os.environ.get("VIENEU_MAX_TEXT_CHARS", "5000")))

ALIAS = "motion_agent_voice"
HF_CACHE_DIR = "/models/hf"
LOCAL_USER_VOICES_SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "modal_user_voices.json")
CONTAINER_USER_VOICES_PATH = "/app/modal_user_voices.json"

if PROFILE not in {"cpu_turbo", "cpu_nano", "gpu_t4"}:
    raise ValueError(f"MODAL_TTS_PROFILE không hợp lệ: {PROFILE!r} (chọn cpu_turbo | cpu_nano | gpu_t4)")


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", str(text or "")).strip()


def _create_engine(profile: str = PROFILE, precision: str = PRECISION):
    from vieneu import Vieneu

    if profile == "cpu_nano":
        return Vieneu(mode="v3nano")
    if profile == "gpu_t4":
        return Vieneu(mode="v3turbo", device="cuda", backend="pytorch")
    safe_precision = precision if precision in {"fp32", "int8"} else "fp32"
    return Vieneu(mode="v3turbo", backend="onnx", precision=safe_precision, threads=4)


def _prefetch_models(profile: str = PROFILE, precision: str = PRECISION) -> None:
    """Chạy lúc build Modal Image để tải sẵn weights vào `/models/hf`."""
    engine = _create_engine(profile=profile, precision=precision)
    if profile == "cpu_turbo":
        # Đảm bảo speaker encoder cũng có sẵn nếu dùng voice cloning offline.
        ensure_spk = getattr(getattr(engine, "engine", None), "_ensure_speaker_encoder", None)
        if callable(ensure_spk):
            try:
                ensure_spk()
            except Exception as err:
                print(f"[build] Bỏ qua prefetch speaker_encoder ({err})", flush=True)
    # Warm tokenizer + normalizer lúc build để kiểm tra đồ thị chạy sạch.
    _ = engine.list_preset_voices()


def _build_image() -> modal.Image:
    base = (
        modal.Image.debian_slim(python_version="3.12")
        .apt_install("libsndfile1")
        .env(
            {
                "HF_HOME": HF_CACHE_DIR,
                "HF_HUB_DISABLE_TELEMETRY": "1",
                "TOKENIZERS_PARALLELISM": "false",
                "OMP_WAIT_POLICY": "PASSIVE",
                "MODAL_TTS_PROFILE": PROFILE,
                "VIENEU_PRECISION": PRECISION,
                "VIENEU_DEFAULT_VOICE": DEFAULT_VOICE,
            }
        )
    )
    if PROFILE == "gpu_t4":
        base = base.pip_install(
            "torch==2.8.0",
            "torchaudio==2.8.0",
            index_url="https://download.pytorch.org/whl/cu128",
        ).pip_install("transformers==4.57.6", "vieneu>=3.6.4", "fastapi[standard]", "soundfile", "hf-transfer")
        build_gpu = "T4"
        build_mem = 8192
    else:
        base = base.pip_install("vieneu>=3.6.4", "fastapi[standard]", "soundfile", "hf-transfer")
        build_gpu = None
        build_mem = 4096

    if os.path.isfile(LOCAL_USER_VOICES_SRC):
        base = base.add_local_file(LOCAL_USER_VOICES_SRC, CONTAINER_USER_VOICES_PATH, copy=True)

    return base.run_function(
        _prefetch_models,
        kwargs={"profile": PROFILE, "precision": PRECISION},
        gpu=build_gpu,
        cpu=2.0,
        memory=build_mem,
        timeout=1800,
    )


def _load_optional_user_voices(engine: Any, path: str = CONTAINER_USER_VOICES_PATH) -> int:
    """Nạp tùy chọn file giọng người dùng (định dạng `user_voices_v3_*.json`) nếu tồn tại."""
    if not path or not os.path.isfile(path):
        return 0
    import numpy as np

    with open(path, "r", encoding="utf-8") as fh:
        raw = json.load(fh)
    presets = raw.get("presets") if isinstance(raw, dict) and "presets" in raw else raw
    if not isinstance(presets, dict):
        return 0
    store = getattr(engine, "_preset_voices", None)
    if not isinstance(store, dict):
        return 0
    added = 0
    for name, voice in presets.items():
        if not isinstance(voice, dict) or voice.get("speaker_emb") is None:
            continue
        store[name] = {
            "description": voice.get("description", "giọng đã lưu"),
            "gender": voice.get("gender", ""),
            "style": voice.get("style", getattr(engine, "default_style", "tu_nhien")),
            "speaker_emb": np.asarray(voice["speaker_emb"], dtype=np.float32),
            "codes": np.asarray(voice["codes"], dtype=np.int64) if voice.get("codes") is not None else None,
        }
        added += 1
    return added


def _build_voice_catalog(engine: Any, default_voice: str = DEFAULT_VOICE) -> tuple[list[dict[str, Any]], dict[str, str], Optional[str]]:
    voices: list[dict[str, Any]] = []
    exact_lookup: dict[str, str] = {}
    for label, vid in engine.list_preset_voices():
        voices.append({"voice_id": vid, "name": vid, "label": label})
        exact_lookup[_nfc(vid)] = vid
        exact_lookup[_nfc(vid).casefold()] = vid

    names = [v["voice_id"] for v in voices]
    resolved_default = exact_lookup.get(_nfc(default_voice)) or exact_lookup.get(_nfc(default_voice).casefold())
    if resolved_default is None and names:
        resolved_default = names[0]

    resolve_map: dict[str, str] = dict(exact_lookup)
    if resolved_default:
        resolve_map[_nfc(ALIAS)] = resolved_default
        resolve_map[_nfc(ALIAS).casefold()] = resolved_default
        resolve_map["default"] = resolved_default
        voices.insert(0, {"voice_id": ALIAS, "name": ALIAS, "label": f"mặc định của harness → {resolved_default}"})
    return voices, resolve_map, resolved_default


def _wav_bytes_from_audio(audio: Any, sample_rate: int) -> tuple[bytes, float]:
    import numpy as np
    import soundfile as sf

    arr = np.asarray(audio, dtype=np.float32).reshape(-1)
    if arr.size == 0:
        raise ValueError("Engine trả về audio rỗng")
    peak = float(np.max(np.abs(arr)))
    if peak > 1.0:
        arr = arr / peak
    buf = io.BytesIO()
    sf.write(buf, arr, int(sample_rate), format="WAV", subtype="PCM_16")
    return buf.getvalue(), float(arr.size) / float(sample_rate)


def _expected_api_key() -> str:
    for env_name in ("TTS_KEY", "TTS_API_KEY", "API_KEY"):
        val = str(os.environ.get(env_name) or "").strip()
        if val:
            return val
    return ""


def _extract_bearer(header_value: str) -> str:
    val = str(header_value or "").strip()
    if len(val) >= 7 and val[:7].lower() == "bearer ":
        return val[7:].strip()
    return ""


def _check_auth(headers: Any, query_params: Any) -> Optional[tuple[int, str]]:
    if os.environ.get("ALLOW_UNAUTHENTICATED_TTS") == "1":
        return None
    expected = _expected_api_key()
    if not expected:
        return 503, "TTS server chưa cấu hình secret TTS_KEY"
    provided = (
        str(headers.get("x-api-key") or "").strip()
        or _extract_bearer(headers.get("authorization") or "")
        or str(query_params.get("api_key") or "").strip()
    )
    if not provided or not hmac.compare_digest(provided, expected):
        return 401, "Invalid or missing API key"
    return None


def create_web_app(
    *,
    get_state: Callable[[], dict[str, Any]],
    synthesize_wav: Optional[Callable[[str, str], tuple[bytes, float]]] = None,
):
    """Tạo FastAPI ASGI app dùng chung cho Modal và kiểm thử local."""
    import anyio
    from fastapi import FastAPI, Request, Response
    from fastapi.responses import JSONResponse

    api = FastAPI(title="VieNeu-TTS Modal API", docs_url=None, redoc_url=None)

    def _default_synth(voice: str, text: str) -> tuple[bytes, float]:
        st = get_state()
        lock: threading.Lock = st["lock"]
        engine = st["engine"]
        sr = int(getattr(engine, "sample_rate", 48_000))
        with lock:
            audio = engine.infer(text, voice=voice)
        return _wav_bytes_from_audio(audio, sr)

    synth_fn = synthesize_wav or _default_synth

    def _auth_or_error(request: Request) -> Optional[JSONResponse]:
        err = _check_auth(request.headers, request.query_params)
        if err is None:
            return None
        status, detail = err
        return JSONResponse({"detail": detail, "error": detail}, status_code=status)

    def _resolve_voice(voice_id: str) -> Optional[str]:
        st = get_state()
        key = _nfc(unquote(voice_id))
        return st["resolve"].get(key) or st["resolve"].get(key.casefold())

    async def _handle_tts(request: Request, voice_raw: str, text_raw: Any) -> Response:
        auth_err = _auth_or_error(request)
        if auth_err is not None:
            return auth_err
        text = str(text_raw or "").strip()
        if not text:
            return JSONResponse({"detail": "Thiếu text", "error": "Thiếu text"}, status_code=400)
        if len(text) > MAX_TEXT_CHARS:
            msg = f"Văn bản quá dài ({len(text)} > {MAX_TEXT_CHARS} ký tự)"
            return JSONResponse({"detail": msg, "error": msg}, status_code=422)

        resolved_voice = _resolve_voice(voice_raw)
        if not resolved_voice:
            msg = f"Voice '{unquote(voice_raw)}' not found"
            return JSONResponse({"detail": msg, "error": msg}, status_code=404)

        t0 = time.perf_counter()
        try:
            wav_bytes, dur = await anyio.to_thread.run_sync(synth_fn, resolved_voice, text)
        except Exception as err:
            msg = f"VieNeu infer lỗi: {type(err).__name__}: {err}"[:300]
            return JSONResponse({"detail": msg, "error": msg}, status_code=500)

        elapsed = time.perf_counter() - t0
        print(
            f"[modal-tts] {resolved_voice!r} · {len(text)} chars · {elapsed:.2f}s · {dur:.2f}s audio",
            flush=True,
        )
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={
                "X-Audio-Duration": f"{dur:.3f}",
                "X-Voice-Resolved": resolved_voice.encode("ascii", "ignore").decode("ascii") or "preset",
                "Cache-Control": "no-store",
            },
        )

    @api.get("/health")
    async def health() -> JSONResponse:
        st = get_state()
        return JSONResponse(
            {
                "ok": True,
                "engine": "vieneu-v3-nano" if st["profile"] == "cpu_nano" else "vieneu-v3-turbo",
                "profile": st["profile"],
                "backend": st["backend"],
                "precision": st["precision"],
                "device": st["device"],
                "voices": len(st["voices"]),
                "default_voice": st["default_voice"],
            }
        )

    @api.get("/v1/voices")
    async def list_voices(request: Request) -> JSONResponse:
        auth_err = _auth_or_error(request)
        if auth_err is not None:
            return auth_err
        st = get_state()
        return JSONResponse({"voices": st["voices"]})

    @api.post("/v1/text-to-speech/{voice_id:path}")
    async def text_to_speech(voice_id: str, request: Request) -> Response:
        try:
            body = await request.json()
        except Exception as err:
            return JSONResponse({"detail": f"Body không phải JSON: {err}"}, status_code=400)
        if not isinstance(body, dict):
            return JSONResponse({"detail": "JSON body phải là object"}, status_code=400)
        return await _handle_tts(request, voice_id, body.get("text"))

    @api.post("/v1/audio/speech")
    async def openai_speech(request: Request) -> Response:
        try:
            body = await request.json()
        except Exception as err:
            return JSONResponse({"detail": f"Body không phải JSON: {err}"}, status_code=400)
        if not isinstance(body, dict):
            return JSONResponse({"detail": "JSON body phải là object"}, status_code=400)
        return await _handle_tts(request, str(body.get("voice") or ALIAS), body.get("input") or body.get("text"))

    @api.post("/v1/voice-design")
    async def voice_design(request: Request) -> JSONResponse:
        auth_err = _auth_or_error(request)
        if auth_err is not None:
            return auth_err
        st = get_state()
        return JSONResponse({"voice_id": st["default_voice"] or ALIAS, "alias": ALIAS})

    return api


app = modal.App(APP_NAME)
tts_image = _build_image()
tts_secret = modal.Secret.from_name(SECRET_NAME)

if PROFILE == "cpu_nano":
    _CLS_HW: dict[str, Any] = {"cpu": (0.25, 2.0), "memory": (512, 1536), "gpu": None}
elif PROFILE == "gpu_t4":
    _CLS_HW = {"cpu": (0.5, 2.0), "memory": (2048, 6144), "gpu": "T4"}
else:
    _CLS_HW = {"cpu": (0.25, 4.0), "memory": (1024, 3072), "gpu": None}


@app.cls(
    image=tts_image,
    secrets=[tts_secret],
    env={
        "HF_HOME": HF_CACHE_DIR,
        "HF_HUB_OFFLINE": "1",
        "HF_HUB_DISABLE_TELEMETRY": "1",
        "TOKENIZERS_PARALLELISM": "false",
        "OMP_WAIT_POLICY": "PASSIVE",
    },
    cpu=_CLS_HW["cpu"],
    memory=_CLS_HW["memory"],
    gpu=_CLS_HW["gpu"],
    min_containers=0,
    max_containers=MAX_CONTAINERS,
    scaledown_window=SCALEDOWN_SECONDS,
    enable_memory_snapshot=True,
    startup_timeout=300,
    timeout=300,
)
@modal.concurrent(max_inputs=4, target_inputs=2)
class VieNeuTTSService:
    @modal.enter(snap=True)
    def load_engine(self) -> None:
        t0 = time.perf_counter()
        engine = _create_engine(profile=PROFILE, precision=PRECISION)
        user_count = _load_optional_user_voices(engine)
        voices, resolve_map, resolved_default = _build_voice_catalog(engine, DEFAULT_VOICE)

        device = "cpu"
        if PROFILE == "gpu_t4":
            try:
                import torch

                device = "cuda" if torch.cuda.is_available() else "cpu"
            except Exception:
                device = "cpu"

        self._state = {
            "engine": engine,
            "lock": threading.Lock(),
            "voices": voices,
            "resolve": resolve_map,
            "default_voice": resolved_default,
            "profile": PROFILE,
            "backend": getattr(engine, "backend", "onnx"),
            "precision": "pytorch" if PROFILE == "gpu_t4" else PRECISION,
            "device": device,
        }
        print(
            f"[modal-tts] sẵn sàng sau {time.perf_counter() - t0:.2f}s · profile={PROFILE} · "
            f"backend={self._state['backend']} · device={device} · {len(voices)} giọng "
            f"(+{user_count} user) · alias {ALIAS!r} → {resolved_default!r}",
            flush=True,
        )

    @modal.asgi_app()
    def web(self):
        return create_web_app(get_state=lambda: self._state)
