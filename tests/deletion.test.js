'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const C=require('../web/core.js');
const row=(date,revenue)=>({id:date,date,values:C.completeValues({spend:100,revenue,installs:400,impressions:1200}).values});
const products=[
 {id:'a',name:'删除测试 A',currency:'USD',records:[row('2026-12-07',80),row('2026-12-08',90),row('2026-12-09',110)]},
 {id:'b',name:'删除测试 B',currency:'USD',records:[row('2026-12-08',120)]}
];
const data=C.analysisData(products[0],7);
const fixture={version:1,products,activeProductId:'a',activeProfileId:null,profiles:[{id:'chat',name:'模拟接口',baseURL:'https://example.com/v1',model:'mock-chat',protocol:'chat',hasKey:true}],reports:[{id:'old',productId:'a',createdAt:'2026/12/9 18:00',data,local:C.localSummary(data),aiText:'原报告内容',workspace:{turns:[{id:'old-turn',question:'原问题',answer:'原回答',status:'complete'}]}}]};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 try{
  const errors=[],confirmations=[];let confirmDelete=true;
  async function openPage(initial){
   const page=await browser.newPage({viewport:{width:1360,height:1000}});
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',d=>{confirmations.push(d.message());return d.message().startsWith('确定删除')&&!confirmDelete?d.dismiss():d.accept();});
   await page.addInitScript(initial=>{
    window.__qa={state:initial,exports:[],requests:[],saves:0,failSave:false,saveDelay:0,requestDelay:0,importText:null};
    window.webkit={messageHandlers:{desktop:{postMessage:async m=>{
     const q=__qa;let result=true,error;
     try{
      if(m.action==='load')result=JSON.parse(JSON.stringify(q.state));
      if(m.action==='save'){
       q.saves++;await new Promise(r=>setTimeout(r,q.saveDelay));
       if(q.failSave){q.failSave=false;throw Error('模拟磁盘写入失败');}
       q.state=JSON.parse(JSON.stringify(m.payload.state));
      }
      if(m.action==='export')q.exports.push(m.payload);
      if(m.action==='import')result=q.importText;
      if(m.action==='request'){q.requests.push(m.payload);await new Promise(r=>setTimeout(r,q.requestDelay));result={choices:[{message:{content:'这是保存的分析回答。'}}]};}
     }catch(e){error=e.message;}
     DesktopBridge.receive({id:m.id,...error?{error}:{result}});
    }}}};
   },initial);
   await page.goto('file://'+path.resolve(__dirname,'../web/index.html'));
   await page.locator('#new-day').waitFor();return page;
  }
  let page=await openPage(fixture);
  const button=date=>page.locator(`[data-delete-date="${date}"]`);
  const dates=()=>page.evaluate(()=>__qa.state.products.find(p=>p.id==='a').records.map(r=>r.date));
  assert.equal(await page.locator('.daily-table th').first().innerText(),'数据日期');
  await page.locator('.daily-table').evaluate(table=>table.parentElement.scrollLeft=900);
  const bounds=await button('2026-12-08').boundingBox();assert.ok(bounds.x>230&&bounds.x<500,'delete stays beside sticky date');
  // Cancel and failed disk writes must leave both persisted and displayed records intact.
  confirmDelete=false;await button('2026-12-08').click();assert.equal(await page.evaluate(()=>__qa.saves),0);assert.equal((await dates()).length,3);
  assert.match(confirmations.at(-1),/删除测试 A.*2026-12-08/);
  confirmDelete=true;await page.evaluate(()=>__qa.failSave=true);await button('2026-12-08').click();await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('删除未完成'));
  assert.equal((await dates()).length,3);assert.equal(await page.locator('.daily-table tbody tr').count(),3);
  // Deletion is scoped to product/date and survives a fresh application load.
  await button('2026-12-08').click();await page.waitForFunction(()=>__qa.state.products[0].records.length===2);
  assert.deepEqual(await dates(),['2026-12-07','2026-12-09']);
  assert.deepEqual(await page.evaluate(()=>__qa.state.products[1]),fixture.products[1]);
  assert.equal(await page.locator('.report-data-warning').count(),1);assert.match(await page.locator('.workspace-data-warning').innerText(),/历史参考/);
  assert.equal(await page.evaluate(()=>__qa.state.reports[0].workspace.turns[0].answer),'原回答');
  const saved=await page.evaluate(()=>__qa.state);await page.close();page=await openPage(saved);
  assert.equal(await button('2026-12-08').count(),0);assert.equal(await page.locator('.report-data-warning').count(),1);
  // A deleted date can be entered again with corrected values.
  await page.locator('#table-next').click();await page.locator('#entry-date').fill('2026-12-08');await page.locator('#entry-spend').fill('100');await page.locator('#entry-revenue').fill('95');await page.locator('#complete-values').click();await page.locator('#save-entry').click();
  await page.waitForFunction(()=>__qa.state.products[0].records.length===3);
  assert.equal(await page.evaluate(()=>__qa.state.products[0].records.find(r=>r.date==='2026-12-08').values.revenue),95);
  assert.equal(await page.locator('.report-data-warning').count(),1);
  await page.locator('#start-analysis').click();await page.waitForFunction(()=>__qa.state.reports.length===2);
  assert.equal(await page.locator('.report-data-warning').count(),0);
  assert.equal(await page.evaluate(()=>__qa.state.reports.at(-1).data.previous.values.revenue),95);
  // A report still finishing during deletion is retained, but visibly marked as historical.
  await page.locator('#analysis-profile').selectOption('chat');await page.evaluate(()=>__qa.requestDelay=800);await page.locator('#start-analysis').click();await page.waitForFunction(()=>__qa.requests.length===1);
  await button('2026-12-09').click();await page.waitForFunction(()=>__qa.state.reports.length===3);
  assert.equal(await page.locator('.report-data-warning').count(),1);
  assert.match(await page.locator('.page-subtitle').innerText(),/2026-12-08/);
  assert.match(await page.locator('.stat').first().innerText(),/95.00/);
  await page.locator('#export-csv').click();assert.ok(!(await page.evaluate(()=>__qa.exports.at(-1).content)).includes('2026-12-09'));
  // Historical context and exports explicitly tell users/the model about deleted data.
  await page.evaluate(()=>__qa.requestDelay=0);await page.locator('#workspace-input').fill('请继续解释');await page.locator('#send-workspace').click();
  await page.waitForFunction(()=>__qa.state.reports.at(-1).workspace.turns[0]?.status==='complete');
  const context=await page.evaluate(()=>JSON.parse(__qa.requests.at(-1).body.messages[1].content));assert.match(context.dataStatus,/历史参考/);
  await page.locator('#export-report').click();assert.match(await page.evaluate(()=>__qa.exports.at(-1).content),/每日数据已变更/);
  await page.locator('#export-workspace').click();assert.match(await page.evaluate(()=>__qa.exports.at(-1).content),/历史参考/);
  // Failed deletion while navigating cannot roll back another product's selection.
  await page.evaluate(()=>{__qa.saveDelay=180;__qa.failSave=true;});
  await button('2026-12-07').click();await page.locator('[data-product="b"]').click();
  await page.waitForFunction(()=>__qa.state.activeProductId==='b');assert.deepEqual(await dates(),['2026-12-07','2026-12-08']);
  await page.evaluate(()=>__qa.saveDelay=0);await page.locator('[data-product="a"]').click();
  await button('2026-12-07').click();await page.waitForFunction(()=>__qa.state.products[0].records.length===1);
  await page.locator('.daily-table').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(__dirname,'../build/deletion-qa.png')});
  await button('2026-12-08').click();await page.waitForFunction(()=>__qa.state.products[0].records.length===0);
  assert.equal(await page.locator('.empty-table').count(),1);assert.equal(await page.locator('#start-analysis').isDisabled(),true);assert.equal(await page.locator('#export-csv').isDisabled(),true);
  assert.equal(await page.locator('#report-next').count(),1);assert.equal(await page.locator('.workspace-turn').count(),1);
  // Backup roundtrip keeps historical snapshots/dialogue without resurrecting deleted rows.
  await page.locator('#open-settings').click();await page.locator('#export-backup').click();const backup=await page.evaluate(()=>__qa.exports.at(-1).content);
  await page.evaluate(text=>__qa.importText=text,backup);await page.locator('#import-backup').click();await page.waitForFunction(()=>__qa.state.products.length===4);
  await page.locator('.product-nav').nth(2).click();await page.locator('.empty-table').waitFor();assert.equal(await page.locator('.empty-table').count(),1);assert.equal(await page.locator('.report-data-warning').count(),1);
  const imported=await page.evaluate(()=>{const p=__qa.state.products[2];return {records:p.records,reports:__qa.state.reports.filter(r=>r.productId===p.id)};});
  assert.equal(imported.records.length,0);assert.equal(imported.reports.length,3);assert.equal(imported.reports[0].data.latest.date,'2026-12-09');assert.equal(imported.reports[0].data.previous.values.revenue,90);assert.equal(imported.reports.at(-1).workspace.turns[0].status,'complete');
  assert.deepEqual(errors,[]);
  console.log('PASS: sticky delete, confirmation/cancel, atomic rollback, product isolation, restart, date re-entry, in-flight reports, historical warnings, exports, empty state and backup roundtrip.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
