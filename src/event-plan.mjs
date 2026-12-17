import { emphasisEventsFromTimeline } from './emphasis.mjs';

const r4 = n => +n.toFixed(4);
const foldText = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const normTok = s => foldText(s).replace(/[^a-z0-9]+/g, '');
const tokenizePhrase = s => String(s || '').trim().split(/\s+/).map(normTok).filter(Boolean);

function resolvePhraseInVoice(voice, phrase, edge = 'start') {
  const tokens = tokenizePhrase(phrase);
  if (!tokens.length) return null;
  const syl = Array.isArray(voice.syl) ? voice.syl : [];
  if (syl.length) {
    const sylTokens = syl.map(w => normTok(w.w ?? w.word ?? w.text ?? ''));
    for (let i = 0; i <= sylTokens.length - tokens.length; i++) {
      let ok = true;
      for (let j = 0; j < tokens.length; j++) {
        if (sylTokens[i + j] !== tokens[j]) { ok = false; break; }
      }
      if (ok) {
        const hit = edge === 'end' ? syl[i + tokens.length - 1] : syl[i];
        const rawSec = Number(edge === 'end' ? hit.t1 : hit.t0);
        if (Number.isFinite(rawSec)) {
          return {
            rel: Math.max(0, Math.min(voice.d, rawSec)),
            source: hit.approx || voice.sylSrc !== 'deepgram' ? 'interpolated-phrase' : 'aligned-phrase',
          };
        }
      }
    }
  }
  const cleanRaw = foldText(voice.x || voice.say || '').replace(/\s+/g, ' ').trim();
  const cleanPhrase = foldText(phrase).replace(/\s+/g, ' ').trim();
  const rawWordsFold = tokenizePhrase(cleanRaw).join(' ');
  const phraseFold = tokens.join(' ');
  let frac = edge === 'end' ? 0.85 : 0.35;
  const idxRaw = cleanPhrase ? cleanRaw.indexOf(cleanPhrase) : -1;
  if (idxRaw >= 0) {
    frac = edge === 'end'
      ? (idxRaw + cleanPhrase.length) / Math.max(1, cleanRaw.length)
      : idxRaw / Math.max(1, cleanRaw.length);
  } else if (phraseFold && rawWordsFold) {
    const idxTok = rawWordsFold.indexOf(phraseFold);
    if (idxTok >= 0) {
      frac = edge === 'end'
        ? (idxTok + phraseFold.length) / Math.max(1, rawWordsFold.length)
        : idxTok / Math.max(1, rawWordsFold.length);
    }
  }
  return {
    rel: Math.max(0, Math.min(voice.d, frac * voice.d)),
    source: 'interpolated-phrase',
  };
}

export function reviewStoryboardStructure(sb) {
  if (sb.creative?.planningVersion !== 4) return [];
  const errors = [], fields = ['focalEntity', 'meaningBefore', 'meaningAfter', 'visibleEvent', 'cameraPurpose', 'composition', 'acceptanceFrame'];
  sb.scenes.forEach((s, i) => {
    const shots = s.shots?.length ? s.shots : [s.render_plan || {}];
    for (const shot of shots) if (fields.some(key => typeof shot[key] !== 'string' || !shot[key].trim()))
      errors.push(`Cảnh ${i + 1}: shots hoặc render_plan cần đủ ${fields.join(', ')} trước khi tạo voice`);
    if (s.shots?.length) {
      let end = 0; const seen = new Set();
      for (const shot of s.shots) {
        if (seen.has(shot.id) || !Number.isFinite(shot.from) || !Number.isFinite(shot.to) || Math.abs(shot.from - end) > .001 || shot.to <= shot.from || shot.to > 1)
          errors.push(`Cảnh ${i + 1}: shots cần id duy nhất và from/to liên tục trong 0..1`);
        seen.add(shot.id); end = shot.to;
      }
      if (Math.abs(end - 1) > .001) errors.push(`Cảnh ${i + 1}: shots chưa bao phủ hết cảnh`);
    }
  });
  return errors;
}

