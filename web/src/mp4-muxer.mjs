/**
 * Shared WebCodecs Hardware Encoder Probe & Built-in Faststart ISO BMFF (.mp4) Muxer.
 * Reused by both Offline Export (`client-render.mjs`) and Desktop Offscreen Capture (`client-capture.mjs`).
 */

export function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function probeBestVideoEncoderConfig(width, height, fps, bitrate) {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') {
    return null;
  }

  const hwModes = ['prefer-hardware', 'no-preference'];
  const candidates = [
    // H.264 High/Main/Baseline (supported natively in Chrome/Edge)
    { codec: 'avc1.640034', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    { codec: 'avc1.64002A', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    { codec: 'avc1.640028', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    { codec: 'avc1.4d002a', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    { codec: 'avc1.420028', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    { codec: 'avc1.42001f', muxCodec: 'avc1', avc: { format: 'avc' }, shortLabel: 'H.264', codecLabel: 'MP4 (H.264)' },
    // VP9 Profile 0 (supported in Chromium & Electron Desktop App)
    { codec: 'vp09.00.41.08', muxCodec: 'vp09', vp9Level: 41, shortLabel: 'VP9', codecLabel: 'MP4 (VP9)' },
    { codec: 'vp09.00.10.08', muxCodec: 'vp09', vp9Level: 10, shortLabel: 'VP9', codecLabel: 'MP4 (VP9)' },
    // AV1 Main Profile (supported in Chromium & Electron Desktop App)
    { codec: 'av01.0.08M.08', muxCodec: 'av01', shortLabel: 'AV1', codecLabel: 'MP4 (AV1)' },
    { codec: 'av01.0.04M.08', muxCodec: 'av01', shortLabel: 'AV1', codecLabel: 'MP4 (AV1)' },
  ];

  for (const hw of hwModes) {
    for (const c of candidates) {
      const cfg = {
        codec: c.codec,
        width,
        height,
        bitrate,
        framerate: fps,
        bitrateMode: 'variable',
        latencyMode: 'quality',
        hardwareAcceleration: hw,
        ...(c.avc ? { avc: c.avc } : {}),
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res?.supported) {
          return {
            ...c,
            config: cfg,
            hardwareAcceleration: hw,
          };
        }
      } catch {
        // Probe next candidate
      }
    }
  }
  return null;
}

async function normalizeAudioTo48kStereo(decoded, durationSec) {
  const targetRate = 48000;
  const totalSamples = Math.max(1024, Math.ceil(durationSec * targetRate));
  if (decoded.sampleRate === targetRate && decoded.numberOfChannels >= 2) {
    const out = new Float32Array(totalSamples * 2);
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.getChannelData(1);
    const copyLen = Math.min(totalSamples, decoded.length);
    out.set(ch0.subarray(0, copyLen), 0);
    out.set(ch1.subarray(0, copyLen), totalSamples);
    return { planar: out, sampleCount: totalSamples, sampleRate: targetRate };
  }

  const offline = new OfflineAudioContext(2, totalSamples, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  const out = new Float32Array(totalSamples * 2);
  const ch0 = rendered.getChannelData(0);
  const ch1 = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : ch0;
  out.set(ch0.subarray(0, totalSamples), 0);
  out.set(ch1.subarray(0, totalSamples), totalSamples);
  return { planar: out, sampleCount: totalSamples, sampleRate: targetRate };
}

export async function encodeOfflineAudioMp4a(wavBase64, durationSec) {
  if (!wavBase64 || typeof AudioEncoder !== 'function' || typeof AudioData !== 'function') {
    return null;
  }

  const audioConfig = {
    codec: 'mp4a.40.2',
    sampleRate: 48000,
    numberOfChannels: 2,
    bitrate: 192_000,
  };
  let supported = false;
  try {
    const res = await AudioEncoder.isConfigSupported(audioConfig);
    supported = Boolean(res?.supported);
  } catch {
    supported = false;
  }
  if (!supported) return null;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  const decodeCtx = new AudioCtx({ sampleRate: 48000 });
  let decoded;
  try {
    decoded = await decodeCtx.decodeAudioData(base64ToArrayBuffer(wavBase64));
  } finally {
    try { await decodeCtx.close(); } catch { /* ignore */ }
  }

  const { planar, sampleCount, sampleRate } = await normalizeAudioTo48kStereo(decoded, durationSec);
  const frameSize = 1024;
  const neededChunks = Math.ceil(sampleCount / frameSize);
  // Pad to at least 20 chunks so Windows MediaFoundation AAC flush never fails on ultra-short clips
  const feedChunks = Math.max(neededChunks, 20);

  const chunks = [];
  let audioSpecificConfig = null;
  let encoderErr = null;

  const encoder = new AudioEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !audioSpecificConfig) {
        audioSpecificConfig = new Uint8Array(meta.decoderConfig.description);
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({
        data,
        timestampUs: chunk.timestamp,
      });
    },
    error(err) {
      encoderErr = err;
    },
  });

  encoder.configure(audioConfig);

  try {
    const chunkBuf = new Float32Array(frameSize * 2);
    for (let i = 0; i < feedChunks; i++) {
      if (encoderErr) throw encoderErr;
      const startSample = i * frameSize;
      chunkBuf.fill(0);
      if (startSample < sampleCount) {
        const len = Math.min(frameSize, sampleCount - startSample);
        chunkBuf.set(planar.subarray(startSample, startSample + len), 0);
        chunkBuf.set(planar.subarray(sampleCount + startSample, sampleCount + startSample + len), frameSize);
      }
      const timestampUs = Math.round((startSample * 1_000_000) / sampleRate);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frameSize,
        numberOfChannels: 2,
        timestamp: timestampUs,
        data: chunkBuf,
      });
      encoder.encode(ad);
      ad.close();
    }
    await encoder.flush();
  } finally {
    try { encoder.close(); } catch { /* ignore */ }
  }

  if (encoderErr) throw encoderErr;

  const trimmedChunks = chunks.slice(0, neededChunks);
  return {
    samples: trimmedChunks,
    sampleRate,
    channels: 2,
    frameSize,
    audioSpecificConfig: audioSpecificConfig || new Uint8Array([0x11, 0x90]),
  };
}

