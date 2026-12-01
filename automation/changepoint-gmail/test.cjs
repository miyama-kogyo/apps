const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const source = ['Code.gs','ContentChangeNotification.gs','WorkflowRouteNotification.gs','DeliverySwitchNotification.gs'].map(file=>fs.readFileSync(`${__dirname}/${file}`,'utf8')).join('\n');
const prefix = 'projects/abnreport-fd733/databases/(default)/documents';
const at = '2026-10-08T01:00:00.123456Z';
const record = (overrides = {}) => ({_name:`${prefix}/changepoints/test card`,type:'planned',approvalStatus:'draft',approvalRequestedAt:at,planneddepartment:'Sender',department:'Receiver',createdBy:'Creator',content:'Test only',...overrides});
function encoded(item) {
  const encode = (v,k='') => v===null?{nullValue:null}:Array.isArray(v)?{arrayValue:{values:v.map(x=>encode(x))}}:typeof v==='object'?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([key,value])=>[key,encode(value,key)]))}}:typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:k.endsWith('At')?{timestampValue:v}:{stringValue:v};
  return {name:item._name,fields:Object.fromEntries(Object.entries(item).filter(([k])=>k!=='_name').map(([k,v])=>[k,encode(v,k)]))};
}
function setup() {
  const state = {ALLOWED_RECIPIENTS:'sender@example.com,receiver@example.com',START_AT:'2026-10-08T00:00:00Z',ENABLED:'true'};
  const writes = [], sent = [], requests = [], triggers = [], deleted = [];
  const props = {getProperty:k=>state[k]??null,getProperties:()=>({...state}),setProperty(k,v){writes.push(k);state[k]=v;return this;},deleteProperty(k){delete state[k];return this;}};
  const env = {owner:'miyama.firebase@gmail.com',quota:100,records:[record()],resetRecords:[],lock:true,
    departments:[{_name:'sender',name:'Sender',approverName:'Sender Boss',approverEmail:'sender@example.com',notificationEmail:'origin-notify@example.com'},{_name:'receiver',name:'Receiver',approverName:'Receiver Boss',approverEmail:'receiver@example.com',notificationEmail:'receiver-notify@example.com'}]};
  const ctx = {console:{log(){},warn(){},error(){}},PropertiesService:{getScriptProperties:()=>props},Session:{getEffectiveUser:()=>({getEmail:()=>env.owner})},
    Date:class extends Date { constructor(...args){super(...(args.length?args:[env.now||Date.now()]));} static now(){return env.now?Date.parse(env.now):Date.now();} },
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),formatDate(d,zone,format){
      const jst=new Date(d.getTime()+9*60*60*1000);
      if(format==='yyyy-MM-dd')return jst.toISOString().slice(0,10);
      if(format==='HH')return String(jst.getUTCHours()).padStart(2,'0');
      if(format==='u')return String(jst.getUTCDay()||7);
      return d.toISOString();
    }},
    LockService:{getScriptLock:()=>({tryLock:()=>env.lock,releaseLock(){env.released=true;}})},
    MailApp:{getRemainingDailyQuota:()=>env.quota,sendEmail:m=>{sent.push(m);if(env.sendError)throw new Error('uncertain transport');}},
    ScriptApp:{getOAuthToken:()=>'test-token',getProjectTriggers:()=>triggers,deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),newTrigger:name=>({timeBased:()=>({everyMinutes:n=>({create(){assert.equal(n,5);triggers.push({getHandlerFunction:()=>name});}})})})},
    UrlFetchApp:{fetch(url,options){
      requests.push({url,options});
      assert.equal(options.headers.Authorization,'Bearer test-token');
      assert.ok(['get','post','delete'].includes(options.method));
      let data;
      if(url.includes('identitytoolkit.googleapis.com')){
        if(env.identityError)data={error:{message:env.identityError}};
        else data={oobLink:'https://example.test/reset?oobCode=secret'};
      }
      else if(options.method==='delete'){
        deleted.push(url);data={};
      }
      else if(url.includes('/masters/department/items'))data={documents:env.departments.map(encoded)};
      else if(url.includes('/masters/changeDistribution/items'))data={documents:(env.distributionGroups || []).map(encoded)};
      else if(url.endsWith(':runQuery')){
        const query=JSON.parse(options.payload).structuredQuery;
        if(query.from[0].collectionId==='passwordResetRequests'){
          data=env.resetRecords.filter(r=>r.requestedAt>=query.where.fieldFilter.value.timestampValue)
            .map(r=>({document:encoded(r)}));
          return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(data)};
        }
        const field=query.where.fieldFilter.field.fieldPath;
        if(query.where.fieldFilter.op==='IN'){
          if(env.reminderQueryError)throw Error('expected reminder query failure');
          const values=query.where.fieldFilter.value.arrayValue.values.map(x=>x.stringValue);
          data=env.records.filter(r=>values.includes(r[field])&&(!query.startAt||r._name>query.startAt.values[0].referenceValue))
            .sort((a,b)=>a._name.localeCompare(b._name)).slice(0,query.limit).map(r=>({document:encoded(r)}));
        }else data=env.records.filter(r=>r[field]&&r[field]>=query.where.fieldFilter.value.timestampValue).map(r=>({document:encoded(r)}));
      }
      else {assert.equal(options.method,'get');const item=env.records.find(r=>url.endsWith(r._name.slice(prefix.length)));data=item?encoded(item):null;}
      const responseCode = env.identityError && url.includes('identitytoolkit.googleapis.com') ? 400 : data ? 200 : 404;
      return {getResponseCode:()=>responseCode,getContentText:()=>JSON.stringify(data)};
    }}};
  vm.createContext(ctx);vm.runInContext(source,ctx);
  const jobs=()=>Object.entries(state).filter(([k])=>k.startsWith('job_')).map(([key,v])=>({key,...JSON.parse(v)}));
  return {ctx,state,sent,requests,triggers,writes,deleted,env,jobs};
}
{
 const routed=(index,status)=>record({workflowVersion:'department_route_v1',workflowDepartments:['Receiver','Logistics','Maintenance','Engineering'],workflowIndex:index,approvalStatus:status,workflowRequestAt:at,occurrenceDate:'2026-10-01'});
 const prepare=()=>{const u=setup();u.env.departments[1].distributionEmail='receiver-work@example.com';
   for(const name of ['Logistics','Maintenance','Engineering'])u.env.departments.push({_name:name,name,approverName:name+' Boss',approverEmail:name.toLowerCase()+'@example.com',distributionEmail:name.toLowerCase()+'-work@example.com'});
   u.state.ALLOWED_RECIPIENTS=u.env.departments.flatMap(d=>[d.approverEmail,d.distributionEmail,d.notificationEmail]).filter(Boolean).join(',');return u;};
 for(let index=0;index<4;index++){
   const u=prepare(),name=['receiver','logistics','maintenance','engineering'][index];
   u.env.records=[routed(index,'sender_approved')];u.ctx.pollApprovalNotifications();
   assert.equal(u.sent.length,1);assert.equal(u.sent[0].to,name+'-work@example.com');assert(u.sent[0].body.includes('?changepointId='));
   u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,1);
   assert.equal(u.ctx.resolveRecipient(u.env.records[0],u.env.departments,'overdue_reminder').email,name+'-work@example.com');
   Object.assign(u.env.records[0],{approvalStatus:'receiver_confirmed',approvalRequestedAt:'2026-10-08T03:00:00Z'});u.ctx.pollApprovalNotifications();
   assert.equal(u.sent.length,2);assert.equal(u.sent[1].to,name+'@example.com');
   assert.equal(u.ctx.resolveRecipient(u.env.records[0],u.env.departments,'overdue_reminder').email,name+'@example.com');
 }
 for(const change of ['advanced','completed','canceled','missing','quota','invalid','uncertain']){
   const u=prepare();u.env.records=[routed(1,'sender_approved')];u.ctx.collectApprovalRequests();
   if(change==='advanced')Object.assign(u.env.records[0],{workflowIndex:2,workflowRequestAt:'2026-10-08T04:00:00Z'});
   if(change==='completed')Object.assign(u.env.records[0],{approvalStatus:'approved',switchStatus:'completed'});
   if(change==='canceled')u.env.records[0].switchStatus='canceled';
   if(change==='missing')u.env.departments[2].distributionEmail='';
   if(change==='quota')u.env.quota=0;
   if(change==='invalid')u.env.records[0].workflowIndex=7;
   if(change==='uncertain')u.env.sendError=true;
   u.ctx.processApprovalJobs();assert.equal(u.sent.length,change==='uncertain'?1:0);
   if(change==='uncertain'){u.ctx.processApprovalJobs();assert.equal(u.sent.length,1);}
 }
 const u=prepare();
 assert.equal(u.ctx.resolveRecipient(routed(0,'draft'),u.env.departments,'approval_request').email,'sender@example.com');
 assert.equal(u.ctx.resolveRecipient(routed(3,'approved'),u.env.departments,'receiver_approved').email,'origin-notify@example.com');
 const changed=u.ctx.resolveContentChangeRecipient(routed(1,'sender_approved'),u.env.departments);
 assert.equal(changed.emails.length,6);assert(changed.emails.includes('engineering@example.com'));
 assert(u.ctx.resultMessage({...routed(3,'approved'),receiverApprovedAt:at},{name:'Sender',email:'sender@example.com'},'receiver_approved').subject.includes('全回覧部署'));
 console.log('PASS 5-department notifications: sequential response/approval/reminders, final completion, all-route change recipients, stale/completed/canceled/missing/quota/invalid/uncertain guards.');
}
{
 const u=setup();
 u.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
 u.env.records=[record({approvalStatus:'approved',switchStatus:'completed',contentChangedAt:at,contentChangedBy:'Editor',contentChangeSummary:'Content: old -> new'})];
 u.ctx.pollApprovalNotifications();
 assert.equal(u.sent.length,1);
 assert.deepEqual(u.sent[0].to.split(',').sort(),['origin-notify@example.com','receiver@example.com','sender@example.com']);
 assert(u.sent[0].body.includes('再承認の依頼ではありません'));
 assert(u.sent[0].body.includes('&view=detail'));
 assert(u.sent[0].body.includes('old -> new'));
 u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,1);
 u.env.departments[0].notificationEmail='sender@example.com';
 u.env.departments[1].approverEmail='sender@example.com';
 assert.equal(u.ctx.resolveRecipient(u.env.records[0],u.env.departments,'content_changed').emails.length,1);
 u.env.departments[0].notificationEmail='';
 assert.throws(()=>u.ctx.resolveRecipient(u.env.records[0],u.env.departments,'content_changed'));
 for(const state of ['draft','sender_approved','receiver_confirmed','approved']) assert(u.ctx.isResultNotificationCurrent(record({approvalStatus:state,contentChangedAt:at,contentChangedBy:'Editor',contentChangeSummary:'Change'}),'content_changed'));
 for(const failure of ['stale','deleted','quota','uncertain','missing','readError']) {
   const x=setup();x.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
   x.env.records=[record({approvalStatus:'approved',contentChangedAt:at,contentChangedBy:'Editor',contentChangeSummary:'Change'})];
   x.ctx.collectApprovalRequests();
   if(failure==='stale')x.env.records[0].contentChangedAt='2026-10-08T02:00:00Z';
   if(failure==='deleted')x.env.records=[];
   if(failure==='quota')x.env.quota=2;
   if(failure==='uncertain')x.env.sendError=true;
   if(failure==='missing')x.env.departments[0].notificationEmail='';
   if(failure==='readError')x.ctx.firestoreRead=()=>{throw Error('read failed');};
   try{x.ctx.processApprovalJobs();}catch(e){assert.equal(failure,'readError');}
   assert.equal(x.sent.length,failure==='uncertain'?1:0);
   if(failure==='uncertain'){x.ctx.processApprovalJobs();assert.equal(x.sent.length,1);assert.equal(x.jobs()[0].state,'uncertain');}
 }
 console.log('PASS content edit notifications: completed/waiting, approvers + origin, dedup, stale/deleted, quota, missing, read failure, uncertain.');
}
{
 const u=setup();
 u.env.records=[record({type:'sudden',workflowManaged:true,workflowKind:'unplanned_response_v2',approvalStatus:'post_check',approvalRequestedAt:undefined,occurrenceDate:'2026-10-01'})];
 u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,0);
 assert.equal(u.ctx.overdueReminderStage(u.env.records[0],'2026-10-12'),'post_check');
 u.env.departments[1].distributionEmail='receiver@example.com';
 u.env.departments.push({_name:'quality',name:'品質',approverName:'Quality',approverEmail:'quality@example.com'});
 u.state.ALLOWED_RECIPIENTS+=',quality@example.com';
 assert.equal(u.ctx.resolveRecipient(u.env.records[0],u.env.departments,'overdue_reminder').email,'quality@example.com');
 u.env.departments.push({_name:'responder',name:'Responder',approverName:'Responder Boss',approverEmail:'responder@example.com',distributionEmail:'responder@example.com'});
 u.state.ALLOWED_RECIPIENTS+=',responder@example.com';
 Object.assign(u.env.records[0],{approvalStatus:'draft',approvalRequestedAt:at,postCheckedBy:'Post Checker',responseDepartment:'Responder'});
 u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,1);assert.equal(u.sent[0].to,'quality@example.com');assert(u.sent[0].body.includes('Creator'));assert(u.sent[0].body.includes('品管チェック'));assert(u.sent[0].body.includes('確認部署: 品質'));
 assert.equal(u.ctx.resolveRecipient({...u.env.records[0],responseDepartment:''},u.env.departments,'approval_request').email,'quality@example.com');
 assert.throws(()=>u.ctx.resolveRecipient(u.env.records[0],u.env.departments.filter(d=>d.name!=='品質'),'approval_request'));
 assert.equal(u.ctx.notificationStage(record({type:'sudden',workflowManaged:true,workflowKind:'unplanned_postcheck_v1'})),'');
 u.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
 Object.assign(u.env.records[0],{approvalStatus:'approved',switchStatus:'completed',qualityCheckOnly:true,responseApprovedAt:at,responseApprovedBy:'Quality'});
 u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,2);assert.equal(u.sent[1].to,'origin-notify@example.com');assert(u.sent[1].subject.includes('計画外変化点の品管チェック完了'));
 u.ctx.pollApprovalNotifications();assert.equal(u.sent.length,2);
 assert.equal(u.ctx.overdueReminderStage(u.env.records[0],'2026-10-12'),'');
 assert(!u.ctx.isResultNotificationCurrent(record({approvalStatus:'approved',senderApprovedAt:at}),'unplanned_approved'));
 console.log('PASS unplanned mail: selected response department routing, missing department blocked, old pending workflow stopped, completion notification, dedup, planned isolation.');
}
let t=setup();
t.ctx.pollApprovalNotifications();
assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'sender@example.com');
assert.ok(t.sent[0].body.includes('?changepointId=test%20card'));
assert.ok(t.sent[0].body.includes('?productionDateId=test%20card'));
assert.ok(t.sent[0].body.includes('発生部署（Receiver）の現場管理者'));
for (const date of [null,'','2026-10-12']) {
  const item=record({occurrenceDate:date});
  const message=t.ctx.distributionMessage(item,{name:'Team',email:'team@example.com'});
  assert.ok(message.body.includes('変化点情報リンク:'));
  assert.ok(!message.body.includes('変化点カード'));
  assert.ok(!message.body.includes('印刷して'));
  assert.equal(message.body.includes('?productionDateId='),!date);
  assert.equal(t.ctx.approvalMessage(item,{name:'Boss',email:'boss@example.com'}).body.includes('?productionDateId='),!date);
}
for (const state of [{approvalStatus:'approved'},{switchStatus:'canceled'},{switchStatus:'completed'},{activatedAt:at}]) {
  assert.equal(t.ctx.productionDateMessageLines(record(state)).length,0);
}
assert.ok(t.ctx.resultMessage(record({receiverApprovedAt:at,approvalStatus:'approved'}),{name:'Team',email:'team@example.com'},'receiver_approved').body.includes('変化点情報リンク:'));
assert.equal(t.jobs()[0].state,'sent');
assert.ok(t.writes.findIndex(k=>k.startsWith('job_'))<t.writes.indexOf('CURSOR'));
const query=JSON.parse(t.requests.find(r=>r.url.endsWith(':runQuery')).options.payload).structuredQuery;
assert.equal(query.where.fieldFilter.value.timestampValue,t.state.START_AT);
assert.equal(query.orderBy[1].field.fieldPath,'__name__');
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
const nextQuery=JSON.parse(t.requests.filter(r=>r.url.endsWith(':runQuery')&&JSON.parse(r.options.payload).structuredQuery.orderBy[0].field.fieldPath==='approvalRequestedAt').at(-1).options.payload).structuredQuery;
assert.equal(nextQuery.startAt.before,false);assert.equal(nextQuery.startAt.values[0].timestampValue,at);
for (const override of [{approvalStatus:'approved'},{switchStatus:'completed'},{switchState:'canceled'},{type:'sudden'},{activatedAt:at}]) {
  t=setup();t.env.records=[record(override)];t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);
}
t=setup();t.env.records=[record({approvalStatus:'receiver_confirmed',receiverConfirmedBy:'Responder'})];t.ctx.pollApprovalNotifications();assert.equal(t.sent[0].to,'receiver@example.com');
for(const change of ['deleted','approved','edited']){
  t=setup();t.ctx.collectApprovalRequests();
  if(change==='deleted')t.env.records=[];
  if(change==='approved')t.env.records[0].approvalStatus='approved';
  if(change==='edited')t.env.records[0].approvalRequestedAt='2026-10-08T02:00:00Z';
  t.ctx.processApprovalJobs();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'skipped');
}
for(const change of ['notAllowed','duplicate','missing']){
  t=setup();
  if(change==='notAllowed')t.state.ALLOWED_RECIPIENTS='receiver@example.com';
  if(change==='duplicate')t.env.departments.push({...t.env.departments[0]});
  if(change==='missing')t.env.departments[0].approverEmail='';
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'pending');assert.ok(t.jobs()[0].nextAttempt);
}
t=setup();t.env.quota=0;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'pending');
t.env.quota=1;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
t=setup();t.env.sendError=true;t.ctx.pollApprovalNotifications();assert.equal(t.jobs()[0].state,'uncertain');t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
t.state.REVIEW_JOB_KEY=t.jobs()[0].key;t.state.REVIEW_ACTION='sent';t.ctx.resolveUncertainNotification();assert.equal(t.jobs()[0].state,'sent');
t=setup();t.env.owner='different@example.com';assert.throws(()=>t.ctx.startApprovalNotifications());assert.equal(t.triggers.length,0);
t=setup();delete t.state.START_AT;t.ctx.startApprovalNotifications();const start=t.state.START_AT;assert.ok(Date.parse(start));t.ctx.startApprovalNotifications();assert.equal(t.state.START_AT,start);assert.equal(t.triggers.length,1);
t.ctx.stopApprovalNotifications();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.triggers.length,0);
t=setup();t.env.lock=false;t.ctx.pollApprovalNotifications();assert.equal(t.requests.length,0);
t=setup();t.ctx.collectApprovalRequests();
for(let i=0;i<199;i++)t.state['job_held'+i]=JSON.stringify({state:'uncertain',createdAt:at});
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'full queue must still process existing pending jobs');
t=setup();t.state.job_old=JSON.stringify({state:'sent',finishedAt:'2020-01-01T00:00:00Z'});t.state.job_hold=JSON.stringify({state:'uncertain',finishedAt:'2020-01-01T00:00:00Z'});t.ctx.pruneNotificationJobs();assert.equal(t.state.job_old,undefined);assert.ok(t.state.job_hold);
JSON.parse(fs.readFileSync(`${__dirname}/appsscript.json`,'utf8'));
for(const kind of ['production_date','receiver_approved']){
  t=setup();t.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
  const field=kind==='production_date'?'productionDateUpdatedAt':'receiverApprovedAt';
  t.env.records=[record({approvalStatus:'approved',switchStatus:'completed',occurrenceDate:'2026-10-20',[field]:at,productionDateUpdatedBy:'Manager',receiverApprovedBy:'Final Boss'})];
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'origin-notify@example.com');
  assert.ok(t.sent[0].subject.includes(kind==='production_date'?'生産予定日':'承認完了'));
  assert.ok(t.sent[0].body.includes('2026-10-20'));t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
  t=setup();t.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
  t.env.records=[record({approvalStatus:'approved',occurrenceDate:'2026-10-20',[field]:at})];
  t.env.departments[0].notificationEmail='';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'never fall back to approver when result address missing');
  t=setup();t.env.records=[record({approvalStatus:'approved',occurrenceDate:'2026-10-20',[field]:at})];
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'result recipient must be allowlisted');
}
t=setup();t.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
t.env.records=[record({approvalStatus:'receiver_confirmed',receiverConfirmedAt:at})];
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'receiver@example.com','responder stamp only requests final approval, does not notify origin');
t=setup();t.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
t.env.records=[record({approvalStatus:'sender_approved',occurrenceDate:'2026-10-20',productionDateUpdatedAt:at})];
t.ctx.collectApprovalRequests();t.env.records[0].productionDateUpdatedAt='2026-10-08T02:00:00Z';t.ctx.processApprovalJobs();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'skipped','old date update superseded');
t.ctx.collectApprovalRequests();t.ctx.processApprovalJobs();assert.equal(t.sent.length,1,'latest production date notified');
for(const kind of ['approval_request','production_date','receiver_approved']){
  t=setup();t.state.ALLOWED_RECIPIENTS+='; second@example.com';
  if(kind==='approval_request')t.env.departments[0].approverEmail=' SENDER@EXAMPLE.COM、second@example.com;sender@example.com';
  else{
    t.state.ALLOWED_RECIPIENTS+=',origin-notify@example.com';
    t.env.departments[0].notificationEmail='ORIGIN-NOTIFY@example.com，second@example.com\norigin-notify@example.com';
    t.env.records=[record({approvalStatus:'approved',occurrenceDate:'2026-10-20',[kind==='production_date'?'productionDateUpdatedAt':'receiverApprovedAt']:at})];
  }
  t.env.quota=1;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'defer whole group when quota insufficient');assert.equal(t.jobs()[0].state,'pending');
  t.env.quota=2;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,(kind==='approval_request'?'sender@example.com':'origin-notify@example.com')+',second@example.com');
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'group is not resent');
}
t=setup();t.state.ALLOWED_RECIPIENTS+=',second@example.com';t.env.departments[0].approverEmail='sender@example.com,second@example.com';t.env.quota=3;
t.env.records=[record(),record({_name:prefix+'/changepoints/another'})];t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'quota counts recipients rather than messages');assert.equal(t.jobs().filter(j=>j.state==='pending').length,1);
for(const emails of ['sender@example.com,not-allowed@example.com','sender@example.com,invalid']){
  t=setup();t.env.departments[0].approverEmail=emails;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'invalid or unapproved group is not partially sent');
}
t=setup();t.env.quota=1;t.env.departments[0].approverEmail='sender@example.com,SENDER@example.com';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'sender@example.com');
const fifty=Array.from({length:50},(_,i)=>`user${i}@example.com`).join(',');assert.equal(t.ctx.parseDepartmentEmails(fifty).length,50);assert.throws(()=>t.ctx.parseDepartmentEmails(fifty+',extra@example.com'));
console.log('PASS: multiple-recipient approvals and results; deduplication; whole-group allowlist; quota accounting and defer/retry.');
function distributionSetup(overrides={}){
  const t=setup();
  t.env.records=[record({approvalStatus:'approved',distributionRequestedAt:at,distributionDepartments:['Sender','Receiver','Extra'],...overrides})];
  t.env.departments[0].distributionEmail='sender@example.com';
  t.env.departments[1].distributionEmail='receiver@example.com';
  t.env.departments.push({_name:'extra',name:'Extra',distributionEmail:'SENDER@example.com;extra@example.com'});
  t.state.ALLOWED_RECIPIENTS+=',extra@example.com';
  return t;
}
t=distributionSetup();t.ctx.pollApprovalNotifications();
assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'sender@example.com,receiver@example.com,extra@example.com');
assert.ok(t.sent[0].subject.includes('変化点展開'));assert.ok(!t.sent[0].body.includes('現場リーダー'));
assert.ok(t.state.CURSOR_DISTRIBUTION);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
t=distributionSetup({distributionDepartments:['Extra']});t.ctx.pollApprovalNotifications();assert.equal(t.sent[0].to,'sender@example.com,receiver@example.com,extra@example.com','mandatory departments enforced by worker too');
for(const change of ['missing','notAllowed','duplicate','malformed','emptyEntry','quota']){
  t=distributionSetup();
  if(change==='missing')t.env.departments[1].distributionEmail='';
  if(change==='notAllowed')t.state.ALLOWED_RECIPIENTS='sender@example.com';
  if(change==='duplicate')t.env.departments.push({...t.env.departments[0]});
  if(change==='malformed')t.env.records[0].distributionDepartments='Sender';
  if(change==='emptyEntry')t.env.records[0].distributionDepartments=[''];
  if(change==='quota')t.env.quota=2;
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,change+' never sends partial distribution');assert.equal(t.jobs()[0].state,'pending');
}
t=distributionSetup({switchStatus:'completed'});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
t=distributionSetup({switchStatus:'canceled'});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);
t=distributionSetup({distributionRequestedAt:undefined});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'legacy records never queued');
t=distributionSetup({distributionRequestedAt:'2020-01-01T00:00:00Z'});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'pre-start records never queued');
t=distributionSetup({approvalStatus:'sender_approved'});t.ctx.collectApprovalRequests();t.env.records[0].approvalStatus='approved';t.ctx.processApprovalJobs();assert.equal(t.sent.length,1,'approval advancing does not lose distribution');
t=distributionSetup();t.ctx.collectApprovalRequests();t.env.records=[];t.ctx.processApprovalJobs();assert.equal(t.jobs()[0].state,'skipped');
console.log('PASS: registration distribution; mandatory departments; all-recipient safety; array decoding; no historical flood; deduplication and independent cursor.');
for(const selected of [[],['工程変更'],['初期管理'],['工程変更','初期管理']]){
  t=distributionSetup({distributionGroups:selected});
  t.env.distributionGroups=[{_name:prefix+'/masters/changeDistribution/items/工程変更',name:'工程変更',distributionEmail:'process@example.com,SENDER@example.com'},{_name:prefix+'/masters/changeDistribution/items/初期管理',name:'初期管理',distributionEmail:'initial@example.com,process@example.com'}];
  t.state.ALLOWED_RECIPIENTS+=',process@example.com,initial@example.com';
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
  const expected=['sender@example.com','receiver@example.com','extra@example.com',...(selected.length?['process@example.com']:[]),...(selected.includes('初期管理')?['initial@example.com']:[])];
  assert.deepEqual(t.sent[0].to.split(',').sort(),expected.sort());
}
for(const selected of [[],['検査G']]){
  t=distributionSetup({distributionGroups:selected});
  t.env.distributionGroups=[{_name:prefix+'/masters/changeDistribution/items/検査G',name:'検査G',distributionEmail:'kensa@miyama-unitec.co.jp'}];
  t.state.AUTO_ALLOW_MASTER_RECIPIENTS='true';
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
  assert.equal(t.sent[0].to.split(',').includes('kensa@miyama-unitec.co.jp'),selected.length>0);
}
for(const bad of ['missing','invalid','unallowed','unknown','notArray']){
  t=distributionSetup({distributionGroups:bad==='unknown'?['未登録']:bad==='notArray'?'工程変更':['工程変更']});
  t.env.distributionGroups=bad==='missing'?[]:[{_name:prefix+'/masters/changeDistribution/items/工程変更',name:'工程変更',distributionEmail:bad==='invalid'?'invalid':'external@example.com'}];
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'pending');
}
console.log('PASS: optional distribution groups, latest master recipients, deduplication, no unselected recipients and no partial delivery on invalid settings.');
function qualitySetup(overrides={}){
  const t=distributionSetup({qualityEvaluationRequired:true,...overrides});
  t.env.distributionGroups=[{_name:prefix+'/masters/changeDistribution/items/品技G',name:'品技G',distributionEmail:'aishikawa@miyama-unitec.co.jp,skinoshita@miyama-unitec.co.jp,tkaneko@miyama-unitec.co.jp,tnakagawa@miyama-unitec.co.jp'}];
  t.state.AUTO_ALLOW_DEPARTMENT_RECIPIENTS='true';
  t.state.ALLOWED_RECIPIENTS+=','+t.env.distributionGroups[0].distributionEmail;
  return t;
}
t=qualitySetup();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to.split(',').length,7);assert(t.sent[0].body.includes('評価結果はこちらに保存してください'));assert(t.sent[0].body.includes('&qualityEvaluation=1'));
for(const verdict of ['pass','conditional','fail']){
  t=qualitySetup({distributionRequestedAt:undefined,qualityEvaluationVerdict:verdict,qualityEvaluationBy:'Evaluator',qualityEvaluationCondition:'First article',qualityEvaluationNote:'Test result',qualityEvaluationUpdatedAt:at});
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to.split(',').length,7);assert(t.sent[0].body.includes('評価結果が保存されました'));assert(t.sent[0].body.includes({pass:'○ 切替可',conditional:'△ 条件付き切替可',fail:'× 切替不可'}[verdict]));assert(t.state.CURSOR_QUALITY_RESULT);
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
  t.env.records[0].qualityEvaluationUpdatedAt='2026-10-08T02:00:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,2);
}
for(const changes of [{qualityEvaluationRequired:false},{qualityEvaluationVerdict:''},{qualityEvaluationBy:''},{qualityEvaluationVerdict:'conditional',qualityEvaluationCondition:''},{switchStatus:'canceled'}]){
  t=qualitySetup({distributionRequestedAt:undefined,qualityEvaluationVerdict:'pass',qualityEvaluationBy:'Evaluator',qualityEvaluationUpdatedAt:at,...changes});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);
}
t=qualitySetup();t.env.distributionGroups=[];t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'pending');
t=qualitySetup({distributionRequestedAt:undefined,qualityEvaluationVerdict:'pass',qualityEvaluationBy:'Evaluator',qualityEvaluationUpdatedAt:at});t.ctx.collectApprovalRequests();t.env.records[0].qualityEvaluationUpdatedAt='2026-10-08T02:00:00Z';t.ctx.processApprovalJobs();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'skipped');
console.log('PASS quality evaluation: mandatory quality recipients, request link, all verdicts, result broadcast, independent cursor, dedup, updated results, invalid and stale events.');
function reminderSetup(stage='sender_approved'){
  const t=setup();t.env.now='2026-10-09T00:05:00Z';
  Object.assign(t.state,{REMINDERS_ENABLED:'true',REMINDERS_START_DAY:'2026-10-09',REMINDER_WEEKDAYS_ONLY:'false'});
  t.env.records=[record({approvalStatus:stage,approvalRequestedAt:undefined,occurrenceDate:'2026-10-08'})];
  t.env.departments[1].distributionEmail='receiver@example.com';
  return t;
}
for(const stage of ['draft','sender_approved','receiver_confirmed']){
  t=reminderSetup(stage);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);
  assert.equal(t.sent[0].to,stage==='draft'?'sender@example.com':'receiver@example.com');
  assert.ok(t.sent[0].subject.includes('状況確認'));assert.ok(t.sent[0].body.includes('?changepointId=test%20card'));
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'only once per card per day');
  t.env.records[0].approvalStatus='receiver_confirmed';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'same-day stage advance does not resend');
  t.env.now='2026-10-10T00:05:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,2,'next day repeats while unfinished');
  t.env.records[0].approvalStatus='approved';t.env.now='2026-10-11T00:05:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,2,'final approval stops reminders');
}
for(const overrides of [{approvalStatus:'approved'},{approvalStatus:undefined},{switchStatus:'canceled'},{switchState:'completed'},{activatedAt:at},{occurrenceDate:null},{occurrenceDate:'2026-10-09'},{occurrenceDate:'2026-10-20'},{occurrenceDate:'2026-02-30'},{type:'sudden',workflowManaged:false}]){
  t=reminderSetup();Object.assign(t.env.records[0],overrides);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,JSON.stringify(overrides));
}
t=reminderSetup();t.env.now='2026-10-08T23:59:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'not before 9 JST');
t=reminderSetup();t.env.now='2026-10-08T00:05:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'not before configured start day');
t=reminderSetup();t.env.now='2026-10-10T00:05:00Z';t.state.REMINDER_WEEKDAYS_ONLY='true';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'weekday-only mode skips Saturday');
t=reminderSetup();t.ctx.disableDailyOverdueReminders();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);
t=reminderSetup();delete t.state.REMINDERS_START_DAY;t.ctx.enableDailyOverdueReminders();assert.equal(t.state.REMINDERS_START_DAY,'2026-10-10');assert.equal(t.state.START_AT,'2026-10-08T00:00:00Z');assert.equal(t.triggers.length,0,'reuse existing trigger');
t=reminderSetup();delete t.state.REMINDER_WEEKDAYS_ONLY;t.ctx.enableDailyOverdueReminders();assert.equal(t.state.REMINDER_WEEKDAYS_ONLY,'true','weekdays are the default');
t=reminderSetup('draft');t.ctx.collectOverdueReminders();t.env.records[0].approvalStatus='sender_approved';t.ctx.processApprovalJobs();assert.equal(t.sent[0].to,'receiver@example.com','route to current blocker at send time');
for(const change of ['completed','deleted','rescheduled']){
  t=reminderSetup();t.ctx.collectOverdueReminders();
  if(change==='completed')t.env.records[0].approvalStatus='approved';
  if(change==='deleted')t.env.records=[];
  if(change==='rescheduled')t.env.records[0].occurrenceDate='2026-10-20';
  t.ctx.processApprovalJobs();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'skipped');
}
for(const addresses of ['', 'receiver@example.com,unknown@example.com','receiver@example.com,invalid']){
  t=reminderSetup();t.env.departments[1].distributionEmail=addresses;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.jobs()[0].state,'pending');
  t.env.now='2026-10-10T00:05:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.jobs().filter(j=>j.state==='pending').length,1,'old unsent reminders do not pile up');
}
t=reminderSetup();t.env.sendError=true;t.ctx.pollApprovalNotifications();assert.equal(t.jobs()[0].state,'uncertain');t.env.now='2026-10-10T00:05:00Z';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'uncertain sends block following-day reminder until manual review');
t=reminderSetup();t.env.records=Array.from({length:85},(_,i)=>record({_name:prefix+'/changepoints/reminder'+String(i).padStart(3,'0'),approvalStatus:'sender_approved',approvalRequestedAt:undefined,occurrenceDate:'2026-10-08'}));
for(let i=0;i<10;i++)t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,85,'daily scan paginates all pending records');assert.equal(new Set(t.sent.map(m=>m.body)).size,85);
assert.equal(JSON.parse(t.state.REMINDER_SCAN).done,true);
t=reminderSetup('draft');t.env.records[0].approvalRequestedAt=at;t.env.reminderQueryError=true;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'reminder collection failure does not stop existing approval mail');assert.ok(t.state.REMINDER_LAST_ERROR);assert.equal(t.state.LAST_ERROR,undefined);
console.log('PASS: daily overdue reminders; JST schedule; current-stage routing; direct links; same-day dedup; next-day repeat; completion/reschedule/cancel stop; pending expiry; uncertain hold; pagination.');
for (const kind of ['approval_request','production_date','receiver_approved','distribution','overdue_reminder']) {
  t=kind==='distribution'?distributionSetup():kind==='overdue_reminder'?reminderSetup():setup();
  t.state.ALLOWED_RECIPIENTS='';
  t.ctx.enableAutomaticMasterRecipients();
  t.env.departments.forEach(d=>{
    for(const field of ['approverEmail','notificationEmail','distributionEmail']) {
      if(d[field])d[field]=d[field].replaceAll('example.com','miyama-unitec.co.jp');
    }
  });
  if(['production_date','receiver_approved'].includes(kind))t.env.records=[record({approvalStatus:'approved',occurrenceDate:'2026-10-20',[kind==='production_date'?'productionDateUpdatedAt':'receiverApprovedAt']:at})];
  t.ctx.pollApprovalNotifications();
  assert.equal(t.sent.length,1,kind+' accepts current company master recipients without a static allowlist');
  assert.ok(t.sent[0].to.split(',').every(e=>e.endsWith('@miyama-unitec.co.jp')));
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'automatic mode retains deduplication');
}
for (const email of ['new@outside.com','new@sub.miyama-unitec.co.jp','new@miyama-unitec.co.jp.evil.com','new@notmiyama-unitec.co.jp','invalid']) {
  t=setup();t.ctx.enableAutomaticMasterRecipients();
  t.env.departments[0].approverEmail='new@miyama-unitec.co.jp,'+email;
  t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'no partial send to an invalid or external group');
  assert.equal(t.jobs()[0].state,'pending');
}
t=setup();t.state.ALLOWED_RECIPIENTS='';t.ctx.enableAutomaticMasterRecipients();
t.env.departments[0].approverEmail='New@MIYAMA-UNITEC.CO.JP,new@miyama-unitec.co.jp';
t.ctx.pollApprovalNotifications();assert.equal(t.sent[0].to,'new@miyama-unitec.co.jp');
t.env.departments[0].approverEmail='replacement@miyama-unitec.co.jp';
t.env.records.push(record({_name:prefix+'/changepoints/new-master-recipient'}));
t.ctx.pollApprovalNotifications();assert.equal(t.sent.at(-1).to,'replacement@miyama-unitec.co.jp','master changes apply without config edits');
assert.equal(t.state.ALLOWED_RECIPIENTS,'','do not accumulate obsolete master addresses in the static allowlist');
t=setup();t.ctx.enableAutomaticMasterRecipients();t.ctx.collectApprovalRequests();
t.env.departments[0].approverEmail='';t.ctx.processApprovalJobs();assert.equal(t.sent.length,0,'removed recipients are never used from a cache');
t=setup();t.env.departments[0].approverEmail='new@miyama-unitec.co.jp';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'manual mode is unchanged by default');
t=setup();t.state.ALLOWED_RECIPIENTS='';t.ctx.enableAutomaticMasterRecipients();const preservedStart=t.state.START_AT;
t.ctx.startApprovalNotifications();assert.equal(t.triggers.length,1);assert.equal(t.state.START_AT,preservedStart);
t=setup();t.env.owner='other@example.com';assert.throws(()=>t.ctx.enableAutomaticMasterRecipients());assert.equal(t.state.AUTO_ALLOW_MASTER_RECIPIENTS,undefined);
console.log('PASS: automatic master recipients across all five notification kinds; exact company domain; invalid/external group hold; live additions/removals; dedup; owner guard; existing manual mode.');

