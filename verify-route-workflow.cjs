const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(fs.existsSync('変化点管理システム.html')?'変化点管理システム.html':'changepoint.html','utf8');
const ctx={console,window:{},db:{},doc:()=>({}),serverTimestamp:()=>new Date().toISOString(),masterChecklistFor:()=>[],legacyChecklistDocs:[],
  boardCompleted:p=>p.approvalStatus==='approved'||p.switchStatus==='completed',boardCanceled:p=>p.switchStatus==='canceled',
  document:{getElementById:()=>({value:'planned'})},masterDepartments:['品質','製造','物流','保全','生技'],
  updateReceiverStampReadiness(){},renderApprovalWorkflow(){},alert:s=>{throw Error(s);}};
vm.createContext(ctx);
function load(start,end){const s=html.indexOf(start),e=html.indexOf(end,s);assert(s>=0 && e>s,start);vm.runInContext(html.slice(s,e),ctx);}
load('    function hasDepartmentRoute(', '    function renderPlanChecklistPreview(');
load('    const ROUTE_CHECK_PRESETS =', '    function routeDepartmentNames(');
load('    function buildDepartmentRoute(', '    function selectedDistributionDepartments(');
load('    const APPROVAL_STAGES =','    function renderApprovalChecklist(');
load('    function workflowStampEntries(', '    function stampDate(');
load('    function validateActualSwitch(', '    function isQrWorkflow(');
load('    function approvalScreenTarget(', '    function openStampApproval(');
load('    function routeApprovalFields(', '    window.commitStampApproval=');
load('    window.setApprovalResult =','    window.toggleApprovalCheck =');
const checks=[{key:'safety',label:'安全確認',receiverResult:'',receiverChecked:false}];
ctx.plannedRoute=[{department:'物流',checks:'納入日を確認\n対象ロットを確認'},{department:'保全',checks:'設備確認'},{department:'生技',checks:'標準確認'}];
const route=ctx.buildDepartmentRoute('品質','製造',checks,[]);
assert.equal(route.workflowDepartments.length,4);
assert.equal(route.workflowSteps.step_1.checklistItems.length,2);
assert.throws(()=>ctx.buildDepartmentRoute('製造','製造',checks,[]));
ctx.plannedRoute.push({department:'追加',checks:'test'});assert.throws(()=>ctx.buildDepartmentRoute('品質','製造',checks,[]));ctx.plannedRoute.pop();
ctx.plannedRoute[0].checks='';assert.throws(()=>ctx.buildDepartmentRoute('品質','製造',checks,[]));ctx.plannedRoute[0].checks='納入日確認';
const original={_id:'test',...JSON.parse(JSON.stringify(route)),type:'planned',workflowManaged:true,planneddepartment:'品質',department:'製造',approvalStatus:'draft',switchStatus:'scheduled',checklistItems:checks,createdBy:'Creator',actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'};
let stored=structuredClone(original),writes=[];
ctx.runTransaction=async(_,fn)=>fn({get:async()=>({exists:()=>true,data:()=>structuredClone(stored)}),update:(_,fields)=>{writes.push(fields);stored={...stored,...structuredClone(fields)};}});
(async()=>{
 await ctx.savePlannedApproval(stored,'sender','Quality Boss',{});
 assert.equal(stored.approvalStatus,'sender_approved');assert(stored.workflowRequestAt);
 const stale=structuredClone(stored);
 for(let i=0;i<4;i++){
   assert.equal(stored.workflowIndex,i);assert.equal(ctx.workflowDepartment(stored),route.workflowDepartments[i]);
   assert.equal(ctx.workflowStampEntries(stored).filter(x=>x.name).length,2+i*2);
   assert.equal(ctx.allRoleChecksDone(ctx.getRecordChecklist(stored),'receiver'),false);
   await assert.rejects(()=>ctx.saveReceiverStamp('test','Worker',{actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'},stored));
   for(const check of ctx.getRecordChecklist(stored)){
     ctx.currentDetailItem=structuredClone(stored);await ctx.window.setApprovalResult(check.key,'receiver','ok');
   }
   const expected=structuredClone(stored);
   if(i>0) await assert.rejects(()=>ctx.saveReceiverStamp('test','Worker',{actualSwitchDate:'2026-12-02',actualSwitchTime:'08:00'},expected));
   await ctx.saveReceiverStamp('test','Worker '+i,{actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'},expected);
   assert.equal(ctx.approvalScreenTarget(stored,'receiver').department,route.workflowDepartments[i]);
   const before=structuredClone(stored);
   await ctx.savePlannedApproval(before,'receiver','Boss '+i,{workflowComment:'Note '+i});
   await assert.rejects(()=>ctx.savePlannedApproval(before,'receiver','Duplicate',{}));
   assert.equal(stored.workflowSteps['step_'+i].receiverApprovedBy,'Boss '+i);
   assert.equal(stored.workflowSteps['step_'+i].receiverConfirmedBy,'Worker '+i);
   assert.equal(stored.workflowSteps['step_'+i].workflowComment,'Note '+i);
   assert.equal(stored.actualSwitchDate,'2026-12-01');assert.equal(stored.actualSwitchTime,'08:00');
   assert.equal(stored.approvalStatus,i===3?'approved':'sender_approved');
   assert.equal(stored.switchStatus,i===3?'completed':'scheduled');
 }
 assert.equal(ctx.workflowStampEntries(stored).filter(x=>x.name).length,10);
 await assert.rejects(()=>ctx.saveReceiverStamp('test','Stale',{actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'},stale));
 const old={...original};delete old.workflowVersion;delete old.workflowDepartments;delete old.workflowSteps;delete old.workflowIndex;
 stored={...old,approvalStatus:'receiver_confirmed',receiverConfirmedBy:'Old Worker'};
 await ctx.savePlannedApproval(stored,'receiver','Old Boss',{});assert.equal(stored.approvalStatus,'approved');assert.equal(stored.receiverApprovedBy,'Old Boss');
 stored={...old,approvalStatus:'sender_approved',checklistVersion:'snapshot_v1',checklistItems:[{...checks[0],receiverResult:'ok',receiverChecked:true}],additionalDepartmentInstructions:[{department:'物流',instructions:['明示添付']}]};
 await ctx.saveReceiverStamp('test','First Worker',{actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'},stored);
 assert(stored.additionalInstructionsRequestedAt,'new notification event is atomic with first response stamp');
 assert.equal(stored.workflowVersion,undefined);assert.equal(stored.approvalStatus,'receiver_confirmed');
 const notificationTime=stored.additionalInstructionsRequestedAt;
 await assert.rejects(()=>ctx.saveReceiverStamp('test','Duplicate',{actualSwitchDate:'2026-12-01',actualSwitchTime:'08:00'},stored));
 await ctx.savePlannedApproval(stored,'receiver','First Boss',{});
 assert.equal(stored.approvalStatus,'approved');assert.equal(stored.switchStatus,'completed');assert.equal(stored.additionalInstructionsRequestedAt,notificationTime);
 new vm.Script(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g,''));
 console.log('PASS 5 departments end-to-end (mock DB), per-department checks/stamps/comments, fixed actual switch time, final-only completion, stale/duplicate guards, limit/duplicate/empty validation, legacy compatibility, syntax.');
})().catch(e=>{console.error(e);process.exitCode=1;});
