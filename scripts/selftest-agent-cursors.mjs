import assert from 'node:assert/strict';
import {
  CURSOR_ORDER,
  compactActionLabel,
  deriveRealAgentActivity,
  parseSceneIndicesFromText,
} from '../web/src/agentCursorsEngine.mjs';

const visibleIds = res => CURSOR_ORDER.filter(id => res.agents[id]?.visible);

// 1. parseSceneIndicesFromText & compactActionLabel
assert.deepEqual(parseSceneIndicesFromText('Đã thiết kế cụm cảnh 2–4 (2/3)'), [1, 2, 3]);
assert.deepEqual(parseSceneIndicesFromText('Đang sửa song song 2 cảnh lỗi (Cảnh 1, Cảnh 5)'), [0, 4]);
assert.deepEqual(parseSceneIndicesFromText('Không đề cập số'), []);
assert.equal(compactActionLabel('Đang thiết kế nhạc nền và hiệu ứng âm thanh…', 'nhạc', 28).length <= 28, true);

// 2. Idle empty project: zero fake cursors, all idle
{
  const res = deriveRealAgentActivity();
  assert.equal(res.isLive, false);
  assert.equal(res.activeCount, 0);
  assert.deepEqual(visibleIds(res), []);
  for (const id of CURSOR_ORDER) assert.equal(res.agents[id].status, 'idle');
}

// 3. Idle completed project with streamSteps: 0 visible cursors, all done
{
  const res = deriveRealAgentActivity({
    bpm: 120,
    streamSteps: [
      { stage: 'storyboard', status: 'done', title: 'Thiết kế phân cảnh', detail: '6 cảnh, 6 câu thoại' },
      { stage: 'voice', status: 'done', title: 'Khởi tạo giọng đọc', detail: 'Đã ghép giọng đọc tải lên (6 phân đoạn)' },
      { stage: 'audio_plan', status: 'done', title: 'Thiết kế âm thanh', detail: '0 phần nhạc · 23 hiệu ứng âm thanh' },
      { stage: 'code', status: 'done', title: 'Dựng hoạt họa & đồ họa', detail: 'Đã tạo hoàn chỉnh 6 phân cảnh' },
      { stage: 'validate', status: 'done', title: 'Kiểm tra & hoàn thiện', detail: 'Project hợp lệ' },
      { stage: 'agent', tool: 'build_video', status: 'done', title: 'Chuẩn bị dựng video', detail: 'Hoàn tất sau 3 bước' },
      { stage: 'agent', status: 'done', title: 'Orchestrator', detail: 'Đang xử lý nội dung...' },
      { stage: 'render_ready', status: 'done', title: 'Sẵn sàng xuất video', detail: 'Đã tạo xong các cảnh — mời bạn xem Preview' },
    ],
  });
  assert.equal(res.isLive, false);
  assert.equal(res.activeCount, 0);
  assert.deepEqual(visibleIds(res), []);
  for (const id of CURSOR_ORDER) assert.equal(res.agents[id].status, 'done');
  assert.equal(res.agents.sunny.detail, '6 cảnh, 6 câu thoại');
  assert.equal(res.agents.rumble.detail, '0 phần nhạc · 23 hiệu ứng âm thanh');
  assert.equal(res.agents.footnote.detail, 'Project hợp lệ');
}

// 4. Idle + focusedAgent: shows 1 truthful inspect cursor on real DOM track
{
  const res = deriveRealAgentActivity({
    bpm: 128,
    focusedAgent: 'rumble',
    streamSteps: [
      { stage: 'audio_plan', status: 'done', title: 'Thiết kế âm thanh', detail: '1 phần nhạc · 12 hiệu ứng âm thanh' },
    ],
  });
  assert.equal(res.isLive, false);
  assert.deepEqual(visibleIds(res), ['rumble']);
  assert.equal(res.agents.rumble.target, 'track-music');
  assert.equal(res.agents.rumble.dimmed, false);
  assert.equal(res.activeTargets.some(t => t.target === 'track-music' && t.working === false), true);
}

// 5. Fallback disk project without streamSteps
{
  const res = deriveRealAgentActivity({
    bpm: 128,
    hasCode: true,
    sceneCount: 4,
    voCount: 4,
    sfxCount: 8,
    validationOk: true,
    focusedAgent: 'blip',
  });
  assert.deepEqual(visibleIds(res), ['blip']);
  assert.equal(res.agents.blip.status, 'done');
  assert.equal(res.agents.rumble.action, '8 SFX · 128 BPM');
  assert.equal(res.agents.footnote.action, 'Project hợp lệ');
}

// 6. Live research
{
  const res = deriveRealAgentActivity({
    busy: true,
    streamSteps: [{ id: 's1', stage: 'research', status: 'active', detail: 'Đang đọc nguồn và thu thập tư liệu…' }],
  });
  assert.equal(res.isLive, true);
  assert.deepEqual(visibleIds(res), ['sunny', 'doodle']);
  assert.equal(res.agents.doodle.target, 'preview');
  assert.equal(res.agents.sunny.target, 'track-titles');
}

// 7. Live storyboard batch referencing scenes 2-4 -> 0-based scenes 1 and 2
{
  const res = deriveRealAgentActivity({
    busy: true,
    streamSteps: [{ id: 's2', stage: 'storyboard', status: 'active', detail: 'Đã thiết kế cụm cảnh 2–4 (1/2)' }],
  });
  assert.deepEqual(visibleIds(res), ['sunny', 'doodle']);
  assert.equal(res.agents.sunny.target, 'scene:1');
  assert.equal(res.agents.doodle.target, 'scene:2');
}

