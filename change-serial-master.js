(function(root){
  'use strict';
  const F=root.FirstArticle;
  const zipURL=typeof document==='object'?new URL('vendor/fflate-0.8.2.js',document.currentScript.src).href:null;
  const normalize=x=>String(x??'').normalize('NFKC').trim();
  // Only serial-number lookup may ignore a TR revision. The original SKU and QR stay intact.
  const basePart=key=>key.replace(/^([A-Z0-9]{6}-[A-Z0-9]{4})[A-Z]{1,2}$/,'$1');
  function indexRows(rows){
    const exact=new Map(),byBase=new Map();
    function add(index,key,record){
      if(!index.has(key))index.set(key,new Map());
      const group=index.get(key);
      if(!F.serialPattern.test(record.serial)){group.set('',null);return;}
      if(!group.has(record.serial))group.set(record.serial,record);
    }
    for(const row of rows){
      const key=F.partKey(row.B);
      if(!key)continue;
      const record={
        sku:normalize(row.B),serial:normalize(row.A).toUpperCase(),
        kind:normalize(row.J).slice(0,12),customer:normalize(row.G).slice(0,30),
        name:normalize(row.C).slice(0,40),line:row.line
      };
      add(exact,key,record);
      add(byBase,basePart(key),record);
    }
    if(!exact.size)throw Error('一覧表に照合できる品番がありません。');
    return {exact,byBase};
  }
  function resolve(row,master){
    if(row.pdfSerial)return {serial:row.pdfSerial,serialSource:'pdf',choices:[],revisionIgnored:false};
    if(!master)return {serial:'',serialSource:'unlinked',choices:[],revisionIgnored:false};
    const key=F.partKey(row.sku);
    const direct=master.index.exact.get(key);
    const group=direct||master.index.byBase.get(basePart(key));
    const choices=group&&!group.has('')?[...group.values()]:[];
    const serial=choices.length===1?choices[0].serial:'';
    return {serial,serialSource:serial?'auto':choices.length?'choose':group?'invalid':'absent',
      masterModified:master.modified,choices,revisionIgnored:!direct&&choices.length>0};
  }
  // OpenXML data only. No macros, external relationships, formula evaluation or network lookups.
  function xml(raw){
    if(!raw)throw Error('整理No一覧のシートを開けません。');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('未対応のExcel形式です。');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw Error('Excelのデータが破損しています。');
    return doc;
  }
  const nodes=(e,name)=>e.getElementsByTagNameNS('*',name);
  const rich=e=>Array.from(nodes(e,'t')).filter(x=>x.parentNode.localName!=='rPh').map(t=>t.textContent).join('');
  async function fileBytes(file){
    if(!file||!/^整理No一覧\.xlsx$/i.test(normalize(file.name))||!file.size||file.size>16*1024*1024)
      throw Error('共有フォルダーの「整理No一覧.xlsx」を選択してください。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const sha=await crypto.subtle.digest('SHA-256',bytes);
    return {bytes,hash:Array.from(new Uint8Array(sha),x=>x.toString(16).padStart(2,'0')).join('')};
  }
  async function parseExcel(file){
    const {bytes,hash}=await fileBytes(file);
    const {unzipSync}=await import(zipURL);
    let total=0;
    const picked=new Set();
    const read=names=>unzipSync(bytes,{filter(entry){
      if(!names.includes(entry.name))return false;
      total+=entry.originalSize;
      if(picked.has(entry.name)||total>32*1024*1024)throw Error('Excelの構成またはサイズを確認してください。');
      picked.add(entry.name);return true;
    }});
    const files=read(['xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/sharedStrings.xml']);
    const book=xml(files['xl/workbook.xml']);
    const tab=Array.from(nodes(book,'sheet')).find(x=>x.getAttribute('name')==='一覧表');
    const id=tab?.getAttribute('r:id');
    const link=Array.from(nodes(xml(files['xl/_rels/workbook.xml.rels']),'Relationship')).find(r=>r.getAttribute('Id')===id);
    const target=link?.getAttribute('Target')||'';
    if(!id||link?.getAttribute('TargetMode')==='External'||! /^(?:\/?xl\/)?worksheets\/sheet\d+\.xml$/.test(target))
      throw Error('「一覧表」シートを確認してください。');
    const name='xl/'+target.replace(/^\/?xl\//,'');
    const strings=files['xl/sharedStrings.xml']?Array.from(nodes(xml(files['xl/sharedStrings.xml']),'si'),rich):[];
    const sheet=xml(read([name])[name]);
    const rows=[];
    for(const r of nodes(sheet,'row')){
      const line=Number(r.getAttribute('r')),row={line};
      for(const c of nodes(r,'c')){
        const field=/^([ABCGJ])\d+$/.exec(c.getAttribute('r'))?.[1];
        if(!field)continue;
        const t=c.getAttribute('t'),v=nodes(c,'v')[0]?.textContent??'';
        if((field==='A'||field==='B')&&(nodes(c,'f').length||['e','b','d'].includes(t)))
          throw Error('一覧表の'+line+'行目の整理番号・品番を確認してください。');
        row[field]=t==='s'?strings[Number(v)]:t==='inlineStr'?rich(c):v;
      }
      if(line===1){
        if(normalize(row.A)!=='整理番号'||normalize(row.B)!=='品番'||normalize(row.C)!=='品名'||normalize(row.G)!=='メイン客先'||normalize(row.J)!=='号口号試')throw Error('一覧表の列見出しが変わっています。ファイルを確認してください。');
      }
      rows.push(row);
    }
    if(rows[0]?.line!==1)throw Error('一覧表の先頭行がありません。');
    return {index:indexRows(rows.slice(1)),hash,modified:new Date(file.lastModified).toISOString()};
  }

  // The decryption key stays on the workstation. Never send it or the Excel file to Firestore.
  async function connectKey(file){
    if(file.size!==32)throw Error('社内の「整理NoDB接続.key」を選択してください。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    try{
      const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
      return {mode:'cloud',id,key};
    }finally{bytes.fill(0);}
  }
  async function readCloud(access,request){
    if(!request||typeof DecompressionStream!=='function')throw Error('この画面ではDBを利用できません。Excelを選択してください。');
    const bytes=await request(access.id);
    if(!(bytes instanceof Uint8Array)||bytes.length<29||bytes.length>950000)throw Error('整理No.DBのデータを確認してください。');
    try{
      const packed=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
        additionalData:new TextEncoder().encode('changeSerialPrivate/v1')},access.key,bytes.subarray(12));
      const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
      const data=await new Response(stream).json();
      if(data.v!==1||!Array.isArray(data.rows)||!data.rows.length||data.rows.length>50000||
          !/^[a-f0-9]{64}$/.test(data.hash)||!Number.isFinite(Date.parse(data.modified)))throw Error();
      const rows=data.rows.map(([line,A,B,C,G,J])=>({line,A,B,C,G,J}));
      return {index:indexRows(rows),hash:data.hash,modified:data.modified,count:rows.length};
    }catch{throw Error('整理No.DBを復号できません。接続ファイルとDBの版を確認してください。');}
  }
  async function handleStore(action,value){
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('miyama-first-article-files',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('links');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('links',action==='get'?'readonly':'readwrite');
        const store=tx.objectStore('links');
        const req=action==='put'?store.put(value,'serial'):store[action]('serial');
        tx.oncomplete=()=>resolve(req.result);
        tx.onabort=()=>reject(tx.error);
      });
    }finally{db.close();}
  }
  function connection(request){
    let handle=null,once=null,cloud=null,persisted=false,latest=null;
    const ready=handleStore('get').then(stored=>{
      if(stored?.mode==='cloud')cloud=stored;
      else handle=stored||null;
      persisted=!!(cloud||handle);
    }).catch(()=>{});
    async function current(){
      if(handle){
        if(await handle.queryPermission({mode:'read'})!=='granted')throw Error('「再接続」でマスターの読取を許可してください。');
        return handle.getFile();
      }
      return once;
    }
    return {
      ready,
      get linked(){return !!(handle||once||cloud);},
      get cloud(){return !!cloud;},
      async linkCloud(file){
        await ready;
        const access=await connectKey(file),parsed=await readCloud(access,request);
        await handleStore('delete').catch(()=>{});
        cloud=access;handle=once=null;latest=parsed;persisted=false;
        try{await handleStore('put',cloud);persisted=true;}catch{}
        return latest;
      },
      get saved(){return persisted;},
      get canReconnect(){return !!handle;},
      get latest(){return latest;},
      async link(next,file){
        await ready;
        const parsed=await parseExcel(next?await next.getFile():file);
        await handleStore('delete').catch(()=>{});
        cloud=null;handle=next;once=file;latest=parsed;persisted=false;
        if(handle)try{await handleStore('put',handle);persisted=true;}catch{}
        return latest;
      },
      async reconnect(){
        if(!handle||await handle.requestPermission({mode:'read'})!=='granted')throw Error('読取許可を確認してください。');
        return this.refresh();
      },
      async forget(){
        await ready;
        cloud=null;handle=null;once=null;latest=null;
        if(persisted)await handleStore('delete');
        persisted=false;
      },
      async refresh(){
        await ready;latest=null;
        if(cloud){latest=await readCloud(cloud,request);return latest;}
        const file=await current();
        if(file)latest=await parseExcel(file);
        return latest;
      },
      async unchanged(){
        try{
          if(cloud)return !!latest&&latest.hash===(await readCloud(cloud,request)).hash;
          const file=await current();
          return !!(file&&latest&&latest.hash===(await fileBytes(file)).hash);
        }catch{return false;}
      }
    };
  }
  const api={resolve,indexRows,parseExcel,connection};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChangeSerialMaster=api;
})(globalThis);

