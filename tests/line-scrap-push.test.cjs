const test=require('node:test');
const assert=require('node:assert/strict');
const {createECDH,randomBytes}=require('node:crypto');
const {hash,subscriptionOf,noticeFor}=require('../line-scrap-push/notice');

test('group scrap only within one saved submission and line, at historical prices',()=>{
  const catalogId=hash('5G\nNK'),receipt={recordCount:2,catalogId,createdBy:'uid'};
  const row={submissionId:'a',catalogId,department:'5G',lineName:'NK',recordType:'scrap',createdBy:'uid',serialNo:'6342',quantity:2,unitCostSen:155};
  const rows=[row,{...row,serialNo:'7641',quantity:1,unitCostSen:1570}];
  const notice=noticeFor('a',receipt,rows);
  assert.equal(notice.line,catalogId);
  assert.equal(notice.tag,'scrap-a');
  assert.match(notice.body,/18\.8円・合計3個\n6342 × 2、7641 × 1/);
  assert.equal(noticeFor('a',receipt,[row]),null);
  for(const change of [{catalogId:hash('5G\nNL')},{submissionId:'b'},{recordType:'drop'},{createdBy:'other'}])
    assert.equal(noticeFor('a',receipt,[row,{...row,...change}]),null);
});
const photoUrl='https://firebasestorage.googleapis.com/v0/b/abnreport-fd733.firebasestorage.app/o/dropped-items%2Ftest%2Fpart?alt=media&token=test';
test('photo belongs to the first listed item with the largest photographed loss',()=>{
  const catalogId=hash('5G\nNK');
  const row={submissionId:'a',catalogId,department:'5G',lineName:'NK',recordType:'scrap',createdBy:'uid'};
  const rows=[
    {...row,serialNo:'A',quantity:1,unitCostSen:300,photo:{url:photoUrl+'a'}},
    {...row,serialNo:'B',quantity:1,unitCostSen:600,photo:null},
    {...row,serialNo:'C',quantity:4,unitCostSen:100,photo:{url:photoUrl+'c'}}
  ];
  const make=items=>noticeFor('a',{recordCount:items.length,catalogId,createdBy:'uid'},items);
  assert.equal(make([rows[0]]).image,photoUrl+'a');
  assert.equal(make(rows).image,photoUrl+'c');
  assert.match(make(rows).body,/13円・合計6個\nC × 4、B × 1 ほか1品目/);
  for(const url of ['bad',photoUrl.replace('abnreport-fd733','other'),photoUrl.replace('dropped-items','unrelated'),photoUrl+'x'.repeat(4000)]){
    const notice=make([{...rows[0],photo:{url}}]);
    assert.equal(notice.image,undefined);assert.match(notice.body,/A × 1/);
  }
});
test('worker uses the product in compact and expanded notices and falls back on failure',async()=>{
  const handlers={},calls=[];
  const self={addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,opts)=>{
    calls.push(opts);if(title==='fail'&&opts.image)throw Error('unsupported');
  }}};
  const path=require('node:path').join(__dirname,'../line-scrap-sw.js');
  require('node:vm').runInNewContext(require('node:fs').readFileSync(path,'utf8'),{self});
  const deliver=(title,image)=>new Promise(resolve=>handlers.push({data:{json:()=>({title,image,line:'NK',tag:'scrap-a'})},waitUntil:resolve}));
  await deliver('ok',photoUrl);assert.equal(calls[0].image,photoUrl);assert.equal(calls[0].icon,photoUrl);
  await deliver('fail',photoUrl);assert.equal(calls.length,3);assert.equal(calls[2].image,undefined);
  await deliver('no photo');assert.equal(calls[3].icon,'./assets/abn-notify-icon.png');
});
test('only supported HTTPS push services and valid subscription keys',()=>{
  const keys={p256dh:createECDH('prime256v1').generateKeys('base64url'),auth:randomBytes(16).toString('base64url')};
  for(const host of ['fcm.googleapis.com','web.push.apple.com','updates.push.services.mozilla.com','wns2-db5p.notify.windows.com']){
    const sub={endpoint:'https://'+host+'/device',keys};
    assert.deepEqual(subscriptionOf(sub),sub);
    assert.equal(subscriptionOf({...sub,keys:{...keys,auth:''}}),null);
  }
  for(const endpoint of ['http://fcm.googleapis.com/a','https://example.org/test','https://fcm.googleapis.com.example.org/x','https://web.push.apple.com:8080/x'])
    assert.equal(subscriptionOf({endpoint,keys}),null);
});
