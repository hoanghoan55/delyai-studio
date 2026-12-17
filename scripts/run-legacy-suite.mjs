import { spawnSync } from 'node:child_process';
import path from 'node:path';
const full = [
  "scripts/selftest-templates.mjs",
  "scripts/selftest-project-collections.mjs",
  "scripts/selftest-project-brief-intake.mjs",
  "scripts/selftest-theme-audio.mjs",
  "scripts/selftest-chat-continuation.mjs",
  "scripts/selftest-ask-user.mjs",
  "scripts/selftest-duration-contract.mjs",
  "scripts/selftest-fact-provenance.mjs",
  "scripts/selftest-session-restore.mjs",
  "scripts/selftest-layer-repair.mjs",
  "scripts/selftest-continuity-layout.mjs",
  "scripts/selftest-visual-kit.mjs",
  "scripts/selftest-scene-engines.mjs",
  "scripts/selftest-research-capture.mjs",
  "scripts/selftest-style-guides.mjs",
  "scripts/selftest-render-encoding.mjs",
  "scripts/selftest-ui.mjs",
  "scripts/selftest-ui-visual.mjs",
  "scripts/selftest-prompt-contract.mjs",
  "scripts/selftest-finish.mjs",
  "scripts/selftest-logos.mjs",
  "scripts/selftest-project-selection.mjs",
  "scripts/selftest-design.mjs",
  "scripts/selftest-studio.mjs",
  "scripts/selftest-phase-a.mjs",
  "scripts/selftest-phase-b.mjs",
  "scripts/selftest-timing-contract.mjs",
  "scripts/selftest-voice-segmentation.mjs",
  "scripts/selftest-phase-c.mjs",
  "scripts/selftest-speech-contract.mjs",
  "scripts/selftest-phase-d.mjs",
  "scripts/selftest.mjs",
  "scripts/selftest-visual-treatment.mjs",
  "scripts/selftest-media-shot-plan.mjs",
  "scripts/selftest-chart-layout.mjs",
  "scripts/selftest-media-framing.mjs",
  "scripts/selftest-capture-plan.mjs",
  "scripts/selftest-ui-visual-kit.mjs"
];
const selected=process.argv.slice(2),scripts=selected.length?selected:full;
for(const script of scripts){
  if(!/^scripts\/(?:selftest-[a-z0-9-]+|selftest|baseline)\.mjs$/.test(script))throw new Error('Unsupported legacy test: '+script);
  const result=spawnSync(process.execPath,[path.resolve(script)],{stdio:'inherit',env:{...process.env,PROJECT_MODE:'legacy'},windowsHide:true});
  if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);
}