function passwordResetSetup(requests) {
  const t=setup(), requestedAt='2026-10-15T01:00:00.000Z';
  t.env.now='2026-10-15T01:05:00.000Z';
  t.env.records=[];
  t.state.PASSWORD_RESET_ENABLED='true';
  t.state.PASSWORD_RESET_START_AT='2026-10-15T00:00:00.000Z';
  t.env.resetRecords=(requests || ['user@miyama-unitec.co.jp']).map((email,index)=>({_name:`${prefix}/passwordResetRequests/request-${index}`,email,source:'abnreport',requestedAt}));
  return t;
}
t=passwordResetSetup();t.ctx.pollApprovalNotifications();
assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'user@miyama-unitec.co.jp');assert.ok(t.sent[0].body.includes('oobCode=secret'));
assert.equal(t.deleted.length,1);assert.equal(JSON.parse(t.state[Object.keys(t.state).find(k=>k.startsWith('reset_job_'))]).state,'sent');
assert.ok(t.requests.some(r=>r.url.includes('identitytoolkit.googleapis.com')&&JSON.parse(r.options.payload).returnOobLink===true));
t=passwordResetSetup(['user@miyama-unitec.co.jp','user@miyama-unitec.co.jp']);t.ctx.pollApprovalNotifications();
assert.equal(t.sent.length,1,'cooldown prevents repeated reset email');
assert.equal(Object.keys(t.state).filter(k=>k.startsWith('reset_job_')).map(k=>JSON.parse(t.state[k]).state).filter(x=>x==='skipped').length,1);
t=passwordResetSetup(['user@outside.example']);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.deleted.length,1);
t=passwordResetSetup();t.env.resetRecords[0].requestedAt='2026-10-15T00:00:00.000Z';t.state.PASSWORD_RESET_START_AT='2026-10-14T00:00:00.000Z';
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'stale reset requests are discarded');
t=passwordResetSetup();t.env.identityError='EMAIL_NOT_FOUND';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);assert.equal(t.deleted.length,1);
t=passwordResetSetup();t.env.sendError=true;t.ctx.pollApprovalNotifications();
assert.equal(JSON.parse(t.state[Object.keys(t.state).find(k=>k.startsWith('reset_job_'))]).state,'uncertain');t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'uncertain reset is never automatically resent');
t=passwordResetSetup();t.env.identityError='PERMISSION_DENIED';t.ctx.pollApprovalNotifications();
const retryKey=Object.keys(t.state).find(k=>k.startsWith('reset_job_'));
t.state['reset_rate_'+t.ctx.passwordResetDigest('user@miyama-unitec.co.jp')]=JSON.stringify([t.env.now]);
t.env.identityError='';t.ctx.processPasswordResetJobs();assert.equal(JSON.parse(t.state[retryKey]).state,'skipped','a delayed retry never duplicates a recent successful send');
t=setup();delete t.state.PASSWORD_RESET_START_AT;t.ctx.enablePasswordResetNotifications();const resetStart=t.state.PASSWORD_RESET_START_AT;
t.ctx.enablePasswordResetNotifications();assert.equal(t.state.PASSWORD_RESET_START_AT,resetStart);assert.equal(t.triggers.length,0,'reuse existing trigger');
const appHtml=fs.readFileSync(`${__dirname}/../../abnreport.html`,'utf8');
assert.ok(appHtml.includes("collection(db, 'passwordResetRequests')"));assert.ok(!appHtml.includes('sendPasswordResetEmail'));
const manifest=JSON.parse(fs.readFileSync(`${__dirname}/appsscript.json`,'utf8'));
assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/cloud-platform'));
console.log('PASS password reset: Gmail sender flow, Firebase link generation, exact-domain validation, stale/unknown skip, cooldown, deletion and uncertain-send hold.');
console.log('PASS: mocked Gmail/Firestore tests; routing, allowlist, stages, cursor, duplicate prevention, stale requests, quotas, uncertain send, owner, trigger lifecycle and queue capacity. No real email or database writes.');

