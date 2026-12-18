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
  // Read the two labelled cells on the notification, excluding the adjacent urgent-reason column.
  function joined(cells){
    const lines=[];
    for(const c of cells.slice().sort((a,b)=>b.y-a.y)){
      let line=lines.at(-1);
      if(!line||line[0].y-c.y>2.5){line=[];lines.push(line);}
      line.push(c);
    }
    return lines.map(line=>line.sort((a,b)=>a.x-b.x).map((c,i)=>{
      const prev=line[i-1];
      const space=prev&&c.x-prev.x-prev.w>1&&/[a-z0-9]$/i.test(prev.raw)&&/^[a-z0-9]/i.test(c.raw);
      return (space?' ':'')+c.raw;
    }).join('')).join('\n').trim();
  }
  const meaningful=s=>!!s&&!/^(?:[-ー―]+|変更(?:なし|無し)|同上|NOCHANGE)$/i.test(compact(s));
  function notification(cells){
    const title=cells.find(c=>/^内容[・/]?理由/.test(c.text));
    if(!title)return null;
    const right=cells.find(c=>c.x>title.x&&Math.abs(c.y-title.y)<5&&c.text.startsWith('緊急理由'));
    const below=(pattern,anchor)=>cells.find(c=>Math.abs(c.x-title.x)<8&&c.y<anchor.y&&anchor.y-c.y<50&&pattern.test(c.text));
    const body=below(/^内容(?:CONTENTS)?$/,title);
    const why=body&&below(/^理由(?:\(目的\))?(?:PURPOSE)?$/,body);
    const end=why&&below(/^影響を受ける品質特性/,why);
    if(!right||!end)return null;
    const pad=(title.y-body.y)*0.42;
    const field=(top,bottom)=>joined(cells.filter(c=>c.x>=Math.max(why.x+why.w,body.x+body.w)+1&&
      c.x<right.x-3&&c.y<=top.y+pad&&c.y>bottom.y+pad));
    const contents=field(body,why),reason=field(why,end);
    const header=cells.find(c=>/^連絡書NO/.test(c.text)&&c.y>title.y);
    const ids=header?cells.filter(c=>c.y<header.y&&header.y-c.y<20&&c.x>=header.x-2&&c.x<header.x+header.w+20&&/^[\dA-Z-]{2,20}$/.test(c.text)):[];
    return {contents:meaningful(contents)?contents:'',reason:meaningful(reason)?reason:'',id:ids.length===1?ids[0].text:''};
  }
  function changedPairs(cells,id){
    // Only supplement the notification from its own matching change table.
    if(!id||!cells.some(c=>c.text.startsWith('変更点一覧表')))return [];
    const no=cells.find(c=>/^工程変更連絡書NO/.test(c.text));
    if(!no||!cells.some(c=>c.text===id&&c.x>no.x+no.w&&Math.abs(c.y-no.y)<10))return [];
    const before=cells.find(c=>c.text==='変更前'&&c.y<no.y&&no.y-c.y<60);
    if(!before)return [];
    const after=cells.find(c=>c.text==='変更後'&&Math.abs(c.y-before.y)<4&&c.x>before.x);
    const stop=cells.find(c=>c.text.startsWith('注意点')&&c.y<before.y);
    if(!after||!stop)return [];
    const width=after.x+after.w/2-before.x-before.w/2;
    const left=before.x+before.w/2-width/2;
    const data=cells.filter(c=>c.y<before.y-4&&c.y>stop.y+5&&c.x>=left-1&&c.x<left+2*width-1&&
      !/^(?:BEFORE|AFTER)CHANGE$/.test(c.text));
    const changes=[];
    for(const y of [...new Set(data.map(c=>c.y))].sort((a,b)=>b-a)){
      const line=data.filter(c=>Math.abs(c.y-y)<2.5);
      const from=joined(line.filter(c=>c.x<left+width-1)),to=joined(line.filter(c=>c.x>=left+width-1));
      if(meaningful(from)&&meaningful(to)&&from!==to)changes.push('変更前：'+from+'\n変更後：'+to);
    }
    return [...new Set(changes)];
  }
  function describeChange(pages,answerPages){
    const forms=pages.filter(p=>answerPages.has(p)).map(notification).filter(Boolean);
    if(forms.length!==1)return '';
    const {contents,reason,id}=forms[0];
    const pairs=[...new Set(pages.flatMap(p=>changedPairs(p,id)))];
    return [contents&&'変更内容：'+contents,...pairs,reason&&'変更理由：'+reason].filter(Boolean).join('\n');
  }
  function parsePages(pages){
    const numbers=new Set(),parts=new Map(),answerPages=new Set();
    let missing=0,conflict=false;
    const tables=pages.map(page=>page.map(([text,x,y,w])=>({text:compact(text),raw:text.trim(),x,y,w})));
    tables.forEach((cells,i)=>{
      for(const header of cells.filter(c=>/^回答書NO/.test(c.text))){
        for(const c of cells)if(numberPattern.test(c.text)&&c.y<header.y&&header.y-c.y<55&&Math.abs(header.x+header.w/2-c.x-c.w/2)<70){numbers.add(c.text);answerPages.add(cells);}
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
        if(old?.serial&&serial&&old.serial!==serial)conflict=true;
        if(!old||(!right&&old.impact))parts.set(sku,{sku,serial:serial||old?.serial||'',name,impact:right,page:i+1});
        else if(!old.serial&&serial)old.serial=serial;
      }
      for(const col of columns){
        if(list.some(t=>Math.abs(t.x+t.w/2-col.x-col.w/2)<18&&serialPattern.test(t.text)&&!used.has(t)))missing++;
      }
    });
    if(numbers.size!==1)throw Error('回答書No.を1件に特定できません。TRの回答書を含む文字情報付きPDFを選択してください。');
    const rows=[...parts.values()].sort((a,b)=>Number(a.impact)-Number(b.impact));
    // Never issue from a partial list if the pairing is inconsistent.
    const listWarning=conflict?'同じ品番に複数の整理No.があります。':
      missing?'品番と整理No.の対応を確認できない行があります。':
      !rows.some(x=>!x.impact)?'対象品番リストを確認できませんでした。':'';
    return {number:[...numbers][0],content:describeChange(tables,answerPages),rows:listWarning?[]:rows,listWarning};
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
  const qcNote='社内用／品管で初品エフ照合\n品管OKで照合完了';
  function labelNote(item){
    return item.firstArticle&&item.boxLabelNote==='社内用／初品エフ照合必須\n物流Gで照合後に切替便を記録'?qcNote:item.boxLabelNote;
  }
  async function matchesLabel(item,sku){
    const a=item.firstArticle,key=partKey(sku);
    return !!(a&&key&&item.serialNo===a.serial&&await checkHash(a,'part',key.replace('-',''))===a.partHash);
  }
  async function masterLabel(item,master){
    if(!master)return null;
    for(const [sku,group] of master.index.exact){
      const row=group.get(item.serialNo);
      if(row&&await matchesLabel(item,sku))return {sku,name:row.name};
    }
    return null;
  }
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
      if(r.serialSource==='manual')a.serialSource='manual';
      a.numberHash=await checkHash(a,'number',number);
      a.partHash=await checkHash(a,'part',r.sku.replace('-',''));
      return {id,data:{...data,serialNo:r.serial,lineName:r.line||data.lineName,firstArticle:a,deliveryTrackingEnabled:true,
        logisticsInstructionSelections:[...new Set([...(data.logisticsInstructionSelections||[]),'エフ添付'])],
        boxLabelTitle:'工変初品',boxLabelNote:qcNote}};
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
  // Older records may still be waiting for a second scan after a successful QC check.
  function complete(a){
    if(a?.v!==1||!['waiting','released'].includes(a.phase)||!a.qc?.who)return false;
    if(a.ship)return a.phase==='released'&&!!a.make?.lotHash&&!!a.ship.who&&a.ship.who!==a.qc.who;
    return !!a.qc.at&&Array.isArray(a.history)&&a.history.some(e=>
      e.role==='qc'&&e.result==='OK'&&e.who===a.qc.who&&e.at===a.qc.at);
  }
  function status(a){
    if(a.phase==='hold')return '保留・是正待ち';
    if(complete(a))return '品管OK・照合完了';
    return a.qc||a.phase==='released'?'照合履歴を確認':'品管待ち';
  }
  async function transition(item,rev,input){
    const a=item.firstArticle,role=input.role,who=clean(input.who);
    if(!a||a.v!==1||a.rev!==rev||item.serialNo!==a.serial||item.deliveryTrackingEnabled!==true)throw Error('登録情報が変わりました。〇初QRを読み直してください。');
    if(!who||who.length>40||!['qc','reset'].includes(role))throw Error('担当と氏名を確認してください。');
    if(complete(a)||item.deliverySwitch)throw Error('照合済みです。');
    if(a.phase==='hold'?role!=='reset':(role!=='qc'||a.phase!=='waiting'||a.qc))throw Error('照合状態を確認してください。保留時は是正を記録してください。');
    const b={...a,rev:a.rev+1};
    const at=new Date().toISOString(),event={role,who,at,result:'OK'};
    if(role==='reset'){
      const reason=String(input.reason||'').trim();
      if(!reason||reason.length>120)throw Error('是正内容を120文字以内で記入してください。');
      event.reason=reason;b.phase='waiting';delete b.qc;delete b.make;
    }else{
      const number=compact(input.number);
      if(!number)throw Error('初品エフの工変No.を入力してください。');
      if(await checkHash(a,'number',number)!==a.numberHash){
        event.result='工変No.不一致';b.phase='hold';delete b.qc;delete b.make;
      }else{
        b.qc={who,at};b.phase='released';
      }
    }
    b.history=[...a.history,event];
    return b;
  }
  function handoverNote(who,readAt){
    const jst=new Date(Date.parse(readAt)+9*3600000).toISOString().slice(0,19).replace(/-/g,'/').replace('T',' ');
    return 'エフ引き渡し日時　'+jst+'（日本時間）　品管　'+who;
  }
  function verificationPatch(item,next,readAt){
    const event=next.history.at(-1);
    if(event.role!=='qc'||event.result!=='OK')return {firstArticle:next};
    // A scan is provisional until the number on the actual slip matches.
    const note=handoverNote(event.who,readAt);
    const history=[...next.history.slice(0,-1),{...event,readAt}];
    return {
      firstArticle:{...next,qc:{...next.qc,readAt},history},
      remarks:[item.remarks,note].filter(Boolean).join('\n')
    };
  }
  const api={partKey,serialPattern,parsePages,readPdf,prepare,issue,roles,complete,labelNote,matchesLabel,masterLabel,status,transition,handoverNote,verificationPatch};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FirstArticle=api;
})(globalThis);

