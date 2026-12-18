(function(root){
  'use strict';
  const base=new URL('vendor/',document.currentScript.src);
  const $=id=>document.getElementById(id);
  const F=root.FirstArticle;
  const esc=s=>String(s??'').replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
  const btn=(id,text)=>'<button type="button" id="'+id+'">'+text+'</button>';
  const modal=(id,title,body)=>{
    const dialog=document.createElement('dialog');
    dialog.id=id;dialog.className='fa-panel fa-dialog';
    dialog.innerHTML='<div class="fa-head"><strong>'+title+'</strong>'+btn(id+'Close','閉じる')+'</div>'+body;
    document.body.appendChild(dialog);
    $(id+'Close').onclick=()=>dialog.close();
    return dialog;
  };
  const style=document.createElement('style');
  style.textContent=`
  .fa-panel{background:#f5faf9;color:#193c3a;border:1px solid #a8ccc5;border-radius:10px;padding:16px;margin:12px 0 18px;font:14px/1.6 "Yu Gothic",Meiryo,sans-serif;overflow-wrap:anywhere;min-width:0}
  .fa-panel [hidden]{display:none!important}
  #faImport{padding:0;margin:0 0 14px;border-radius:6px;border-color:#d1dfd9;background:#f8faf9}
  #faFold>summary{padding:9px 13px;cursor:pointer;color:#295348;font-weight:600;line-height:1.5;border-radius:6px}
  #faFold>summary:hover,#faFold>summary:focus-visible{background:#e7f2ed}
  #faFold>summary::marker{color:#36715e}
  #faFoldState{font-size:12px;margin-left:8px;color:#146457}
  #faFold>div{border-top:1px solid #d1dfd9;padding:12px}
  #faFold .fa-actions{display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between}
  #faFold .fa-actions p{flex:1 1 300px;margin:0}
  .fa-panel p{margin:.45em 0}.fa-head,.fa-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .fa-head{justify-content:space-between}.fa-head strong{font-size:17px}
  .fa-panel button,.fa-panel a{background:white;color:#125b53;border:1px solid #84b2a8;border-radius:6px;padding:7px 12px;cursor:pointer;font:inherit;font-weight:700;text-decoration:none;display:inline-block}
  .fa-panel button:hover,.fa-panel button:focus{background:#e1f2ee}
  .fa-panel button:disabled{opacity:.5;cursor:wait}
  .fa-panel #faChoose,.fa-panel #faSubmit,.fa-panel #faLabels,.fa-panel #faOpen{background:#115b54;color:white}
  .fa-panel .fa-scroll{overflow:auto;max-height:310px;background:white;border:1px solid #c6ded8;margin:10px 0;border-radius:6px}
  .fa-panel table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:14px;text-align:left}
  .fa-panel th,.fa-panel td{background:white;color:#193c3a;text-align:left;padding:6px 9px;border-bottom:1px solid #dcebe8}
  .fa-panel th{position:sticky;top:0;background:#e2f0ed;z-index:1}
  .fa-panel tr:has(:checked) td{background:#f2f9f6}
  .fa-panel input:not([type=checkbox]),.fa-panel select{font:inherit;color:#142c2a;background:white;padding:8px;width:100%;min-width:0;border:1px solid #9fbab6;border-radius:5px}
  .fa-panel input[type=checkbox]{appearance:auto;width:19px;height:19px;accent-color:#146457;vertical-align:middle}
  .fa-panel td input:not([type=checkbox]){width:135px;padding:4px}
  .fa-panel label{display:block;margin:8px 0;color:inherit;font-weight:600}
  .fa-panel [role=alert],.fa-panel .fa-stop{color:#a32914;font-weight:700}
  .fa-panel .fa-master{border-block:1px solid #c5ddd7;padding:9px 0;margin:8px 0}
  .fa-panel .fa-master small{display:block;color:#406461}
  .fa-panel .fa-master button{padding:4px 10px;font-size:13px}
  .fa-panel tr.fa-issue td{background:#fff4d9!important}
  .fa-panel .fa-from{display:block;font-size:12px;color:#376658}
  .fa-panel td select{max-width:280px;font-size:13px;padding:5px}
  .fa-panel td .fa-stop{font-size:13px}
  .fa-panel .fa-tag{background:#d8efe8;color:#0a5449;padding:3px 8px;border-radius:4px;font-weight:700}
  dialog.fa-dialog{position:fixed;inset:0;margin:auto;padding:20px;width:min(570px,96vw);max-height:90dvh;overflow:auto;text-align:left}
  .fa-dialog::backdrop{background:#09221f88}
  #faScan #faCamera{background:#115b54;color:#fff;border-color:#115b54;flex:1}
  #faScan #faCamera[aria-expanded=true]{background:white;color:#962f1d;border-color:#bb756b}
  #faCameraPanel{text-align:center;margin-top:10px}
  #faCameraPanel select{margin-bottom:8px}
  #faCameraPanel .fa-lens{position:relative;overflow:hidden;border-radius:8px;width:min(100%,350px,45vh);margin:auto;aspect-ratio:1;background:#142c2a}
  #faCameraPanel .fa-lens:after{content:"";position:absolute;inset:8%;border:2px solid #fff;border-radius:8px;box-shadow:0 0 0 100vmax #001b1c55;pointer-events:none}
  #faVideo{display:block;object-fit:cover;width:100%;height:100%}
  #faScan #faManual{margin-top:10px}
  @media(max-width:580px){.fa-panel{padding:10px}.fa-panel th,.fa-panel td{padding:6px}.fa-panel .fa-name{display:none}}
  `;
  document.head.appendChild(style);
  function setup(api){
    if(!F)return null;
    const serial=$('planSerialNo'),delivery=$('planDeliveryRequired');
    const panel=$('faImport');
    panel.innerHTML=`<details id="faFold">
      <summary>TR 工程変更連絡書の取り込み（任意）<span id="faFoldState" role="status"></span></summary>
      <div><div class="fa-actions">
      <p>回答書と対象品番リストを含むPDFから、品番ごとに変化点と〇初QRを発行します。PDFは端末内で読み取ります。</p>
      <div class="fa-row">${btn('faChoose','PDFを取り込む')}<input id="faPdf" type="file" accept=".pdf,application/pdf" hidden>
      <a id="faOriginal" target="_blank" rel="noopener" hidden>原本を見る</a>${btn('faClear','取込解除')}</div></div>
      <div class="fa-master" id="faMasterArea">
        <div class="fa-row"><b>整理No.の自動補完</b>${btn('faLink','整理No一覧.xlsx を選択')}${btn('faReconnect','再接続')}${btn('faUnlink','連携解除')}
          <input type="file" id="faMasterFile" accept=".xlsx" hidden>
        </div>
        <small id="faMasterHelp">PDFに整理No.がない場合は、社内の「整理No一覧.xlsx」を指定してください。</small>
        <small>品番の完全一致を優先し、該当がなければ末尾の改訂符号（英字1～2文字）を除いて整理No.を検索します。</small>
        <span id="faMasterState" role="status"></span><div id="faMasterError" role="alert"></div>
      </div>
      <div id="faInfo" role="status"></div><div id="faError" role="alert"></div>
      <div id="faList" hidden>
      <div class="fa-row">${btn('faTargets','対象を全選択')}${btn('faNone','すべて解除')}<strong id="faCount"></strong></div>
      <div class="fa-row"><span id="faSummary" role="status"></span>${btn('faNextMissing','未確定の行へ')}</div>
      <div class="fa-scroll"><table><thead><tr><th>発行</th><th>区分</th><th>品番</th><th>整理No.</th><th class="fa-name">品名</th><th>個別ライン</th></tr></thead><tbody id="faRows"></tbody></table></div>
      <p>影響品番は必要な行のみ選択してください。個別ラインが空欄の行は下の対象ラインを使います。工程・日程・承認経路は共通です。</p>
      <label><input type="checkbox" id="faVerified"> 原本の回答書No.と、選択した品番・整理No.の組み合わせを確認しました</label>
      </div></div></details>`;
    const fold=$('faFold'),foldState=$('faFoldState');
    let source=null,original=null,busy=false,invalid=false,blob='',saving=false;
    const picked=()=>!source?[]:source.rows.filter(x=>x.selected);
    const M=root.ChangeSerialMaster;
    const connection=M?.connection();
    if(panel.dataset.masterPath){
      $('faMasterHelp').textContent='初回はこのファイルを指定してください　'+panel.dataset.masterPath+'　';
      const copy=document.createElement('button');copy.type='button';copy.textContent='パスをコピー';
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(panel.dataset.masterPath);copy.textContent='コピーしました';}
        catch{copy.textContent='表示中のパスを選択してコピーしてください';}
      };
      $('faMasterHelp').appendChild(copy);
    }
    const masterStatus=()=>{
      $('faReconnect').hidden=!connection?.canReconnect;
      $('faUnlink').hidden=!connection?.linked;
      $('faLink').textContent=connection?.linked?'ファイルを変更':'整理No一覧.xlsx を選択';
      const stamp=connection?.latest?.modified;
      $('faMasterState').textContent=!connection?'読取機能を読み込めません。画面を更新してください。':
        connection.linked?(connection.saved?'参照先を保存済み':'この画面でのみ連携中')+
        (stamp?'　ファイル更新 '+new Date(stamp).toLocaleString('ja-JP'):'　PDFの空欄を補完するときに読み取ります。'):'未連携';
    };
    const setBusy=flag=>{
      busy=flag;
      for(const id of ['faChoose','faClear','faLink','faUnlink','faReconnect'])$(id).disabled=flag;
      $('faList').inert=flag;
    };
    if(!connection)$('faLink').hidden=true;
    masterStatus();connection?.ready.then(masterStatus);
    const masterError=error=>{
      $('faMasterError').textContent='マスターを確認できません。'+(error.name==='Error'?error.message:'共有フォルダーへの接続を確認し、ファイルを選び直してください。');
    };
    async function changeLink(action){
      if(busy||saving||!connection)return;
      setBusy(true);$('faMasterError').textContent='';
      try{
        $('faMasterState').textContent='マスターを確認しています…';
        await action();
        if(source)applyMaster(connection.latest);
      }catch(error){
        if(error.name!=='AbortError'){
          await connection.forget().catch(()=>{});
          if(source)applyMaster(null);
          masterError(error);
        }
      }finally{masterStatus();setBusy(false);}
    }
    $('faLink').onclick=()=>{
      if(!root.showOpenFilePicker){$('faMasterFile').click();return;}
      changeLink(async()=>{
        let handle;
        try{
          [handle]=await root.showOpenFilePicker({id:'miyama-serial',multiple:false,types:[{description:'整理No一覧.xlsx',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx']}}]});
        }catch(error){
          if(error.name==='AbortError')throw error;
          $('faMasterFile').click();return;
        }
        await connection.link(handle,null);
      });
    };
    $('faMasterFile').onchange=e=>{
      const file=e.target.files[0];e.target.value='';
      if(file)changeLink(()=>connection.link(null,file));
    };
    $('faReconnect').onclick=()=>changeLink(()=>connection.reconnect());
    $('faUnlink').onclick=()=>changeLink(()=>connection.forget());
    const reset=()=>{
      if(blob)URL.revokeObjectURL(blob);
      blob='';source=null;invalid=false;foldState.textContent='';
      const error=$('planRegistrationError');
      if(error&&fold.contains(error))error.hidden=true;
      $('faPdf').value='';$('faOriginal').hidden=true;$('faOriginal').removeAttribute('href');
      $('faList').hidden=true;$('faClear').hidden=true;$('faRows').replaceChildren();
      $('faInfo').textContent=$('faError').textContent='';$('faVerified').checked=false;
      if(original){
        serial.readOnly=false;serial.value=original.serial;delivery.disabled=false;delivery.value=original.delivery;
        original=null;delivery.dispatchEvent(new Event('change'));
      }
    };
    reset();
    const count=()=>{
      const chosen=picked(),n=chosen.filter(r=>r.impact).length;
      $('faCount').textContent='発行 '+chosen.length+' 件（対象 '+(chosen.length-n)+'・影響 '+n+'）';
      const pending=chosen.filter(r=>!r.serial).length;
      foldState.textContent='取込済み　'+chosen.length+'件選択'+(pending?'（未確定 '+pending+'件）':'');
      serial.value=chosen.length===1?chosen[0].serial||'未確定':'PDFから '+chosen.length+' 件';
      const filled=chosen.filter(r=>r.serialSource==='auto').length;
      const manual=chosen.filter(r=>r.serialSource==='choice').length;
      $('faSummary').className=pending?'fa-stop':'';
      $('faSummary').textContent='選択分　PDF記載 '+(chosen.length-filled-manual-pending)+' 件 ／ 自動補完 '+filled+' 件 ／ 候補選択 '+manual+' 件'+
        (pending?' ／ 未確定 '+pending+' 件　該当行の候補を選ぶか、発行対象から外してください。':'');
      $('faVerified').disabled=pending>0||!chosen.length;
      $('faNextMissing').hidden=!pending;
      $('faVerified').checked=false;
    };
    function select(targets){
      source.rows.forEach((r,i)=>{$('faPick'+i).checked=r.selected=targets&&!r.impact;});
      count();
    }
    function serialCell(r,i){
      if(r.pdfSerial)return '<strong>'+esc(r.pdfSerial)+'</strong><small class="fa-from">PDF記載</small>';
      const revision=r.revisionIgnored?'<small class="fa-from">改訂符号を除外'+(r.choices.length===1?'　マスター品番 '+esc(r.choices[0].sku):'')+'</small>':'';
      if(r.serialSource==='auto')return '<strong>'+esc(r.serial)+'</strong><small class="fa-from">自動補完　一覧表 '+r.choices[0].line+' 行</small>'+revision;
      if(r.choices?.length)return '<select aria-label="'+esc(r.sku)+'の整理No." id="faSerial'+i+'"><option value="">候補 '+r.choices.length+' 件から選択</option>'+
        r.choices.map(c=>'<option value="'+esc(c.serial)+'">'+[c.serial,r.revisionIgnored?c.sku:'',c.kind,c.customer,c.name,'一覧表 '+c.line+' 行'].filter(Boolean).map(esc).join(' ／ ')+'</option>').join('')+'</select>'+revision;
      const why={unlinked:'マスターを指定',absent:'該当品番なし',invalid:'マスター要確認'};
      return '<span class="fa-stop">'+(why[r.serialSource]||'未確定')+'</span>';
    }
    function applyMaster(master){
      source.rows.forEach(r=>{
        Object.assign(r,M?M.resolve(r,master):{serial:r.pdfSerial,serialSource:r.pdfSerial?'pdf':'unlinked'});
      });
      $('faRows').innerHTML=source.rows.map((r,i)=>`<tr class="${r.serial?'':'fa-issue'}"><td><input aria-label="${esc(r.sku)}を発行" type="checkbox" id="faPick${i}" ${r.selected?'checked':''}></td><td>${r.impact?'影響':'対象'}</td><td>${esc(r.sku)}</td><td>${serialCell(r,i)}</td><td class="fa-name">${esc(r.name)}</td><td><input type="text" placeholder="共通" maxlength="60" id="faLine${i}" value="${esc(r.line)}" aria-label="${esc(r.sku)}のライン"></td></tr>`).join('');
      source.rows.forEach((r,i)=>{
        $('faPick'+i).onchange=e=>{r.selected=e.target.checked;count();};
        $('faLine'+i).oninput=e=>{r.line=e.target.value.trim();$('faVerified').checked=false;};
        const choice=$('faSerial'+i);
        if(choice)choice.onchange=()=>{
          r.serial=r.choices.find(c=>c.serial===choice.value)?.serial||'';
          r.serialSource=r.serial?'choice':'choose';
          choice.closest('tr').classList.toggle('fa-issue',!r.serial);count();
        };
      });
      count();
    }
    $('faNextMissing').onclick=()=>{
      const i=source.rows.findIndex(r=>r.selected&&!r.serial);
      if(i<0)return;
      const field=$('faSerial'+i)||$('faPick'+i);
      field.scrollIntoView({block:'center'});field.focus({preventScroll:true});
    };
    $('faTargets').onclick=()=>select(true);
    $('faNone').onclick=()=>select(false);
    $('faChoose').onclick=()=>{if(!saving&&!busy)$('faPdf').click();};
    $('faClear').onclick=()=>{
      if(busy||saving)return;
      reset();fold.open=false;fold.querySelector('summary').focus();
    };
    $('faPdf').onchange=async e=>{
      const file=e.target.files[0];if(!file||busy||saving)return;
      reset();setBusy(true);foldState.textContent='PDF読取中';
      $('faInfo').textContent='PDFから回答書No.と対象品番を確認しています…';
      try{
        const parsed=await F.readPdf(file);
        const targets=parsed.rows.filter(x=>!x.impact).length;
        original={serial:serial.value,delivery:delivery.value};
        source=parsed;
        serial.readOnly=true;delivery.value='yes';delivery.disabled=true;delivery.dispatchEvent(new Event('change'));
        $('faInfo').innerHTML=`<p><span class="fa-tag">工変No. ${esc(parsed.number)}</span>　対象 ${targets} 品番 ／ 影響 ${parsed.rows.length-targets} 品番　${esc(file.name)}</p>`;
        blob=URL.createObjectURL(new Blob([file],{type:'application/pdf'}));$('faOriginal').href=blob;$('faOriginal').hidden=false;
        source.rows.forEach(r=>{r.pdfSerial=r.serial;});
        let master=null;
        if(source.rows.some(r=>!r.pdfSerial)&&connection){
          $('faMasterError').textContent='';
          try{master=await connection.refresh();}catch(error){masterError(error);}
          masterStatus();
        }
        applyMaster(master);
        select(true);$('faList').hidden=false;
      }catch(err){
        reset();invalid=true;fold.open=true;foldState.textContent='読取エラー';$('faError').textContent='読取中止　'+err.message+'　別のPDFを選ぶか、取込解除してください。';
      }finally{setBusy(false);$('faClear').hidden=false;}
    };
    function validate(attachment){
      if(busy||invalid)throw Error('PDFの読取が完了していません。');
      if(!source)return;
      if($('planType').value!=='planned')throw Error('工程変更連絡書の発行は「計画」を選んでください。');
      if(attachment)throw Error('一括発行では関連資料の添付を外してください。取込PDFは送信されません。');
      if(!picked().length||picked().length>100)throw Error('発行する品番を1～100件選択してください。');
      if(picked().some(r=>!r.serial))throw Error('整理No.が未確定の品番があります。マスターや候補を確認してください。');
      if(!$('faVerified').checked)throw Error('原本と工変No.、品番、整理No.を確認し、確認欄にチェックしてください。');
    }
    function preview(){
      if(!source)return '';
      const rows=picked();
      return `<section class="fa-panel"><b>工変No. ${esc(source.number)}　${rows.length} 件を一括発行</b>
        <p>各品番に〇初QR・エフ添付を設定します。承認・通知は変化点ごとに処理されます。</p>
        <div class="fa-scroll"><table><thead><tr><th>区分</th><th>品番</th><th>整理No.</th><th>ライン</th></tr></thead><tbody>
        ${rows.map(r=>`<tr><td>${r.impact?'影響':'対象'}</td><td>${esc(r.sku)}</td><td>${esc(r.serial)} <small>${r.pdfSerial?'PDF記載':r.serialSource==='auto'?'自動補完':'候補選択'}${r.revisionIgnored?'（改訂符号を除外）':''}</small></td><td>${esc(r.line||$('planLineName').value)}</td></tr>`).join('')}</tbody></table></div></section>`;
    }
    async function save(data){
      if(!source)return null;
      if(!api.actor().trim())throw Error('登録者名を設定してください。');
      saving=true;panel.inert=true;
      try{
        if(picked().some(r=>!r.pdfSerial)&&!await connection?.unchanged()){
          applyMaster(null);fold.open=true;
          throw Error('マスターが更新されたか、再読取できません。再接続またはファイルの再選択後、整理No.を確認してください。');
        }
        const records=await F.prepare(source.number,picked(),data);
        const saved=await F.issue(api.db,api.doc,api.runTransaction,records);
        reset();fold.open=false;return saved;
      }finally{saving=false;panel.inert=false;}
    }
    const done=modal('faDone','工変初品の一括印刷',`
      <p id="faResult"></p><div class="fa-row">${btn('faLabels','〇初QRをまとめて印刷')}${btn('faCards','変化点カードを印刷')}</div>
      <p>〇初QRは社内の製品箱に添付します。TR指定の初品エフは従来どおり記入してください。</p>
      <div id="faDoneList" class="fa-scroll"></div><p id="faPrintError" role="alert"></p>`);
    function showBatch(items,fresh=false){
      items=items.filter(p=>!ChangeDelivery.canceled(p)).sort((x,y)=>x.firstArticle.index-y.firstArticle.index);
      if(!items.length)return alert('印刷できる変化点がありません。');
      $('faResult').textContent=items.length+(fresh?'件発行しました。':'件を再印刷します。')+'　〇初QRは各1枚、変化点カードは各1組です。';
      $('faDoneList').innerHTML='<table><tbody>'+items.map(p=>'<tr><td>整理No. '+esc(p.serialNo)+'</td><td>'+esc(p.lineName)+'</td><td>'+esc(F.status(p.firstArticle))+'</td></tr>').join('')+'</tbody></table>';
      $('faPrintError').textContent='';
      $('faCards').onclick=async()=>{
        $('faCards').disabled=true;
        try{await window.printChangeCard(items[0],items);}finally{$('faCards').disabled=false;}
      };
      $('faLabels').onclick=async()=>{
        const w=window.open('','_blank');
        if(!w)return alert('印刷にはポップアップを許可してください。');
        $('faLabels').disabled=true;w.document.body.textContent='〇初QRを準備しています…';
        try{
          const pages=[];let sheet;
          for(const item of items){
            const qr=await api.qr('MIYAMA-CP:1:'+item._id);
            const page=new DOMParser().parseFromString(ChangeDelivery.labelHtml(item,qr,1),'text/html');
            if(!sheet||sheet.querySelectorAll('.box-label').length===8){
              sheet=page.querySelector('main');pages.push(sheet);
            }else sheet.querySelector('.label-cell:empty').appendChild(page.querySelector('article'));
            if(pages.length===1&&sheet.querySelectorAll('.box-label').length===1){
              w.document.open();w.document.write('<!doctype html><html lang="ja"><head>'+page.head.innerHTML+'<style>.label-sheet:not(:last-child){break-after:page}</style></head><body></body></html>');w.document.close();
            }
          }
          w.document.body.replaceChildren(...pages);
          await Promise.all(Array.from(w.document.images,img=>img.decode()));await w.document.fonts.ready;
          w.focus();w.print();
        }catch(error){w.close();$('faPrintError').textContent=error.message;}
        finally{$('faLabels').disabled=false;}
      };
      done.showModal();
    }
    const scan=modal('faScan','工変初品エフ照合',`
      <p>社内カードの〇初QRを読み取ってください。承認用QRは使えません。</p>
      <div class="fa-row">
        <button type="button" id="faCamera" aria-expanded="false" aria-controls="faCameraPanel">カメラで読み取る</button>
        ${btn('faPhoto','画像を選択')}
      </div>
      <div id="faCameraPanel" hidden>
        <select id="faDevice" aria-label="使用するカメラ" hidden></select>
        <div class="fa-lens"><video muted autoplay playsinline id="faVideo" aria-label="QR読取用カメラ"></video></div>
        <p id="faHint" role="status"></p>
      </div>
      <div class="fa-row" id="faManual"><input id="faCode" placeholder="USBリーダーで〇初QRをスキャン" autocomplete="off" style="flex:1;min-width:110px">${btn('faRead','読取')}</div>
      <input type="file" accept="image/*" hidden id="faImage">
      <div id="faState" aria-live="polite"></div><p id="faScanError" role="alert"></p>
      <div id="faFields" hidden>
        <label>作業<select id="faRole"></select></label>
        <label>担当者名<input id="faWho" autocomplete="off" maxlength="40"></label>
        <label>初品エフに記入された工変No.<input id="faNumber" autocomplete="off" placeholder="手書きの番号を入力"></label>
        <label>現品の品番<input id="faSku" autocomplete="off"></label>
        <label>現品のロット<input id="faLot" autocomplete="off" maxlength="80"></label>
        <label>是正内容（再照合が必要です）<input id="faReason" maxlength="120" autocomplete="off"></label>
        ${btn('faSubmit','照合して記録')}
      </div>`);
    let current=null,expected='',working=false;
    function lock(flag){
      working=flag;
      for(const id of ['faScanClose','faSubmit','faRead','faPhoto','faCode','faCamera'])$(id).disabled=flag;
      $('faFields').inert=flag;
    }
    scan.oncancel=e=>{if(working)e.preventDefault();};
    function blank(){
      current=null;$('faFields').hidden=true;$('faState').replaceChildren();$('faScanError').textContent='';
      for(const id of ['faNumber','faSku','faLot','faReason','faImage','faWho'])$(id).value='';
    }
    function open(id='',autoCamera=false){
      if(working||scan.open)return;
      expected=id;blank();$('faCode').value='';scan.showModal();
      if(autoCamera)void startCamera();
      else $('faCode').focus();
    }
    $('faEntry').onclick=()=>open('',true);
    $('faCode').oninput=blank;
    scan.addEventListener('close',()=>{stopCamera();blank();$('faCode').value='';expected='';});
    $('faRole').onchange=()=>{
      const role=$('faRole').value;
      for(const [id,show] of Object.entries({faNumber:['qc','ship'].includes(role),faSku:['make','ship'].includes(role),faLot:['make','ship'].includes(role),faReason:role==='reset'})){
        $(id).value='';$(id).closest('label').hidden=!show;
      }
      $('faSubmit').textContent=role==='reset'?'是正を記録して再照合へ':'照合して記録';
    };
    function active(snap){
      if(!snap.exists()||!snap.data().firstArticle)throw Error('工変初品の登録がありません。');
      const data=snap.data();
      if(ChangeDelivery.canceled(data))throw Error('取消済みの変化点です。');
      return data;
    }
    async function read(code){
      if(working)return;
      blank();lock(true);
      try{
        const id=ChangeDelivery.qrId(code);
        if(!id||expected&&id!==expected)throw Error('対象の〇初QRを読み取ってください。');
        const ref=api.doc(api.db,'changepoints',id);
        const item=active(await api.getDocFromServer(ref)),a=item.firstArticle;
        $('faState').innerHTML='<p class="fa-tag">整理No. '+esc(item.serialNo)+' ／ '+esc(item.lineName)+'　'+esc(F.status(a))+'</p><p>'+esc(item.content)+'</p>';
        if(a.phase==='released')return;
        const options=a.phase==='hold'?['reset']:a.qc&&a.make?['ship']:['qc','make'].filter(r=>!a[r]);
        const names={qc:'品管 ｜ エフへの転記確認',make:'製造 ｜ 現品とロット登録',ship:'物流G ｜ 引渡し時の照合',reset:'是正確認 ｜ 保留解除'};
        $('faRole').innerHTML=options.map(r=>'<option value="'+r+'">'+names[r]+'</option>').join('');
        $('faRole').onchange();$('faWho').value=api.actor();current={ref,rev:a.rev};$('faFields').hidden=false;
      }catch(err){$('faScanError').textContent=err.message;}
      finally{lock(false);}
    }
    $('faRead').onclick=()=>read($('faCode').value);
    $('faCode').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();read($('faCode').value);}};
    const cameraButton=$('faCamera'),video=$('faVideo'),devices=$('faDevice'),hint=$('faHint');
    let camera=null;
    const stopTracks=stream=>stream?.getTracks().forEach(t=>t.stop());
    async function loadDecoder(){
      if(typeof root.jsQR==='function')return;
      // The decoder is a UMD script. A failed module import can remain cached until reload.
      const url=new URL('jsQR-1.4.0.js',base);
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        const finish=ok=>{
          clearTimeout(timeout);script.remove();
          if(ok&&typeof root.jsQR==='function')resolve();
          else reject(new DOMException('QR decoder unavailable','NetworkError'));
        };
        const timeout=setTimeout(()=>finish(false),12000);
        script.onload=()=>finish(true);script.onerror=()=>finish(false);
        script.src=url.href;document.head.appendChild(script);
      }).catch(async()=>{
        if(typeof root.jsQR!=='function')await import(url.href+'?retry=1');
        if(typeof root.jsQR!=='function')throw new DOMException('QR decoder unavailable','NetworkError');
      });
    }
    function stopCamera(){
      const old=camera;
      if(!old)return;
      camera=null;
      clearTimeout(old.timer);
      detachStream(old);
      devices.replaceChildren();devices.hidden=true;
      $('faCameraPanel').hidden=true;$('faManual').hidden=false;
      cameraButton.setAttribute('aria-expanded','false');
      cameraButton.textContent='カメラで読み取る';
    }
    function detachStream(session){
      const stream=session.stream;
      session.stream=null;
      if(stream&&video.srcObject===stream){video.pause();video.srcObject=null;}
      stopTracks(stream);
    }
    function cameraError(session,error,stage){
      if(camera!==session)return;
      stopCamera();
      $('faCode').focus();
      const messages={
        NotAllowedError:'ブラウザーと端末の設定でカメラの使用を許可し、もう一度お試しください。',
        SecurityError:'ブラウザーでカメラの使用が制限されています。Web版を開いてお試しください。',
        NotFoundError:'カメラが見つかりません。接続や端末の設定を確認してください。',
        NotReadableError:'カメラを使用できません。ほかのアプリがカメラを使っていないか確認してください。',
        OverconstrainedError:'選んだカメラを使用できません。もう一度起動してください。'
      };
      const guidance={
        'カメラ起動':'カメラを使うアプリを閉じて、もう一度お試しください。',
        '映像再生':'映像を再生できません。カメラを選び直すか、画面を更新してください。',
        '読取機能の準備':'QR読取機能を読み込めません。通信を確認して画面を更新してください。',
        '映像取得':'カメラの映像を取得できません。再起動するか、画像を選択してください。',
        'QR解析':'QRを解析できません。明るい場所で再度読み取るか、画像を選択してください。'
      };
      const cause=(stage==='カメラ起動'&&messages[error.name])||guidance[stage];
      $('faScanError').textContent=cause+'（'+stage+' / '+(error.name||'Error')+'）';
    }
    const frameHint='白い枠の中に〇初QRを大きく映してください。読取後に自動で停止します。';
    function scanLater(session){
      if(camera===session)session.timer=setTimeout(()=>scanFrame(session),150);
    }
    function scanFrame(session){
      if(camera!==session)return;
      if(!scan.open||document.hidden){stopCamera();return;}
      let stage='映像取得';
      try{
        const size=Math.min(video.videoWidth,video.videoHeight);
        if(video.readyState>=2&&size>=40){
          session.waitSince=0;
          // Match the centered square crop shown by object-fit:cover.
          const {canvas,ctx}=session,side=Math.min(size,900);
          if(canvas.width!==side||canvas.height!==side)canvas.width=canvas.height=side;
          ctx.drawImage(video,(video.videoWidth-size)/2,(video.videoHeight-size)/2,size,size,0,0,side,side);
          const frame=ctx.getImageData(0,0,side,side);
          stage='QR解析';
          const result=root.jsQR(frame.data,side,side,{inversionAttempts:'dontInvert'});
          if(session.failures)hint.textContent=frameHint;
          session.failures=0;
          if(result){
            const id=ChangeDelivery.qrId(result.data);
            if(id&&(!expected||id===expected)){
              stopCamera();
              void read(result.data);
              return;
            }
            hint.textContent='対象の〇初QRではありません。社内カードのQRをかざしてください。';
          }
        }else{
          if(!session.waitSince)session.waitSince=performance.now();
          if(performance.now()-session.waitSince>8000){
            cameraError(session,new DOMException('No video frame','TimeoutError'),stage);
            return;
          }
        }
      }catch(error){
        // A bad frame during auto-exposure or a resolution change should not close the camera.
        if(++session.failures>=12||error.name==='SecurityError'){
          cameraError(session,error,stage);return;
        }
        hint.textContent='読み取りを続けています。QRを枠の中央に合わせてください。';
      }
      scanLater(session);
    }
    const stillOpen=session=>camera===session&&scan.open&&!document.hidden;
    async function startVideo(session,deviceId){
      const source=deviceId?{deviceId:{exact:deviceId}}:{facingMode:{ideal:'environment'}};
      const modes=[{...source,width:{ideal:1280},height:{ideal:720}},deviceId?{deviceId:{exact:deviceId}}:true];
      for(const [index,mode] of modes.entries()){
        if(!stillOpen(session))return false;
        let stage='カメラ起動',timer;
        try{
          const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:mode});
          if(!stillOpen(session)){stopTracks(stream);return false;}
          session.stream=stream;
          const track=stream.getVideoTracks()[0];
          if(!track||track.readyState==='ended')throw new DOMException('No active video track','NotReadableError');
          stage='映像再生';
          video.muted=true;video.playsInline=true;video.srcObject=stream;
          await Promise.race([video.play(),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(new DOMException('Preview timed out','TimeoutError')),8000);
          })]);
          if(!stillOpen(session))return false;
          if(track.readyState==='ended')throw new DOMException('Video ended','NotReadableError');
          track.addEventListener('ended',()=>{
            if(session.stream===stream)cameraError(session,{name:'NotReadableError'},'映像取得');
          },{once:true});
          return true;
        }catch(error){
          if(camera!==session)return false;
          detachStream(session);
          if(index||['NotAllowedError','SecurityError','NotFoundError'].includes(error.name)){
            cameraError(session,error,stage);return false;
          }
          hint.textContent='カメラの標準設定で再試行しています…';
          await new Promise(resolve=>setTimeout(resolve,400));
        }finally{clearTimeout(timer);}
      }
      return false;
    }
    async function listCameras(session){
      if(!navigator.mediaDevices.enumerateDevices)return;
      const inputs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId);
      if(!stillOpen(session)||inputs.length<2)return;
      const selected=session.stream.getVideoTracks()[0]?.getSettings?.().deviceId;
      inputs.forEach((d,i)=>devices.add(new Option(d.label||'カメラ '+(i+1),d.deviceId,false,d.deviceId===selected)));
      devices.hidden=false;
    }
    async function startCamera(deviceId=''){
      if(working||!scan.open)return;
      stopCamera();blank();$('faCode').value='';
      if(!navigator.mediaDevices?.getUserMedia){
        $('faCode').focus();
        $('faScanError').textContent='この画面ではカメラを使用できません。Web版を開くか、画像またはUSBリーダーを使ってください。';
        return;
      }
      const canvas=document.createElement('canvas');
      const session={canvas,ctx:canvas.getContext('2d',{willReadFrequently:true}),failures:0};
      camera=session;
      $('faManual').hidden=true;$('faCameraPanel').hidden=false;
      cameraButton.textContent='カメラを停止';cameraButton.setAttribute('aria-expanded','true');
      hint.textContent='カメラを起動中です。ブラウザーの確認が出たら使用を許可してください。';
      if(!session.ctx){cameraError(session,{name:'CanvasUnavailable'},'映像取得');return;}
      if(!await startVideo(session,deviceId)){
        if(camera===session)stopCamera();
        return;
      }
      if(!stillOpen(session)){if(camera===session)stopCamera();return;}
      hint.textContent='QR読取機能を準備しています…';
      try{await loadDecoder();}
      catch(error){cameraError(session,error,'読取機能の準備');return;}
      if(!stillOpen(session)){if(camera===session)stopCamera();return;}
      hint.textContent=frameHint;
      scanFrame(session);
      // Device enumeration is optional. It must never interrupt an active preview.
      if(camera===session)listCameras(session).catch(()=>{});
    }
    cameraButton.onclick=()=>{
      if(camera){stopCamera();$('faCode').focus();}
      else void startCamera();
    };
    devices.onchange=()=>startCamera(devices.value);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();});
    window.addEventListener('pagehide',stopCamera);
    $('faPhoto').onclick=()=>{stopCamera();$('faCode').value='';blank();$('faImage').click();};
    $('faImage').onchange=async e=>{
      const file=e.target.files[0];if(!file||working)return;lock(true);
      try{
        await loadDecoder();
        const image=await createImageBitmap(file);
        const canvas=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(image.width,image.height));
        canvas.width=image.width*scale;canvas.height=image.height*scale;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);image.close();
        const data=ctx.getImageData(0,0,canvas.width,canvas.height);
        const result=root.jsQR(data.data,data.width,data.height);
        if(!result)throw Error('QRが見つかりません。明るい場所で大きく撮影してください。');
        lock(false);await read(result.data);
      }catch(error){$('faScanError').textContent=error.message;lock(false);}
    };
    $('faSubmit').onclick=async()=>{
      if(working||!current)return;
      const {ref,rev}=current;lock(true);
      const input={role:$('faRole').value,who:$('faWho').value,sku:$('faSku').value,number:$('faNumber').value,lot:$('faLot').value,reason:$('faReason').value};
      try{
        const a=await api.runTransaction(api.db,async tx=>{
          const item=active(await tx.get(ref)),next=await F.transition(item,rev,input);
          tx.update(ref,{firstArticle:next,firstArticleUpdatedAt:api.serverTimestamp()});return next;
        });
        blank();$('faCode').value='';
        const last=a.history.at(-1);
        const message=a.phase==='hold'?last.result+'　出荷保留。現物と原本を確認し、是正後に再照合してください。':F.roles[input.role]+' 記録済　'+F.status(a)+(a.phase==='released'?'。通常のかんばん照合に進んでください。':'。次の作業では〇初QRを読み直してください。');
        $(a.phase==='hold'?'faScanError':'faState').textContent=message;
        api.refresh(ref.id,a);
      }catch(error){$('faScanError').textContent=error.message;}
      finally{lock(false);}
    };
    function details(item){
      const a=item.firstArticle;
      if(!a)return '';
      return `<section class="fa-panel"><div class="fa-head"><strong>工変初品 ｜ ${esc(F.status(a))}</strong>
        ${!ChangeDelivery.canceled(item)?btn('faOpen','〇初QRで照合'):''}</div>
        <p>${a.impact?'影響':'対象'}品番　原本 ${esc(a.sourcePage)} ページ ／ 品管・製造の確認後、物流Gで引渡し照合</p>
        <details><summary>照合履歴（${a.history.length}件）</summary>${a.history.map(h=>'<p>'+esc(new Date(h.at).toLocaleString('ja-JP'))+' '+esc(F.roles[h.role])+' '+esc(h.who)+' '+esc(h.result)+' '+esc(h.reason)+'</p>').join('')}</details>
        ${btn('faReprint','同時発行分を再印刷')}</section>`;
    }
    function bind(item){
      if($('faOpen'))$('faOpen').onclick=()=>open(item._id);
      if($('faReprint'))$('faReprint').onclick=()=>showBatch((root.changepointData||[item]).filter(p=>p.firstArticle?.batchId===item.firstArticle.batchId));
    }
    return {validate,preview,save,showBatch,details,bind,active:()=>!!source};
  }
  root.setupFirstArticle=setup;
})(globalThis);

