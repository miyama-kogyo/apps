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