/** Resolve one shared clock after WAV/STT measurements, retaining declared versus measured anchors. */
export function buildEventPlan(sb, tl) {
  const events = [], shots = [], errors = [], seen = new Set();
  for (let i = 0; i < sb.scenes.length; i++) {
    const scene = sb.scenes[i], timed = tl.scenes[i];
    const sceneEnd = timed.start + timed.dur;
    const eventIds = new Set();
    const sceneEvents = [];
    for (const event of scene.events || []) {
      const prefix = `s${i + 1}-`;
      const rawEventId = String(event.id || '').trim();
      const id = rawEventId.startsWith(prefix) ? rawEventId : `${prefix}${rawEventId}`;
      if (seen.has(id)) { errors.push(`Trùng eventId ${id}`); continue; }
      seen.add(id); eventIds.add(id);
      const a = event.anchor || {};
      let t, timingSource = 'scene-progress', preRoll = 0;
      let matchedVoice = null;
      if (a.utteranceId) {
        const voice = (tl.vo || []).find(v => v.utteranceId === a.utteranceId);
        if (!voice) { errors.push(`${id}: thiếu utterance ${a.utteranceId}`); continue; }
        matchedVoice = voice;
        if (a.unit != null) {
          const unit = voice.syl?.[a.unit];
          if (!unit) { errors.push(`${id}: thiếu đơn vị lời ${a.unit}`); continue; }
          t = voice.t + (a.edge === 'end' ? unit.t1 : unit.t0) + (a.offset || 0);
          timingSource = unit.approx || voice.sylSrc !== 'deepgram' ? 'interpolated-unit' : 'aligned-unit';
        } else if (typeof a.phrase === 'string' && a.phrase.trim()) {
          const resolved = resolvePhraseInVoice(voice, a.phrase, a.edge);
          const rawT = voice.t + (resolved ? resolved.rel : (a.edge === 'end' ? voice.d * 0.85 : voice.d * 0.35));
          if (a.offset == null) {
            const lead = Math.min(0.12, Math.max(0, rawT - timed.start));
            preRoll = r4(lead);
            t = rawT - lead;
          } else {
            t = rawT + (a.offset || 0);
          }
          timingSource = resolved ? resolved.source : 'interpolated-phrase';
        } else if (Number.isFinite(a.frac)) {
          const frac = Math.max(0, Math.min(1, Number(a.frac)));
          t = voice.t + frac * voice.d + (a.offset || 0);
          timingSource = 'measured-utterance-frac';
        } else {
          t = voice.t + (a.edge === 'end' ? voice.d : 0) + (a.offset || 0);
          timingSource = 'measured-utterance';
        }
        const isBlindAnchor = a.unit == null && !(typeof a.phrase === 'string' && a.phrase.trim()) && !Number.isFinite(a.frac);
        if (isBlindAnchor) {
          const sameUtt = sceneEvents
            .filter(ev => ev.anchor?.utteranceId === a.utteranceId)
            .sort((x, y) => x.t - y.t);
          for (const ev of sameUtt) {
            if (Math.abs(t - ev.t) < 0.18) {
              const shifted = ev.t + 0.30;
              if (shifted <= sceneEnd - 0.35) t = shifted;
            }
          }
        }
      } else if (Number.isFinite(a.progress) && a.progress >= 0 && a.progress <= 1) t = timed.start + a.progress * timed.dur;
      if (!Number.isFinite(t) || t < timed.start - .001 || t > sceneEnd + .001) {
        errors.push(`${id}: thời điểm nằm ngoài scene sau TTS`); continue;
      }
      // Systemic completion guard: when an edge:'end' climax event (without explicit positive offset)
      // lands <0.90s before the scene cut, pre-roll into the back half of that utterance so animation
      // finishes and holds visibly before transitioning to the next scene.
      const remaining = sceneEnd - t;
      if (a.utteranceId && a.edge === 'end' && a.unit == null && !(typeof a.phrase === 'string' && a.phrase.trim()) && !Number.isFinite(a.frac) && !(a.offset > 0) && matchedVoice && matchedVoice.d >= 1.1 && remaining < 0.90) {
        const desiredLead = Math.min(0.75, Math.max(0, 0.90 - remaining), matchedVoice.d * 0.42);
        let shifted = Math.max(timed.start, t - desiredLead);
        const prevT = sceneEvents.length ? Math.max(...sceneEvents.map(ev => ev.t)) : null;
        if (prevT != null) shifted = Math.max(shifted, Math.min(sceneEnd - 0.15, prevT + 0.12));
        if (shifted < t - 0.02) {
          preRoll = r4(t - shifted);
          t = shifted;
          timingSource = 'measured-utterance-preroll';
        }
      }
      if (!event.action) errors.push(`${id}: thiếu hành động nhìn thấy/nghe thấy`);
      const evObj = {
        id, scene: i, action: event.action, t: r4(t), local: r4(t - timed.start),
        remaining: r4(Math.max(0, sceneEnd - t)),
        ...(preRoll > 0 ? { preRoll } : {}),
        timingSource, anchor: a,
      };
      events.push(evObj);
      sceneEvents.push(evObj);
    }
    let end = 0;
    const sourceShots = scene.shots?.length ? scene.shots : [{ id: 'main', from: 0, to: 1, ...scene.render_plan }];
    for (const shot of sourceShots) {
      const id = `s${i + 1}-${shot.id}`;
      if (!(Number.isFinite(shot.from) && Number.isFinite(shot.to) && shot.from >= 0 && shot.to <= 1 && shot.to > shot.from)) {
        errors.push(`${id}: shot cần 0 ≤ from < to ≤ 1`); continue;
      }
      if (Math.abs(shot.from - end) > .001) errors.push(`${id}: shot có khoảng trống/chồng nhau`);
      end = shot.to;
      if (sb.creative?.planningVersion === 4 && (!shot.focalEntity || !shot.meaningBefore || !shot.meaningAfter || !shot.visibleEvent || !shot.acceptanceFrame))
        errors.push(`${id}: thiếu chủ thể/ý trước-sau/visibleEvent/acceptanceFrame`);
      const shotStart = timed.start + shot.from * timed.dur;
      const shotEnd = timed.start + shot.to * timed.dur;
      const baseAt = shotStart + (shotEnd - shotStart) * .9;
      let acceptanceAt = baseAt;
      const shotEvs = sceneEvents.filter(ev => ev.t >= shotStart - .001 && ev.t <= shotEnd + .001);
      if (shotEvs.length) {
        const lastEv = shotEvs.reduce((a, b) => (b.t >= a.t ? b : a), shotEvs[0]);
        if (lastEv.t >= baseAt - 0.15) {
          acceptanceAt = Math.min(Math.max(shotStart, shotEnd - 0.05), Math.max(baseAt, lastEv.t + Math.min(0.55, Math.max(0, shotEnd - lastEv.t) * 0.8)));
        }
      }
      shots.push({ ...shot, id, scene: i, start: r4(shotStart), dur: r4((shot.to - shot.from) * timed.dur),
        acceptanceAt: r4(acceptanceAt), eventIds: [...eventIds] });
    }
    if (Math.abs(end - 1) > .001) errors.push(`Cảnh ${i + 1}: shots chưa bao phủ hết cảnh`);
  }
  /* Cú nhấn giọng (ElevenLabs emphasis) là event HỆ THỐNG neo âm tiết đo thật: runtime tự vẽ hình, theme-audio
     tự đặt SFX — storyboard/codegen không phải khai, nên không thể "quên" neo. */
  events.push(...emphasisEventsFromTimeline(tl, seen));
  return { version: 4, events: events.sort((a, b) => a.t - b.t), shots, ok: !errors.length, errors };
}
