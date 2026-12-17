import React from 'react';

export const AGENT_TEAM = [
  { id: 'sunny', name: 'DelyDir', role: 'Đạo diễn', color: '#b8a6f5', bg: 'rgba(184, 166, 245, 0.14)', shape: 'hex' },
  { id: 'rumble', name: 'DelySound', role: 'Âm thanh', color: '#e6c687', bg: 'rgba(230, 198, 135, 0.14)', shape: 'pent' },
  { id: 'doodle', name: 'DelyArt', role: 'Hình ảnh', color: '#8ecae6', bg: 'rgba(142, 202, 230, 0.14)', shape: 'tri' },
  { id: 'blip', name: 'DelyCode', role: 'Hoạt họa', color: '#e0919c', bg: 'rgba(224, 145, 156, 0.14)', shape: 'circle' },
  { id: 'footnote', name: 'DelyQA', role: 'Kiểm chuẩn', color: '#86d6b0', bg: 'rgba(134, 214, 176, 0.14)', shape: 'squircle' },
];

export function AgentMascot({ id = 'sunny', size = 24, className = '' }) {
  const agent = AGENT_TEAM.find(a => a.id === id) || AGENT_TEAM[0];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`agent-mascot-svg ${className}`.trim()}
    >
      {agent.shape === 'pent' ? (
        <>
          <path d="M16 3L29 12.2L24.2 28H7.8L3 12.2L16 3Z" fill={agent.color} />
          <circle cx="12.5" cy="16" r="1.8" fill="#09090b" />
          <circle cx="19.5" cy="16" r="1.8" fill="#09090b" />
        </>
      ) : agent.shape === 'circle' ? (
        <>
          <circle cx="16" cy="16" r="13.5" fill={agent.color} />
          <rect x="17.5" y="9.5" width="2.6" height="5.2" rx="1.3" fill="#FFFFFF" />
          <rect x="21.5" y="10.5" width="2.6" height="4.8" rx="1.3" fill="#FFFFFF" />
        </>
      ) : agent.shape === 'hex' ? (
        <>
          <path d="M16 2.5L28 9.2V22.8L16 29.5L4 22.8V9.2L16 2.5Z" fill={agent.color} />
          <rect x="12.2" y="12" width="2.6" height="6.2" rx="1.3" fill="#FFFFFF" transform="rotate(-8 12.2 12)" />
          <rect x="17.2" y="11.5" width="2.6" height="6.2" rx="1.3" fill="#FFFFFF" transform="rotate(-8 17.2 11.5)" />
        </>
      ) : agent.shape === 'tri' ? (
        <>
          <path d="M14.2 4.2C15 2.8 17 2.8 17.8 4.2L29.1 24.4C29.9 25.8 28.9 27.6 27.3 27.6H4.7C3.1 27.6 2.1 25.8 2.9 24.4L14.2 4.2Z" fill={agent.color} />
          <rect x="13" y="15" width="2.3" height="5.2" rx="1.15" fill="#FFFFFF" transform="rotate(6 13 15)" />
          <rect x="17" y="15.2" width="2.3" height="5.2" rx="1.15" fill="#FFFFFF" transform="rotate(6 17 15.2)" />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="26" height="26" rx="9" fill={agent.color} />
          <circle cx="13" cy="14" r="2.1" fill="#FFFFFF" />
          <circle cx="18.5" cy="13" r="1.8" fill="#FFFFFF" />
        </>
      )}
    </svg>
  );
}

export function pickAgentForText(text = '', kind = '') {
  const s = String(text || '').toLowerCase();
  if (kind === 'error' || /kiểm tra|lỗi|qa|chất lượng|đạt chuẩn|review|validate/i.test(s)) return AGENT_TEAM[4];
  if (/giọng|âm thanh|nhạc|sfx|bpm|vieneu|lồng tiếng|audio|voice|lufs/i.test(s)) return AGENT_TEAM[1];
  if (/bố cục|cảnh|tư liệu|ảnh|video|khung|layout|asset|screen/i.test(s)) return AGENT_TEAM[2];
  if (/hoạt họa|chuyển động|render|mp4|code|canvas|camera|zoom|hiệu ứng|motion/i.test(s)) return AGENT_TEAM[3];
  return AGENT_TEAM[0];
}

export function pickAgentForStageIdx(stageIdx = 0) {
  if (stageIdx === 1) return AGENT_TEAM[1];
  if (stageIdx === 2) return AGENT_TEAM[3];
  if (stageIdx === 3) return AGENT_TEAM[4];
  return AGENT_TEAM[0];
}
