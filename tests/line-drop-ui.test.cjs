const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const repo=path.resolve(__dirname,'..');
(async()=>{
 let source=fs.readFileSync(path.join(repo,'line_dropped_items.mjs'),'utf8');
 source=source.replace('getDocs,onSnapshot,','getDocs as realGetDocs,onSnapshot as realOnSnapshot,').replace('where,runTransaction,','where,runTransaction as realRunTransaction,');
 source=source.replace('ref,uploadBytes,getDownloadURL','ref,uploadBytes as realUploadBytes,getDownloadURL as realGetDownloadURL');
 source=source.replace('const auth=getAuth(app),db=getFirestore(app),storage=getStorage(app);',`const auth={currentUser:{uid:'test-user',getIdToken:async()=>'mock'}},db=getFirestore(app),storage=getStorage(app);
 const uploadBytes=async()=>{},getDownloadURL=async()=> 'https://firebasestorage.googleapis.com/v0/b/test/o/new-photo';
 const records=new Map(),listeners=[];window.records=records;window.failMode='';window.writeCalls=0;
 const sharedId=await hash('6342'),sharedPhoto={url:'https://firebasestorage.googleapis.com/v0/b/test/o/shared',path:'dropped-items/shared',type:'image',name:'shared.png'};
 records.set('droppedProductPhotos/'+sharedId,{serialNo:'6342',productName:'共通部品',photo:sharedPhoto,revision:1});
 records.set('droppedProductCosts/'+sharedId,{serialNo:'6342',unitCostSen:125,revision:1});
 window.notifyMasters=()=>{for(const listener of [...listeners])listener();};
 const getDocs=async()=>({docs:[{data:()=>({department:'4G',name:'ライン1'})},{data:()=>({department:'4G',name:'ライン2'})},{data:()=>({department:'5G',name:'ライン3'})}]});
 const snapshot=key=>({exists:()=>records.has(key),data:()=>structuredClone(records.get(key))});
 const onSnapshot=(ref,success)=>{const callback=()=>{if(ref.type==='document')success(snapshot(ref.path));else success({docs:[...records].filter(([key])=>key.startsWith((ref.type==='collection'?ref.path:'lineDropEvents')+'/')).map(([key,data])=>({id:key.split('/')[1],data:()=>structuredClone(data)}))});};listeners.push(callback);queueMicrotask(callback);return ()=>{const i=listeners.indexOf(callback);if(i>=0)listeners.splice(i,1);};};
 const runTransaction=async(db,fn)=>{
   const writes=[];const result=await fn({get:async ref=>snapshot(ref.path),set:(ref,data)=>writes.push([ref.path,data])});
   if(window.failMode==='before'){window.failMode='';throw Error('Network disconnected');}
   for(const [key,data] of writes)records.set(key,structuredClone(data));window.writeCalls+=writes.length;
   for(const callback of [...listeners])callback();
   if(window.failMode==='after'){window.failMode='';throw Error('Response lost');}return result;
 };`);
 source=source.replace('await setPersistence(auth,browserLocalPersistence);if(!auth.currentUser)await signInAnonymously(auth);','');
 source=source.replace(/boot\(\);\s*$/,`window.test={state,products,openProduct,saveCatalog,renderAll,showView,restoreDraft,submit,selectLine};await boot();window.ready=true;`);
 const b=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 const p=await b.newPage({viewport:{width:1440,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://firebasestorage.googleapis.com/**',route=>route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(repo,'assets/miyama-logo.png'))}));
 await p.route('https://miyama-kogyo.github.io/apps/**',route=>{const name=new URL(route.request().url()).pathname.split('/').pop();if(name==='line_dropped_items.mjs')return route.fulfill({contentType:'application/javascript',body:source});const file=path.join(repo,name);if(fs.existsSync(file))return route.fulfill({contentType:name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':name.endsWith('.mjs')?'application/javascript':'image/png',body:fs.readFileSync(file)});return route.continue();});
 await p.goto('https://miyama-kogyo.github.io/apps/line_dropped_items.html');await p.waitForFunction(()=>window.ready);
 await p.selectOption('#department','4G');const lineId=await p.locator('#line option').nth(1).getAttribute('value');await p.selectOption('#line',lineId);await p.waitForFunction(()=>test.state.ready);
 assert.equal(await p.locator('#catalogEmpty').isVisible(),true);
 const actions=[];let selected=[];
 await p.route('**/lineScrapSettings',route=>{
   const {action,lines}=route.request().postDataJSON().data;actions.push(action);
   if(action==='save')selected=lines;
   if(action==='remove')selected=[];
   return route.fulfill({json:{result:{lines:selected}}});
 });
 await p.evaluate(()=>{
   let sub=null;
   const manager={getSubscription:async()=>sub,subscribe:async()=>sub={toJSON:()=>({endpoint:'mock'}),unsubscribe:async()=>{sub=null;}}};
   Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>({pushManager:manager}),ready:Promise.resolve()}});
   Notification.requestPermission=async()=>'granted';
 });
 await p.click('#openPush');assert.equal(await p.locator('#pushLines input:checked').count(),1);
 await p.fill('#pushSearch','5G');assert.equal(await p.locator('#pushLines label:visible').count(),1);
 await p.locator('#pushLines input:visible').check();await p.click('#pushSave');await p.waitForSelector('#pushTest:visible');
 assert.equal(selected.length,2);assert(selected.includes(lineId));
 await p.click('#pushTest');await p.waitForSelector('#pushFields:enabled');
 await p.click('#pushDialog [data-close]');await p.click('#openPush');await p.waitForSelector('#pushFields:visible');
 assert.equal(await p.locator('#pushLines input:checked').count(),2);
 await p.locator('#pushLines input').first().uncheck();await p.click('#pushSave');await p.waitForSelector('#pushFields:enabled');
 assert.equal(selected.length,1);assert(!selected.includes(lineId));
 await p.click('#pushRemove');await p.waitForSelector('#pushTest',{state:'hidden'});
 assert.deepEqual(actions,['save','test','load','save','remove']);await p.click('#pushDialog [data-close]');
 assert.deepEqual(await p.locator('[data-switch-line]').allTextContents(),['ライン1','ライン2']);
 await p.click('[data-view="master"]');await p.click('#configureLines');await p.locator('#lineButtonChoices input').nth(1).uncheck();await p.click('#saveLineButtons');await p.waitForFunction(()=>!document.querySelector('#lineButtonDialog').open);
 assert.deepEqual(await p.locator('[data-switch-line]').allTextContents(),['ライン1']);
 await p.selectOption('#department','5G');await p.locator('[data-switch-line]').first().waitFor();assert.deepEqual(await p.locator('[data-switch-line]').allTextContents(),['ライン3']);
 await p.selectOption('#department','4G');await p.locator('[data-switch-line]').first().waitFor();assert.deepEqual(await p.locator('[data-switch-line]').allTextContents(),['ライン1']);
 await p.click('#configureLines');await p.locator('#lineButtonChoices input').nth(1).check();await p.click('#saveLineButtons');await p.waitForFunction(()=>!document.querySelector('#lineButtonDialog').open);
 await p.click('[data-view="entry"]');await p.locator('[data-switch-line]').first().click();await p.waitForFunction(()=>test.state.ready);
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
 await p.locator('[data-switch-line]').nth(1).click();await p.waitForFunction(()=>test.state.ready);assert.equal(await p.innerText('#draftTotal'),'0個');
 await p.locator('[data-switch-line]').first().click();await p.waitForFunction(()=>test.state.ready);assert.equal(await p.innerText('#draftTotal'),'5個');assert.equal(await p.locator('[data-switch-line]').first().getAttribute('aria-pressed'),'true');
 for(const width of [390,1440]){
   await p.setViewportSize({width,height:410});await p.evaluate(()=>window.scrollTo(0,300));
   await p.locator('#pinnedLine').waitFor();assert.equal(await p.innerText('#pinnedLineName'),'4G / ライン1');
   assert.equal((await p.locator('#pinnedLine').boundingBox()).y,0);
   for(const selector of ['[data-switch-line]','[data-kind]']){
     const box=await p.locator(selector).first().boundingBox();assert(box.y>=0&&box.y+box.height<410);
   }
   const tapInPlace=async locator=>{const box=await locator.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=410);await p.mouse.click(box.x+box.width/2,box.y+box.height/2);};
   await tapInPlace(p.locator('[data-kind="assy"]'));assert.equal(await p.locator('[data-tap]').count(),1);
   await tapInPlace(p.locator('[data-switch-line]').nth(1));await p.waitForFunction(()=>test.state.ready);
   assert.equal(await p.innerText('#pinnedLineName'),'4G / ライン2');assert(await p.evaluate(()=>scrollY>0));
   await p.locator('[data-switch-line]').first().click();await p.waitForFunction(()=>test.state.ready);
   assert.equal(await p.locator('[data-kind="assy"]').getAttribute('aria-pressed'),'true');
   await p.click('[data-kind="all"]');assert.equal(await p.innerText('#draftTotal'),'5個');
   await p.evaluate(()=>window.scrollTo(0,0));await p.locator('#pinnedLine').waitFor({state:'hidden'});
 }
 for(const [width,height] of [[390,844],[768,1024],[1440,1000]]){await p.setViewportSize({width,height});await p.waitForTimeout(300);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:path.join(repo,'outputs','line-drop-entry-'+width+'.png'),fullPage:true});}
 for(const lang of ['th','pt','en']){
   await p.selectOption('#language',lang);assert.equal(await p.locator('html').getAttribute('lang'),lang);assert.equal(await p.inputValue('[data-quantity="A"]'),'4');assert.equal(await p.locator('[data-tap="A"] .product-name').innerText(),'ワッシャー');
   assert.equal(await p.locator('#submit').innerText(),{th:'บันทึก',pt:'Registrar',en:'Register'}[lang]);
   for(const [width,height] of [[320,800],[390,844],[768,1024],[1440,1000]]){await p.setViewportSize({width,height});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang+' '+width);if(width===390||width===1440)await p.screenshot({path:path.join(repo,'outputs','line-scrap-'+lang+'-'+width+'.png'),fullPage:true});}
 }
 await p.selectOption('#language','ja');
 await p.evaluate(()=>window.failMode='after');await p.click('#submit');await p.waitForFunction(()=>!test.state.busy);assert.equal(await p.evaluate(()=>test.state.pending!==null),true);assert.equal(await p.locator('#pendingNotice').isVisible(),true);
 const writes=await p.evaluate(()=>window.writeCalls);await p.click('#submit');await p.waitForFunction(()=>!test.state.busy&&!test.state.pending);assert.equal(await p.evaluate(()=>window.writeCalls),writes);assert.equal(await p.locator('#draftTotal').innerText(),'0個');
 assert.equal(await p.evaluate(()=>[...records.keys()].filter(key=>key.startsWith('lineDropEvents/')).length),2);
 await p.click('[data-view="history"]');assert.equal(await p.locator('#historyQuantity').innerText(),'5個');assert((await p.locator('#historyCost').innerText()).includes('75.69'));
 // All deletes in this test operate on the in-memory records above, never a live project.
 const deletions=[];
 let conflict=true;
 await p.route('**/deleteLineScrapItems',async route=>{
   const request=route.request().postDataJSON().data;deletions.push(request);
   if(conflict)return route.fulfill({status:400,json:{error:{status:'FAILED_PRECONDITION'}}});
   await p.evaluate(items=>{
     for(const item of items)records.get('lineDropEvents/'+item.id).recordType='deletedScrap';
     notifyMasters();
   },request.items);
   return route.fulfill({json:{result:{deleted:request.items.length}}});
 });
 await p.evaluate(()=>{
   const base=[...records].find(([k])=>k.startsWith('lineDropEvents/'))[1];
   for(const [id,serialNo,seconds] of [['first','LOG-A',100],['sibling','LOG-B',100],['second','LOG-A',200]]){
     records.set('lineDropEvents/'+id,{...base,serialNo,quantity:1,unitCostSen:100,createdAt:{seconds,nanoseconds:0},submissionId:seconds===100?'one':'two'});
   }
   notifyMasters();
 });
 await p.setViewportSize({width:390,height:844});await p.click('#jumpLog');
 await p.fill('#logSearch','LOG-');const boxes=p.locator('#historyList input');
 assert.equal(await boxes.count(),3);assert.equal(await boxes.first().getAttribute('value'),'second');
 await p.selectOption('#logOrder','asc');assert.equal(await boxes.first().getAttribute('value'),'first');
 await p.check('#logAll');assert.equal(await p.locator('#historyList :checked').count(),3);
 await p.fill('#logSearch','LOG-A');assert(await p.isDisabled('#logDelete'));
 await p.check('#logAll');await p.click('#logDelete');
 assert.equal(await p.locator('#logReview .log-row').count(),2);
 assert(await p.locator('#logConfirm').evaluate(d=>d.scrollWidth<=d.clientWidth));
 await p.click('#logCancel');assert.equal(deletions.length,0);
 await p.click('#logDelete');await p.click('#logCommit');await p.waitForSelector('#logError:not(:empty)');
 assert.equal(await p.innerText('#historyQuantity'),'8個');await p.click('#logCancel');
 conflict=false;await p.click('#logDelete');await p.click('#logCommit');await p.waitForSelector('#logConfirm',{state:'hidden'});
 assert.deepEqual(deletions[1].items.map(x=>x.id),['first','second']);
 assert.equal(await p.innerText('#historyQuantity'),'6個');assert.match(await p.innerText('#historyCost'),/76\.69/);
 await p.fill('#logSearch','LOG-');assert.equal(await boxes.count(),1);assert.equal(await boxes.first().getAttribute('value'),'sibling');
 await p.evaluate(()=>{for(const key of ['first','second','sibling'])records.delete('lineDropEvents/'+key);notifyMasters();});
 await p.fill('#logSearch','');await p.setViewportSize({width:1440,height:1000});
 assert.equal(await p.locator('#priorWeekCost').innerText(),'該当なし');
 assert.equal(await p.locator('#monthlyTable tbody td[data-heat]').count(),2);
 assert.equal(await p.locator('#monthlyTable tfoot [data-heat],#monthlyTable .total-column[data-heat]').count(),0);
 assert.equal(await p.locator('#monthlyTable td[data-heat="0"]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(198, 231, 210)');
 assert.equal(await p.locator('#monthlyTable td[data-heat="4"]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(237, 154, 89)');
 assert.equal(await p.getAttribute('[data-report-metric="cost"]','aria-pressed'),'true');
 assert.equal(await p.locator('#trendUnit').innerText(),'金額（円）');
 assert.match(await p.locator('#heatKey').innerText(),/[￥¥]/);
 await p.evaluate(()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7)-7);const dateKey=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');test.state.events.push({...test.state.events[0],id:'prior-cost-ui',quantity:5,unitCostSen:1234,dateKey});test.renderAll();});
 assert.match(await p.locator('#priorWeekCost').innerText(),/61\.7/);
 assert.match(await p.locator('#priorWeekPeriod').innerText(),/^\d{4}-\d{2}-\d{2}$/);
 assert.match(await p.locator('#monthlyGuides').innerText(),/先週ベスト.*61\.7/);
 const plotHeight=await p.locator('#monthlyChart').evaluate(c=>c.clientHeight);
 await p.locator('#monthlyChart').click({position:{x:85,y:150}});await p.waitForSelector('#chartZoom[open] #monthlyChart');
 assert(await p.locator('#monthlyChart').evaluate((c,h)=>c.clientHeight>h,plotHeight));
 assert.match(await p.locator('#chartZoom #monthlyGuides').innerText(),/61\.7/);
 await p.keyboard.press('Escape');await p.waitForSelector('.trend-main #monthlyChart');
 assert.equal(await p.locator('#monthlyChart').evaluate(c=>c.clientHeight),plotHeight);
 assert(await p.evaluate(()=>{const c=Chart.getChart('monthlyChart'),ratio=c.currentDevicePixelRatio;
   const y=Math.round(c.scales.y.getPixelForValue(61.7)*ratio);
   const x=Math.ceil(c.chartArea.left*ratio)+2,w=Math.floor(c.chartArea.width*ratio)-4;
   const px=c.ctx.getImageData(x,y,w,1).data;let blue=0;for(let i=0;i<px.length;i+=4)if(px[i]===23&&px[i+1]===74&&px[i+2]===165)blue++;
   return blue>w/5;
 }));
 await p.click('[data-report-metric="quantity"]');assert.equal(await p.locator('#monthlyGuides').innerText(),'');
 assert.match(await p.locator('#heatKey').innerText(),/個/);
 assert(await p.evaluate(()=>document.querySelector('.prior-loss').getBoundingClientRect().right<=document.querySelector('.trend-main').getBoundingClientRect().left));
 await p.setViewportSize({width:390,height:844});
 assert(await p.evaluate(()=>document.querySelector('.prior-loss').getBoundingClientRect().bottom<=document.querySelector('.trend-main').getBoundingClientRect().top));
 await p.setViewportSize({width:1440,height:1000});
 await p.evaluate(()=>{test.state.events=test.state.events.filter(e=>e.id!=='prior-cost-ui');test.renderAll();});
 assert.equal(await p.locator('#monthlyTable tbody tr').count(),3);await p.click('[data-report-metric="cost"]');assert((await p.locator('#monthlyTable tfoot').innerText()).includes('75.69'));
 assert(await p.evaluate(()=>{const c=document.getElementById('monthlyChart'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let colored=0;for(let i=0;i<data.length;i+=4)if(data[i+3]>0&&data[i]<100&&data[i+1]>80)colored++;return colored>100;}));
 const downloadPromise=p.waitForEvent('download');await p.click('#exportReport');const download=await downloadPromise;assert(download.suggestedFilename().endsWith('_cost.csv'));
 for(const lang of ['ja','th','pt','en']){await p.selectOption('#language',lang);await p.setViewportSize({width:390,height:844});await p.waitForTimeout(300);await p.screenshot({path:path.join(repo,'outputs','line-scrap-report-'+lang+'.png'),fullPage:true});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang+' report '+JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('main *,header *')].filter(el=>!el.closest('.monthly-table')&&el.getBoundingClientRect().right>innerWidth).map(el=>[el.tagName,el.id,el.className,el.getBoundingClientRect().right]))));}
 await p.selectOption('#language','ja');await p.setViewportSize({width:1440,height:1000});await p.emulateMedia({media:'print'});await p.screenshot({path:path.join(repo,'outputs','line-scrap-print.png'),fullPage:true});await p.emulateMedia({media:'screen'});
 await p.click('[data-view="master"]');await p.locator('[data-edit="C"]').click();assert((await p.locator('#assemblyCost').innerText()).includes('26.33'));await p.fill('#name','Assy変更');
 for(const lang of ['th','pt','en','ja']){await p.evaluate(lang=>{const el=document.getElementById('language');el.value=lang;el.dispatchEvent(new Event('change'));},lang);await p.setViewportSize({width:390,height:844});assert.equal(await p.inputValue('#name'),'Assy変更');assert(await p.evaluate(()=>document.getElementById('productDialog').scrollWidth<=document.getElementById('productDialog').clientWidth));if(lang==='th'||lang==='pt')await p.screenshot({path:path.join(repo,'outputs','line-scrap-master-'+lang+'.png'),fullPage:true});}
 await p.setViewportSize({width:1440,height:1000});await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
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
 await p.fill('#serial','50');await p.locator('#serial').dispatchEvent('change');
 assert.equal(await p.inputValue('#serial'),'6342');assert.equal(await p.inputValue('#name'),'共通部品');assert.equal(await p.inputValue('#price'),'1.25');assert.equal(await p.locator('#photoPreview').isVisible(),true);
 await p.selectOption('#productKind','assy');await p.click('#addComponent');await p.selectOption('#productKind','part');
 await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 assert.equal(await p.evaluate(()=>test.state.catalog.products.find(p=>p.serialNo==='6342').unitCostSen),125);
 assert.equal(await p.evaluate(()=>[...records].find(([key,data])=>key.startsWith('droppedProductCosts/')&&data.serialNo==='6342')[1].revision),1);
 await p.click('#newProduct');await p.fill('#serial','ASSY-NEW');await p.selectOption('#productKind','assy');await p.click('#addComponent');
 await p.selectOption('[data-component="0"]','A');await p.fill('[data-component-qty="0"]','3');await p.locator('[data-component-qty="0"]').dispatchEvent('change');
 assert((await p.locator('#assemblyCost').innerText()).includes('60'));
 await p.setInputFiles('#productFile',path.join(repo,'assets/miyama-logo.png'));await p.waitForFunction(()=>!!test.state.file&&!test.state.photoLoading);
 await p.click('#saveProduct');await p.waitForFunction(()=>!document.getElementById('productDialog').open);
 assert.equal(await p.evaluate(()=>test.state.catalog.products.find(p=>p.serialNo==='ASSY-NEW').components[0].quantity),3);
 await p.evaluate(()=>{const cost=[...records].find(([key,data])=>key.startsWith('droppedProductCosts/')&&data.serialNo==='A203')[1];cost.unitCostSen=4500;cost.revision++;const photo=[...records].find(([key,data])=>key.startsWith('droppedProductPhotos/')&&data.serialNo==='A203')[1];photo.photo.url='https://firebasestorage.googleapis.com/v0/b/test/o/changed';photo.revision++;notifyMasters();});
 assert.equal(await p.evaluate(()=>test.products().find(p=>p.id==='A').unitCostSen),4500);
 assert((await p.locator('.master-row').filter({has:p.locator('[data-edit="C"]')}).innerText()).includes('91.65'));
 await p.click('[data-view="history"]');assert((await p.locator('#historyCost').innerText()).includes('75.69'));
 await p.click('[data-view="master"]');await p.locator('[data-edit="A"]').click();await p.fill('#price','50');
 await p.evaluate(()=>{[...records].find(([key,data])=>key.startsWith('droppedProductCosts/')&&data.serialNo==='A203')[1].revision++;notifyMasters();});
 await p.click('#saveProduct');await p.waitForFunction(()=>!test.state.busy);assert((await p.locator('#productError').innerText()).includes('共通原価'));await p.locator('#productDialog [data-close]').first().click();
 await p.click('[data-view="entry"]');await p.evaluate(()=>window.failMode='before');await p.click('#submit');await p.waitForFunction(()=>!test.state.busy);assert.equal(await p.evaluate(()=>!!test.state.pending),true);
 await p.evaluate(()=>{[...records].find(([key,data])=>key.startsWith('droppedProductCosts/')&&data.serialNo==='A203')[1].revision++;notifyMasters();});
 await p.click('#submit');await p.waitForFunction(()=>!test.state.busy);assert.equal(await p.evaluate(()=>test.state.pending),null);assert((await p.locator('#toast').innerText()).includes('共通原価'));
 await p.selectOption('#line',target);await p.waitForFunction(()=>test.state.ready);assert.equal(await p.evaluate(()=>test.products().find(p=>p.id==='A').unitCostSen),4500);
 await p.selectOption('#language','pt');await p.reload();await p.waitForFunction(()=>window.ready);assert.equal(await p.inputValue('#language'),'pt');assert.equal(await p.locator('html').getAttribute('lang'),'pt');
 await p.selectOption('#language','ja');
 const year=await p.evaluate(()=>new Date().getFullYear());
 const monday=new Date(Date.UTC(year,11,7,1));monday.setUTCDate(7-((monday.getUTCDay()+6)%7)+7);
 await p.clock.setFixedTime(monday);
 await p.evaluate(()=>{const nk={department:'5G',name:'NK',id:'fixtureNK'},nl={...nk,name:'NL',id:'fixtureNL'};test.state.lines.push(nk,nl);test.state.line=nk;test.showView('history');
   const dateKey=new Date(Date.now()-3*86400000).toISOString().slice(0,10);
   document.getElementById('reportMonth').value=dateKey.slice(0,7);
   for(const [key,id,serialNo,quantity,unitCostSen] of [['a',nk.id,'A',3,400],['b',nl.id,'A',4,300],['c',nk.id,'B',1,100]])records.set('lineDropEvents/'+key,{catalogId:id,dateKey,recordType:'scrap',serialNo,productName:serialNo,kind:'part',quantity,unitCostSen});
 });
 await p.setViewportSize({width:1440,height:900});
 await p.click('#openCompare');await p.waitForFunction(()=>!document.getElementById('compareResult').hidden);
 assert.equal(await p.getAttribute('[data-compare-metric="cost"]','aria-pressed'),'true');
 await p.click('#compareNLTotal button');
 assert.deepEqual(await p.evaluate(()=>['NK','NL'].map(k=>Chart.getChart('dayPie'+k).data.datasets[0].data.reduce((s,n)=>s+n,0))),[1300,1200]);
 await p.click('#dayBreakdown [data-close]');
 await p.click('[data-compare-metric="quantity"]');
 assert.equal(await p.locator('#compareNKTotal').innerText(),'4個');assert.equal(await p.locator('#compareNLTotal').innerText(),'4個');
 const calendarAxes=await p.evaluate(()=>['NK','NL'].map(line=>Chart.getChart('compare'+line+'Chart').data.labels));
 assert.deepEqual(calendarAxes[0],calendarAxes[1]);assert.match(calendarAxes[0][0][0],/^\d{1,2}\/1$/);
 assert.match(calendarAxes[0][0][1],/^[月火水木金土日]$/);
 const drawnTotals=()=>p.evaluate(()=>['NK','NL'].map(line=>{
   const c=Chart.getChart('compare'+line+'Chart'),ctx=c.ctx,draw=ctx.fillText,found=[];
   ctx.fillText=function(value,...args){if(/[個円]$/.test(value))found.push(value);return draw.call(this,value,...args);};
   try{c.draw();}finally{ctx.fillText=draw;}return found;
 }));
 assert.deepEqual(await drawnTotals(),[['4個'],['4個']]);
 assert((await p.locator('#compareNKChart').boundingBox()).height>=350);
 assert.equal(await p.locator('#compareRows tr').count(),2);
 const heatLevels=()=>p.locator('#compareRows tr').evaluateAll(rows=>rows.map(r=>[...r.querySelectorAll('td')].map(c=>c.dataset.heat??null)));
 assert.deepEqual(await heatLevels(),[['3','4',null],['0',null,null]]);
 assert.match(await p.locator('#compareHeatKey').innerText(),/1個[\s\S]*4個/);
 const colors=()=>p.evaluate(()=>['NK','NL'].map(line=>Object.fromEntries(Chart.getChart('compare'+line+'Chart').data.datasets.map(ds=>[ds.productKey,ds.backgroundColor]))));
 const initial=await colors();assert.equal(initial[0].A,initial[1].A);assert.notEqual(initial[0].B,initial[0].A);
 assert.equal(await p.locator('#compareLegend button').count(),2);
 await p.click('#compareLegend [data-key="B"]');assert.equal(await p.locator('#compareLegend [data-key="B"]').getAttribute('aria-pressed'),'true');
 const focus=await colors();assert.equal(focus[0].B,initial[0].B);assert.equal(focus[0].A,focus[1].A);assert.notEqual(focus[0].A,initial[0].A);
 await p.click('#compareLegend [data-key="B"]');assert.deepEqual(await colors(),initial);
 const originalMonth=await p.inputValue('#compareMonth');
 const otherMonth=await p.locator('#compareMonth option').evaluateAll((opts,cur)=>opts.find(o=>o.value!==cur).value,originalMonth);
 await p.evaluate(m=>{records.set('lineDropEvents/other-b',{...records.get('lineDropEvents/c'),dateKey:m+'-03'});notifyMasters();},otherMonth);
 await p.selectOption('#compareMonth',otherMonth);assert.equal((await colors())[0].B,initial[0].B);
 await p.selectOption('#compareMonth',originalMonth);
 await p.click('[data-compare-metric="cost"]');assert.match(await p.locator('#compareNKTotal').innerText(),/前日.*13/s);
 assert.deepEqual(await drawnTotals(),[['13円'],['12円']]);
 assert.deepEqual(await heatLevels(),[['4','4',null],['0',null,null]]);
 assert.deepEqual(await p.locator('#compareRows td[data-heat="4"]').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).backgroundColor)),Array(2).fill('rgb(237, 154, 89)'));
 assert.match(await p.locator('#compareHeatKey').innerText(),/[￥¥]1[\s\S]*[￥¥]12/);
 assert.deepEqual(await colors(),initial);
 assert(await p.evaluate(()=>{const [nk,nl]=['NK','NL'].map(k=>Chart.getChart('compare'+k+'Chart'));return nk.options.scales.y.stacked&&nk.scales.y.max===nl.scales.y.max&&nk.data.datasets.length===2&&nk.data.datasets[0].backgroundColor===nl.data.datasets[0].backgroundColor;}));
 await p.evaluate(()=>{
   const e=records.get('lineDropEvents/a');e.photo={url:'https://firebasestorage.googleapis.com/v0/b/test/o/shared'};
   records.set('lineDropEvents/current',{...e,dateKey:new Date().toISOString().slice(0,10),quantity:2});
   for(const key of ['a','b','c'])records.get('lineDropEvents/'+key).occurredAt=new Date(e.dateKey+'T08:30:00+09:00');
   records.set('lineDropEvents/duplicate',{...e,quantity:1,unitCostSen:200,occurredAt:new Date(e.dateKey+'T14:12:00+09:00')});notifyMasters();
 });
 assert.deepEqual(await drawnTotals(),[['15円'],['12円']]);
 const pieValues=()=>p.evaluate(()=>['NK','NL'].map(line=>Chart.getChart('dayPie'+line)?.data.datasets[0].data.slice().sort((a,b)=>b-a)||[]));
 const linkedPhotos=()=>p.evaluate(()=>[...document.querySelectorAll('.day-diagram')].every(diagram=>{
   const links=diagram.querySelectorAll('.day-links path'),cards=diagram.querySelectorAll('.day-product');
   const chart=Chart.getChart(diagram.querySelector('canvas')),canvas=chart.canvas.getBoundingClientRect();
   const frame=diagram.querySelector('svg').getBoundingClientRect();
   return links.length===cards.length&&[...links].every((path,i)=>{
     const card=cards[i],photo=card.firstElementChild.getBoundingClientRect();
     const arc=chart.getDatasetMeta(0).data[card.dataset.slice],angle=(arc.startAngle+arc.endAngle)/2;
     const start=path.getPointAtLength(0),end=path.getPointAtLength(path.getTotalLength());
     return Math.abs(start.x+frame.left-canvas.left-arc.x-Math.cos(angle)*arc.outerRadius)<1
       &&Math.abs(start.y+frame.top-canvas.top-arc.y-Math.sin(angle)*arc.outerRadius)<1
       &&Math.abs(end.x+frame.left-(card.closest('.day-left')?photo.right:photo.left))<1
       &&Math.abs(end.y+frame.top-photo.top-photo.height/2)<1;
   });
 }));
 await p.click('#compareNKTotal button');assert.deepEqual(await pieValues(),[[1400,100],[1200]]);
 assert.equal(await p.locator('#dayNK img').count(),1);assert.equal(await p.locator('#dayNK .missing').count(),1);
 assert(await linkedPhotos());
 await p.click('[data-day-mode="hour"]');
 assert(await p.evaluate(()=>{
   const [nk,nl]=['NK','NL'].map(k=>Chart.getChart('hours'+k));
   return nk.scales.y.max===nl.scales.y.max&&nk.data.labels.length===24&&nk.options.scales.y.stacked
     &&nk.data.datasets[0].backgroundColor===nl.data.datasets[0].backgroundColor
     &&nk.data.datasets[0].data[8]===12&&nk.data.datasets[1].data[8]===1&&nl.data.datasets[0].data[8]===12;
 }));
 assert.equal(await p.locator('#dayNK .hour-product').count(),2);
 const pos=await p.locator('#hoursNK').evaluate(el=>{const c=Chart.getChart(el);return {x:c.scales.x.getPixelForValue(14),y:c.chartArea.bottom-4};});
 await p.locator('#hoursNK').click({position:pos});
 assert.deepEqual(await p.locator('.hour-selection select').evaluateAll(els=>els.map(el=>el.value)),['14','14']);
 assert.equal(await p.locator('#dayNK .hour-product').count(),1);assert.equal(await p.locator('#dayNL .hour-product').count(),0);
 await p.click('[data-day-metric="quantity"]');
 assert.equal(await p.evaluate(()=>Chart.getChart('hoursNK').data.datasets[0].data[8]),3);
 await p.selectOption('#dayPicker',String(monday.getUTCDate()-1));
 assert.equal(await p.locator('#dayNK .hour-unknown').count(),1);assert.equal(await p.locator('.day-pair canvas').count(),0);
 await p.selectOption('#dayPicker','0');assert.equal(await p.locator('.day-pair .empty:visible').count(),2);
 assert.deepEqual(await pieValues(),[[],[]]);await p.keyboard.press('Escape');
 const clickDay=async(line,index)=>{
   const canvas=p.locator('#compare'+line+'Chart');
   const position=await canvas.evaluate((el,i)=>{const chart=Chart.getChart(el);return {x:chart.scales.x.getPixelForValue(i),y:chart.chartArea.bottom-3};},index);
   await canvas.click({position});await p.waitForSelector('#dayBreakdown[open]');
 };
 await clickDay('NK',monday.getUTCDate()-1);assert.deepEqual(await pieValues(),[[800],[]]);assert(await p.locator('#dayNL .empty').isVisible());
 await p.selectOption('#dayPicker',String(monday.getUTCDate()-4));assert.deepEqual(await pieValues(),[[1400,100],[1200]]);
 await p.click('#dayBreakdown [data-close]');
 await clickDay('NL',monday.getUTCDate()-4);assert.deepEqual(await pieValues(),[[1400,100],[1200]]);await p.click('#dayBreakdown [data-close]');
 await p.evaluate(()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7)-7);
   const dateKey=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
   for(const [line,sen] of [['NK',35123],['NL',98765]])records.set('lineDropEvents/guide'+line,{...records.get('lineDropEvents/a'),dateKey,catalogId:'fixture'+line,quantity:1,unitCostSen:sen});notifyMasters();
 });
 // Friday's 15 and 12 yen beat the other weekdays, even when a different month is selected.
 await p.selectOption('#compareMonth',otherMonth);
 assert.deepEqual(await drawnTotals(),[[],[]]);
 assert.match(await p.locator('#compareNKGuides').innerText(),/先週ベスト/);assert.match(await p.locator('#compareNLGuides').innerText(),/先週ベスト/);
 assert.notEqual(await p.locator('#compareNKGuides').innerText(),await p.locator('#compareNLGuides').innerText());
 assert(await p.evaluate(()=>{const [nk,nl]=['NK','NL'].map(k=>Chart.getChart('compare'+k+'Chart'));return nk.scales.y.max===nl.scales.y.max&&nk.scales.y.max>=nk.options.scales.y.suggestedMax&&nk.options.scales.y.suggestedMax===15;}));
 await p.click('[data-compare-metric="quantity"]');assert.equal(await p.locator('#compareNKGuides').innerText(),'');assert.equal(await p.locator('#compareNLGuides').innerText(),'');
 await p.selectOption('#compareMonth',originalMonth);
 await p.setViewportSize({width:390,height:844});assert(await p.locator('#compareDialog').evaluate(d=>d.scrollWidth<=d.clientWidth));
 for(const line of ['NK','NL']){
   const phone=line==='NL';await p.setViewportSize(phone?{width:390,height:844}:{width:1440,height:900});
   await p.click('[data-zoom="compare'+line+'Chart"]');await p.waitForSelector('#chartZoom[open] #compare'+line+'Chart');
   assert.equal(await p.locator('#chartZoom .compare-charts canvas:visible').count(),2);
   const [left,right]=await Promise.all(['NK','NL'].map(key=>p.locator('#compare'+key+'Chart').boundingBox()));
   assert(phone?right.y>=left.y+left.height:right.x>=left.x+left.width&&Math.abs(right.y-left.y)<2);
   assert.equal(await p.locator('#chartZoom .zoom-trigger:visible').count(),0);
   await clickDay(line,monday.getUTCDate()-4);assert.deepEqual(await pieValues(),[[4,1],[4]]);
   const nk=await p.locator('#dayNK').boundingBox(),nl=await p.locator('#dayNL').boundingBox();
   assert(phone?nl.y>=nk.y+nk.height:nl.x>=nk.x+nk.width&&Math.abs(nl.y-nk.y)<2);
   assert(await linkedPhotos());
   await p.click('[data-day-mode="hour"]');assert.equal(await p.locator('.hour-plot canvas:visible').count(),2);
   await p.click('[data-day-mode="product"]');assert(await linkedPhotos());
   assert(await p.locator('#dayBreakdown').evaluate(d=>d.scrollWidth<=d.clientWidth));await p.click('#dayBreakdown [data-close]');
   assert((await p.locator('#chartZoomTitle').innerText()).includes(line));assert(await p.locator('#chartZoom').evaluate(d=>d.scrollWidth<=d.clientWidth));
   assert(await p.locator('#chartZoom #compareLegend').count());await p.click('#chartZoom [data-close]');
   await p.waitForSelector('#compareDialog[open] #compare'+line+'Chart');assert.equal(await p.locator('#compareDialog #compareLegend').count(),1);
   assert.equal(await p.locator('#compareDialog .compare-charts canvas:visible').count(),2);
 }
 await p.click('#compareDialog [data-close]');
 assert.deepEqual(errors,[]);console.log('PASS entry, reports, languages, best scores, NK/NL stacked comparison and mobile layouts');
 }finally{await b.close();}
})().catch(error=>{console.error(error);process.exit(1);});
