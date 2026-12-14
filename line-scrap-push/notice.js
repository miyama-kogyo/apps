const {createHash, ECDH} = require('node:crypto');
const hash = text => createHash('sha256').update(text).digest('hex');
const validLine = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);

function subscriptionOf(input) {
  try {
    const {endpoint,keys:{auth,p256dh}} = input;
    if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
        !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname)) return null;
    if (typeof auth !== 'string' || typeof p256dh !== 'string' || !/^[\w-]{22}$/.test(auth) ||
        !/^[\w-]{87}$/.test(p256dh) || !ECDH.convertKey(Buffer.from(p256dh,'base64url'),'prime256v1')) return null;
    return {endpoint:url.href,keys:{auth,p256dh}};
  } catch {return null;}
}

function productImage(row) {
  const raw=row?.photo?.url;
  if(typeof raw!=='string'||raw.length>1500)return;
  try {
    const url=new URL(raw);
    if(url.origin!=='https://firebasestorage.googleapis.com'||url.username||url.password||
       !decodeURIComponent(url.pathname).startsWith('/v0/b/abnreport-fd733.firebasestorage.app/o/dropped-items/')||
       url.searchParams.get('alt')!=='media')return;
    return url.href;
  } catch {return;}
}

function withProductImage(notice,product) {
  const image=productImage(product);
  if(!image)return notice;
  const rich={...notice,image};
  // Allow for Web Push encryption overhead; never lose a notification over a long download URL.
  return Buffer.byteLength(JSON.stringify(rich))<=3900?rich:notice;
}

function noticeFor(id,receipt,rows) {
  if (!rows.length || rows.length !== receipt.recordCount || !validLine(receipt.catalogId)) return null;
  const {department,lineName} = rows[0];
  if (hash(department+'\n'+lineName) !== receipt.catalogId) return null;
  let qty=0,sen=0;
  for (const row of rows) {
    if (row.recordType !== 'scrap' || row.submissionId !== id || row.createdBy !== receipt.createdBy ||
        row.catalogId !== receipt.catalogId || !Number.isSafeInteger(row.quantity) || row.quantity < 1 ||
        !Number.isSafeInteger(row.unitCostSen) || row.unitCostSen < 0) return null;
    qty += row.quantity;
    sen += row.quantity * row.unitCostSen;
  }
  const loss=row=>row.quantity*row.unitCostSen;
  const ranked=rows.slice().sort((a,b)=>loss(b)-loss(a));
  const featured=ranked.find(productImage);
  const shown=featured?[featured,...ranked.filter(row=>row!==featured)]:rows;
  const parts=shown.slice(0,2).map(r=>r.serialNo+' × '+r.quantity).join('、');
  return withProductImage({title:department+' / '+lineName+'｜廃却品登録',
    body:(sen/100).toLocaleString('ja-JP',{maximumFractionDigits:2})+'円・合計'+qty+'個\n'+parts+(rows.length>2?' ほか'+(rows.length-2)+'品目':''),
    line:receipt.catalogId,tag:'scrap-'+id},featured);
}
module.exports={hash,validLine,subscriptionOf,noticeFor,productImage,withProductImage};
