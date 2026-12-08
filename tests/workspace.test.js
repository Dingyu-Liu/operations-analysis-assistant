'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const C=require('../web/core.js'),assert=require('node:assert/strict'),path=require('node:path');
const row=(date,revenue)=>({id:date,date,values:C.completeValues({spend:100,revenue,installs:400,impressions:1200}).values});
const products=[{id:'a',name:'示例产品A',currency:'USD',records:[row('2026-12-07',80),row('2026-12-08',90)]},{id:'b',name:'示例产品B',currency:'USD',records:[row('2026-12-08',110)]}];
const report=(id,product)=>{const data=C.analysisData(product,7);return {id,productId:product.id,createdAt:'2026/12/8 18:00',data,local:C.localSummary(data),aiText:'原报告：观察国家结构，控制获客成本。',model:'mock-chat'};};
const fixture={version:1,products,reports:[report('a-old',{...products[0],records:[products[0].records[0]]}),report('a-new',products[0]),report('b-new',products[1])],profiles:[{id:'chat',name:'测试Chat',baseURL:'https://example.com/v1',protocol:'chat',model:'mock-chat',effort:'high',hasKey:true,timeout:30,maxTokens:2048},{id:'responses',name:'测试Responses',baseURL:'https://example.com/v1',protocol:'responses',model:'mock-responses',effort:'high',hasKey:true,timeout:30,maxTokens:2048}],activeProductId:'a',activeProfileId:'chat'};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 try{
 const page=await browser.newPage({viewport:{width:1360,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('dialog',d=>d.accept());
 await page.addInitScript(initial=>{
  window.__qa={state:initial,requests:[],exports:[],importText:null,failSave:false,failAnswerSave:false,error:'',delay:120};const waiting=new Map();
  window.webkit={messageHandlers:{desktop:{postMessage:m=>{
   const q=__qa;let result=true,error;try{
    if(m.action==='load')result=JSON.parse(JSON.stringify(q.state));
    if(m.action==='save'){if(q.failSave||q.failAnswerSave&&m.payload.state.reports.some(r=>r.workspace?.turns.some(t=>t.status==='complete'&&!q.state.reports.find(s=>s.id===r.id)?.workspace?.turns.some(s=>s.id===t.id&&s.status==='complete')))){q.failSave=false;q.failAnswerSave=false;throw Error('模拟磁盘错误');}q.state=JSON.parse(JSON.stringify(m.payload.state));}
    if(m.action==='request'){
     q.requests.push(m.payload);const failure=q.error;q.error='';const replyText='## 工作建议\n\n已结合这份报告与前序对话。\n\n| 优先级 | 行动 |\n| --- | --- |\n| P1 | 检查投放国家结构 |\n\n<img src=x onerror="window.__executed=true">';
     const timer=setTimeout(()=>{waiting.delete(m.id);const body=m.payload.endpoint==='responses'?{output:[{content:[{type:'output_text',text:replyText}]}]}:{choices:[{message:{content:replyText}}]};DesktopBridge.receive({id:m.id,...failure?{error:failure}:{result:body}});},q.delay);waiting.set(m.id,timer);return;
    }
    if(m.action==='cancel'){const id=m.payload.requestId;if(waiting.has(id)){clearTimeout(waiting.get(id));waiting.delete(id);DesktopBridge.receive({id,error:'操作已取消。'});}}
    if(m.action==='export')q.exports.push(m.payload);
    if(m.action==='import')result=q.importText;
   }catch(e){error=e.message;}
   DesktopBridge.receive({id:m.id,...error?{error}:{result}});
  }}}};
 },fixture);
 await page.goto('file://'+path.resolve(__dirname,'../web/index.html'));
 await page.locator('#workspace-input').waitFor();assert.equal(await page.locator('#ai-workspace').getAttribute('data-workspace-report'),'a-new');
 const original=await page.evaluate(()=>JSON.stringify(__qa.state.products));
 const send=async(text)=>{await page.locator('#workspace-input').fill(text);await page.locator('#send-workspace').click();};
 const done=async(count,id='a-new')=>page.waitForFunction(({count,id})=>__qa.state.reports.find(r=>r.id===id).workspace?.turns.filter(t=>t.status==='complete').length===count,{count,id});
 await send('为什么还在亏损？');await page.locator('#workspace-input').press('Control+Enter');await done(1);assert.equal(await page.evaluate(()=>__qa.requests.length),1);assert.equal(await page.locator('.workspace-table tbody tr').count(),1);assert.equal(await page.locator('#ai-workspace img').count(),0);assert.equal(await page.evaluate(()=>Boolean(window.__executed)),false);
 let req=await page.evaluate(()=>__qa.requests.at(-1));assert.equal(req.body.reasoning_effort,'high');assert.equal(req.body.messages.at(-1).content,'为什么还在亏损？');assert.match(req.body.messages[1].content,/示例产品A/);assert.ok(!req.body.messages[1].content.includes('示例产品B'));assert.match(req.body.messages[1].content,/原报告/);
 await send('把上面的建议变成明天的三项任务');await done(2);req=await page.evaluate(()=>__qa.requests.at(-1));assert.deepEqual(req.body.messages.map(m=>m.role),['system','user','user','assistant','user']);assert.equal(req.body.messages[2].content,'为什么还在亏损？');assert.match(req.body.messages[3].content,/工作建议/);
 // Drafts and histories follow their own report when navigating.
 await page.locator('#workspace-input').fill('先保留这份草稿');await page.locator('[data-product="b"]').click();assert.equal(await page.locator('.workspace-turn').count(),0);await page.locator('[data-product="a"]').click();assert.equal(await page.locator('#workspace-input').inputValue(),'先保留这份草稿');
 await page.locator('#report-history').selectOption('a-old');assert.equal(await page.locator('.workspace-turn').count(),0);await page.locator('#report-history').selectOption('a-new');assert.equal(await page.locator('.workspace-turn').count(),2);
 await page.locator('#workspace-profile').selectOption('responses');await page.evaluate(()=>__qa.delay=450);await send('请继续生成一份汇报');await page.waitForFunction(()=>__qa.requests.length===3);await page.locator('[data-product="b"]').click();await done(3);assert.equal(await page.locator('.workspace-turn').count(),0);await page.locator('[data-product="a"]').click();assert.equal(await page.locator('.workspace-turn').count(),3);
 req=await page.evaluate(()=>__qa.requests.at(-1));assert.equal(req.endpoint,'responses');assert.equal(req.body.reasoning.effort,'high');assert.equal(req.body.input[0].role,'user');assert.equal(req.body.input[2].role,'assistant');assert.equal(req.body.input.at(-1).content,'请继续生成一份汇报');
 await page.evaluate(()=>{__qa.delay=120;__qa.error='模拟接口故障';});await send('失败后保留问题');await page.locator('[data-retry-turn]').waitFor();const failedId=await page.locator('[data-retry-turn]').getAttribute('data-retry-turn');assert.match(await page.locator('#ai-workspace').innerText(),/模拟接口故障/);await page.locator('[data-retry-turn]').click();await done(4);assert.equal(await page.evaluate(()=>__qa.state.reports.find(r=>r.id==='a-new').workspace.turns.length),4);assert.equal(await page.evaluate(id=>__qa.state.reports.find(r=>r.id==='a-new').workspace.turns.at(-1).id===id,failedId),true);
 await page.evaluate(()=>__qa.delay=3000);await send('停止这次回答');await page.waitForFunction(()=>__qa.requests.length===6);await page.locator('#cancel-workspace').click();await page.waitForFunction(()=>__qa.state.reports.find(r=>r.id==='a-new').workspace.turns.at(-1).status==='cancelled');assert.match(await page.locator('#ai-workspace').innerText(),/回答已停止/);await page.evaluate(()=>__qa.delay=120);await page.locator('[data-retry-turn]').click();await done(5);
 // No API call if the question could not be saved. Retry preserves the draft.
 const requestsBefore=await page.evaluate(()=>__qa.requests.length);await page.evaluate(()=>__qa.failSave=true);await send('保存失败保留草稿');await page.waitForFunction(()=>document.querySelector('#workspace-status').textContent.includes('问题未发送'));assert.equal(await page.locator('#workspace-input').inputValue(),'保存失败保留草稿');assert.equal(await page.evaluate(()=>__qa.requests.length),requestsBefore);await page.locator('#send-workspace').click();await done(6);
 // A received answer survives save errors in memory; retrying save never bills another model request.
 await page.evaluate(()=>{__qa.failAnswerSave=true;__qa.delay=450;});const beforeRecovery=await page.evaluate(()=>__qa.requests.length);await send('回答保存失败也别丢失');await page.waitForFunction(n=>__qa.requests.length>n,beforeRecovery);await page.locator('[data-product="b"]').click();await page.waitForFunction(()=>workspaceRecovery.has('a-new'));assert.equal(await page.evaluate(()=>__qa.state.activeProductId),'b');await page.locator('[data-product="a"]').click();await page.locator('#save-workspace-result').waitFor();assert.match(await page.locator('#ai-workspace').innerText(),/工作建议/);assert.equal(await page.locator('#send-workspace').isDisabled(),true);const countBeforeSave=await page.evaluate(()=>__qa.requests.length);await page.locator('[data-product="b"]').click();await page.locator('[data-product="a"]').click();await page.locator('#save-workspace-result').click();await done(7);assert.equal(await page.evaluate(()=>__qa.requests.length),countBeforeSave);
 await page.locator('#ai-workspace').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(__dirname,'../build/workspace-qa.png')});
 await page.locator('#export-workspace').click();await page.locator('#export-report').click();assert.ok((await page.evaluate(()=>__qa.exports)).every(e=>e.content.includes('为什么还在亏损？')));
 // Reopening the app restores local conversation; old pending turns become retryable.
 await page.evaluate(()=>{const r=__qa.state.reports.find(r=>r.id==='a-old');r.workspace={turns:[{id:'interrupted',question:'上次未完成',status:'pending',answer:''}]};});
 await page.evaluate(async()=>{const loaded=await native('load');state=loaded;state.reports=state.reports.map(r=>({...r,workspace:C.normalizeWorkspace(r.workspace,true)}));currentReportId=null;render();});assert.equal(await page.locator('.workspace-turn').count(),7);await page.locator('#report-history').selectOption('a-old');assert.match(await page.locator('#ai-workspace').innerText(),/上次回答未完成/);await page.locator('#report-history').selectOption('a-new');
 await page.locator('#open-settings').click();await page.locator('#export-backup').click();const backup=await page.evaluate(()=>__qa.exports.find(e=>e.name.endsWith('.json')).content);assert.ok(backup.includes('为什么还在亏损？'));assert.ok(!backup.includes('hasKey'));
 await page.evaluate(text=>__qa.importText=text,backup);await page.locator('#import-backup').click();await page.waitForFunction(()=>__qa.state.products.length===4);await page.locator('[data-product]').nth(2).click();assert.equal(await page.locator('.workspace-turn').count(),7);assert.match(await page.locator('.workspace-context').innerText(),/导入/);assert.equal(await page.evaluate(()=>JSON.stringify(__qa.state.products.slice(0,2))),original);
 assert.deepEqual(errors,[]);console.log('PASS: contextual follow-ups, Chat+Responses, report/product isolation, drafts, retry, cancel, failed-save recovery, escaping, tables, export/backup/import, old-data compatibility.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
