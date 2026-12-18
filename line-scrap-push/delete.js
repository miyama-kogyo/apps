const {HttpsError}=require('firebase-functions/v2/https');
const {FieldValue}=require('firebase-admin/firestore');
const {validLine}=require('./notice');

async function deleteScrapItems(db,request){
  const uid=request.auth?.uid;
  if(!uid)throw new HttpsError('unauthenticated','Sign in required');
  const {catalogId,month,items}=request.data||{};
  const invalid=()=>new HttpsError('invalid-argument','Invalid scrap selection');
  if(!validLine(catalogId)||typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||
     !Array.isArray(items)||!items.length||items.length>100)throw invalid();
  const selected=new Map();
  for(const item of items){
    if(typeof item?.id!=='string'||!item.id||item.id.length>200||item.id.includes('/')||
       selected.has(item.id)||typeof item.serialNo!=='string'||typeof item.dateKey!=='string'||
       !item.dateKey.startsWith(month+'-')||!Number.isSafeInteger(item.quantity)||!Number.isSafeInteger(item.unitCostSen))throw invalid();
    selected.set(item.id,item);
  }
  const events=db.collection('lineDropEvents');
  return db.runTransaction(async tx=>{
    const snapshots=await tx.getAll(...items.map(item=>events.doc(item.id)));
    for(const doc of snapshots){
      const row=doc.data(),expected=selected.get(doc.id);
      if(!row||row.recordType!=='scrap'||row.catalogId!==catalogId||row.dateKey!==expected.dateKey||
         row.serialNo!==expected.serialNo||row.quantity!==expected.quantity||row.unitCostSen!==expected.unitCostSen||
         (row.createdAt?.seconds??null)!==expected.seconds||(row.createdAt?.nanoseconds??null)!==expected.nanos){
        throw new HttpsError('failed-precondition','Scrap entry changed');
      }
    }
    // Preserve the submission receipt so retries cannot recreate a deleted item.
    for(const doc of snapshots)tx.update(doc.ref,{recordType:'deletedScrap',deletedAt:FieldValue.serverTimestamp(),deletedBy:uid});
    return {deleted:snapshots.length};
  });
}
module.exports={deleteScrapItems};