function deliverySetup(){
  const t=setup();t.ctx.enableAutomaticMasterRecipients();
  t.env.departments=[{name:'品質',notificationEmail:'origin@miyama-unitec.co.jp',distributionEmail:'quality@miyama-unitec.co.jp'}, {name:'物流G',distributionEmail:'logistics@miyama-unitec.co.jp'}];
  t.env.distributionGroups=[{_name:'masters/changeDistribution/items/工程変更',name:'工程変更',distributionEmail:'change@miyama-unitec.co.jp,origin@miyama-unitec.co.jp'}];
  t.env.records=[record({approvalStatus:'approved',approvalRequestedAt:undefined,planneddepartment:'品質',deliveryTrackingEnabled:true,deliveryNotificationTargets:['工程変更','品質','物流G'],deliverySwitchRecordedAt:at,deliverySwitch:{eventId:'event1',deliveryDate:'2026-12-01',deliveryBin:'2',worker:'test',matchedAt:'2026-12-01T01:00:00Z'}})];
  return t;
}
t=deliverySetup();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(new Set(t.sent[0].to.split(',')).size,4);assert.match(t.sent[0].subject,/切替便/);assert.match(t.sent[0].body,/実際の納入到着/);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'first delivery only');
t=deliverySetup();t.env.records[0].deliveryNotificationTargets=[];t.ctx.pollApprovalNotifications();assert.equal(t.sent[0].to,'origin@miyama-unitec.co.jp');
for(const patch of [{deliveryTrackingEnabled:false},{switchStatus:'canceled'},{deliverySwitch:null}]){t=deliverySetup();Object.assign(t.env.records[0],patch);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);}
t=deliverySetup();t.ctx.collectApprovalRequests();t.env.records[0].deliveryTrackingEnabled=false;t.ctx.processApprovalJobs();assert.equal(t.sent.length,0,'recheck management before send');
t=deliverySetup();t.env.departments[1].distributionEmail='';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'missing selected recipient holds entire mail');
t=deliverySetup();t.env.quota=3;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'all recipients quota');
t=deliverySetup();t.env.sendError=true;t.ctx.pollApprovalNotifications();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'uncertain never resent');
console.log('PASS switch delivery notification: selected targets + origin, dedup, optional management, canceled/stale, master missing, quota and uncertain safeguards.');

