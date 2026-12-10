const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const repo=path.resolve(__dirname,'..');
(async()=>{
 let source=fs.readFileSync(path.join(repo,'line_dropped_items.mjs'),'utf8');
 source=source.replace('getDocs,onSnapshot,','getDocs as realGetDocs,onSnapshot as realOnSnapshot,').replace('where,runTransaction,','where,runTransaction as realRunTransaction,');
 source=source.replace('ref,uploadBytes,getDownloadURL','ref,uploadBytes as realUploadBytes,getDownloadURL as realGetDownloadURL');
 source=source.replace('const auth=getAuth(app),db=getFirestore(app),storage=getStorage(app);',`const auth={currentUser:{uid:'test-user'}},db=getFirestore(app),storage=getStorage(app);
 const uploadBytes=async()=>{},getDownloadURL=async()=> 'https://firebasestorage.googleapis.com/v0/b/test/o/new-photo';
 const records=new Map(),listeners=[];window.records=records;window.failMode='';window.writeCalls=0;
 const getDocs=async()=>({docs:[{data:()=>({department:'4G',name:'ライン1'})},{data:()=>({department:'4G',name:'ライン2'})},{data:()=>({department:'5G',name:'ライン3'})}]});
 const snapshot=key=>({exists:()=>records.has(key),data:()=>structuredClone(records.get(key))});
 const onSnapshot=(ref,success)=>{const callback=()=>{if(ref.type==='document')success(snapshot(ref.path));else success({docs:[...records].filter(([key])=>key.startsWith('lineDropEvents/')).map(([key,data])=>({id:key.split('/')[1],data:()=>data}))});};listeners.push(callback);queueMicrotask(callback);return ()=>{const i=listeners.indexOf(callback);if(i>=0)listeners.splice(i,1);};};
 const runTransaction=async(db,fn)=>{
   const writes=[];const result=await fn({get:async ref=>snapshot(ref.path),set:(ref,data)=>writes.push([ref.path,data])});
   if(window.failMode==='before'){window.failMode='';throw Error('Network disconnected');}
   for(const [key,data] of writes)records.set(key,structuredClone(data));window.writeCalls+=writes.length;
   for(const callback of [...listeners])callback();
   if(window.failMode==='after'){window.failMode='';throw Error('Response lost');}return result;
 };`);
 source=source.replace('await setPersistence(auth,browserLocalPersistence);if(!auth.currentUser)await signInAnonymously(auth);','');
 source=source.replace(/boot\(\);\s*$/,`window.test={state,openProduct,saveCatalog,renderAll,showView,restoreDraft,submit,selectLine};await boot();window.ready=true;`);
 const b=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 const p=await b.newPage({viewport:{width:1440,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://firebasestorage.googleapis.com/**',route=>route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(repo,'assets/miyama-logo.png'))}));
 await p.route('https://miyama-kogyo.github.io/apps/**',route=>{const name=new URL(route.request().url()).pathname.split('/').pop();if(name==='line_dropped_items.mjs')return route.fulfill({contentType:'application/javascript',body:source});const file=path.join(repo,name);if(fs.existsSync(file))return route.fulfill({contentType:name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':name.endsWith('.mjs')?'application/javascript':'image/png',body:fs.readFileSync(file)});return route.continue();});
 await p.goto('https://miyama-kogyo.github.io/apps/line_dropped_items.html');await p.waitForFunction(()=>window.ready);
 await p.selectOption('#department','4G');const lineId=await p.locator('#line option').nth(1).getAttribute('value');await p.selectOption('#line',lineId);await p.waitForFunction(()=>test.state.ready);
 assert.equal(await p.locator('#catalogEmpty').isVisible(),true);
 const photo={url:'https://firebasestorage.googleapis.com/v0/b/test/o/photo',path:'dropped-items/photo'};
 await p.evaluate(async photo=>{
   const items=[{id:'A',serialNo:'A203',name:'ワッシャー',kind:'part',active:true,unitCostSen:1234,components:[],photo},{id:'B',serialNo:'B0032',name:'スプリング',kind:'part',active:true,unitCostSen:55,components:[],photo},{id:'C',serialNo:'ASSY-01',name:'スプリング Assy',kind:'assy',active:true,unitCostSen:0,components:[{productId:'A',quantity:2},{productId:'B',quantity:3}],photo}];
   await test.saveCatalog(test.state.line,items,0);
 },photo);
 await p.locator('[data-tap="A"]').click();await p.locator('[data-tap="A"]').click();assert.equal(await p.inputValue('[data-quantity="A"]'),'2');
 await p.locator('[data-adjust="A"][data-delta="-1"]').click();assert.equal(await p.inputValue('[data-quantity="A"]'),'1');
 await p.fill('[data-quantity="A"]','4');await p.locator('[data-quantity="A"]').dispatchEvent('change');
 await p.locator('[data-tap="C"]').click();assert.equal(await p.locator('#draftTotal').innerText(),'5個');assert((await p.locator('#draftCost').innerText()).includes('75.69'));
 await p.evaluate(()=>{test.state.quantities={};test.restoreDraft();test.renderAll();});assert.equal(await p.inputValue('[data-quantity="A"]'),'4');
 for(const [width,height] of [[390,844],[768,1024],[1440,1000]]){await p.setViewportSize({width,height});await p.waitForTimeout(300);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:path.join(repo,'outputs','line-drop-entry-'+width+'.png'),fullPage:true});}
 await p.evaluate(()=>window.failMode='after');await p.click('#submit');await p.waitForFunction(()=>!test.state.busy);assert.equal(await p.evaluate(()=>test.state.pending!==null),true);assert.equal(await p.locator('#pendingNotice').isVisible(),true);
 const writes=await p.evaluate(()=>window.writeCalls);await p.click('#submit');await p.waitForFunction(()=>!test.state.busy&&!test.state.pending);assert.equal(await p.evaluate(()=>window.writeCalls),writes);assert.equal(await p.locator('#draftTotal').innerText(),'0個');
 assert.equal(await p.evaluate(()=>[...records.keys()].filter(key=>key.startsWith('lineDropEvents/')).length),2);
 await p.click('[data-view="history"]');assert.equal(await p.locator('#historyQuantity').innerText(),'5個');assert((await p.locator('#historyCost').innerText()).includes('75.69'));
 await p.click('[data-view="master"]');await p.locator('[data-edit="C"]').click();assert((await p.locator('#assemblyCost').innerText()).includes('26.33'));await p.fill('#name','Assy変更');await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 await p.locator('[data-edit="A"]').click();await p.fill('#price','20');await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 assert((await p.locator('.master-row').filter({has:p.locator('[data-edit="C"]')}).innerText()).includes('41.65'));
 await p.click('[data-view="history"]');assert((await p.locator('#historyCost').innerText()).includes('75.69'));await p.click('[data-view="master"]');
 await p.click('#copyMaster');const target=await p.locator('#copyTarget option').nth(1).getAttribute('value');await p.selectOption('#copyTarget',target);await p.click('#confirmCopy');await p.waitForFunction(()=>!document.getElementById('copyDialog').open);assert.equal(await p.evaluate(target=>records.get('lineDropCatalogs/'+target).products.length,target),3);
 await p.click('#copyMaster');await p.selectOption('#copyTarget',target);await p.click('#confirmCopy');await p.waitForFunction(()=>!test.state.busy);assert((await p.locator('#copyError').innerText()).includes('登録済み'));await p.locator('#copyDialog [data-close]').first().click();
 await p.locator('[data-edit="C"]').click();await p.setViewportSize({width:390,height:844});await p.screenshot({path:path.join(repo,'outputs','line-drop-assy-mobile.png'),fullPage:true});assert(await p.evaluate(()=>document.getElementById('productDialog').scrollWidth<=document.getElementById('productDialog').clientWidth));await p.locator('#productDialog [data-close]').first().click();
 await p.click('[data-view="entry"]');await p.locator('[data-tap="A"]').click();
 await p.evaluate(()=>{records.get('lineDropCatalogs/'+test.state.line.id).revision++;});
 await p.click('#submit');await p.waitForFunction(()=>!test.state.busy);assert.equal(await p.evaluate(()=>test.state.pending),null);assert.equal(await p.inputValue('[data-quantity="A"]'),'1');assert((await p.locator('#toast').innerText()).includes('変更'));
 await p.evaluate(()=>{test.state.catalog.revision=records.get('lineDropCatalogs/'+test.state.line.id).revision;});
 await p.click('[data-view="master"]');await p.click('#newProduct');
 await p.fill('#serial','50');await p.fill('#name','新規部品');await p.fill('#price','1.25');
 await p.selectOption('#productKind','assy');await p.click('#addComponent');await p.selectOption('#productKind','part');
 await p.setInputFiles('#productFile',path.join(repo,'assets/miyama-logo.png'));await p.waitForFunction(()=>!!test.state.file&&!test.state.photoLoading);
 await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 assert.equal(await p.evaluate(()=>test.state.catalog.products.find(p=>p.serialNo==='6342').unitCostSen),125);
 await p.click('#newProduct');await p.fill('#serial','ASSY-NEW');await p.selectOption('#productKind','assy');await p.click('#addComponent');
 await p.selectOption('[data-component="0"]','A');await p.fill('[data-component-qty="0"]','3');await p.locator('[data-component-qty="0"]').dispatchEvent('change');
 assert((await p.locator('#assemblyCost').innerText()).includes('60'));
 await p.setInputFiles('#productFile',path.join(repo,'assets/miyama-logo.png'));await p.waitForFunction(()=>!!test.state.file&&!test.state.photoLoading);
 await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 assert.equal(await p.evaluate(()=>test.state.catalog.products.find(p=>p.serialNo==='ASSY-NEW').components[0].quantity),3);
 assert.deepEqual(errors,[]);console.log('PASS touch counts, direct quantity, draft restore, retry deduplication, immutable Assy costs, photo upload, new part/Assy, master editing/copy/conflict, desktop/tablet/mobile');
 }finally{await b.close();}
})().catch(error=>{console.error(error);process.exit(1);});