// 8. Live voice & audio_plan
{
  const vRes = deriveRealAgentActivity({
    busy: true,
    streamSteps: [{ id: 's3', stage: 'voice', status: 'active', detail: 'Đang khởi tạo giọng đọc lồng tiếng…' }],
  });
  assert.deepEqual(visibleIds(vRes), ['rumble']);
  assert.equal(vRes.agents.rumble.target, 'track-titles');

  const aRes = deriveRealAgentActivity({
    busy: true,
    streamSteps: [{ id: 's4', stage: 'audio_plan', status: 'active', detail: 'Đang thiết kế nhạc nền và hiệu ứng âm thanh…' }],
  });
  assert.deepEqual(visibleIds(aRes), ['rumble']);
  assert.equal(aRes.agents.rumble.target, 'track-music');
  assert.equal(aRes.agents.rumble.altTarget, 'track-sfx');
}

// 9. Live parallel code_live_preview
{
  const res = deriveRealAgentActivity({
    busy: true,
    liveCodePreview: { liveRevision: 42, codingScenes: [1, 3], totalScenes: 6, code: '...' },
    streamSteps: [{ id: 's5', stage: 'code', status: 'active', detail: 'Đang tạo hoạt họa...' }],
  });
  assert.deepEqual(visibleIds(res), ['doodle', 'blip']);
  assert.equal(res.agents.blip.target, 'scene:1');
  assert.equal(res.agents.blip.altTarget, 'track-motion');
  assert.equal(res.agents.blip.action, 'code Cảnh 02/06');
  assert.equal(res.agents.doodle.target, 'scene:3');
  assert.equal(res.agents.doodle.action, 'dựng hình Cảnh 04/06');
}

// 10. Live repair + validate/critic with critiqueProblems
{
  const repRes = deriveRealAgentActivity({
    busy: true,
    streamSteps: [{ id: 's6', stage: 'repair', status: 'active', detail: 'Đang sửa song song 1 cảnh lỗi (Cảnh 3)…' }],
  });
  assert.deepEqual(visibleIds(repRes), ['blip', 'footnote']);
  assert.equal(repRes.agents.blip.target, 'scene:2');
  assert.equal(repRes.agents.footnote.target, 'preview');

  const qaRes = deriveRealAgentActivity({
    busy: true,
    critiqueProblems: [{ scene: 4, msg: 'contrast' }],
    streamSteps: [{ id: 's7', stage: 'critic', status: 'active', detail: 'Đang kiểm tra thị giác…' }],
  });
  assert.deepEqual(visibleIds(qaRes), ['footnote']);
  assert.equal(qaRes.agents.footnote.target, 'preview');
  assert.equal(qaRes.agents.footnote.altTarget, 'scene:3');
}

// 11. Live render with percentage & BPM mixing
{
  const res = deriveRealAgentActivity({
    busy: true,
    bpm: 124,
    renderPct: 0.64,
    renderTxt: '64% · còn ~12s',
    streamSteps: [{ id: 's8', stage: 'render', status: 'active', detail: '64%' }],
  });
  assert.deepEqual(visibleIds(res), ['blip', 'rumble']);
  assert.equal(res.agents.blip.target, 'transport');
  assert.equal(res.agents.blip.altTarget, 'preview');
  assert.equal(res.agents.blip.action, 'xuất MP4 64%');
  assert.equal(res.agents.rumble.target, 'track-music');
  assert.equal(res.agents.rumble.action, 'trộn âm 124 BPM');
}

// 12. Live audio uploads + background review
{
  const voUp = deriveRealAgentActivity({ customVoUploading: true, customVoUploadPct: 55 });
  assert.equal(voUp.isLive, true);
  assert.deepEqual(visibleIds(voUp), ['rumble']);
  assert.equal(voUp.agents.rumble.target, 'track-titles');
  assert.equal(voUp.agents.rumble.action, 'phân tích VO 55%');

  const bgmUp = deriveRealAgentActivity({ bgmUploading: true, bgmUploadPct: 40 });
  assert.equal(bgmUp.isLive, true);
  assert.deepEqual(visibleIds(bgmUp), ['rumble']);
  assert.equal(bgmUp.agents.rumble.target, 'track-music');
  assert.equal(bgmUp.agents.rumble.action, 'phân tích nhạc 40%');

  const bgRev = deriveRealAgentActivity({ bgReviewRunning: true });
  assert.equal(bgRev.isLive, true);
  assert.deepEqual(visibleIds(bgRev), ['footnote']);
  assert.equal(bgRev.agents.footnote.target, 'preview');
  assert.equal(bgRev.agents.footnote.action, 'duyệt chất lượng hình');
}

// 13. Live + focus filter dims non-focused live cursor
{
  const res = deriveRealAgentActivity({
    busy: true,
    focusedAgent: 'doodle',
    liveCodePreview: { liveRevision: 9, codingScenes: [0, 2], totalScenes: 4 },
    streamSteps: [{ id: 's9', stage: 'code', status: 'active', detail: 'Dựng cảnh' }],
  });
  assert.deepEqual(visibleIds(res), ['doodle', 'blip']);
  assert.equal(res.agents.doodle.dimmed, false);
  assert.equal(res.agents.blip.dimmed, true);
}

console.log('selftest-agent-cursors: OK');
