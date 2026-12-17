export const SCENE_MANIFEST_VERSION = 1;

const ENGINES = new Set(['canvas2d', 'html', 'svg', 'd3', 'three', 'image', 'video', 'lottie', 'shader']);
const ELEMENTS = new Set(['text', 'shape', 'path', 'ui', 'chart', 'image', 'svg', 'video', 'lottie', 'three-object']);
const ELEMENT_ENGINES = {
  text: new Set(['canvas2d', 'html', 'svg']), shape: new Set(['canvas2d', 'svg']), path: new Set(['canvas2d', 'svg']),
  ui: new Set(['html']), chart: new Set(['canvas2d', 'd3']), image: new Set(['image']), svg: new Set(['svg']),
  video: new Set(['video']), lottie: new Set(['lottie']), 'three-object': new Set(['three']),
};
const finite = value => typeof value === 'number' && Number.isFinite(value);
const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
const unique = values => values.filter((value, index) => values.indexOf(value) === index);

export function manifestIssue({ code, sceneId, field, message, severity = 'high' }) {
  return { code: String(code), sceneId: String(sceneId || 'unknown'), field: String(field || 'scene'), message: String(message), severity };
}

export function sceneManifestPrompt({ storyboard, timeline, assets = [] }) {
  const scenes = (storyboard?.scenes || []).map((scene, index) => ({
    index, id: `scene-${index + 1}`, start: timeline?.scenes?.[index]?.start, duration: timeline?.scenes?.[index]?.dur,
    utteranceIds: scene.utteranceIds || [], name: scene.name, visual: scene.visual, lines: scene.lines,
    render_plan: scene.render_plan, events: (timeline?.events || []).filter(event => event.scene === index),
  }));
  const localImages = assets.filter(asset => asset?.kind === 'image' && typeof asset.id === 'string').map(({ id, tags, width, height }) => ({ id, tags, width, height }));
  return `Return exactly one JSON object, no markdown, matching this data contract: {"version":1,"scenes":[{"id":"scene-1","start":0,"duration":4,"intent":"...","utteranceIds":[],"representation":{"kind":"...","engine":"canvas2d"},"elements":[{"id":"stable-id","type":"text|shape|image","engine":"canvas2d|image","props":{"bounds":{"x":0.1,"y":0.2,"w":0.8,"h":0.1},"text":"...","size":0.05,"weight":700,"color":"#ffffff","align":"left","assetId":"LOCAL-ASSET-ID","fit":"contain|cover"}}],"events":[{"id":"timeline-event-id","time":0,"elementIds":[]}],"motion":[{"id":"move-id","eventId":"timeline-event-id","target":"stable-id","type":"fade-in|rise|drift","duration":0.4}]}]}.\n`+
    `Create a distinct, content-specific visual composition for every scene. Preserve scene order, start, duration and utteranceIds exactly. Use text and simple rect/circle shapes; you may use an image only when a suitable local asset ID appears in the catalog below. For an image layer set type=image, engine=image, assetId to that exact catalog ID, bounds normalized to 0..1, and fit=contain or cover. Never invent file paths, URLs, asset IDs, CSS, or executable code. Do not use an image if its content does not fit the scene. Do not fabricate facts or add on-screen text absent from the brief/storyboard. Text must fit normalized safe bounds x 0.06..0.94, y 0.12..0.80. Keep on-screen text short and legible. Every event listed for a scene must occur exactly once, with time = event.t - scene.start and elementIds pointing to layers moved by that event; use no event when none is listed. Use at most one motion per event.\n`+
    `AVAILABLE LOCAL IMAGE ASSETS:\n${JSON.stringify(localImages)}\nSOURCE STORYBOARD AND LOCKED TIMELINE:\n${JSON.stringify({ title: storyboard?.title, thesis: storyboard?.thesis, design_system: storyboard?.design_system, palette: storyboard?.palette, scenes })}`;
}

