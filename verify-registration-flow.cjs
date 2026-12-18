// Setup: npm install --prefix outputs/registration-test-runtime --no-audit --no-fund linkedom
// Run: node --experimental-vm-modules verify-registration-flow.cjs [--serve]
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {parseHTML} = require('./outputs/registration-test-runtime/node_modules/linkedom');
const html = fs.readFileSync(__dirname + '/changepoint.html', 'utf8');
const source = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const {document} = parseHTML(html);
const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
assert.equal(new Set(ids).size, ids.length, 'Duplicate HTML IDs');
assert.equal(document.querySelectorAll('#plannedForm > .registration-section').length, 5);
assert(!document.querySelector('#plannedForm').textContent.includes('保存先'));
assert(document.querySelector('#registrationResult #btnExportLastPlannedQR'));
for (const script of document.querySelectorAll('script:not([src])')) {
  if (script.type === 'module') new vm.SourceTextModule(script.textContent);
  else new vm.Script(script.textContent);
}
function fn(name) {
  const match = source.match(new RegExp('    (?:async )?function ' + name + '\\([^]*?\\n    }'));
  assert(match, name);
  return match[0];
}
// DOM-only tests: no authentication, database connection or email transport.
for (const el of document.querySelectorAll('input')) {
  Object.defineProperty(el, 'checked', {get(){return this.hasAttribute('checked');},set(v){this.toggleAttribute('checked',!!v);}});
  Object.defineProperty(el, 'disabled', {get(){return this.hasAttribute('disabled');},set(v){this.toggleAttribute('disabled',!!v);}});
}
for (const el of document.querySelectorAll('select')) {
  Object.defineProperty(el, 'value', {get(){return this.dataset.testValue || '';},set(v){this.dataset.testValue=v;}});
}
const context = vm.createContext({document, console, Set, Map, selectedFile:{name:'test.xlsx'},
  masterDepartments:['品質','1G','物流G','品技G'],
  deptDocs:['品質','1G','物流G','品技G'].map(name=>({name,distributionEmail:'dept@example.com'})),
  distributionDocs:['工程変更','初期管理','品技G','検査G'].map(id=>({id,distributionEmail:'group@example.com'})),
  DISTRIBUTION_GROUPS:['工程変更','初期管理','品技G','検査G'],
  additionalDistributionDepartments:new Set(),additionalDistributionGroups:new Set(),
  plannedRoute:[],plannedExcludedChecklist:new Map(),
  parseDepartmentEmails:v=>v?v.split(','):[],
  firstArticleUI:null,
  buildRecordChecklist:()=>[{label:'安全面を確認',key:'a'}],
  planQualityEvaluationRequired:()=>document.getElementById('planQualityEvaluation').value==='yes',
  escapeHtml:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  buildDepartmentRoute:()=>({}),routeCheckLabels:step=>[...(step.presets||[]),...(step.checks?[step.checks]:[])],
});
context.escapeAttr=context.escapeHtml;
vm.runInContext(fn('buildAdditionalDepartmentInstructions'),context);
for (const name of ['routeDepartmentNames','selectedDistributionDepartments','selectedDistributionGroups','renderDistributionDepartments','inheritedPlanLogisticsInstructions','selectedPlanLogisticsInstructions','renderPlanLogisticsPreview','updatePlanDateMode','showConfirmDialog']) vm.runInContext(fn(name),context);
const set=(id,value)=>document.getElementById(id).value=value;
set('planType','planned');set('planDepartment','品質');set('planDepartmentOccur','1G');set('planQualityEvaluation','yes');
context.renderDistributionDepartments();
assert.equal(document.querySelectorAll('#planDistributionDepartments input[value="品技G"]').length,1);
assert(document.querySelector('#planDistributionDepartments input[value="品技G"]').hasAttribute('disabled'));
assert.deepEqual([...context.selectedDistributionDepartments()],['品質','1G']);
assert.deepEqual([...context.selectedDistributionGroups()],['品技G']);
context.additionalDistributionDepartments.add('品技G');context.additionalDistributionGroups.add('品技G');
set('planQualityEvaluation','no');context.renderDistributionDepartments();
assert(document.querySelector('#planDistributionDepartments input[value="品技G"]').hasAttribute('checked'));
context.plannedRoute.push({department:'物流G',presets:['明示添付'],checks:'追加の物流確認'});
set('planDeliveryRequired','yes');set('planLogisticsInstruction','自由記入 <test>');
context.renderPlanLogisticsPreview();
const inherited=document.querySelector('#planLogisticsSelections input[value="明示添付"]');
assert(inherited.disabled && inherited.checked);
assert.deepEqual([...context.selectedPlanLogisticsInstructions()],[]);
assert(document.getElementById('planLogisticsPreview').innerHTML.includes('&lt;test&gt;'));
assert(document.getElementById('planLogisticsPreview').textContent.includes('追加の物流確認'));
context.plannedRoute=[];context.renderPlanLogisticsPreview();
assert(!inherited.disabled && !inherited.checked, 'Removed route must not leave inherited choices selected');
inherited.checked=true;context.renderPlanLogisticsPreview();
context.plannedRoute.push({department:'物流G',presets:['明示添付'],checks:'追加の物流確認'});
context.renderPlanLogisticsPreview();context.plannedRoute=[];context.renderPlanLogisticsPreview();
assert(inherited.checked && !inherited.disabled, 'Preserve explicit choices');
set('planDate','2026-12-02');document.getElementById('planDateUndecided').checked=true;
context.updatePlanDateMode();
assert.equal(document.getElementById('planDate').value,'');
assert(document.getElementById('planDate').disabled);
assert(!document.getElementById('planDate').required);
assert(document.getElementById('planTime').disabled);
set('planType','sudden');context.updatePlanDateMode();
assert(document.getElementById('planDate').required);
assert(document.getElementById('planDateUndecided').parentElement.hidden);
assert.equal(context.inheritedPlanLogisticsInstructions().length,0);
set('planType','planned');context.updatePlanDateMode();
context.plannedRoute.push({department:'物流G',presets:['明示添付'],checks:'追加の物流確認'});
context.renderPlanLogisticsPreview();context.showConfirmDialog();
const confirmation=document.getElementById('confirmContent').textContent;
assert(confirmation.includes('1Gの確認項目'));
assert(confirmation.includes('物流Gへの指示（メール）'));
assert(confirmation.includes('追加の物流確認'));
assert(confirmation.includes('自由記入 <test>'));
assert(confirmation.includes('test.xlsx'));
assert(!confirmation.includes('品技G、品技G'));
set('planQualityEvaluation','yes');context.distributionDocs=[];context.renderDistributionDepartments();
assert(document.getElementById('planDistributionDepartments').textContent.includes('通知先アドレス未設定'));
context.masterDepartments=['品質','1G','物流G'];context.renderDistributionDepartments();
assert(!context.selectedDistributionDepartments().includes('品技G'), 'Removed departments must not remain selected');
assert(context.selectedDistributionGroups().includes('品技G'), 'Evaluation group remains mandatory');
console.log('PASS: five sections, IDs/syntax, merged recipients, required evaluation, logistics inheritance/removal, date modes, confirmation details. No live writes/mail.');

