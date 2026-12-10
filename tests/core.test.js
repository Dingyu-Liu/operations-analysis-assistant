'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const C=require('../web/core.js');
const pasteWithEmptyNotes=require('./paste-fixture.js');
const baseline={spend:80,installs:400,cpi:.2,value:60,roas:75,revenue:68,roi:85,kpi:'',request:'',impressions:1000,ipu:2.5,arpu:.17,profit:-12,ecpm:68};
const F=k=>C.FIELDS.find(f=>f.key===k);
const row=(date,values)=>({date,values:C.normalizeValues(values)});
test('exact pasted baseline tolerates extra blank cells and preserves loss',()=>{
  const text='| 2026/12/7 | 80 | 400 | 0.2 | 60 | 75% | 68 | 85% |     |    |     |    |    |    |     | 1000 | 2.5 | $0.17&#x20; | ($12) | $68&#x20; |';
  const parsed=C.parsePaste(text,'2026-12-08');assert.equal(parsed.rows[0].date,'2026-12-07');assert.deepEqual(parsed.rows[0].values,baseline);assert.ok(parsed.warnings.length);assert.deepEqual(C.consistency(baseline),[]);
});
test('headerless Markdown skips empty notes and separator, keeps all 12 numerical fields without a date',()=>{
  const parsed=C.parsePaste(pasteWithEmptyNotes,'2026-12-08');
  assert.equal(parsed.rows.length,1);assert.equal(parsed.rows[0].date,'2026-12-08');
  assert.deepEqual(parsed.rows[0].values,baseline);assert.equal(C.NUMERIC.filter(f=>parsed.rows[0].values[f.key]!==null).length,12);
  assert.equal(parsed.rows[0].values.kpi,'');assert.equal(parsed.rows[0].values.request,'');
});
test('extra empty notes are tolerated in tab-separated data, zero tail values remain data',()=>{
  const parsed=C.parsePaste('80\t400\t0.2\t60\t75%\t68\t85%'+ '\t'.repeat(30)+'0\t0\t0\t-12\t0','2026-12-08');
  assert.equal(parsed.rows[0].values.impressions,0);assert.equal(parsed.rows[0].values.ipu,0);assert.equal(parsed.rows[0].values.arpu,0);assert.equal(parsed.rows[0].values.profit,-12);assert.equal(parsed.rows[0].values.ecpm,0);
});
test('TSV keeps empty leading and trailing cells under named headers',()=>{
  const out=C.parsePaste('KPI\t日期\t收入\t利润\t投放需求\n\t2026/12/7\t68\t(12)\t','2026-12-08');
  assert.equal(out.rows[0].values.revenue,68);assert.equal(out.rows[0].values.profit,-12);assert.equal(out.rows[0].values.spend,null);assert.equal(out.rows[0].values.kpi,'');assert.equal(out.method,'按表头识别');
});
test('CSV quoted text, Markdown header and optional date column align',()=>{
  const out=C.parsePaste('日期,收入,消耗,KPI\n2026-12-07,68,80,"提高留存,观察3天"','2026-12-08');assert.equal(out.rows[0].values.kpi,'提高留存,观察3天');
  const md=C.parsePaste('| 收入 | 消耗 | 安装 |\n| :---: | --- | --- |\n| 68 | 80 | 400 |','2026-12-07');assert.equal(md.rows[0].values.installs,400);
  const day=C.parsePaste('收入\t消耗\t安装\n2026-12-07\t68\t80\t400','2026-12-08');assert.equal(day.rows[0].date,'2026-12-07');assert.equal(day.rows[0].values.spend,80);
});
test('blank is missing, zero is data, currency and negative loss normalize',()=>{
  assert.equal(C.numberValue('  ',F('revenue')),null);assert.equal(C.numberValue('0',F('revenue')),0);assert.equal(C.numberValue('￥1,200.50',F('revenue')),1200.5);assert.equal(C.numberValue('($12)',F('profit')),-12);assert.equal(C.numberValue('75%',F('roi')),75);assert.throws(()=>C.numberValue(-1,F('installs')));assert.throws(()=>C.numberValue(3.1,F('installs')));assert.throws(()=>C.numberValue('abc',F('revenue')));
});
test('calculated fields only fill missing, divide by zero remains missing',()=>{
  const r=C.completeValues({spend:100,revenue:80,installs:200,impressions:1000,cpi:.7});assert.equal(r.values.cpi,.7);assert.equal(r.values.roi,80);assert.equal(r.values.profit,-20);assert.equal(r.values.ecpm,80);assert.ok(!r.computed.includes('cpi'));assert.ok(C.consistency(r.values).some(s=>s.includes('CPI')));
  assert.equal(C.completeValues({spend:0,revenue:0,installs:0}).values.roi,null);
});
test('calendar dates, next date, duplicate locking and invalid numbers',()=>{
  assert.equal(C.normalizeDate('2026/2/30'),null);assert.equal(C.nextDate('2026-12-31'),'2027-01-01');assert.equal(C.nextDate('2028-02-28'),'2028-02-29');assert.throws(()=>C.validateRows([row('2026-12-07',baseline)],[row('2026-12-07',baseline)]),/已有正式/);assert.throws(()=>C.validateRows([row('2026-12-07',{})]),/至少/);
});
test('ratios compare percentage points, negative profit has no misleading growth percent',()=>{
  const c=C.compare(row('2026-12-08',{roi:90,profit:-10}),row('2026-12-07',{roi:80,profit:-20}));assert.equal(c.find(x=>x.key==='roi').delta,10);assert.equal(c.find(x=>x.key==='profit').pct,null);
});
test('matching pairs give weighted ratios; calendar window ignores old rows',()=>{
  const records=[row('2026-11-01',{spend:999,revenue:0}),row('2026-12-05',{spend:100,revenue:50,installs:200}),row('2026-12-07',{spend:300,revenue:300,installs:300}),row('2026-12-08',{spend:200})];
  assert.equal(C.weighted(records.slice(1),'roi'),87.5);const d=C.analysisData({name:'测试',records},7);assert.equal(d.records.length,3);assert.equal(d.near3.count,2);assert.equal(d.near7.averages.roi,87.5);assert.equal(d.gapDays,1);
  assert.match(C.localSummary(C.analysisData({name:'单日',records:[row('2026-12-07',baseline)]})).summary,/只有一天/);
});
test('API configuration, effort metadata, request and response protocol shapes',()=>{
  assert.equal(C.normalizeBase('https://example.com/v1/chat/completions'),'https://example.com/v1');assert.equal(C.normalizeBase('http://localhost:9123'), 'http://localhost:9123/v1');assert.throws(()=>C.normalizeBase('http://example.com'));assert.throws(()=>C.normalizeBase('https://a:b@example.com'));
  assert.deepEqual(C.effortOptions('custom',{supported_reasoning_efforts:['low','high','invalid']}).values,['default','low','high']);assert.deepEqual(C.effortOptions('custom').values,['default']);
  const r=C.requestBody({baseURL:'https://api.openai.com/v1',protocol:'auto',model:'test',effort:'high'},'s','p',1000);assert.equal(r.endpoint,'responses');assert.deepEqual(r.body.reasoning,{effort:'high'});
  const chat=C.requestBody({baseURL:'https://example.com/v1',protocol:'auto',model:'test',effort:'default'},'s','p');assert.equal(chat.endpoint,'chat/completions');assert.ok(!('reasoning_effort' in chat.body));
  assert.equal(C.responseText({output:[{content:[{type:'output_text',text:'你好'}]}]}),'你好');assert.equal(C.responseText({choices:[{message:{content:'OK'}}]}),'OK');assert.deepEqual(C.jsonContent('```json\n{"rows":[]}\n```'),{rows:[]});
});
test('workspace normalizes old backups and interrupted conversations safely',()=>{
  assert.deepEqual(C.normalizeWorkspace(),{turns:[]});
  const turns=[null,{id:'x',question:'问题',status:'pending',answer:'',model:'test'},{id:'x',question:'重复',status:'complete',answer:'重复'},{id:'empty',question:'',status:'complete',answer:'空'},{id:'done',question:'问题二',status:'complete',answer:''}];
  const normalized=C.normalizeWorkspace({turns},true);assert.equal(normalized.turns.length,2);assert.equal(normalized.turns[0].status,'cancelled');assert.match(normalized.turns[0].error,/上次回答未完成/);assert.equal(normalized.turns[1].status,'error');assert.equal(C.normalizeWorkspace({turns}).turns[0].status,'pending');
});
test('workspace retains bounded complete conversational pairs, excludes failed turns',()=>{
  const turns=Array.from({length:15},(_,i)=>({id:String(i),question:'Q'+i,answer:'A'+i,status:'complete'}));
  turns.push({id:'failed',question:'failed',answer:'',status:'error'});
  const history=C.workspaceHistory({turns});assert.equal(history.count,12);assert.equal(history.omitted,3);assert.deepEqual(history.messages[0],{role:'user',content:'Q3'});assert.deepEqual(history.messages.at(-1),{role:'assistant',content:'A14'});assert.ok(!JSON.stringify(history).includes('failed'));
  assert.equal(C.workspaceHistory({turns:[{id:'long',question:'x',answer:'a'.repeat(49000),status:'complete'}]}).count,0);
});
test('workspace sends report context and real user/assistant roles for both protocols',()=>{
  const workspace={turns:[{id:'one',question:'上一个问题',answer:'上一个回答',status:'complete'}]};
  const base={baseURL:'https://example.com/v1',model:'custom',effort:'high'};
  const chat=C.workspaceRequest({...base,protocol:'chat'},'system',{product:'Only A'},workspace,'下一步怎么做',2048);
  assert.deepEqual(chat.body.messages.map(m=>m.role),['system','user','user','assistant','user']);assert.match(chat.body.messages[1].content,/Only A/);assert.equal(chat.body.messages.at(-1).content,'下一步怎么做');assert.equal(chat.body.reasoning_effort,'high');assert.equal(chat.historyCount,1);
  const responses=C.workspaceRequest({...base,protocol:'responses'},'system',{product:'Only A'},workspace,'下一步怎么做',2048);
  assert.equal(responses.body.instructions,'system');assert.deepEqual(responses.body.input.map(m=>m.role),['user','user','assistant','user']);assert.deepEqual(responses.body.reasoning,{effort:'high'});assert.equal(responses.body.max_output_tokens,2048);
  assert.throws(()=>C.workspaceRequest(base,'system',{},workspace,''),/请输入/);assert.throws(()=>C.workspaceRequest(base,'system',{},workspace,'a'.repeat(6001)),/请输入/);assert.throws(()=>C.workspaceRequest(base,'system',{long:'a'.repeat(180001)},workspace,'q'),/报告内容过长/);
});
test('report history detects deleted/corrected rows without invalidating for a later day or new IDs',()=>{
  const product={name:'测试',records:[row('2026-11-01',baseline),row('2026-12-07',baseline)]};
  const data=C.analysisData(product,7);
  assert.equal(C.reportDataChanged(data,{...product,records:[...product.records,row('2026-12-08',baseline)]}),false);
  assert.equal(C.reportDataChanged(data,{...product,records:product.records.map(r=>({...r,id:'new'}))}),false);
  assert.equal(C.reportDataChanged(data,{...product,records:[product.records[1]]}),true,'previous comparison may be outside the analysis window');
  assert.equal(C.reportDataChanged(data,{...product,records:[]}),true);
  assert.equal(C.reportDataChanged(data,{...product,records:[product.records[0],row('2026-12-07',{...baseline,revenue:99})]}),true);
  const restored=C.restoreReportData(data,{...product,records:[]});
  assert.equal(restored.previous.date,'2026-11-01');assert.equal(restored.records.length,1);assert.deepEqual(restored.near7,data.near7);
  assert.throws(()=>C.restoreReportData({...data,latest:{date:'2026-12-08'}},product),/日期与数据不一致/);
});
