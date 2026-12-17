import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/server.mjs';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { launchBrowser } from '../src/browser.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'scene-ui-')),shots=path.resolve('.cache/ai-director-ui');fs.mkdirSync(shots,{recursive:true});let server,browser,page;
try {
  const cfg=loadConfig({projectsDir:root,port:0,host:'127.0.0.1',projectMode:'scenes',userEditTokenBudget:0,chromePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
  const agent=new Agent(cfg),id=agent.create('Video đầu tiên từ cảnh',{duration:10,title:'Bản dựng của bạn'});const legacyAgent=new Agent({...cfg,projectMode:'legacy'}),legacy=legacyAgent.create('Video cũ chỉ đọc');
  server=await startServer(cfg);const base='http://127.0.0.1:'+server.address().port;browser=await launchBrowser(cfg);
  page=await browser.newPage({viewport:{width:1440,height:1000}});let external=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(!route.request().url().startsWith(base)){external++;return route.abort();}return route.continue();});
  await page.goto(base+'/?p='+id);await page.getByRole('heading',{name:'Bản dựng của bạn',exact:true}).waitFor();
  await page.getByRole('button',{name:'Chỉnh sửa cảnh',exact:true}).click();
  assert.equal(await page.getByText('Sinh code',{exact:false}).count(),0);
  await page.getByLabel('Tiêu đề',{exact:true}).fill('Nội dung sửa bằng biểu mẫu');await page.getByRole('button',{name:'Lưu cảnh',exact:true}).click();await page.getByText(/Bản lưu 2/).waitFor();
  await page.getByLabel('Bố cục',{exact:true}).selectOption('spotlight');await page.getByRole('button',{name:'Lưu cảnh',exact:true}).click();await page.getByText(/Bản lưu 3/).waitFor();
  await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();await page.getByText(/Bản lưu 4/).waitFor();
  assert.equal(await page.getByLabel('Bố cục',{exact:true}).inputValue(),'editorial');
  await page.getByLabel('Yêu cầu',{exact:true}).fill('Rút ngắn tiêu đề');await page.getByRole('button',{name:'Ước tính đề xuất AI',exact:true}).click();await page.getByRole('alert').filter({hasText:'Ngân sách AI'}).waitFor();
  assert.equal(external,0,'UI/form/preflight must never call providers');
  await page.getByRole('button',{name:'Đã hiểu',exact:true}).click();
  await page.getByRole('button',{name:'Dựng xem trước',exact:true}).click();await page.getByRole('iframe').count().catch(()=>0);
  const iframe=page.locator('iframe[title="Bản xem trước video"]');await iframe.waitFor({timeout:120000});await page.getByRole('button',{name:'Phát thử',exact:true}).waitFor({timeout:10000});
  await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.__ready,{timeout:30000});
  await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.__p?.t>.5,{timeout:30000});
  for(const width of [1440,768,390]) {await page.setViewportSize({width,height:1000});await page.screenshot({path:path.join(shots,'workspace-'+width+'.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);}
  await page.reload();await page.getByRole('button',{name:'Chỉnh sửa cảnh',exact:true}).click();await page.getByLabel('Tiêu đề',{exact:true}).waitFor();assert.equal(await page.getByLabel('Tiêu đề',{exact:true}).inputValue(),'Nội dung sửa bằng biểu mẫu');
  // Two tabs: stale form is rejected and never overwrites the committed revision.
  const second=await browser.newPage();await second.goto(base+'/?p='+id);await second.getByRole('button',{name:'Chỉnh sửa cảnh',exact:true}).click();await second.getByLabel('Tiêu đề',{exact:true}).waitFor();await second.getByLabel('Tiêu đề',{exact:true}).fill('Bản nháp tab hai');
  await page.getByLabel('Tiêu đề',{exact:true}).fill('Lưu ở tab một');await page.getByRole('button',{name:'Lưu cảnh',exact:true}).click();await page.getByText(/Bản lưu 5/).waitFor();
  await second.getByRole('button',{name:'Lưu cảnh',exact:true}).click();await second.getByRole('alert').filter({hasText:'Video đã thay đổi'}).waitFor();
  const current=await fetch(base+'/api/projects/'+id).then(r=>r.json());assert.equal(current.sceneState.spec.scenes[0].props.headline,'Lưu ở tab một');
  await second.close();await page.goto(base+'/?p='+legacy);await page.getByRole('button',{name:'Chuyển thành video mới',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Lưu cảnh',exact:true}).count(),0);
  assert.deepEqual(errors,[]);assert.equal(external,0);console.log('scene UI: PASS (form, variant, undo, budget, preview, reload, two tabs, legacy, 3 widths)');console.log('Screenshots: '+shots);
} catch(e) {if(page){await page.screenshot({path:path.join(shots,'failure.png'),fullPage:true});console.error((await page.locator('body').innerText()).slice(0,6000));}throw e;} finally {await browser?.close();if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
