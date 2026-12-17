import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse } from 'acorn';
import { captureDesign } from './shared-design.mjs';
import { stripHeaderDecls, spokenUnits } from './timeline.mjs';
import { normalizeSceneSetupCode } from './scene-setup-diagnostics.mjs';
import { listAvailableModels } from './models-3d.mjs';
import { brandVoicePromptBlock } from './brand-kits.mjs';
import { analyzeProjectTemplateCompatibility } from './compatibility.mjs';

const TEMPLATE_SCHEMA_VERSION = 1;

const TEXT_PROP_KEYS = new Set([
  'title', 'subtitle', 'subTitle', 'heading', 'headline', 'label', 'text',
  'caption', 'eyebrow', 'tag', 'badge', 'kicker', 'cta', 'summary',
  'description', 'desc', 'quote', 'author', 'role', 'company', 'metric',
  'value', 'stat', 'unit', 'prefix', 'suffix', 'sub', 'body', 'note',
  'step', 'name', 'item', 'left', 'right', 'before', 'after', 'question',
  'answer', 'header', 'footer', 'chip', 'pill', 'callout', 'message',
  'takeaway', 'source', 'footnote', 'valueText', 'display', 'subLabel',
  'sublabel', 'secondary', 'brand', 'placeholder',
]);

const TEXT_LIST_PROP_KEYS = new Set([
  'items', 'rows', 'points', 'bullets', 'steps', 'cards', 'tags', 'badges',
  'stats', 'metrics', 'lines', 'columns', 'features', 'nodes', 'events',
  'bars', 'labels', 'headers', 'chips', 'pills', 'segments', 'milestones',
]);

const NUMBER_PROP_KEYS = new Set([
  'value', 'count', 'total', 'amount', 'percent', 'pct', 'score', 'metric',
  'stat', 'number', 'num', 'year', 'price', 'revenue', 'users', 'growth',
  'targetValue', 'endValue', 'displayValue', 'statValue',
]);

const SKIP_PROP_KEYS = new Set([
  'id', 'key', 'type', 'kind', 'mode', 'align', 'textAlign', 'baseline',
  'textBaseline', 'font', 'fontFamily', 'fontWeight', 'fontStyle', 'color',
  'bg', 'bgColor', 'background', 'backgroundColor', 'border', 'borderColor',
  'stroke', 'strokeStyle', 'fill', 'fillStyle', 'theme', 'variant', 'size',
  'layout', 'ease', 'easing', 'anchor', 'position', 'side', 'dir', 'direction',
  'clip', 'blend', 'globalCompositeOperation', 'filter', 'src', 'href', 'url',
  'path', 'icon', 'shader', 'tone', 'mood', 'camera', 'preset', 'fn', 'target',
  'ref', 'canvasId', 'stage', 'renderMode', 'shadowColor', 'glowColor',
  'accentColor', 'lineCap', 'lineJoin', 'transform', 'cursor',
]);

const STYLE_ASSIGN_PROPS = new Set([
  'font', 'fillStyle', 'strokeStyle', 'textAlign', 'textBaseline',
  'globalCompositeOperation', 'lineCap', 'lineJoin', 'shadowColor', 'filter',
  'direction', 'imageSmoothingQuality',
]);

const TEXT_CALL_NAMES = new Set([
  'fillText', 'strokeText', 'drawText', 'wrappedText', 'wrapText',
  'fitText', 'drawBadge', 'drawPill', 'drawChip', 'drawTag', 'drawCallout',
  'drawTitle', 'drawSubtitle', 'drawLabel', 'drawCaption', 'drawHeader',
  'drawCardTitle', 'drawToast', 'drawTypewriter', 'typewriter',
  'heading', 'badge', 'stat', 'subhead', 'title', 'subtitle', 'label',
  'pill', 'chip', 'callout',
  'txt', 'type', 'fit', 'wrapped', 'wrap', 'stamp', 'metric', 'kpi',
  'banner', 'kicker', 'headline', 'counter',
]);

const UI_SETUP_CALL_NAMES = new Set([
  'ui', 'drawUI', 'hud', 'card', 'callout', 'kpi', 'stat', 'timeline',
  'comparison', 'steps', 'bullets', 'table', 'terminal', 'browser', 'code',
  'chart', 'drawChart',
]);

function slugifyId(text) {
  const s = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return s || 'tpl';
}

function sanitizeScope(ownerId) {
  const raw = String(ownerId || 'local').trim();
  if (!raw) return 'local';
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'local';
}

function isTechnicalString(str, { allowShort = false } = {}) {
  const s = String(str ?? '').trim();
  if (!s || (!allowShort && s.length < 2)) return true;
  if (/^#([0-9a-f]{3,8})$/i.test(s)) return true;
  if (/^(rgb|rgba|hsl|hsla|oklch|linear-gradient|radial-gradient)\(/i.test(s)) return true;
  if (/^(https?:|data:|blob:|\/api\/|\/assets\/|\/projects\/)/i.test(s)) return true;
  if (/\.(mp4|webm|glb|gltf|png|jpe?g|webp|svg|woff2?|ttf|mp3|wav)$/i.test(s)) return true;
  if (/^\d+(?:\.\d+)?(px|rem|em|vh|vw|deg|ms|s)$/i.test(s)) return true;
  if (/^M\s*-?\d+(?:\.\d+)?[\s,]+-?\d+/i.test(s)) return true;
  if (/^[\d\spx.,/%+-]+$/.test(s) && !/[%\d]$/.test(s)) return true;
  if (/^(2d|webgl|webgl2|use strict|center|left|right|top|bottom|middle|alphabetic|round|butt|square|miter|bevel|normal|bold|italic|none|auto|hidden|visible|block|flex|grid|source-over|lighter|screen|multiply|overlay)$/i.test(s)) return true;
  if (/^(Inter|Plus Jakarta Sans|Space Grotesk|Playfair Display|JetBrains Mono|Be Vietnam Pro|Syne|Fraunces|Outfit|DM Sans|Manrope|monospace|sans-serif|serif)$/i.test(s)) return true;
  if (/^\d+(?:px|pt|em|rem)?\s+[a-zA-Z"']/i.test(s) && /(sans-serif|serif|monospace|Inter|Jakarta|Grotesk|Vietnam|JetBrains|Playfair|Syne)/i.test(s)) return true;
  if (/^s\d+[-_][a-z0-9_-]+$/i.test(s)) return true;
  if (/^[a-z][a-zA-Z0-9]*_[a-z0-9_]+$/.test(s)) return true;
  return false;
}

function getPropKeyName(propNode) {
  if (!propNode || propNode.computed) return null;
  if (propNode.key?.type === 'Identifier') return propNode.key.name;
  if (propNode.key?.type === 'Literal') return String(propNode.key.value);
  return null;
}

function getCalleeName(callNode) {
  const c = callNode?.callee;
  if (!c) return '';
  if (c.type === 'Identifier') return c.name;
  if (c.type === 'MemberExpression' && !c.computed && c.property?.type === 'Identifier') {
    return c.property.name;
  }
  return '';
}

function getFullCalleeChain(callNode) {
  const parts = [];
  let cur = callNode?.callee;
  while (cur) {
    if (cur.type === 'Identifier') {
      parts.unshift(cur.name);
      break;
    }
    if (cur.type === 'MemberExpression' && !cur.computed && cur.property?.type === 'Identifier') {
      parts.unshift(cur.property.name);
      cur = cur.object;
      continue;
    }
    break;
  }
  return parts.join('.');
}

function isSimpleStringNode(node) {
  if (!node) return false;
  if (node.type === 'Literal' && typeof node.value === 'string') return true;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return true;
  return false;
}

function readSimpleStringNode(node) {
  if (!node) return '';
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('');
  }
  return '';
}

function isInsideStyleObject(ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type === 'Property' && a.key) {
      const k = getPropKeyName(a);
      if (k && /^(style|styles|theme|palette|rect|box|bounds|bbox|pos|position|offset|margin|padding|shadow|font)$/i.test(k)) {
        return true;
      }
    }
  }
  return false;
}

function walkAst(node, visitor, ancestors = []) {
  if (!node || typeof node !== 'object') return;
  visitor(node, ancestors);
  ancestors.push(node);
  for (const key of Object.keys(node)) {
    if (key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item.type === 'string') walkAst(item, visitor, ancestors);
      }
    } else if (val && typeof val.type === 'string') {
      walkAst(val, visitor, ancestors);
    }
  }
  ancestors.pop();
}

function extractNumericLiteral(expr) {
  if (!expr) return null;
  if (expr.type === 'Literal' && typeof expr.value === 'number' && Number.isFinite(expr.value)) {
    return expr.value;
  }
  if (expr.type === 'UnaryExpression' && expr.operator === '-' && expr.argument?.type === 'Literal' && typeof expr.argument.value === 'number') {
    return -expr.argument.value;
  }
  return null;
}

