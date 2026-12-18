const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const context={module:{exports:{}},TextEncoder,crypto:require('node:crypto').webcrypto};
vm.runInNewContext(fs.readFileSync(__dirname+'/change-first-article.js','utf8'),context);
const F=context.module.exports;
const env={module:{exports:{}},FirstArticle:F};
vm.runInNewContext(fs.readFileSync(__dirname+'/change-serial-master.js','utf8'),env);
const M=env.module.exports;
const head=[['回答書№ Reply Report',50,760,80],['Q00A01',68,741,40]];
const list=[['工程変更品番',140,800,60],['整理NO',80,800,34],['整理NO',330,800,34],['影響を受ける品番',405,800,70],
['0012',84,780,27],['ABC123-0001',138,780,80],['sample',245,780,38],
['0013',332,780,27],['ABC123-0002',406,780,80],['0013',332,768,27],['ABC123-0002',406,768,80]];
const {number,rows}=F.parsePages([head,list]);
assert.equal(number,'Q00A01');assert.equal(rows.length,2);
assert.equal(rows[0].serial,'0012');assert.equal(rows[1].impact,true);
assert.throws(()=>F.parsePages([[],list]));
assert.throws(()=>F.parsePages([[...head,['Q00A02',68,736,40]],list]));
assert.equal(F.parsePages([head,list.filter(r=>r[0]!=='0012')]).rows[0].serial,'');
const omitted=F.parsePages([head,list.filter(r=>!['0012','0013','整理NO'].includes(r[0]))]).rows;
assert.equal(omitted.length,2);assert(omitted.every(r=>!r.serial));assert(omitted[1].impact);
const master={modified:'2026-12-01T00:00:00Z',index:M.indexRows([
  {A:'0012',B:'ＡＢＣ１２３－０００１',J:'号口',line:2},
  {A:'0012',B:'abc123-0001',J:'号口',line:3},
  {A:'0013',B:'ABC123-0002',J:'号口',line:4},
  {A:'Q345',B:'ABC123-0002',J:'号試',line:5},
  {A:'',B:'ABC123-0003',line:6},
  {A:'CB012',B:'ABC123-0004',line:7}
])};
assert.equal(M.resolve(omitted[0],master).serial,'0012');
assert.equal(M.resolve(omitted[0],null).serialSource,'unlinked');
assert.equal(M.resolve(omitted[1],master).serial,'');
assert.equal(M.resolve(omitted[1],master).choices.length,2);
assert.equal(M.resolve({...omitted[1],pdfSerial:'0013'},master).serialSource,'pdf');
assert.equal(M.resolve({sku:'ABC123-0001Z'},master).serial,'0012');
assert.equal(M.resolve({sku:'ABC123-0001Z'},master).revisionIgnored,true);
assert.equal(M.resolve({sku:'ABC123-00012'},master).serialSource,'absent');
const variants={modified:master.modified,index:M.indexRows([
  {A:'0021',B:'ABC123-0020C',line:2},
  {A:'0021',B:'ABC123-0020D',line:3},
  {A:'0022',B:'ABC123-0021A',line:4},
  {A:'0023',B:'ABC123-0021B',line:5},
  {A:'0024',B:'ABC123-9G10Aa',line:6},
  {A:'0025',B:'ABC123-000A',line:7}
])};
const lookup=sku=>M.resolve({sku},variants);
for(const sku of ['ABC123-0020','ABC123-0020A','ＡＢＣ１２３－００２０ｂ','ABC1230020AB']){
  const found=lookup(sku);
  assert.equal(found.serial,'0021');assert.equal(found.revisionIgnored,true);
}
assert.equal(lookup('ABC123-0021B').serial,'0023');
assert.equal(lookup('ABC123-0021B').revisionIgnored,false);
assert.equal(lookup('ABC123-0021C').serial,'');
assert.equal(lookup('ABC123-0021C').choices.length,2);
assert.equal(lookup('ABC123-0021').serialSource,'choose');
assert.equal(lookup('ABC123-9G10B').serial,'0024');
assert.equal(lookup('ABC123-9G11B').serialSource,'absent');
assert.equal(lookup('ABC123-000B').serialSource,'absent');
assert.equal(lookup('ABC123-00201').serialSource,'absent');
assert.equal(lookup('ABC123-0020A1').serialSource,'absent');
assert.equal(lookup('ABC124-0020').serialSource,'absent');
assert.equal(M.resolve({sku:'ABC123-0020A',pdfSerial:'0123'},variants).serial,'0123');
assert.equal(M.resolve({sku:'ABC123-0003'},master).serialSource,'invalid');
assert.equal(M.resolve({sku:'ABC123-0004'},master).serial,'CB012');
assert.equal(F.partKey('ＡＢＣ１２３－０００１'),'ABC123-0001');
assert.equal(F.partKey('abc1230001'),'ABC123-0001');
assert.notEqual(F.partKey('ABC123-0001A'),F.partKey('ABC123-0001B'));
assert.throws(()=>F.parsePages([head,list.filter(r=>r[0]!=='ABC123-0002')]));
assert.throws(()=>F.parsePages([head,[...list,['0031',84,750,27],['ABC123-0001',138,750,80]]]));
(async()=>{
 const data={lineName:'L',content:'テスト'};
 const records=await F.prepare(number,rows,data);
 const original={sku:'ABC123-0020B',page:2,impact:false};
 const [viaLookup]=await F.prepare(number,[{...original,...lookup(original.sku)}],data);
 const [viaPdf]=await F.prepare(number,[{...original,serial:'0021'}],data);
 assert.equal(viaLookup.id,viaPdf.id);
 const wrongRev=await F.transition(viaLookup.data,0,{role:'make',who:'team',sku:'ABC123-0020C',lot:'L1'});
 assert.equal(wrongRev.phase,'hold');
 const auto=await F.prepare(number,[{...omitted[0],...M.resolve(omitted[0],master)}],data);
 assert.equal(auto[0].data.firstArticle.serialSource,'auto');
 assert.equal(auto[0].data.firstArticle.masterModified,master.modified);
 assert.equal(auto[0].id,records[0].id);
 await assert.rejects(F.prepare(number,omitted,data));
 await assert.rejects(F.prepare(number,[{...omitted[1],...M.resolve(omitted[1],master)}],data));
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

