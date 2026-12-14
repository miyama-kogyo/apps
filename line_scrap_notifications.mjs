const vapid='BNH1bnwAyzRL9Ji-Q7fCItjkxhqcPi71wnJdkKg6ZjdlAU5lu897FfMxgi8Y2QQ1J3nITr1ZHHQij60u_ifUXtk';
const $=id=>document.getElementById(id);
const scope='./line_dropped_items.html';

export function setupNotifications({auth,lines,selectedLine,t}){
  const dialog=$('pushDialog'),fields=$('pushFields'),bell=$('openPush');
  let registration,subscription,busy=false;
  const status=(key,error=false)=>{
    $('pushStatus').textContent=t(key);
    $('pushStatus').classList.toggle('error',error);
  };
  async function request(action,selected){
    const token=await auth.currentUser.getIdToken();
    const res=await fetch('https://asia-northeast1-abnreport-fd733.cloudfunctions.net/lineScrapSettings',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({data:{action,subscription:subscription.toJSON(),lines:selected}})
    });
    if(!res.ok)throw Error('settings');
    return (await res.json()).result.lines;
  }
  function render(ids){
    const enabled=ids.length>0;
    bell.classList.toggle('enabled',enabled);
    $('pushTest').hidden=$('pushRemove').hidden=!enabled;
    $('pushSave').textContent=t(enabled?'保存':'通知をオン');
    status(enabled?'この端末の通知：オン':'この端末の通知：オフ');
    $('pushSearch').value='';
    const selected=new Set(enabled?ids:[selectedLine()?.id]);
    $('pushLines').replaceChildren(...lines.map(line=>{
      const label=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';box.value=line.id;box.checked=selected.has(line.id);
      label.append(box,line.department+' / '+line.name);
      return label;
    }));
  }
  async function run(action){
    if(busy)return;
    busy=true;fields.disabled=true;
    try{await action();}
    catch{status('通知設定に失敗しました。通信環境とブラウザの通知許可を確認してください',true);}
    finally{busy=false;fields.disabled=false;}
  }
  bell.disabled=false;
  bell.onclick=()=>run(async()=>{
    fields.hidden=true;dialog.showModal();status('読み込み中');
    const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    if(ios&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
      status('Safariからホーム画面に追加し、追加したアイコンから開いてください');return;
    }
    if(!isSecureContext||!navigator.serviceWorker||!window.PushManager||!window.Notification){
      status('このブラウザはプッシュ通知に対応していません',true);return;
    }
    registration=await navigator.serviceWorker.register('./line-scrap-sw.js',{scope});
    await navigator.serviceWorker.ready;
    subscription=await registration.pushManager.getSubscription();
    render(subscription?await request('load'):[]);
    fields.hidden=false;
    if(Notification.permission==='denied')status('ブラウザの設定で通知を許可してください',true);
  });
  $('pushSearch').oninput=event=>{
    const q=event.target.value.trim().toLowerCase();
    for(const label of $('pushLines').children)label.hidden=!label.textContent.toLowerCase().includes(q);
  };
  $('pushSave').onclick=()=>run(async()=>{
    const ids=Array.from($('pushLines').querySelectorAll('input:checked'),box=>box.value);
    if(!ids.length){status('ラインを選択してください',true);return;}
    if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted'){
      status('ブラウザの設定で通知を許可してください',true);return;
    }
    status('処理中...');
    const key=Uint8Array.from(atob(vapid.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    render(await request('save',ids));
    status('受信ラインを保存しました');
  });
  $('pushRemove').onclick=()=>run(async()=>{
    await request('remove');
    render([]);
    await subscription.unsubscribe();
    subscription=null;
  });
  $('pushTest').onclick=()=>run(async()=>{
    status('処理中...');await request('test');status('テスト送信を受け付けました');
  });
}
