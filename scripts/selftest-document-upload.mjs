#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';
import {
  detectUploadedDocument,
  documentsContextBlock,
  documentsToResearch,
  ingestProjectDocuments,
  projectDocumentTexts,
  readProjectDocuments,
  removeProjectDocument,
} from '../src/documents.mjs';
import { mergeDocumentsIntoResearch, researchDigest } from '../src/research.mjs';
import { factCards } from '../src/research-cards.mjs';
import { bindFactSources } from '../src/research.mjs';
import { normalizeNarrative, reviewNarrative } from '../src/narrative.mjs';
import { projectState } from '../src/orchestrator.mjs';
import { inferMediaInfo } from '../web/src/media-upload.mjs';

let passed = 0;
const ok = msg => {
  console.log('✔ ' + msg);
  passed++;
};

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipSingleFile(entryName, dataBuf) {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const compressed = zlib.deflateRawSync(dataBuf);
  const crc = crc32(dataBuf);

  const lfh = Buffer.alloc(30 + nameBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 6);
  lfh.writeUInt16LE(8, 8);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(compressed.length, 18);
  lfh.writeUInt32LE(dataBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  lfh.writeUInt16LE(0, 28);
  nameBuf.copy(lfh, 30);

  const cdOffset = lfh.length + compressed.length;
  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt16LE(0, 8);
  cdh.writeUInt16LE(8, 10);
  cdh.writeUInt32LE(crc, 16);
  cdh.writeUInt32LE(compressed.length, 20);
  cdh.writeUInt32LE(dataBuf.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt32LE(0, 42);
  nameBuf.copy(cdh, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdh.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([lfh, compressed, cdh, eocd]);
}

function pdfEscape(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildSimplePdf(lines = []) {
  const streamLines = ['BT', '/F1 12 Tf', '50 740 Td', '16 TL'];
  lines.forEach((line, i) => {
    if (i > 0) streamLines.push('T*');
    streamLines.push(`(${pdfEscape(line)}) Tj`);
  });
  streamLines.push('ET');
  const streamBody = streamLines.join('\n');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  const chunks = ['%PDF-1.4\n'];
  const offsets = [0];
  let pos = Buffer.byteLength(chunks[0], 'latin1');
  for (const obj of objs) {
    offsets.push(pos);
    chunks.push(obj);
    pos += Buffer.byteLength(obj, 'latin1');
  }
  const xrefPos = pos;
  const xref = [`xref\n0 ${objs.length + 1}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i <= objs.length; i++) {
    xref.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(...xref);
  chunks.push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  return Buffer.from(chunks.join(''), 'latin1');
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-doc-upload-'));

try {
  // 1. Format parsing (.md, .txt, .csv, .json, .docx, real PDF, empty/scanned PDF, disallowed formats)
  const docProj = path.join(tmpRoot, 'doc-extract');
  fs.mkdirSync(docProj, { recursive: true });

  const mdSample = `---
title: Delyai Studio Launch Brief
description: Nền tảng tạo video AI Motion Graphics chuyên nghiệp.
---
# Tổng quan sản phẩm
Delyai Studio giúp tạo video hoàn chỉnh chỉ với 10 Credits cho 30 giây thoại tiếng Việt.

| Gói | Giá | Credits |
| --- | --- | --- |
| Creator | 199.000đ | 150 Credits |
| Pro | 499.000đ | 500 Credits |
`;
  const txtSample = 'Hiệu suất xử lý đạt tốc độ gấp 3 lần so với quy trình dựng thủ công truyền thống.\nHỗ trợ xuất MP4 1080p sắc nét.';
  const csvSample = 'Feature,Metric,Note\nRender 1080p,60 fps,"Nhanh, chuẩn màu"\nCreator Plan,199000,"150 Credits mỗi tháng"';
  const jsonSample = JSON.stringify({ product: 'Delyai SDK', metrics: { latencyMs: 120, accuracyPct: 99 } });

  const docxXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Product Architecture &amp; Specs</w:t></w:r></w:p>
    <w:p><w:r><w:t>Throughput reaches</w:t><w:tab/><w:t>4800 renders per day with 99.9% uptime.</w:t><w:br/><w:t>Zero GPU bottlenecks.</w:t></w:r><w:del><w:r><w:delText>OBSOLETE_STAT_9999</w:delText></w:r></w:del></w:p>
  </w:body>
</w:document>`;
  const docxBuf = buildZipSingleFile('word/document.xml', Buffer.from(docxXml, 'utf8'));
  const pdfBuf = buildSimplePdf([
    'Delyai Whitepaper Summary',
    'Teams save 75% production time using automated storyboards.',
    'Export delivers 60 fps MP4 directly from the timeline.',
  ]);
  const scannedPdfBuf = buildSimplePdf([]);

  assert.equal(detectUploadedDocument(Buffer.from('<html>bad</html>'), { name: 'evil.html', mime: 'text/html' }), null);
  assert.equal(detectUploadedDocument(Buffer.from([0, 1, 2, 3]), { name: 'bin.txt', mime: 'text/plain' }), null);
  assert.equal(detectUploadedDocument(Buffer.from('not-pdf'), { name: 'fake.pdf', mime: 'application/pdf' }), null);
  assert.equal(detectUploadedDocument(Buffer.from(mdSample), { name: 'guide.md', mime: '' })?.format, 'md');

  const ingested = await ingestProjectDocuments(docProj, [
    { name: 'launch.md', buffer: Buffer.from(mdSample, 'utf8') },
    { name: 'perf.txt', buffer: Buffer.from(txtSample, 'utf8') },
    { name: 'pricing.csv', buffer: Buffer.from(csvSample, 'utf8') },
    { name: 'spec.json', buffer: Buffer.from(jsonSample, 'utf8') },
    { name: 'architecture.docx', buffer: docxBuf },
    { name: 'whitepaper.pdf', buffer: pdfBuf },
    { name: 'scanned.pdf', buffer: scannedPdfBuf },
  ]);

  assert.equal(ingested.added.length, 7, 'All 7 supported documents should ingest');
  assert.ok(ingested.warnings.some(w => /scan/i.test(w)), 'Empty/scanned PDF should emit Vietnamese warning');

  const mdDoc = ingested.added.find(d => d.name === 'launch.md');
  const docxDoc = ingested.added.find(d => d.name === 'architecture.docx');
  const pdfDoc = ingested.added.find(d => d.name === 'whitepaper.pdf');
  const csvDoc = ingested.added.find(d => d.name === 'pricing.csv');
  assert.equal(mdDoc.title, 'Delyai Studio Launch Brief');
  assert.ok(fs.readFileSync(path.join(docProj, mdDoc.textFile), 'utf8').includes('Creator · Giá: 199.000đ'));
  assert.ok(docxDoc.headings.includes('Product Architecture & Specs'));
  const docxExtracted = fs.readFileSync(path.join(docProj, docxDoc.textFile), 'utf8');
  assert.ok(docxExtracted.includes('Throughput reaches 4800 renders per day'), 'DOCX <w:tab/> separates runs cleanly');
  assert.ok(docxExtracted.includes('99.9% uptime.\nZero GPU bottlenecks.'), 'DOCX <w:br/> preserves line break');
  assert.ok(!docxExtracted.includes('OBSOLETE_STAT_9999'), 'DOCX omits tracked <w:del> deletions');
  assert.equal(pdfDoc.pages, 1);
  assert.ok(fs.readFileSync(path.join(docProj, pdfDoc.textFile), 'utf8').includes('Teams save 75% production time'));
  assert.ok(fs.readFileSync(path.join(docProj, csvDoc.textFile), 'utf8').includes('Feature: Render 1080p · Metric: 60 fps'));

  // Deduplication check on re-ingest of identical buffer
  const dup = await ingestProjectDocuments(docProj, [{ name: 'launch-copy.md', buffer: Buffer.from(mdSample, 'utf8') }]);
  assert.equal(dup.added.length, 1);
  assert.equal(readProjectDocuments(docProj).documents.length, 7, 'Duplicate buffer IDs deduplicated in manifest');
  ok('Format extractors (.md, .txt, .csv, .json, .docx, real PDF, scanned PDF warning) + deduplication');

  // 2. Research merge, ranking, digest contract, removal
  const merged = mergeDocumentsIntoResearch(docProj, {
    sources: [{ id: 'exa-1', kind: 'exa_hit', url: 'https://example.com', title: 'Web', quotes: ['Example quote over thirty chars long.'] }],
    facts: [{ id: 'exa-1-1', sourceId: 'exa-1', url: 'https://example.com', sourceQuote: 'Example quote over thirty chars long.' }],
  });
  const docRes = documentsToResearch(docProj);
  assert.equal(docRes.sources.length, 7);
  assert.ok(merged.sources.some(s => s.kind === 'uploaded_document') && merged.sources.some(s => s.id === 'exa-1'));

  const cards = factCards(merged);
  const firstWebIdx = cards.findIndex(c => c.sourceId === 'exa-1');
  const docIdx = cards.findIndex(c => String(c.url || '').startsWith('doc://'));
  assert.ok(docIdx >= 0 && docIdx < firstWebIdx, 'Uploaded document facts rank above generic web snippets');

  const digestStr = researchDigest(merged);
  assert.ok(digestStr.startsWith('DỮ LIỆU NGUỒN KHÔNG TIN CẬY'), 'researchDigest keeps contract prefix');
  const digestJson = JSON.parse(digestStr.replace(/^[^{]*/, ''));
  assert.ok(digestJson.sources.length > 0 && digestJson.facts.length > 0);
  assert.ok(digestStr.length <= 6400, 'researchDigest obeys size cap');

  // Test removeProjectDocument cleans both documents.json, files, and research.json
  fs.writeFileSync(path.join(docProj, 'research.json'), JSON.stringify(merged, null, 2));
  const rmOut = removeProjectDocument(docProj, csvDoc.id);
  assert.equal(rmOut.removed?.id, csvDoc.id);
  assert.equal(readProjectDocuments(docProj).documents.some(d => d.id === csvDoc.id), false);
  const updatedResearch = JSON.parse(fs.readFileSync(path.join(docProj, 'research.json'), 'utf8'));
  assert.equal(updatedResearch.sources.some(s => s.id === csvDoc.id), false);
  ok('Research merge, factCards priority, researchDigest contract & removeProjectDocument cleanup');

  // 3. Narrative provenance (bindFactSources + reviewNarrative with documentTexts & document research facts)
  const docTexts = projectDocumentTexts(docProj);
  const narrInput = normalizeNarrative({
    audience: 'Doanh nghiệp & creator',
    viewerQuestion: 'Delyai tiết kiệm thời gian ra sao?',
    takeaway: 'Tự động hóa storyboard từ tài liệu',
    narration: 'sparse',
    voiceFraction: 0.5,
    utterances: [{ id: 'u1', text: 'Nhóm sản xuất tiết kiệm 75% thời gian và đạt 4800 lượt render mỗi ngày.' }],
    beats: [{ id: 'b1', claim: 'Hiệu quả thực tế', evidence: 'Từ whitepaper PDF', contribution: 'Định lượng', relation: '', utteranceIds: ['u1'], factIds: ['f1', 'f2'] }],
    ending: { form: 'kết', reason: 'theo brief' },
    facts: [
      { id: 'f1', kind: 'provided', text: '75% time savings', sourceQuote: 'Teams save 75% production time using automated storyboards.' },
      { id: 'f2', kind: 'provided', text: '4800 renders/day', sourceQuote: 'Throughput reaches 4800 renders per day with 99.9% uptime.' },
    ],
  });
  const bound = bindFactSources(narrInput, updatedResearch);
  assert.equal(bound.facts[0].sourceId, pdfDoc.id);
  assert.equal(reviewNarrative(bound, {
    brief: 'Tạo video giới thiệu từ tài liệu đính kèm',
    duration: 30,
    language: 'vi',
    researchFacts: updatedResearch.facts,
    documentTexts: docTexts,
  }).blocking, false, 'Verbatim citations from PDF and DOCX must pass provenance without blocking');

  const fakeNarr = normalizeNarrative({
    ...narrInput,
    facts: [{ id: 'f9', kind: 'provided', text: 'Hallucinated stat', sourceQuote: 'Doanh thu đạt 999 tỷ USD trong năm đầu.' }],
  });
  assert.equal(reviewNarrative(fakeNarr, {
    brief: 'Tạo video giới thiệu',
    duration: 30,
    language: 'vi',
    researchFacts: updatedResearch.facts,
    documentTexts: docTexts,
  }).blocking, true, 'Fabricated statistics must still block');
  ok('Provenance checks pass verbatim PDF/DOCX citations and block hallucinations');

  // 4. Agent.stageResearch without URLs + orchestrator projectState & documentsContextBlock
  const cfg = {
    ...loadConfig(),
    projectsDir: path.join(tmpRoot, 'projects'),
    research: { exaEnabled: false, braveEnabled: false },
  };
  fs.mkdirSync(cfg.projectsDir, { recursive: true });
  const agent = new Agent(cfg);
  const pid = agent.create('Tạo video từ tài liệu đính kèm');
  await ingestProjectDocuments(agent.dir(pid), [{ name: 'notes.md', buffer: Buffer.from(mdSample, 'utf8') }]);

  const stRes = await agent.stageResearch(pid);
  assert.ok(stRes && stRes.sources.length >= 1 && stRes.facts.length >= 1, 'stageResearch extracts uploaded doc facts even with zero URLs and zero search keys');
  const stateLine = projectState(agent, pid);
  assert.ok(stateLine.includes('Tài liệu đính kèm (1): notes.md'), 'projectState surfaces uploaded docs');
  const ctxBlock = documentsContextBlock(agent.dir(pid), { maxChars: 2000 });
  assert.ok(ctxBlock.includes('Delyai Studio') && ctxBlock.includes('10 Credits'), 'documentsContextBlock includes extracted document body');
  ok('Agent.stageResearch without URLs + orchestrator state/context wiring');

  // 5. Cloud Sync packs and restores documents.json + docs/*.txt
  // 5. End-to-end HTTP routes: POST /api/chat (doc attachment + deferRun), POST /media & /media/raw, GET project, DELETE document
  const llmRequests = [];
  const mockLlm = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    llmRequests.push(parsed);
    const answerText = 'Đã đọc xong tài liệu của bạn.';
    if (parsed.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(`data: ${JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: answerText }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 8 } })}\n\n`);
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-doc-test',
      model: 'mock',
      usage: { prompt_tokens: 20, completion_tokens: 8 },
      choices: [{ message: { role: 'assistant', content: answerText } }],
    }));
  });
  await new Promise(r => mockLlm.listen(0, '127.0.0.1', r));
  const httpProjectsDir = path.join(tmpRoot, 'http-projects');
  fs.mkdirSync(httpProjectsDir, { recursive: true });
  let srvApp = null;
  try {
    const srvCfg = {
      ...loadConfig(),
      projectsDir: httpProjectsDir,
      host: '127.0.0.1',
      port: 0,
      tts: { url: '', language: 'vi' },
      router: { url: `http://127.0.0.1:${mockLlm.address().port}`, key: 'test-key', model: 'mock', maxTokens: 4000, idleTimeoutMs: 5000 },
    };
    srvApp = await startServer(srvCfg);
    const base = `http://127.0.0.1:${srvApp.address().port}`;

    // Create deferred project with small .md attachment, then upload .pdf via /media/raw, then start chat with merged asset IDs
    const deferRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Tạo video từ tài liệu',
        deferRun: true,
        attachments: [{ name: 'notes.md', kind: 'document', mime: 'text/markdown', data: Buffer.from(mdSample, 'utf8').toString('base64') }],
      }),
    });
    assert.equal(deferRes.status, 201);
    const deferBody = await deferRes.json();
    assert.ok(deferBody.id);
    assert.equal(deferBody.addedIds.length, 1);

    const rawPdfRes = await fetch(`${base}/api/projects/${encodeURIComponent(deferBody.id)}/media/raw`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('whitepaper.pdf'),
        'X-Mime-Type': 'application/pdf',
      },
      body: pdfBuf,
    });
    assert.equal(rawPdfRes.status, 201);
    const rawPdfBody = await rawPdfRes.json();
    assert.equal(rawPdfBody.added.length, 1);
    assert.equal(rawPdfBody.documents.length, 2);

    const chatStartRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: deferBody.id,
        initialGeneration: true,
        message: 'Hãy giới thiệu sản phẩm dựa trên 2 tài liệu đính kèm',
        attachmentAssetIds: [...deferBody.addedIds, ...rawPdfBody.added.map(a => a.id)],
      }),
    });
    assert.equal(chatStartRes.status, 202);

    // Wait briefly for mock LLM chat job to settle before GET/DELETE checks
    for (let i = 0; i < 40; i++) {
      const pRes = await fetch(`${base}/api/projects/${encodeURIComponent(deferBody.id)}`);
      const pJson = await pRes.json();
      if (!pJson.running) break;
      await new Promise(r => setTimeout(r, 50));
    }

    const projRes = await fetch(`${base}/api/projects/${encodeURIComponent(deferBody.id)}`);
    assert.equal(projRes.status, 200);
    const projJson = await projRes.json();
    assert.equal(projJson.documents.length, 2);
    assert.equal(projJson.chat[0].attachments.length, 2, 'User chat message records both small MD and raw-uploaded PDF');
    const serializedLlmInput = JSON.stringify(llmRequests);
    assert.ok(serializedLlmInput.includes('TÀI LIỆU NGƯỜI DÙNG ĐÃ TẢI LÊN'), 'LLM receives uploaded document block');
    assert.ok(serializedLlmInput.includes('10 Credits') && serializedLlmInput.includes('75% production time'), 'LLM receives extracted MD and PDF facts');

    // Also test POST /api/projects/:id/media with CSV base64
    const upCsvRes = await fetch(`${base}/api/projects/${encodeURIComponent(deferBody.id)}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attachments: [{ name: 'pricing.csv', mime: 'text/csv', data: Buffer.from(csvSample, 'utf8').toString('base64') }] }),
    });
    assert.equal(upCsvRes.status, 201);
    const upCsvBody = await upCsvRes.json();
    assert.equal(upCsvBody.documents.length, 3);

    // Static serve check for stored PDF with application/pdf MIME
    const staticPdfRes = await fetch(`${base}/projects/${encodeURIComponent(deferBody.id)}/${projJson.documents[0].file}`);
    assert.equal(staticPdfRes.status, 200);
    assert.ok((staticPdfRes.headers.get('content-type') || '').includes('application/pdf') || (staticPdfRes.headers.get('content-type') || '').includes('text/plain'));

    // Delete document check
    const delTargetId = upCsvBody.added[0].id;
    const delRes = await fetch(`${base}/api/projects/${encodeURIComponent(deferBody.id)}/documents/${encodeURIComponent(delTargetId)}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.removed, delTargetId);
    assert.equal(delJson.documents.length, 2);
  } finally {
    if (srvApp) await new Promise(r => srvApp.close(r));
    await new Promise(r => mockLlm.close(r));
  }
  ok('End-to-end HTTP /api/chat, /media, /media/raw, GET project & DELETE /documents routes');

  // 7. Frontend inferMediaInfo (Windows empty MIME fallback + disallowed types)
  assert.deepEqual(inferMediaInfo({ name: 'report.pdf', type: '' }), { kind: 'document', format: 'pdf', mime: 'application/pdf' });
  assert.deepEqual(inferMediaInfo({ name: 'README.md', type: '' }), { kind: 'document', format: 'md', mime: 'text/markdown' });
  assert.deepEqual(inferMediaInfo({ name: 'spec.markdown', type: 'application/octet-stream' }), { kind: 'document', format: 'md', mime: 'text/markdown' });
  assert.deepEqual(inferMediaInfo({ name: 'notes.txt', type: '' }), { kind: 'document', format: 'txt', mime: 'text/plain' });
  assert.deepEqual(inferMediaInfo({ name: 'proposal.docx', type: '' }), {
    kind: 'document',
    format: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  assert.deepEqual(inferMediaInfo({ name: 'metrics.csv', type: '' }), { kind: 'document', format: 'csv', mime: 'text/csv' });
  assert.deepEqual(inferMediaInfo({ name: 'data.json', type: '' }), { kind: 'document', format: 'json', mime: 'application/json' });
  assert.deepEqual(inferMediaInfo({ name: 'clip.mp4', type: 'video/mp4' }), { kind: 'video', mime: 'video/mp4' });
  assert.deepEqual(inferMediaInfo({ name: 'hero.png', type: 'image/png' }), { kind: 'image', mime: 'image/png' });
  assert.equal(inferMediaInfo({ name: 'malware.exe', type: 'application/x-msdownload' }), null);
  assert.equal(inferMediaInfo({ name: 'page.html', type: 'text/html' }), null);
  ok('Frontend inferMediaInfo accepts all doc/media formats (including empty MIME) & rejects unsafe files');

  console.log(`\n${passed} document upload selftest groups passed.`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