function parseScenesMetadata(ast) {
  let scenesDecl = null;
  const fnNodes = new Map();

  for (const stmt of ast.body) {
    if (stmt.type === 'FunctionDeclaration' && stmt.id?.name) {
      fnNodes.set(stmt.id.name, stmt);
    } else if (stmt.type === 'VariableDeclaration') {
      for (const decl of stmt.declarations) {
        if (decl.id?.name === 'SCENES' && decl.init?.type === 'ArrayExpression') {
          scenesDecl = decl.init;
        }
        if (
          decl.id?.type === 'Identifier'
          && decl.init
          && (decl.init.type === 'FunctionExpression' || decl.init.type === 'ArrowFunctionExpression')
        ) {
          fnNodes.set(decl.id.name, decl.init);
        }
      }
    }
  }

  const scenes = [];
  if (scenesDecl) {
    scenesDecl.elements.forEach((el, idx) => {
      if (!el || el.type !== 'ObjectExpression') return;
      let label = `Cảnh ${idx + 1}`;
      let labelProp = null;
      let dur = 4;
      let durProp = null;
      let mode = '2d';
      let fnName = `s${idx + 1}`;
      let inlineFnNode = null;

      for (const p of el.properties) {
        if (p.type !== 'Property') continue;
        const k = getPropKeyName(p);
        if ((k === 'label' || k === 'name') && isSimpleStringNode(p.value)) {
          label = readSimpleStringNode(p.value);
          labelProp = p;
        } else if (k === 'dur') {
          const n = extractNumericLiteral(p.value);
          if (n && n > 0) {
            dur = n;
            durProp = p;
          }
        } else if (k === 'mode' && isSimpleStringNode(p.value)) {
          mode = readSimpleStringNode(p.value);
        } else if (k === 'fn' || k === 'draw') {
          if (p.value?.type === 'Identifier') {
            fnName = p.value.name;
          } else if (p.value?.type === 'FunctionExpression' || p.value?.type === 'ArrowFunctionExpression') {
            inlineFnNode = p.value;
          }
        }
      }
      scenes.push({
        index: idx,
        label,
        labelNode: labelProp?.value || null,
        origDur: dur,
        durNode: durProp?.value || null,
        mode,
        fnName,
        fnNode: inlineFnNode || fnNodes.get(fnName) || fnNodes.get(`s${idx + 1}`) || null,
        inlineFnNode,
      });
    });
  } else {
    // Fallback if SCENES array was omitted
    for (let i = 1; i <= 24; i++) {
      const name = `s${i}`;
      const fn = fnNodes.get(name);
      if (!fn) continue;
      scenes.push({
        index: scenes.length,
        label: `Cảnh ${scenes.length + 1}`,
        labelNode: null,
        origDur: 4,
        durNode: null,
        mode: '2d',
        fnName: name,
        fnNode: fn,
      });
    }
  }

  return { scenes, fnNodes };
}

function buildValidModelSet(projectDir = null) {
  try {
    const models = listAvailableModels(projectDir);
    const set = new Set();
    for (const m of models || []) {
      if (m?.id) set.add(String(m.id));
    }
    return set;
  } catch {
    return new Set();
  }
}

function guessSceneIndexFromKey(keyStr, scenesCount) {
  const m = String(keyStr || '').match(/\bs(\d+)(?:[-_:]|$)/i);
  if (m) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < scenesCount) return idx;
  }
  return -1;
}