if (process.argv.includes('--serve')) {
  const mock = `
    const initializeApp=()=>({}),getFirestore=()=>({}),getStorage=()=>({}),getAuth=()=>({currentUser:{uid:'test'}}),setPersistence=async()=>{},browserLocalPersistence={},onAuthStateChanged=()=>{},signInAnonymously=async()=>{};
    const collection=(_, ...p)=>p.join('/'),doc=(_, ...p)=>p.join('/'),query=x=>x,orderBy=()=>{},onSnapshot=()=>{},serverTimestamp=()=>new Date();
    const getDocs=async p=>({docs:(p.includes('department')?['品質','1G','物流G','品技G'].map(name=>({id:name,data:()=>({name,distributionEmail:'test@example.com'})})):p.includes('changeDistribution')?['工程変更','初期管理','品技G','検査G'].map(name=>({id:name,data:()=>({distributionEmail:'test@example.com'})})):[])});
    const addDoc=async(_,data)=>{console.log('TEST_ONLY_REGISTERED',JSON.stringify(data));return {id:'test-only'}},updateDoc=async()=>{},deleteDoc=async()=>{throw Error('Unexpected delete')},runTransaction=async()=>{throw Error('Unexpected transaction')};
    const getDoc=async()=>({exists:()=>false}),ref=()=>{},uploadBytesResumable=()=>{},getDownloadURL=()=>{};
    localStorage.setItem('changepointActorName','検証専用');`;
  const moduleSource=source.replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g,'');
  const fixture=html.replace(/<script src="[^"]+"><\/script>/g,'').replace(/<script type="module">[\s\S]*?<\/script>/,()=>`<script type="module">${mock}${moduleSource}\nawait initApp();document.getElementById('authGate').style.display='none';showScreen('planned');</script>`);
  require('node:http').createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':"connect-src 'none'; img-src data:;"});res.end(fixture);}).listen(8768,'127.0.0.1',()=>console.log('Registration test fixture http://127.0.0.1:8768 (no external database or email)'));
}
