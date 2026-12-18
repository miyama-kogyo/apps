const $=id=>document.getElementById(id);
const stamp=row=>row.createdAt?.seconds!=null?row.createdAt:row.occurredAt;
const millis=row=>stamp(row)?.seconds*1000+Math.floor((stamp(row)?.nanoseconds||0)/1e6);
const payload=row=>({
  id:row.id,dateKey:row.dateKey,serialNo:row.serialNo,quantity:row.quantity,unitCostSen:row.unitCostSen,
  seconds:row.createdAt?.seconds??null,nanos:row.createdAt?.nanoseconds??null
});

export function createEntryLog({state,auth,t,locale,esc,safeUrl,money,count,lineLabel,setBusy,toast}){
  const list=$('historyList'),dialog=$('logConfirm'),all=$('logAll'),remove=$('logDelete');
  const checked=new Set();
  let scope='',rows=[],visible=[],pending=null;
  const totals=items=>count(items.reduce((n,r)=>n+r.quantity,0))+' · '+money(items.reduce((n,r)=>n+r.quantity*r.unitCostSen,0));
  const selected=()=>visible.filter(r=>checked.has(r.id));
  function sync(){
    const items=selected(),n=items.length;
    all.checked=n>0&&n===visible.length;
    all.indeterminate=n>0&&!all.checked;
    all.disabled=!visible.length||!state.eventsReady;
    remove.disabled=!n||n>100||!state.eventsReady;
    $('logSelection').textContent=n>100?t('一度に削除できるのは100件までです'):n?
      t('{count}件を選択中',{count:n})+' · '+totals(items):t('{count}件',{count:visible.length});
  }
  function markup(items,review=false){
    const fmt=new Intl.DateTimeFormat(locale(),{timeZone:'Asia/Tokyo',calendar:'gregory',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    return items.map(row=>{
      const ms=millis(row),time=Number.isFinite(ms)?fmt.format(ms):row.dateKey;
      const dateDiff=Number.isFinite(ms)&&new Date(ms+9*3600000).toISOString().slice(0,10)!==row.dateKey;
      const photo=safeUrl(row.photo?.url),tag=review?'div':'label';
      const box=review?'':`<input type="checkbox" value="${esc(row.id)}" ${checked.has(row.id)?'checked':''}>`;
      return `<${tag} class="log-row">${box}<span class="log-time">${esc(time)}${dateDiff?`<small>${t('対象日')} ${esc(row.dateKey)}</small>`:''}</span>
        <span class="log-part">${photo?`<img loading="lazy" alt="" src="${esc(photo)}">`:''}<span><strong>${esc(row.serialNo)}</strong><small>${esc(row.productName)}${row.kind==='assy'?' / Assy':''}</small></span></span>
        <span class="log-qty">${count(row.quantity)}</span><strong class="log-price">${money(row.quantity*row.unitCostSen)}</strong></${tag}>`;
    }).join('');
  }
  function filter(clear=false){
    if(clear)checked.clear();
    const date=$('logDate').value,q=$('logSearch').value.trim().toLowerCase();
    const direction=$('logOrder').value==='asc'?1:-1;
    visible=rows.filter(r=>(!date||r.dateKey===date)&&(!q||(r.serialNo+' '+r.productName).toLowerCase().includes(q)));
    visible.sort((a,b)=>direction*((millis(a)||0)-(millis(b)||0)||
      (stamp(a)?.nanoseconds||0)-(stamp(b)?.nanoseconds||0)||a.id.localeCompare(b.id)));
    const ids=new Set(visible.map(r=>r.id));
    for(const id of checked)if(!ids.has(id))checked.delete(id);
    list.innerHTML=markup(visible)||`<p class="empty">${t(!state.line?'ラインを選択してください':!state.eventsReady?'実績を読み込み中...':'この期間の登録はありません')}</p>`;
    if(clear)list.scrollTop=0;
    sync();
  }
  function render(records){
    const month=$('reportMonth').value,key=state.line?.id+':'+month;
    const changed=scope!==key;
    if(changed){scope=key;$('logSearch').value='';}
    rows=state.eventsReady?records:[];
    $('logCaption').textContent=lineLabel(state.line)+' / '+month;
    const date=changed?'':$('logDate').value;
    const dates=[...new Set(rows.map(r=>r.dateKey))].sort().reverse();
    if(date&&!dates.includes(date))dates.unshift(date);
    $('logDate').replaceChildren(new Option(t('すべて'),''),...dates.map(d=>new Option(d,d)));
    $('logDate').value=date;
    filter(changed);
  }
  $('jumpLog').onclick=()=>{$('entryLog').focus({preventScroll:true});$('entryLog').scrollIntoView({block:'start'});};
  $('logDate').onchange=()=>filter(true);
  $('logSearch').oninput=()=>filter(true);
  $('logOrder').onchange=()=>{filter();list.scrollTop=0;};
  list.onchange=event=>{
    const box=event.target;
    if(box.type!=='checkbox')return;
    if(box.checked)checked.add(box.value);else checked.delete(box.value);
    sync();
  };
  all.onchange=()=>{
    checked.clear();
    for(const box of list.querySelectorAll('input')){box.checked=all.checked;if(all.checked)checked.add(box.value);}
    sync();
  };
  remove.onclick=()=>{
    const items=selected();
    if(state.busy||!state.eventsReady||!items.length||items.length>100)return;
    // Freeze the exact IDs reviewed here; a live update must not expand this selection.
    pending={catalogId:state.line.id,month:$('reportMonth').value,items:items.map(payload)};
    $('logTotals').textContent=lineLabel(state.line)+' · '+t('{count}件',{count:items.length})+' · '+totals(items);
    $('logReview').innerHTML=markup(items,true);
    $('logError').textContent='';
    $('logCommit').disabled=false;dialog.showModal();$('logReview').scrollTop=0;
  };
  dialog.onclose=()=>{pending=null;};
  $('logCommit').onclick=async()=>{
    if(!pending||state.busy)return;
    const request=pending;
    setBusy(true);$('logCommit').disabled=$('logCancel').disabled=true;$('logError').textContent='';
    try{
      const token=await auth.currentUser.getIdToken();
      const response=await fetch('https://asia-northeast1-abnreport-fd733.cloudfunctions.net/deleteLineScrapItems',{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({data:request}),signal:AbortSignal.timeout(60000)
      });
      const body=await response.json();
      if(body.error?.status==='FAILED_PRECONDITION'){
        $('logError').textContent=t('登録内容が変わりました。選択し直してください');pending=null;return;
      }
      if(!response.ok||body.result?.deleted!==request.items.length)throw Error('Delete failed');
      checked.clear();filter();dialog.close();
      toast('{count}件を削除しました',false,{count:body.result.deleted});
    }catch{
      $('logError').textContent=t('削除結果を確認できません。通信状態と履歴を確認してください');
    }finally{
      setBusy(false);$('logCommit').disabled=!pending;$('logCancel').disabled=false;
    }
  };
  return {render};
}
