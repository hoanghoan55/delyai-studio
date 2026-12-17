import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';
import { launchBrowser } from '../src/browser.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ui-'));
const projectsDir=path.join(root,'projects'); fs.mkdirSync(projectsDir);
const cfg=loadConfig({projectsDir,cacheDir:path.join(root,'cache'),port:0,host:'127.0.0.1',studioEditorUI:true,studioManualEdit:true});
const evidence=path.resolve('docs/validation/studio-editor-evidence'); fs.mkdirSync(evidence,{recursive:true});
let server,browser;
try {
  server=await startServer(cfg); browser=await launchBrowser(cfg);
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
  await page.goto(`http://127.0.0.1:${server.address().port}/?view=projects`);
  await page.waitForFunction(()=>document.querySelector('.app-studio-editor'));
  await page.getByLabel('Nội dung tin nhắn',{exact:true}).fill('Nháp giữ nguyên khi soạn thảo');
  assert.equal(await page.getByLabel('Nội dung tin nhắn',{exact:true}).inputValue(),'Nháp giữ nguyên khi soạn thảo');

  const rail=page.getByRole('separator',{name:'Đổi chiều rộng thư viện'});
  await rail.focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await rail.getAttribute('aria-valuenow'),'290','keyboard nudge should resize the rail');
  const railBox=await rail.boundingBox();
  await page.mouse.move(railBox.x+4,railBox.y+120); await page.mouse.down(); await page.mouse.move(railBox.x+34,railBox.y+120,{steps:3}); await page.mouse.up();
  assert.ok(Number(await rail.getAttribute('aria-valuenow'))>=310,'pointer drag should resize the rail');
  const dock=page.getByRole('separator',{name:'Đổi chiều rộng khung Chat và thuộc tính'});
  await dock.focus(); await page.keyboard.press('ArrowLeft');
  assert.equal(await dock.getAttribute('aria-valuenow'),'366','keyboard nudge should resize the dock');
  await page.getByLabel('Nội dung tin nhắn',{exact:true}).fill('');
  await page.evaluate(()=>document.activeElement?.blur());

  const layouts=[];
  for(const width of [1440,1280,1024,768,390]) {
    const height=width<500?844:900;
    await page.setViewportSize({width,height});
    await page.waitForTimeout(40);
    await page.mouse.move(width-20,height-20);
    const layout=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,appClass:document.querySelector('.app')?.className,rail:document.querySelector('.sidebar')?.getBoundingClientRect().width,dock:document.querySelector('.studio-right-dock')?.getBoundingClientRect().width}));
    assert.ok(layout.scrollWidth<=layout.width,`horizontal page overflow at ${width}px: ${JSON.stringify(layout)}`);
    layouts.push({width,height,scrollWidth:layout.scrollWidth,rail:Math.round(layout.rail||0),dock:Math.round(layout.dock||0)});
    await page.screenshot({path:path.join(evidence,`studio-${width}.png`)});
  }
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('motion-agent:studio-layout')));
  assert.equal(stored.rail,320); assert.equal(stored.dock,366);
  console.log(JSON.stringify({layouts,chatDraftPreserved:true,keyboardResize:true,pointerResize:true,screenshots:evidence},null,2));
  await page.close();
} finally {
  await browser?.close().catch(()=>{}); await new Promise(resolve=>server?.close(resolve));
  const resolved=path.resolve(root),temp=path.resolve(os.tmpdir());
  if(!resolved.startsWith(temp+path.sep)) throw new Error('Refusing unsafe fixture cleanup');
  fs.rmSync(resolved,{recursive:true,force:true});
}
