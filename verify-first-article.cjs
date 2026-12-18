const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const context={module:{exports:{}},TextEncoder,crypto:require('node:crypto').webcrypto};
vm.runInNewContext(fs.readFileSync(__dirname+'/change-first-article.js','utf8'),context);
const F=context.module.exports;
const head=[['回答書№ Reply Report',50,760,80],['Q00A01',68,741,40]];
const list=[['工程変更品番',140,800,60],['整理NO',80,800,34],['整理NO',330,800,34],['影響を受ける品番',405,800,70],
['0012',84,780,27],['ABC123-0001',138,780,80],['sample',245,780,38],
['0013',332,780,27],['ABC123-0002',406,780,80],['0013',332,768,27],['ABC123-0002',406,768,80]];
const {number,rows}=F.parsePages([head,list]);
assert.equal(number,'Q00A01');assert.equal(rows.length,2);
assert.equal(rows[0].serial,'0012');assert.equal(rows[1].impact,true);
assert.throws(()=>F.parsePages([[],list]));
assert.throws(()=>F.parsePages([[...head,['Q00A02',68,736,40]],list]));
assert.throws(()=>F.parsePages([head,list.filter(r=>r[0]!=='0012')]));
assert.throws(()=>F.parsePages([head,list.filter(r=>r[0]!=='ABC123-0002')]));
assert.throws(()=>F.parsePages([head,[...list,['0031',84,750,27],['ABC123-0001',138,750,80]]]));
(async()=>{
 const data={lineName:'L',content:'テスト'};
 const records=await F.prepare(number,rows,data);
 assert.equal(records.length,2);assert.notEqual(records[0].id,records[1].id);
 assert(!JSON.stringify(records).includes(number));
 assert(!JSON.stringify(records).includes('ABC123'));
 assert.equal(records[1].id,(await F.prepare(number,rows.slice(1),data))[0].id);
 const ref=(_,c,id)=>id,writes=[];
 const tx=async(_,f)=>f({get:async id=>({exists:()=>id===records[1].id}),set:(id,v)=>writes.push(id)});
 await assert.rejects(F.issue({},ref,tx,records),/重複/);assert.equal(writes.length,0);
 const item=records[0].data;
 const step=(role,input={},who=role)=>F.transition(item,item.firstArticle.rev,{role,who,...input});
 const physical={sku:'ABC123-0001',lot:'L0001'};
 await assert.rejects(step('ship',{number,...physical}));
 item.firstArticle=await step('qc',{number});
 await assert.rejects(F.transition(item,0,{who:'test',role:'make',...physical}));
 item.firstArticle=await step('make',physical);
 await assert.rejects(step('ship',{number,...physical},'qc'));
 for(const bad of [{number:'Q00A02'},{sku:'ABC123-0002'},{lot:'L0002'}]){
   const held=await step('ship',{number,...physical,...bad});
   assert.equal(held.phase,'hold');assert(!held.qc&&!held.make);
   const hold={...item,firstArticle:held};
   await assert.rejects(F.transition(hold,held.rev,{role:'ship',who:'test',number,...physical}));
   await assert.rejects(F.transition(hold,held.rev,{role:'reset',who:'test'}));
   const reset=await F.transition(hold,held.rev,{role:'reset',who:'test',reason:'原本再確認'});
   assert.equal(reset.phase,'waiting');assert(!reset.qc&&!reset.make);
 }
 item.firstArticle=await step('ship',{number,...physical});
 assert.equal(item.firstArticle.phase,'released');assert.equal(item.firstArticle.history.length,3);
 await assert.rejects(step('ship',{number,...physical}));
 console.log('PASS PDF pairing, duplicates and atomicity, stale updates, independent checks, mismatch, correction and release.');
})().catch(err=>{console.error(err);process.exitCode=1;});

