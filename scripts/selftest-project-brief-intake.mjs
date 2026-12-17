import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { ProjectCollections } from '../src/project-collections.mjs';
import { applyBriefAnswer, createBriefIntake, nextBriefQuestion } from '../src/brief-intake.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-brief-intake-'));
try {
  const agent = new Agent(loadConfig({ projectsDir: dir }));
  const collections = new ProjectCollections(agent);
  const collection = collections.create('GPU series');
  const source = collections.createVideo(collection.id, { brief: 'Original episode' });
  fs.writeFileSync(path.join(agent.dir(source), 'storyboard.json'), JSON.stringify({
    title: 'Original', font: 'Geist', palette: { ink: '#101020', paper: '#eeeeee', accent1: '#00aaff' },
    creative: { direction: 'Clean diagrams' }, scenes: [{ name: 'Intro', visual: 'GPU', lines: [] }],
  }));
  collections.capture(collection.id, source);
  const calls = [];
  agent.generatePipeline = async (id, options) => { calls.push({ id, options, brief: agent.meta(id).brief }); return agent.meta(id); };

  const video = collections.createVideo(collection.id, { brief: 'Giải thích GPU', designVersion: 1, duration: 90 });
  assert.equal(agent.meta(video).sharedDesign.version, 1);
  assert.equal(agent.meta(video).enginesAsked, false, 'shared design keeps the look but the new episode still asks for its render technique');
  await assert.rejects(agent.generate(video), /hoàn thiện brief/);
  assert.equal(agent.meta(video).status, 'created');
  await agent.chat(video, 'Giải thích GPU', { initialGeneration: true });
  assert.equal(agent.meta(video).status, 'awaiting_input');
  assert.equal(agent.meta(video).briefIntake.pending, 'audience');
  assert.match(agent.meta(video).awaiting.question, /người xem/);
  assert.equal(agent.meta(video).awaiting.options.length, 4, 'audience question offers quick choices');
  assert.equal(agent.meta(video).chat.at(-1).options.length, 4, 'quick choices persist on the chat bubble');
  assert.equal(calls.length, 0);
  assert.equal(fs.existsSync(path.join(agent.dir(video), 'storyboard.json')), false);
  await agent.chat(video, 'Lập trình viên mới học đồ họa');
  assert.equal(agent.meta(video).briefIntake.pending, 'outcome');
  assert.match(agent.meta(video).awaiting.question, /Sau khi xem/);
  assert.equal(agent.meta(video).awaiting.options.length, 4, 'outcome question offers quick choices');
  assert.equal(calls.length, 0);
  await agent.chat(video, 'Hiểu GPU xử lý song song và khi nào nên dùng');
  assert.equal(agent.meta(video).briefIntake.complete, true);
  assert.equal(agent.meta(video).awaiting.reason, 'technique', 'complete brief must stop at the technique choice before work starts');
  assert.equal(agent.meta(video).awaiting.multi, true);
  assert.equal(agent.meta(video).awaiting.max, 2);
  assert.ok(agent.meta(video).awaiting.options.length >= 2);
  assert.equal(agent.meta(video).sharedDesign.version, 1);
  assert.equal(calls.length, 0, 'TTS/pipeline cannot start before the user confirms a technique');
  assert.equal(fs.existsSync(path.join(agent.dir(video), 'storyboard.json')), false);
  assert.match(agent.meta(video).brief, /Người xem: Lập trình viên mới học đồ họa/);
  assert.match(agent.meta(video).brief, /Hiểu GPU xử lý song song/);

  const ready = collections.createVideo(collection.id, { brief: 'Giải thích CPU', briefParts: {
    subject: 'Giải thích CPU', audience: 'Sinh viên công nghệ', outcome: 'Biết chọn CPU phù hợp',
  }, designVersion: 1 });
  await agent.chat(ready, 'Giải thích CPU');
  assert.equal(calls.length, 0, 'complete structured brief still waits for a technique choice');
  assert.equal(agent.meta(ready).sharedDesign.version, 1);
  assert.equal(agent.meta(ready).chat.filter(item => item.kind === 'question').length, 1,
    'the technical question is rendered as one selectable chat bubble');
  assert.equal(agent.meta(ready).awaiting.reason, 'technique');

  const intake = { ...createBriefIntake('GPU'), pending: 'audience' };
  const audienceChoice = nextBriefQuestion(intake);
  assert.ok(audienceChoice.options.length >= 2);
  assert.equal(applyBriefAnswer(intake, 'Chọn: ' + audienceChoice.options[0]).audience, audienceChoice.options[0],
    'clicking a quick answer stores the option text without a UI prefix');
  console.log('✔ Project video chat offers selectable brief answers, then asks render technique before starting; shared look remains pinned');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