function extractSlotsFromAst(ast, body, scenes, fnNodes, validModelIds) {
  // 1. Build UI key -> sceneIdx attribution map by scanning drawUI / model calls inside each sN
  const keyToSceneIdx = new Map();
  const fnToSceneIdx = new Map();
  const inlineFnToSceneIdx = new Map();
  for (const sc of scenes) {
    if (sc.fnName) fnToSceneIdx.set(sc.fnName, sc.index);
    if (sc.inlineFnNode) inlineFnToSceneIdx.set(sc.inlineFnNode, sc.index);
  }

  function resolveEnclosingFnName(ancestors) {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const a = ancestors[i];
      if (a.type === 'FunctionDeclaration' && a.id?.name) return a.id.name;
      if (
        (a.type === 'FunctionExpression' || a.type === 'ArrowFunctionExpression')
        && i > 0
        && ancestors[i - 1].type === 'VariableDeclarator'
        && ancestors[i - 1].id?.type === 'Identifier'
      ) {
        return ancestors[i - 1].id.name;
      }
    }
    return '';
  }

  function resolveEnclosingInlineIdx(ancestors) {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      if (inlineFnToSceneIdx.has(ancestors[i])) return inlineFnToSceneIdx.get(ancestors[i]);
    }
    return -1;
  }

  const unwrapNfcOrStringNode = (expr) => {
    let cur = expr;
    while (cur?.type === 'CallExpression' && ['nfc', 'String'].includes(getCalleeName(cur)) && cur.arguments?.length) {
      cur = cur.arguments[0];
    }
    return cur;
  };

  const detectHelperParamIndex = (fnNode, knownHelpers) => {
    if (!fnNode || !Array.isArray(fnNode.params) || !fnNode.body) return -1;
    const paramIdxByName = new Map();
    fnNode.params.forEach((p, idx) => {
      if (p?.type === 'Identifier') paramIdxByName.set(p.name, idx);
    });
    if (!paramIdxByName.size) return -1;
    let foundIdx = -1;
    walkAst(fnNode.body, (inner) => {
      if (foundIdx >= 0 || inner.type !== 'CallExpression') return;
      const callee = getCalleeName(inner);
      const targetArg = knownHelpers?.has(callee)
        ? knownHelpers.get(callee)
        : (TEXT_CALL_NAMES.has(callee) ? 0 : -1);
      if (targetArg < 0 || !inner.arguments?.[targetArg]) return;
      const argRoot = unwrapNfcOrStringNode(inner.arguments[targetArg]);
      if (argRoot?.type === 'Identifier' && paramIdxByName.has(argRoot.name)) {
        foundIdx = paramIdxByName.get(argRoot.name);
      } else if (argRoot?.type === 'BinaryExpression' && argRoot.operator === '+') {
        const leftId = unwrapNfcOrStringNode(argRoot.left);
        const rightId = unwrapNfcOrStringNode(argRoot.right);
        if (leftId?.type === 'Identifier' && paramIdxByName.has(leftId.name)) foundIdx = paramIdxByName.get(leftId.name);
        else if (rightId?.type === 'Identifier' && paramIdxByName.has(rightId.name)) foundIdx = paramIdxByName.get(rightId.name);
      }
    });
    return foundIdx;
  };

  const localTextHelpers = new Map(); // `${sceneIdx}:${name}` -> paramIdx
  const globalTextHelpers = new Map(); // `${name}` -> paramIdx

  // Pass 1: discover UI/chart keys used inside each scene function & text wrapper helpers
  walkAst(ast, (node, ancestors) => {
    const fnName = resolveEnclosingFnName(ancestors);
    const sIdx = fnToSceneIdx.has(fnName) ? fnToSceneIdx.get(fnName) : resolveEnclosingInlineIdx(ancestors);

    if (node.type === 'FunctionDeclaration' && node.id?.name && !fnToSceneIdx.has(node.id.name)) {
      const pIdx = detectHelperParamIndex(node, globalTextHelpers);
      if (pIdx >= 0) {
        if (sIdx >= 0) localTextHelpers.set(`${sIdx}:${node.id.name}`, pIdx);
        else if (ancestors.length === 1) globalTextHelpers.set(node.id.name, pIdx);
      }
    } else if (
      node.type === 'VariableDeclarator'
      && node.id?.type === 'Identifier'
      && node.init
      && (node.init.type === 'FunctionExpression' || node.init.type === 'ArrowFunctionExpression')
      && !fnToSceneIdx.has(node.id.name)
    ) {
      const pIdx = detectHelperParamIndex(node.init, globalTextHelpers);
      if (pIdx >= 0) {
        if (sIdx >= 0) localTextHelpers.set(`${sIdx}:${node.id.name}`, pIdx);
        else if (ancestors.length <= 2) globalTextHelpers.set(node.id.name, pIdx);
      }
    }

    if (node.type !== 'CallExpression') return;
    if (sIdx < 0) return;
    const chain = getFullCalleeChain(node);

    if (/(?:drawUI|kit\.ui|model|drawModel|chart|drawChart)$/i.test(chain) && isSimpleStringNode(node.arguments?.[0])) {
      const key = readSimpleStringNode(node.arguments[0]);
      if (key && !keyToSceneIdx.has(key)) keyToSceneIdx.set(key, sIdx);
    }
  });

  // Helper to attribute an arbitrary AST node to a scene index
  function findUiRegistrationKey(ancestors) {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const a = ancestors[i];
      if (a.type === 'CallExpression') {
        const chain = getFullCalleeChain(a);
        const cname = getCalleeName(a);
        if ((chain.startsWith('V.kit.') || chain.startsWith('V.model') || chain.startsWith('V.chart') || UI_SETUP_CALL_NAMES.has(cname)) && isSimpleStringNode(a.arguments?.[0])) {
          return readSimpleStringNode(a.arguments[0]);
        }
      }
    }
    return '';
  }

  function resolveSceneIdx(ancestors) {
    const fnName = resolveEnclosingFnName(ancestors);
    if (fnToSceneIdx.has(fnName)) return fnToSceneIdx.get(fnName);
    const setupMatch = /^setup(\d+)$/.exec(fnName);
    if (setupMatch) {
      const setupIdx = Number(setupMatch[1]) - 1;
      if (setupIdx >= 0 && setupIdx < scenes.length) return setupIdx;
    }
    const inlineIdx = resolveEnclosingInlineIdx(ancestors);
    if (inlineIdx >= 0) return inlineIdx;
    const uiKey = findUiRegistrationKey(ancestors);
    if (uiKey) {
      if (keyToSceneIdx.has(uiKey)) return keyToSceneIdx.get(uiKey);
      const guessed = guessSceneIndexFromKey(uiKey, scenes.length);
      if (guessed >= 0) return guessed;
    }
    return -1;
  }

  const occupied = [];
  function isRangeOccupied(start, end) {
    for (const [a, b] of occupied) {
      if (start < b && end > a) return true;
    }
    return false;
  }
  function claimRange(start, end) {
    occupied.push([start, end]);
  }

  const slots = [];
  const modelGroups = new Map(); // `${sceneIdx}:${modelId}` -> slot object
  const seenOffsets = new Set();
  const perSceneCounter = new Map();
  const pendingMeasureTexts = [];

  function nextSlotId(sceneIdx, role) {
    const prefix = sceneIdx >= 0 ? `s${sceneIdx + 1}` : 'global';
    const key = `${prefix}_${role}`;
    const n = (perSceneCounter.get(key) || 0) + 1;
    perSceneCounter.set(key, n);
    return `${key}_${n}`;
  }

  function addModelOccurrence(sceneIdx, modelId, node, affixes = null) {
    if (seenOffsets.has(node.start) || isRangeOccupied(node.start, node.end)) return;
    const key = `${sceneIdx}:${modelId}`;
    let slot = modelGroups.get(key);
    if (!slot) {
      slot = {
        id: nextSlotId(sceneIdx, 'model3d'),
        sceneIdx,
        kind: 'model3d',
        role: 'model3d',
        label: sceneIdx >= 0 ? `Mô hình 3D (${scenes[sceneIdx]?.label || `Cảnh ${sceneIdx + 1}`})` : 'Mô hình 3D',
        defaultValue: modelId,
        maxChars: 64,
        occurrences: [],
      };
      modelGroups.set(key, slot);
      slots.push(slot);
    }
    seenOffsets.add(node.start);
    claimRange(node.start, node.end);
    slot.occurrences.push({
      start: node.start,
      end: node.end,
      ...(affixes?.prefix ? { prefix: affixes.prefix } : {}),
      ...(affixes?.suffix ? { suffix: affixes.suffix } : {}),
    });
  }

  function addSimpleSlot({ sceneIdx, kind, role, label, defaultValue, node, maxChars }) {
    if (seenOffsets.has(node.start) || isRangeOccupied(node.start, node.end)) return;
    seenOffsets.add(node.start);
    claimRange(node.start, node.end);
    slots.push({
      id: nextSlotId(sceneIdx, role),
      sceneIdx,
      kind,
      role,
      label,
      defaultValue,
      maxChars,
      occurrences: [{ start: node.start, end: node.end }],
    });
  }

  function isLayoutExpr(expr) {
    if (!expr) return true;
    const re = /^(?:[xywhrRUWH]|c[xy]|p[xy]|n[xy]|t[xy]|rad|size|bigSize|width|height|TAU|PI|deg|angle|dur|fps|fontSize|lineWidth)$/i;
    if (expr.type === 'Identifier') return re.test(expr.name);
    if (expr.type === 'MemberExpression' && !expr.computed && expr.property?.type === 'Identifier') {
      return re.test(expr.property.name);
    }
    return false;
  }

  function isTextDrawCall(callNode, sceneIdx) {
    if (!callNode || callNode.type !== 'CallExpression') return null;
    const callee = getCalleeName(callNode);
    const localKey = `${sceneIdx}:${callee}`;
    if (localTextHelpers.has(localKey)) {
      return { callee, expectedArgIdx: localTextHelpers.get(localKey), allowStatSecond: false };
    }
    if (globalTextHelpers.has(callee)) {
      return { callee, expectedArgIdx: globalTextHelpers.get(callee), allowStatSecond: false };
    }
    if (TEXT_CALL_NAMES.has(callee)) {
      return { callee, expectedArgIdx: 0, allowStatSecond: callee === 'stat' };
    }
    return null;
  }

  function resolveCallContext(node, ancestors) {
    let effNode = node;
    let depth = ancestors.length - 1;
    let effParent = ancestors[depth];
    while (
      effParent?.type === 'CallExpression'
      && ['nfc', 'String'].includes(getCalleeName(effParent))
      && effParent.arguments?.[0] === effNode
      && depth >= 1
    ) {
      effNode = effParent;
      depth -= 1;
      effParent = ancestors[depth];
    }
    return { effNode, effParent, depth };
  }

  // Pass 2: walk AST to extract model3d, text, and data number slots
  walkAst(ast, (node, ancestors) => {
    const parent = ancestors[ancestors.length - 1];
    if (!parent) return;

    // Exclude SCENES declaration metadata itself (managed dynamically by duration/title)
    for (const anc of ancestors) {
      if (anc.type === 'VariableDeclarator' && anc.id?.name === 'SCENES') return;
    }

    // Never touch property keys or import/export paths or directives
    if (parent.type === 'Property' && parent.key === node && !parent.computed) return;
    if (parent.type === 'ExpressionStatement' && parent.directive) return;
    if (parent.type === 'AssignmentExpression' && parent.left?.type === 'MemberExpression') {
      const propName = !parent.left.computed && parent.left.property?.type === 'Identifier'
        ? parent.left.property.name
        : '';
      if (STYLE_ASSIGN_PROPS.has(propName)) return;
    }

    const sceneIdx = resolveSceneIdx(ancestors);

    // 1. Model 3D string matching an installed .glb asset ID (bare id or path/.../<id>.glb)
    if (isSimpleStringNode(node) && validModelIds.size > 0) {
      const strVal = readSimpleStringNode(node).trim();
      if (validModelIds.has(strVal)) {
        addModelOccurrence(sceneIdx, strVal, node);
        return;
      }
      const glbMatch = /^((?:\.?\/)?(?:[\w.-]+\/)*)([a-z0-9-]+)(\.glb)$/i.exec(strVal);
      if (glbMatch && validModelIds.has(glbMatch[2])) {
        addModelOccurrence(sceneIdx, glbMatch[2], node, { prefix: glbMatch[1], suffix: glbMatch[3] });
        return;
      }
    }

    // 2. Number slot inside explicit data/KPI properties OR animated KPI counters inside scenes
    const numVal = extractNumericLiteral(node);
    if (
      numVal !== null
      && parent.type === 'Property'
      && parent.value === node
      && !isInsideStyleObject(ancestors)
    ) {
      const propKey = getPropKeyName(parent);
      if (propKey && NUMBER_PROP_KEYS.has(propKey)) {
        const isYearOrMetric = propKey === 'year' || Math.abs(numVal) >= 2 || (numVal > 0 && numVal < 1);
        if (isYearOrMetric && numVal !== 0 && numVal !== 1) {
          addSimpleSlot({
            sceneIdx,
            kind: 'number',
            role: propKey,
            label: `${propKey} (${sceneIdx >= 0 ? `Cảnh ${sceneIdx + 1}` : 'Chung'})`,
            defaultValue: numVal,
            node,
            maxChars: 20,
          });
          return;
        }
      }
    }
    if (
      numVal !== null
      && sceneIdx >= 0
      && Math.abs(numVal) >= 2
      && parent.type === 'BinaryExpression'
      && parent.operator === '*'
      && ancestors.length >= 2
      && !isInsideStyleObject(ancestors)
    ) {
      const otherOperand = parent.left === node ? parent.right : parent.left;
      const callAnc = ancestors[ancestors.length - 2];
      const callName = callAnc?.type === 'CallExpression' ? getCalleeName(callAnc) : '';
      const aboveCall = ancestors[ancestors.length - 3];
      const notDivScale = !(aboveCall?.type === 'BinaryExpression' && aboveCall.operator === '/');
      if (
        !isLayoutExpr(otherOperand)
        && ['round', 'floor', 'ceil', 'toFixed'].includes(callName)
        && callAnc.arguments?.[0] === parent
        && notDivScale
      ) {
        let inKpiTextCtx = false;
        for (let k = ancestors.length - 3; k >= Math.max(0, ancestors.length - 6); k--) {
          const anc = ancestors[k];
          if (anc.type === 'CallExpression') {
            if (isTextDrawCall(anc, sceneIdx) || ['nfc', 'String'].includes(getCalleeName(anc))) {
              inKpiTextCtx = true;
              break;
            }
          } else if (
            anc.type === 'VariableDeclarator'
            && anc.id?.type === 'Identifier'
            && /^(?:num|val|kpi|count|stat|score|pct|display|label|text|str)/i.test(anc.id.name)
          ) {
            inKpiTextCtx = true;
            break;
          }
        }
        if (inKpiTextCtx) {
          addSimpleSlot({
            sceneIdx,
            kind: 'number',
            role: 'counter',
            label: `KPI số (Cảnh ${sceneIdx + 1})`,
            defaultValue: numVal,
            node,
            maxChars: 20,
          });
          return;
        }
      }
    }
    // Avoid visiting the inner Literal of a UnaryExpression if UnaryExpression was already captured
    if (parent.type === 'UnaryExpression' && seenOffsets.has(parent.start)) return;

    // 3. Text slots (only inside scene functions OR registered UI/chart setup calls for scenes)
    if (!isSimpleStringNode(node)) return;
    if (sceneIdx < 0) return;

    const rawText = readSimpleStringNode(node);
    const { effNode, effParent, depth } = resolveCallContext(node, ancestors);

    // Queue measureText('...') / measureText(nfc('...')) for lockstep pairing with same-scene text slots
    if (
      effParent?.type === 'CallExpression'
      && getCalleeName(effParent) === 'measureText'
      && effParent.arguments?.[0] === effNode
    ) {
      pendingMeasureTexts.push({ sceneIdx, text: rawText, node });
      return;
    }

    // First arg of V.kit.drawUI('s1-hero'), V.model('s1-coin', ...), V.chart('s1-speed', ...) is an internal key -> NEVER replace!
    if (effParent?.type === 'CallExpression') {
      const chain = getFullCalleeChain(effParent);
      const argIdx = effParent.arguments.indexOf(effNode);
      if ((chain.startsWith('V.kit.') || chain.startsWith('V.model') || chain.startsWith('V.chart')) && argIdx === 0) {
        return;
      }
    }

    // Case A: Property value for UI/chart text prop (e.g. { title: "...", takeaway: "..." })
    if (parent.type === 'Property' && parent.value === node) {
      const propKey = getPropKeyName(parent);
      if (!propKey || SKIP_PROP_KEYS.has(propKey)) return;
      if (TEXT_PROP_KEYS.has(propKey)) {
        if (isTechnicalString(rawText, { allowShort: propKey === 'unit' || propKey === 'label' || propKey === 'prefix' || propKey === 'suffix' })) return;
        addSimpleSlot({
          sceneIdx,
          kind: 'text',
          role: propKey,
          label: propKey,
          defaultValue: rawText,
          node,
          maxChars: Math.max(12, Math.round(rawText.length * 1.45)),
        });
        return;
      }
    }

    // Case B: String literal inside a known UI text list property, V.kit UI call, or named tuple array (e.g. lanes = [['2.4', 2.4]])
    if (parent.type === 'ArrayExpression' && ancestors.length >= 2) {
      const arrParent = ancestors[ancestors.length - 2];
      const propKey = arrParent?.type === 'Property' ? getPropKeyName(arrParent) : '';
      const inUiList = propKey && TEXT_LIST_PROP_KEYS.has(propKey);
      const inUiCall = arrParent?.type === 'CallExpression' && /^V\.kit\./.test(getFullCalleeChain(arrParent));
      const inTupleList = (
        arrParent?.type === 'ArrayExpression'
        && parent.elements?.[0] === node
        && ancestors.length >= 3
        && ancestors[ancestors.length - 3]?.type === 'VariableDeclarator'
        && /^(?:lanes|rows|bars|items|cards|metrics|stats|steps|bands|tiers|points|labels|cols|columns|data)$/i.test(ancestors[ancestors.length - 3].id?.name || '')
      );
      if (inUiList || inUiCall || inTupleList) {
        if (isTechnicalString(rawText, { allowShort: inTupleList })) return;
        addSimpleSlot({
          sceneIdx,
          kind: 'text',
          role: propKey || 'item',
          label: propKey ? `${propKey} item` : 'Text item',
          defaultValue: rawText,
          node,
          maxChars: Math.max(12, Math.round(rawText.length * 1.45)),
        });
        return;
      }
    }

    // Case C: Text argument to direct runtime draw calls, local text helpers (e.g. T('...')), or '+' string unit expressions
    if (effParent?.type === 'CallExpression') {
      const match = isTextDrawCall(effParent, sceneIdx);
      const argIdx = effParent.arguments.indexOf(effNode);
      if (match && (argIdx === match.expectedArgIdx || (match.allowStatSecond && argIdx === 1))) {
        if (isTechnicalString(rawText, { allowShort: true })) return;
        addSimpleSlot({
          sceneIdx,
          kind: 'text',
          role: match.callee,
          label: match.allowStatSecond && argIdx === 1 ? `${match.callee} label` : match.callee,
          defaultValue: rawText,
          node,
          maxChars: Math.max(12, Math.round(rawText.length * 1.45)),
        });
        return;
      }
    } else if (effParent?.type === 'BinaryExpression' && effParent.operator === '+') {
      let binTop = effParent;
      let binDepth = depth;
      while (binDepth >= 1 && ancestors[binDepth - 1]?.type === 'BinaryExpression' && ancestors[binDepth - 1].operator === '+') {
        binDepth -= 1;
        binTop = ancestors[binDepth];
      }
      const rootCall = binDepth >= 1 ? ancestors[binDepth - 1] : null;
      const callMatch = isTextDrawCall(rootCall, sceneIdx);
      if (
        callMatch
        && rootCall.arguments.indexOf(binTop) === callMatch.expectedArgIdx
        && /[a-zA-Z0-9\p{L}%°]/u.test(rawText)
        && !isTechnicalString(rawText, { allowShort: true })
      ) {
        addSimpleSlot({
          sceneIdx,
          kind: 'text',
          role: 'unit',
          label: 'unit',
          defaultValue: rawText,
          node,
          maxChars: Math.max(12, Math.round(rawText.length * 1.6)),
        });
        return;
      }
    }
  });

  // Pair ctx.measureText(...) occurrences lockstep with matching text slots in the same scene
  for (const mt of pendingMeasureTexts) {
    if (seenOffsets.has(mt.node.start) || isRangeOccupied(mt.node.start, mt.node.end)) continue;
    const candidates = slots.filter(
      (s) => s.kind === 'text' && s.sceneIdx === mt.sceneIdx && s.defaultValue === mt.text,
    );
    if (!candidates.length) continue;
    let best = candidates[0];
    let bestDist = Infinity;
    for (const cand of candidates) {
      const basePos = cand.occurrences[0]?.start ?? 0;
      const dist = mt.node.start >= basePos ? (mt.node.start - basePos) : (basePos - mt.node.start + 100000);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
    seenOffsets.add(mt.node.start);
    claimRange(mt.node.start, mt.node.end);
    best.occurrences.push({ start: mt.node.start, end: mt.node.end });
  }

  // Sort slots deterministically by sceneIdx then source offset
  slots.sort((a, b) => {
    const sa = a.sceneIdx < 0 ? 999 : a.sceneIdx;
    const sb = b.sceneIdx < 0 ? 999 : b.sceneIdx;
    if (sa !== sb) return sa - sb;
    return (a.occurrences[0]?.start || 0) - (b.occurrences[0]?.start || 0);
  });

  return slots;
}