// ---------------- Lightweight Faststart ISO BMFF (.mp4) Muxer ----------------

const textEncoder = new TextEncoder();

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function u32be(val) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val >>> 0, false);
  return b;
}

function u16be(val) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, val & 0xffff, false);
  return b;
}

function mp4Box(type, ...parts) {
  const typeBytes = textEncoder.encode(type);
  let bodyLen = 0;
  for (const p of parts) bodyLen += p.byteLength;
  const out = new Uint8Array(8 + bodyLen);
  new DataView(out.buffer).setUint32(0, out.byteLength, false);
  out.set(typeBytes, 4);
  let off = 8;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function mp4FullBox(type, version, flags, ...parts) {
  const hdr = new Uint8Array([
    version & 0xff,
    (flags >> 16) & 0xff,
    (flags >> 8) & 0xff,
    flags & 0xff,
  ]);
  return mp4Box(type, hdr, ...parts);
}

function buildEsdsBox(audioSpecificConfig, bitrate = 192_000) {
  const asc = audioSpecificConfig || new Uint8Array([0x11, 0x90]);
  const slConfig = new Uint8Array([0x06, 0x01, 0x02]);
  const decSpecInfo = concatBytes([new Uint8Array([0x05, asc.byteLength]), asc]);

  const dcdBody = concatBytes([
    new Uint8Array([
      0x40, // objectTypeIndication: MPEG-4 Audio
      0x15, // streamType: AudioStream (5 << 2 | 1)
      0x00, 0x18, 0x00, // bufferSizeDB
    ]),
    u32be(bitrate),
    u32be(bitrate),
    decSpecInfo,
  ]);
  const dcd = concatBytes([new Uint8Array([0x04, dcdBody.byteLength]), dcdBody]);

  const esDescBody = concatBytes([
    new Uint8Array([0x00, 0x02, 0x00]), // ES_ID=2, flags=0
    dcd,
    slConfig,
  ]);
  const esDesc = concatBytes([new Uint8Array([0x03, esDescBody.byteLength]), esDescBody]);
  return mp4FullBox('esds', 0, 0, esDesc);
}

function buildCttsEntries(samples) {
  const runs = [];
  for (const s of samples) {
    const off = s.ctsOffset | 0;
    const prev = runs[runs.length - 1];
    if (prev && prev.offset === off) {
      prev.count++;
    } else {
      runs.push({ count: 1, offset: off });
    }
  }
  const buf = new Uint8Array(4 + runs.length * 8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, runs.length, false);
  for (let i = 0; i < runs.length; i++) {
    dv.setUint32(4 + i * 8, runs[i].count, false);
    dv.setInt32(4 + i * 8 + 4, runs[i].offset, false);
  }
  return mp4FullBox('ctts', 1, 0, buf);
}

function buildStcoBox(offsets) {
  const buf = new Uint8Array(4 + offsets.length * 4);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, offsets.length, false);
  for (let i = 0; i < offsets.length; i++) {
    dv.setUint32(4 + i * 4, offsets[i] >>> 0, false);
  }
  return mp4FullBox('stco', 0, 0, buf);
}

