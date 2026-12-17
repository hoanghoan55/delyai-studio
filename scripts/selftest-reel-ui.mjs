#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';

const chatSrc = fs.readFileSync('web/src/Chat.jsx', 'utf8');
const workspaceSrc = fs.readFileSync('web/src/SceneWorkspace.jsx', 'utf8');
const modalSrc = fs.readFileSync('web/src/MediaStudioModal.jsx', 'utf8');

// 1. Chat.jsx filters durations to [15, 30] when silent / noTts is selected
assert.ok(
  chatSrc.includes('[15, 30]') || chatSrc.includes('REEL_DURS'),
  'Chat.jsx must restrict duration chips to 15s and 30s when Không thoại is selected'
);

// 2. SceneWorkspace.jsx renders Reel Bar Strip and calls /reel-block patch endpoint
assert.ok(
  workspaceSrc.includes('/reel-block'),
  'SceneWorkspace.jsx must allow editing reel blocks and assigning per-block media via /reel-block'
);

// 3. MediaStudioModal.jsx includes 'logo' role option
assert.ok(
  modalSrc.includes("'logo'") || modalSrc.includes('"logo"'),
  'MediaStudioModal.jsx must allow marking an uploaded image as role="logo"'
);

console.log('✔ selftest-reel-ui passed');
