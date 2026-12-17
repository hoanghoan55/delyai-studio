import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { captureDesign } from './shared-design.mjs';
import { pickEngines } from './engines.mjs';
import { getTemplate, validateTemplateInputs } from './templates/catalog.mjs';
import { createBriefIntake } from './brief-intake.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value, options) => fs.writeFileSync(file, JSON.stringify(value, null, 2), options);
const summary = (m, hasPreview = false) => ({ id: m.id, title: m.title || m.brief?.slice(0, 60) || m.id, status: m.status,
  createdAt: m.createdAt || m.created, designVersion: m.sharedDesign?.version || null, hasPreview });

/** Parent projects are separate from video artifacts. Legacy video IDs remain valid URLs. */
export class ProjectCollections {
  constructor(agent, { onCollectionChanged = null } = {}) { this.agent = agent; this.root = path.join(agent.cfg.projectsDir, '.collections'); this.onCollectionChanged = onCollectionChanged; }
  folder(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][\w-]{0,179}$/.test(id)) fail('ID project không hợp lệ');
    return path.join(this.root, id);
  }
  manifest(id) { return path.join(this.folder(id), 'project.json'); }
  _ownerOf(p) {
    if (p?.ownerId) return p.ownerId;
    if (p?.id && fs.existsSync(this.agent.metaPath(p.id))) {
      const m = this.agent.meta(p.id);
      if (m?.ownerId) return m.ownerId;
    }
    for (const d of p?.designs || []) {
      if (d?.sourceVideoId && fs.existsSync(this.agent.metaPath(d.sourceVideoId))) {
        const sm = this.agent.meta(d.sourceVideoId);
        if (sm?.ownerId) return sm.ownerId;
      }
    }
    if (p?.id) {
      const matched = this.agent.list().find(m => (m.collectionId || m.id) === p.id && m.ownerId);
      if (matched?.ownerId) return matched.ownerId;
    }
    return 'local-admin';
  }
  get(id) {
    const file = this.manifest(id);
    if (fs.existsSync(file)) return read(file);
    if (!fs.existsSync(this.agent.metaPath(id))) fail('Không có project', 404);
    const m = this.agent.meta(id);
    if (m.collectionId && m.collectionId !== id) fail('Không có project', 404);
    return { id, name: m.title || m.brief?.slice(0, 80) || id, createdAt: m.createdAt || m.created, designs: [], legacy: true, ...(m.ownerId ? { ownerId: m.ownerId } : {}) };
  }
  persist(project) {
    fs.mkdirSync(this.folder(project.id), { recursive: true });
    const temp = path.join(this.folder(project.id), `.project-${randomUUID()}.tmp`);
    try { write(temp, { ...project, legacy: false }, { flag: 'wx' }); fs.renameSync(temp, this.manifest(project.id)); }
    finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    try { this.onCollectionChanged?.(project.id); } catch {}
  }
  create(name, { ownerId = null } = {}) {
    const title = String(name || '').trim(); if (!title) fail('Cần tên project');
    const p = { id: 'p-' + randomUUID(), name: title.slice(0, 120), createdAt: new Date().toISOString(), designs: [], ...(ownerId ? { ownerId } : {}) };
    this.persist(p); return p;
  }
  rename(id, name) {
    const p = this.get(id), title = String(name || '').trim();
    if (!title) fail('Cần tên project');
    p.name = title.slice(0, 120); this.persist(p); return p;
  }
  list({ ownerId = null } = {}) {
    const groups = new Map();
    if (fs.existsSync(this.root)) for (const id of fs.readdirSync(this.root)) {
      if (fs.existsSync(this.manifest(id))) {
        const p = this.get(id);
        if (ownerId && this._ownerOf(p) !== ownerId) continue;
        groups.set(id, { ...p, videos: [] });
      }
    }
    for (const m of this.agent.list({ ownerId })) {
      if (!m.id) continue;
      const id = m.collectionId || m.id;
      if (!groups.has(id)) groups.set(id, { ...this.get(id), videos: [] });
      groups.get(id).videos.push(summary(m, Boolean(typeof m.id === 'string' && m.id && fs.existsSync(path.join(this.agent.dir(m.id), 'preview.jpg')))));
    }
    return [...groups.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }
  detail(id, { ownerId = null } = {}) {
    const p = this.get(id);
    const resolvedOwner = this._ownerOf(p);
    if (ownerId && !p.legacy && resolvedOwner !== ownerId) fail('Bạn không có quyền truy cập project này', 403);
    const videos = this.agent.list({ ownerId }).filter(m => (m.collectionId || m.id) === id).map(m => summary(m, Boolean(typeof m?.id === 'string' && m.id && fs.existsSync(path.join(this.agent.dir(m.id), 'preview.jpg')))));
    if (ownerId && p.legacy && videos.length === 0) fail('Bạn không có quyền truy cập project này', 403);
    return { ...p, ...(p.ownerId ? {} : (resolvedOwner !== 'local-admin' ? { ownerId: resolvedOwner } : {})), videos };
  }
  design(id, version) {
    const p = this.get(id), n = Number(version);
    if (!Number.isInteger(n) || !p.designs.some(d => d.version === n)) fail('Không có phiên bản thiết kế này', 404);
    return read(path.join(this.folder(id), `design-${n}.json`));
  }
  capture(id, sourceVideoId, { running = false } = {}) {
    if (running) fail('Video đang chạy; hãy lưu thiết kế khi hoàn tất lượt hiện tại', 409);
    if (typeof sourceVideoId !== 'string' || !/^[a-zA-Z0-9][\w-]*$/.test(sourceVideoId)) fail('ID video nguồn không hợp lệ');
    const p = this.get(id), dir = this.agent.dir(sourceVideoId);
    if (!fs.existsSync(this.agent.metaPath(sourceVideoId))) fail('Không có video nguồn', 404);
    const m = this.agent.meta(sourceVideoId);
    if ((m.collectionId || m.id) !== id) fail('Video nguồn không thuộc project này', 403);
    const file = path.join(dir, 'storyboard.json');
    if (!fs.existsSync(file)) fail('Video chưa có thiết kế; hãy tạo kịch bản trước', 409);
    const source = fs.readFileSync(file, 'utf8'), sb = JSON.parse(source);
    if (!sb.font || !sb.palette || !Array.isArray(sb.scenes)) fail('Thiết kế nguồn chưa đầy đủ', 409);
    const version = Math.max(0, ...p.designs.map(d => d.version)) + 1;
    const provider = m.tts?.provider || this.agent.cfg.ttsProvider || 'default';
    const voice = this.agent.cfgFor(sourceVideoId).tts;
    const design = { version, sourceVideoId, createdAt: new Date().toISOString(), sourceHash: createHash('sha256').update(source).digest('hex'),
      visual: captureDesign(sb), defaults: { format: m.format || 'youtube', language: m.language || 'vi', engines: pickEngines(m.engines?.length ? m.engines : sb.scenes.flatMap(s => s.render_plan?.engines || [])),
        tts: { provider, voiceId: m.tts?.voiceId || m.voiceId || voice.voiceId, voiceName: m.tts?.voiceName || voice.voiceName } } };
    fs.mkdirSync(this.folder(id), { recursive: true });
    write(path.join(this.folder(id), `design-${version}.json`), design, { flag: 'wx' });
    p.designs.push({ version, sourceVideoId, createdAt: design.createdAt, font: sb.font, defaults: design.defaults });
    if (!p.ownerId) {
      const resolvedOwner = m.ownerId || this._ownerOf(p);
      if (resolvedOwner && resolvedOwner !== 'local-admin') p.ownerId = resolvedOwner;
    }
    this.persist(p); return design;
  }
  createVideo(id, { brief = '', briefParts = {}, title, duration = 90, designVersion, skipBriefIntake = false, format, language, tts, noTts = false, templateRef, templateInputs = {}, userTemplateId = null, userTemplateMode = null, userTemplateSnapshot = null, brandKitId = null, brandKitSnapshot = null, ownerId = null, autoPilot = false, customBgm = null, captions = undefined, captionStyle = undefined, scriptGenre = '' } = {}) {
    const p = this.get(id);
    const resolvedOwner = this._ownerOf(p);
    if (ownerId && !p.legacy && resolvedOwner !== ownerId) fail('Bạn không có quyền tạo video trong project này', 403);
    if (!p.ownerId && resolvedOwner && resolvedOwner !== 'local-admin') p.ownerId = resolvedOwner;
    const template = templateRef ? getTemplate(templateRef.id, templateRef.version) : null;
    if (templateRef && !template) fail('Không có phiên bản mẫu này', 404);
    const inputCheck = template ? validateTemplateInputs(template, templateInputs) : { ok: true, errors: [] };
    if (!inputCheck.ok) fail(inputCheck.errors.join('; '), 400);
    const cleanInputs = template ? Object.fromEntries(template.inputs.filter(field => typeof templateInputs[field.id] === 'string' && templateInputs[field.id].trim())
      .map(field => [field.id, templateInputs[field.id].trim().slice(0, field.maxLength)])) : null;
    // Resolve everything before Agent.create: an invalid version must not leave a charged/dangling video.
    const version = designVersion === undefined ? p.designs.at(-1)?.version : designVersion;
    const projectDesign = !template && version != null ? this.design(id, version) : null;
    const templateDesign = template ? { version: 0, defaults: p.designs.at(-1)?.defaults || {}, visual: captureDesign({ ...template.design, creative: { direction: template.design.visual_direction, signature: template.description }, scenes: [], motion: template.design.motion }) } : null;
    const userTplDesign = !template && !projectDesign && userTemplateSnapshot?.sharedDesignSnapshot
      ? { version: 0, defaults: { format: format || userTemplateSnapshot.format || 'youtube' }, visual: userTemplateSnapshot.sharedDesignSnapshot }
      : null;
    const design = templateDesign || projectDesign || userTplDesign, defaults = design?.defaults || {};
    this.persist(p);
    const sourceNotes = template ? template.inputs.filter(field => cleanInputs[field.id])
      .map(field => `${field.label}: ${cleanInputs[field.id]}`).join('\n') : '';
    const fullBrief = [String(brief).trim(), sourceNotes].filter(Boolean).join('\n');
    const resolvedTts = noTts ? undefined : (tts ? (tts.provider === defaults.tts?.provider ? { ...defaults.tts, ...tts } : tts) : defaults.tts);
    const videoId = this.agent.create(fullBrief.slice(0, 4000), { title, duration, format: format || defaults.format || 'youtube',
      language: language || defaults.language || 'vi', tts: resolvedTts, noTts: !!noTts,
      ...(customBgm ? { customBgm } : {}),
      ...(typeof captions === 'boolean' ? { captions } : {}),
      ...(captionStyle !== undefined ? { captionStyle } : {}),
      ...(scriptGenre ? { scriptGenre } : {}),
      collectionId: id, sharedDesign: noTts ? null : design, templateSnapshot: template ? { id: template.id, version: template.version, compiler: template.compiler, sceneTypes: template.sceneTypes } : null,
      templateInputs: cleanInputs,
      ...(userTemplateSnapshot ? { userTemplateId, userTemplateMode, userTemplateSnapshot } : {}),
      ...(brandKitSnapshot ? { brandKitId, brandKitSnapshot } : {}),
      enginesAsked: Boolean((skipBriefIntake && design?.defaults?.engines?.length) || userTemplateSnapshot),
      ...(autoPilot || noTts || skipBriefIntake || userTemplateSnapshot ? {} : { briefIntake: createBriefIntake(fullBrief, briefParts) }), ownerId: ownerId || p.ownerId || null, autoPilot: !!autoPilot });
    return videoId;
  }
}
