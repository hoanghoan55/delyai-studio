import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const speechWavHash = bytes => createHash('sha256').update(bytes).digest('hex');
export function speechReuseKey({ rawKey, text, voiceIdentity, tempo = 1, processingVersion = 1 } = {}) {
  return createHash('sha256').update(JSON.stringify({ rawKey, text, voiceIdentity, tempo, processingVersion })).digest('hex');
}
export function canReuseSpeech({ record, expectedKey, wavBytes } = {}) {
  if (!record || record.key !== expectedKey || !Buffer.isBuffer(wavBytes) || wavBytes.length < 44) return false;
  if (!Number.isFinite(+record.duration) || +record.duration <= 0 || !Number.isFinite(+record.gainDb)) return false;
  return typeof record.wavHash === 'string' && /^[a-f0-9]{64}$/i.test(record.wavHash) && speechWavHash(wavBytes) === record.wavHash;
}
export function readSpeechManifest(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value?.version === 1 && value.records && typeof value.records === 'object' && !Array.isArray(value.records)
      ? { version: 1, records: value.records } : { version: 1, records: {} };
  } catch { return { version: 1, records: {} }; }
}
export function writeSpeechManifest(file, manifest) {
  const value = { version: 1, records: manifest?.records && typeof manifest.records === 'object' && !Array.isArray(manifest.records) ? manifest.records : {} };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  try { fs.renameSync(temp, file); } catch (error) { try { fs.rmSync(temp, { force: true }); } catch {} throw error; }
  return value;
}
