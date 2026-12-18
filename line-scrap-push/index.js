const {onCall,HttpsError} = require('firebase-functions/v2/https');
const {onDocumentCreated} = require('firebase-functions/v2/firestore');
const {defineSecret} = require('firebase-functions/params');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore,FieldValue} = require('firebase-admin/firestore');
const push = require('web-push');
const {hash,validLine,subscriptionOf,noticeFor,productImage,withProductImage} = require('./notice');
const {deleteScrapItems}=require('./delete');

initializeApp();
const db=getFirestore();
exports.deleteLineScrapItems=onCall({
  region:'asia-northeast1',maxInstances:3,cors:['https://miyama-kogyo.github.io']
},req=>deleteScrapItems(db,req));
// Existing server-only namespace; never expose subscription keys to other clients.
const root=db.doc('anomalyNoticePrivate/lineScrapPush');
const devices=root.collection('devices');
const secret=defineSecret('LINE_SCRAP_VAPID');
const options={region:'asia-northeast1',maxInstances:3,secrets:[secret]};
function send(subscription,notice) {
  return push.sendNotification(subscription,JSON.stringify(notice),{
    vapidDetails:{subject:'https://miyama-kogyo.github.io/apps/line_dropped_items.html',
      publicKey:'BNH1bnwAyzRL9Ji-Q7fCItjkxhqcPi71wnJdkKg6ZjdlAU5lu897FfMxgi8Y2QQ1J3nITr1ZHHQij60u_ifUXtk',privateKey:secret.value().trim()},
    TTL:600,urgency:'high',timeout:10000
  });
}
exports.lineScrapSettings=onCall({...options,cors:['https://miyama-kogyo.github.io']},async req=>{
  if(!req.auth)throw new HttpsError('unauthenticated','Sign in required');
  const {action,lines,subscription:input}=req.data||{};
  const subscription=subscriptionOf(input);
  if(!subscription)throw new HttpsError('invalid-argument','Invalid subscription');
  const ref=devices.doc(hash(subscription.endpoint));
  const result=await db.runTransaction(async tx=>{
    const saved=(await tx.get(ref)).data();
    if(saved && (saved.subscription.keys.auth!==subscription.keys.auth ||
        saved.subscription.keys.p256dh!==subscription.keys.p256dh))throw new HttpsError('permission-denied','Device mismatch');
    if(action==='load')return {lines:saved?.lines||[]};
    if(action==='remove'){tx.delete(ref);return {lines:[]};}
    if(action==='save' && Array.isArray(lines) && lines.length && lines.length<=500 && lines.every(validLine)){
      const selected=[...new Set(lines)];
      tx.set(ref,{subscription,lines:selected,updatedAt:FieldValue.serverTimestamp()},{merge:true});
      return {lines:selected};
    }
    if(action==='test' && saved){
      if(Date.now()-saved.lastTest?.toMillis()<10000)throw new HttpsError('resource-exhausted','Please wait');
      tx.update(ref,{lastTest:FieldValue.serverTimestamp()});
      return {lines:saved.lines};
    }
    throw new HttpsError('invalid-argument','Invalid settings');
  });
  if(action==='test'){
    const line=result.lines[0];
    const catalog=await db.collection('lineDropCatalogs').doc(line).get();
    const product=catalog.get('products')?.find(item=>item.active!==false&&productImage(item));
    const body=product?'テスト通知｜'+product.serialNo:'テスト通知';
    try{await send(subscription,withProductImage({title:'廃却品カウント',body,tag:'scrap-test',line},product));}
    catch{throw new HttpsError('unavailable','Push delivery failed');}
  }
  return result;
});

// One receipt and all its items are committed in the same transaction.
exports.notifyLineScrap=onDocumentCreated({...options,document:'lineDropSubmissions/{submissionId}',retry:true},async event=>{
  const receipt=event.data.data(),id=event.params.submissionId;
  if(!validLine(receipt.catalogId)||!/^[-a-f0-9]{36}$/.test(id)||Date.now()-event.data.createTime.toMillis()>600000)return;
  const targets=await devices.where('lines','array-contains',receipt.catalogId).get();
  if(targets.empty)return;
  const items=await db.collection('lineDropEvents').where('submissionId','==',id).limit(101).get();
  const notice=noticeFor(id,receipt,items.docs.map(doc=>doc.data()));
  if(!notice)return;
  // On redelivery retry only unfinished devices. A short lease covers concurrent triggers.
  const deliveries=root.collection('receipts').doc(id).collection('deliveries');
  let retry=false;
  for(const device of targets.docs){
    const ref=deliveries.doc(device.id);
    const state=await db.runTransaction(async tx=>{
      const status=(await tx.get(ref)).data();
      if(status?.done)return 'done';
      if(status?.until>Date.now())return 'busy';
      const current=(await tx.get(device.ref)).data();
      if(!current?.lines.includes(notice.line)||current.updatedAt.toMillis()>event.data.createTime.toMillis())return 'done';
      tx.set(ref,{until:Date.now()+30000});
      return 'send';
    });
    if(state==='done')continue;
    if(state==='busy'){retry=true;continue;}
    try{await send(device.get('subscription'),notice);}
    catch(err){
      if([404,410].includes(err.statusCode)){
        await device.ref.delete({lastUpdateTime:device.updateTime}).catch(e=>{if(e.code!==9)throw e;});
      }else{
        console.warn('Scrap push failed',err.statusCode||'network');
        await ref.delete();retry=true;continue;
      }
    }
    await ref.set({done:true});
  }
  if(retry)throw new Error('Retry pending scrap push deliveries');
});
