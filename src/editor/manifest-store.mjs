import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { validateSceneManifest } from '../scene-manifest.mjs';
import { compileSceneManifest } from '../scene-compiler.mjs';
import { updateManualProtections } from './manual-protection.mjs';
import { editorAssets, verifyEditorAsset, ingestEditorImage } from './assets.mjs';
import { editBudget, estimateEdit, budgetView, EDIT_OUTPUT_MAX } from '../edit-budget.mjs';
import { proposalMessages, parseProposal, proposalId } from './ai-proposals.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const editorDir = dir => path.join(dir, '.studio-editor');
const stateFile = dir => path.join(editorDir(dir), 'state.json');
const journalFile = dir => path.join(editorDir(dir), 'transaction.json');
const manifestFile = dir => path.join(dir, 'scene-manifest.json');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temp, text, { flag: 'wx' }); fs.renameSync(temp, file); }
  finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function readOptional(file) { return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; }
function filesFor(meta) { return ['scene-manifest.json', 'editor-audio.json', 'project.js', 'body.js', 'meta.json', 'preview.jpg', '.studio-editor/state.json', `history/project.v${meta.versions || 0}.js`]; }
function captureFiles(dir, meta) { return Object.fromEntries(filesFor(meta).map(name => [name, readOptional(path.join(dir, name))])); }
function restoreFiles(dir, files) {
  for (const [name, value] of Object.entries(files || {})) {
    const file = path.join(dir, name);
    if (value == null) { if (fs.existsSync(file)) fs.unlinkSync(file); }
    else atomicWrite(file, value);
  }
}
function manifestContext(agent, id, manifest) {
  const dir = agent.dir(id), sb = json(path.join(dir, 'storyboard.json')), timeline = json(path.join(dir, 'timeline.json'));
  const externalAssets = sb.visualAssets || [], manifestAssets = Array.isArray(manifest.assets) ? manifest.assets : [];
  const allAssets = [...externalAssets, ...manifestAssets];
  if (manifestAssets.some(asset => !verifyEditorAsset(dir, asset))) throw Object.assign(new Error('Asset trong manifest thiếu, đổi hash hoặc nằm ngoài project.'), { status: 422, code: 'INVALID_ASSET' });
  const checked = validateSceneManifest(manifest, { storyboard: sb, timeline, assets: allAssets, capabilities: ['canvas2d', 'image'] });
  const headerPath = path.join(dir, 'header.js');
  if (!fs.existsSync(headerPath)) throw Object.assign(new Error('Video manifest thiếu runtime header; chỉ đọc được.'), { status: 422, code: 'UNSUPPORTED_ENGINE' });
  /* _writeProject adds the stable header itself. Compile only the data-driven body here to avoid
     duplicating header declarations in project.js. */
  const compiled = checked.ok ? compileSceneManifest(manifest, { runtimeCapabilities: ['canvas2d', 'image'], assets: manifestAssets }) : null;
  return { dir, sb, timeline, checked, compiled };
}
function supportedElement(element) {
  return element?.type === 'image' ? element.engine === 'image' && typeof element.props?.assetId === 'string'
    : (element?.engine === 'canvas2d' || element?.engine == null)
      ? (element.type === 'text' || element.type === 'shape' && ['rect', 'circle'].includes(element.props?.shape)) : false;
}
function editableFields(element) {
  if (element.type === 'text') return ['text', 'color', 'font', 'size', 'weight', 'align'];
  if (element.type === 'shape') return ['color'];
  if (element.type === 'image') return ['image'];
  return [];
}
function snapshot(agent, id) {
  const dir = agent.dir(id), meta = agent.meta(id), manifestPath = manifestFile(dir);
  const manifest = fs.existsSync(manifestPath) ? json(manifestPath) : null;
  const state = fs.existsSync(stateFile(dir)) ? json(stateFile(dir)) : null;
  const stateRevision = Number.isSafeInteger(state?.revision) ? state.revision : 0;
  const supported = !!(meta.sceneManifestV1 && manifest);
  let checked = { ok: false, issues: [] }, compiled = null, ctx = null;
  if (supported) {
    try { ctx = manifestContext(agent, id, manifest); checked = ctx.checked; compiled = ctx.compiled; }
    catch (error) { checked = { ok: false, issues: [{ code: 'compile_failed', message: error.message }] }; }
  }
  const manifestElements = manifest?.scenes?.flatMap(scene => scene.elements || []) || [];
  const allSupported = supported && checked.ok && !!compiled && manifestElements.length > 0 && manifestElements.every(supportedElement);
  const hasText = allSupported && manifestElements.some(element => element.type === 'text');
  const hasColor = allSupported && manifestElements.some(element => element.type === 'text' || element.type === 'shape');
  const audioPlan = ctx?.timeline?.audioPlan;
  const audioBuses = { music: !!audioPlan?.sections?.length, sfx: !!audioPlan?.events?.length, vo: !!ctx?.timeline?.vo?.length };
  const elements = (manifest?.scenes || []).map(scene => ({
    id: scene.id, start: scene.start, duration: scene.duration,
    elements: (scene.elements || []).map(el => ({ id: el.id, type: el.type,
      editableFields: allSupported ? editableFields(el) : [], values: allSupported ? Object.fromEntries((el.type === 'image' ? ['assetId'] : editableFields(el)).filter(field => el.props[field] !== undefined).map(field => [field, el.props[field]])) : {},
      protectedFields: (meta.editorProtectedFields || []).filter(field => field.sceneId === scene.id && field.elementId === el.id).map(field => field.field) })),
  }));
  return { videoId: id, adapter: supported ? 'manifest-v1' : meta.engine === 'scenes-v1' ? 'scenes-v1' : 'legacy', revision: stateRevision,
    documentHash: manifest ? hash(manifest) : null, selectionModel: supported ? 'scene-elements' : 'scene-only',
    capabilities: { text: hasText, color: hasColor, font: hasText,
      image: allSupported && manifestElements.some(element => element.type === 'image'), audioGain: Object.values(audioBuses).some(Boolean), audioBuses, transform: false, timing: false }, scenes: elements,
    audioSettings: { music: manifest?.editorAudioSettings?.music ?? 1, sfx: manifest?.editorAudioSettings?.sfx ?? 1, vo: manifest?.editorAudioSettings?.vo ?? 1 },
    availableAssets: editorAssets(dir).filter(asset => verifyEditorAsset(dir, asset)).map(({ id: assetId, file, mime, width, height, hash: assetHash }) => ({ id: assetId, file, mime, width, height, hash: assetHash })),
    history: { canUndo: !!state?.undo?.length, canRedo: !!state?.redo?.length },
    readonlyReason: !supported ? 'Video này chưa có manifest dữ liệu được hỗ trợ.' : !allSupported ? 'Manifest chưa qua validate/compile đầy đủ; giữ chế độ chỉ đọc.' : null,
    preview: { revision: stateRevision, status: Number(meta.editorRevision || 0) === stateRevision ? 'current' : 'stale' },
    export: { revision: Number(meta.editorRevision || 0), status: meta.render?.version === meta.versions ? 'current' : 'stale' },
    issues: checked.issues?.slice(0, 40) || [] };
}