t=setup();t.ctx.enableAutomaticMasterRecipients();
t.env.departments=[
  {name:'Sender',approverName:'Source Boss',approverEmail:'sourceboss@miyama-unitec.co.jp',distributionEmail:'source@miyama-unitec.co.jp'},
  {name:'Receiver',approverName:'First Boss',approverEmail:'firstboss@miyama-unitec.co.jp',distributionEmail:'first@miyama-unitec.co.jp'},
  {name:'物流G',distributionEmail:'logistics@miyama-unitec.co.jp'}
];
const emailOnly=record({distributionDepartments:['Sender','Receiver'],distributionRequestedAt:at,
  additionalDepartmentInstructions:[{department:'物流G',instructions:['明示添付','品質へ連絡','サンプル3個提出']}]});
const destination=t.ctx.resolveDistributionRecipient(emailOnly,t.env.departments);
assert(destination.emails.includes('logistics@miyama-unitec.co.jp'));
const emailBody=t.ctx.additionalInstructionsMessage({...emailOnly,receiverConfirmedBy:'First Worker'},destination).body;
assert.match(emailBody,/対応／承認スタンプ不要/);assert.match(emailBody,/【物流G】/);assert.match(emailBody,/サンプル3個提出/);
assert(!emailBody.includes('追加部署の対応・承認スタンプは不要です。'));assert(!emailBody.includes('前工程の上司承認完了を示す通知ではありません。'));
assert.equal(t.ctx.resolveRecipient({...emailOnly,approvalStatus:'receiver_confirmed'},t.env.departments,'approval_request').email,'firstboss@miyama-unitec.co.jp');
assert.equal(t.ctx.isDepartmentRoute(emailOnly),false);
t.env.records=[emailOnly];t.ctx.pollApprovalNotifications();
assert.equal(t.sent.filter(m=>m.subject.includes('展開')).length,1);
assert(!t.sent.find(m=>m.subject.includes('展開')).to.includes('logistics'));
assert.equal(t.sent.filter(m=>m.subject.includes('次工程')).length,0);
assert.equal(t.sent.filter(m=>m.subject.includes('承認依頼')&&m.to.includes('logistics')).length,0);
t.ctx.pollApprovalNotifications();assert.equal(t.sent.filter(m=>m.subject.includes('展開')).length,1);
assert.deepEqual(Array.from(t.ctx.additionalInstructionMessageLines(record())),[]);
assert.throws(()=>t.ctx.additionalInstructionEntries({...emailOnly,additionalDepartmentInstructions:[{department:'物流G',instructions:'bad'}]}));
const additionalEnv=structuredClone(t.env.departments);
function additionalSetup(patch={}){
  const t=setup();t.ctx.enableAutomaticMasterRecipients();t.env.departments=structuredClone(additionalEnv);
  t.env.records=[{...structuredClone(emailOnly),approvalStatus:'receiver_confirmed',approvalRequestedAt:undefined,distributionRequestedAt:undefined,
    receiverConfirmedBy:'First Worker',receiverConfirmedAt:at,additionalInstructionsRequestedAt:at,...patch}];
  return t;
}
t=additionalSetup();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1);assert.equal(t.sent[0].to,'logistics@miyama-unitec.co.jp');assert.match(t.sent[0].subject,/次工程/);assert.match(t.sent[0].body,/サンプル3個提出/);assert.match(t.sent[0].body,/view=detail/);
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'no duplicate next-process mail');
t=additionalSetup();
t.env.departments.push({name:'Second',distributionEmail:'second@miyama-unitec.co.jp,logistics@miyama-unitec.co.jp'},{name:'Third',distributionEmail:'third@miyama-unitec.co.jp'});
t.env.records[0].additionalDepartmentInstructions.push({department:'Second',instructions:['エフ添付']},{department:'Third',instructions:['品質へ連絡']});
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'all three added departments receive one combined message');
assert.deepEqual(t.sent[0].to.split(',').sort(),['logistics@miyama-unitec.co.jp','second@miyama-unitec.co.jp','third@miyama-unitec.co.jp']);
assert.match(t.sent[0].body,/【Second】/);assert.match(t.sent[0].body,/【Third】/);
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'combined notification is not duplicated');
t=additionalSetup();
t.env.records[0].additionalDepartmentInstructions.push(...['Sender','Receiver','物流G','Sender'].map(department=>({department,instructions:['明示添付']})));
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'more than three entries and repeated original departments are accepted');
assert.deepEqual(t.sent[0].to.split(',').sort(),['first@miyama-unitec.co.jp','logistics@miyama-unitec.co.jp','source@miyama-unitec.co.jp']);
t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'repeated departments do not duplicate delivery');
for(const patch of [{approvalStatus:'sender_approved'},{switchStatus:'canceled'},{canceledAt:at},{receiverConfirmedBy:''},{additionalInstructionsRequestedAt:undefined},{additionalDepartmentInstructions:[]},{workflowVersion:'department_route_v1'}]){
  t=additionalSetup(patch);t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'no notification before response, for old routes or canceled records');
}
t=additionalSetup({approvalStatus:'approved',switchStatus:'completed'});t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'fast supervisor approval does not discard next-process notice');
t=additionalSetup();t.ctx.collectApprovalRequests();t.env.records[0].switchStatus='canceled';t.ctx.processApprovalJobs();assert.equal(t.sent.length,0,'recheck before sending');
t=additionalSetup();t.ctx.collectApprovalRequests();t.env.records=[];t.ctx.processApprovalJobs();assert.equal(t.sent.length,0,'deleted record skipped');
t=additionalSetup();t.env.departments[2].distributionEmail='';t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0);
t=additionalSetup();t.env.departments[2].distributionEmail='logistics@miyama-unitec.co.jp,second@miyama-unitec.co.jp';t.env.quota=1;t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,0,'whole-group quota');
t=additionalSetup();t.env.sendError=true;t.ctx.pollApprovalNotifications();t.ctx.pollApprovalNotifications();assert.equal(t.sent.length,1,'uncertain delivery is not resent');
console.log('PASS next-process instructions: response-stamp event only, no registration mail to added departments, all-recipient delivery, master routing, dedup, completion/cancel/delete/quota/uncertain guards and legacy isolation.');
