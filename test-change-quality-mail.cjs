const assert=require('node:assert/strict');
const sandbox={module:{exports:{}},document:null,location:null,confirm:()=>true};
require('node:vm').runInNewContext(require('node:fs').readFileSync(__dirname+'/change-quality-mail.js','utf8'),sandbox);
const api=sandbox.module.exports;
class Element {
  constructor(){this.children=[];this.listeners={};this.value='';this.textContent='';}
  addEventListener(name,callback){this.listeners[name]=callback;}
  append(...children){this.children.push(...children);}
  replaceChildren(){this.children=[];}
  setAttribute(){}
  querySelectorAll(){return Object.values(elements);}
  async fire(name){await this.listeners[name]?.({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));}
}
const elements={};
global.document={getElementById(id){return elements[id]??=new Element();},createElement(){return new Element();}};
global.location={protocol:'https:'};global.confirm=()=>true;
sandbox.document=global.document;sandbox.location=global.location;
const admin={email:'miyama.firebase@gmail.com',emailVerified:true,uid:'admin'};
let data={recipients:['a@miyama-unitec.co.jp'],revision:1},auth={currentUser:null},observer,popupUser=admin,failure='',writes=0;
const snapshot=()=>({exists:()=>true,data:()=>structuredClone(data)});
const controller=api.create({firebaseConfig:{},initializeApp(config,name){assert.equal(name,'changepoint-quality-mail-admin');return {};},getAuth:()=>auth,getFirestore:()=>({}),setPersistence:async()=>{},inMemoryPersistence:'memory',GoogleAuthProvider:class{setCustomParameters(){}},signInWithPopup:async()=>{auth.currentUser=popupUser;observer(popupUser);return {user:popupUser};},signOut:async()=>{auth.currentUser=null;observer(null);},onAuthStateChanged(a,callback){observer=callback;callback(a.currentUser);},doc:()=>({}),getDocFromServer:async()=>{if(failure)throw Error(failure);return snapshot();},runTransaction:async(db,callback)=>{if(failure)throw Error(failure);return callback({get:async()=>snapshot(),update(ref,patch){data={...data,...patch};writes++;}});},serverTimestamp:()=> 'SERVER_TIME'});
(async()=>{
  assert.equal(api.normalizeEmail(' A@MIYAMA-UNITEC.CO.JP '),'a@miyama-unitec.co.jp');
  for(const invalid of ['a@example.com','a@miyama-unitec.co.jp\nb@example.com','a@miyama-unitec.co.jp.evil'])assert.throws(()=>api.normalizeEmail(invalid));
  assert.throws(()=>api.validateSettings({recipients:['A@miyama-unitec.co.jp','a@miyama-unitec.co.jp'],revision:1}));
  assert.throws(()=>api.validateSettings({recipients:[],revision:0}));
  assert(!api.isAdmin({...admin,emailVerified:false}));assert(!api.isAdmin({...admin,email:'member@miyama-unitec.co.jp'}));
  controller.show();assert(elements.qualityMailForm.hidden);assert.equal(writes,0);
  await elements.qualityMailLogin.fire('click');assert(!elements.qualityMailForm.hidden);assert.equal(elements.qualityMailList.children.length,1);
  // A simultaneous administrator's addition must survive this user's update.
  data.recipients.push('b@miyama-unitec.co.jp');data.revision++;
  elements.qualityMailEmail.value='c@miyama-unitec.co.jp';await elements.qualityMailForm.fire('submit');
  assert.deepEqual(Array.from(data.recipients),['a@miyama-unitec.co.jp','b@miyama-unitec.co.jp','c@miyama-unitec.co.jp']);assert.equal(data.revision,3);assert.equal(data.updatedBy,'admin');
  await elements.qualityMailList.children[0].children[1].fire('click');assert.deepEqual(Array.from(data.recipients),['b@miyama-unitec.co.jp','c@miyama-unitec.co.jp']);
  elements.qualityMailEmail.value='c@miyama-unitec.co.jp';await elements.qualityMailForm.fire('submit');assert.equal(writes,2);assert.match(elements.qualityMailStatus.textContent,/登録済み/);
  failure='offline';elements.qualityMailEmail.value='d@miyama-unitec.co.jp';await elements.qualityMailForm.fire('submit');assert.equal(writes,2);assert.match(elements.qualityMailStatus.textContent,/保存できません/);
  await elements.qualityMailReload.fire('click');assert(elements.qualityMailAdd.disabled);assert.equal(elements.qualityMailList.children.length,0);
  failure='';await elements.qualityMailReload.fire('click');assert(!elements.qualityMailAdd.disabled);
  await elements.qualityMailList.children[0].children[1].fire('click');await elements.qualityMailList.children[0].children[1].fire('click');assert.equal(data.recipients.length,0);assert.match(elements.qualityMailStatus.textContent,/停止/);
  await elements.qualityMailLogout.fire('click');assert(elements.qualityMailForm.hidden);assert.equal(elements.qualityMailList.children.length,0);
  popupUser={...admin,email:'member@miyama-unitec.co.jp'};await elements.qualityMailLogin.fire('click');assert.equal(auth.currentUser,null);assert(elements.qualityMailForm.hidden);assert.match(elements.qualityMailStatus.textContent,/管理権限/);
  global.location.protocol='file:';await elements.qualityMailLogin.fire('click');assert.equal(elements.qualityMailHosted.hidden,false);
  console.log('PASS recipient validation, admin gating, add/remove, concurrent changes, duplicate, offline failure, empty list, logout, unauthorized login, shared-file link. No database writes or real emails.');
})().catch(error=>{console.error(error);process.exitCode=1;});
