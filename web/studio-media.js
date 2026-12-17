import { HTMLLayers } from './studio-html.js';
import { VideoLayers } from './studio-video.js';
import { LottieLayers } from './studio-lottie.js';
import { ChartLayers } from './studio-charts.js';
import lottie from 'lottie-web/build/player/lottie_light_canvas.js';
export class MotionMedia {
  constructor(studio) { this.html=new HTMLLayers(studio);this.video=new VideoLayers(studio);this.lottie=new LottieLayers(studio,lottie);this.charts=new ChartLayers(studio); }
  dispose() { this.html.dispose();this.video.dispose();this.lottie.dispose();this.charts.dispose(); }
}
