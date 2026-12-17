import { useEffect, useState } from 'react';
import { api } from './api.mjs';
import { useS, setS, closeSettingsModal, notify } from './state.mjs';
import { IconCheck, IconSliders } from './Icons.jsx';

const FALLBACK_PRESETS = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    models: ['google/gemini-2.5-flash', 'deepseek/deepseek-chat-v3-0324', 'anthropic/claude-sonnet-4'],
    keyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'],
    keyPlaceholder: 'sk-proj-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresKey: true,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    requiresKey: false,
    models: ['qwen2.5-coder:14b', 'qwen2.5:14b', 'llama3.3'],
    keyPlaceholder: 'Khong bat buoc cho local',
    docsUrl: 'https://ollama.com',
  },
  {
    id: 'custom',
    label: 'Custom / 9Router',
    baseUrl: 'http://127.0.0.1:20128/v1',
    requiresKey: false,
    models: [],
    keyPlaceholder: 'sk-...',
    docsUrl: '',
  },
];

function detectPresetId(baseUrl, presets) {
  const clean = String(baseUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!clean) return 'openrouter';
  if (clean.includes('openrouter.ai')) return 'openrouter';
  if (clean.includes('api.openai.com')) return 'openai';
  if (clean.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (clean.includes('api.deepseek.com')) return 'deepseek';
  if (clean.includes(':11434')) return 'ollama';
  const match = (presets || []).find((p) => p.baseUrl && clean === p.baseUrl.toLowerCase().replace(/\/+$/, ''));
  return match ? match.id : 'custom';
}

export default function SettingsModal() {
  const s = useS();
  const open = !!s.settingsModalOpen;

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [tab, setTab] = useState('llm');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showLlmKey, setShowLlmKey] = useState(false);
  const [showElevenKey, setShowElevenKey] = useState(false);
  const [showDeepgramKey, setShowDeepgramKey] = useState(false);
  const [showExaKey, setShowExaKey] = useState(false);

  const [presets, setPresets] = useState(FALLBACK_PRESETS);
  const [envFile, setEnvFile] = useState('.env');
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState(null);

  const [savedMeta, setSavedMeta] = useState({
    hasLlmApiKey: false,
    llmApiKeyMasked: '',
    hasElevenLabsKey: false,
    elevenLabsKeyMasked: '',
    hasVieneuKey: false,
    vieneuKeyMasked: '',
    hasDeepgramKey: false,
    deepgramKeyMasked: '',
    hasExaKey: false,
    exaKeyMasked: '',
  });

  const [form, setForm] = useState({
    llmBaseUrl: 'https://openrouter.ai/api/v1',
    llmApiKey: '',
    clearLlmApiKey: false,
    llmModel: '',
    llmChatModel: '',
    llmCodeModel: '',
    llmCriticModel: '',
    elevenLabsKey: '',
    clearElevenLabsKey: false,
    elevenLabsModel: 'eleven_v4',
    vieneuUrl: '',
    vieneuKey: '',
    clearVieneuKey: false,
    deepgramKey: '',
    clearDeepgramKey: false,
    exaKey: '',
    clearExaKey: false,
    exaEnabled: false,
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setTestResult(null);
    api.getSettings()
      .then((res) => {
        if (cancelled) return;
        const st = res?.settings;
        if (!st) return;
        if (Array.isArray(st.presets) && st.presets.length) setPresets(st.presets);
        setEnvFile(st.envFile || '.env');
        setSavedMeta({
          hasLlmApiKey: !!st.hasLlmApiKey,
          llmApiKeyMasked: st.llmApiKeyMasked || '',
          hasElevenLabsKey: !!st.hasElevenLabsKey,
          elevenLabsKeyMasked: st.elevenLabsKeyMasked || '',
          hasVieneuKey: !!st.hasVieneuKey,
          vieneuKeyMasked: st.vieneuKeyMasked || '',
          hasDeepgramKey: !!st.hasDeepgramKey,
          deepgramKeyMasked: st.deepgramKeyMasked || '',
          hasExaKey: !!st.hasExaKey,
          exaKeyMasked: st.exaKeyMasked || '',
        });
        setForm({
          llmBaseUrl: st.llmBaseUrl || 'https://openrouter.ai/api/v1',
          llmApiKey: '',
          clearLlmApiKey: false,
          llmModel: st.llmModel || '',
          llmChatModel: st.llmChatModel || '',
          llmCodeModel: st.llmCodeModel || '',
          llmCriticModel: st.llmCriticModel || '',
          elevenLabsKey: '',
          clearElevenLabsKey: false,
          elevenLabsModel: st.elevenLabsModel || 'eleven_v4',
          vieneuUrl: st.vieneuUrl || '',
          vieneuKey: '',
          clearVieneuKey: false,
          deepgramKey: '',
          clearDeepgramKey: false,
          exaKey: '',
          clearExaKey: false,
          exaEnabled: !!st.exaEnabled,
        });
        if (st.llmChatModel || st.llmCodeModel || st.llmCriticModel) {
          setShowAdvanced(true);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Không tải được cấu hình API Key.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeSettingsModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const activePresetId = detectPresetId(form.llmBaseUrl, presets);
  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];

  const selectPreset = (preset) => {
    setTestResult(null);
    setError('');
    setForm((prev) => ({
      ...prev,
      llmBaseUrl: preset.baseUrl || prev.llmBaseUrl,
      llmModel: preset.models?.[0] || prev.llmModel,
    }));
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await api.testSettings({
        llmBaseUrl: form.llmBaseUrl,
        llmApiKey: form.llmApiKey,
        clearLlmApiKey: form.clearLlmApiKey,
        llmModel: form.llmModel,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err?.message || 'Không kiểm tra được kết nối.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.saveSettings(form);
      const st = res?.settings;
      if (st) {
        setS({
          byokConfigured: !!st.configured,
          llmModel: st.llmModel || '',
          ...(Array.isArray(res.ttsProviders) ? { ttsProviders: res.ttsProviders } : {}),
          ...(Array.isArray(res.ttsVoices) && res.ttsVoices.length ? { ttsVoices: res.ttsVoices } : {}),
          ...(res.defaultTtsVoice ? { defaultTtsVoice: res.defaultTtsVoice } : {}),
        });
      }
      notify({
        tone: 'success',
        category: 'system',
        title: 'Đã lưu cấu hình API Key & áp dụng ngay',
        detail: st?.llmModel ? `Model đang dùng: ${st.llmModel}` : `Đã cập nhật vào ${envFile}`,
        durationMs: 4200,
      });
      closeSettingsModal();
    } catch (err) {
      setError(err?.message || 'Không lưu được cấu hình API Key.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="byok-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSettingsModal();
      }}
    >
      <form className="byok-modal" onSubmit={handleSave}>
        <div className="byok-hdr">
          <div className="byok-hdr-title">
            <span className="byok-hdr-icon" aria-hidden="true"><IconSliders size={16} /></span>
            <div>
              <h2 id="byok-modal-title">Cài đặt API Key (BYOK)</h2>
              <p>Tự chọn nhà cung cấp AI và lưu trực tiếp vào {envFile} cục bộ, áp dụng ngay không cần khởi động lại.</p>
            </div>
          </div>
          <button type="button" className="byok-close" onClick={closeSettingsModal} aria-label="Đóng cài đặt">
            ×
          </button>
        </div>

        <div className="byok-tabs" role="tablist" aria-label="Nhóm cấu hình API">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'llm'}
            className={`byok-tab${tab === 'llm' ? ' is-active' : ''}`}
            onClick={() => setTab('llm')}
          >
            LLM Model (Bắt buộc)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'optional'}
            className={`byok-tab${tab === 'optional' ? ' is-active' : ''}`}
            onClick={() => setTab('optional')}
          >
            Giọng đọc & Tiện ích (Tùy chọn)
          </button>
        </div>

        <div className="byok-body">
          {loading ? (
            <div className="byok-loading">Đang tải cấu hình hiện tại...</div>
          ) : tab === 'llm' ? (
            <>
              <div className="byok-section">
                <span className="byok-label">Chọn nhanh nhà cung cấp (OpenAI-compatible)</span>
                <div className="byok-presets" role="group" aria-label="Nhà cung cấp LLM">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`byok-preset-btn${activePresetId === preset.id ? ' is-active' : ''}`}
                      onClick={() => selectPreset(preset)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="byok-field">
                <span className="byok-label">LLM Base URL</span>
                <input
                  type="url"
                  value={form.llmBaseUrl}
                  onChange={(e) => { setForm((p) => ({ ...p, llmBaseUrl: e.target.value })); setTestResult(null); }}
                  placeholder="https://openrouter.ai/api/v1"
                  required
                />
              </label>

              <div className="byok-field">
                <div className="byok-label-row">
                  <span className="byok-label">API Key</span>
                  {savedMeta.hasLlmApiKey && !form.clearLlmApiKey ? (
                    <span className="byok-saved-badge">Đã lưu: {savedMeta.llmApiKeyMasked}</span>
                  ) : form.clearLlmApiKey ? (
                    <span className="byok-cleared-badge">Sẽ xóa key khi lưu</span>
                  ) : null}
                </div>
                <div className="byok-secret-row">
                  <input
                    type={showLlmKey ? 'text' : 'password'}
                    value={form.llmApiKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, llmApiKey: e.target.value, clearLlmApiKey: false }));
                      setTestResult(null);
                    }}
                    placeholder={savedMeta.hasLlmApiKey && !form.clearLlmApiKey
                      ? 'Để trống để giữ nguyên key đã lưu, hoặc dán key mới'
                      : (activePreset?.keyPlaceholder || 'sk-...')}
                  />
                  <button
                    type="button"
                    className="byok-inline-btn"
                    onClick={() => setShowLlmKey((v) => !v)}
                  >
                    {showLlmKey ? 'Ẩn' : 'Hiện'}
                  </button>
                  {savedMeta.hasLlmApiKey && !form.clearLlmApiKey ? (
                    <button
                      type="button"
                      className="byok-inline-btn is-danger"
                      onClick={() => setForm((p) => ({ ...p, llmApiKey: '', clearLlmApiKey: true }))}
                    >
                      Xóa key
                    </button>
                  ) : null}
                </div>
                {activePreset?.docsUrl ? (
                  <span className="byok-hint">
                    Lấy key tại{' '}
                    <a href={activePreset.docsUrl} target="_blank" rel="noreferrer">
                      {activePreset.docsUrl.replace(/^https?:\/\//, '')}
                    </a>
                  </span>
                ) : null}
              </div>

              <div className="byok-field">
                <span className="byok-label">Model chính (LLM_MODEL)</span>
                <input
                  type="text"
                  value={form.llmModel}
                  onChange={(e) => { setForm((p) => ({ ...p, llmModel: e.target.value })); setTestResult(null); }}
                  placeholder="google/gemini-2.5-flash"
                />
                {Array.isArray(activePreset?.models) && activePreset.models.length > 0 ? (
                  <div className="byok-model-chips">
                    {activePreset.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`byok-chip${form.llmModel === m ? ' is-active' : ''}`}
                        onClick={() => setForm((p) => ({ ...p, llmModel: m }))}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="byok-adv-wrap">
                <button
                  type="button"
                  className="byok-adv-toggle"
                  onClick={() => setShowAdvanced((v) => !v)}
                  aria-expanded={showAdvanced}
                >
                  {showAdvanced ? 'Ẩn cấu hình model riêng từng pha' : 'Tùy chỉnh model riêng từng pha (Chat / Code / Vision)'}
                </button>
                {showAdvanced ? (
                  <div className="byok-adv-grid">
                    <label className="byok-field">
                      <span className="byok-label">Chat / Điều phối (LLM_CHAT_MODEL)</span>
                      <input
                        type="text"
                        value={form.llmChatModel}
                        onChange={(e) => setForm((p) => ({ ...p, llmChatModel: e.target.value }))}
                        placeholder="Để trống = dùng Model chính"
                      />
                    </label>
                    <label className="byok-field">
                      <span className="byok-label">Sinh code cảnh (LLM_CODE_MODEL)</span>
                      <input
                        type="text"
                        value={form.llmCodeModel}
                        onChange={(e) => setForm((p) => ({ ...p, llmCodeModel: e.target.value }))}
                        placeholder="Để trống = dùng Model chính"
                      />
                    </label>
                    <label className="byok-field">
                      <span className="byok-label">Chấm hình Vision (LLM_CRITIC_MODEL)</span>
                      <input
                        type="text"
                        value={form.llmCriticModel}
                        onChange={(e) => setForm((p) => ({ ...p, llmCriticModel: e.target.value }))}
                        placeholder="Để trống = dùng Model chính"
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className="byok-field">
                <div className="byok-label-row">
                  <span className="byok-label">ElevenLabs API Key (TTS Tiếng Việt & Tiếng Anh)</span>
                  {savedMeta.hasElevenLabsKey && !form.clearElevenLabsKey ? (
                    <span className="byok-saved-badge">Đã lưu: {savedMeta.elevenLabsKeyMasked}</span>
                  ) : null}
                </div>
                <div className="byok-secret-row">
                  <input
                    type={showElevenKey ? 'text' : 'password'}
                    value={form.elevenLabsKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setForm((p) => ({ ...p, elevenLabsKey: e.target.value, clearElevenLabsKey: false }))}
                    placeholder={savedMeta.hasElevenLabsKey ? 'Để trống để giữ key hiện tại' : 'sk_...'}
                  />
                  <button type="button" className="byok-inline-btn" onClick={() => setShowElevenKey((v) => !v)}>
                    {showElevenKey ? 'Ẩn' : 'Hiện'}
                  </button>
                  {savedMeta.hasElevenLabsKey && !form.clearElevenLabsKey ? (
                    <button
                      type="button"
                      className="byok-inline-btn is-danger"
                      onClick={() => setForm((p) => ({ ...p, elevenLabsKey: '', clearElevenLabsKey: true }))}
                    >
                      Xóa
                    </button>
                  ) : null}
                </div>
              </div>

              <label className="byok-field">
                <span className="byok-label">VieNeu-TTS URL (Tùy chọn, giọng Việt tự host)</span>
                <input
                  type="url"
                  value={form.vieneuUrl}
                  onChange={(e) => setForm((p) => ({ ...p, vieneuUrl: e.target.value }))}
                  placeholder="http://127.0.0.1:8123"
                />
              </label>

              <div className="byok-field">
                <div className="byok-label-row">
                  <span className="byok-label">Deepgram API Key (Đồng bộ phụ đề từng chữ)</span>
                  {savedMeta.hasDeepgramKey && !form.clearDeepgramKey ? (
                    <span className="byok-saved-badge">Đã lưu: {savedMeta.deepgramKeyMasked}</span>
                  ) : null}
                </div>
                <div className="byok-secret-row">
                  <input
                    type={showDeepgramKey ? 'text' : 'password'}
                    value={form.deepgramKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setForm((p) => ({ ...p, deepgramKey: e.target.value, clearDeepgramKey: false }))}
                    placeholder={savedMeta.hasDeepgramKey ? 'Để trống để giữ key hiện tại' : 'Tùy chọn, bỏ trống sẽ nội suy tự động'}
                  />
                  <button type="button" className="byok-inline-btn" onClick={() => setShowDeepgramKey((v) => !v)}>
                    {showDeepgramKey ? 'Ẩn' : 'Hiện'}
                  </button>
                  {savedMeta.hasDeepgramKey && !form.clearDeepgramKey ? (
                    <button
                      type="button"
                      className="byok-inline-btn is-danger"
                      onClick={() => setForm((p) => ({ ...p, deepgramKey: '', clearDeepgramKey: true }))}
                    >
                      Xóa
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="byok-field">
                <div className="byok-label-row">
                  <span className="byok-label">Exa Search API Key (Tìm tư liệu web)</span>
                  {savedMeta.hasExaKey && !form.clearExaKey ? (
                    <span className="byok-saved-badge">Đã lưu: {savedMeta.exaKeyMasked}</span>
                  ) : null}
                </div>
                <div className="byok-secret-row">
                  <input
                    type={showExaKey ? 'text' : 'password'}
                    value={form.exaKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setForm((p) => ({ ...p, exaKey: e.target.value, clearExaKey: false }))}
                    placeholder={savedMeta.hasExaKey ? 'Để trống để giữ key hiện tại' : 'Tùy chọn'}
                  />
                  <button type="button" className="byok-inline-btn" onClick={() => setShowExaKey((v) => !v)}>
                    {showExaKey ? 'Ẩn' : 'Hiện'}
                  </button>
                  {savedMeta.hasExaKey && !form.clearExaKey ? (
                    <button
                      type="button"
                      className="byok-inline-btn is-danger"
                      onClick={() => setForm((p) => ({ ...p, exaKey: '', clearExaKey: true, exaEnabled: false }))}
                    >
                      Xóa
                    </button>
                  ) : null}
                </div>
                <label className="byok-check">
                  <input
                    type="checkbox"
                    checked={form.exaEnabled}
                    onChange={(e) => setForm((p) => ({ ...p, exaEnabled: e.target.checked }))}
                  />
                  <span>Cho phép AI tự động tìm kiếm web qua Exa khi nghiên cứu chủ đề</span>
                </label>
              </div>
            </>
          )}

          {testResult ? (
            <div className={`byok-status ${testResult.ok ? 'is-ok' : 'is-err'}`} role="status">
              {testResult.ok ? <IconCheck size={14} /> : null}
              <span>{testResult.ok ? testResult.message : (testResult.error || 'Kết nối thất bại.')}</span>
            </div>
          ) : null}

          {error ? (
            <div className="byok-status is-err" role="alert">
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        <div className="byok-ftr">
          <button
            type="button"
            className="byok-btn"
            disabled={loading || saving || testing}
            onClick={handleTest}
          >
            {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
          </button>
          <div className="byok-ftr-right">
            <button type="button" className="byok-btn" onClick={closeSettingsModal}>
              Hủy
            </button>
            <button
              type="submit"
              className="byok-btn is-primary"
              disabled={loading || saving}
            >
              {saving ? 'Đang lưu...' : 'Lưu & Áp dụng ngay'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