/** Validate generated scene data before any source compilation or renderer/provider work. */
export function validateSceneManifest(manifest, { storyboard, timeline, assets = [], capabilities = [...ENGINES], safeArea = { top: .12, bottom: .2, side: .06 } } = {}) {
  const issues = [], add = (sceneId, field, code, message) => issues.push(manifestIssue({ sceneId, field, code, message }));
  if (!isRecord(manifest)) return { ok: false, issues: [manifestIssue({ code: 'manifest_invalid', sceneId: 'unknown', field: 'manifest', message: 'Manifest phải là object.' })] };
  if (manifest.version !== SCENE_MANIFEST_VERSION) add('project', 'version', 'manifest_version_unsupported', `Chỉ hỗ trợ scene manifest v${SCENE_MANIFEST_VERSION}.`);
  if (!Array.isArray(manifest.scenes) || !manifest.scenes.length) return { ok: false, issues: [...issues, manifestIssue({ code: 'scenes_missing', sceneId: 'project', field: 'scenes', message: 'Manifest cần ít nhất một cảnh.' })] };

  const storyboardScenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  const timelineScenes = Array.isArray(timeline?.scenes) ? timeline.scenes : [];
  const timelineEvents = Array.isArray(timeline?.events) ? timeline.events : [];
  const clockBoundEvents = new Set((timeline?.audioPlan?.events || []).filter(event => event?.bus === 'sfx' && event?.eventId).map(event => event.eventId));
  const assetList = Array.isArray(assets) ? assets : assets?.assets || [];
  const assetIds = new Set(assetList.map(asset => asset?.id).filter(id => typeof id === 'string'));
  const supportedEngines = new Set((Array.isArray(capabilities) ? capabilities : []).filter(engine => ENGINES.has(engine)));
  const sceneIds = new Set(), elementIds = new Set(), eventIds = new Set(), assignedUtterances = [];

  for (let index = 0; index < manifest.scenes.length; index++) {
    const scene = manifest.scenes[index], sid = typeof scene?.id === 'string' && scene.id ? scene.id : `scene-${index + 1}`;
    if (!isRecord(scene)) { add(sid, 'scene', 'scene_invalid', 'Scene phải là object.'); continue; }
    if (sceneIds.has(sid)) add(sid, 'id', 'duplicate_scene_id', 'sceneId phải duy nhất trong manifest.');
    sceneIds.add(sid);
    const timing = timelineScenes[index];
    if (!finite(scene.start) || scene.start < 0) add(sid, 'start', 'scene_start_invalid', 'start phải là giây hữu hạn, không âm.');
    if (!finite(scene.duration) || scene.duration <= 0) add(sid, 'duration', 'scene_duration_invalid', 'duration phải lớn hơn 0 giây.');
    if (!timing || !finite(timing.start) || !finite(timing.dur)) add(sid, 'duration', 'timeline_scene_missing', 'Timeline phải có cảnh tương ứng.');
    else if (finite(scene.start) && finite(scene.duration) && (Math.abs(scene.start - timing.start) > .001 || Math.abs(scene.duration - timing.dur) > .001))
      add(sid, 'timing', 'scene_timing_mismatch', 'Manifest không được đổi start/duration đã khóa trong timeline.');
    if (typeof scene.intent !== 'string' || !scene.intent.trim()) add(sid, 'intent', 'scene_intent_missing', 'Mỗi cảnh cần ý định hình ảnh rõ ràng.');
    if (!isRecord(scene.representation) || typeof scene.representation.kind !== 'string') add(sid, 'representation', 'representation_missing', 'Cần chọn cách biểu diễn cảnh.');
    else if (scene.representation.engine != null && !supportedEngines.has(scene.representation.engine))
      add(sid, 'representation.engine', 'engine_not_supported', `Engine không được hỗ trợ: ${String(scene.representation.engine)}.`);

    const plannedUtterances = Array.isArray(storyboardScenes[index]?.utteranceIds) ? storyboardScenes[index].utteranceIds.map(String) : [];
    const sceneUtterances = Array.isArray(scene.utteranceIds) ? scene.utteranceIds.map(String) : [];
    assignedUtterances.push(...sceneUtterances);
    if (new Set(sceneUtterances).size !== sceneUtterances.length) add(sid, 'utteranceIds', 'duplicate_utterance_assignment', 'Một utterance không được lặp trong cùng cảnh.');
    if (plannedUtterances.length && JSON.stringify(sceneUtterances) !== JSON.stringify(plannedUtterances))
      add(sid, 'utteranceIds', 'utterance_assignment_mismatch', 'Manifest phải giữ nguyên đúng một lần gán utterance đã có trong storyboard.');

    if (!Array.isArray(scene.elements)) add(sid, 'elements', 'elements_invalid', 'elements phải là danh sách.');
    else for (const element of scene.elements) {
      const eid = String(element?.id || 'unknown');
      if (!element?.id || typeof element.id !== 'string') add(sid, 'elements.id', 'element_id_missing', 'Mỗi layer cần ID ổn định.');
      if (elementIds.has(`${sid}:${eid}`)) add(sid, `elements.${eid}.id`, 'duplicate_element_id', 'ID layer phải duy nhất trong cảnh.');
      elementIds.add(`${sid}:${eid}`);
      if (!ELEMENTS.has(element?.type)) add(sid, `elements.${eid}.type`, 'element_type_unsupported', `Loại layer không được đăng ký: ${String(element?.type)}.`);
      if (!isRecord(element?.props)) add(sid, `elements.${eid}.props`, 'element_props_invalid', 'props phải là object dữ liệu, không nhận executable source.');
      if (element?.engine != null && !supportedEngines.has(element.engine)) add(sid, `elements.${eid}.engine`, 'engine_not_supported', `Engine không được hỗ trợ: ${String(element.engine)}.`);
      if (ELEMENT_ENGINES[element?.type] && element?.engine != null && !ELEMENT_ENGINES[element.type].has(element.engine))
        add(sid, `elements.${eid}.engine`, 'element_engine_mismatch', `${element.type} không thể dùng engine ${element.engine}.`);
      if (element?.props?.assetId != null && !assetIds.has(element.props.assetId)) add(sid, `elements.${eid}.props.assetId`, 'asset_not_registered', `Asset chưa đăng ký: ${String(element.props.assetId)}.`);
      if (element?.type === 'image' && !element?.props?.assetId) add(sid, `elements.${eid}.props.assetId`, 'asset_id_missing', 'Image layer phải tham chiếu asset đã đăng ký.');
      if (element?.type === 'image') {
        if (element.engine !== 'image') add(sid, `elements.${eid}.engine`, 'image_engine_required', 'Image layer phải dùng renderer image đã đăng ký.');
        const bounds = element?.props?.bounds;
        if (!isRecord(bounds) || !['x','y','w','h'].every(key => finite(bounds[key])) || bounds.x < 0 || bounds.y < 0 || bounds.w <= 0 || bounds.h <= 0 || bounds.x + bounds.w > 1 || bounds.y + bounds.h > 1)
          add(sid, `elements.${eid}.props.bounds`, 'image_bounds_invalid', 'Image layer cần bounds chuẩn hóa nằm trong khung 0..1.');
        if (element?.props?.fit != null && !['contain','cover'].includes(element.props.fit)) add(sid, `elements.${eid}.props.fit`, 'image_fit_invalid', 'Image fit chỉ hỗ trợ contain hoặc cover.');
      }
      if (element?.type === 'text') {
        if (typeof element?.props?.text !== 'string' || !element.props.text.trim()) add(sid, `elements.${eid}.props.text`, 'text_missing', 'Text layer cần nội dung hiển thị.');
        const bounds = element?.props?.bounds;
        if (!isRecord(bounds) || !['x', 'y', 'w', 'h'].every(key => finite(bounds[key])) || bounds.w <= 0 || bounds.h <= 0
            || bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.w > 1 || bounds.y + bounds.h > 1) {
          add(sid, `elements.${eid}.props.bounds`, 'text_bounds_invalid', 'Text layer cần bounds chuẩn hóa nằm trong khung 0..1.');
        } else if (bounds.y < safeArea.top || bounds.y + bounds.h > 1 - safeArea.bottom || bounds.x < safeArea.side || bounds.x + bounds.w > 1 - safeArea.side) {
          add(sid, `elements.${eid}.props.bounds`, 'text_outside_safe_area', 'Text layer vượt vùng an toàn đã chọn.');
        }
      }
    }

    if (!Array.isArray(scene.events)) add(sid, 'events', 'events_invalid', 'events phải là danh sách.');
    else for (const event of scene.events) {
      const id = String(event?.id || 'unknown');
      if (eventIds.has(id)) add(sid, `events.${id}.id`, 'duplicate_event_id', 'eventId phải duy nhất toàn video.');
      eventIds.add(id);
      if (!finite(event?.time) || event.time < 0 || (finite(scene.duration) && event.time >= scene.duration))
        add(sid, `events.${id}.time`, 'event_time_out_of_range', 'event time phải nằm trong [0, duration) của cảnh.');
      const source = timelineEvents.find(item => item?.id === event?.id);
      if (!source || source.scene !== index || !timing || Math.abs((source.t - timing.start) - event.time) > .001)
        add(sid, `events.${id}`, 'event_timeline_mismatch', 'Event phải khớp ID, cảnh và thời điểm của timeline chuẩn.');
      if (!Array.isArray(event?.elementIds) || event.elementIds.some(elementId => !scene.elements?.some(element => element?.id === elementId)))
        add(sid, `events.${id}.elementIds`, 'event_element_missing', 'Event chỉ được tham chiếu layer có trong cùng cảnh.');
    }
    if (!Array.isArray(scene.motion)) add(sid, 'motion', 'motion_invalid', 'motion phải là danh sách.');
    else for (const movement of scene.motion) {
      if (!scene.events?.some(event => event?.id === movement?.eventId)) add(sid, `motion.${String(movement?.id || 'unknown')}.eventId`, 'motion_event_missing', 'Chuyển động phải dùng event clock đã khai báo trong cảnh.');
      if (!scene.elements?.some(element => element?.id === movement?.target)) add(sid, `motion.${String(movement?.id || 'unknown')}.target`, 'motion_target_missing', 'Chuyển động phải tham chiếu layer trong cùng cảnh.');
    }
    for (const event of scene.events || []) if (clockBoundEvents.has(event.id) && !scene.motion?.some(movement => movement?.eventId === event.id))
      add(sid, `events.${event.id}`, 'sfx_motion_binding_missing', 'Event có SFX phải điều khiển ít nhất một chuyển động cùng event clock.');
  }

  const expectedUtterances = storyboardScenes.flatMap(scene => Array.isArray(scene.utteranceIds) ? scene.utteranceIds.map(String) : []);
  if (expectedUtterances.length && (assignedUtterances.length !== expectedUtterances.length
      || new Set(assignedUtterances).size !== assignedUtterances.length
      || unique(expectedUtterances).some(id => assignedUtterances.filter(value => value === id).length !== 1)))
    add('project', 'utteranceIds', 'utterance_assignment_mismatch', 'Toàn bộ utterance phải được gán đúng một lần trong manifest.');
  for (const source of timelineEvents) if (!eventIds.has(String(source?.id)))
    add(`scene-${Number(source?.scene) + 1}`, `events.${String(source?.id || 'unknown')}`, 'timeline_event_missing', 'Mỗi event timeline phải được giữ trong manifest đúng cảnh để đồng bộ hình và âm thanh.');
  return { ok: issues.length === 0, issues };
}
