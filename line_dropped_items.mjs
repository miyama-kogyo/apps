import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js';
import {getAuth,signInAnonymously,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js';
import {getFirestore,doc,collection,getDocs,onSnapshot,query,where,runTransaction,serverTimestamp,Timestamp} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
import {getStorage,ref,uploadBytes,getDownloadURL} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-storage.js';
import {serialKey,dateKey,money,parsePrice,unitCost,validateProducts,buildEntries,cloneProducts} from './line_drop_core.mjs';

const app=initializeApp({apiKey:'AIzaSyA0YUIpIDh4WB4p1ewiNB0XfwHve0ByljU',authDomain:'abnreport-fd733.firebaseapp.com',projectId:'abnreport-fd733',storageBucket:'abnreport-fd733.firebasestorage.app',appId:'1:349748947315:web:010cb671d2a95bcf1f7d06'});
const auth=getAuth(app),db=getFirestore(app),storage=getStorage(app);
const state={lines:[],line:null,catalog:null,ready:false,events:[],eventsReady:false,quantities:{},pending:null,busy:false,view:'entry',kind:'all',edit:null,editRevision:0,file:null,previewUrl:'',components:[],stopCatalog:null,stopEvents:null,selectionToken:0};
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=value=>{try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}};
const icons=()=>window.lucide?.createIcons();
const products=()=>state.catalog?.products||[];
const lineLabel=line=>line?`${line.department} / ${line.name}`:'ライン未選択';
const sumQuantity=rows=>rows.reduce((sum,row)=>sum+row.quantity,0);
const sumCost=rows=>rows.reduce((sum,row)=>sum+row.quantity*row.unitCostSen,0);
const draftKey=()=>`miyama.line-drop.draft.${state.line.id}`;
let toastTimer;
function toast(message,error=false){$('toast').textContent=message;$('toast').className=`toast${error?' error':''}`;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000);}
function banner(message=''){$('errorBanner').hidden=!message;$('errorBanner').textContent=message;}
function report(error){console.error(error);return error.code==='permission-denied'?'アクセス権を確認できません。管理者へ連絡してください。':error.message||'通信状況を確認して再度お試しください';}
async function hash(value){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');}
function persistDraft(){if(!state.line)return;localStorage.setItem(draftKey(),JSON.stringify({quantities:state.quantities,pending:state.pending}));}
function restoreDraft(){
  state.quantities={};state.pending=null;
  try{const raw=JSON.parse(localStorage.getItem(draftKey())||'{}');if(raw.quantities&&typeof raw.quantities==='object')for(const [id,qty] of Object.entries(raw.quantities)){if(Number.isInteger(qty)&&qty>0&&qty<=9999)state.quantities[id]=qty;}if(raw.pending?.id&&raw.pending.catalogId===state.line.id&&Array.isArray(raw.pending.entries))state.pending=raw.pending;}
  catch{toast('一時保存データを読み込めませんでした',true);}
}
function setBusy(busy){state.busy=busy;document.querySelectorAll('#department,#line,.tab,#newProduct,#copyMaster,#clearDraft').forEach(el=>el.disabled=busy);$('newProduct').disabled=busy||!state.ready;$('copyMaster').disabled=busy||!state.ready||!products().length;$('productFields').disabled=busy;$('saveProduct').disabled=busy||state.photoLoading;$('confirmCopy').disabled=busy;renderGrid();updateSelection();}
function showView(view){if(state.busy)return;state.view=view;document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el.id===`view-${view}`));document.querySelectorAll('.tab').forEach(el=>el.classList.toggle('active',el.dataset.view===view));if(view==='history')renderHistory();if(view==='master')renderMaster();}
function renderLineOptions(preferred){
  const candidates=state.lines.filter(line=>line.department===$('department').value);
  $('line').innerHTML='<option value="">ラインを選択</option>'+candidates.map(line=>`<option value="${esc(line.id)}">${esc(line.name)}</option>`).join('');$('line').disabled=!candidates.length;
  if(candidates.some(line=>line.id===preferred))$('line').value=preferred;
}
function selectLine(){
  state.stopCatalog?.();state.stopEvents?.();state.selectionToken++;
  state.line=state.lines.find(line=>line.id===$('line').value)||null;state.ready=false;state.catalog=null;state.events=[];state.eventsReady=false;state.quantities={};state.pending=null;
  banner();if(!state.line){renderAll();return;}
  restoreDraft();localStorage.setItem('miyama.line-drop.line',state.line.id);
  const url=new URL(location.href);url.searchParams.set('line',state.line.id);history.replaceState(null,'',url);
  const token=state.selectionToken;
  state.stopCatalog=onSnapshot(doc(db,'lineDropCatalogs',state.line.id),snap=>{
    if(token!==state.selectionToken)return;
    try{const data=snap.exists()?snap.data():null;if(data)validateProducts(data.products);state.catalog=data;state.ready=true;banner();renderAll();}
    catch(error){state.ready=false;banner('マスターに不整合があります。'+report(error));renderAll();}
  },error=>{state.ready=false;banner(report(error));renderAll();});
  state.stopEvents=onSnapshot(query(collection(db,'lineDropEvents'),where('catalogId','==',state.line.id)),snap=>{
    if(token!==state.selectionToken)return;
    state.events=snap.docs.map(item=>({id:item.id,...item.data()}));state.eventsReady=true;renderToday();renderHistory();
  },error=>{state.eventsReady=false;banner('実績を読み込めません。'+report(error));renderToday();renderHistory();});
  renderAll();
}
function renderAll(){
  $('lineCaption').textContent=lineLabel(state.line);$('masterCaption').textContent=lineLabel(state.line);
  $('newProduct').disabled=!state.ready||state.busy;$('copyMaster').disabled=!state.ready||!products().length||state.busy;
  renderGrid();renderMaster();renderHistory();renderToday();updateSelection();icons();
}
function renderGrid(){
  const search=$('entrySearch').value.trim().toLocaleLowerCase('ja');
  const rows=products().filter(p=>p.active&&(state.kind==='all'||p.kind===state.kind)&&`${p.serialNo} ${p.name}`.toLocaleLowerCase('ja').includes(search));
  $('catalogEmpty').hidden=!state.ready||products().some(p=>p.active);
  if(!state.line){$('productGrid').innerHTML='<p class="empty">部署と生産ラインを選択してください</p>';return;}
  if(!state.ready){$('productGrid').innerHTML='<p class="empty">マスターを読み込み中...</p>';return;}
  $('productGrid').innerHTML=rows.map(p=>{const qty=state.quantities[p.id]||0;return `<article class="product-card${qty?' selected':''}" data-card="${p.id}"><button type="button" class="product-tap" data-tap="${p.id}" aria-label="${esc(p.serialNo+' '+p.name)}を1個追加" ${state.pending||state.busy?'disabled':''}><img src="${esc(safeUrl(p.photo.url))}" alt="${esc(p.name||p.serialNo)}" loading="lazy"><strong>${esc(p.serialNo)}</strong><span class="product-name">${esc(p.name)}</span><span class="price-line"><span>${money(unitCost(p,products()))}</span><span class="kind-label ${p.kind}">${p.kind==='assy'?'Assy':'単品'}</span></span></button><span class="count-badge" ${qty?'':'hidden'}>${qty}</span><div class="quantity-controls"><button type="button" data-adjust="${p.id}" data-delta="-1" title="1個減らす" aria-label="${esc(p.serialNo)}を1個減らす" ${!qty||state.pending||state.busy?'disabled':''}><i data-lucide="minus"></i></button><input type="number" min="0" max="9999" step="1" inputmode="numeric" data-quantity="${p.id}" value="${qty}" aria-label="${esc(p.serialNo)}の個数" ${state.pending||state.busy?'disabled':''}><button type="button" data-adjust="${p.id}" data-delta="1" title="1個増やす" aria-label="${esc(p.serialNo)}を1個増やす" ${qty>=9999||state.pending||state.busy?'disabled':''}><i data-lucide="plus"></i></button></div></article>`;}).join('')||($('catalogEmpty').hidden?'<p class="empty">該当する製品がありません</p>':'');icons();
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
  $('selectedList').innerHTML=entries.map(([id,qty])=>{const p=products().find(item=>item.id===id);if(p)cost+=unitCost(p,products())*qty;return `<div class="selected-row"><strong>${esc(p?.serialNo||'未登録の製品')}</strong><strong>${qty}個</strong><small>${esc(p?.name||'')}</small><small>${p?money(unitCost(p,products())*qty):'要確認'}</small></div>`;}).join('')||'<p class="muted" style="padding:20px 0">未選択</p>';
  $('draftTotal').textContent=entries.reduce((sum,[,qty])=>sum+qty,0)+'個';$('draftCost').textContent=money(cost);
  $('pendingNotice').hidden=!state.pending;$('submit').disabled=state.busy||!state.ready||(!entries.length&&!state.pending);
  $('submit').innerHTML=`<i data-lucide="${state.pending?'refresh-cw':'check'}"></i><span>${state.busy?'処理中...':state.pending?'送信を再試行':'登録する'}</span>`;
  $('clearDraft').disabled=state.busy||!!state.pending||!entries.length;icons();
}
async function submit(){
  if(state.busy||!state.ready)return;
  try{
    if(!state.pending){const entries=buildEntries(products(),state.quantities);if(!entries.length)return;state.pending={id:crypto.randomUUID(),catalogId:state.line.id,department:state.line.department,lineName:state.line.name,revision:state.catalog.revision,occurredAt:new Date().toISOString(),entries};persistDraft();}
  }catch(error){state.pending=null;toast(report(error),true);return;}
  const pending=state.pending;setBusy(true);renderGrid();
  try{
    await runTransaction(db,async tx=>{
      const receiptRef=doc(db,'lineDropSubmissions',pending.id),receipt=await tx.get(receiptRef);
      if(receipt.exists())return;
      const catalog=await tx.get(doc(db,'lineDropCatalogs',pending.catalogId));
      if(!catalog.exists()||catalog.data().revision!==pending.revision){const error=Error('マスターが変更されました。数量を確認してもう一度登録してください');error.code='catalog-changed';throw error;}
      const occurred=new Date(pending.occurredAt);
      for(const entry of pending.entries){tx.set(doc(db,'lineDropEvents',pending.id+'_'+entry.productId),{...entry,submissionId:pending.id,catalogId:pending.catalogId,department:pending.department,lineName:pending.lineName,occurredAt:Timestamp.fromDate(occurred),dateKey:dateKey(occurred),createdAt:serverTimestamp(),createdBy:auth.currentUser.uid,schemaVersion:1});}
      tx.set(receiptRef,{catalogId:pending.catalogId,recordCount:pending.entries.length,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
    });
    state.quantities={};state.pending=null;try{persistDraft();}catch{localStorage.removeItem(draftKey());}
    toast(`${sumQuantity(pending.entries)}個を登録しました`);
  }catch(error){if(error.code==='catalog-changed'){state.pending=null;persistDraft();}toast(report(error),true);}
  finally{setBusy(false);renderGrid();updateSelection();}
}
function renderToday(){const rows=state.events.filter(row=>row.dateKey===dateKey());$('todayCount').innerHTML=state.eventsReady?`${sumQuantity(rows)}<span>個</span>`:'--';$('todayCost').textContent=state.eventsReady?money(sumCost(rows)):'--';}
function renderHistory(){
  const from=$('from').value,to=$('to').value;
  if(from&&to&&from>to){$('historyList').innerHTML='<p class="empty">開始日と終了日を確認してください</p>';$('historyRanking').innerHTML='';['historyQuantity','historyCost','historyRecords'].forEach(id=>$(id).textContent='--');return;}
  const rows=state.events.filter(row=>(!from||row.dateKey>=from)&&(!to||row.dateKey<=to)).sort((a,b)=>(b.occurredAt?.seconds||0)-(a.occurredAt?.seconds||0));
  $('historyQuantity').textContent=state.eventsReady?sumQuantity(rows)+'個':'--';$('historyCost').textContent=state.eventsReady?money(sumCost(rows)):'--';$('historyRecords').textContent=state.eventsReady?rows.length+'件':'--';
  const grouped=new Map();for(const row of rows){const total=grouped.get(row.serialNo)||{...row,quantity:0,cost:0};total.quantity+=row.quantity;total.cost+=row.quantity*row.unitCostSen;grouped.set(row.serialNo,total);}
  $('historyRanking').innerHTML=[...grouped.values()].sort((a,b)=>b.cost-a.cost).map(row=>`<article class="rank-item"><img src="${esc(safeUrl(row.photo?.url))}" alt="${esc(row.productName||row.serialNo)}" loading="lazy"><div><strong>${esc(row.serialNo)}</strong><p>${row.quantity}個</p><p>${money(row.cost)}</p></div></article>`).join('');
  $('historyList').innerHTML=rows.map(row=>`<div class="history-row"><span>${esc(row.occurredAt?.toDate?.().toLocaleString('ja-JP',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})||row.dateKey)}</span><div><strong>${esc(row.serialNo)}</strong><p class="muted">${esc(row.productName)}${row.kind==='assy'?' / Assy':''}</p></div><span>${row.quantity}個</span><span>${money(row.quantity*row.unitCostSen)}</span></div>`).join('')||`<p class="empty">${!state.line?'ラインを選択してください':!state.eventsReady?'実績を読み込み中...':'この期間の登録はありません'}</p>`;
}
function renderMaster(){
  const search=$('masterSearch').value.trim().toLocaleLowerCase('ja');
  $('masterList').innerHTML=products().filter(p=>`${p.serialNo} ${p.name}`.toLocaleLowerCase('ja').includes(search)).map(p=>`<article class="master-row${p.active?'':' inactive'}"><img src="${esc(safeUrl(p.photo.url))}" alt="${esc(p.name||p.serialNo)}" loading="lazy"><div><strong>${esc(p.serialNo)}</strong><p>${esc(p.name)}</p>${p.kind==='assy'?`<p>Assy / ${p.components.length}種類の部品</p>`:''}</div><span>${money(unitCost(p,products()))}</span><span class="muted">${p.active?'表示中':'非表示'}</span><button class="icon-button" data-edit="${p.id}" title="編集" aria-label="${esc(p.serialNo)}を編集"><i data-lucide="pencil"></i></button></article>`).join('')||'<p class="empty">製品が登録されていません</p>';icons();
}
function openProduct(id){
  if(!state.ready||state.busy)return;
  const product=products().find(p=>p.id===id);state.edit=product?structuredClone(product):null;state.editRevision=state.catalog?.revision||0;state.components=structuredClone(product?.components||[]);state.file=null;
  if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl='';$('productForm').reset();$('productError').textContent='';
  $('productTitle').textContent=product?'製品を編集':'製品を追加';$('serial').value=product?.serialNo||'';$('name').value=product?.name||'';$('price').value=product?.kind==='part'?product.unitCostSen/100:'';$('productKind').value=product?.kind||'part';$('active').checked=product?.active??true;
  $('photoPreview').hidden=!product;$('photoPlaceholder').hidden=!!product;if(product)$('photoPreview').src=safeUrl(product.photo.url);
  updateKind();$('productDialog').showModal();
}
function updateKind(){const assy=$('productKind').value==='assy';$('assemblySection').hidden=!assy;$('priceField').hidden=assy;$('price').required=!assy;$('price').disabled=assy;renderComponents();}
function renderComponents(){
  const parts=products().filter(p=>p.kind==='part'&&p.id!==state.edit?.id);
  $('componentList').innerHTML=state.components.map((c,index)=>`<div class="component-row"><label>単品<select data-component="${index}" required><option value="">部品を選択</option>${parts.map(p=>`<option value="${p.id}" ${p.id===c.productId?'selected':''}>${esc(p.serialNo+' '+p.name)} / ${money(p.unitCostSen)}</option>`).join('')}</select></label><label>使用数<input type="number" min="1" max="999" step="1" inputmode="numeric" value="${c.quantity}" data-component-qty="${index}" required></label><button type="button" class="icon-button" data-remove-component="${index}" title="構成部品を外す" aria-label="構成部品を外す"><i data-lucide="x"></i></button></div>`).join('')||'<p class="muted">構成する単品を選択してください</p>';
  $('assemblySection').querySelectorAll('input,select,button').forEach(el=>el.disabled=$('productKind').value!=='assy');
  updateAssemblyCost();icons();
}
function updateAssemblyCost(){const total=state.components.reduce((sum,c)=>sum+(products().find(p=>p.id===c.productId)?.unitCostSen||0)*(Number.isInteger(c.quantity)?c.quantity:0),0);$('assemblyCost').textContent=money(total);}
async function selectPhoto(){
  const file=$('productFile').files[0];if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024){$('productError').textContent='写真はJPEG・PNG・WebP、10MB以下で選択してください';$('productFile').value='';return;}
  state.photoLoading=true;$('saveProduct').disabled=true;
  const url=URL.createObjectURL(file);const img=new Image();img.src=url;
  try{await img.decode();if($('productFile').files[0]!==file){URL.revokeObjectURL(url);return;}if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl=url;state.file=file;$('photoPreview').src=url;$('photoPreview').hidden=false;$('photoPlaceholder').hidden=true;$('productError').textContent='';}
  catch{URL.revokeObjectURL(url);$('productError').textContent='写真を読み込めません';}
  finally{if($('productFile').files[0]===file||!$('productFile').files.length){state.photoLoading=false;$('saveProduct').disabled=state.busy;}}
}
async function saveCatalog(line,next,expectedRevision){
  validateProducts(next);
  await runTransaction(db,async tx=>{const target=doc(db,'lineDropCatalogs',line.id),snap=await tx.get(target),previous=snap.exists()?snap.data():null;if((previous?.revision||0)!==expectedRevision)throw Error('別の端末でマスターが更新されました。一度閉じて最新の内容を確認してください');tx.set(target,{department:line.department,lineName:line.name,products:next,revision:expectedRevision+1,createdAt:previous?.createdAt||serverTimestamp(),createdBy:previous?.createdBy||auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});});
}
async function saveProduct(event){
  event.preventDefault();if(state.busy||state.photoLoading)return;
  const product={id:state.edit?.id||crypto.randomUUID(),serialNo:serialKey($('serial').value),name:$('name').value.trim(),kind:$('productKind').value,active:$('active').checked,unitCostSen:0,components:[],photo:state.edit?.photo||null};
  const file=state.file,line=state.line,revision=state.editRevision;
  try{if(product.kind==='part')product.unitCostSen=parsePrice($('price').value);else product.components=structuredClone(state.components);if(!file&&!product.photo)throw Error('製品写真を選択してください');
    // Validate before uploading; replace this temporary photo with the actual upload below.
    const checked={...product,photo:product.photo||{url:'https://firebasestorage.googleapis.com/pending',path:'dropped-items/pending'}};
    const next=products().filter(p=>p.id!==product.id).concat(checked);validateProducts(next);
    setBusy(true);$('productError').textContent='';
    if(file){$('saveProduct').textContent='写真を保存中...';const path=`dropped-items/${auth.currentUser.uid}/line-products/${crypto.randomUUID()}`;const target=ref(storage,path);await uploadBytes(target,file,{contentType:file.type});product.photo={url:await getDownloadURL(target),path};}
    await saveCatalog(line,next.map(p=>p.id===product.id?product:p),revision);
    $('productDialog').close();toast('製品マスターを保存しました');
  }catch(error){$('productError').textContent=report(error);}
  finally{setBusy(false);$('saveProduct').innerHTML='<i data-lucide="save"></i>保存';icons();}
}
function openCopy(){
  if(state.busy||!state.ready||!products().length)return;
  $('copyTarget').innerHTML='<option value="">コピー先を選択</option>'+state.lines.filter(line=>line.id!==state.line.id).map(line=>`<option value="${line.id}">${esc(lineLabel(line))}</option>`).join('');$('copySource').textContent=`コピー元：${lineLabel(state.line)} / ${products().length}製品`;$('copyError').textContent='';$('copyDialog').showModal();
}
async function copyCatalog(event){
  event.preventDefault();if(state.busy)return;const target=state.lines.find(line=>line.id===$('copyTarget').value);if(!target||target.id===state.line.id)return;
  const sourceId=state.line.id,revision=state.catalog.revision;setBusy(true);
  try{await runTransaction(db,async tx=>{const source=await tx.get(doc(db,'lineDropCatalogs',sourceId)),destRef=doc(db,'lineDropCatalogs',target.id),dest=await tx.get(destRef);if(!source.exists()||source.data().revision!==revision)throw Error('コピー元が更新されました。最新の内容を確認してください');if(dest.exists())throw Error('コピー先にはマスターが登録済みです。空のラインを選択してください');tx.set(destRef,{department:target.department,lineName:target.name,products:cloneProducts(source.data().products),revision:1,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid});});$('copyDialog').close();toast(`${lineLabel(target)}へコピーしました`);}
  catch(error){$('copyError').textContent=report(error);}finally{setBusy(false);}
}
function bind(){
  document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
  document.querySelectorAll('[data-kind]').forEach(button=>button.addEventListener('click',()=>{state.kind=button.dataset.kind;document.querySelectorAll('[data-kind]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));renderGrid();}));
  $('department').addEventListener('change',()=>{renderLineOptions();selectLine();});$('line').addEventListener('change',selectLine);
  $('entrySearch').addEventListener('input',renderGrid);$('masterSearch').addEventListener('input',renderMaster);
  $('productGrid').addEventListener('click',event=>{const button=event.target.closest('[data-tap],[data-adjust]');if(!button)return;const id=button.dataset.tap||button.dataset.adjust;changeQuantity(id,(state.quantities[id]||0)+(button.dataset.tap?1:Number(button.dataset.delta)));});
  $('productGrid').addEventListener('change',event=>{if(event.target.matches('[data-quantity]'))changeQuantity(event.target.dataset.quantity,event.target.value===''?NaN:Number(event.target.value));});
  $('clearDraft').addEventListener('click',()=>{if(state.busy||state.pending||!confirm('選択中の数量をすべてクリアしますか？'))return;state.quantities={};persistDraft();renderGrid();updateSelection();});
  $('submit').addEventListener('click',submit);$('goMaster').addEventListener('click',()=>showView('master'));
  ['from','to'].forEach(id=>$(id).addEventListener('change',renderHistory));$('refreshHistory').addEventListener('click',renderHistory);
  $('newProduct').addEventListener('click',()=>openProduct());$('masterList').addEventListener('click',event=>{const button=event.target.closest('[data-edit]');if(button)openProduct(button.dataset.edit);});
  $('productForm').addEventListener('submit',saveProduct);$('productKind').addEventListener('change',updateKind);$('productFile').addEventListener('change',selectPhoto);
  $('serial').addEventListener('change',()=>{$('serial').value=serialKey($('serial').value);});
  $('addComponent').addEventListener('click',()=>{if(state.components.length>=30){toast('構成部品は30種類までです',true);return;}state.components.push({productId:'',quantity:1});renderComponents();});
  $('componentList').addEventListener('change',event=>{if(event.target.matches('[data-component]'))state.components[Number(event.target.dataset.component)].productId=event.target.value;if(event.target.matches('[data-component-qty]'))state.components[Number(event.target.dataset.componentQty)].quantity=Number(event.target.value);updateAssemblyCost();});
  $('componentList').addEventListener('click',event=>{const button=event.target.closest('[data-remove-component]');if(button){state.components.splice(Number(button.dataset.removeComponent),1);renderComponents();}});
  $('copyMaster').addEventListener('click',openCopy);$('copyForm').addEventListener('submit',copyCatalog);
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>{if(!state.busy)$(button.dataset.close).close();}));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();}));
  $('copyLink').addEventListener('click',async()=>{if(!state.line)return;try{await navigator.clipboard.writeText(new URL(`line_dropped_items.html?line=${state.line.id}`,location.href).href);toast('ライン専用URLをコピーしました');}catch{toast('URLをコピーできません。ブラウザのアドレス欄からコピーしてください',true);}});
  window.addEventListener('offline',()=>{$('connection').textContent='オフライン';});window.addEventListener('online',()=>{$('connection').textContent='接続済み';});
  window.addEventListener('beforeunload',event=>{if(state.busy){event.preventDefault();event.returnValue='';}});
}
async function boot(){
  bind();icons();const today=dateKey();$('from').value=today;$('to').value=today;renderAll();
  try{await setPersistence(auth,browserLocalPersistence);if(!auth.currentUser)await signInAnonymously(auth);
    const snap=await getDocs(collection(db,'masters','line','items'));const unique=new Map();
    for(const item of snap.docs){const data=item.data(),department=String(data.department||'').trim(),name=String(data.name||'').trim();if(!department||!name)continue;const id=await hash(department+'\n'+name);unique.set(id,{id,department,name});}
    state.lines=[...unique.values()].sort((a,b)=>a.department.localeCompare(b.department,'ja',{numeric:true})||a.name.localeCompare(b.name,'ja',{numeric:true}));
    const departments=[...new Set(state.lines.map(line=>line.department))];$('department').innerHTML='<option value="">部署を選択</option>'+departments.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');$('department').disabled=false;
    const preferred=new URLSearchParams(location.search).get('line')||localStorage.getItem('miyama.line-drop.line'),line=state.lines.find(item=>item.id===preferred);
    if(line){$('department').value=line.department;renderLineOptions(line.id);selectLine();}
    $('connection').textContent='接続済み';if(!state.lines.length)banner('異常履歴アプリのラインマスターにラインを登録してください');
  }catch(error){$('connection').textContent='接続できません';banner(report(error));}
}
boot();
