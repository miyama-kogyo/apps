const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync(__dirname + '/AnomalyMorningDigest.gs', 'utf8');
function setup() {
  const props = {}, sends = [], triggers = [], charts = [];
  const blob = {setName(){return this;},getBytes(){return [1,2,3];}};
  const builder = () => {
    const chart = {columns:[],rows:[],options:{},addColumn(type,name){this.columns.push(name);return this;},addRow(row){this.rows.push(row);return this;},setDataTable(data){this.data=data;return this;},setDimensions(){return this;},setColors(colors){this.colors=colors;return this;},setLegendPosition(){return this;},setOption(key,value){this.options[key]=value;return this;},setBackgroundColor(){return this;},build(){charts.push(this);return {getAs:()=>blob};}};
    return chart;
  };
  let now = '2026-11-30T21:01:00Z', quota = 50, fail = false, recipients = ['ysugimoto@miyama-unitec.co.jp'];
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } }
  const c = {Date: Clock, console: {log() {}}, verifyNotifierOwner() {}, decodeDocument: d => d,
    Charts:{ColumnType:{STRING:'string',NUMBER:'number'},Position:{BOTTOM:'bottom'},newDataTable:builder,newLineChart:builder},
    notifierProperties: () => ({getProperty: k => props[k] || null, setProperty: (k,v) => {props[k] = v;}, deleteProperty: k => {delete props[k];}}),
    firestoreRead: (path, body) => body ? [] : {recipients},
    Utilities: {formatDate(date, zone, format) {const iso = new Date(date.getTime() + 9 * 3600000).toISOString(); return format === 'H' ? String(Number(iso.slice(11,13))) : format === 'yyyy-MM-dd' ? iso.slice(0,10) : iso.slice(0,16).replace('T',' ');}},
    LockService: {getScriptLock: () => ({tryLock: () => true, waitLock() {}, releaseLock() {}})},
    ScriptApp: {getProjectTriggers: () => triggers, newTrigger: name => ({timeBased: () => ({everyMinutes: () => ({create: () => triggers.push({getHandlerFunction: () => name})})})})},
    MailApp: {getRemainingDailyQuota: () => quota, sendEmail: message => {sends.push(message); if (fail) throw Error('uncertain');}}
  };
  vm.createContext(c); vm.runInContext(source, c);
  const report = {today:'2026-12-01',previous:'2026-11-30',months:['2026-12'],counts:{'2026-12':{'1G':0,'3G':0,'4G':0,'5G':0}},daily:[],changes:[],collectedAt:now};
  const collect = c.morningCollect;
  c.morningCollect = () => report;
  return {c, props, sends, triggers, charts, report, collect, set now(v) {now=v;}, set quota(v) {quota=v;}, set fail(v) {fail=v;}, set recipients(v) {recipients=v;}};
}
const t = setup();
assert.equal(t.c.morningPreviousDay('2026-11-30'), '2026-11-27');
assert.equal(t.c.morningPreviousDay('2027-01-04'), '2027-01-01');
assert.equal(t.c.morningMonths('2026-12-01')[0], '2026-01');
assert.equal(t.c.morningStop({occurrenceTime:'23:30',restartTime:'01:30'}),120);
assert.equal(t.c.morningStop({occurrenceTime:'24:00',restartTime:'01:00'}),null);
assert.equal(t.c.morningStop({occurrenceTime:'09:00'}),null);
assert.equal(t.c.morningTopics({occurrenceTime:'09:00',restartTime:'10:59'}).length,0);
assert.equal(t.c.morningTopics({occurrenceTime:'09:00',restartTime:'11:00'}).length,1);
assert.equal(t.c.morningTopics({traceback:'保留なし'}).length,0);
assert.equal(t.c.morningTopics({traceback:'2075個保留'}).length,1);
assert.equal(t.c.morningTopics({qualityResponse:'品質判断待ち'}).length,1);
assert.equal(t.c.morningTopics({qualityResponse:'品質判断待ち→判定済'}).length,0);
assert.equal(t.c.morningTopics({anomalyContent:'センサー異常'}).length,0);
assert.equal(t.c.morningTopics({changePointContent:'センサー位置調整'}).length,1);
assert.equal(t.c.morningTopics({anomalyContent:'５－３ ズレ打ち'}).length,1);
assert.equal(t.c.morningGroup({department:'１Ｇ'}),'1G');
for (const item of [{type:'sudden'}, {switchStatus:'canceled'}, {switchStatus:'completed'}, {approvalStatus:'approved'}, {actualSwitchDate:'2026-12-02'}]) assert.equal(!!t.c.morningPlanned({type:'planned',department:'1G',occurrenceDate:'2026-12-01',...item},'2026-12-01'),false);
assert.ok(t.c.morningPlanned({type:'planned',department:'1G',occurrenceDate:'2026-12-01'},'2026-12-01'));
for (const value of ['bad','a@x.test\r\nBcc:b@x.test','a@-x.test',null]) assert.throws(() => t.c.morningEmail(value));
assert.equal(t.c.morningEmail(' A@Example.com '),'a@example.com');
t.c.enableAnomalyMorningDigest(); t.c.enableAnomalyMorningDigest(); assert.equal(t.triggers.length,1);
assert.equal(t.props.ANOMALY_MORNING_START_DAY,'2026-12-02');
t.c.pollAnomalyMorningDigest(); assert.equal(t.sends.length,0);
t.props.ANOMALY_MORNING_START_DAY='2026-12-01';
t.c.pollAnomalyMorningDigest(); t.c.pollAnomalyMorningDigest(); assert.equal(t.sends.length,1);
t.recipients=['new@example.com']; t.c.pollAnomalyMorningDigest(); assert.equal(t.sends.length,1);
t.now='2026-12-01T21:01:00Z'; t.c.pollAnomalyMorningDigest(); assert.equal(t.sends[1].to,'new@example.com');
for (const now of ['2026-12-04T21:01:00Z','2026-12-05T21:01:00Z','2026-12-01T20:59:00Z','2026-12-02T00:00:00Z']) {
  const s=setup();s.now=now;s.props.ANOMALY_MORNING_START_DAY='2026-01-01';s.props.ANOMALY_MORNING_ENABLED='true';s.c.pollAnomalyMorningDigest();assert.equal(s.sends.length,0);
}
for (const mode of ['empty','quota','read','send']) {
  const s=setup();s.props.ANOMALY_MORNING_START_DAY='2026-01-01';s.props.ANOMALY_MORNING_ENABLED='true';
  if(mode==='empty')s.recipients=[];
  if(mode==='quota')s.quota=0;
  if(mode==='read')s.c.morningCollect=()=>{throw Error('read failed');};
  if(mode==='send')s.fail=true;
  if(mode==='empty')s.c.pollAnomalyMorningDigest(); else assert.throws(()=>s.c.pollAnomalyMorningDigest());
  assert.equal(s.sends.length,mode==='send'?1:0);
  if(mode==='send'){s.fail=false;s.c.pollAnomalyMorningDigest();assert.equal(s.sends.length,1);assert.match(s.props['ANOMALY_MORNING_JOB_2026-12-01'],/uncertain/);}
}
{const s=setup();s.c.sendAnomalyMorningTrial20261127();s.c.sendAnomalyMorningTrial20261127();assert.equal(s.sends.length,1);assert.equal(s.sends[0].to,'ysugimoto@miyama-unitec.co.jp');assert.match(s.sends[0].subject,/試験配信/);assert.equal(s.props.ANOMALY_MORNING_ENABLED,undefined);}
console.log('PASS: calendar, topics, duration, plans, email validation, start day, weekdays/time window, recipient changes/removal, quota, failed reads, uncertain/duplicate sends, trial isolation');
{
  const s=setup();
  s.c.morningReadRange=(collection,field,from)=>{
    if(collection==='anomalies')return [{department:'品質',occurrenceDate:'2026-11-27'},{department:'金型技術',occurrenceDate:'2026-11-27'}];
    if(from==='2026-11-30')return [];
    const items=[
      {_name:'one',department:'1G',type:'planned',occurrenceDate:'2026-11-27',actualSwitchDate:'2026-11-27',approvalStatus:'approved',content:'<script>alert(1)</script>'},
      {_name:'two',department:'品質',type:'sudden',occurrenceDate:'2026-11-27',content:'計画外内容'},
      {_name:'later',department:'1G',type:'planned',occurrenceDate:'2026-11-27',actualSwitchDate:'2026-11-28'},
      {_name:'earlier',department:'金型技術',type:'planned',occurrenceDate:'2026-11-25',actualSwitchDate:'2026-11-27'}
    ];
    return items.filter(item=>item[field]==='2026-11-27');
  };
  const r=s.collect('2026-11-30','2026-11-27');
  assert.equal(r.counts['2026-11']['品質'],1);assert.equal(r.counts['2026-11']['金型技術'],1);
  assert.equal(r.previousChanges.length,3);assert.equal(r.previousChanges.filter(x=>x._name==='one').length,1);
  assert.equal(s.c.morningChangeStatus(r.previousChanges.find(x=>x._name==='one')),'完了');
  assert.equal(s.c.morningChangeDate({type:'sudden',occurrenceDate:'2026-11-27',actualSwitchDate:'2026-11-28'}),'2026-11-27');
  const message=s.c.morningMessage(r,false);
  assert.match(message.body,/品質: 1件/);assert.match(message.body,/金型技術: 1件/);
  assert.match(message.body,/【前日の変化点】/);assert.match(message.body,/【本日予定の変化点】/);
  assert.match(message.htmlBody,/cid:monthlyAnomalies/);assert.ok(message.inlineImages.monthlyAnomalies);
  assert.ok(message.body.indexOf('【前日の異常トピックス】') < message.body.indexOf('【月別件数推移】'));
  assert.ok(message.htmlBody.indexOf('【前日の異常トピックス】') < message.htmlBody.indexOf('cid:monthlyAnomalies'));
  assert.ok(message.htmlBody.indexOf('停止時間不明:') < message.htmlBody.indexOf('cid:monthlyAnomalies'));
  assert.ok(message.htmlBody.indexOf('【前日の変化点】') < message.htmlBody.indexOf('cid:monthlyAnomalies'));
  assert.ok(message.htmlBody.indexOf('【本日予定の変化点】') < message.htmlBody.indexOf('cid:monthlyAnomalies'));
  assert.ok(message.body.indexOf('【本日予定の変化点】') < message.body.indexOf('【月別件数推移】'));
  assert.ok(message.htmlBody.endsWith('</tbody></table></div></body></html>'));
  assert.ok(!message.htmlBody.includes('<script>'));assert.match(message.htmlBody,/&lt;script&gt;/);
  const chart=s.charts.at(-1);assert.equal(chart.data.columns.length,7);assert.equal(new Set(chart.colors).size,6);assert.equal(chart.data.rows.length,12);
  assert.equal(chart.data.rows.at(-1)[5],1);assert.equal(chart.data.rows.at(-1)[6],1);
}
{const s=setup();s.props.ANOMALY_MORNING_START_DAY='2026-01-01';s.props.ANOMALY_MORNING_ENABLED='true';s.c.morningMonthlyChart=()=>{throw Error('chart failure');};assert.throws(()=>s.c.pollAnomalyMorningDigest(),/chart failure/);assert.equal(s.sends.length,0);assert.equal(s.props['ANOMALY_MORNING_JOB_2026-12-01'],undefined);}
console.log('PASS: six departments, chart series/colors/inline PNG, HTML escaping, previous change dates/deduplication/status, rendering failure before send');
{const s=setup();s.c.sendAnomalyMorningTrial20261127();const first=s.props['ANOMALY_MORNING_TRIAL_2026-11-27_YS'];s.c.sendAnomalyMorningTrial20261127V2();s.c.sendAnomalyMorningTrial20261127V2();assert.equal(s.sends.length,2);assert.equal(s.sends[1].to,'ysugimoto@miyama-unitec.co.jp');assert.ok(s.sends[1].inlineImages.monthlyAnomalies);assert.equal(s.props['ANOMALY_MORNING_TRIAL_2026-11-27_YS'],first);assert.equal(s.props.ANOMALY_MORNING_ENABLED,undefined);}
console.log('PASS: authorized V2 resend once, original history and schedule preserved');
{const s=setup();s.c.sendAnomalyMorningTrial20261127V2();const previous=s.props['ANOMALY_MORNING_TRIAL_2026-11-27_YS_V2'];s.c.sendAnomalyMorningTrial20261127V3();s.c.sendAnomalyMorningTrial20261127V3();assert.equal(s.sends.length,2);assert.equal(s.sends[1].to,'ysugimoto@miyama-unitec.co.jp');assert.ok(s.sends[1].htmlBody.indexOf('【本日予定の変化点】')<s.sends[1].htmlBody.indexOf('cid:monthlyAnomalies'));assert.equal(s.props['ANOMALY_MORNING_TRIAL_2026-11-27_YS_V2'],previous);assert.equal(s.props.ANOMALY_MORNING_ENABLED,undefined);}
console.log('PASS: authorized chart-last V3 resend once, previous history preserved');