function applyCommands(manifest, commands, fonts, uploadedAssets = [], dir) {
  if (!Array.isArray(commands) || commands.length < 1 || commands.length > 32) throw Object.assign(new Error('Cần từ 1 đến 32 chỉnh sửa mỗi lần.'), { status: 422, code: 'INVALID_EDIT' });
  const next = clone(manifest);
  for (const command of commands) {
    if (!command || !['set_element','replace_image','set_audio_gain'].includes(command.type)) throw Object.assign(new Error('Loại chỉnh sửa chưa được hỗ trợ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    if (command.type === 'set_audio_gain') {
      if (Object.keys(command).some(key => !['type','bus','gain'].includes(key))) throw Object.assign(new Error('Lệnh âm lượng có trường lạ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (!['music','sfx','vo'].includes(command.bus) || !Number.isFinite(command.gain) || command.gain < 0 || command.gain > 2)
        throw Object.assign(new Error('Âm lượng phải nằm trong khoảng 0 đến 2.'), { status: 422, code: 'INVALID_EDIT' });
      next.editorAudioSettings ||= { music: 1, sfx: 1, vo: 1 };
      next.editorAudioSettings[command.bus] = command.gain;
      continue;
    }
    const scene = next.scenes.find(item => item.id === command.sceneId);
    const element = scene?.elements?.find(item => item.id === command.elementId);
    if (!scene || !element || !supportedElement(element)) throw Object.assign(new Error('Không tìm thấy lớp có thể chỉnh trong cảnh.'), { status: 422, code: 'INVALID_EDIT' });
    if (command.type === 'replace_image') {
      if (Object.keys(command).some(key => !['type','sceneId','elementId','assetId'].includes(key))) throw Object.assign(new Error('Lệnh ảnh có trường lạ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (element.type !== 'image' || typeof command.assetId !== 'string') throw Object.assign(new Error('Chỉ có thể thay ảnh trong đúng một lớp image.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      const asset = [...(next.assets || []), ...uploadedAssets].find(item => item.id === command.assetId);
      if (!asset || !verifyEditorAsset(dir, asset)) throw Object.assign(new Error('Ảnh chưa được tải lên project này.'), { status: 422, code: 'INVALID_ASSET' });
      next.assets ||= []; if (!next.assets.some(item => item.id === asset.id)) next.assets.push(asset);
      element.props.assetId = asset.id; continue;
    }
    if (element.type === 'image') throw Object.assign(new Error('Lớp ảnh phải dùng lệnh thay asset.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    if (Object.keys(command).some(key => !['type','sceneId','elementId','values'].includes(key))) throw Object.assign(new Error('Lệnh chỉnh có trường lạ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    if (!command.values || typeof command.values !== 'object' || Array.isArray(command.values)) throw Object.assign(new Error('Thiếu các giá trị cần lưu.'), { status: 422, code: 'INVALID_EDIT' });
    if (!Object.keys(command.values).length) throw Object.assign(new Error('Chưa có thay đổi nào để lưu.'), { status: 422, code: 'INVALID_EDIT' });
    const allowed = new Set(editableFields(element));
    for (const [field, value] of Object.entries(command.values)) {
      if (!allowed.has(field)) throw Object.assign(new Error(`Không hỗ trợ trường ${field}.`), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (field === 'text') {
        if (typeof value !== 'string' || !value.trim() || value.length > 500) throw Object.assign(new Error('Chữ cần có nội dung và tối đa 500 ký tự.'), { status: 422, code: 'INVALID_EDIT' });
      } else if (field === 'color') {
        if (typeof value !== 'string' || !(/^(#[\da-f]{3,8}|white|black|transparent)$/i.test(value))) throw Object.assign(new Error('Màu không hợp lệ.'), { status: 422, code: 'INVALID_EDIT' });
      } else if (field === 'font') {
        if (typeof value !== 'string' || !fonts.includes(value)) throw Object.assign(new Error('Font này chưa được cài trong hệ thống.'), { status: 422, code: 'INVALID_EDIT' });
      } else if (field === 'size') {
        if (!Number.isFinite(value) || value < .015 || value > .16) throw Object.assign(new Error('Cỡ chữ nằm ngoài phạm vi hỗ trợ.'), { status: 422, code: 'INVALID_EDIT' });
      } else if (field === 'weight') {
        if (!Number.isInteger(value) || value < 100 || value > 900) throw Object.assign(new Error('Độ đậm chữ không hợp lệ.'), { status: 422, code: 'INVALID_EDIT' });
      } else if (field === 'align' && !['left', 'center', 'right'].includes(value)) throw Object.assign(new Error('Canh lề không hợp lệ.'), { status: 422, code: 'INVALID_EDIT' });
      element.props[field] = value;
    }
  }
  return next;
}

function writeState(dir, state) { atomicWrite(stateFile(dir), JSON.stringify(state, null, 2)); }
function rememberMutation(state, id, entry) {
  state.mutations[id] = entry;
  const ids = Object.keys(state.mutations);
  if (ids.length > 50) for (const stale of ids.slice(0, ids.length - 50)) delete state.mutations[stale];
}
function stateFor(dir, manifest) {
  if (fs.existsSync(stateFile(dir))) return json(stateFile(dir));
  const state = { version: 1, revision: 0, undo: [], redo: [], mutations: {}, manifestHash: hash(manifest) };
  fs.mkdirSync(path.join(editorDir(dir), 'revisions'), { recursive: true });
  atomicWrite(path.join(editorDir(dir), 'revisions', '0.json'), JSON.stringify(manifest, null, 2));
  writeState(dir, state); return state;
}

export class ManifestEditorStore {
  constructor(agent, fonts = ['Unbounded']) { this.agent = agent; this.fonts = fonts; this.locks = new Set(); this.proposals = new Map(); }
  recover(id) {
    const dir = this.agent.dir(id), journal = journalFile(dir);
    if (!fs.existsSync(journal)) return false;
    restoreFiles(dir, json(journal).before); fs.unlinkSync(journal); return true;
  }
  snapshot(id) {
    this.recover(id);
    const value = snapshot(this.agent, id);
    const dir = this.agent.dir(id), file = manifestFile(dir);
    if (value.adapter === 'manifest-v1' && fs.existsSync(file) && fs.existsSync(stateFile(dir))) {
      const state = json(stateFile(dir)); value.revision = state.revision;
      value.history = { canUndo: !!state.undo.length, canRedo: !!state.redo.length };
    }
    return value;
  }
  async mutate(id, request) {
    const dir = this.agent.dir(id);
    if (this.locks.has(id)) throw Object.assign(new Error('Video đang được lưu chỉnh sửa khác.'), { status: 409, code: 'VIDEO_BUSY' });
    this.locks.add(id);
    try {
      this.recover(id);
      const meta = this.agent.meta(id);
      if (!meta.sceneManifestV1 || !fs.existsSync(manifestFile(dir))) throw Object.assign(new Error('Chỉnh sửa trực tiếp chưa được hỗ trợ cho video này.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (!Number.isSafeInteger(request.expectedRevision) || !/^[a-f0-9-]{36}$/i.test(request.mutationId || '')) throw Object.assign(new Error('Thiếu revision hoặc mã thao tác hợp lệ.'), { status: 400, code: 'INVALID_EDIT' });
      if (request.direction && !['undo', 'redo'].includes(request.direction)) throw Object.assign(new Error('Hướng lịch sử không hợp lệ.'), { status: 400, code: 'INVALID_EDIT' });
      if (Buffer.byteLength(JSON.stringify(request)) > 256 * 1024) throw Object.assign(new Error('Lệnh chỉnh sửa vượt quá 256 KiB.'), { status: 413, code: 'PAYLOAD_TOO_LARGE' });
      const manifestPath = manifestFile(dir), oldManifestText = fs.readFileSync(manifestPath, 'utf8'), oldManifest = JSON.parse(oldManifestText);
      const state = stateFor(dir, oldManifest), requestHash = hash(request);
      const duplicate = state.mutations[request.mutationId];
      if (duplicate) {
        if (duplicate.hash !== requestHash) throw Object.assign(new Error('Mã thao tác đã được dùng với nội dung khác.'), { status: 409, code: 'MUTATION_ID_REUSED' });
        return duplicate.response;
      }
      if (request.expectedRevision !== state.revision) throw Object.assign(new Error('Video đã thay đổi; tải lại cảnh trước khi lưu.'), { status: 409, code: 'STALE_REVISION' });
      if (state.manifestHash && state.manifestHash !== hash(oldManifest)) throw Object.assign(new Error('Manifest đã đổi bên ngoài lịch sử Studio; tải lại trước khi sửa.'), { status: 409, code: 'STALE_REVISION' });
      if (Object.keys(request).some(key => !['expectedRevision', 'mutationId', 'commands', 'direction'].includes(key))) throw Object.assign(new Error('Payload có trường không được hỗ trợ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      const existing = snapshot(this.agent, id);
      if (!existing.capabilities.text && !existing.capabilities.color && !existing.capabilities.image && !existing.capabilities.audioGain) throw Object.assign(new Error(existing.readonlyReason || 'Manifest chỉ đọc.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      for (const command of request.commands || []) if (command?.type === 'set_audio_gain' && !existing.capabilities.audioBuses?.[command.bus])
        throw Object.assign(new Error(`Không có bus âm thanh riêng cho ${command.bus}.`), { status: 422, code: 'UNSUPPORTED_FIELD' });
      let next, nextUndo = state.undo, nextRedo = state.redo;
      if (request.direction) {
        const stack = request.direction === 'undo' ? state.undo : state.redo;
        if (!stack.length) throw Object.assign(new Error(request.direction === 'undo' ? 'Không còn thay đổi để hoàn tác.' : 'Không có thay đổi để làm lại.'), { status: 409, code: 'HISTORY_EMPTY' });
        const targetRevision = stack.at(-1), archive = path.join(editorDir(dir), 'revisions', `${targetRevision}.json`);
        if (!fs.existsSync(archive)) throw Object.assign(new Error('Không tìm thấy phiên bản trong lịch sử.'), { status: 409, code: 'HISTORY_MISSING' });
        next = json(archive);
        if (request.direction === 'undo') { nextUndo = state.undo.slice(0, -1); nextRedo = [...state.redo, state.revision].slice(-50); }
        else { nextRedo = state.redo.slice(0, -1); nextUndo = [...state.undo, state.revision].slice(-50); }
      } else next = applyCommands(oldManifest, request.commands, this.fonts, editorAssets(dir), dir);
      if (hash(next) === hash(oldManifest)) {
        const response = { ...snapshot(this.agent, id), changed: false };
        rememberMutation(state, request.mutationId, { hash: requestHash, response }); writeState(dir, state); return response;
      }
      const ctx = manifestContext(this.agent, id, next);
      if (!ctx.checked.ok || !ctx.compiled) throw Object.assign(new Error('Bản sửa chưa qua kiểm tra: ' + ctx.checked.issues.slice(0, 5).map(issue => issue.message).join(' ')), { status: 422, code: 'PREVIEW_INVALID', issues: ctx.checked.issues });
      const protectedFields = updateManualProtections(meta.editorProtectedFields, next, request.commands || []);
      const body = ctx.compiled.projectSource;
      const before = captureFiles(dir, meta); atomicWrite(journalFile(dir), JSON.stringify({ before }));
      try {
        fs.mkdirSync(path.join(editorDir(dir), 'revisions'), { recursive: true });
        const nextRevision = state.revision + 1;
        atomicWrite(path.join(editorDir(dir), 'revisions', `${nextRevision}.json`), JSON.stringify(next, null, 2));
        atomicWrite(manifestPath, JSON.stringify(next, null, 2));
        atomicWrite(path.join(dir, 'editor-audio.json'), JSON.stringify(next.editorAudioSettings || { music: 1, sfx: 1, vo: 1 }));
        this.agent._writeProject(id, body, 'sửa tay trong Studio');
        this.agent.saveMeta(id, { status: 'code', render: null, qa: null, exportAttempt: null, sceneManifestHash: ctx.compiled.manifestHash,
          sceneSourceMap: ctx.compiled.sourceMap, editorRevision: nextRevision, editorProtectedFields: protectedFields, editorLastChange: new Date().toISOString() });
        const nextState = { ...state, revision: nextRevision, undo: request.direction ? nextUndo : [...state.undo, state.revision].slice(-50), redo: request.direction ? nextRedo : [], manifestHash: hash(next),
          mutations: { ...state.mutations } };
        writeState(dir, nextState);
        const response = { ...snapshot(this.agent, id), revision: nextRevision, changed: true };
        response.history = { canUndo: !!nextState.undo.length, canRedo: !!nextState.redo.length };
        rememberMutation(nextState, request.mutationId, { hash: requestHash, response });
        writeState(dir, nextState);
        const preview = path.join(dir, 'preview.jpg'); if (fs.existsSync(preview)) fs.unlinkSync(preview);
        fs.unlinkSync(journalFile(dir)); return response;
      } catch (error) { restoreFiles(dir, before); if (fs.existsSync(journalFile(dir))) fs.unlinkSync(journalFile(dir)); throw error; }
    } finally { this.locks.delete(id); }
  }
  history(id, request) { return this.mutate(id, request); }
  async createProposal(id, request) {
    if (this.locks.has(id)) throw Object.assign(new Error('Video đang được lưu chỉnh sửa khác.'), { status: 409, code: 'VIDEO_BUSY' });
    if (Object.keys(request || {}).some(key => !['expectedRevision','instruction','scope','confirmBudget'].includes(key))) throw Object.assign(new Error('Payload đề xuất có trường lạ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    const current = this.snapshot(id), dir = this.agent.dir(id);
    if (current.adapter !== 'manifest-v1' || !current.capabilities.text && !current.capabilities.color && !current.capabilities.image && !current.capabilities.audioGain)
      throw Object.assign(new Error(current.readonlyReason || 'Project này chưa hỗ trợ đề xuất AI theo cảnh.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    if (request.expectedRevision !== current.revision) throw Object.assign(new Error('Project đã đổi; tải lại trước khi tạo đề xuất.'), { status: 409, code: 'STALE_REVISION' });
    const instruction = String(request.instruction || '').trim();
    if (!instruction || instruction.length > 1200) throw Object.assign(new Error('Mô tả cần từ 1 đến 1200 ký tự.'), { status: 400, code: 'INVALID_PROPOSAL' });
    const scope = request.scope || {};
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) || Object.keys(scope).some(key => key !== 'sceneId') || scope.sceneId != null && (typeof scope.sceneId !== 'string' || !current.scenes.some(scene => scene.id === scope.sceneId)))
      throw Object.assign(new Error('Phạm vi cảnh không hợp lệ hoặc đã thay đổi.'), { status: 409, code: 'INVALID_PROPOSAL' });
    const manifest = json(manifestFile(dir));
    const proposalAssets = editorAssets(dir).filter(asset => verifyEditorAsset(dir, asset));
    const messages = proposalMessages(manifest, instruction, scope, proposalAssets);
    const isSelftestRun = /selftest/i.test(process.argv[1] || '');
    const maxTokens = Math.max(1, Math.min(Number(this.agent.cfg.router?.maxTokens) || (isSelftestRun ? 4000 : 64000), isSelftestRun ? 1800 : 64000));
    const estimate = estimateEdit(messages, maxTokens), budget = editBudget(this.agent.meta(id), this.agent.cfg), view = budgetView(budget, estimate, 0);
    if (!request.confirmBudget) return { status: view.fits ? 'ready' : 'needs_budget_choice', estimate, budget: view };
    if (!view.fits) throw Object.assign(new Error('Đề xuất vượt ngân sách AI còn lại. Hãy điều chỉnh ngân sách trong cấu hình trước khi tiếp tục.'), { status: 409, code: 'EDIT_BUDGET_EXCEEDED', estimate, budget: view });
    if (this.agent._editing?.has(id)) throw Object.assign(new Error('Project đang được chỉnh sửa.'), { status: 409, code: 'VIDEO_BUSY' });
    this.locks.add(id);
    this.agent.saveMeta(id, { editBudget: { ...budget, reservedTokens: budget.reservedTokens + estimate.totalTokens,
      reservationCharged: false, inFlight: { id: proposalId(id, current.revision, instruction), instruction, at: new Date().toISOString(), baseVersion: this.agent.meta(id).versions || 0 } } });
    let commands;
    try {
      const result = await this.agent._llm(id, 'edit', messages, undefined, 'repair', { userEdit: true, maxTokens, estimate });
      commands = parseProposal(result.text);
    } finally {
      const latest = this.agent.meta(id), latestBudget = editBudget(latest, this.agent.cfg);
      this.agent.saveMeta(id, { editBudget: { ...latestBudget, reservedTokens: Math.max(0, latestBudget.reservedTokens - estimate.totalTokens), reservationCharged: false, inFlight: null } });
      this.locks.delete(id);
    }
    const scopedScene = scope.sceneId;
    if (scopedScene && commands.some(command => command.type !== 'set_audio_gain' && command.sceneId !== scopedScene || command.type === 'set_audio_gain'))
      throw Object.assign(new Error('Đề xuất vượt khỏi phạm vi cảnh đã chọn.'), { status: 422, code: 'INVALID_PROPOSAL' });
    const candidate = applyCommands(manifest, commands, this.fonts, editorAssets(dir), dir);
    const ctx = manifestContext(this.agent, id, candidate);
    if (!ctx.checked.ok || !ctx.compiled) throw Object.assign(new Error('Đề xuất không qua kiểm tra manifest.'), { status: 422, code: 'PREVIEW_INVALID', issues: ctx.checked.issues });
    const protectedFields = this.agent.meta(id).editorProtectedFields || [];
    const conflictMap = new Map();
    for (const command of commands) {
      const values = command.type === 'set_element' ? command.values || {} : command.type === 'replace_image' ? { assetId: command.assetId } : {};
      for (const [field, value] of Object.entries(values)) {
        const existing = protectedFields.find(item => item.sceneId === command.sceneId && item.elementId === command.elementId && item.field === field);
        if (existing && JSON.stringify(existing.value) !== JSON.stringify(value)) conflictMap.set(`${command.sceneId}/${command.elementId}/${field}`, { sceneId: command.sceneId, elementId: command.elementId, field, before: existing.value, after: value });
      }
    }
    const pid = proposalId(id, current.revision, commands);
    const protectedConflicts = [...conflictMap.values()];
    const proposal = { proposalId: pid, videoId: id, baseRevision: current.revision, commands, diff: commands, protectedConflicts, estimate, createdAt: new Date().toISOString() };
    this.proposals.set(pid, proposal); return proposal;
  }
  async applyProposal(id, pid, request) {
    if (Object.keys(request || {}).some(key => !['expectedRevision','mutationId','overrideManualFields'].includes(key))) throw Object.assign(new Error('Payload áp dụng đề xuất có trường lạ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
    if (!Number.isSafeInteger(request?.expectedRevision) || !/^[a-f0-9-]{36}$/i.test(request?.mutationId || '') || !Array.isArray(request.overrideManualFields) || request.overrideManualFields.length > 16 || request.overrideManualFields.some(field => typeof field !== 'string'))
      throw Object.assign(new Error('Thiếu revision, mutation ID hoặc field được duyệt hợp lệ.'), { status: 400, code: 'INVALID_PROPOSAL' });
    const proposal = this.proposals.get(pid);
    if (!proposal || proposal.videoId !== id) throw Object.assign(new Error('Không tìm thấy đề xuất; hãy tạo đề xuất mới.'), { status: 404, code: 'PROPOSAL_MISSING' });
    if (request.expectedRevision !== proposal.baseRevision) throw Object.assign(new Error('Project đã đổi sau khi tạo đề xuất. Hãy xem lại bản mới rồi tạo đề xuất khác.'), { status: 409, code: 'STALE_REVISION' });
    if (request.expectedRevision !== this.snapshot(id).revision) throw Object.assign(new Error('Đề xuất đã cũ.'), { status: 409, code: 'STALE_REVISION' });
    const allowed = proposal.protectedConflicts.map(item => `${item.sceneId}/${item.elementId}/${item.field}`).sort();
    const approved = Array.isArray(request.overrideManualFields) ? request.overrideManualFields.slice().sort() : [];
    if (JSON.stringify(allowed) !== JSON.stringify(approved)) throw Object.assign(new Error('Cần duyệt đúng từng trường sửa tay có xung đột.'), { status: 409, code: 'PROTECTED_FIELD_APPROVAL_REQUIRED', protectedConflicts: proposal.protectedConflicts });
    const result = await this.mutate(id, { expectedRevision: request.expectedRevision, mutationId: request.mutationId, commands: proposal.commands });
    this.proposals.delete(pid); return result;
  }
  async uploadAsset(id, request) {
    const dir = this.agent.dir(id);
    if (this.locks.has(id)) throw Object.assign(new Error('Video đang được lưu chỉnh sửa khác.'), { status: 409, code: 'VIDEO_BUSY' });
    this.locks.add(id);
    try {
      this.recover(id);
      const meta = this.agent.meta(id);
      if (!meta.sceneManifestV1 || !fs.existsSync(manifestFile(dir))) throw Object.assign(new Error('Chỉ project manifest-v1 mới nhận asset chỉnh sửa.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (Object.keys(request || {}).some(key => key !== 'data') || typeof request?.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(request.data))
        throw Object.assign(new Error('Dữ liệu ảnh không hợp lệ.'), { status: 422, code: 'INVALID_ASSET' });
      if (request.data.length > 1400000) throw Object.assign(new Error('Ảnh phải nhỏ hơn hoặc bằng 1 MiB.'), { status: 413, code: 'ASSET_TOO_LARGE' });
      const bytes = Buffer.from(request.data, 'base64');
      if (bytes.toString('base64') !== request.data) throw Object.assign(new Error('Dữ liệu ảnh không hợp lệ.'), { status: 422, code: 'INVALID_ASSET' });
      return ingestEditorImage({ dir, bytes, ffmpeg: this.agent.cfg.ffmpeg || 'ffmpeg' });
    } finally { this.locks.delete(id); }
  }
  async clearProtection(id, request) {
    const dir = this.agent.dir(id);
    if (this.locks.has(id)) throw Object.assign(new Error('Video đang được lưu chỉnh sửa khác.'), { status: 409, code: 'VIDEO_BUSY' });
    this.locks.add(id);
    try {
      this.recover(id);
      const meta = this.agent.meta(id), file = manifestFile(dir);
      if (!meta.sceneManifestV1 || !fs.existsSync(file)) throw Object.assign(new Error('Video này không hỗ trợ thuộc tính có bảo vệ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      if (!request.clearAll || !Number.isSafeInteger(request.expectedRevision) || !/^[a-f0-9-]{36}$/i.test(request.mutationId || '')) throw Object.assign(new Error('Yêu cầu gỡ bảo vệ không hợp lệ.'), { status: 400, code: 'INVALID_EDIT' });
      if (Object.keys(request).some(key => !['clearAll', 'expectedRevision', 'mutationId'].includes(key))) throw Object.assign(new Error('Payload có trường không được hỗ trợ.'), { status: 422, code: 'UNSUPPORTED_FIELD' });
      const state = stateFor(dir, json(file)), requestHash = hash(request), duplicate = state.mutations[request.mutationId];
      if (duplicate) {
        if (duplicate.hash !== requestHash) throw Object.assign(new Error('Mã thao tác đã được dùng với nội dung khác.'), { status: 409, code: 'MUTATION_ID_REUSED' });
        return duplicate.response;
      }
      if (request.expectedRevision !== state.revision) throw Object.assign(new Error('Video đã thay đổi; tải lại trước khi tiếp tục.'), { status: 409, code: 'STALE_REVISION' });
      if (!(meta.editorProtectedFields || []).length) throw Object.assign(new Error('Không còn field nào đang được bảo vệ.'), { status: 409, code: 'NO_PROTECTED_FIELDS' });
      this.agent.saveMeta(id, { editorProtectedFields: [], editorProtectionClearedAt: new Date().toISOString() });
      const response = { ...snapshot(this.agent, id), revision: state.revision, changed: true };
      rememberMutation(state, request.mutationId, { hash: requestHash, response }); writeState(dir, state);
      return response;
    } finally { this.locks.delete(id); }
  }
}
