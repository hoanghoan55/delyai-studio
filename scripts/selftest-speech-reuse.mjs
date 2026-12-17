import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canReuseSpeech, readSpeechManifest, speechReuseKey, speechWavHash, writeSpeechManifest } from '../src/speech-reuse.mjs';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'speech-reuse-'));
try{
  const wav=Buffer.alloc(44);wav.write('RIFF',0);wav.write('WAVE',8);const voiceIdentity={endpoint:'local',voiceId:'v1',model:'m'};
  const key=speechReuseKey({rawKey:'raw',text:'Xin chào',voiceIdentity,tempo:1,processingVersion:1});
  const record={key,wavHash:speechWavHash(wav),duration:1.25,gainDb:2};assert.equal(canReuseSpeech({record,expectedKey:key,wavBytes:wav}),true);
  assert.equal(canReuseSpeech({record,expectedKey:key,wavBytes:Buffer.from('different') }),false);
  const file=path.join(root,'speech-reuse.json');writeSpeechManifest(file,{records:{[key]:record}});assert.deepEqual(readSpeechManifest(file).records[key],record);
  fs.writeFileSync(file,'broken');assert.deepEqual(readSpeechManifest(file),{version:1,records:{}});
  console.log('Speech reuse is keyed to voice/text/tempo and verified against WAV content hash');
}finally{fs.rmSync(root,{recursive:true,force:true});}
