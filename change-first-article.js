(function(root){
  'use strict';
  const assetBase=typeof document==='object'?new URL('vendor/',document.currentScript.src):null;
  const clean=value=>String(value??'').normalize('NFKC').trim().toUpperCase();
  const compact=value=>clean(value).replace(/\s+/g,'');
  const part=value=>compact(value).replace(/[‐‑‒–—−ー]/g,'-');
  const partPattern=/^[A-Z0-9]{6}-[A-Z0-9]{4,6}$/;
  const serialPattern=/^(?=.{4,8}$)(?=.*\d)[A-Z0-9]+(?:-[A-Z0-9]+)?$/;
  function partKey(value){
    const text=part(value).replace(/^([A-Z0-9]{6})([A-Z0-9]{4,6})$/,'$1-$2');
    return partPattern.test(text)?text:'';
  }
  const numberPattern=/^Q\d{2}[A-Z0-9]\d{2}$/;
  function parsePages(pages){
    const numbers=new Set(),parts=new Map();
    let missing=0;
    pages.forEach((page,i)=>{
      const cells=page.map(([text,x,y,w])=>({text:compact(text),raw:text.trim(),x,y,w}));
      for(const header of cells.filter(c=>/^回答書NO/.test(c.text))){
        for(const c of cells)if(numberPattern.test(c.text)&&c.y<header.y&&header.y-c.y<55&&Math.abs(header.x+header.w/2-c.x-c.w/2)<70)numbers.add(c.text);
      }
      const head=cells.find(c=>c.text==='工程変更品番'||c.text==='対象品番');
      if(!head)return;
      const columns=cells.filter(c=>/^整理NO\.?$/.test(c.text)&&Math.abs(c.y-head.y)<5).sort((a,b)=>a.x-b.x);
      const impact=cells.find(c=>c.text.includes('影響')&&c.text.includes('品番')&&Math.abs(c.y-head.y)<5);
      // A TR list may omit either or both serial-number columns.
      const mid=impact?(head.x+head.w/2+impact.x+impact.w/2)/2:Infinity;
      const rightCol=impact&&columns.find(t=>t.x>head.x+head.w&&t.x<impact.x);
      const leftCol=columns.find(t=>t.x<head.x);
      const split=rightCol?rightCol.x-10:mid;
      const list=cells.filter(c=>c.y<head.y-5).sort((a,b)=>b.y-a.y);
      const used=new Set();
      for(const c of list){
        const sku=partKey(c.text);
        if(!sku)continue;
        const right=c.x>=split,col=right?rightCol:leftCol,heading=right?impact:head;
        // Keep descriptions, document numbers and serial values out of the SKU column.
        if(Math.abs(c.x+c.w/2-heading.x-heading.w/2)>Math.max(55,heading.w))continue;
        const row=list.filter(t=>Math.abs(t.y-c.y)<2.6&&(t.x>=split)===right).sort((a,b)=>a.x-b.x);
        const candidates=col?row.filter(t=>t.x<c.x&&Math.abs(t.x+t.w/2-col.x-col.w/2)<20&&!/^[-ー―]+$/.test(t.text)):[];
        if(candidates.length>1||candidates.length&&(!serialPattern.test(candidates[0].text)||used.has(candidates[0]))){missing++;continue;}
        const serial=candidates[0]?.text||'';
        if(serial)used.add(candidates[0]);
        const name=row.filter(t=>t.x>=c.x+c.w-2&&(!right&&impact?t.x<mid:true)).map(t=>t.raw).join(' ').slice(0,80);
        const old=parts.get(sku);
        if(old?.serial&&serial&&old.serial!==serial)throw Error(sku+' に複数の整理No.があります。原本を確認してください。');
        if(!old||(!right&&old.impact))parts.set(sku,{sku,serial:serial||old?.serial||'',name,impact:right,page:i+1});
        else if(!old.serial&&serial)old.serial=serial;
      }
      for(const col of columns){
        if(list.some(t=>Math.abs(t.x+t.w/2-col.x-col.w/2)<18&&serialPattern.test(t.text)&&!used.has(t)))missing++;
      }
    });
    if(numbers.size!==1)throw Error('回答書No.を1件に特定できません。TRの回答書を含む文字情報付きPDFを選択してください。');
    if(missing)throw Error('品番と整理No.を一対一で読み取れない行があります。原本の一覧を確認してください。');
    const rows=[...parts.values()].sort((a,b)=>Number(a.impact)-Number(b.impact));
    if(!rows.some(x=>!x.impact))throw Error('工程変更品番が載った対象品番リストを確認できません。');
    return {number:[...numbers][0],rows};
  }
  async function readPdf(file){
    if(file.size>32*1024*1024)throw Error('32MB以下のPDFを選択してください。');
    const lib=await import(new URL('pdf-5.4.624.js',assetBase));
    lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker-5.4.624.js',assetBase).href;
    if(location.protocol==='file:')await import(lib.GlobalWorkerOptions.workerSrc);
    const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false});
    try{
      const pdf=await task.promise,pages=[];
      if(pdf.numPages>100)throw Error('100ページ以下のPDFを選択してください。');
      for(let i=1;i<=pdf.numPages;i++){
        const page=await pdf.getPage(i);
        const text=await page.getTextContent();
        pages.push(text.items.filter(e=>e.str?.trim()).map(e=>[e.str,e.transform[4],e.transform[5],e.width]));
        page.cleanup();
      }
      return parsePages(pages);
    }finally{await task.destroy();}
  }
  async function digest(str){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
    return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  }
  const checkHash=(a,field,value)=>digest(a.salt+'|'+field+'|'+value);
  async function prepare(number,rows,data){
    if(!numberPattern.test(number)||!rows.length||rows.length>100||rows.length!==new Set(rows.map(r=>r.sku)).size)throw Error('工変No.と選択品番（1～100件）を確認してください。');
    const batchId=crypto.randomUUID();
    return Promise.all(rows.map(async(r,index)=>{
      if(!partPattern.test(r.sku)||!serialPattern.test(r.serial))throw Error('品番・整理No.が不正です。');
      const id='tr_'+(await digest('TR|'+number+'|'+r.sku)).slice(0,32);
      const a={v:1,batchId,index,impact:r.impact,sourcePage:r.page,serial:r.serial,salt:crypto.randomUUID(),rev:0,phase:'waiting',history:[]};
      if(r.serialSource==='auto'||r.serialSource==='choice'){
        a.serialSource=r.serialSource;
        a.masterModified=r.masterModified;
      }
      a.numberHash=await checkHash(a,'number',number);
      a.partHash=await checkHash(a,'part',r.sku.replace('-',''));
      return {id,data:{...data,serialNo:r.serial,lineName:r.line||data.lineName,firstArticle:a,deliveryTrackingEnabled:true,
        logisticsInstructionSelections:[...new Set([...(data.logisticsInstructionSelections||[]),'エフ添付'])],
        boxLabelTitle:'工変初品',boxLabelNote:'社内用／初品エフ照合必須\n物流Gで照合後に切替便を記録'}};
    }));
  }
  async function issue(db,doc,runTransaction,records){
    const refs=records.map(r=>doc(db,'changepoints',r.id));
    await runTransaction(db,async tx=>{
      const existing=await Promise.all(refs.map(ref=>tx.get(ref)));
      const conflict=existing.flatMap((s,i)=>s.exists()?[records[i].data.serialNo]:[]);
      if(conflict.length)throw Error('同じ工変No.・品番の登録があります（整理No. '+conflict.join('、')+'）。履歴を確認し重複分を外してください。今回の一括発行は全件中止しました。');
      refs.forEach((ref,i)=>tx.set(ref,records[i].data));
    });
    return records.map(r=>({...r.data,_id:r.id,docType:'changepoint',createdAt:new Date()}));
  }
  const roles={qc:'品管',make:'製造',ship:'物流G',reset:'是正確認'};
  function status(a){
    if(a.phase==='hold')return '保留・是正待ち';
    if(a.phase==='released')return '物流G照合済';
    if(a.qc&&a.make)return '物流G待ち';
    return a.qc?'製造待ち':a.make?'品管待ち':'品管・製造待ち';
  }
  async function transition(item,rev,input){
    const a=item.firstArticle,role=input.role,who=clean(input.who);
    if(!a||a.v!==1||a.rev!==rev||item.serialNo!==a.serial||item.deliveryTrackingEnabled!==true)throw Error('登録情報が変わりました。〇初QRを読み直してください。');
    if(!who||who.length>40||!Object.hasOwn(roles,role))throw Error('担当と氏名を確認してください。');
    if(a.phase==='released'||item.deliverySwitch)throw Error('照合済みです。');
    if((a.phase==='hold')!==(role==='reset'))throw Error('保留時は是正を記録してください。');
    const b={...a,rev:a.rev+1};
    const at=new Date().toISOString(),event={role,who,at,result:'OK'};
    if(role==='reset'){
      const reason=String(input.reason||'').trim();
      if(!reason||reason.length>120)throw Error('是正内容を120文字以内で記入してください。');
      event.reason=reason;b.phase='waiting';delete b.qc;delete b.make;
    }else{
      if(a[role])throw Error('この工程は照合済みです。');
      if(role==='ship'){
        if(!a.qc||!a.make)throw Error('品管・製造の両方の確認が必要です。');
        if(compact(who)===compact(a.qc.who))throw Error('物流Gは品管と別の担当者が照合してください。');
      }
      const number=compact(input.number),sku=part(input.sku).replace(/-/g,''),lot=clean(input.lot);
      if((role!=='make'&&!number)||(role!=='qc'&&(!sku||!lot||lot.length>80)))throw Error('現物の照合項目を入力してください。');
      const errors=[];
      if(role!=='make'&&await checkHash(a,'number',number)!==a.numberHash)errors.push('工変No.');
      if(role!=='qc'&&await checkHash(a,'part',sku)!==a.partHash)errors.push('品番');
      if(role==='ship'&&await checkHash(a,'lot',lot)!==a.make.lotHash)errors.push('ロット');
      if(errors.length){
        event.result=errors.join('・')+'不一致';b.phase='hold';delete b.qc;delete b.make;
      }else{
        b[role]={who,at};
        if(role==='make')b.make.lotHash=await checkHash(a,'lot',lot);
        if(role==='ship')b.phase='released';
      }
    }
    b.history=[...a.history,event];
    return b;
  }
  const api={partKey,serialPattern,parsePages,readPdf,prepare,issue,roles,status,transition};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FirstArticle=api;
})(globalThis);

