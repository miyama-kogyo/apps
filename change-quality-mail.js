(function(root){
  'use strict';
  const ADMIN_EMAILS=['motsu922@icloud.com','miyama.firebase@gmail.com'];
  function email(value){
    const result=String(value||'').trim().toLowerCase();
    if(result.length>254||! /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@miyama-unitec\.co\.jp$/.test(result))throw Error('社内メールアドレスを1件入力してください。');
    return result;
  }
  function validate(data){
    if(!data||!Array.isArray(data.recipients)||data.recipients.length>50||!Number.isInteger(data.revision)||data.revision<1)throw Error('配信設定の形式が不正です。');
    const recipients=data.recipients.map(email);
    if(new Set(recipients).size!==recipients.length)throw Error('配信先が重複しています。');
    return {...data,recipients};
  }
  function allowed(user){return !!user?.emailVerified&&ADMIN_EMAILS.includes((user.email||'').toLowerCase());}
  function create({firebaseConfig,initializeApp,getAuth,getFirestore,setPersistence,inMemoryPersistence,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged,doc,getDocFromServer,runTransaction,serverTimestamp}){
    const section=document.getElementById('masterQualityMail'),list=document.getElementById('qualityMailList'),status=document.getElementById('qualityMailStatus');
    const input=document.getElementById('qualityMailEmail'),form=document.getElementById('qualityMailForm'),login=document.getElementById('qualityMailLogin'),logout=document.getElementById('qualityMailLogout'),reload=document.getElementById('qualityMailReload');
    let session=null,busy=false,ready=false,generation=0;
    function controls(){
      const admin=allowed(session?.auth.currentUser);
      form.hidden=!admin;list.hidden=!admin;logout.hidden=!session?.auth.currentUser;login.hidden=admin;
      section.querySelectorAll('button,input').forEach(x=>{x.disabled=busy;});
      input.disabled=busy||!ready;document.getElementById('qualityMailAdd').disabled=busy||!ready;
      reload.hidden=!admin;
    }
    function clear(){generation++;ready=false;list.replaceChildren();input.value='';controls();}
    async function getSession(){
      if(session)return session;
      const app=initializeApp(firebaseConfig,'changepoint-quality-mail-admin');
      const auth=getAuth(app),db=getFirestore(app);
      session={auth,reference:doc(db,'unplannedQualityPrivate','settings'),db};
      await setPersistence(auth,inMemoryPersistence);
      onAuthStateChanged(auth,user=>{clear();if(!user)status.textContent='配信先の編集には管理者ログインが必要です。';});
      return session;
    }
    function render(data){
      list.replaceChildren();
      if(!data.recipients.length){const p=document.createElement('p');p.textContent='配信先なし（通知停止）';list.append(p);}
      data.recipients.forEach(address=>{
        const row=document.createElement('div');row.className='quality-mail-row';
        const label=document.createElement('span');label.textContent=address;
        const remove=document.createElement('button');remove.type='button';remove.className='btn-small btn-delete';remove.textContent='削除';remove.setAttribute('aria-label',address+'を通知先から削除');
        remove.addEventListener('click',()=>{if(confirm(address+' を通知先から削除しますか？'))change(address,false);});
        row.append(label,remove);list.append(row);
      });
    }
    async function load(){
      if(busy||!allowed(session?.auth.currentUser))return;
      const token=generation;busy=true;ready=false;controls();status.textContent='読み込み中…';
      try{
        const snap=await getDocFromServer(session.reference);
        if(token!==generation||!allowed(session.auth.currentUser))return;
        if(!snap.exists())throw Error('配信設定が初期登録されていません。');
        render(validate(snap.data()));ready=true;status.textContent='';
      }catch(error){if(token===generation){list.replaceChildren();status.textContent='読み込めませんでした。'+error.message;}}
      finally{busy=false;controls();}
    }
    async function change(value,add){
      if(busy||!ready||!allowed(session?.auth.currentUser))return;
      const token=generation,uid=session.auth.currentUser.uid;busy=true;controls();status.textContent='保存中…';
      try{
        const address=email(value);
        const result=await runTransaction(session.db,async tx=>{
          if(!allowed(session.auth.currentUser)||session.auth.currentUser.uid!==uid)throw Error('管理者ログインを確認してください。');
          const snap=await tx.get(session.reference);
          if(!snap.exists())throw Error('配信設定がありません。再読み込みしてください。');
          const data=validate(snap.data());
          if(add&&data.recipients.includes(address))throw Error('登録済みのメールアドレスです。');
          if(!add&&!data.recipients.includes(address))throw Error('すでに削除されています。再読み込みしてください。');
          const recipients=add?[...data.recipients,address]:data.recipients.filter(x=>x!==address);
          if(recipients.length>50)throw Error('配信先は50件までです。');
          tx.update(session.reference,{recipients,revision:data.revision+1,updatedBy:uid,updatedAt:serverTimestamp()});
          return {...data,recipients,revision:data.revision+1};
        });
        if(token!==generation||!allowed(session.auth.currentUser))return;
        render(result);if(add)input.value='';status.textContent=result.recipients.length?'保存しました。次回の通知から反映されます。':'配信先をすべて削除しました。通知は停止します。';
      }catch(error){if(token===generation)status.textContent='保存できませんでした。'+error.message;}
      finally{busy=false;controls();}
    }
    login.addEventListener('click',async()=>{
      if(busy)return;
      if(location.protocol==='file:'){status.textContent='管理者ログインは公開版で行ってください。';document.getElementById('qualityMailHosted').hidden=false;return;}
      busy=true;controls();status.textContent='管理者ログイン中…';
      try{
        const s=await getSession(),provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
        const result=await signInWithPopup(s.auth,provider);
        if(!allowed(result.user)){await signOut(s.auth);throw Error('このアカウントには通知先の管理権限がありません。');}
      }catch(error){status.textContent='ログインできませんでした。'+error.message;}
      finally{busy=false;controls();}
      if(allowed(session?.auth.currentUser))await load();
    });
    logout.addEventListener('click',async()=>{if(busy)return;await signOut(session.auth);clear();status.textContent='ログアウトしました。';});
    reload.addEventListener('click',load);
    form.addEventListener('submit',event=>{event.preventDefault();change(input.value,true);});
    controls();
    return {show(){controls();if(allowed(session?.auth.currentUser))load();}};
  }
  const api={create,normalizeEmail:email,validateSettings:validate,isAdmin:allowed};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ChangeQualityMail=api;
})(typeof globalThis==='undefined'?this:globalThis);