function buildStszBox(samples) {
  const buf = new Uint8Array(8 + samples.length * 4);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, 0, false); // variable sample size
  dv.setUint32(4, samples.length, false);
  for (let i = 0; i < samples.length; i++) {
    dv.setUint32(8 + i * 4, samples[i].data.byteLength >>> 0, false);
  }
  return mp4FullBox('stsz', 0, 0, buf);
}

function buildVideoSampleEntry(videoTrack) {
  const { width, height, muxCodec, decoderDescription, vp9Level } = videoTrack;
  const fixed = new Uint8Array(78);
  const dv = new DataView(fixed.buffer);
  dv.setUint16(6, 1, false); // data_reference_index = 1
  dv.setUint16(24, width, false);
  dv.setUint16(26, height, false);
  dv.setUint32(28, 0x00480000, false); // 72 dpi X
  dv.setUint32(32, 0x00480000, false); // 72 dpi Y
  dv.setUint16(40, 1, false); // frame_count = 1
  dv.setUint16(74, 0x0018, false); // depth = 24
  dv.setInt16(76, -1, false); // pre_defined = -1

  let configBox;
  if (muxCodec === 'avc1') {
    const desc = decoderDescription || new Uint8Array(0);
    configBox = mp4Box('avcC', desc);
  } else if (muxCodec === 'vp09') {
    const lvl = vp9Level || 41;
    // vpcC FullBox v1: profile(0), level, (bitDepth=8<<4 | chroma=1<<1 | fullRange=0), colPrim=1, trf=1, mat=1, codecInitLen=0
    configBox = mp4FullBox(
      'vpcC',
      1,
      0,
      new Uint8Array([0x00, lvl & 0xff, 0x82, 0x01, 0x01, 0x01, 0x00, 0x00])
    );
  } else {
    const desc = decoderDescription || new Uint8Array([0x81, 0x08, 0x0c, 0x00]);
    configBox = mp4Box('av1C', desc);
  }

  // Signal Rec.709 / sRGB color characteristics cleanly
  const colrBox = mp4Box(
    'colr',
    textEncoder.encode('nclx'),
    u16be(1), // BT.709 primaries
    u16be(1), // BT.709 transfer
    u16be(1), // BT.709 matrix
    new Uint8Array([0x00]) // limited range flag = 0 (standard studio swing from YUV encoders)
  );

  return mp4Box(muxCodec, fixed, configBox, colrBox);
}

function buildAudioSampleEntry(audioTrack) {
  const { sampleRate, channels, audioSpecificConfig } = audioTrack;
  const fixed = new Uint8Array(28);
  const dv = new DataView(fixed.buffer);
  dv.setUint16(6, 1, false); // data_reference_index = 1
  dv.setUint16(16, channels, false);
  dv.setUint16(18, 16, false); // sampleSize = 16 bits
  dv.setUint32(24, (sampleRate << 16) >>> 0, false); // 16.16 fixed point
  return mp4Box('mp4a', fixed, buildEsdsBox(audioSpecificConfig));
}

