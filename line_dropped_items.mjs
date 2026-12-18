import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js';
import {getAuth,signInAnonymously,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js';
import {getFirestore,doc,collection,getDocs,onSnapshot,query,where,runTransaction,serverTimestamp,Timestamp} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
import {getStorage,ref,uploadBytes,getDownloadURL} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-storage.js';
import {serialKey,sharedMasterIndex,mergeProductMasters,dateKey,money as formatMoney,parsePrice,unitCost,validateProducts,buildEntries,cloneProducts} from './line_drop_core.mjs?v=touch-2';
import {t,locale,initLanguage} from './line_drop_i18n.mjs?v=hourly-1';
import {setupNotifications} from './line_scrap_notifications.mjs?v=push-1';
import {monthRange,monthlyReport,dayReport,reportCsv,priorBestScores,reportHeatScale,heatScale,comparisonDates} from './line_scrap_report.mjs?v=hourly-1';

const app=initializeApp({apiKey:'AIzaSyA0YUIpIDh4WB4p1ewiNB0XfwHve0ByljU',authDomain:'abnreport-fd733.firebaseapp.com',projectId:'abnreport-fd733',storageBucket:'abnreport-fd733.firebasestorage.app',appId:'1:349748947315:web:010cb671d2a95bcf1f7d06'});
const auth=getAuth(app),db=getFirestore(app),storage=getStorage(app);
const state={lines:[],line:null,catalog:null,catalogReady:false,ready:false,photos:new Map(),costs:new Map(),photosReady:false,costsReady:false,masterDraft:null,events:[],eventsReady:false,quantities:{},pending:null,busy:false,view:'entry',kind:'all',edit:null,editRevision:0,file:null,previewUrl:'',components:[],stopCatalog:null,stopEvents:null,selectionToken:0};
const $=id=>document.getElementById(id);
const money=sen=>formatMoney(sen,locale());
const count=value=>t('{count}個',{count:value});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=value=>{try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}};
const icons=()=>window.lucide?.createIcons();
const products=()=>mergeProductMasters(state.catalog?.products||[],state.photos,state.costs);
const refreshReady=()=>state.ready=state.catalogReady&&state.photosReady&&state.costsReady;
const lineLabel=line=>line?`${line.department} / ${line.name}`:t('ライン未選択');
const sumQuantity=rows=>rows.reduce((sum,row)=>sum+row.quantity,0);
const sumCost=rows=>rows.reduce((sum,row)=>sum+row.quantity*row.unitCostSen,0);
const draftKey=()=>`miyama.line-scrap.draft.${state.line.id}`;
let toastTimer;
const shortcuts={dept:'',unsubscribe:null,ready:false,saved:null,editRevision:0};
const departmentLines=()=>state.lines.filter(line=>line.department===$('department').value);
const shortcutRef=dept=>doc(db,'lineScrapButtonSettings','dept-'+encodeURIComponent(dept));
function watchShortcuts(){
  const dept=$('department').value;if(shortcuts.dept===dept)return;
  shortcuts.unsubscribe?.();Object.assign(shortcuts,{dept,unsubscribe:null,ready:false,saved:null});
  renderShortcuts();if(!dept)return;
  shortcuts.unsubscribe=onSnapshot(shortcutRef(dept),snap=>{
    if(shortcuts.dept!==dept)return;
    shortcuts.saved=snap.exists()?snap.data():null;shortcuts.ready=true;renderShortcuts();
  },()=>{if(shortcuts.dept===dept){shortcuts.ready=false;renderShortcuts();toast('ラインボタン設定を読み込めません',true);}});
}
function renderShortcuts(){
  const allowed=shortcuts.saved?.lineIds,rows=shortcuts.ready?departmentLines().filter(line=>!allowed||allowed.includes(line.id)):[];
  $('lineButtons').hidden=!rows.length;
  $('lineButtons').innerHTML=rows.map(line=>`<button type="button" data-switch-line="${line.id}" aria-pressed="${line.id===state.line?.id}" ${state.busy?'disabled':''}>${esc(line.name)}</button>`).join('');
  $('configureLines').disabled=state.busy||!shortcuts.ready||!departmentLines().length;
}
function openShortcutSettings(){
  if(!shortcuts.ready||state.busy)return;
  shortcuts.editRevision=shortcuts.saved?.revision||0;
  $('lineButtonDept').textContent=shortcuts.dept;$('lineButtonError').textContent='';
  $('lineButtonChoices').innerHTML=departmentLines().map(line=>`<label><input type="checkbox" value="${line.id}" ${!shortcuts.saved||shortcuts.saved.lineIds.includes(line.id)?'checked':''}>${esc(line.name)}</label>`).join('');
  $('lineButtonDialog').showModal();
}
async function saveShortcuts(event){
  event.preventDefault();if(!shortcuts.ready||state.busy)return;
  const department=shortcuts.dept,ref=shortcutRef(department),revision=shortcuts.editRevision,lineIds=[...$('lineButtonChoices').querySelectorAll(':checked')].map(el=>el.value);
  setBusy(true);$('lineButtonFields').disabled=true;$('saveLineButtons').disabled=true;$('lineButtonError').textContent='';
  try{await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);if((snap.exists()?snap.data().revision:0)!==revision)throw Error('別の端末でマスターが更新されました。一度閉じて最新の内容を確認してください');
    tx.set(ref,{department,lineIds,revision:revision+1,updatedBy:auth.currentUser.uid,updatedAt:serverTimestamp()});
  });$('lineButtonDialog').close();toast('ラインボタン設定を保存しました');}
  catch(error){$('lineButtonError').textContent=report(error);}
  finally{setBusy(false);$('lineButtonFields').disabled=false;$('saveLineButtons').disabled=false;}
}
let monthlyChart=null,reportMetric='cost',currentReport=null;
function toast(message,error=false,values={}){state.toast={message,values};$('toast').textContent=t(message,values);$('toast').className=`toast${error?' error':''}`;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000);}
function banner(message=''){$('errorBanner').hidden=!message;$('errorBanner').textContent=message;}
function report(error){console.error(error);return t(error.code==='permission-denied'?'アクセス権を確認できません。管理者へ連絡してください。':error.message||'通信状況を確認して再度お試しください');}
async function hash(value){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');}
function persistDraft(){if(!state.line)return;localStorage.setItem(draftKey(),JSON.stringify({quantities:state.quantities,pending:state.pending}));}
function restoreDraft(){
  state.quantities={};state.pending=null;
  try{const raw=JSON.parse(localStorage.getItem(draftKey())||'{}');if(raw.quantities&&typeof raw.quantities==='object')for(const [id,qty] of Object.entries(raw.quantities)){if(Number.isInteger(qty)&&qty>0&&qty<=9999)state.quantities[id]=qty;}if(raw.pending?.id&&raw.pending.catalogId===state.line.id&&Array.isArray(raw.pending.entries))state.pending=raw.pending;}
  catch{toast('一時保存データを読み込めませんでした',true);}
}
function setBusy(busy){state.busy=busy;document.querySelectorAll('#department,#line,#language,.tab,#newProduct,#copyMaster,#clearDraft').forEach(el=>el.disabled=busy);$('newProduct').disabled=busy||!state.ready;$('copyMaster').disabled=busy||!state.ready||!products().length;$('productFields').disabled=busy;$('saveProduct').disabled=busy||state.photoLoading;$('confirmCopy').disabled=busy;renderShortcuts();renderGrid();updateSelection();}
function showView(view){if(state.busy)return;state.view=view;$('kindFilters').hidden=view!=='entry';document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el.id===`view-${view}`));document.querySelectorAll('.tab').forEach(el=>el.classList.toggle('active',el.dataset.view===view));if(view==='history')renderHistory();if(view==='master')renderMaster();}
function renderLineOptions(preferred){
  watchShortcuts();
  const candidates=state.lines.filter(line=>line.department===$('department').value);
  $('line').innerHTML=`<option value="">${t('ラインを選択')}</option>`+candidates.map(line=>`<option value="${esc(line.id)}">${esc(line.name)}</option>`).join('');$('line').disabled=!candidates.length;
  if(candidates.some(line=>line.id===preferred))$('line').value=preferred;
}
function selectLine(){
  const scrollBefore=lineSelectorAboveViewport?window.scrollY:0;
  const grid=$('productGrid');
  if(state.view==='entry'&&lineSelectorAboveViewport)grid.style.minHeight=grid.offsetHeight+'px';
  state.stopCatalog?.();state.stopEvents?.();state.selectionToken++;
  state.line=state.lines.find(line=>line.id===$('line').value)||null;state.catalogReady=false;state.ready=false;state.catalog=null;state.events=[];state.eventsReady=false;state.quantities={};state.pending=null;
  banner();if(!state.line){grid.style.minHeight='';renderAll();return;}
  restoreDraft();localStorage.setItem('miyama.line-drop.line',state.line.id);
  const url=new URL(location.href);url.searchParams.set('line',state.line.id);history.replaceState(null,'',url);
  const token=state.selectionToken;
  state.stopCatalog=onSnapshot(doc(db,'lineDropCatalogs',state.line.id),snap=>{
    if(token!==state.selectionToken)return;
    grid.style.minHeight='';
    try{const data=snap.exists()?snap.data():null;if(data)validateProducts(data.products);state.catalog=data;state.catalogReady=true;refreshReady();if(state.ready)banner();renderAll();}
    catch(error){state.catalogReady=false;refreshReady();banner(t('マスターに不整合があります。{detail}',{detail:report(error)}));renderAll();}
    if(scrollBefore&&window.scrollY<scrollBefore)window.scrollTo(0,Math.min(scrollBefore,$('controlDock').offsetTop));
  },error=>{if(token!==state.selectionToken)return;grid.style.minHeight='';state.catalogReady=false;refreshReady();banner(report(error));renderAll();});
  state.stopEvents=onSnapshot(query(collection(db,'lineDropEvents'),where('catalogId','==',state.line.id)),snap=>{
    if(token!==state.selectionToken)return;
    state.events=snap.docs.map(item=>({id:item.id,...item.data()})).filter(item=>item.recordType==='scrap');state.eventsReady=true;renderMonthOptions();renderToday();renderHistory();
  },error=>{state.eventsReady=false;banner(t('実績を読み込めません。{detail}',{detail:report(error)}));renderToday();renderHistory();});
  renderAll();
}
let lineSelectorAboveViewport=false;
function renderPinnedLine(){
  $('pinnedLineName').textContent=state.line?lineLabel(state.line):'';
  $('pinnedLine').hidden=!state.line||!lineSelectorAboveViewport;
}
function renderAll(){
  renderPinnedLine();
  renderShortcuts();
  $('lineCaption').textContent=lineLabel(state.line);$('masterCaption').textContent=lineLabel(state.line);
  $('newProduct').disabled=!state.ready||state.busy;$('copyMaster').disabled=!state.ready||!products().length||state.busy;
  renderGrid();renderMaster();renderHistory();renderToday();updateSelection();icons();
}
function renderGrid(){
  const search=$('entrySearch').value.trim().toLocaleLowerCase('ja');
  const rows=products().filter(p=>p.active&&(state.kind==='all'||p.kind===state.kind)&&`${p.serialNo} ${p.name}`.toLocaleLowerCase('ja').includes(search));
  $('catalogEmpty').hidden=!state.ready||products().some(p=>p.active);
  if(!state.line){$('productGrid').innerHTML=`<p class="empty">${t('部署と生産ラインを選択してください')}</p>`;return;}
  if(!state.ready){$('productGrid').innerHTML=`<p class="empty">${t('マスターを読み込み中...')}</p>`;return;}
  $('productGrid').innerHTML=rows.map(p=>{const qty=state.quantities[p.id]||0;return `<article class="product-card${qty?' selected':''}" data-card="${p.id}">
    <button type="button" class="product-tap" data-tap="${p.id}" aria-label="${esc(t('{serial}を1個追加',{serial:p.serialNo+' '+p.name}))}" ${state.pending||state.busy?'disabled':''}>
      <span class="product-heading"><strong title="${esc(p.serialNo)}">${esc(p.serialNo)}</strong><span class="kind-label ${p.kind}">${p.kind==='assy'?'Assy':t('単品')}</span></span>
      <span class="product-name" title="${esc(p.name)}">${esc(p.name)||'\u00a0'}</span>
      <span class="product-media"><img src="${esc(safeUrl(p.photo.url))}" alt="${esc(p.name||p.serialNo)}" loading="lazy"><span class="tap-mark"><i data-lucide="${qty?'check':'plus'}"></i></span><span class="count-badge" ${qty?'':'hidden'}>${qty}<small>${t('個')}</small></span></span>
      <span class="price-line"><span>${t('単価')}</span><strong>${money(unitCost(p,products()))}</strong></span>
    </button>
    <div class="quantity-controls"><button type="button" data-adjust="${p.id}" data-delta="-1" title="${t('1個減らす')}" aria-label="${esc(t('{serial}を1個減らす',{serial:p.serialNo}))}" ${!qty||state.pending||state.busy?'disabled':''}><i data-lucide="minus"></i></button><input type="number" min="0" max="9999" step="1" inputmode="numeric" data-quantity="${p.id}" value="${qty}" aria-label="${esc(t('{serial}の個数',{serial:p.serialNo}))}" ${state.pending||state.busy?'disabled':''}><button type="button" data-adjust="${p.id}" data-delta="1" title="${t('1個増やす')}" aria-label="${esc(t('{serial}を1個増やす',{serial:p.serialNo}))}" ${qty>=9999||state.pending||state.busy?'disabled':''}><i data-lucide="plus"></i></button></div></article>`;}).join('')||($('catalogEmpty').hidden?`<p class="empty">${t('該当する製品がありません')}</p>`:'');icons();
}
function changeQuantity(id,qty){
  if(state.pending||state.busy||!state.ready)return;
  if(!Number.isInteger(qty)||qty<0||qty>9999){toast('数量は0～9999で入力してください',true);renderGrid();return;}
  if(qty)state.quantities[id]=qty;else delete state.quantities[id];
  try{persistDraft();}catch{toast('一時保存ができません。画面を閉じずに登録してください',true);}
  renderGrid();updateSelection();
}
function updateSelection(){
  const entries=Object.entries(state.quantities).filter(([,qty])=>qty>0);
  let cost=0;
  $('selectedList').innerHTML=entries.map(([id,qty])=>{const p=products().find(item=>item.id===id);if(p)cost+=unitCost(p,products())*qty;return `<div class="selected-row">${p?`<img src="${esc(safeUrl(p.photo.url))}" alt="">`:'<span></span>'}<div><strong>${esc(p?.serialNo||t('未登録の製品'))}</strong><small>${esc(p?.name||'')}</small></div><div class="selected-amount"><strong>${qty}<small>${t('個')}</small></strong><small>${p?money(unitCost(p,products())*qty):t('要確認')}</small></div></div>`;}).join('')||`<div class="selection-empty"><i data-lucide="package"></i><span>${t('未選択')}</span></div>`;
  $('draftTotal').textContent=count(entries.reduce((sum,[,qty])=>sum+qty,0));$('draftCost').textContent=money(cost);
  $('pendingNotice').hidden=!state.pending;$('submit').disabled=state.busy||!state.ready||(!entries.length&&!state.pending);
  $('submit').innerHTML=`<i data-lucide="${state.pending?'refresh-cw':'check'}"></i><span>${t(state.busy?'処理中...':state.pending?'送信を再試行':'登録する')}</span>`;
  $('clearDraft').disabled=state.busy||!!state.pending||!entries.length;icons();
}
async function submit(){
  if(state.busy||!state.ready)return;
  setBusy(true);
  try{
    if(!state.pending){const entries=buildEntries(products(),state.quantities);if(!entries.length){setBusy(false);return;}
      const revision=state.catalog.revision,costSnapshot=new Map(state.costs),serials=new Set(entries.flatMap(entry=>entry.kind==='part'?[entry.serialNo]:entry.components.map(component=>component.serialNo))),costVersions=[];
      for(const serial of serials){const cost=costSnapshot.get(serial);costVersions.push({id:cost?.id||await hash(serial),revision:cost?.revision||0});}
      state.pending={id:crypto.randomUUID(),catalogId:state.line.id,department:state.line.department,lineName:state.line.name,revision,occurredAt:new Date().toISOString(),entries,costVersions};persistDraft();}
  }catch(error){state.pending=null;setBusy(false);toast(report(error),true);return;}
  const pending=state.pending;setBusy(true);renderGrid();
  try{
    await runTransaction(db,async tx=>{
      const receiptRef=doc(db,'lineDropSubmissions',pending.id),receipt=await tx.get(receiptRef);
      if(receipt.exists())return;
      const catalog=await tx.get(doc(db,'lineDropCatalogs',pending.catalogId));
      if(!catalog.exists()||catalog.data().revision!==pending.revision){const error=Error('マスターが変更されました。数量を確認してもう一度登録してください');error.code='catalog-changed';throw error;}
      for(const version of pending.costVersions||[]){const cost=await tx.get(doc(db,'droppedProductCosts',version.id));if((cost.exists()?cost.data().revision:0)!==version.revision){const error=Error('共通原価が変更されました。金額を確認してもう一度登録してください');error.code='catalog-changed';throw error;}}
      const occurred=new Date(pending.occurredAt);
      for(const entry of pending.entries){tx.set(doc(db,'lineDropEvents',pending.id+'_'+entry.productId),{...entry,submissionId:pending.id,catalogId:pending.catalogId,department:pending.department,lineName:pending.lineName,occurredAt:Timestamp.fromDate(occurred),dateKey:dateKey(occurred),createdAt:serverTimestamp(),createdBy:auth.currentUser.uid,recordType:'scrap',schemaVersion:2});}
      tx.set(receiptRef,{catalogId:pending.catalogId,recordCount:pending.entries.length,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
    });
    state.quantities={};state.pending=null;try{persistDraft();}catch{localStorage.removeItem(draftKey());}
    toast('{count}個を登録しました',false,{count:sumQuantity(pending.entries)});
  }catch(error){if(error.code==='catalog-changed'){state.pending=null;persistDraft();}toast(report(error),true);}
  finally{setBusy(false);renderGrid();updateSelection();}
}
function renderToday(){const rows=state.events.filter(row=>row.dateKey===dateKey());$('todayCount').innerHTML=state.eventsReady?`${sumQuantity(rows)}<span>${t('個')}</span>`:'--';$('todayCost').textContent=state.eventsReady?money(sumCost(rows)):'--';}
function renderHistory(){
  $('openCompare').hidden=!(state.line?.department==='5G'&&['NK','NL'].includes(state.line.name));
  const scores=state.eventsReady?priorBestScores(state.events):null;
  $('monthlyGuides').replaceChildren();
  $('heatKey').replaceChildren();
  for(const [prefix,period] of [['priorWeek',scores?.week],['priorMonth',scores?.month]]){
    $(prefix+'Cost').textContent=period?(period.bestSen===null?t('該当なし'):money(period.bestSen)):'--';
    $(prefix+'Period').textContent=period?.dates.join(', ')||'';
  }
  let range;
  try{range=monthRange($('reportMonth').value);}catch{currentReport=null;$('historyList').innerHTML=`<p class="empty">${t('対象月を選択してください')}</p>`;$('historyRanking').innerHTML='';$('monthlyTable').innerHTML='';monthlyChart?.destroy();monthlyChart=null;['historyQuantity','historyCost','historyRecords'].forEach(id=>$(id).textContent='--');$('exportReport').disabled=true;$('printReport').disabled=true;return;}
  const {from,to}=range;
  renderMonthlyReport(scores);
  const rows=state.events.filter(row=>(!from||row.dateKey>=from)&&(!to||row.dateKey<=to)).sort((a,b)=>(b.occurredAt?.seconds||0)-(a.occurredAt?.seconds||0));
  $('historyQuantity').textContent=state.eventsReady?count(sumQuantity(rows)):'--';$('historyCost').textContent=state.eventsReady?money(sumCost(rows)):'--';$('historyRecords').textContent=state.eventsReady?t('{count}件',{count:rows.length}):'--';
  const grouped=new Map();for(const row of rows){const total=grouped.get(row.serialNo)||{...row,quantity:0,cost:0};total.quantity+=row.quantity;total.cost+=row.quantity*row.unitCostSen;grouped.set(row.serialNo,total);}
  $('historyRanking').innerHTML=[...grouped.values()].sort((a,b)=>b.cost-a.cost).map(row=>`<article class="rank-item"><img src="${esc(safeUrl(row.photo?.url))}" alt="${esc(row.productName||row.serialNo)}" loading="lazy"><div><strong>${esc(row.serialNo)}</strong><p>${count(row.quantity)}</p><p>${money(row.cost)}</p></div></article>`).join('');
  $('historyList').innerHTML=rows.map(row=>`<div class="history-row"><span>${esc(row.occurredAt?.toDate?.().toLocaleString(locale(),{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})||row.dateKey)}</span><div><strong>${esc(row.serialNo)}</strong><p class="muted">${esc(row.productName)}${row.kind==='assy'?' / Assy':''}</p></div><span>${count(row.quantity)}</span><span>${money(row.quantity*row.unitCostSen)}</span></div>`).join('')||`<p class="empty">${t(!state.line?'ラインを選択してください':!state.eventsReady?'実績を読み込み中...':'この期間の登録はありません')}</p>`;
}
function renderMonthlyReport(scores){
  $('reportCaption').textContent=`${lineLabel(state.line)} / ${$('reportMonth').value}`;
  $('exportReport').disabled=!state.eventsReady;$('printReport').disabled=!state.eventsReady;
  monthlyChart?.destroy();monthlyChart=null;currentReport=null;
  if(!state.eventsReady){$('monthlyTable').innerHTML=`<p class="empty">${t(state.line?'実績を読み込み中...':'ラインを選択してください')}</p>`;return;}
  try{currentReport=monthlyReport(state.events,$('reportMonth').value,products());}catch(error){$('monthlyTable').textContent=report(error);$('exportReport').disabled=true;$('printReport').disabled=true;return;}
  const data=currentReport,cost=reportMetric==='cost',number=value=>new Intl.NumberFormat(locale(),{maximumFractionDigits:2}).format(value),value=sen=>number(cost?sen/100:sen);
  const days=Array.from({length:data.days},(_,index)=>{const date=new Date(data.year,data.month-1,index+1);return {number:index+1,weekend:date.getDay()===0||date.getDay()===6,weekday:date.toLocaleDateString(locale(),{weekday:'short'})};});
  $('trendUnit').textContent=t(cost?'金額（円）':'個数');
  $('reportMeasure').textContent=t(cost?'金額（円）':'個数')+' / '+t('登録時の単価');
  const daily=cost?data.dailyCost:data.dailyQuantity;
  const heat=reportHeatScale(data,cost);
  renderHeatKey('heatKey',heat,cost?money:count);
  $('monthlyTable').innerHTML=`<table><thead><tr><th class="product-column">${t('整理No・品名')}</th><th>${t('種類')}</th><th>${t('単価（円／個）')}</th>${days.map(day=>`<th class="${day.weekend?'weekend':''}">${day.number}<small>${esc(day.weekday)}</small></th>`).join('')}<th class="total-column">${t('合計')}</th></tr></thead><tbody>${data.rows.map(row=>`<tr><th class="product-column"><span class="report-product">${row.photo?.url?`<img src="${esc(safeUrl(row.photo.url))}" alt="" loading="lazy">`:''}<span><strong>${esc(row.serialNo)}</strong><small>${esc(row.name)}</small></span></span></th><td>${row.kind==='assy'?'Assy':t('単品')}</td><td>${number(row.unitCostSen/100)}</td>${(cost?row.dailyCost:row.dailyQuantity).map((n,index)=>`<td class="${days[index].weekend?'weekend':''}${n?' nonzero':''}"${n?` data-heat="${heat.level(n)}"`:''}>${n?value(n):'<span class="zero">-</span>'}</td>`).join('')}<td class="total-column">${value(cost?row.costSen:row.quantity)}</td></tr>`).join('')}</tbody><tfoot><tr><th class="product-column">${t('合計')}</th><td></td><td></td>${daily.map(n=>`<td>${value(n)}</td>`).join('')}<td class="total-column">${value(cost?data.costSen:data.quantity)}</td></tr></tfoot></table>`;
  const series=productSeries(data,cost);
  const guides=cost?bestGuides(scores):[];
  renderGuideKey('monthlyGuides',guides);
  monthlyChart=stackChart('monthlyChart',data.days,series,[...series.keys()],cost,undefined,guides);
}
function renderHeatKey(id,heat,format){
  if(!heat.max){$(id).replaceChildren();return;}
  const single=heat.min===heat.max,levels=single?[0]:[0,1,2,3,4];
  const swatches='<span class="heat-swatches" aria-hidden="true">'+levels.map(n=>`<i data-heat="${n}"></i>`).join('')+'</span>';
  $(id).innerHTML=single?swatches+esc(format(heat.min)):`<span>${esc(t('少ない'))} · ${esc(format(heat.min))}</span>${swatches}<span>${esc(t('多い'))} · ${esc(format(heat.max))}</span>`;
}
function productSeries(report,cost){
  const groups=new Map();
  for(const r of report.rows){
    if(!r.quantity)continue;
    if(!groups.has(r.serialNo))groups.set(r.serialNo,{name:r.name,values:Array(report.days).fill(0),total:0});
    const g=groups.get(r.serialNo);
    (cost?r.dailyCost:r.dailyQuantity).forEach((v,i)=>g.values[i]+=v);
    g.total+=cost?r.costSen:r.quantity;
  }
  return groups;
}
const chartColors=['#247b74','#c9702c','#4278b5','#945785','#638341','#ac4c54','#638fa1','#ab822c','#4b5995','#7e6757','#34946e','#855ba6','#395b67','#c26189','#718136','#947948'];
const chartColor=i=>chartColors[i]||`hsl(${i*137.5%360} 60% 39%)`;
// Keep frequently compared parts visually distinct even when a month has fewer products.
const comparisonPalette=new Map(['7641','6342','5796','6367','7642','6341','6340','7640','7068','6322','6339','7074','7067','6338','5874','7643','6343','7639','7069'].map((key,i)=>[key,chartColor(i)]));
function productColor(key){
  if(comparisonPalette.has(key))return comparisonPalette.get(key);
  let hash=2166136261;for(const c of key)hash=Math.imul(hash^c.codePointAt(0),16777619)>>>0;
  return `hsl(${hash%360} ${50+(hash>>>9)%20}% ${34+(hash>>>16)%16}%)`;
}
function bestGuides(scores){
  return [['week','先週ベスト','#174aa5'],['month','先月ベスト','#a02449']].flatMap(([period,label,color])=>{
    const score=scores?.[period];return score?.bestSen!=null?[{label,color,dashed:period==='month',sen:score.bestSen,dates:score.dates}]:[];
  });
}
function renderGuideKey(id,guides){
  $(id).innerHTML=guides.map(g=>`<span title="${esc(g.dates.join(', '))}"><i aria-hidden="true" class="${g.dashed?'dashed':''}" style="color:${g.color}"></i>${esc(t(g.label))} ${esc(money(g.sen))}</span>`).join('');
}
let zoomSession=null;
function openChartZoom(id){
  const dialog=$('chartZoom'),canvas=$(id),chart=window.Chart?.getChart(canvas);
  if(!chart||dialog.open||zoomSession)return;
  const comparing=id!=='monthlyChart',name=comparing?t('NK・NL比較'):lineLabel(state.line);
  const frame=canvas.parentElement,guide=$(id.replace('Chart','Guides'));
  const nodes=comparing?[canvas.closest('.compare-charts'),$('compareLegend')]:[frame,guide];
  const canvases=comparing?[...nodes[0].querySelectorAll('canvas')]:[canvas];
  // Keep the live pair and shared legend together when moving between dialogs.
  const slots=nodes.map(node=>{const slot=document.createElement('div');slot.style.height=node.offsetHeight+'px';node.before(slot);return slot;});
  zoomSession={id,nodes,slots,canvases};$('chartZoomTitle').textContent=name+' / '+t('日別推移');
  $('chartZoomDetail').textContent=$(comparing?'compareMonth':'reportMonth').selectedOptions[0].textContent+' · '+t((comparing?comparison.metric:reportMetric)==='cost'?'金額（円）':'個数');
  dialog.showModal();$('chartZoomBody').append(...nodes);
  canvases.forEach(c=>window.Chart.getChart(c)?.resize());
}
function restoreZoomChart(){
  if(!zoomSession)return;
  const {id,nodes,slots,canvases}=zoomSession;zoomSession=null;
  nodes.forEach((node,i)=>slots[i].replaceWith(node));
  canvases.forEach(c=>window.Chart?.getChart(c)?.resize());
  document.querySelector(`[data-zoom="${id}"]`).focus({preventScroll:true});
}
function comparisonDatePlugin(markers,hitAreas){
  return {id:'comparisonDates',beforeDraw({ctx,chartArea:a,scales:{x}}){
    hitAreas.length=0;
    if(!a.width||!markers.length)return;
    ctx.save();ctx.font=`700 ${a.width>=500?16:14}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    const step=x.getPixelForValue(1)-x.getPixelForValue(0);
    const badges=markers.map(m=>{
      const center=x.getPixelForValue(m.i),w=ctx.measureText(m.label).width+12;
      return {...m,center,w,left:Math.max(a.left,Math.min(a.right-w,center-w/2))};
    });
    if(badges.length===2&&badges[0].left+badges[0].w+4>badges[1].left){
      const [p,n]=badges,width=p.w+4+n.w;
      p.left=Math.max(a.left,Math.min(a.right-width,(p.center+n.center-width)/2));
      n.left=p.left+p.w+4;
    }
    for(const b of badges){
      hitAreas.push({i:b.i,left:b.left,w:b.w,y:1,h:22});
      ctx.fillStyle=b.fill;ctx.fillRect(b.center-step/2,a.top,step,a.height);
      ctx.fillStyle=b.ink;ctx.fillRect(b.center-step/2,a.top,step,3);
      ctx.beginPath();ctx.moveTo(b.left+b.w/2,23);ctx.lineTo(b.center,31);ctx.lineTo(b.center,a.top);ctx.strokeStyle=b.ink;ctx.lineWidth=1.5;ctx.stroke();
      ctx.fillRect(b.left,1,b.w,22);ctx.fillStyle='#fff';ctx.fillText(b.label,b.left+b.w/2,12);
    }
    ctx.restore();
  }};
}
function dailyTotalsPlugin(report,cost,labelFloor,calendar,hitAreas){
  const number=new Intl.NumberFormat(locale(),{maximumFractionDigits:2});
  const labels=report.dailyQuantity.flatMap((q,i)=>{
    if(!q||(cost&&calendar.days[i].marker!=='前日'))return [];
    const value=cost?report.dailyCost[i]/100:q;
    return [{i,value,text:cost?t('{amount}円',{amount:number.format(value)}):count(number.format(q))}];
  });
  return {id:'dailyStackTotals',afterDatasetsDraw(chart){
    const {ctx,chartArea:a,scales}=chart;if(!a.width||!a.height)return;
    const size=chart.width<450?16:chart.canvas.closest('#chartZoom')?24:20;
    ctx.save();ctx.font=`700 ${size}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    const boxes=[],h=size+4;
    for(const item of labels){
      const x=scales.x.getPixelForValue(item.i),top=scales.y.getPixelForValue(item.value);
      const w=ctx.measureText(item.text).width+6,left=Math.max(a.left,Math.min(x-w/2,a.right-w));
      const near=Math.max(labelFloor,top-h-3),neighbors=boxes.filter(b=>left<b.left+b.w+2&&left+w+2>b.left);
      // Prefer a position just above the bar. Use the nearest free vertical slot for dense days.
      const slots=[near,labelFloor,...neighbors.flatMap(b=>[b.y-h-2,b.y+h+2])].filter(y=>y>=labelFloor&&y+h<=a.bottom&&neighbors.every(b=>y+h+1<=b.y||y>=b.y+h+1));
      slots.sort((a,b)=>Math.abs(a-near)-Math.abs(b-near));
      boxes.push({x,top,left,y:slots[0]??near,w,text:item.text,i:item.i,h});
    }
    for(const b of boxes){
      if(Math.abs(b.y+h+3-b.top)<4)continue;
      ctx.beginPath();ctx.strokeStyle='#59666a';ctx.lineWidth=1;ctx.moveTo(b.x,b.top);ctx.lineTo(b.x,b.y+h/2);ctx.stroke();
    }
    for(const b of boxes){
      ctx.fillStyle='rgba(255,255,255,0.94)';ctx.fillRect(b.left,b.y,b.w,h);
      hitAreas.push(b);
      ctx.fillStyle='#172a30';ctx.fillText(b.text,b.left+b.w/2,b.y+h/2);
    }
    ctx.restore();
  }};
}
function stackChart(id,days,series,keys,cost,maximum,guides=[],dailyReport=null,calendar=null){
  if(!window.Chart)return null;
  const comparing=id!=='monthlyChart';
  const labels=calendar?calendar.days.map(d=>[d.date,d.weekday]):Array.from({length:days},(_,i)=>i+1);
  const markers=calendar?calendar.days.flatMap((d,i)=>d.marker?[{i,label:t(d.marker)+' '+d.date+' ('+d.weekday+')',ink:d.marker==='本日'?'#125ba0':'#88500e',fill:d.marker==='本日'?'#e2f1ff':'#fff0d7'}]:[]):[];
  if(comparing)$(id).setAttribute('aria-label',[id==='compareNKChart'?'NK':'NL',t('日別推移'),...markers.map(m=>m.label)].join(' / '));
  const datasets=keys.flatMap((key,i)=>{const g=series.get(key);return g?[{productKey:key,label:key+' '+g.name,data:g.values.map(v=>cost?v/100:v),backgroundColor:comparing?productColor(key):chartColor(i),maxBarThickness:28}]:[];});
  const tooltip=comparing?{mode:'index',intersect:false,filter:item=>item.parsed.y!==0,callbacks:{
    title:items=>{const d=calendar.days[items[0]?.dataIndex];return d?[(d.marker?t(d.marker)+' ':'')+d.date+' ('+d.weekday+')']:[];},
    label:item=>item.dataset.label+': '+(cost?money(Math.round(item.parsed.y*100)):count(item.parsed.y)),
    footer:items=>{const total=items.reduce((n,i)=>n+(cost?Math.round(i.parsed.y*100):i.parsed.y),0);return t('合計')+': '+(cost?money(total):count(total));}
  }}:{};
  // Draw outside the datasets so guides never enter stacks, totals or product tooltips.
  const guidePlugin={id:'bestCostGuides',afterDatasetsDraw({ctx,chartArea,scales}){
    ctx.save();
    for(const g of guides){
      const y=scales.y.getPixelForValue(g.sen/100);
      ctx.beginPath();ctx.strokeStyle=g.color;ctx.lineWidth=2;ctx.setLineDash(g.dashed?[7,5]:[]);
      ctx.moveTo(chartArea.left,y);ctx.lineTo(chartArea.right,y);ctx.stroke();
    }
    ctx.restore();
  }};
  if(guides.length)maximum=Math.max(maximum||0,...guides.map(g=>g.sen/100));
  const plugins=guides.length?[guidePlugin]:[];
  if(dailyReport){
    const hitAreas=[];
    plugins.push(comparisonDatePlugin(markers,hitAreas),dailyTotalsPlugin(dailyReport,cost,markers.length?32:2,calendar,hitAreas));
    // Chart.js onClick excludes the tick labels and date badges outside the plot.
    plugins.push({id:'scrapDayClick',afterEvent(chart,{event,replay}){
      if(replay||event.type!=='click')return;
      const {x,y}=event,a=chart.chartArea;
      const hit=hitAreas.find(b=>x>=b.left&&x<=b.left+b.w&&y>=b.y&&y<=b.y+b.h);
      if(!hit&&(x<a.left||x>a.right||y<a.top||y>chart.scales.x.bottom))return;
      const index=hit?.i??chart.scales.x.getValueForPixel(x);
      if(calendar.days[index])openDayBreakdown(index);
    }});
  }
  return new window.Chart($(id),{type:'bar',plugins,data:{labels,datasets},options:{
    layout:{padding:{top:markers.length?67:dailyReport?35:0}},
    responsive:true,maintainAspectRatio:false,animation:false,locale:locale(),onClick:comparing?null:()=>openChartZoom(id),plugins:{tooltip,legend:{display:!comparing,labels:{boxWidth:9,font:{size:10}}}},
    scales:{x:{stacked:true,grid:{display:false},ticks:comparing?{maxTicksLimit:12,maxRotation:0,autoSkipPadding:6,color:'#324249',font:{size:13,weight:'600'}}:{}},y:{stacked:true,beginAtZero:true,suggestedMax:maximum,ticks:cost?{}:{precision:0},title:{display:comparing,text:t(cost?'金額（円）':'個数')}}}}});
}
const comparison={stop:null,rows:null,metric:reportMetric,charts:[],ids:null,focus:null,dayTimer:0,refreshAt:0};
const dayCharts=[];
const dayView={mode:'product',metric:'cost',hour:null};
const dayResize=new ResizeObserver(()=>dayCharts.filter(chart=>chart.config.type==='pie').forEach(drawDayLinks));
function clearDayCharts(){
  dayResize.disconnect();
  for(const chart of dayCharts)chart.destroy();
  dayCharts.length=0;
}
function openDayBreakdown(index){
  const dialog=$('dayBreakdown');
  if(!comparison.rows||dialog.open)return;
  dayView.mode='product';dayView.metric=comparison.metric;dayView.hour=null;
  $('dayPicker').value=String(index);
  dialog.showModal();dialog.scrollTop=0;renderDayBreakdown();
}
function renderDayBreakdown(){
  const dialog=$('dayBreakdown');
  if(!dialog.open||!comparison.rows)return;
  clearDayCharts();
  const idx=Number($('dayPicker').value);
  const day=$('compareMonth').value+'-'+String(idx+1).padStart(2,'0');
  const cost=dayView.metric==='cost',field=cost?'hourlyCost':'hourlyQuantity';
  for(const b of $('dayModes').children)b.setAttribute('aria-pressed',String(b.dataset.dayMode===dayView.mode));
  for(const b of $('dayMetrics').children)b.setAttribute('aria-pressed',String(b.dataset.dayMetric===dayView.metric));
  const reports=comparison.ids.map(id=>dayReport(comparison.rows,id,day));
  const maximum=Math.max(1,...reports.flatMap(r=>r[field]));
  const combined=reports[0][field].map((n,h)=>n+reports[1][field][h]);
  const selected=dayView.hour??combined.indexOf(Math.max(...combined));
  ['NK','NL'].forEach((line,i)=>{
    const report=reports[i];
    for(const item of report.products){
      const master=state.photos.get(item.key);
      item.name||=master?.productName||'';
      item.url=safeUrl(master?.photo?.url)||safeUrl(item.photo);
    }
    renderDayLine(line,report,cost,maximum,selected);
  });
}
function renderDayLine(line,report,cost,maximum,selected){
  const panel=$('day'+line),{products:rows,quantity:qty,sen}=report;
  const value=r=>cost?r.sen:r.quantity,total=cost?sen:qty;
  const percent=n=>total?new Intl.NumberFormat(locale(),{style:'percent',maximumFractionDigits:1}).format(n/total):'';
  panel.innerHTML=`<h3 id="daySummary${line}"><strong>${line}</strong><span>${cost?count(qty):money(sen)}</span>${cost?money(sen):count(qty)}</h3>`;
  if(!rows.length){
    panel.insertAdjacentHTML('beforeend',`<p class="empty">${t('廃却の登録はありません')}</p>`);
    return;
  }
  if(dayView.mode==='hour'){
    renderHourly(line,report,cost,maximum,selected);
    return;
  }
  // Alternate by size and anchor the split at 6 o'clock. Each side follows its arcs top to bottom.
  rows.sort((a,b)=>value(b)-value(a));
  const right=rows.filter((_,i)=>i%2===0),left=rows.filter((_,i)=>i%2===1);
  const slices=right.concat([...left].reverse());
  const rotation=rows.length===1?-90:total?180-360*right.reduce((sum,r)=>sum+value(r),0)/total:0;
  function product(r){
    const image=r.url?`<img src="${esc(r.url)}" alt="${esc(r.name||r.key)}">`:`<span class="missing">${t('写真未登録')}</span>`;
    return `<div class="day-product" data-slice="${slices.indexOf(r)}" style="--key:${productColor(r.key)}">
      ${image}<div><strong>${esc(r.key)}</strong><small>${esc(r.name)}</small>
      <b>${cost?money(r.sen):count(r.quantity)}</b><small>${cost?count(r.quantity):money(r.sen)}${total?' · '+percent(value(r)):''}</small></div></div>`;
  }
  panel.insertAdjacentHTML('beforeend',`<div class="day-diagram">
    <div class="day-side day-left">${left.map(product).join('')}</div>
    <div class="day-wheel">${total?`<canvas id="dayPie${line}" role="img" aria-label="${line} ${t(cost?'廃却金額':'廃却品数')}"></canvas>`:money(0)}</div>
    <div class="day-side">${right.map(product).join('')}</div>
    <svg class="day-links" aria-hidden="true"></svg>
  </div>`);
  if(!total)return;
  const chart=new window.Chart($('dayPie'+line),{type:'pie',data:{labels:slices.map(r=>r.key+' '+r.name),datasets:[{data:slices.map(value),backgroundColor:slices.map(r=>productColor(r.key)),borderWidth:1}]},
    options:{rotation,responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:false},
      tooltip:{callbacks:{label:ctx=>ctx.label+': '+(cost?money(ctx.raw):count(ctx.raw))+' · '+percent(ctx.raw)}}}},
    plugins:[{id:'dayLinks',afterRender:drawDayLinks}]});
  dayCharts.push(chart);
  dayResize.observe(panel.querySelector('.day-diagram'));
}
function renderHourly(line,report,cost,maximum,selected){
  const panel=$('day'+line),field=cost?'hourlyCost':'hourlyQuantity',format=cost?money:count;
  const totals=report[field],peak=Math.max(...totals);
  const clock=h=>String(h).padStart(2,'0')+':00',range=h=>clock(h)+'–'+clock(h+1);
  if(report.unknownQuantity){
    panel.insertAdjacentHTML('beforeend',`<div class="hour-unknown">${t('時刻不明')}：${money(report.unknownCost)} · ${count(report.unknownQuantity)}</div>`);
  }
  if(report.unknownQuantity===report.quantity){
    panel.insertAdjacentHTML('beforeend',`<p class="empty">${t('時刻の記録がありません')}</p>`);
    return;
  }
  const peakLabel=peak?`<strong>${t('ピーク')} ${range(totals.indexOf(peak))} · ${format(peak)}</strong>`:'';
  panel.insertAdjacentHTML('beforeend',`
    <div class="hour-caption"><span>${t('登録時刻（日本時間）')}</span>${peakLabel}</div>
    <div class="hour-plot"><canvas id="hours${line}" role="img" aria-label="${line} ${t('時間帯別')} ${t(cost?'金額（円）':'個数')}"></canvas></div>
    <div class="hour-selection">
      <select aria-label="${line} ${t('時間帯別')}">${totals.map((_,h)=>`<option value="${h}">${range(h)}</option>`).join('')}</select>
      <strong></strong>
    </div><div class="hour-products"></div>`);
  const picker=panel.querySelector('select');
  function chooseHour(hour){
    dayView.hour=hour;
    for(const chart of dayCharts)chart.showHour(hour);
  }
  picker.value=String(selected);
  picker.onchange=()=>chooseHour(Number(picker.value));
  const products=report.products.sort((a,b)=>a.key.localeCompare(b.key,locale(),{numeric:true}));
  function details(hour){
    const rows=products.filter(r=>r.hourlyQuantity[hour]).sort((a,b)=>b[field][hour]-a[field][hour]);
    panel.querySelector('.hour-selection strong').textContent=money(report.hourlyCost[hour])+' · '+count(report.hourlyQuantity[hour]);
    panel.querySelector('.hour-products').innerHTML=rows.map(r=>{
      const photo=r.url?`<img src="${esc(r.url)}" alt="${esc(r.name||r.key)}">`:`<span class="missing">${t('写真未登録')}</span>`;
      return `<div class="hour-product" style="--key:${productColor(r.key)}">${photo}<div><b>${esc(r.key)}</b><small>${esc(r.name)}</small>
        <strong>${format(r[field][hour])}</strong> · ${cost?count(r.hourlyQuantity[hour]):money(r.hourlyCost[hour])}</div></div>`;
    }).join('')||`<p class="muted">${t('廃却の登録はありません')}</p>`;
  }
  details(selected);
  const labels=[],hours=totals.map((_,i)=>i).sort((i,j)=>totals[j]-totals[i]);
  const highlight={id:'scrapHour',
    beforeDatasetsDraw({ctx,chartArea:a,scales:{x}}){
      const hour=Number(picker.value),width=x.getPixelForValue(1)-x.getPixelForValue(0);
      ctx.save();ctx.fillStyle='#e5f3f2';
      ctx.fillRect(x.getPixelForValue(hour)-width/2,a.top,width,a.height);ctx.restore();
    },
    afterDatasetsDraw({ctx,chartArea:a,scales:{x,y}}){
      const size=a.width<450?12:16,h=size*2+6;
      labels.length=0;
      ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
      // Reserve the selected label first, then fit the largest totals without overlapping.
      const current=Number(picker.value);
      for(const hour of [current,...hours.filter(i=>i!==current)]){
        if(!report.hourlyQuantity[hour])continue;
        const value=totals[hour],text=format(value);
        ctx.font=`700 ${size}px system-ui,sans-serif`;
        const w=Math.max(ctx.measureText(text).width,ctx.measureText(clock(hour)).width)+6;
        const top=y.getPixelForValue(cost?value/100:value)-h-3;
        const gap=(x.getPixelForValue(1)-x.getPixelForValue(0))*.4+2;
        let min=a.left,max=a.right;
        for(const other of hours){
          if(totals[other]<=value)break;
          if(other<hour)min=Math.max(min,x.getPixelForValue(other)+gap);
          if(other>hour)max=Math.min(max,x.getPixelForValue(other)-gap);
        }
        if(max-min<w&&hour!==current)continue;
        const left=Math.max(a.left,Math.min(a.right-w,Math.max(min,Math.min(x.getPixelForValue(hour)-w/2,max-w))));
        if(labels.some(b=>left<b.left+b.w+2&&left+w+2>b.left&&Math.abs(top-b.top)<h+2))continue;
        labels.push({hour,left,top,w,h});
        ctx.fillStyle=hour===current?'#17634e':'#fffffff2';ctx.fillRect(left,top,w,h);
        ctx.fillStyle=hour===current?'white':'#172a30';ctx.fillText(text,left+w/2,top+size/2+2);
        ctx.font=`600 ${size-1}px system-ui,sans-serif`;ctx.fillText(clock(hour),left+w/2,top+h-size/2-2);
      }
      ctx.restore();
    },
    afterEvent(chart,{event,replay}){
      if(replay||event.type!=='click')return;
      const {x,y}=event,a=chart.chartArea;
      const label=labels.find(b=>x>=b.left&&x<=b.left+b.w&&y>=b.top&&y<=b.top+b.h);
      if(label)chooseHour(label.hour);
      else if(x>=a.left&&x<a.right&&y>=a.top&&y<=chart.scales.x.bottom)chooseHour(chart.scales.x.getValueForPixel(x));
    }
  };
  const datasets=products.map(r=>({label:r.key+' '+r.name,backgroundColor:productColor(r.key),
    data:r[field].map(n=>cost?n/100:n),productKey:r.key}));
  const chart=new window.Chart($('hours'+line),{type:'bar',plugins:[highlight],
    data:{labels:totals.map((_,h)=>clock(h)),datasets},options:{
      responsive:true,maintainAspectRatio:false,animation:false,locale:locale(),
      layout:{padding:{top:44}},
      scales:{
        x:{stacked:true,grid:{display:false},ticks:{maxRotation:0,autoSkipPadding:8,color:'#324249',font:{weight:'600'}}},
        y:{stacked:true,beginAtZero:true,suggestedMax:maximum/(cost?100:1),ticks:cost?{}:{precision:0},title:{display:true,text:t(cost?'金額（円）':'個数')}}
      },
      plugins:{legend:{display:false},tooltip:{mode:'index',intersect:false,filter:item=>item.parsed.y>0,callbacks:{
        title:items=>items.length?range(items[0].dataIndex):'',
        label:item=>item.dataset.label+': '+format(products[item.datasetIndex][field][item.dataIndex]),
        footer:items=>items.length?t('合計')+': '+format(totals[items[0].dataIndex]):''
      }}}
    }});
  chart.showHour=hour=>{picker.value=String(hour);details(hour);chart.draw();};
  dayCharts.push(chart);
}
function drawDayLinks(chart){
  const diagram=chart.canvas.closest('.day-diagram'),svg=diagram.querySelector('.day-links');
  const frame=svg.getBoundingClientRect(),canvas=chart.canvas.getBoundingClientRect();
  const arcs=chart.getDatasetMeta(0).data;
  // Fan out narrow slices near the bottom before routing across to the photos.
  const lastY=new Map();
  svg.innerHTML=Array.from(diagram.querySelectorAll('.day-product'),card=>{
    const i=Number(card.dataset.slice),arc=arcs[i];
    if(!arc.circumference)return '';
    const angle=(arc.startAngle+arc.endAngle)/2,side=card.closest('.day-left')?-1:1;
    const cx=canvas.left-frame.left+arc.x,cy=canvas.top-frame.top+arc.y;
    const x=cx+Math.cos(angle)*arc.outerRadius,y=cy+Math.sin(angle)*arc.outerRadius;
    const bendY=Math.max(y,(lastY.get(side)??-Infinity)+10);
    lastY.set(side,bendY);
    const photo=card.firstElementChild.getBoundingClientRect();
    const endX=(side<0?photo.right:photo.left)-frame.left,endY=photo.top-frame.top+photo.height/2;
    const color=chart.data.datasets[0].backgroundColor[i];
    return `<g fill="${color}"><path d="M${x} ${y} V${bendY} H${cx+side*(arc.outerRadius+2)} L${endX} ${endY}" stroke="${color}" stroke-width="2" fill="none"/><circle cx="${x}" cy="${y}" r="2.5"/><circle cx="${endX}" cy="${endY}" r="3"/></g>`;
  }).join('');
}
function applyCompareFocus(){
  for(const btn of $('compareLegend').querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.dataset.key===comparison.focus));
  for(const row of $('compareRows').rows)row.classList.toggle('is-selected',row.dataset.key===comparison.focus);
  for(const chart of comparison.charts){if(!chart)continue;for(const ds of chart.data.datasets)ds.backgroundColor=comparison.focus!==null&&ds.productKey!==comparison.focus?'#d3dada':productColor(ds.productKey);chart.update('none');}
}
function clearCompareCharts(){for(const chart of comparison.charts)chart?.destroy();comparison.charts=[];}
function renderCompare(){
  clearCompareCharts();
  if(!comparison.rows)return;
  try{
    const cost=comparison.metric==='cost',format=cost?money:count;
    const lineRows=comparison.ids.map(id=>comparison.rows.filter(r=>r.catalogId===id));
    const reports=lineRows.map(rows=>monthlyReport(rows,$('compareMonth').value));
    const calendar=comparisonDates($('compareMonth').value,locale());
    const previous=calendar.days.findIndex(d=>d.marker==='前日'),selectedDay=$('dayPicker').value;
    $('dayPicker').innerHTML=calendar.days.map((d,i)=>`<option value="${i}">${d.marker?t(d.marker)+' ':''}${esc(d.date)} (${esc(d.weekday)})</option>`).join('');
    if($('dayBreakdown').open){$('dayPicker').value=selectedDay;renderDayBreakdown();}
    clearTimeout(comparison.dayTimer);comparison.refreshAt=calendar.nextMidnight;
    comparison.dayTimer=setTimeout(()=>{if($('compareDialog').open)renderCompare();},Math.max(1,calendar.nextMidnight-Date.now()));
    const guides=lineRows.map(rows=>cost?bestGuides(priorBestScores(rows)):[]);
    const groups=reports.map(r=>productSeries(r,cost)),keys=[...new Set(groups.flatMap(g=>[...g.keys()]))].sort((a,b)=>a.localeCompare(b,locale(),{numeric:true}));
    const max=Math.max(1,...reports.flatMap(r=>cost?r.dailyCost.map(v=>v/100):r.dailyQuantity),...guides.flat().map(g=>g.sen/100));
    $('compareResult').hidden=false;$('compareStatus').textContent=keys.length?'':t('この期間の登録はありません');
    for(const [i,line] of ['NK','NL'].entries()){
      const heading=$('compare'+line+'Total');
      heading.textContent=cost?'':format(reports[i].quantity);
      if(cost&&previous>=0){
        const amount=reports[i].dailyQuantity[previous]?money(reports[i].dailyCost[previous]):'--';
        heading.innerHTML=`<button type="button" class="previous-loss" aria-haspopup="dialog"><small>${t('前日')} ${esc(calendar.days[previous].date)}</small>${amount}</button>`;
        heading.firstElementChild.onclick=()=>openDayBreakdown(previous);
      }
      renderGuideKey('compare'+line+'Guides',guides[i]);
      comparison.charts.push(stackChart('compare'+line+'Chart',reports[i].days,groups[i],keys,cost,max,guides[i],reports[i],calendar));
    }
    if(!keys.includes(comparison.focus))comparison.focus=null;
    const swatch=k=>`<span class="compare-key" aria-hidden="true" style="background:${productColor(k)}"></span>`;
    $('compareLegend').innerHTML=keys.map(k=>`<button type="button" data-key="${esc(k)}" aria-pressed="false">${swatch(k)}<strong>${esc(k)}</strong> ${esc((groups[0].get(k)||groups[1].get(k)).name)}</button>`).join('');
    const heat=heatScale(groups.map(g=>Array.from(g.values(),product=>product.total)));
    renderHeatKey('compareHeatKey',heat,format);
    const cell=n=>`<td${n?' data-heat="'+heat.level(n)+'"':''}>${esc(format(n))}</td>`;
    $('compareRows').innerHTML=keys.map(k=>{const [nk,nl]=groups.map(g=>g.get(k)),a=nk?.total||0,b=nl?.total||0;return `<tr data-key="${esc(k)}"><th>${swatch(k)}${esc(k)}<small>${esc((nk||nl).name)}</small></th>${cell(a)}${cell(b)}<td>${a>b?'+':''}${esc(format(a-b))}</td></tr>`;}).join('');
    if(comparison.focus!==null)applyCompareFocus();
  }catch(error){$('compareResult').hidden=true;$('compareStatus').textContent=report(error);}
}
function openComparison(){
  const ids=['NK','NL'].map(name=>state.lines.find(l=>l.department==='5G'&&l.name===name)?.id);
  if(ids.some(id=>!id)){toast('ラインを選択してください',true);return;}
  $('compareMonth').innerHTML=$('reportMonth').innerHTML;$('compareMonth').value=$('reportMonth').value;
  comparison.ids=ids;comparison.rows=null;comparison.metric=reportMetric;comparison.focus=null;
  document.querySelectorAll('[data-compare-metric]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.compareMetric===comparison.metric)));
  $('compareResult').hidden=true;$('compareStatus').textContent=t('実績を読み込み中...');$('compareDialog').showModal();
  comparison.stop=onSnapshot(query(collection(db,'lineDropEvents'),where('catalogId','in',ids)),snap=>{
    if(!$('compareDialog').open)return;comparison.rows=snap.docs.map(d=>d.data());renderCompare();
  },error=>{comparison.rows=null;clearCompareCharts();$('compareResult').hidden=true;$('compareStatus').textContent=report(error);});
}
function renderMonthOptions(){
  const selected=$('reportMonth').value||dateKey().slice(0,7),thisYear=new Date().getFullYear(),years=[Number(selected.slice(0,4)),...state.events.map(row=>Number(row.dateKey?.slice(0,4)))].filter(year=>Number.isInteger(year)&&year>=2000&&year<=2100),first=Math.min(thisYear-2,...years),last=Math.max(thisYear+1,...years),options=[];
  for(let year=last;year>=first;year--)for(let month=12;month>=1;month--){const key=`${year}-${String(month).padStart(2,'0')}`,label=new Date(year,month-1,1).toLocaleDateString(locale(),{calendar:'gregory',year:'numeric',month:'short'});options.push(`<option value="${key}">${esc(label)}</option>`);}
  $('reportMonth').innerHTML=options.join('');$('reportMonth').value=selected;
}
function exportReport(){
  if(!currentReport||!state.eventsReady)return;
  const csv=reportCsv(currentReport,reportMetric,{serial:t('整理No'),name:t('品名'),type:t('種類'),price:t('単価（円／個）'),total:t('合計'),part:t('単品')});
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=`scrap_${$('reportMonth').value}_${reportMetric}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function renderMaster(){
  const search=$('masterSearch').value.trim().toLocaleLowerCase('ja');
  $('masterList').innerHTML=products().filter(p=>`${p.serialNo} ${p.name}`.toLocaleLowerCase('ja').includes(search)).map(p=>`<article class="master-row${p.active?'':' inactive'}"><img src="${esc(safeUrl(p.photo.url))}" alt="${esc(p.name||p.serialNo)}" loading="lazy"><div><strong>${esc(p.serialNo)}</strong><p>${esc(p.name)}</p>${p.kind==='assy'?`<p>${t('Assy / {count}種類の部品',{count:p.components.length})}</p>`:''}</div><span>${money(unitCost(p,products()))}</span><span class="muted">${t(p.active?'表示中':'非表示')}</span><button class="icon-button" data-edit="${p.id}" title="${t('編集')}" aria-label="${esc(t('{serial}を編集',{serial:p.serialNo}))}"><i data-lucide="pencil"></i></button></article>`).join('')||`<p class="empty">${t('製品が登録されていません')}</p>`;icons();
}
function openProduct(id){
  if(!state.ready||state.busy)return;
  const product=products().find(p=>p.id===id);state.edit=product?structuredClone(product):null;state.editRevision=state.catalog?.revision||0;state.components=structuredClone(product?.components||[]);state.file=null;
  if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl='';$('productForm').reset();$('productForm').querySelectorAll('input,select').forEach(el=>el.setCustomValidity(''));$('productError').textContent='';
  $('productTitle').textContent=t(product?'製品を編集':'製品を追加');$('serial').value=product?.serialNo||'';$('name').value=product?.name||'';$('price').value=product?.kind==='part'?product.unitCostSen/100:'';$('productKind').value=product?.kind||'part';$('active').checked=product?.active??true;
  $('photoPreview').hidden=!product;$('photoPlaceholder').hidden=!!product;if(product)$('photoPreview').src=safeUrl(product.photo.url);
  loadSharedFields(true);updateKind();$('productDialog').showModal();
}
function loadSharedFields(initial=false){
  const serial=serialKey($('serial').value);$('serial').value=serial;
  if(!initial&&state.masterDraft?.serial===serial)return;
  const photo=state.photos.get(serial),cost=state.costs.get(serial),previous=state.masterDraft?.serial;
  state.masterDraft={serial,photo:photo?structuredClone(photo):null,cost:cost?structuredClone(cost):null};
  if(photo||!initial&&previous){
    state.file=null;$('productFile').value='';state.photoLoading=false;$('saveProduct').disabled=state.busy;
    if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl='';
    $('photoPreview').hidden=!photo;$('photoPlaceholder').hidden=!!photo;if(photo)$('photoPreview').src=safeUrl(photo.photo.url);
    $('name').value=photo?.productName||'';
  }
  if(cost)$('price').value=cost.unitCostSen/100;else if(!initial&&previous)$('price').value='';
  renderSharedStatus();
}
function renderSharedStatus(){$('sharedMasterStatus').textContent=[t(state.masterDraft?.photo?'写真登録済み':'写真未登録'),t(state.masterDraft?.cost?'単価登録済み':'単価未登録')].join(' / ');}
function updateKind(){const assy=$('productKind').value==='assy';$('assemblySection').hidden=!assy;$('priceField').hidden=assy;$('price').required=!assy;$('price').disabled=assy;renderComponents();}
function renderComponents(){
  const parts=products().filter(p=>p.kind==='part'&&p.id!==state.edit?.id);
  $('componentList').innerHTML=state.components.map((c,index)=>`<div class="component-row"><label>${t('単品')}<select data-component="${index}" required><option value="">${t('部品を選択')}</option>${parts.map(p=>`<option value="${p.id}" ${p.id===c.productId?'selected':''}>${esc(p.serialNo+' '+p.name)} / ${money(p.unitCostSen)}</option>`).join('')}</select></label><label>${t('使用数')}<input type="number" min="1" max="999" step="1" inputmode="numeric" value="${c.quantity}" data-component-qty="${index}" required></label><button type="button" class="icon-button" data-remove-component="${index}" title="${t('構成部品を外す')}" aria-label="${t('構成部品を外す')}"><i data-lucide="x"></i></button></div>`).join('')||`<p class="muted">${t('構成する単品を選択してください')}</p>`;
  $('assemblySection').querySelectorAll('input,select,button').forEach(el=>el.disabled=$('productKind').value!=='assy');
  updateAssemblyCost();icons();
}
function updateAssemblyCost(){const total=state.components.reduce((sum,c)=>sum+(products().find(p=>p.id===c.productId)?.unitCostSen||0)*(Number.isInteger(c.quantity)?c.quantity:0),0);$('assemblyCost').textContent=money(total);}
async function selectPhoto(){
  const file=$('productFile').files[0];if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024){$('productError').textContent=t('写真はJPEG・PNG・WebP、10MB以下で選択してください');$('productFile').value='';return;}
  state.photoLoading=true;$('saveProduct').disabled=true;
  const url=URL.createObjectURL(file);const img=new Image();img.src=url;
  try{await img.decode();if($('productFile').files[0]!==file){URL.revokeObjectURL(url);return;}if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl=url;state.file=file;$('photoPreview').src=url;$('photoPreview').hidden=false;$('photoPlaceholder').hidden=true;$('productError').textContent='';}
  catch{URL.revokeObjectURL(url);$('productError').textContent=t('写真を読み込めません');}
  finally{if($('productFile').files[0]===file||!$('productFile').files.length){state.photoLoading=false;$('saveProduct').disabled=state.busy;}}
}
async function saveCatalog(line,next,expectedRevision,shared=null){
  validateProducts(next);
  const key=shared?await hash(shared.serial):null;
  await runTransaction(db,async tx=>{
    const target=doc(db,'lineDropCatalogs',line.id),snap=await tx.get(target),previous=snap.exists()?snap.data():null;
    if((previous?.revision||0)!==expectedRevision)throw Error('別の端末でマスターが更新されました。一度閉じて最新の内容を確認してください');
    const writes=[];
    if(shared){
      const photoRef=doc(db,'droppedProductPhotos',shared.draft.photo?.id||key),photoSnap=await tx.get(photoRef),photo=photoSnap.exists()?photoSnap.data():null;
      if((photo?.revision||0)!==(shared.draft.photo?.revision||0))throw Error('共通の製品写真が更新されました。一度閉じて内容を確認してください');
      if(!photo||shared.replacePhoto||photo.productName!==shared.name){writes.push([photoRef,{serialNo:photo?.serialNo||shared.serial,productName:shared.name,photo:shared.photo,revision:(photo?.revision||0)+1,createdAt:photo?.createdAt||serverTimestamp(),createdBy:photo?.createdBy||auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid}]);}
      if(shared.cost!==null){
        const costRef=doc(db,'droppedProductCosts',shared.draft.cost?.id||key),costSnap=await tx.get(costRef),cost=costSnap.exists()?costSnap.data():null;
        if((cost?.revision||0)!==(shared.draft.cost?.revision||0))throw Error('共通原価が更新されました。一度閉じて内容を確認してください');
        if(!cost||cost.unitCostSen!==shared.cost)writes.push([costRef,{serialNo:cost?.serialNo||shared.serial,unitCostSen:shared.cost,revision:(cost?.revision||0)+1,createdAt:cost?.createdAt||serverTimestamp(),createdBy:cost?.createdBy||auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid}]);
      }
    }
    for(const [ref,data] of writes)tx.set(ref,data);
    tx.set(target,{department:line.department,lineName:line.name,products:next,revision:expectedRevision+1,createdAt:previous?.createdAt||serverTimestamp(),createdBy:previous?.createdBy||auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});
  });
}
async function saveProduct(event){
  event.preventDefault();if(state.busy||state.photoLoading)return;
  if(state.masterDraft?.serial!==serialKey($('serial').value)){loadSharedFields();$('productError').textContent=t('共通マスターの内容を確認して保存してください');return;}
  const product={id:state.edit?.id||crypto.randomUUID(),serialNo:serialKey($('serial').value),name:$('name').value.trim(),kind:$('productKind').value,active:$('active').checked,unitCostSen:0,components:[],photo:state.masterDraft.photo?.photo||(state.edit?.serialNo===serialKey($('serial').value)?state.edit.photo:null)};
  const file=state.file,line=state.line,revision=state.editRevision;
  try{if(product.kind==='part')product.unitCostSen=parsePrice($('price').value);else product.components=structuredClone(state.components);if(!file&&!product.photo)throw Error('製品写真を選択してください');
    // Validate before uploading; replace this temporary photo with the actual upload below.
    const checked={...product,photo:product.photo||{url:'https://firebasestorage.googleapis.com/pending',path:'dropped-items/pending'}};
    const next=products().filter(p=>p.id!==product.id).concat(checked);validateProducts(next);
    setBusy(true);$('productError').textContent='';
    if(file){$('saveProduct').textContent=t('写真を保存中...');const path=`dropped-items/${auth.currentUser.uid}/line-products/${crypto.randomUUID()}`;const target=ref(storage,path);await uploadBytes(target,file,{contentType:file.type});product.photo={url:await getDownloadURL(target),path,type:'image',name:file.name.slice(0,120)};}
    else product.photo={...product.photo,type:'image',name:product.photo.name||product.serialNo};
    await saveCatalog(line,next.map(p=>p.id===product.id?product:p),revision,{serial:product.serialNo,draft:state.masterDraft,photo:product.photo,replacePhoto:!!file,name:product.name,cost:product.kind==='part'?product.unitCostSen:null});
    $('productDialog').close();toast('製品マスターを保存しました');
  }catch(error){$('productError').textContent=report(error);}
  finally{setBusy(false);$('saveProduct').innerHTML=`<i data-lucide="save"></i>${t('保存')}`;icons();}
}
function openCopy(){
  if(state.busy||!state.ready||!products().length)return;
  $('copyTarget').setCustomValidity('');
  $('copyTarget').innerHTML=`<option value="">${t('コピー先を選択')}</option>`+state.lines.filter(line=>line.id!==state.line.id).map(line=>`<option value="${line.id}">${esc(lineLabel(line))}</option>`).join('');$('copySource').textContent=t('コピー元：{line} / {count}製品',{line:lineLabel(state.line),count:products().length});$('copyError').textContent='';$('copyDialog').showModal();
}
async function copyCatalog(event){
  event.preventDefault();if(state.busy)return;const target=state.lines.find(line=>line.id===$('copyTarget').value);if(!target||target.id===state.line.id)return;
  const sourceId=state.line.id,revision=state.catalog.revision;setBusy(true);
  try{await runTransaction(db,async tx=>{const source=await tx.get(doc(db,'lineDropCatalogs',sourceId)),destRef=doc(db,'lineDropCatalogs',target.id),dest=await tx.get(destRef);if(!source.exists()||source.data().revision!==revision)throw Error('コピー元が更新されました。最新の内容を確認してください');if(dest.exists())throw Error('コピー先にはマスターが登録済みです。空のラインを選択してください');tx.set(destRef,{department:target.department,lineName:target.name,products:cloneProducts(source.data().products),revision:1,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});});$('copyDialog').close();toast('{line}へコピーしました',false,{line:lineLabel(target)});}
  catch(error){$('copyError').textContent=report(error);}finally{setBusy(false);}
}
function bind(){
  $('dayPicker').addEventListener('change',()=>{dayView.hour=null;renderDayBreakdown();});
  for(const b of $('dayModes').children)b.onclick=()=>{dayView.mode=b.dataset.dayMode;renderDayBreakdown();};
  for(const b of $('dayMetrics').children)b.onclick=()=>{dayView.metric=b.dataset.dayMetric;renderDayBreakdown();};
  $('dayBreakdown').addEventListener('close',clearDayCharts);
  $('dayBreakdown').addEventListener('error',event=>{
    if(event.target.tagName!=='IMG')return;
    const missing=document.createElement('span');missing.className='missing';missing.textContent=t('写真未登録');event.target.replaceWith(missing);
  },true);
  document.querySelectorAll('[data-zoom]').forEach(button=>button.addEventListener('click',()=>openChartZoom(button.dataset.zoom)));
  $('chartZoom').addEventListener('close',restoreZoomChart);
  new ResizeObserver(()=>document.documentElement.style.setProperty('--dock-height',$('controlDock').offsetHeight+'px')).observe($('controlDock'));
  new IntersectionObserver(([entry])=>{
    lineSelectorAboveViewport=!entry.isIntersecting&&entry.boundingClientRect.bottom<=0;
    renderPinnedLine();
  }).observe($('line'));
  $('configureLines').addEventListener('click',openShortcutSettings);$('lineButtonForm').addEventListener('submit',saveShortcuts);
  $('lineButtons').addEventListener('click',event=>{const id=event.target.closest('[data-switch-line]')?.dataset.switchLine;if(!id||state.busy||id===state.line?.id||!departmentLines().some(line=>line.id===id))return;$('line').value=id;selectLine();});
  document.addEventListener('invalid',event=>{if(event.target.setCustomValidity)event.target.setCustomValidity(t('入力内容を確認してください'));},true);
  document.addEventListener('input',event=>event.target.setCustomValidity?.(''));
  document.addEventListener('change',event=>event.target.setCustomValidity?.(''));
  document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
  document.querySelectorAll('[data-kind]').forEach(button=>button.addEventListener('click',()=>{state.kind=button.dataset.kind;document.querySelectorAll('[data-kind]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));renderGrid();}));
  $('department').addEventListener('change',()=>{renderLineOptions();selectLine();});$('line').addEventListener('change',selectLine);
  $('entrySearch').addEventListener('input',renderGrid);$('masterSearch').addEventListener('input',renderMaster);
  $('productGrid').addEventListener('click',event=>{const button=event.target.closest('[data-tap],[data-adjust]');if(!button)return;const id=button.dataset.tap||button.dataset.adjust;changeQuantity(id,(state.quantities[id]||0)+(button.dataset.tap?1:Number(button.dataset.delta)));});
  $('productGrid').addEventListener('change',event=>{if(event.target.matches('[data-quantity]'))changeQuantity(event.target.dataset.quantity,event.target.value===''?NaN:Number(event.target.value));});
  $('clearDraft').addEventListener('click',()=>{if(state.busy||state.pending||!confirm(t('選択中の数量をすべてクリアしますか？')))return;state.quantities={};persistDraft();renderGrid();updateSelection();});
  $('submit').addEventListener('click',submit);$('goMaster').addEventListener('click',()=>showView('master'));
  $('reportMonth').addEventListener('change',renderHistory);$('refreshHistory').addEventListener('click',renderHistory);
  $('openCompare').addEventListener('click',openComparison);$('compareMonth').addEventListener('change',renderCompare);
  $('compareLegend').addEventListener('click',event=>{const btn=event.target.closest('button[data-key]');if(!btn)return;comparison.focus=comparison.focus===btn.dataset.key?null:btn.dataset.key;applyCompareFocus();});
  $('compareDialog').addEventListener('close',()=>{clearTimeout(comparison.dayTimer);comparison.stop?.();comparison.stop=null;comparison.rows=null;clearCompareCharts();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('compareDialog').open&&Date.now()>=comparison.refreshAt)renderCompare();});
  document.querySelectorAll('[data-compare-metric]').forEach(b=>b.addEventListener('click',()=>{comparison.metric=b.dataset.compareMetric;document.querySelectorAll('[data-compare-metric]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)));renderCompare();}));
  document.querySelectorAll('[data-report-metric]').forEach(button=>button.addEventListener('click',()=>{reportMetric=button.dataset.reportMetric;document.querySelectorAll('[data-report-metric]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));renderHistory();}));
  $('exportReport').addEventListener('click',exportReport);$('printReport').addEventListener('click',()=>{if(currentReport&&state.eventsReady)window.print();});
  $('newProduct').addEventListener('click',()=>openProduct());$('masterList').addEventListener('click',event=>{const button=event.target.closest('[data-edit]');if(button)openProduct(button.dataset.edit);});
  $('productForm').addEventListener('submit',saveProduct);$('productKind').addEventListener('change',updateKind);$('productFile').addEventListener('change',selectPhoto);
  $('serial').addEventListener('change',()=>loadSharedFields());
  $('addComponent').addEventListener('click',()=>{if(state.components.length>=30){toast('構成部品は30種類までです',true);return;}state.components.push({productId:'',quantity:1});renderComponents();});
  $('componentList').addEventListener('change',event=>{if(event.target.matches('[data-component]'))state.components[Number(event.target.dataset.component)].productId=event.target.value;if(event.target.matches('[data-component-qty]'))state.components[Number(event.target.dataset.componentQty)].quantity=Number(event.target.value);updateAssemblyCost();});
  $('componentList').addEventListener('click',event=>{const button=event.target.closest('[data-remove-component]');if(button){state.components.splice(Number(button.dataset.removeComponent),1);renderComponents();}});
  $('copyMaster').addEventListener('click',openCopy);$('copyForm').addEventListener('submit',copyCatalog);
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>{if(!state.busy)$(button.dataset.close).close();}));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();}));
  $('copyLink').addEventListener('click',async()=>{if(!state.line)return;try{await navigator.clipboard.writeText(new URL(`line_dropped_items.html?line=${state.line.id}`,location.href).href);toast('ライン専用URLをコピーしました');}catch{toast('URLをコピーできません。ブラウザのアドレス欄からコピーしてください',true);}});
  window.addEventListener('offline',()=>setConnection('オフライン'));window.addEventListener('online',()=>setConnection('接続済み'));
  window.addEventListener('beforeunload',event=>{if(state.busy){event.preventDefault();event.returnValue='';}});
}
async function boot(){
  initLanguage(()=>{renderMonthOptions();renderAll();renderDepartments();renderLineOptions(state.line?.id);setConnection(state.connectionKey||'接続中');$('productTitle').textContent=t(state.edit?'製品を編集':'製品を追加');$('saveProduct').innerHTML=`<i data-lucide="save"></i>${t('保存')}`;renderSharedStatus();if($('productDialog').open)renderComponents();if($('copyDialog').open){$('copyTarget').options[0].textContent=t('コピー先を選択');$('copySource').textContent=t('コピー元：{line} / {count}製品',{line:lineLabel(state.line),count:products().length});}if(state.toast)$('toast').textContent=t(state.toast.message,state.toast.values);['productError','copyError','errorBanner'].forEach(id=>$(id).textContent=t($(id).textContent));document.querySelectorAll('input,select').forEach(el=>el.setCustomValidity(''));icons();});
  bind();icons();renderMonthOptions();setConnection('接続中');$('saveProduct').innerHTML=`<i data-lucide="save"></i>${t('保存')}`;renderAll();
  try{await setPersistence(auth,browserLocalPersistence);if(!auth.currentUser)await signInAnonymously(auth);
    await Promise.all(['photos','costs'].map(key=>new Promise((resolve,reject)=>{
      onSnapshot(collection(db,key==='photos'?'droppedProductPhotos':'droppedProductCosts'),snap=>{
        state[key]=sharedMasterIndex(snap.docs.map(item=>({...item.data(),id:item.id})));state[key+'Ready']=true;refreshReady();
        const serials=[...new Set([...state.photos.keys(),...state.costs.keys()])].sort((a,b)=>a.localeCompare(b,'ja',{numeric:true}));
        $('sharedProducts').innerHTML=serials.map(serial=>`<option value="${esc(serial)}">${esc(state.photos.get(serial)?.productName||'')}</option>`).join('');
        renderAll();resolve();
      },error=>{state[key+'Ready']=false;refreshReady();banner(t('共通マスターを読み込めません。{detail}',{detail:report(error)}));renderAll();reject(error);});
    })));
    const snap=await getDocs(collection(db,'masters','line','items'));const unique=new Map();
    for(const item of snap.docs){const data=item.data(),department=String(data.department||'').trim(),name=String(data.name||'').trim();if(!department||!name)continue;const id=await hash(department+'\n'+name);unique.set(id,{id,department,name});}
    state.lines=[...unique.values()].sort((a,b)=>a.department.localeCompare(b.department,'ja',{numeric:true})||a.name.localeCompare(b.name,'ja',{numeric:true}));
    renderDepartments();$('department').disabled=false;renderLineOptions();
    const preferred=new URLSearchParams(location.search).get('line')||localStorage.getItem('miyama.line-drop.line'),line=state.lines.find(item=>item.id===preferred);
    if(line){$('department').value=line.department;renderLineOptions(line.id);selectLine();}
    if(line&&new URLSearchParams(location.search).get('view')==='history')showView('history');
    setupNotifications({auth,lines:state.lines,selectedLine:()=>state.line,t});
    setConnection('接続済み');if(!state.lines.length)banner(t('異常履歴アプリのラインマスターにラインを登録してください'));
  }catch(error){setConnection('接続できません');banner(report(error));}
}
function setConnection(key){state.connectionKey=key;$('connection').textContent=t(key);}
function renderDepartments(){const selected=$('department').value,departments=[...new Set(state.lines.map(line=>line.department))];$('department').innerHTML=`<option value="">${t('部署を選択')}</option>`+departments.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');$('department').value=selected;}
boot();
