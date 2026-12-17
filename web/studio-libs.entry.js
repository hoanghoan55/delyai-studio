import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { gsap } from 'gsap';
import * as d3Shape from 'd3-shape';
import * as d3Scale from 'd3-scale';
import { MotionVisualKit } from './visual-kit.js';
import { MotionMedia } from './studio-media.js';
import { drawSurface } from './studio-media-utils.js';
globalThis.MotionLibraries = {
  THREE,
  gsap,
  addons: {
    RoomEnvironment,
    GLTFLoader,
    RoundedBoxGeometry,
    EffectComposer,
    RenderPass,
    UnrealBloomPass,
    OutputPass,
    MeshoptDecoder,
  },
};
// Legacy generated scenes call the D3 scale/shape helpers directly. Ship the same local
// packages as a browser global so offline rendering and Chromium validation use the same API.
globalThis.d3 = Object.freeze({ ...d3Shape, ...d3Scale });
globalThis.MotionVisualKit = MotionVisualKit;
globalThis.MotionMedia = MotionMedia;
globalThis.MotionDrawSurface = drawSurface;
// Every timeline is sought by the video clock; there is no independent animation loop.
gsap.ticker.sleep();
