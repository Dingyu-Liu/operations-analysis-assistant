(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OpsCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  // Safari 15.0 (macOS 12.0) compatibility.
  if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{value:function(index){index=Math.trunc(index)||0;return this[index<0?this.length+index:index];},configurable:true,writable:true});
  const FIELDS = [
    {key:'spend',label:'FB全球消耗',unit:'$',kind:'money'},
    {key:'installs',label:'FB全球安装',unit:'次',kind:'integer'},
    {key:'cpi',label:'FB全球CPI',unit:'$',kind:'money'},
    {key:'value',label:'FB全球价值',unit:'$',kind:'money'},
    {key:'roas',label:'FB全球ROAS',unit:'%',kind:'percent'},
    {key:'revenue',label:'收入',unit:'$',kind:'money'},
    {key:'roi',label:'ROI',unit:'%',kind:'percent'},
    {key:'kpi',label:'KPI',unit:'',kind:'text'},
    {key:'request',label:'投放需求',unit:'',kind:'text'},
    {key:'impressions',label:'展示',unit:'次',kind:'integer'},
    {key:'ipu',label:'IPU',unit:'次/安装',kind:'number'},
    {key:'arpu',label:'ARPU',unit:'$/安装',kind:'money'},
    {key:'profit',label:'利润',unit:'$',kind:'money',negative:true},
    {key:'ecpm',label:'eCPM',unit:'$/千次展示',kind:'money'}
  ];
  const NUMERIC = FIELDS.filter(f=>f.kind!=='text');
  const emptyValues = () => Object.fromEntries(FIELDS.map(f=>[f.key,f.kind==='text'?'':null]));
  const cleanText = text => String(text??'').replace(/&#x20;|&nbsp;|&#32;/gi,' ').normalize('NFKC').trim();
  const normalizeLabel = label => cleanText(label).replace(/\*|\s|[()（）]|\$|美元|美金|\/安装|\/千次展示|%/g,'').toLowerCase();
  const aliases = Object.fromEntries(FIELDS.flatMap(f=>[[normalizeLabel(f.label),f.key],[f.key.toLowerCase(),f.key]]));
  Object.assign(aliases,{'日期':'date','数据日期':'date','date':'date','时间':'date','fb消耗':'spend','消耗':'spend','花费':'spend','安装':'installs','安装量':'installs','cpi':'cpi','fb价值':'value','价值':'value','roas':'roas','展示次数':'impressions','展示量':'impressions','impressions':'impressions','投放备注':'request','备注':'request'});
  function fieldFor(label) {
    const normalized=normalizeLabel(label).replace(/^[0-9]+[.·、-]*/, '');
    return aliases[normalized] || FIELDS.find(f=>normalized===normalizeLabel(f.label)+'次')?.key || null;
  }
  function normalizeDate(value) {
    const match=cleanText(value).match(/^(\d{4})[\/.年-](\d{1,2})[\/.月-](\d{1,2})(?:日)?(?:\s.*)?$/);
    if(!match)return null;
    const day=`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
    const d=new Date(day+'T00:00:00Z');
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day?day:null;
  }
  function nextDate(day) {
    if(!normalizeDate(day))throw Error('日期无效');
    const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);
  }
  function numberValue(value, field) {
    if(value===null||value===undefined||value==='')return null;
    if(typeof value==='number') {
      if(!Number.isFinite(value))throw Error(`${field.label}不是有效数字`);
      if(value<0&&!field.negative)throw Error(`${field.label}不能为负数`);
      if(field.kind==='integer'&&!Number.isSafeInteger(value))throw Error(`${field.label}须为整数`);
      return value;
    }
    let text=cleanText(value).replace(/\*\*/g,'');
    if(!text)return null;
    if(/^(?:未填|暂无|无数据|n\/a|--?|#DIV\/0!|null|undefined)$/i.test(text))return null;
    text=text.replace(/\s|\$|¥|￥|USD|CNY|人民币|美元|美金/gi,'');
    if(field.kind==='percent')text=text.replace(/%$/,'');
    if(/^\(.*\)$/.test(text))text='-'+text.slice(1,-1);
    if(!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(text))throw Error(`${field.label}：请填写数字，缺失项留空`);
    return numberValue(Number(text.replace(/,/g,'')),field);
  }
  function normalizeValues(raw) {
    return Object.fromEntries(FIELDS.map(f=>[f.key,f.kind==='text'?cleanText(raw?.[f.key]).slice(0,2000):numberValue(raw?.[f.key],f)]));
  }
  function formulas(values) {
    const v=values;
    const ratio=(a,b,scale=1)=>a!==null&&b!==null&&b!==0?a/b*scale:null;
    return {cpi:ratio(v.spend,v.installs),roas:ratio(v.value,v.spend,100),roi:ratio(v.revenue,v.spend,100),ipu:ratio(v.impressions,v.installs),arpu:ratio(v.revenue,v.installs),profit:v.revenue!==null&&v.spend!==null?v.revenue-v.spend:null,ecpm:ratio(v.revenue,v.impressions,1000)};
  }
  function completeValues(raw) {
    const values=normalizeValues(raw), computed=[];
    for(const [key,value]of Object.entries(formulas(values)))if(values[key]===null&&value!==null){values[key]=Math.round((value+Number.EPSILON)*100)/100;computed.push(key);}
    return {values,computed};
  }
  function consistency(values) {
    return Object.entries(formulas(values)).flatMap(([key,expected])=>{
      if(values[key]===null||expected===null)return [];
      if(Math.abs(expected-values[key])<=0.011)return [];
      return [`${FIELDS.find(f=>f.key===key).label}为${values[key]}，按当前数据计算约${expected.toFixed(2)}，请核对统计口径。`];
    });
  }
  function format(value,field,currency='$') {
    if(value===null||value===undefined||value==='')return '—';
    if(field.kind==='text')return String(value);
    const num=Number(value);if(!Number.isFinite(num))return '—';
    const text=num.toLocaleString('en-US',{minimumFractionDigits:field.kind==='integer'?0:2,maximumFractionDigits:field.kind==='integer'?0:2});
    return field.kind==='percent'?text+'%':field.kind==='money'?currency+text:text;
  }
  function splitCSV(text,delimiter) {
    const rows=[];let row=[],value='',quoted=false;
    for(let i=0;i<text.length;i++) {
      const c=text[i];
      if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
      else if(c===delimiter&&!quoted){row.push(value);value='';}
      else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(v=>v.trim()))rows.push(row);row=[];value='';}
      else value+=c;
    }
    row.push(value);if(row.some(v=>v.trim()))rows.push(row);return rows;
  }
  function parsePaste(raw, defaultDate) {
    const text=String(raw??'').replace(/&#x20;|&nbsp;|&#32;/gi,' ').normalize('NFKC').replace(/^[\r\n]+|[\r\n]+$/g,'');
    if(!text.trim())throw Error('请先粘贴数据');
    if(text.length>120000)throw Error('一次最多粘贴12万字，请分批录入');
    const lines=text.split(/\r?\n/).filter(l=>l.trim());
    const labelled={};let labelCount=0;
    for(const line of lines){const m=line.match(/^([^:：]{1,40})[:：]\s*(.*)$/);if(m){const key=fieldFor(m[1]);if(key){labelled[key]=m[2];labelCount++;}}}
    if(labelCount>=3){const day=normalizeDate(labelled.date)||defaultDate;return {rows:[{date:day,values:normalizeValues(labelled)}],warnings:[],method:'按指标名称识别'};}
    let rows;
    if(lines.some(l=>l.includes('\t')))rows=splitCSV(text,'\t');
    else if(lines.some(l=>l.includes('|')))rows=lines.map(l=>l.trim().replace(/^\|/,'').replace(/\|$/,'').split('|')).filter(row=>!row.every(cell=>/^\s*:?-+:?\s*$/.test(cell)));
    else if(lines[0]?.includes(','))rows=splitCSV(text,',');
    else rows=lines.map(l=>l.trim().split(/\s+/));
    rows=rows.map(row=>row.map(cleanText)).filter(row=>row.some(Boolean));
    const warnings=[],result=[];let header=null;
    for(const row of rows){
      const keys=row.map(fieldFor);
      if(keys.filter(Boolean).length>=3){header=keys;continue;}
      if(row.every(cell=>!cell||/^:?-+:?$/.test(cell)))continue;
      let values={},date=defaultDate;
      const aligned=[...row];
      if(header&&!header.includes('date')&&aligned.length===header.length+1){const i=aligned.findIndex(v=>normalizeDate(v));if(i>=0)date=normalizeDate(aligned.splice(i,1)[0]);}
      if(header&&aligned.length===header.length){
        header.forEach((key,i)=>{if(key==='date'){if(aligned[i]&&!normalizeDate(aligned[i]))throw Error('表格中的日期无效，请核对');date=normalizeDate(aligned[i])||date;}else if(key)values[key]=aligned[i];});
      }else{
        if(header)warnings.push('源数据列数与表头不一致，已尝试按原表指标顺序识别，务必逐项核对。');
        const compact=row.filter(Boolean),dateIndex=compact.findIndex(v=>normalizeDate(v));
        if(dateIndex>=0)date=normalizeDate(compact.splice(dateIndex,1)[0]);
        if(compact.length===FIELDS.length){FIELDS.forEach((f,i)=>values[f.key]=compact[i]);}
        else if(compact.length===NUMERIC.length){NUMERIC.forEach((f,i)=>values[f.key]=compact[i]);warnings.push('未提供KPI和投放需求，已按其余12项指标的原表顺序识别，请核对。');}
        else throw Error('无法可靠对齐这段数据。请保留表头一起复制，或配置AI后使用智能识别。');
      }
      if(!normalizeDate(date))throw Error('数据没有有效日期，请先选择日期');
      result.push({date,values:normalizeValues(values)});
    }
    if(!result.length)throw Error('没有识别到数据行');
    if(result.length>100)throw Error('一次最多识别100天，请分批录入');
    const dates=new Set();for(const row of result){if(dates.has(row.date))throw Error(`识别结果出现重复日期${row.date}，请补齐各行日期`);dates.add(row.date);}
    return {rows:result,warnings:[...new Set(warnings)],method:header&&!warnings.some(w=>w.includes('列数'))?'按表头识别':'按原表顺序识别'};
  }
  function validateRows(rows,existing=[]) {
    const dates=new Set(existing.map(r=>r.date));
    return rows.map(row=>{
      const date=normalizeDate(row.date);if(!date)throw Error('请选择有效日期');
      if(dates.has(date))throw Error(`${date}已有正式数据，不能重复保存或自动覆盖`);dates.add(date);
      const values=normalizeValues(row.values);
      if(!NUMERIC.some(f=>values[f.key]!==null))throw Error(`${date}至少需要填写一项数值`);
      return {date,values};
    });
  }
  function compare(current,previous) {
    return FIELDS.map(field=>{
      const now=current?.values[field.key]??null,before=previous?.values[field.key]??null;
      if(field.kind==='text')return {key:field.key,current:now,previous:before,delta:null,pct:null};
      const both=now!==null&&before!==null,delta=both?now-before:null;
      return {key:field.key,current:now,previous:before,delta,pct:both&&before>0?delta/before*100:null};
    });
  }
  function weighted(records,key) {
    const pairs={cpi:['spend','installs',1],roas:['value','spend',100],roi:['revenue','spend',100],ipu:['impressions','installs',1],arpu:['revenue','installs',1],ecpm:['revenue','impressions',1000]};
    if(pairs[key]){const [a,b,scale]=pairs[key],valid=records.filter(r=>r.values[a]!==null&&r.values[b]!==null);if(!valid.length)return null;const denominator=valid.reduce((s,r)=>s+r.values[b],0);return denominator?valid.reduce((s,r)=>s+r.values[a],0)/denominator*scale:null;}
    const values=records.map(r=>r.values[key]).filter(v=>typeof v==='number');return values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  }
  function analysisData(product, days=7) {
    const all=[...product.records].sort((a,b)=>a.date.localeCompare(b.date));if(!all.length)throw Error('请先确认至少一天的数据');
    const latest=all.at(-1),previous=all.at(-2)||null;
    const cutoff=new Date(latest.date+'T00:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()-(days||36500)+1);
    const selected=all.filter(r=>!days||r.date>=cutoff.toISOString().slice(0,10));
    const window=days=>{const start=new Date(latest.date+'T00:00:00Z');start.setUTCDate(start.getUTCDate()-days+1);return all.filter(r=>r.date>=start.toISOString().slice(0,10));};
    const aggregate=rows=>Object.fromEntries(NUMERIC.map(f=>[f.key,weighted(rows,f.key)]));
    return {product:product.name,currency:product.currency||'USD',latest,previous,comparison:compare(latest,previous),records:selected,rangeDays:days,near3:{count:window(3).length,averages:aggregate(window(3))},near7:{count:window(7).length,averages:aggregate(window(7))},gapDays:previous?Math.round((new Date(latest.date)-new Date(previous.date))/86400000):null,issues:consistency(latest.values)};
  }
  function reportDataChanged(data,product) {
    const records=product.records.filter(row=>row.date<=data.latest.date);
    if(!records.length)return true;
    const current=analysisData({...product,records},data.rangeDays);
    const rowValue=row=>row?{date:row.date,values:FIELDS.map(f=>row.values[f.key]??(f.kind==='text'?'':null))}:null;
    const signature=d=>JSON.stringify({records:d.records.map(rowValue),previous:rowValue(d.previous)});
    return signature(data)!==signature(current);
  }
  function restoreReportData(raw,product) {
    const days=[0,7,14,30].includes(raw.rangeDays)?raw.rangeDays:7;
    // A historical report keeps its original rows even after a daily record is deleted.
    const source=Array.isArray(raw.records)&&raw.records.length?raw.records:product.records.filter(row=>row.date<=raw.latest.date);
    const rows=[...source];
    if(raw.previous&&!rows.some(row=>row.date===raw.previous.date))rows.push(raw.previous);
    const records=validateRows(rows);
    if(!records.length||records.some(row=>row.date>raw.latest.date)||!records.some(row=>row.date===raw.latest.date))throw Error('备份中的报告日期与数据不一致');
    return analysisData({...product,records},days);
  }
  function localSummary(data) {
    const v=data.latest.values, p=data.previous?.values, notes=[],actions=[];
    if(v.profit!==null)notes.push(v.profit>=0?`最新一天扣广告费后结余${v.profit.toFixed(2)}。`:`最新一天扣广告费后亏损${Math.abs(v.profit).toFixed(2)}。`);
    if(v.roi!==null)notes.push(`收入对广告费的覆盖比例为${v.roi.toFixed(2)}%。`);
    if(p){
      if(v.profit!==null&&p.profit!==null){const delta=v.profit-p.profit;notes.push(`较${data.previous.date}，广告结余${delta>=0?'增加':'减少'}${Math.abs(delta).toFixed(2)}。`);}
      if(v.cpi!==null&&p.cpi!==null&&v.cpi>p.cpi)actions.push('核对相同国家和渠道的获客成本，区分预算变化与投放效率变化。');
      if(v.ecpm!==null&&p.ecpm!==null&&v.ecpm<p.ecpm)actions.push('拆分国家、广告形式和广告平台，检查eCPM下降来源。');
      if(v.ipu!==null&&p.ipu!==null&&v.ipu<p.ipu)actions.push('检查广告请求、填充和展示成功率，并核对当天安装数变化。');
    }else notes.push('当前只有一天数据，作为基准，不判断环比趋势。');
    if(!actions.length)actions.push('持续记录同口径数据，并结合留存、连接成功率判断产品体验与长期收入。');
    return {summary:notes.join(' '),actions,limits:['表中ROI=收入÷广告费；利润仅指收入减广告费，尚未扣除服务器等其他成本。','IPU、ARPU以当天FB安装数为分母；收入和展示如包含老用户，不代表新增用户的真实人均表现。','单日变化只能提示排查方向，不能证明因果关系。']};
  }
  function normalizeBase(raw) {
    const url=new URL(cleanText(raw));if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('请填写不含账号、参数和片段的完整API地址');
    if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('远程API请使用HTTPS；本机服务可以使用HTTP');
    url.pathname=url.pathname.replace(/\/(?:chat\/completions|responses|models)\/?$/,'').replace(/\/+$/,'');
    if(!url.pathname||url.pathname==='/')url.pathname='/v1';return url.toString().replace(/\/$/,'');
  }
  function protocolFor(config) {return config.protocol==='auto'?new URL(config.baseURL).hostname==='api.openai.com'?'responses':'chat':config.protocol;}
  function effortOptions(model,metadata={}) {
    const supplied=metadata.supported_reasoning_efforts||metadata.reasoning_efforts||metadata.capabilities?.reasoning_efforts||metadata.reasoning?.efforts;
    const allowed=['none','minimal','low','medium','high','xhigh','max'];
    if(Array.isArray(supplied))return {values:['default',...new Set(supplied.filter(x=>allowed.includes(x)))],source:'服务商元数据'};
    if(/^o[134](?:-|$)/i.test(model))return {values:['default','low','medium','high'],source:'按模型名称匹配，需用连接测试验证'};
    if(/gpt-[56]|reason|deepseek-r1|qwq|qwen.*think/i.test(model))return {values:['default','low','medium','high','xhigh'],source:'按模型名称匹配；不同服务商支持范围可能不同'};
    return {values:['default'],source:'接口未声明可调思考强度，使用模型默认'};
  }
  function requestBody(config,system,prompt,maxTokens=8000) {
    const protocol=protocolFor(config),effort=config.effort||'default';
    if(protocol==='responses')return {endpoint:'responses',body:{model:config.model,instructions:system,input:prompt,max_output_tokens:maxTokens,...effort!=='default'?{reasoning:{effort}}:{}}};
    const official=new URL(config.baseURL).hostname==='api.openai.com';
    return {endpoint:'chat/completions',body:{model:config.model,messages:[{role:'system',content:system},{role:'user',content:prompt}],...(official?{max_completion_tokens:maxTokens}:{max_tokens:maxTokens}),...effort!=='default'?{reasoning_effort:effort}:{}}};
  }
  function normalizeWorkspace(raw,recoverPending=false) {
    const seen=new Set();
    const turns=(Array.isArray(raw?.turns)?raw.turns:[]).slice(-100).flatMap(turn=>{
      if(!turn||typeof turn.id!=='string'||!turn.id||turn.id.length>100||seen.has(turn.id)||typeof turn.question!=='string'||!turn.question.trim())return [];
      seen.add(turn.id);
      let status=['pending','complete','error','cancelled'].includes(turn.status)?turn.status:'error';
      let error=typeof turn.error==='string'?turn.error.slice(0,2000):'';
      const answer=typeof turn.answer==='string'?turn.answer.slice(0,100000):'';
      if(status==='pending'&&recoverPending){status='cancelled';error='上次回答未完成，可以点击重试。';}
      if(status==='complete'&&!answer.trim()){status='error';error='未收到有效回答，可以点击重试。';}
      return [{id:turn.id.slice(0,100),question:turn.question.slice(0,6000),answer,status,error,createdAt:typeof turn.createdAt==='string'?turn.createdAt.slice(0,100):'',model:typeof turn.model==='string'?turn.model.slice(0,300):''}];
    });
    return {turns};
  }
  function workspaceHistory(raw) {
    const complete=normalizeWorkspace(raw).turns.filter(t=>t.status==='complete');
    const selected=[];let chars=0;
    for(const turn of [...complete].reverse()){
      if(selected.length>=12||chars+turn.question.length+turn.answer.length>48000)break;
      chars+=turn.question.length+turn.answer.length;selected.unshift(turn);
    }
    return {messages:selected.flatMap(t=>[{role:'user',content:t.question},{role:'assistant',content:t.answer}]),count:selected.length,omitted:complete.length-selected.length};
  }
  function workspaceRequest(config,system,context,raw,question,maxTokens=8000) {
    if(typeof question!=='string'||!question.trim()||question.length>6000)throw Error('请输入1至6000字的问题');
    const reportContext=JSON.stringify({type:'report_context',...context});
    if(reportContext.length>180000)throw Error('这份报告内容过长，请缩短分析周期后重新生成报告再追问');
    const history=workspaceHistory(raw);
    const messages=[{role:'user',content:reportContext},...history.messages,{role:'user',content:question.trim()}];
    const request=requestBody(config,system,question,maxTokens);
    if(request.endpoint==='responses')request.body.input=messages;
    else request.body.messages=[{role:'system',content:system},...messages];
    return {...request,historyCount:history.count};
  }
  function responseText(response) {
    if(typeof response.output_text==='string')return response.output_text;
    const content=response.choices?.[0]?.message?.content;
    if(typeof content==='string')return content;
    if(Array.isArray(content))return content.map(c=>c.text||'').join('\n');
    return (response.output||[]).flatMap(item=>item.content||[]).filter(c=>c.type==='output_text').map(c=>c.text||'').join('\n');
  }
  function jsonContent(text) {
    const clean=String(text).replace(/^\s*```(?:json)?\s*/,'').replace(/\s*```\s*$/,'').trim();
    try{return JSON.parse(clean);}catch{const start=clean.indexOf('{'),end=clean.lastIndexOf('}');if(start>=0&&end>start)return JSON.parse(clean.slice(start,end+1));throw Error('AI未返回可识别的数据结构，请重试或手动填写');}
  }
  return {FIELDS,NUMERIC,emptyValues,cleanText,normalizeDate,nextDate,numberValue,normalizeValues,formulas,completeValues,consistency,format,parsePaste,validateRows,compare,weighted,analysisData,reportDataChanged,restoreReportData,localSummary,normalizeBase,protocolFor,effortOptions,requestBody,normalizeWorkspace,workspaceHistory,workspaceRequest,responseText,jsonContent};
});
