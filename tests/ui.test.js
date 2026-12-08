'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const pasteWithEmptyNotes=require('./paste-fixture.js');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const page=await browser.newPage({viewport:{width:1360,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{
  window.__qa={state:{version:1,products:[],profiles:[],reports:[]},keys:{},requests:[],exports:[],importText:null,failSave:false,failAPI:false};
  window.webkit={messageHandlers:{desktop:{postMessage:async m=>{
   const q=window.__qa;let result=true,error;try{
    if(m.action==='load')result=q.state;
    if(m.action==='save'){if(q.failSave){q.failSave=false;throw Error('模拟磁盘写入失败');}q.state=JSON.parse(JSON.stringify(m.payload.state));}
    if(m.action==='saveKey')q.keys[m.payload.profileId]=m.payload.apiKey;
    if(m.action==='deleteKey')delete q.keys[m.payload.profileId];
    if(m.action==='request'){q.requests.push(JSON.parse(JSON.stringify(m.payload)));await new Promise(r=>setTimeout(r,80));if(q.failAPI)throw Error('模拟API网络异常');if(m.payload.endpoint==='models')result={data:[{id:'model-a',supported_reasoning_efforts:['low','medium','high']},{id:'model-b'}]};else {const body=m.payload.body,prompt=body.input||body.messages[1].content;let text='OK';if(prompt.includes('pastedData')){const pasted=JSON.parse(prompt).pastedData;const values=pasted.includes('80')?{spend:80,installs:400,cpi:.2,value:60,roas:75,revenue:68,roi:85}:{spend:100,revenue:95,installs:400,impressions:1400};text=JSON.stringify({rows:[{date:'2026-12-09',values}],warnings:['请核对日期']});}else if(prompt.includes('calculatedSummary'))text='## 近期变化\n\n收入增长，亏损收窄。建议核对投放国家结构，并持续观察留存。';result={choices:[{message:{content:text}}]};}}
    if(m.action==='export')q.exports.push(m.payload);
    if(m.action==='import')result=q.importText;
   }catch(e){error=e.message;}
   window.DesktopBridge.receive({id:m.id,...error?{error}:{result}});
  }}}};
 });
 await page.goto('file://'+path.resolve(__dirname,'../web/index.html'));
 await page.getByRole('button',{name:'添加第一个产品'}).click();await page.locator('#product-name').fill('测试产品 A');await page.locator('#confirm-product').click();await page.locator('#entry-date').fill('2026-12-07');
 const paste='| 2026/12/7 | 80 | 400 | 0.2 | 60 | 75% | 68 | 85% |     |    |     |    |    |    |     | 1000 | 2.5 | $0.17&#x20; | ($12) | $68&#x20; |';
 await page.locator('#paste-data').fill(paste);await page.locator('#recognize-data').click();assert.equal(await page.locator('#entry-profit').inputValue(),'-12');assert.equal(await page.evaluate(()=>__qa.state.products[0].records.length),0);
 await page.screenshot({path:path.resolve(__dirname,'../build/entry-qa.png'),fullPage:true});
 await page.locator('#save-entry').click();await page.locator('.daily-table').waitFor();assert.equal(await page.evaluate(()=>__qa.state.products[0].records.length),1);assert.equal(await page.locator('.daily-table input').count(),0);assert.equal(await page.locator('.daily-table th').first().innerText(),'数据日期');
 await page.locator('#table-next').click();assert.equal(await page.locator('#entry-date').inputValue(),'2026-12-08');await page.locator('#paste-data').fill('日期：2026-12-08\n消耗：100\n安装：400\n价值：80\n收入：90\n展示：1200');await page.locator('#recognize-data').click();await page.locator('#complete-values').click();assert.equal(await page.locator('#entry-roi').inputValue(),'90');await page.locator('#save-entry').click();await page.waitForFunction(()=>__qa.state.products[0].records.length===2);
 await page.locator('#start-analysis').click();await page.locator('#report-next').waitFor();assert.match(await page.locator('.report-summary').innerText(),/亏损10.00/);assert.match(await page.locator('.comparison-table').innerText(),/5.00 个百分点/);assert.match(await page.locator('.comparison-table').innerText(),/亏损收窄/);
 await page.screenshot({path:path.resolve(__dirname,'../build/main-qa.png'),fullPage:true});
 await page.locator('#report-next').click();assert.equal(await page.locator('#entry-date').inputValue(),'2026-12-09');await page.locator('#entry-date').fill('2026-12-07');await page.locator('#entry-spend').fill('100');await page.locator('#save-entry').click();assert.match(await page.locator('#entry-status').innerText(),/已有正式/);await page.getByRole('button',{name:'关闭日报'}).click();
 await page.locator('#add-product').click();await page.locator('#product-name').fill('测试产品 B');await page.locator('#confirm-product').click();await page.getByRole('button',{name:'关闭日报'}).click();assert.equal(await page.locator('.empty-table').count(),1);assert.equal(await page.locator('.product-nav').count(),2);
 await page.locator('#open-settings').click();await page.locator('#settings-name').fill('测试接口');await page.locator('#settings-url').fill('https://example.com/v1');await page.locator('#settings-key').fill('mock-secret-do-not-export');await page.waitForFunction(()=>document.querySelector('#settings-model').options.length===3);await page.locator('#settings-effort').selectOption('high');await page.locator('#test-connection').click();await page.waitForFunction(()=>document.querySelector('#settings-status').textContent.includes('模型调用成功'));
 assert.equal(await page.evaluate(()=>__qa.requests.at(-1).body.reasoning_effort),'high');await page.locator('#save-settings').click();await page.waitForFunction(()=>document.querySelector('#settings-status').textContent.includes('配置已保存'));
 await page.screenshot({path:path.resolve(__dirname,'../build/settings-qa.png'),fullPage:true});
 await page.locator('.product-nav').first().click();
 // Even with AI configured, deterministic parsing must keep every tail value and never call a model again.
 await page.locator('#table-next').click();const requestsBefore=await page.evaluate(()=>__qa.requests.length);
 await page.locator('#paste-data').fill(pasteWithEmptyNotes);await page.locator('#recognize-data').click();await page.waitForFunction(()=>!document.querySelector('#recognize-data').disabled);
 for(const [key,value]of Object.entries({spend:'80',installs:'400',cpi:'0.2',value:'60',roas:'75',revenue:'68',roi:'85',impressions:'1000',ipu:'2.5',arpu:'0.17',profit:'-12',ecpm:'68'}))assert.equal(await page.locator('#entry-'+key).inputValue(),value,'lost '+key);
 assert.equal(await page.evaluate(()=>__qa.requests.length),requestsBefore,'complete local parsing must not be replaced by AI');
 assert.equal(await page.locator('#entry-date').inputValue(),'2026-12-09');assert.equal(await page.locator('#entry-request').inputValue(),'');assert.match(await page.locator('#recognize-method').innerText(),/12 项数值/);
 await page.getByRole('button',{name:'关闭日报'}).click();await page.locator('#start-analysis').click();await page.locator('.ai-text').waitFor();assert.match(await page.locator('.ai-text').innerText(),/核对投放国家/);await page.locator('#report-next').click();await page.locator('#paste-data').fill('9号今天一百，收入九十五，安装四百，展示1400');await page.locator('#recognize-data').click();assert.equal(await page.locator('#entry-date').isDisabled(),true);await page.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('AI识别完成'));assert.equal(await page.locator('#entry-revenue').inputValue(),'95');await page.locator('#complete-values').click();await page.evaluate(()=>__qa.failSave=true);await page.locator('#save-entry').click();await page.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('保存未完成'));assert.equal(await page.evaluate(()=>__qa.state.products[0].records.length),2);await page.locator('#save-entry').click();await page.waitForFunction(()=>__qa.state.products[0].records.length===3);
 await page.evaluate(()=>__qa.failAPI=true);await page.locator('#start-analysis').click();await page.waitForFunction(()=>document.querySelector('#report-view').textContent.includes('AI 分析未完成'));assert.match(await page.locator('#report-view').innerText(),/模拟API网络异常/);await page.evaluate(()=>__qa.failAPI=false);
 await page.locator('#export-report').click();await page.locator('#export-csv').click();await page.locator('#open-settings').click();await page.locator('#export-backup').click();const exported=await page.evaluate(()=>__qa.exports);const backup=exported.find(e=>e.name.endsWith('.json'));assert.ok(backup);assert.ok(!backup.content.includes('mock-secret'));assert.ok(!backup.content.includes('profiles'));assert.ok(exported.find(e=>e.name.endsWith('.csv')).content.includes('利润'));
 const malformed=JSON.parse(backup.content);malformed.reports[0].data.issues='broken';malformed.reports[0].local={limits:'broken'};await page.evaluate(t=>__qa.importText=t,JSON.stringify(malformed));await page.locator('#import-backup').click();await page.waitForFunction(()=>__qa.state.products.length===4);await page.locator('.product-nav').nth(2).click();assert.equal(await page.locator('.daily-table tbody tr').count(),3);
 // Verify model-list failure leaves manual configuration available and stale button recovers.
 await page.locator('#open-settings').click();await page.locator('#settings-url').fill('invalid');await page.waitForTimeout(850);assert.equal(await page.locator('#refresh-models').isDisabled(),false);
 assert.deepEqual(errors,[]);console.log('PASS: product isolation, draft confirmation, day advancement, duplicate lock, local+AI analysis, model discovery, effort, failed-save recovery, backup secrecy, malformed-report recovery, CSP.');await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