const FORMAT_RATIO_LABEL = { youtube: '16:9', tiktok: '9:16', square: '1:1' };
function normalizeTemplateFormat(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return '';
  if (v === 'tiktok' || v === '9:16' || v === '9/16' || v === 'shorts' || v === 'reels' || v === 'vertical' || v === 'portrait') return 'tiktok';
  if (v === 'square' || v === 'instagram' || v === '1:1' || v === '1/1') return 'square';
  if (v === 'youtube' || v === '16:9' || v === '16/9' || v === 'landscape' || v === 'horizontal') return 'youtube';
  return '';
}

export function extractUserVideoTemplate({
  code,
  sb = {},
  tl = null,
  meta = null,
  projectId = null,
  name = '',
  description = '',
  ownerId = 'local',
  projectDir = null,
} = {}) {
  const rawBody = stripHeaderDecls(String(code || ''))
    .replace(/^[ \t]*(?:const|let|var)\s+DK\s*=[^\n]*;[ \t]*$/gm, '')
    .trim();
  if (!rawBody.trim()) {
    throw new Error('Video chưa có mã nguồn cảnh để lưu thành khuôn');
  }

  let normalizedBody = rawBody;
  try {
    const norm = normalizeSceneSetupCode(rawBody, { sb });
    if (norm?.code) normalizedBody = norm.code;
  } catch {
    // Keep stripped body if setup normalization hits an unexpected construct
  }

  let ast;
  try {
    ast = parse(normalizedBody, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch (err) {
    throw new Error(`Mã nguồn video không phân tích được AST để tạo khuôn: ${err?.message || err}`);
  }

  const { scenes, fnNodes } = parseScenesMetadata(ast);
  if (!scenes.length) {
    throw new Error('Không tìm thấy khai báo SCENES hoặc hàm cảnh (s1..sN) để lưu thành khuôn');
  }

  const validModelIds = buildValidModelSet(projectDir);
  const slots = extractSlotsFromAst(ast, normalizedBody, scenes, fnNodes, validModelIds);

  const tlScenes = Array.isArray(tl?.scenes) ? tl.scenes : [];
  const sbScenes = Array.isArray(sb?.scenes) ? sb.scenes : [];

  const sceneStarts = [];
  let accStart = 0;
  for (let i = 0; i < scenes.length; i++) {
    const scStart = Number.isFinite(Number(tlScenes[i]?.start)) ? Number(tlScenes[i].start) : accStart;
    const scDur = Number(tlScenes[i]?.dur || scenes[i]?.origDur || sbScenes[i]?.dur || 4);
    sceneStarts.push({ start: scStart, dur: scDur });
    accStart = scStart + scDur;
  }
  const templateEvents = [];
  const seenEv = new Set();
  for (const ev of (Array.isArray(tl?.events) ? tl.events : [])) {
    if (!ev?.id || seenEv.has(ev.id)) continue;
    const scIdx = Number.isInteger(ev.scene) ? ev.scene : guessSceneIndexFromKey(ev.id, scenes.length);
    if (scIdx < 0 || scIdx >= scenes.length) continue;
    const info = sceneStarts[scIdx] || { start: 0, dur: 4 };
    const origLocalT = Math.max(0, (Number(ev.t) || 0) - info.start);
    const frac = info.dur > 0 ? Math.max(0, Math.min(0.98, origLocalT / info.dur)) : 0;
    seenEv.add(ev.id);
    templateEvents.push({
      id: String(ev.id),
      scene: scIdx,
      origLocalT: Number(origLocalT.toFixed(4)),
      origDur: Number(info.dur.toFixed(4)),
      frac: Number(frac.toFixed(4)),
      ...(ev.emphasis ? { emphasis: true } : {}),
    });
  }
  const evSceneByFn = new Map(scenes.map((sc) => [sc.fnName, sc.index]));
  walkAst(ast, (node, ancestors) => {
    if (node.type !== 'CallExpression') return;
    const chain = getFullCalleeChain(node);
    if (!/(?:^|\.)(?:eventElapsed|eventTime|eventProgress|eventRemaining|hitAt|event)$/.test(chain)) return;
    if (!isSimpleStringNode(node.arguments?.[0])) return;
    const evId = readSimpleStringNode(node.arguments[0]).trim();
    if (!evId || seenEv.has(evId)) return;
    let scIdx = -1;
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const a = ancestors[i];
      if (a.type === 'FunctionDeclaration' && evSceneByFn.has(a.id?.name)) {
        scIdx = evSceneByFn.get(a.id.name);
        break;
      }
    }
    if (scIdx < 0) scIdx = guessSceneIndexFromKey(evId, scenes.length);
    if (scIdx < 0 || scIdx >= scenes.length) return;
    const info = sceneStarts[scIdx] || { start: 0, dur: 4 };
    seenEv.add(evId);
    templateEvents.push({
      id: evId,
      scene: scIdx,
      origLocalT: 0.25,
      origDur: Number(info.dur.toFixed(4)),
      frac: 0.08,
    });
  });

  const sceneGuides = scenes.map((sc, idx) => {
    const sbSc = sbScenes[idx] || {};
    const tlSc = tlScenes[idx] || {};
    const origDur = Number(tlSc.dur || sc.origDur || sbSc.dur || 4);
    const origNarration = String(sbSc.narration || sbSc.vo || tlSc.narration || '').trim();
    const targetUnits = origNarration ? Math.max(4, spokenUnits(origNarration)) : Math.max(4, Math.round(origDur * 3.8));
    const slotIds = slots.filter((s) => s.sceneIdx === idx).map((s) => s.id);

    return {
      index: idx,
      label: sc.label || sbSc.label || `Cảnh ${idx + 1}`,
      origDur: Number(origDur.toFixed(3)),
      mode: sc.mode || sbSc.mode || '2d',
      fnName: sc.fnName || `s${idx + 1}`,
      targetUnits,
      origNarration,
      slotIds,
    };
  });

  let sharedDesignSnapshot = null;
  try {
    sharedDesignSnapshot = captureDesign(sb);
  } catch {
    sharedDesignSnapshot = null;
  }

  const totalDur = Number(
    (
      tl?.total
      || sceneGuides.reduce((acc, g) => acc + (g.origDur || 4), 0)
      || sb?.duration
      || 30
    ).toFixed(2)
  );

  const dimFmt = (() => {
    const w = Number(tl?.w || meta?.w || 0);
    const h = Number(tl?.h || meta?.h || 0);
    if (w > 0 && h > 0) return h > w ? 'tiktok' : (w === h ? 'square' : 'youtube');
    return '';
  })();
  const resolvedFormat = normalizeTemplateFormat(meta?.format)
    || normalizeTemplateFormat(sb?.format)
    || normalizeTemplateFormat(tl?.format)
    || dimFmt
    || 'youtube';

  const storyboardSkeleton = {
    title: String(sb?.title || name || 'Video theo khuôn').trim(),
    format: resolvedFormat,
    duration: totalDur,
    language: String(sb?.language || 'vi'),
    ...(sb?.scriptGenre ? { scriptGenre: sb.scriptGenre } : {}),
    ...(sb?.palette ? { palette: sb.palette } : {}),
    ...(sb?.font ? { font: sb.font } : {}),
    ...(sb?.hud ? { hud: sb.hud } : {}),
    ...(sb?.finish ? { finish: sb.finish } : {}),
    ...(sb?.motion ? { motion: sb.motion } : {}),
    ...(sb?.style_id ? { style_id: sb.style_id } : {}),
    ...(sb?.style_name ? { style_name: sb.style_name } : {}),
    ...(sb?.visual_direction ? { visual_direction: sb.visual_direction } : {}),
    ...(sb?.design_system ? { design_system: sb.design_system } : {}),
    ...(Array.isArray(sb?.style_guides) ? { style_guides: sb.style_guides } : {}),
    ...(sb?.motif ? { motif: sb.motif } : {}),
    ...(sharedDesignSnapshot ? { sharedDesign: sharedDesignSnapshot } : {}),
    scenes: sceneGuides.map((g, idx) => {
      const sbSc = sbScenes[idx] || {};
      return {
        index: idx,
        label: g.label,
        dur: g.origDur,
        mode: g.mode,
        intensity: sbSc.intensity ?? 0.7,
        lead: sbSc.lead ?? 0.2,
        tail: sbSc.tail ?? 0.25,
        narration: g.origNarration,
        ...(sbSc.render_plan ? { render_plan: sbSc.render_plan } : {}),
        ...(sbSc.visual_notes ? { visual_notes: sbSc.visual_notes } : {}),
        ...(sbSc.focus ? { focus: sbSc.focus } : {}),
      };
    }),
  };

  const now = new Date().toISOString();
  const cleanTitle = String(name || sb?.title || projectId || 'Khuôn video của tôi').trim().slice(0, 80);
  const rand = crypto.randomBytes(3).toString('hex');
  const id = `utpl-${slugifyId(cleanTitle)}-${rand}`;
  const compatibility = analyzeProjectTemplateCompatibility({
    meta,
    sb,
    tl,
    codeBody: normalizedBody,
    slots,
  });

  return {
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    id,
    ownerId: String(ownerId || 'local'),
    name: cleanTitle,
    description: String(description || `${sceneGuides.length} cảnh · ${slots.length} ô nội dung (${FORMAT_RATIO_LABEL[resolvedFormat] || '16:9'})`).trim().slice(0, 220),
    sourceProjectId: projectId ? String(projectId) : null,
    sourceTitle: String(sb?.title || cleanTitle),
    format: resolvedFormat,
    language: storyboardSkeleton.language,
    duration: totalDur,
    codeBody: normalizedBody,
    slots,
    ...(templateEvents.length ? { templateEvents } : {}),
    sceneGuides,
    storyboardSkeleton,
    sharedDesignSnapshot,
    compatibility,
    createdAt: now,
    updatedAt: now,
  };
}

function formatReplacementLiteral(slot, rawValue, validModelIds) {
  if (slot.kind === 'number') {
    const parsed = Number(rawValue);
    if (Number.isFinite(parsed)) {
      return { literal: String(parsed), appliedValue: parsed };
    }
    const defNum = Number(slot.defaultValue);
    return { literal: String(Number.isFinite(defNum) ? defNum : 0), appliedValue: defNum };
  }

  if (slot.kind === 'model3d') {
    const candidate = String(rawValue ?? '').trim();
    const chosen = validModelIds.size > 0
      ? (validModelIds.has(candidate) ? candidate : (validModelIds.has(slot.defaultValue) ? slot.defaultValue : slot.defaultValue))
      : (candidate || slot.defaultValue);
    return { literal: JSON.stringify(String(chosen)), appliedValue: String(chosen) };
  }

  // Text slot
  let text = rawValue === undefined || rawValue === null ? String(slot.defaultValue ?? '') : String(rawValue);
  text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) text = String(slot.defaultValue ?? '');
  const hardLimit = Math.max(16, Math.round((slot.maxChars || 40) * 1.25));
  if (text.length > hardLimit) {
    text = `${text.slice(0, hardLimit - 1).trim()}…`;
  }
  return { literal: JSON.stringify(text), appliedValue: text };
}

