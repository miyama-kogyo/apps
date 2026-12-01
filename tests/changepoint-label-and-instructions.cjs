const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(path.join(process.argv[2]||'playwright',process.argv[2]?'playwright':''));
const root=path.resolve(__dirname,'..'),out=path.join(root,'outputs/label-pdf-test');
const html=fs.readFileSync(path.join(root,'changepoint.html'),'utf8');
function part(start,end){const a=html.indexOf(start),b=html.indexOf(end,a);assert(a>=0&&b>a,start);return html.slice(a,b);}
const sample={_id:'SAMPLE_PDF_20261201',serialNo:'7067',lineName:'94-300',boxLabelTitle:'材料変更',boxLabelNote:'※このカードは最終工程までつけてください',deliveryTrackingEnabled:true,type:'planned',planneddepartment:'品質',department:'1G'};
const script=`
let currentDetailItem=${JSON.stringify(sample)},live=structuredClone(currentDetailItem),writes=[],failWrite=false;
const db={},doc=()=>({}),serverTimestamp=()=>'timestamp',getActorName=()=>'テスト',auth={currentUser:null};
const runTransaction=async(db,fn)=>{if(failWrite)throw Error('テスト通信エラー');await fn({get:async()=>({exists:()=>true,data:()=>structuredClone(live)}),update:(ref,fields)=>{writes.push(fields);live={...live,...fields};}});};
let registrationData=null,lastRegisteredPlanned=null,lastDetailHtmlUrl=null,selectedFile=null,changepointData=[];
const collection=()=>({}),addDoc=async(ref,data)=>{registrationData=structuredClone(data);return {id:'TEST_REGISTER_ONLY'};};
const setExportButtonEnabled=()=>{},ymdLocal=()=> '2026-12-01';
let plannedCustomChecklist=[],plannedExcludedChecklist=new Map(),plannedFirstInstructions={presets:[],sampleCount:''};
const checklistDocs=[{id:'safe',category:'材料',name:'安全面の確認',criteria:'問題なし'}],masterDepartments=['品質','1G','物流G'],deptDocs=[],distributionDocs=[],DISTRIBUTION_GROUPS=[];
const CHANGE_CATEGORY_GUIDANCE={},syncPlanQualityEvaluation=()=>{},planQualityEvaluationRequired=()=>false,parseDepartmentEmails=()=>[];
${part('    function escapeHtml(','    function csvEscape(')}
${part('    function masterChecklistFor(','    function hasDepartmentRoute(')}
${part('    function hasDepartmentRoute(','    function normalizeChecklistKeys(')}
${part('    function renderPlanChecklistPreview(','    function setupListeners(')}
${part('    function setupPlannedForm(){','    const additionalDistributionDepartments')}
${part('    const additionalDistributionDepartments','    function buildMailSubject(')}
${part('    function updatePlanDateMode(){','    let productionDateItem')}
${part('    let registrationSaving = false;','    function renderPlannedHistory(')}
${part('    function createQrDataUrl(text){','    function renderChangeTicket(')}
${part('    let boxCardItem=null','    window.printChangeCard =')}
const originalOpen=openBoxLabelPreviewWindow;let printCalls=0;
openBoxLabelPreviewWindow=saved=>{const w=originalOpen(saved);w.print=()=>printCalls++;return w;};
window.test={getWrites:()=>writes,getRecord:()=>registrationData,printCalls:()=>printCalls,failWrite:value=>failWrite=value,setLive:value=>Object.assign(live,value),openBox:()=>{currentDetailItem=structuredClone(live);openBoxCardSettings();},checklist:()=>buildRecordChecklist('材料'),first:()=>structuredClone(plannedFirstInstructions)};
document.querySelectorAll('.screen').forEach(x=>x.style.display='none');document.getElementById('plannedScreen').style.display='block';
document.getElementById('authGate').remove();
document.getElementById('planCategory').innerHTML='<option value="材料">材料</option><option value="設備">設備</option>';
for(const id of ['planDepartment','planDepartmentOccur'])document.getElementById(id).innerHTML=masterDepartments.map(x=>'<option>'+x+'</option>').join('');
document.getElementById('planDepartmentOccur').value='物流G';
document.getElementById('planLineName').value='94-300';document.getElementById('planProcessName').value='テスト工程';document.getElementById('planContent').value='テスト専用';document.getElementById('planDate').value='2026-12-02';
setupPlannedForm();renderPlanChecklistPreview();renderPlanRoute();renderDistributionDepartments();
`;
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script src="/outputs/label-pdf-test/qrcode.min.js"></script><script src="/change-delivery-core.js"></script><script src="/change-label-export.js"></script><script>${script}</script></body>`);
const server=http.createServer((req,res)=>{
  if(req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture);return;}
  const file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
  fs.mkdirSync(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
    page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
    await page.waitForFunction(()=>!!window.test);
    for(const text of ['明示添付','エフ添付','品質へ連絡','サンプル提出'])await page.getByRole('checkbox',{name:'発生部署 '+text,exact:true}).check();
    assert.match(await page.locator('#planLogisticsPreview').innerText(),/個数未入力/);
    await page.locator('#btnRegisterPlanned').click();
    assert.match(await page.locator('#planRegistrationError').innerText(),/1個以上/);
    for(const invalid of ['0','-1','1.5']){
      await page.locator('#planFirstSampleCount').fill(invalid);await page.locator('#btnRegisterPlanned').click();
      assert.match(await page.locator('#planRegistrationError').innerText(),/1個以上/);
    }
    await page.locator('#planFirstSampleCount').fill('3');
    await page.locator('#planCustomCheckText').fill('任意の指示');await page.locator('#btnAddPlanCustomCheck').click();
    await page.locator('#planCustomCheckText').fill('明示添付');await page.locator('#btnAddPlanCustomCheck').click();
    const labels=await page.evaluate(()=>test.checklist().map(x=>x.label));
    assert.equal(labels.filter(x=>x==='明示添付').length,1);assert(labels.includes('サンプル3個提出'));assert(labels.includes('安全面の確認'));
    await page.locator('#planCategory').selectOption('設備');await page.locator('#planCategory').selectOption('材料');
    assert.equal(await page.locator('#planFirstSampleCount').inputValue(),'3');
    await page.locator('#planType').selectOption('sudden');assert.deepEqual(await page.evaluate(()=>test.checklist()),[]);
    assert.equal(await page.locator('#planFirstInstructions input').count(),0);
    await page.locator('#planType').selectOption('planned');
    await page.locator('#planFirstInstructions').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(out,'instructions-desktop.png')});
    await page.locator('#addRouteDepartment').click();await page.locator('#routeDept0').selectOption('1G');
    await page.getByRole('checkbox',{name:'3部署目 エフ添付',exact:true}).check();
    for(const [index,department] of ['品質','物流G','品質','1G'].entries()){
      await page.locator('#addRouteDepartment').click();
      await page.locator('#routeDept'+(index+1)).selectOption(department);
    }
    assert.equal(await page.locator('#addRouteDepartment').isEnabled(),true);
    assert.match(await page.locator('#planDistributionDepartments').innerText(),/登録時・対応完了後/);
    await page.locator('#btnRegisterPlanned').click();
    assert.match(await page.locator('#confirmContent').innerText(),/サンプル3個提出/);
    await page.locator('#btnConfirmOk').click();await page.waitForFunction(()=>!!test.getRecord());
    const record=await page.evaluate(()=>test.getRecord());
    assert(record.checklistItems.some(x=>x.label==='サンプル3個提出'));
    assert.equal(record.workflowVersion,undefined);assert.equal(record.workflowSteps,undefined);
    assert.deepEqual(record.additionalDepartmentInstructions,[{department:'1G',instructions:['エフ添付']},...['品質','物流G','品質','1G'].map(department=>({department,instructions:[]}))]);
    assert(record.distributionDepartments.includes('品質')&&record.distributionDepartments.includes('物流G'),'mandatory departments still receive registration mail when repeated');
    assert(!record.distributionDepartments.includes('1G'),'additional department is not sent registration mail');
    assert.equal(record.additionalInstructionsRequestedAt,undefined,'registration does not request next-process mail');
    assert(record.checklistItems.every(x=>!x.receiverChecked&&x.receiverResult===''));
    assert.deepEqual(await page.evaluate(()=>test.first()),{presets:[],sampleCount:''});
    await page.locator('#btnPrintLater').click();
    console.log('PASS first-department presets, sample validation, no duplicates, type/category changes, preview, email-only added departments and reset (mocked database).');

    await page.evaluate(()=>test.openBox());
    await page.locator('#boxCardPreview').click();
    await page.waitForFunction(()=>document.getElementById('boxLabelPreviewFrame').contentDocument.querySelector('.box-label'));
    assert.equal(await page.locator('#boxLabelPdfAgain').isVisible(),false);
    await page.locator('#boxLabelPreviewClose').click();
    await page.route('**/vendor/html2canvas-1.4.1.min.js',route=>route.abort());
    await page.locator('#boxCardPdf').click();
    await page.waitForFunction(()=>document.getElementById('boxLabelExportStatus').textContent.includes('PDF保存できません'));
    assert.equal(await page.evaluate(()=>test.getWrites().length),1);
    await page.unroute('**/vendor/html2canvas-1.4.1.min.js');
    let downloadPromise=page.waitForEvent('download');await page.locator('#boxLabelPdfAgain').click();
    let download=await downloadPromise;await download.saveAs(path.join(out,'label-8.pdf'));
    assert.match(download.suggestedFilename(),/^初明示_7067_94-300_SAMPLE_PDF_20261201\.pdf$/);
    assert.equal(await page.evaluate(()=>test.getWrites().length),1);
    await page.screenshot({path:path.join(out,'pdf-desktop.png')});
    const layout=await page.evaluate(()=>{
      const doc=document.getElementById('boxLabelPreviewFrame').contentDocument;
      return [...doc.querySelectorAll('.box-label')].map(card=>{
        const a=card.getBoundingClientRect(),b=card.parentElement.getBoundingClientRect();
        return {margins:[a.left-b.left,a.top-b.top,b.right-a.right,b.bottom-a.bottom],width:b.width,height:b.height};
      });
    });
    for(const cell of layout){
      for(const margin of cell.margins)assert(Math.abs(margin-5*96/25.4)<.1,'equal 5mm cut margins');
      assert(Math.abs(cell.width-105*96/25.4)<.1&&Math.abs(cell.height-74.25*96/25.4)<.1);
    }
    const printHtml=await page.evaluate(()=>document.getElementById('boxLabelPreviewFrame').contentDocument.documentElement.outerHTML);
    const printPage=await browser.newPage();await printPage.setContent(printHtml);await printPage.evaluate(()=>document.fonts.ready);
    await printPage.pdf({path:path.join(out,'label-browser-print.pdf'),preferCSSPageSize:true,printBackground:true});
    await printPage.close();
    await page.locator('#boxLabelPreviewClose').click();
    for(const count of [1,2,4]){
      await page.locator('#boxLabelCount').selectOption(String(count));
      downloadPromise=page.waitForEvent('download');await page.locator('#boxCardPdf').click();
      download=await downloadPromise;await download.saveAs(path.join(out,`label-${count}.pdf`));
      await page.locator('#boxLabelPreviewClose').click();
    }
    assert.equal(await page.evaluate(()=>test.printCalls()),0);
    await page.locator('#boxCardPrint').click();await page.waitForFunction(()=>test.printCalls()===1);
    await page.locator('#boxLabelPreviewClose').click();
    await page.locator('#boxLabelTitle').fill('');await page.locator('#boxCardPdf').click();
    assert.match(await page.locator('#boxCardStatus').innerText(),/1～48/);
    await page.locator('#boxLabelTitle').fill('材料変更');
    const writeCount=await page.evaluate(()=>test.getWrites().length);
    await page.evaluate(()=>test.failWrite(true));await page.locator('#boxCardPdf').click();
    await page.waitForFunction(()=>document.getElementById('boxCardStatus').textContent.includes('テスト通信エラー'));
    assert.equal(await page.evaluate(()=>test.getWrites().length),writeCount);
    assert.equal(await page.locator('#boxLabelPreviewDialog').isVisible(),false);
    await page.evaluate(()=>test.failWrite(false));
    await page.locator('#boxDeliveryRequired').selectOption('no');assert.equal(await page.locator('#boxCardPdf').isVisible(),false);
    await page.locator('#boxDeliveryRequired').selectOption('yes');
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(out,'pdf-settings-mobile.png')});
    downloadPromise=page.waitForEvent('download');await page.locator('#boxCardPdf').click();
    download=await downloadPromise;await download.saveAs(path.join(out,'label-mobile.pdf'));
    await page.screenshot({path:path.join(out,'pdf-mobile.png')});
    await page.locator('#boxLabelPreviewClose').click();await page.locator('#boxCardClose').click();
    await page.locator('#planDepartmentOccur').selectOption('1G');
    await page.getByRole('checkbox',{name:'発生部署 明示添付',exact:true}).check();
    await page.locator('#planFirstInstructions').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(out,'instructions-mobile.png')});
    assert.deepEqual(errors,[]);
    const {PDFDocument}=require(path.join(process.argv[2],'pdf-lib'));
    for(const name of ['label-1.pdf','label-2.pdf','label-4.pdf','label-8.pdf','label-mobile.pdf','label-browser-print.pdf']){
      const doc=await PDFDocument.load(fs.readFileSync(path.join(out,name)));
      const tolerance=name==='label-browser-print.pdf'?.5:.1;
      assert.equal(doc.getPageCount(),1);const size=doc.getPage(0).getSize();assert(Math.abs(size.width-595.276)<tolerance&&Math.abs(size.height-841.89)<tolerance);
    }
    console.log('PASS 1/2/4/8 A4 PDFs, mobile download, print unchanged, save failure, dependency retry without duplicate database write, draft/disabled guards, no page errors.');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
