(function(root){
  'use strict';
  const base=new URL('.',document.currentScript.src);
  const scripts=new Map();
  function loadScript(file,ready){
    if(ready())return Promise.resolve();
    if(scripts.has(file))return scripts.get(file);
    const promise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const timer=setTimeout(()=>finish(Error('PDF保存機能の読み込みがタイムアウトしました。再度お試しください。')),20000);
      function finish(error){
        clearTimeout(timer);script.onload=null;script.onerror=null;
        if(error){script.remove();reject(error);}else resolve();
      }
      script.src=new URL(file,base).href;
      script.onload=()=>finish(ready()?null:Error('PDF保存機能を読み込めませんでした。'));
      script.onerror=()=>finish(Error('PDF保存機能を読み込めませんでした。通信を確認して再度お試しください。'));
      document.head.appendChild(script);
    });
    scripts.set(file,promise);
    promise.catch(()=>scripts.delete(file));
    return promise;
  }
  function fileName(item){
    const safe=value=>String(value||'未設定').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').slice(0,48)||'未設定';
    return `初明示_${safe(item.serialNo)}_${safe(item.lineName)}_${safe(item._id)}.pdf`;
  }
  async function createPdf(doc){
    const sheet=doc.querySelector('.label-sheet');
    if(!sheet||![1,2,4,8].includes(sheet.querySelectorAll('.box-label').length))throw Error('明示を開き直してください。');
    await loadScript('vendor/html2canvas-1.4.1.min.js',()=>typeof root.html2canvas==='function');
    await loadScript('vendor/pdf-lib-1.17.1.min.js',()=>!!root.PDFLib?.PDFDocument);
    await doc.fonts.ready;
    await Promise.all(Array.from(sheet.querySelectorAll('img'),img=>img.decode()));
    const bounds=sheet.getBoundingClientRect();
    const mm=72/25.4,width=194*mm,height=bounds.height/bounds.width*width;
    if(!bounds.width||height>281*mm+1)throw Error('明示がA4に収まりません。見出し・連絡文を短くしてください。');
    // Rasterize the already-fitted print layout locally, at 300 dpi.
    const canvas=await root.html2canvas(sheet,{scale:300/96,backgroundColor:'#ffffff',logging:false,windowWidth:1000,windowHeight:1200,scrollX:0,scrollY:0});
    try{
      const pdf=await root.PDFLib.PDFDocument.create();
      const page=pdf.addPage([210*mm,297*mm]);
      const image=await pdf.embedPng(canvas.toDataURL('image/png'));
      page.drawImage(image,{x:8*mm,y:297*mm-8*mm-height,width,height});
      pdf.setTitle('初期流動明示・変化点QR');
      return new Blob([await pdf.save()],{type:'application/pdf'});
    }finally{canvas.width=0;canvas.height=0;}
  }
  function download(blob,name){
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download=name;link.textContent=name;
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  root.ChangeLabelExport={createPdf,fileName,download};
})(window);
