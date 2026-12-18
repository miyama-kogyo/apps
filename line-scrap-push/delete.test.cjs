const {test}=require('node:test');
const assert=require('node:assert/strict');
const {deleteScrapItems}=require('./delete');
const catalogId='a'.repeat(64),month='2026-12';
const rows=['6342','7641','6342','6342'].map((serialNo,i)=>({
  id:['s1_a','s1_b','s2_a','s3_a'][i],serialNo,quantity:3,unitCostSen:450,
  dateKey:'2026-12-17',seconds:100+i,nanos:100
}));
function fixture(){
  const writes=[];
  const db={collection:name=>{assert.equal(name,'lineDropEvents');return {doc:id=>id};},
    runTransaction:fn=>fn({
      getAll:async(...ids)=>ids.map(id=>({id,ref:id,data:()=>{
        const row=rows.find(r=>r.id===id);
        if(row)return {...row,recordType:'scrap',catalogId,createdAt:{seconds:row.seconds,nanoseconds:row.nanos}};
      }})),
      update:(id,patch)=>writes.push({id,patch})
    })};
  const run=(items,extra={},auth={uid:'anonymous-device'})=>deleteScrapItems(db,{auth,data:{items,catalogId,month,...extra}});
  return {run,writes};
}
test('only checked item IDs are marked, not a sibling or another occurrence of the same part',async()=>{
  const {run,writes}=fixture();
  assert.deepEqual(await run([rows[0],rows[2]]),{deleted:2});
  assert.deepEqual(writes.map(w=>w.id),['s1_a','s2_a']);
  for(const {patch} of writes){assert.equal(patch.recordType,'deletedScrap');assert.equal(patch.deletedBy,'anonymous-device');assert(patch.deletedAt);}
});
test('reject missing auth, stale selection, mixed lines and invalid requests before any write',async()=>{
  const {run,writes}=fixture();
  await assert.rejects(run([rows[0]],{},null),{code:'unauthenticated'});
  for(const items of [[],[rows[0],rows[0]],[{...rows[1],id:'a/b'}],Array(101).fill(rows[0])])
    await assert.rejects(run(items),{code:'invalid-argument'});
  for(const delta of [{quantity:7},{unitCostSen:1},{seconds:1},{nanos:0},{id:'missing'},{serialNo:'X'}])
    await assert.rejects(run([rows[0],{...rows[1],...delta}]),{code:'failed-precondition'});
  await assert.rejects(run([rows[1]],{catalogId:'b'.repeat(64)}),{code:'failed-precondition'});
  await assert.rejects(run([rows[1]],{month:'2026-11'}),{code:'invalid-argument'});
  assert.deepEqual(writes,[]);
});