function applyOrderedEdits(source, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = source;
  let lastStart = Infinity;
  for (const e of sorted) {
    if (e.start < 0 || e.end > out.length || e.start > e.end) {
      throw new Error(`Offset slot không hợp lệ: [${e.start}, ${e.end}]`);
    }
    if (e.end > lastStart) {
      throw new Error(`Phát hiện xung đột offset khi thay thế khuôn: [${e.start}, ${e.end}] >= ${lastStart}`);
    }
    out = out.slice(0, e.start) + e.code + out.slice(e.end);
    lastStart = e.start;
  }
  return out;
}

export function compileUserTemplate({
  template,
  sb = {},
  tl = null,
  slotValues = {},
  projectDir = null,
} = {}) {
  if (!template?.codeBody) {
    throw new Error('Khuôn video thiếu codeBody để biên dịch');
  }

  const validModelIds = buildValidModelSet(projectDir);
  const slotEdits = [];
  const appliedSlots = {};
  let replacedSlots = 0;

  for (const slot of template.slots || []) {
    const hasCustom = Object.prototype.hasOwnProperty.call(slotValues || {}, slot.id)
      && slotValues[slot.id] !== undefined
      && slotValues[slot.id] !== null;
    const rawVal = hasCustom ? slotValues[slot.id] : slot.defaultValue;
    const { literal, appliedValue } = formatReplacementLiteral(slot, rawVal, validModelIds);
    appliedSlots[slot.id] = appliedValue;
    if (hasCustom && String(appliedValue) !== String(slot.defaultValue)) replacedSlots++;

    for (const occ of slot.occurrences || []) {
      const occCode = (occ.prefix || occ.suffix)
        ? JSON.stringify(`${occ.prefix || ''}${appliedValue}${occ.suffix || ''}`)
        : literal;
      slotEdits.push({ start: occ.start, end: occ.end, code: occCode });
    }
  }

  const stage1Code = applyOrderedEdits(template.codeBody, slotEdits);

  // Re-parse AST so duration updates and t-scaling offsets match stage1Code accurately
  let ast;
  try {
    ast = parse(stage1Code, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch (err) {
    throw new Error(`Biên dịch slot khuôn video thất bại (AST parse): ${err?.message || err}`);
  }

  const { scenes } = parseScenesMetadata(ast);
  const tlScenes = Array.isArray(tl?.scenes) ? tl.scenes : [];
  const sbScenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
  const guides = Array.isArray(template.sceneGuides) ? template.sceneGuides : [];

  const timeEdits = [];
  let scaledScenes = 0;

  scenes.forEach((sc, idx) => {
    const guide = guides[idx];
    const origDur = Number(guide?.origDur || sc.origDur || 4);
    const targetDurRaw = Number(tlScenes[idx]?.dur || sbScenes[idx]?.dur || origDur);
    const newDur = targetDurRaw > 0.2 ? targetDurRaw : origDur;

    if (sc.durNode) {
      timeEdits.push({
        start: sc.durNode.start,
        end: sc.durNode.end,
        code: String(Number(newDur.toFixed(3))),
      });
    }

    const newLabel = sbScenes[idx]?.label || tlScenes[idx]?.label;
    if (sc.labelNode && typeof newLabel === 'string' && newLabel.trim() && newLabel.trim() !== sc.label) {
      timeEdits.push({
        start: sc.labelNode.start,
        end: sc.labelNode.end,
        code: JSON.stringify(newLabel.trim().slice(0, 64)),
      });
    }

    if (sc.fnNode && sc.fnNode.body?.type === 'BlockStatement' && origDur > 0 && newDur > 0 && Math.abs(newDur - origDur) > 0.02) {
      const params = sc.fnNode.params || [];
      const paramT = (params.length === 1 && params[0]?.type === 'Identifier')
        ? params[0].name
        : (params.find((p) => p?.type === 'Identifier' && p.name === 't')?.name
          || (params[1]?.type === 'Identifier' ? params[1].name : (params[0]?.type === 'Identifier' ? params[0].name : 't')));
      const bodyBlock = sc.fnNode.body;
      let insertPos = bodyBlock.start + 1;
      const firstStmt = bodyBlock.body?.[0];
      if (firstStmt?.type === 'ExpressionStatement' && firstStmt.directive) {
        insertPos = firstStmt.end;
      }
      const scaleStmt = ` ${paramT} = ${paramT} * (${Number(origDur.toFixed(4))} / ${Number(newDur.toFixed(4))});`;
      timeEdits.push({ start: insertPos, end: insertPos, code: scaleStmt });
      scaledScenes++;
    }
  });

  let finalCode = applyOrderedEdits(stage1Code, timeEdits);
  try {
    const norm = normalizeSceneSetupCode(finalCode, { sb });
    if (norm?.code) finalCode = norm.code;
  } catch {
    // Keep time-scaled code if setup normalizer returns no changes
  }

  try {
    parse(finalCode, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch (err) {
    throw new Error(`Mã nguồn khuôn video sau co giãn thời lượng không hợp lệ: ${err?.message || err}`);
  }

  return {
    code: finalCode,
    appliedSlots,
    stats: {
      replacedSlots,
      scaledScenes,
      totalScenes: scenes.length,
    },
  };
}

export function buildUserTemplateFillPrompt({
  template,
  brief = '',
  research = null,
  documentsContext = '',
  language = '',
  noTts = false,
  projectDir = null,
  brandKit = null,
} = {}) {
  const lang = (language || template?.language || 'vi').toLowerCase().startsWith('en') ? 'en' : 'vi';
  const validModels = listAvailableModels(projectDir);
  const modelListText = validModels.length
    ? validModels.slice(0, 40).map((m) => `- "${m.id}": ${m.name || m.id}${m.category ? ` [${m.category}]` : ''}`).join('\n')
    : '(Không có mô hình 3D cục bộ — giữ nguyên giá trị defaultValue cho slot model3d)';

  const sceneSpec = (template.sceneGuides || []).map((g, i) => ({
    index: i,
    origLabel: g.label,
    origDur: g.origDur,
    mode: g.mode,
    targetUnits: noTts ? 0 : g.targetUnits,
    origNarrationExample: g.origNarration ? g.origNarration.slice(0, 160) : '',
  }));

  const slotSpec = (template.slots || []).map((s) => ({
    id: s.id,
    sceneIndex: s.sceneIdx,
    kind: s.kind,
    role: s.role,
    defaultValue: s.defaultValue,
    maxChars: s.maxChars,
  }));

  const system = lang === 'en'
    ? [
        'You are an expert motion video creative director cloning an approved video template.',
        'Your ONLY job is to adapt the copy, narration (if enabled), 3D model IDs, and data KPIs into the exact existing template slots for the user\'s new brief.',
        'STRICT RULES:',
        '1. Return ONLY a single valid JSON object matching { "title": string, "scenes": [...], "slotValues": { ... } }.',
        '2. `scenes` MUST have the EXACT same length and order as the template `scenes`.',
        noTts
          ? '3. Audio is DISABLED (noTts=true): set every scene `narration` to "" (empty string).'
          : '3. Match each scene `narration` spoken length closely to `targetUnits` (±20%) so voiceover fits the visual timing seamlessly.',
        '4. For every slot in `slots`, obey `maxChars` strictly so UI cards and badges never overflow.',
        '5. For `kind: "model3d"` slots, ONLY pick an exact ID from the Installed 3D Models list (or keep `defaultValue`). Never invent model IDs.',
        '6. For `kind: "number"` slots, output a JSON number matching the metric/scale appropriate for the new brief.',
        '7. Fill EVERY single `slotId` in `TEMPLATE SLOTS TO FILL` whose `defaultValue` refers to the old topic, product, unit, or KPI numbers — never leave source-topic words or metrics unreplaced.',
      ].join('\n')
    : [
        'Bạn là đạo diễn sáng tạo video chuyên nghiệp đang NHÂN BẢN nội dung mới từ một KHUÔN VIDEO có sẵn.',
        'Nhiệm vụ DUY NHẤT của bạn là điền tiêu đề, lời bình từng cảnh (nếu bật voice) và giá trị mới vào đúng từng ô (slot) của khuôn cho chủ đề mới.',
        'LUẬT BẮT BUỘC:',
        '1. CHỈ trả về duy nhất 1 object JSON hợp lệ theo dạng { "title": string, "scenes": [...], "slotValues": { ... } }.',
        '2. Mảng `scenes` PHẢI giữ ĐÚNG số lượng và thứ tự các cảnh của khuôn.',
        noTts
          ? '3. Video KHÔNG bật giọng đọc (noTts=true): để `"narration": ""` ở mọi cảnh.'
          : '3. Lời bình (`narration`) từng cảnh phải bám sát `targetUnits` (±20%) để nhịp đọc khớp khít với animation sẵn có.',
        '4. Mọi giá trị trong `slotValues` PHẢI tôn trọng `maxChars` để chữ không bị tràn khung thẻ UI.',
        '5. Với slot `"kind": "model3d"`, CHỈ ĐƯỢC chọn đúng `id` có trong danh sách Mô hình 3D hợp lệ (hoặc giữ `defaultValue`). Tuyệt đối không tự bịa ID.',
        '6. Với slot `"kind": "number"`, trả về giá trị số hợp lệ (JSON number).',
        '7. BẮT BUỘC điền giá trị mới cho TẤT CẢ mọi `slotId` trong `TEMPLATE SLOTS TO FILL` mang chữ, đơn vị hoặc con số của chủ đề cũ — tuyệt đối không bỏ sót chữ hoặc số liệu của video gốc.',
      ].join('\n');

  const researchSnippet = research
    ? `\nResearch / Facts:\n${typeof research === 'string' ? research : JSON.stringify(research).slice(0, 2000)}`
    : '';
  const docsSnippet = documentsContext
    ? `\nAttached User Documents:\n${String(documentsContext).slice(0, 2500)}`
    : '';

  const brandBlock = brandKit ? brandVoicePromptBlock(brandKit, { language: lang }) : '';
  const prompt = [
    `NEW BRIEF (${lang.toUpperCase()}):\n${String(brief || '').trim()}`,
    brandBlock,
    researchSnippet,
    docsSnippet,
    `\nTEMPLATE SUMMARY: "${template.name}" (${template.format}, ${sceneSpec.length} scenes)`,
    `\nTEMPLATE SCENES:\n${JSON.stringify(sceneSpec, null, 2)}`,
    `\nTEMPLATE SLOTS TO FILL:\n${JSON.stringify(slotSpec, null, 2)}`,
    `\nINSTALLED 3D MODELS:\n${modelListText}`,
    `\nOUTPUT JSON SHAPE:\n{\n  "title": "...",\n  "scenes": [{ "index": 0, "label": "...", "narration": "..." }],\n  "slotValues": { "<slotId>": "..." }\n}`,
  ].filter(Boolean).join('\n');

  return { system, prompt };
}

export function parseUserTemplateFillResponse(raw, template, { noTts = false, projectDir = null, fallbackBrief = '' } = {}) {
  const validModelIds = buildValidModelSet(projectDir);
  let obj = raw;
  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const slice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
    obj = JSON.parse(slice);
  }
  if (!obj || typeof obj !== 'object') {
    throw new Error('Model không trả về JSON hợp lệ khi điền khuôn video');
  }

  const guides = Array.isArray(template?.sceneGuides) ? template.sceneGuides : [];
  const rawScenes = Array.isArray(obj.scenes) ? obj.scenes : [];
  const scenes = guides.map((g, idx) => {
    const match = rawScenes.find((s) => Number(s?.index) === idx) || rawScenes[idx] || {};
    const label = String(match.label || g.label || `Cảnh ${idx + 1}`).trim().slice(0, 64);
    const narration = noTts ? '' : String(match.narration ?? g.origNarration ?? '').trim();
    return {
      index: idx,
      label,
      dur: g.origDur,
      mode: g.mode,
      narration,
    };
  });

  const rawSlots = obj.slotValues && typeof obj.slotValues === 'object' ? obj.slotValues : {};
  const slotValues = {};
  for (const slot of template?.slots || []) {
    const provided = Object.prototype.hasOwnProperty.call(rawSlots, slot.id) ? rawSlots[slot.id] : slot.defaultValue;
    const { appliedValue } = formatReplacementLiteral(slot, provided, validModelIds);
    slotValues[slot.id] = appliedValue;
  }

  const title = String(obj.title || fallbackBrief || template?.name || 'Video từ khuôn')
    .replace(/\r?\n+/g, ' ')
    .trim()
    .slice(0, 80);

  return { title, scenes, slotValues };
}

export function userTemplateRemixContext(template) {
  if (!template) return '';
  const guides = Array.isArray(template.sceneGuides) ? template.sceneGuides : [];
  const slots = Array.isArray(template.slots) ? template.slots : [];
  const sceneLines = guides.map((g, i) => {
    const slotCount = slots.filter((s) => s.sceneIdx === i).length;
    return `  ${i + 1}. "${g.label}" (${g.origDur}s · mode=${g.mode}${slotCount ? ` · ${slotCount} slots` : ''})${g.origNarration ? ` — VD nhịp: "${g.origNarration.slice(0, 90)}"` : ''}`;
  }).join('\n');
  return [
    '\nREMIX FROM USER TEMPLATE (ADAPTIVE MODE):',
    `Template "${template.name}" (${template.format}, ~${template.duration}s, ${guides.length} scenes):`,
    'Preserve the overall visual style, color palette, typography, card/diagram rhythm, and quality standard of the saved template while freely adapting scene details/pacing for the new brief.',
    sceneLines ? `Reference scene structure:\n${sceneLines}` : '',
  ].filter(Boolean).join('\n');
}

export class UserTemplateStore {
  constructor(projectsDir, { r2Storage = null, projectDir = null } = {}) {
    this.projectsDir = projectsDir;
    this.rootDir = path.join(projectsDir, '.user-templates');
    this.r2Storage = r2Storage || null;
    this.projectDir = projectDir || null;
    this._loadedScopes = new Set();
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  initCloudSync(r2Storage) {
    this.r2Storage = r2Storage || null;
  }

  _scopeDir(ownerId) {
    const dir = path.join(this.rootDir, sanitizeScope(ownerId));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  _filePath(ownerId, id) {
    const safeId = String(id || '').replace(/[^a-zA-Z0-9._-]+/g, '_');
    return path.join(this._scopeDir(ownerId), `${safeId}.json`);
  }

  _r2Key(ownerId, rel) {
    return `user-templates/${sanitizeScope(ownerId)}/${rel}`;
  }

  summarize(tpl) {
    if (!tpl) return null;
    const slots = Array.isArray(tpl.slots) ? tpl.slots : [];
    const guides = Array.isArray(tpl.sceneGuides) ? tpl.sceneGuides : [];
    const textSlotCount = slots.filter((s) => s.kind === 'text').length;
    const numberSlotCount = slots.filter((s) => s.kind === 'number').length;
    const modelSlotCount = slots.filter((s) => s.kind === 'model3d').length;
    return {
      schemaVersion: tpl.schemaVersion || TEMPLATE_SCHEMA_VERSION,
      id: tpl.id,
      ownerId: tpl.ownerId,
      name: tpl.name,
      description: tpl.description || '',
      sourceProjectId: tpl.sourceProjectId || null,
      sourceTitle: tpl.sourceTitle || tpl.name,
      format: normalizeTemplateFormat(tpl.format) || 'youtube',
      language: tpl.language || 'vi',
      duration: tpl.duration || 0,
      sceneCount: guides.length,
      slotCount: slots.length,
      textSlotCount,
      numberSlotCount,
      modelSlotCount,
      palette: tpl.sharedDesignSnapshot?.palette || null,
      styleName: tpl.sharedDesignSnapshot?.style_name || tpl.sharedDesignSnapshot?.style_id || null,
      compatibility: tpl.compatibility || analyzeProjectTemplateCompatibility({
        meta: { format: tpl.format },
        sb: tpl.storyboardSkeleton,
        codeBody: tpl.codeBody,
        slots,
      }),
      previewSlots: slots
        .filter((s) => s.kind === 'text' || s.kind === 'model3d')
        .slice(0, 6)
        .map((s) => ({
          id: s.id,
          sceneIdx: s.sceneIdx,
          kind: s.kind,
          label: s.label,
          defaultValue: String(s.defaultValue || '').slice(0, 60),
        })),
      createdAt: tpl.createdAt,
      updatedAt: tpl.updatedAt,
    };
  }

  async _syncScopeIndex(ownerId) {
    if (!this.r2Storage?.isConfigured?.()) return;
    const scopeDir = this._scopeDir(ownerId);
    const ids = fs.readdirSync(scopeDir)
      .filter((f) => f.endsWith('.json') && f !== 'index.json')
      .map((f) => f.slice(0, -5));
    try {
      await this.r2Storage.uploadJson(this._r2Key(ownerId, 'index.json'), { ids, updatedAt: new Date().toISOString() });
    } catch {
      // Non-fatal background cloud sync
    }
  }

  async ensureScopeLoaded(ownerId) {
    const scope = sanitizeScope(ownerId);
    if (this._loadedScopes.has(scope)) return;
    this._loadedScopes.add(scope);
    if (!this.r2Storage?.isConfigured?.()) return;
    try {
      const idxDoc = await this.r2Storage.downloadJson(this._r2Key(ownerId, 'index.json'), { retries: 1, timeoutMs: 12000 });
      const ids = Array.isArray(idxDoc?.ids) ? idxDoc.ids : [];
      const scopeDir = this._scopeDir(ownerId);
      for (const id of ids) {
        const localFile = this._filePath(ownerId, id);
        if (fs.existsSync(localFile)) continue;
        const tpl = await this.r2Storage.downloadJson(this._r2Key(ownerId, `${id}.json`), { retries: 1, timeoutMs: 12000 });
        if (tpl && tpl.id) {
          fs.mkdirSync(scopeDir, { recursive: true });
          fs.writeFileSync(localFile, JSON.stringify(tpl, null, 2));
        }
      }
    } catch {
      // Fall back to local disk silently
    }
  }

  _readAllInScopeDir(scopeDir) {
    if (!fs.existsSync(scopeDir)) return [];
    const out = [];
    for (const f of fs.readdirSync(scopeDir)) {
      if (!f.endsWith('.json') || f === 'index.json') continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(scopeDir, f), 'utf8'));
        if (parsed?.id) out.push(parsed);
      } catch {
        // Ignore corrupt JSON file
      }
    }
    return out;
  }

  async list({ ownerId = 'local', isAdmin = false } = {}) {
    await this.ensureScopeLoaded(ownerId);
    const items = [];
    if (isAdmin) {
      for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        for (const tpl of this._readAllInScopeDir(path.join(this.rootDir, entry.name))) {
          items.push(this.summarize(tpl));
        }
      }
    } else {
      const scopeDir = this._scopeDir(ownerId);
      for (const tpl of this._readAllInScopeDir(scopeDir)) {
        if (!tpl.ownerId || String(tpl.ownerId) === String(ownerId) || String(tpl.ownerId) === 'local') {
          items.push(this.summarize(tpl));
        }
      }
    }
    items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    return items;
  }

  _locateFileById(id, ownerId = null) {
    const safeId = String(id || '').replace(/[^a-zA-Z0-9._-]+/g, '_');
    if (ownerId) {
      const direct = this._filePath(ownerId, safeId);
      if (fs.existsSync(direct)) return direct;
    }
    if (!fs.existsSync(this.rootDir)) return null;
    for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const cand = path.join(this.rootDir, entry.name, `${safeId}.json`);
      if (fs.existsSync(cand)) return cand;
    }
    return null;
  }

  async get(id, { ownerId = null, isAdmin = false } = {}) {
    if (ownerId) await this.ensureScopeLoaded(ownerId);
    let file = this._locateFileById(id, ownerId);
    if (!file && ownerId && this.r2Storage?.isConfigured?.()) {
      try {
        const tpl = await this.r2Storage.downloadJson(this._r2Key(ownerId, `${id}.json`), { retries: 1, timeoutMs: 12000 });
        if (tpl?.id) {
          file = this._filePath(ownerId, tpl.id);
          fs.writeFileSync(file, JSON.stringify(tpl, null, 2));
        }
      } catch {
        // Ignore R2 miss
      }
    }
    if (!file || !fs.existsSync(file)) return null;
    const tpl = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isAdmin && ownerId && tpl.ownerId && String(tpl.ownerId) !== String(ownerId)) {
      const err = new Error('Bạn không có quyền truy cập khuôn video này');
      err.status = 403;
      throw err;
    }
    return tpl;
  }

  async save(tpl) {
    if (!tpl?.id) throw new Error('Template thiếu ID');
    const ownerId = tpl.ownerId || 'local';
    const file = this._filePath(ownerId, tpl.id);
    fs.writeFileSync(file, JSON.stringify(tpl, null, 2));
    if (this.r2Storage?.isConfigured?.()) {
      try {
        await this.r2Storage.uploadJson(this._r2Key(ownerId, `${tpl.id}.json`), tpl);
        await this._syncScopeIndex(ownerId);
      } catch {
        // Non-fatal cloud sync
      }
    }
    return this.summarize(tpl);
  }

  async saveFromBundle({ code, sb, tl, meta, projectId, name, description, ownerId = 'local' }) {
    const tpl = extractUserVideoTemplate({
      code,
      sb,
      tl,
      meta,
      projectId,
      name: name || meta?.title || sb?.title || projectId,
      description,
      ownerId,
      projectDir: this.projectDir,
    });
    const summary = await this.save(tpl);
    return { template: tpl, summary };
  }

  async saveFromProject(agent, projectId, { ownerId = 'local', isAdmin = false, name = '', description = '' } = {}) {
    if (!agent || !projectId) throw new Error('Thiếu projectId để lưu thành khuôn');
    const meta = agent.meta(projectId);
    if (!meta) {
      const err = new Error(`Không tìm thấy project ${projectId}`);
      err.status = 404;
      throw err;
    }
    if (!isAdmin && ownerId && meta.ownerId && String(meta.ownerId) !== String(ownerId)) {
      const err = new Error('Bạn không có quyền lưu video này thành khuôn');
      err.status = 403;
      throw err;
    }
    if (meta.mode === 'reel') {
      const err = new Error('Showreel 128 BPM không hỗ trợ lưu làm khuôn tái sử dụng.');
      err.status = 400;
      throw err;
    }
    if (meta.sceneManifestV1 === true) {
      const err = new Error('Video dạng Scene Manifest chưa hỗ trợ lưu làm khuôn.');
      err.status = 400;
      throw err;
    }
    const dir = agent.dir(projectId);
    const bodyPath = path.join(dir, 'body.js');
    const projectJsPath = path.join(dir, 'project.js');
    let code = '';
    if (typeof agent.currentBody === 'function' && (fs.existsSync(bodyPath) || fs.existsSync(projectJsPath))) {
      code = agent.currentBody(projectId);
    } else if (fs.existsSync(bodyPath)) {
      code = fs.readFileSync(bodyPath, 'utf8');
    } else if (fs.existsSync(projectJsPath)) {
      code = fs.readFileSync(projectJsPath, 'utf8');
    }
    if (!code.trim()) {
      throw new Error('Video chưa hoàn tất tạo mã nguồn để lưu thành khuôn');
    }
    const sbPath = path.join(dir, 'storyboard.json');
    const tlPath = path.join(dir, 'timeline.json');
    const sb = fs.existsSync(sbPath) ? JSON.parse(fs.readFileSync(sbPath, 'utf8')) : {};
    const tl = fs.existsSync(tlPath) ? JSON.parse(fs.readFileSync(tlPath, 'utf8')) : null;
    return this.saveFromBundle({
      code,
      sb,
      tl,
      meta,
      projectId,
      name: name || meta.title || sb.title || projectId,
      description,
      ownerId: ownerId || meta.ownerId || 'local',
    });
  }

  async update(id, patch = {}, { ownerId = null, isAdmin = false } = {}) {
    const tpl = await this.get(id, { ownerId, isAdmin });
    if (!tpl) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) {
      tpl.name = patch.name.trim().slice(0, 80);
    }
    if (typeof patch.description === 'string') {
      tpl.description = patch.description.trim().slice(0, 220);
    }
    tpl.updatedAt = new Date().toISOString();
    return this.save(tpl);
  }

  async delete(id, { ownerId = null, isAdmin = false } = {}) {
    const tpl = await this.get(id, { ownerId, isAdmin });
    if (!tpl) return false;
    const owner = tpl.ownerId || ownerId || 'local';
    const file = this._filePath(owner, tpl.id);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (this.r2Storage?.isConfigured?.()) {
      try {
        await this.r2Storage.deleteObject(this._r2Key(owner, `${tpl.id}.json`));
        await this._syncScopeIndex(owner);
      } catch {
        // Non-fatal
      }
    }
    return true;
  }
}
