export const CURSOR_ORDER = ['sunny', 'doodle', 'blip', 'rumble', 'footnote'];

export const DEFAULT_INSPECT_TARGETS = {
  sunny: 'track-titles',
  doodle: 'track-shots',
  blip: 'track-motion',
  rumble: 'track-music',
  footnote: 'preview',
};

const pad2 = n => String(n).padStart(2, '0');

export function parseSceneIndicesFromText(text = '') {
  const str = String(text || '');
  if (!str) return [];
  const out = [];
  const push = idx => {
    if (Number.isInteger(idx) && idx >= 0 && !out.includes(idx)) out.push(idx);
  };

  // Match ranges like "cụm cảnh 1–3" or "Cảnh 2-4"
  const rangeRe = /(?:cụm\s+cảnh|cảnh|scene)\s*#?(\d+)\s*[–\-~]\s*(\d+)/gi;
  let m;
  while ((m = rangeRe.exec(str))) {
    const start = Math.max(1, Number(m[1]) || 1);
    const end = Math.max(start, Number(m[2]) || start);
    const limit = Math.min(end, start + 11);
    for (let n = start; n <= limit; n++) push(n - 1);
  }

  // Match lists/single references like "Cảnh 2, Cảnh 4" or "Cảnh 3"
  const listRe = /(?:cảnh|scene)\s*#?(\d+(?:\s*,\s*(?:cảnh\s*#?|scene\s*#?)?\d+)*)/gi;
  while ((m = listRe.exec(str))) {
    const nums = m[1].match(/\d+/g) || [];
    for (const rawNum of nums) {
      const n = Number(rawNum);
      if (Number.isFinite(n) && n >= 1) push(n - 1);
    }
  }

  return out;
}

export function compactActionLabel(raw, fallback = 'Đang xử lý', maxLen = 30) {
  let s = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.…:;,-]+$/g, '')
    .trim();
  if (!s) s = String(fallback || 'Đang xử lý').trim();
  if (s.length > maxLen) {
    s = s.replace(/^Đang\s+/i, '');
  }
  if (s.length > maxLen) {
    s = s.slice(0, Math.max(8, maxLen - 1)).trimEnd() + '…';
  }
  return s;
}