function buildMoov({ durationMs, videoTrack, audioTrack, videoOffsets, audioOffsets }) {
  const movieTimescale = 1000;
  const matrix = concatBytes([
    u32be(0x00010000), u32be(0), u32be(0),
    u32be(0), u32be(0x00010000), u32be(0),
    u32be(0), u32be(0), u32be(0x40000000),
  ]);

  const mvhd = mp4FullBox(
    'mvhd',
    0,
    0,
    u32be(0), // creation_time
    u32be(0), // modification_time
    u32be(movieTimescale),
    u32be(durationMs),
    u32be(0x00010000), // rate 1.0
    u16be(0x0100), // volume 1.0
    new Uint8Array(10), // reserved
    matrix,
    new Uint8Array(24), // pre_defined
    u32be(audioTrack ? 3 : 2) // next_track_ID
  );

  const dref = mp4FullBox('dref', 0, 0, u32be(1), mp4FullBox('url ', 0, 1));
  const dinf = mp4Box('dinf', dref);

  // ---- Video Track ----
  const vTkhd = mp4FullBox(
    'tkhd',
    0,
    3, // track_enabled | track_in_movie
    u32be(0),
    u32be(0),
    u32be(1), // track_ID = 1
    u32be(0),
    u32be(durationMs),
    new Uint8Array(8),
    u16be(0), // layer
    u16be(0), // alternate_group
    u16be(0), // volume = 0 (video)
    u16be(0),
    matrix,
    u32be((videoTrack.width << 16) >>> 0),
    u32be((videoTrack.height << 16) >>> 0)
  );

  const vMdhd = mp4FullBox(
    'mdhd',
    0,
    0,
    u32be(0),
    u32be(0),
    u32be(videoTrack.timescale),
    u32be(videoTrack.samples.length * videoTrack.sampleDelta),
    u16be(0x55c4), // 'und'
    u16be(0)
  );

  const vHdlr = mp4FullBox(
    'hdlr',
    0,
    0,
    u32be(0),
    textEncoder.encode('vide'),
    new Uint8Array(12),
    textEncoder.encode('VideoHandler\0')
  );

  const vmhd = mp4FullBox('vmhd', 0, 1, new Uint8Array(8));
  const vStsd = mp4FullBox('stsd', 0, 0, u32be(1), buildVideoSampleEntry(videoTrack));
  const vStts = mp4FullBox(
    'stts',
    0,
    0,
    u32be(1),
    u32be(videoTrack.samples.length),
    u32be(videoTrack.sampleDelta)
  );

  const hasCtsOffset = videoTrack.samples.some((s) => (s.ctsOffset | 0) !== 0);
  const vCtts = hasCtsOffset ? [buildCttsEntries(videoTrack.samples)] : [];

  const syncIndices = [];
  for (let i = 0; i < videoTrack.samples.length; i++) {
    if (videoTrack.samples[i].isKey) syncIndices.push(i + 1);
  }
  const stssBuf = new Uint8Array(4 + syncIndices.length * 4);
  const stssDv = new DataView(stssBuf.buffer);
  stssDv.setUint32(0, syncIndices.length, false);
  for (let i = 0; i < syncIndices.length; i++) stssDv.setUint32(4 + i * 4, syncIndices[i], false);
  const vStss = mp4FullBox('stss', 0, 0, stssBuf);

  const vStsc = mp4FullBox('stsc', 0, 0, u32be(1), u32be(1), u32be(1), u32be(1));
  const vStsz = buildStszBox(videoTrack.samples);
  const vStco = buildStcoBox(videoOffsets);

  const vStbl = mp4Box('stbl', vStsd, vStts, ...vCtts, vStss, vStsc, vStsz, vStco);
  const vMinf = mp4Box('minf', vmhd, dinf, vStbl);
  const vMdia = mp4Box('mdia', vMdhd, vHdlr, vMinf);
  const vTrak = mp4Box('trak', vTkhd, vMdia);

  const tracks = [vTrak];

  // ---- Audio Track (optional) ----
  if (audioTrack && audioTrack.samples.length > 0) {
    const aTkhd = mp4FullBox(
      'tkhd',
      0,
      3,
      u32be(0),
      u32be(0),
      u32be(2), // track_ID = 2
      u32be(0),
      u32be(durationMs),
      new Uint8Array(8),
      u16be(0),
      u16be(1), // alternate_group
      u16be(0x0100), // volume 1.0
      u16be(0),
      matrix,
      u32be(0),
      u32be(0)
    );

    const aMdhd = mp4FullBox(
      'mdhd',
      0,
      0,
      u32be(0),
      u32be(0),
      u32be(audioTrack.sampleRate),
      u32be(audioTrack.samples.length * audioTrack.frameSize),
      u16be(0x55c4),
      u16be(0)
    );

    const aHdlr = mp4FullBox(
      'hdlr',
      0,
      0,
      u32be(0),
      textEncoder.encode('soun'),
      new Uint8Array(12),
      textEncoder.encode('SoundHandler\0')
    );

    const smhd = mp4FullBox('smhd', 0, 0, new Uint8Array(4));
    const aStsd = mp4FullBox('stsd', 0, 0, u32be(1), buildAudioSampleEntry(audioTrack));
    const aStts = mp4FullBox(
      'stts',
      0,
      0,
      u32be(1),
      u32be(audioTrack.samples.length),
      u32be(audioTrack.frameSize)
    );
    const aStsc = mp4FullBox('stsc', 0, 0, u32be(1), u32be(1), u32be(1), u32be(1));
    const aStsz = buildStszBox(audioTrack.samples);
    const aStco = buildStcoBox(audioOffsets);

    const aStbl = mp4Box('stbl', aStsd, aStts, aStsc, aStsz, aStco);
    const aMinf = mp4Box('minf', smhd, dinf, aStbl);
    const aMdia = mp4Box('mdia', aMdhd, aHdlr, aMinf);
    tracks.push(mp4Box('trak', aTkhd, aMdia));
  }

  return mp4Box('moov', mvhd, ...tracks);
}

