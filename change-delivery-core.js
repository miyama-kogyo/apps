(function(root){
  'use strict';
  const targets=['工程変更','品質','物流G'];
  const logisticsPresets=['明示添付','エフ添付','品質へ連絡'];
  function qrId(text){
    const match=/^MIYAMA-CP:1:([A-Za-z0-9_-]{1,128})$/.exec(String(text).trim());
    return match?match[1]:'';
  }
  function selectedTargets(item){
    const values=item.deliveryNotificationTargets;
    if(values===undefined)return ['工程変更'];
    if(!Array.isArray(values)||values.some(x=>!targets.includes(x)))throw Error('切替便の通知先設定が不正です。');
    return [...new Set(values)];
  }
  function instructions(item){
    let checks=[];
    if(item.workflowVersion==='department_route_v1'){
      const index=(item.workflowDepartments||[]).indexOf('物流G');
      if(index>=0)checks=(index===item.workflowIndex?item:item.workflowSteps?.['step_'+index])?.checklistItems||[];
    }else if(item.department==='物流G')checks=item.checklistItems||[];
    const additional=(Array.isArray(item.additionalDepartmentInstructions)?item.additionalDepartmentInstructions:[]).filter(x=>x.department==='物流G').flatMap(x=>Array.isArray(x.instructions)?x.instructions:[]).filter(x=>typeof x==='string');
    const selected=(Array.isArray(item.logisticsInstructionSelections)?item.logisticsInstructionSelections:[]).filter(x=>logisticsPresets.includes(x));
    return [...new Set([...checks.map(x=>String(x.label||'').trim()).filter(Boolean),...additional.map(x=>x.trim()).filter(Boolean),...selected])];
  }
  function canceled(item){return item.switchStatus==='canceled'||item.switchState==='canceled'||Boolean(item.canceledAt);}
  function firstDeliveryPatch(item,event,stamp){
    if(canceled(item))throw Error('この変化点は取消済みです。');
    if(item.deliveryTrackingEnabled!==true)throw Error('箱添付カードの設定が保存されていません。');
    if(item.deliverySwitch)return null;
    if(!event||!/^\d{4}-\d{2}-\d{2}$/.test(event.deliveryDate)||!String(event.deliveryBin||'').trim()||!event.eventId||!event.sessionId||event.companyId!=='cmp_mn4ei4sttmc5'||!event.worker)throw Error('切替便の記録情報が不足しています。');
    selectedTargets(item);
    return {deliverySwitch:event,deliverySwitchRecordedAt:stamp};
  }
  const defaultLabelNote='※このカードは最終工程までつけてください';
  // Only the change itself goes on the small box label. The full text stays on the card.
  function withoutId(value){
    return String(value??'').replace(/[Ａ-Ｚａ-ｚ０-９：]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
      .replace(/(?:(?:工程変更|工変|回答書)\s*(?:NO\.?|ID|番号)\s*[:：]?\s*)?Q\s*\d{2}\s*[A-Z0-9]\s*\d{2}(?![0-9A-Z])/gi,'')
      .replace(/\s+/g,' ').trim();
  }
  function changeSummary(text){
    const lines=String(text||'').split(/\r?\n/).map(withoutId).filter(Boolean);
    const explicit=lines.findIndex(s=>/^(?:工程変更内容|変更内容|工程変更)\s*:/.test(s));
    const body=explicit>=0?lines.slice(explicit):lines;
    const end=body.findIndex((s,i)=>i>0&&/^(?:変更理由|理由|目的|備考|変更前|変更後)\s*:/.test(s));
    const summary=body.slice(0,end<0?body.length:end).join(' ').replace(/^(?:工程変更内容|変更内容|工程変更)\s*:\s*/,'');
    if(explicit>=0&&summary)return summary;
    const value=key=>lines.find(s=>s.startsWith(key+':'))?.slice(key.length+1).trim();
    const from=value('変更前'),to=value('変更後');
    return from&&to?from+' → '+to:summary;
  }
  function fitArticleLabels(doc){
    for(const card of doc.querySelectorAll('.box-label.article-label')){
      const title=card.querySelector('.label-title');
      for(let px=30;px>=16;px--){
        title.style.fontSize=px+'px';
        if(title.scrollHeight<=title.clientHeight+1)break;
      }
      const fits=()=>card.scrollHeight<=card.clientHeight+1&&card.scrollWidth<=card.clientWidth+1&&
        card.lastElementChild.getBoundingClientRect().bottom<=card.getBoundingClientRect().bottom-4&&
        title.scrollHeight<=title.clientHeight+1;
      for(let px=13.5;px>=10.5&&!fits();px-=0.5)card.style.setProperty('--label-text',px+'px');
      if(!fits())throw Error('〇初の枠に収まりません。品名・工程変更欄または連絡文を短くして再度お試しください。');
    }
  }
  function labelHtml(item,qr,count){
    if(item.deliveryTrackingEnabled!==true)throw Error('切替管理が不要のため、QR付き明示は発行しません。');
    const title=String(item.boxLabelTitle||'').trim(),note=String(item.boxLabelNote??defaultLabelNote).trim();
    if(!title||title.length>48||note.length>160)throw Error('明示の見出しは1～48文字、連絡文は160文字以内で入力してください。');
    if(![1,2,4,8].includes(count))throw Error('印刷枚数を確認してください。');
    if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(qr))throw Error('QR画像を準備できませんでした。');
    const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const field=(label,value,cls)=>'<div class="part-field '+cls+'"><span>'+label+'</span><strong>'+esc(value)+'</strong></div>';
    const article=item.firstArticle;
    const product=item.printPart;
    const change=article?withoutId(item.printChange??changeSummary(item.content)):'';
    const displayNote=withoutId(note).replace(/^社内用[／/]品管で初品エフ照合\s*品管OKで照合完了$/,'社内用 ／ 品管で初品エフ照合　品管OKで照合完了');
    if(article&&(!product?.sku||!withoutId(product.name)||!change))throw Error('〇初に印字する品番・品名・工程変更を確認してください。');
    const card=article?`<article class="box-label article-label"><header><b class="mark">初</b><strong class="label-title">${esc(withoutId(title))}</strong><img src="${qr}" alt="初品エフ照合用QR"></header>
      <div class="label-product">整理No. ${esc(item.serialNo||'-')}　／　${esc(withoutId(item.lineName)||'-')}</div>
      <div class="part-table">${field('品番',product.sku,'part-number')}${field('品名',withoutId(product.name),'part-name')}${field('工程変更',change,'part-change')}</div>
      <p class="label-note">${esc(displayNote)}</p></article>`:`<article class="box-label"><header><b class="mark">初</b><strong class="label-title">${esc(title)}</strong><img src="${qr}" alt="切替便登録用QR"></header><div class="label-product">整理No. ${esc(item.serialNo||'-')} / ${esc(item.lineName||'-')}</div><p class="label-note">${esc(note)}</p><small>ID: ${esc(item._id)}</small></article>`;
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>初期流動明示・変化点QR</title><style>
      @page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;color:#000;background:#fff}
      body{font-family:"HG正楷書体-PRO","Yu Mincho",serif}.label-sheet{width:210mm;height:297mm;display:grid;grid-template-columns:repeat(2,105mm);grid-template-rows:repeat(4,74.25mm);gap:0}
      .label-cell{position:relative;padding:5mm;min-width:0;min-height:0;break-inside:avoid}
      .label-cell:nth-child(odd)::after{content:"";position:absolute;right:0;top:0;height:100%;border-right:.2mm dashed #999}
      .label-cell:nth-child(-n+6)::before{content:"";position:absolute;bottom:0;left:0;width:100%;border-bottom:.2mm dashed #999}
      .box-label{width:100%;height:100%;border:1px solid #000;padding:2.5mm;display:flex;flex-direction:column;gap:1mm;break-inside:avoid;min-width:0;overflow:visible}
      header{display:grid;grid-template-columns:19mm minmax(0,1fr) 30mm;align-items:center;gap:1.5mm;height:32mm;flex-shrink:0;min-width:0}
      .mark{display:grid;place-items:center;width:19mm;height:19mm;border:1.5pt solid #000;border-radius:50%;font-size:40pt;line-height:1;text-align:center}.label-title{font-size:24pt;line-height:1.18;text-align:center;overflow-wrap:anywhere;min-width:0;max-height:32mm}
      img{width:30mm;height:30mm;padding:4mm;background:#fff;image-rendering:pixelated}.label-product{font:10pt/1.3 "Yu Gothic",sans-serif;overflow-wrap:anywhere}
      .label-note{font-size:13pt;font-weight:700;line-height:1.25;margin:0;text-align:center;white-space:pre-wrap;text-wrap:balance;overflow-wrap:anywhere;flex:1;min-height:0}
      small{font:7pt/1.1 "Yu Gothic",sans-serif;overflow-wrap:anywhere;text-align:right}
      .article-label{--label-text:14px;padding:1.6mm 2.5mm;gap:0;justify-content:space-between}
      .article-label>*{flex:none}
      .article-label header{height:24.5mm;grid-template-columns:19mm minmax(0,1fr) 26mm}
      .article-label .label-title{font-size:22.5pt;max-height:24mm}
      .article-label img{width:26mm;height:26mm;padding:2mm}
      .article-label .label-product{font-size:calc(var(--label-text) * .87);font-weight:600;line-height:1.17;padding:.2mm 0 .45mm}
      .part-table{border-block:1.1pt solid #111;font:var(--label-text)/1.17 "Yu Gothic",Meiryo,sans-serif}
      .part-field{display:grid;grid-template-columns:18mm minmax(0,1fr);align-items:center;padding:.43mm 0}
      .part-field+.part-field{border-top:.25mm solid #aaa}
      .part-field span{font-size:.86em;font-weight:700;letter-spacing:.02em}
      .part-field strong{overflow-wrap:anywhere;font-weight:700}
      .part-number strong{font:700 1.19em/1.07 Arial,sans-serif;letter-spacing:.035em}
      .part-change strong{font-size:.95em}
      .article-label .label-note{margin:.4mm 0 0;font-size:calc(var(--label-text) * .9);line-height:1.12}
      @media screen{body{padding:8mm;background:#eee}.label-sheet{background:white}}
    </style></head><body><main class="label-sheet">${Array.from({length:8},(_,index)=>'<div class="label-cell">'+(index<count?card:'')+'</div>').join('')}</main></body></html>`;
  }
  const api={targets,logisticsPresets,qrId,selectedTargets,instructions,canceled,firstDeliveryPatch,defaultLabelNote,labelHtml,fitArticleLabels,changeSummary};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChangeDelivery=api;
})(typeof globalThis==='object'?globalThis:this);