export const STAGE_SPEC = {
  research: {
    primary: 'doodle',
    target: 'preview',
    fallbackAction: 'thu thập tư liệu',
    secondary: 'sunny',
    secondaryTarget: 'track-titles',
    secondaryAction: () => 'chọn góc kể',
  },
  narrative: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'viết nội dung lời',
  },
  creative_brief: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'định hướng sáng tạo',
  },
  editorial: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'chờ duyệt nội dung',
  },
  thinking: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'phân tích ý tưởng',
  },
  agent: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'điều phối dự án',
  },
  ask_user: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'làm rõ yêu cầu',
  },
  build_video: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'chuẩn bị dựng video',
  },
  finish: {
    primary: 'sunny',
    target: 'preview',
    fallbackAction: 'hoàn tất video',
  },
  storyboard: {
    primary: 'sunny',
    target: 'track-titles',
    fallbackAction: 'thiết kế phân cảnh',
    secondary: 'doodle',
    secondaryTarget: 'track-shots',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `bố cục Cảnh ${pad2(scenes[0] + 1)}` : 'dàn phân cảnh'
    ),
  },
  write_storyboard: {
    primary: 'sunny',
    target: 'track-titles',
    fallbackAction: 'chia cảnh & lời thoại',
    secondary: 'doodle',
    secondaryTarget: 'track-shots',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `bố cục Cảnh ${pad2(scenes[0] + 1)}` : 'dàn phân cảnh'
    ),
  },
  voice: {
    primary: 'rumble',
    target: 'track-titles',
    fallbackAction: 'khởi tạo giọng đọc',
  },
  make_voice: {
    primary: 'rumble',
    target: 'track-titles',
    fallbackAction: 'tạo giọng đọc',
  },
  analyze: {
    primary: 'rumble',
    target: 'track-music',
    fallbackAction: 'đồng bộ nhịp điệu',
    secondary: 'sunny',
    secondaryTarget: 'track-shots',
    secondaryAction: () => 'khớp nhịp lời đọc',
  },
  timing: {
    primary: 'rumble',
    target: 'track-music',
    fallbackAction: 'cân chỉnh nhịp thoại',
    secondary: 'sunny',
    secondaryTarget: 'track-shots',
    secondaryAction: () => 'khớp thời lượng cảnh',
  },
  timeline: {
    primary: 'rumble',
    target: 'track-music',
    fallbackAction: 'khởi tạo timeline',
    secondary: 'sunny',
    secondaryTarget: 'track-shots',
    secondaryAction: () => 'xếp mốc các cảnh',
  },
  build_timeline: {
    primary: 'rumble',
    target: 'track-music',
    fallbackAction: 'căn nhịp lời đọc',
    secondary: 'sunny',
    secondaryTarget: 'track-shots',
    secondaryAction: () => 'khớp mốc thời gian',
  },
  audio_plan: {
    primary: 'rumble',
    target: 'track-music',
    altTarget: 'track-sfx',
    fallbackAction: 'thiết kế nhạc & SFX',
  },
  code: {
    primary: 'blip',
    target: 'track-motion',
    fallbackAction: 'dựng hoạt họa',
    secondary: 'doodle',
    secondaryTarget: 'preview',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `đồ họa Cảnh ${pad2(scenes[0] + 1)}` : 'lắp ghép đồ họa'
    ),
  },
  write_code: {
    primary: 'blip',
    target: 'track-motion',
    fallbackAction: 'dựng cảnh hoạt họa',
    secondary: 'doodle',
    secondaryTarget: 'preview',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `đồ họa Cảnh ${pad2(scenes[0] + 1)}` : 'lắp ghép đồ họa'
    ),
  },
  edit: {
    primary: 'blip',
    target: 'track-motion',
    fallbackAction: 'chỉnh sửa hoạt họa',
    secondary: 'doodle',
    secondaryTarget: 'preview',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `cập nhật Cảnh ${pad2(scenes[0] + 1)}` : 'cập nhật khung hình'
    ),
  },
  revise_project: {
    primary: 'blip',
    target: 'track-motion',
    fallbackAction: 'chỉnh sửa theo yêu cầu',
    secondary: 'doodle',
    secondaryTarget: 'preview',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `cập nhật Cảnh ${pad2(scenes[0] + 1)}` : 'cập nhật bố cục'
    ),
  },
  repair: {
    primary: 'blip',
    target: 'track-motion',
    fallbackAction: 'tối ưu chuyển động',
    secondary: 'footnote',
    secondaryTarget: 'preview',
    secondaryAction: (_bpm, scenes) => (
      scenes.length ? `kiểm tra Cảnh ${pad2(scenes[0] + 1)}` : 'soát khung lỗi'
    ),
  },
  validate: {
    primary: 'footnote',
    target: 'preview',
    fallbackAction: 'kiểm tra & hoàn thiện',
  },
  check_project: {
    primary: 'footnote',
    target: 'preview',
    fallbackAction: 'kiểm chuẩn tổng thể',
  },
  critic: {
    primary: 'footnote',
    target: 'preview',
    fallbackAction: 'kiểm tra thị giác',
  },
  qa: {
    primary: 'footnote',
    target: 'preview',
    fallbackAction: 'kiểm chuẩn kỹ thuật',
  },
  background_review: {
    primary: 'footnote',
    target: 'preview',
    fallbackAction: 'duyệt chất lượng hình',
  },
  render: {
    primary: 'blip',
    target: 'transport',
    altTarget: 'preview',
    fallbackAction: 'đang xuất MP4',
    secondary: 'rumble',
    secondaryTarget: 'track-music',
    secondaryAction: bpm => `trộn âm ${bpm} BPM`,
  },
  render_video: {
    primary: 'blip',
    target: 'transport',
    altTarget: 'preview',
    fallbackAction: 'xuất video MP4',
    secondary: 'rumble',
    secondaryTarget: 'track-music',
    secondaryAction: bpm => `trộn âm ${bpm} BPM`,
  },
};