export function buildMp4({ fps, durationSec, videoTrack, audioTrack = null }) {
  const compatBrand =
    videoTrack.muxCodec === 'avc1'
      ? 'avc1'
      : videoTrack.muxCodec === 'av01'
        ? 'av01'
        : 'mp42';
  const ftyp = mp4Box(
    'ftyp',
    textEncoder.encode('isom'),
    u32be(0x00000200),
    textEncoder.encode('isom'),
    textEncoder.encode('iso2'),
    textEncoder.encode(compatBrand),
    textEncoder.encode('mp41')
  );

  // Interleave video & audio samples in timestamp order inside mdat for smooth playback
  const items = [];
  for (let i = 0; i < videoTrack.samples.length; i++) {
    items.push({ kind: 'v', idx: i, tUs: Math.round((i * 1_000_000) / fps), data: videoTrack.samples[i].data });
  }
  if (audioTrack?.samples?.length) {
    for (let i = 0; i < audioTrack.samples.length; i++) {
      items.push({ kind: 'a', idx: i, tUs: audioTrack.samples[i].timestampUs, data: audioTrack.samples[i].data });
    }
  }
  items.sort((a, b) => (a.tUs - b.tUs) || (a.kind === b.kind ? a.idx - b.idx : a.kind === 'v' ? -1 : 1));

  const relVideoOffsets = new Array(videoTrack.samples.length);
  const relAudioOffsets = new Array(audioTrack?.samples?.length || 0);
  let mdatPayloadLen = 0;
  for (const it of items) {
    if (it.kind === 'v') relVideoOffsets[it.idx] = mdatPayloadLen;
    else relAudioOffsets[it.idx] = mdatPayloadLen;
    mdatPayloadLen += it.data.byteLength;
  }

  const mdatHeader = new Uint8Array(8);
  new DataView(mdatHeader.buffer).setUint32(0, 8 + mdatPayloadLen, false);
  mdatHeader.set(textEncoder.encode('mdat'), 4);

  const durationMs = Math.max(1, Math.round(durationSec * 1000));

  // Pass 1: compute moov size with zeroed offsets so we place moov BEFORE mdat (faststart)
  const dummyMoov = buildMoov({
    durationMs,
    videoTrack,
    audioTrack,
    videoOffsets: relVideoOffsets.map(() => 0),
    audioOffsets: relAudioOffsets.map(() => 0),
  });

  const mdatDataBase = ftyp.byteLength + dummyMoov.byteLength + mdatHeader.byteLength;

  // Pass 2: build final moov with exact file offsets
  const moov = buildMoov({
    durationMs,
    videoTrack,
    audioTrack,
    videoOffsets: relVideoOffsets.map((o) => mdatDataBase + o),
    audioOffsets: relAudioOffsets.map((o) => mdatDataBase + o),
  });

  const blobParts = [ftyp, moov, mdatHeader, ...items.map((it) => it.data)];
  return new Blob(blobParts, { type: 'video/mp4' });
}