function inferStageKeyFromLive(live = '') {
  const s = String(live || '').toLowerCase();
  if (/xuất|render/.test(s)) return 'render';
  if (/kiểm tra|kiểm chuẩn|thị giác|critic|qa/.test(s)) return 'validate';
  if (/tối ưu|tự sửa|sửa lỗi/.test(s)) return 'repair';
  if (/chỉnh sửa/.test(s)) return 'edit';
  if (/phân cảnh|kịch bản/.test(s)) return 'storyboard';
  if (/hoạt họa|chuyển động|lập trình|dựng cảnh/.test(s)) return 'code';
  if (/nhạc nền|hiệu ứng âm thanh|audio/.test(s)) return 'audio_plan';
  if (/giọng đọc|lồng tiếng/.test(s)) return 'voice';
  if (/nhịp điệu|nhịp thoại|timeline/.test(s)) return 'timeline';
  if (/tư liệu|nguồn|web/.test(s)) return 'research';
  if (/nội dung|sáng tạo|ý tưởng/.test(s)) return 'narrative';
  return 'agent';
}

export function deriveRealAgentActivity({
  busy = false,
  live = '',
  streamSteps = [],
  actions = [],
  liveCodePreview = null,
  renderPct = undefined,
  renderTxt = '',
  bgReviewRunning = false,
  customVoUploading = false,
  customVoUploadPct = 0,
  bgmUploading = false,
  bgmUploadPct = 0,
  bpm = 120,
  hasCode = false,
  sceneCount = 0,
  voCount = 0,
  sfxCount = 0,
  critiqueProblems = [],
  validationOk = undefined,
  focusedAgent = null,
} = {}) {
  const cleanBpm = Math.max(60, Math.min(220, Math.round(Number(bpm) || 120)));
  const safeSteps = Array.isArray(streamSteps) ? streamSteps : [];
  const safeActions = Array.isArray(actions) ? actions : [];
  const safeProblems = Array.isArray(critiqueProblems) ? critiqueProblems : [];

  const agents = {};
  for (const id of CURSOR_ORDER) {
    agents[id] = {
      id,
      status: 'idle',
      action: 'Sẵn sàng',
      detail: 'Chưa có tác vụ đang chạy',
      target: DEFAULT_INSPECT_TARGETS[id],
      altTarget: null,
      sceneIndex: null,
      stage: null,
      pulseKey: '',
      visible: false,
      dimmed: false,
    };
  }

  // 1. Base historical / completed state from streamSteps
  const GENERIC_DIR_STAGES = new Set(['render_ready', 'finish', 'build_video', 'agent', 'orchestrator', 'ask_user']);
  for (const step of safeSteps) {
    if (!step || (step.status !== 'done' && step.status !== 'error')) continue;
    const rawKey = (step.stage === 'agent' && step.tool) ? step.tool : (step.stage || step.tool);
    if (GENERIC_DIR_STAGES.has(rawKey) && agents.sunny.status === 'done') {
      continue;
    }
    const spec = STAGE_SPEC[rawKey] || STAGE_SPEC.agent;
    const detailText = step.detail || step.title || spec.fallbackAction;
    const scenes = parseSceneIndicesFromText(detailText);
    const st = step.status === 'error' ? 'error' : 'done';
    const nextTarget = scenes.length
      ? `scene:${scenes[0]}`
      : (rawKey === 'storyboard' || rawKey === 'write_storyboard'
        ? 'track-shots'
        : spec.target);

    agents[spec.primary] = {
      ...agents[spec.primary],
      status: st,
      action: compactActionLabel(detailText, spec.fallbackAction),
      detail: String(detailText),
      target: nextTarget || DEFAULT_INSPECT_TARGETS[spec.primary],
      altTarget: null,
      sceneIndex: scenes[0] ?? null,
      stage: rawKey,
    };

    if (spec.secondary && agents[spec.secondary] && agents[spec.secondary].status === 'idle') {
      const secAction = typeof spec.secondaryAction === 'function'
        ? spec.secondaryAction(cleanBpm, scenes, detailText)
        : spec.fallbackAction;
      agents[spec.secondary] = {
        ...agents[spec.secondary],
        status: st === 'error' ? agents[spec.secondary].status : 'done',
        action: compactActionLabel(secAction, agents[spec.secondary].action),
        detail: String(detailText),
        target: scenes.length >= 2
          ? `scene:${scenes[1]}`
          : (spec.secondaryTarget || DEFAULT_INSPECT_TARGETS[spec.secondary]),
        sceneIndex: scenes[1] ?? scenes[0] ?? agents[spec.secondary].sceneIndex,
        stage: rawKey,
      };
    }
  }

  // Fallback historical summary for projects opened from disk without streamSteps
  if (sceneCount > 0) {
    if (agents.sunny.status === 'idle') {
      agents.sunny.status = 'done';
      agents.sunny.action = `${sceneCount} cảnh`;
      agents.sunny.detail = `Dự án gồm ${sceneCount} phân cảnh`;
    }
    if (agents.doodle.status === 'idle') {
      agents.doodle.status = 'done';
      agents.doodle.action = `${sceneCount} phân cảnh`;
      agents.doodle.detail = `Đã dựng bố cục ${sceneCount} phân cảnh`;
    }
  }
  if ((voCount > 0 || sfxCount > 0 || cleanBpm !== 120) && agents.rumble.status === 'idle') {
    agents.rumble.status = 'done';
    agents.rumble.action = sfxCount > 0 ? `${sfxCount} SFX · ${cleanBpm} BPM` : `${cleanBpm} BPM`;
    agents.rumble.detail = `Đã đồng bộ âm thanh (${cleanBpm} BPM)`;
  }
  if (hasCode && agents.blip.status === 'idle') {
    agents.blip.status = 'done';
    agents.blip.action = sceneCount ? `Hoàn tất ${sceneCount} cảnh` : 'Đã dựng hoạt họa';
    agents.blip.detail = agents.blip.action;
  }
  if (agents.footnote.status === 'idle') {
    if (validationOk === true) {
      agents.footnote.status = 'done';
      agents.footnote.action = 'Project hợp lệ';
      agents.footnote.detail = 'Đã kiểm chuẩn hợp lệ';
    } else if (safeProblems.length > 0) {
      agents.footnote.status = 'done';
      agents.footnote.action = `${safeProblems.length} lưu ý khung`;
      agents.footnote.detail = `${safeProblems.length} lưu ý kiểm tra thị giác`;
    }
  }

  // Always keep idle inspection anchored cleanly on each agent's own primary DOM track
  for (const id of CURSOR_ORDER) {
    if (agents[id].status !== 'working') {
      agents[id].target = DEFAULT_INSPECT_TARGETS[id];
    }
  }

  // 2. Real-time live activity overlays
  const isLive = Boolean(busy || bgReviewRunning || customVoUploading || bgmUploading);

  if (customVoUploading) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(customVoUploadPct) || 0)));
    agents.rumble = {
      ...agents.rumble,
      status: 'working',
      action: pct > 0 ? `phân tích VO ${pct}%` : 'đang phân tích VO',
      detail: `Đang tải và tách lời giọng đọc (${pct}%)`,
      target: 'track-titles',
      altTarget: 'track-music',
      stage: 'voice',
      pulseKey: `vo-${pct}`,
    };
  }

  if (bgmUploading) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(bgmUploadPct) || 0)));
    agents.rumble = {
      ...agents.rumble,
      status: 'working',
      action: pct > 0 ? `phân tích nhạc ${pct}%` : 'đang phân tích nhạc',
      detail: `Đang tải nhạc nền và đo nhịp BPM (${pct}%)`,
      target: 'track-music',
      altTarget: null,
      stage: 'audio_plan',
      pulseKey: `bgm-${pct}`,
    };
  }

  if (busy) {
    let activeStep = null;
    for (let i = safeSteps.length - 1; i >= 0; i--) {
      if (safeSteps[i]?.status === 'active') {
        activeStep = safeSteps[i];
        break;
      }
    }
    let activeAction = null;
    for (let i = safeActions.length - 1; i >= 0; i--) {
      if (safeActions[i] && safeActions[i].ok == null) {
        activeAction = safeActions[i];
        break;
      }
    }

    const rawKey = activeStep
      ? ((activeStep.stage === 'agent' && activeStep.tool) ? activeStep.tool : activeStep.stage)
      : (activeAction?.tool || inferStageKeyFromLive(live));
    const detailText = activeStep?.detail || activeAction?.why || live || activeStep?.title || '';
    const scenes = parseSceneIndicesFromText(detailText);
    const totalScenes = Number(liveCodePreview?.totalScenes) || sceneCount || 1;
    const codingScenes = Array.isArray(liveCodePreview?.codingScenes) ? liveCodePreview.codingScenes : [];

    const isCodeStage = rawKey === 'code' || rawKey === 'write_code' || rawKey === 'edit' || rawKey === 'revise_project';
    const isRenderStage = rawKey === 'render' || rawKey === 'render_video';

    if (isCodeStage && codingScenes.length > 0) {
      const s0 = Number(codingScenes[0]) || 0;
      const rev = liveCodePreview?.liveRevision || s0;
      agents.blip = {
        ...agents.blip,
        status: 'working',
        action: `code Cảnh ${pad2(s0 + 1)}/${pad2(totalScenes)}`,
        detail: `Đang viết mã hoạt họa Cảnh ${s0 + 1}/${totalScenes}`,
        target: `scene:${s0}`,
        altTarget: 'track-motion',
        sceneIndex: s0,
        stage: rawKey,
        pulseKey: `live-${rev}-${s0}`,
      };
      if (codingScenes.length >= 2) {
        const s1 = Number(codingScenes[1]) || 0;
        agents.doodle = {
          ...agents.doodle,
          status: 'working',
          action: `dựng hình Cảnh ${pad2(s1 + 1)}/${pad2(totalScenes)}`,
          detail: `Đang dựng đồ họa song song Cảnh ${s1 + 1}/${totalScenes}`,
          target: `scene:${s1}`,
          altTarget: 'preview',
          sceneIndex: s1,
          stage: rawKey,
          pulseKey: `live-${rev}-${s1}`,
        };
      } else {
        agents.doodle = {
          ...agents.doodle,
          status: 'working',
          action: `lắp đồ họa Cảnh ${pad2(s0 + 1)}`,
          detail: `Đang lắp ghép đồ họa cho Cảnh ${s0 + 1}`,
          target: 'preview',
          altTarget: `scene:${s0}`,
          sceneIndex: s0,
          stage: rawKey,
          pulseKey: `live-art-${rev}-${s0}`,
        };
      }
    } else if (isRenderStage) {
      const pct = Number.isFinite(renderPct) ? Math.round(Math.max(0, Math.min(1, renderPct)) * 100) : null;
      const renderAction = pct != null ? `xuất MP4 ${pct}%` : compactActionLabel(detailText || renderTxt, 'đang xuất MP4');
      agents.blip = {
        ...agents.blip,
        status: 'working',
        action: renderAction,
        detail: renderTxt || detailText || renderAction,
        target: 'transport',
        altTarget: 'preview',
        sceneIndex: null,
        stage: rawKey,
        pulseKey: `render-${pct ?? renderAction}`,
      };
      if (!customVoUploading && !bgmUploading) {
        agents.rumble = {
          ...agents.rumble,
          status: 'working',
          action: `trộn âm ${cleanBpm} BPM`,
          detail: `Đang trộn giọng đọc & nhạc nền ${cleanBpm} BPM`,
          target: 'track-music',
          altTarget: 'track-sfx',
          sceneIndex: null,
          stage: rawKey,
          pulseKey: `render-snd-${pct ?? 0}`,
        };
      }
    } else {
      const spec = STAGE_SPEC[rawKey] || STAGE_SPEC[inferStageKeyFromLive(detailText)] || STAGE_SPEC.agent;
      const fallbackAction = spec.fallbackAction;
      const targetKey = scenes.length ? `scene:${scenes[0]}` : spec.target;
      const primaryId = spec.primary;
      const alreadyAudioUpload = (primaryId === 'rumble') && (customVoUploading || bgmUploading);

      if (!alreadyAudioUpload) {
        agents[primaryId] = {
          ...agents[primaryId],
          status: 'working',
          action: compactActionLabel(detailText || activeStep?.title, fallbackAction),
          detail: String(detailText || activeStep?.title || fallbackAction),
          target: targetKey,
          altTarget: spec.altTarget || null,
          sceneIndex: scenes[0] ?? null,
          stage: rawKey,
          pulseKey: `${activeStep?.id || rawKey}:${detailText}`,
        };
      }

      if (spec.secondary && agents[spec.secondary]) {
        const secId = spec.secondary;
        const skipAudioSecondary = secId === 'rumble' && (customVoUploading || bgmUploading);
        if (!skipAudioSecondary) {
          const secAction = typeof spec.secondaryAction === 'function'
            ? spec.secondaryAction(cleanBpm, scenes, detailText)
            : spec.fallbackAction;
          agents[secId] = {
            ...agents[secId],
            status: 'working',
            action: compactActionLabel(secAction, agents[secId].action),
            detail: String(detailText || secAction),
            target: scenes.length >= 2 ? `scene:${scenes[1]}` : spec.secondaryTarget,
            altTarget: null,
            sceneIndex: scenes[1] ?? scenes[0] ?? null,
            stage: rawKey,
            pulseKey: `${activeStep?.id || rawKey}:2:${detailText}`,
          };
        }
      }
    }
  }

  if (bgReviewRunning && agents.footnote.status !== 'working') {
    agents.footnote = {
      ...agents.footnote,
      status: 'working',
      action: 'duyệt chất lượng hình',
      detail: 'Đang kiểm tra chất lượng thị giác từng khung hình',
      target: 'preview',
      altTarget: null,
      stage: 'background_review',
      pulseKey: 'bg-review',
    };
  }

  if (
    agents.footnote.status === 'working' &&
    (agents.footnote.stage === 'validate' || agents.footnote.stage === 'critic' || agents.footnote.stage === 'qa') &&
    safeProblems.length > 0
  ) {
    const probScene = Number(safeProblems[0]?.scene);
    if (Number.isFinite(probScene) && probScene >= 1) {
      agents.footnote.altTarget = `scene:${Math.round(probScene) - 1}`;
    }
  }

  // 3. Truthful visibility & active DOM targets
  let activeCount = 0;
  const activeTargets = [];
  for (const id of CURSOR_ORDER) {
    const info = agents[id];
    const working = info.status === 'working';
    if (working) activeCount++;
    const visible = working || focusedAgent === id;
    const dimmed = Boolean(visible && isLive && focusedAgent && focusedAgent !== id);
    info.visible = visible;
    info.dimmed = dimmed;
    if (visible && !dimmed) {
      activeTargets.push({
        target: info.target,
        colorId: id,
        working,
      });
    }
  }

  return {
    isLive,
    activeCount,
    activeTargets,
    agents,
  };
}
