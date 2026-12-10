export const MAX_PRODUCTS=100;
const aliases={'630':'6338','50':'6342','49':'6341','51':'6343','48':'6339','126':'7643','125':'7642','45':'6322','3':'5796','52':'6340','860':'7556','7550':'7550','115':'7557','119':'7563','117':'7560','61':'7558','124':'7651','123':'7650','7Y08':'7610','116':'7559','118':'7562','10':'7561','7631':'7631','570':'7624','127':'7625','5U40':'6089','4039':'4039','7067':'7067','34':'5874'};
export function serialKey(value){const s=String(value??'').trim().normalize('NFC'),key=s.normalize('NFKC').toUpperCase();return Object.hasOwn(aliases,key)?aliases[key]:s;}
export function sharedMasterIndex(documents){
  const result=new Map();
  for(const document of documents){const key=serialKey(document.serialNo);if(!key)continue;const current=result.get(key);if(!current||document.serialNo===key||current.serialNo!==key&&document.revision>current.revision)result.set(key,document);}
  return result;
}
export function mergeProductMasters(products,photos,costs){
  return products.map(product=>{const key=serialKey(product.serialNo),photo=photos.get(key),cost=costs.get(key);return {...product,serialNo:key,name:photo?photo.productName:product.name,photo:photo?.photo||product.photo,unitCostSen:product.kind==='part'&&cost?cost.unitCostSen:product.unitCostSen};});
}
export function dateKey(date=new Date()){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
export function money(sen,locale='ja-JP'){return new Intl.NumberFormat(locale,{style:'currency',currency:'JPY',maximumFractionDigits:2}).format(sen/100);}
export function parsePrice(raw){const value=Number(raw),sen=Math.round(value*100);if(String(raw).trim()===''||!Number.isFinite(value)||sen<0||sen>100000000||Math.abs(value*100-sen)>0.00001)throw Error('単価は0～1,000,000円、小数第2位まで入力してください');return sen;}
export function unitCost(product,products){
  if(product.kind==='part')return product.unitCostSen;
  if(!product.components?.length)throw Error('Assyの構成部品を登録してください');
  return product.components.reduce((sum,c)=>{const part=products.find(p=>p.id===c.productId);if(!part||part.kind!=='part')throw Error('Assyの構成部品が見つかりません');return sum+part.unitCostSen*c.quantity;},0);
}
export function validateProducts(products){
  if(!Array.isArray(products)||products.length>MAX_PRODUCTS)throw Error(`1ラインの製品は${MAX_PRODUCTS}件までです`);
  const ids=new Set(),serials=new Set();
  for(const p of products){
    if(!/^[a-zA-Z0-9-]{1,80}$/.test(p.id)||ids.has(p.id))throw Error('製品IDが重複しています');ids.add(p.id);
    if(!p.serialNo||p.serialNo.length>60||p.serialNo!==serialKey(p.serialNo)||serials.has(p.serialNo))throw Error('整理Noが空欄、重複、または60文字を超えています');serials.add(p.serialNo);
    if(typeof p.name!=='string'||p.name.length>100||!['part','assy'].includes(p.kind)||typeof p.active!=='boolean')throw Error('製品の設定を確認してください');
    if(!p.photo||!/^https:\/\/firebasestorage\.googleapis\.com\//.test(p.photo.url)||!p.photo.path?.startsWith('dropped-items/'))throw Error('製品写真を登録してください');
    if(p.kind==='part'&&(!Number.isInteger(p.unitCostSen)||p.unitCostSen<0||p.unitCostSen>100000000||p.components.length))throw Error('単品の単価を確認してください');
    if(p.kind==='assy'){
      if(!Array.isArray(p.components)||!p.components.length||p.components.length>30)throw Error('構成部品は1～30種類で登録してください');
      const used=new Set();for(const c of p.components){if(used.has(c.productId)||!Number.isInteger(c.quantity)||c.quantity<1||c.quantity>999)throw Error('構成部品の重複・使用数を確認してください');used.add(c.productId);}
    }
    const cost=unitCost(p,products);if(!Number.isSafeInteger(cost)||cost<0||cost>100000000)throw Error('合計単価は1,000,000円までです');
  }
  return products;
}
export function buildEntries(products,quantities){
  validateProducts(products);
  return Object.entries(quantities).filter(([,qty])=>qty!==0).map(([id,qty])=>{
    const p=products.find(product=>product.id===id);
    if(!p||!p.active)throw Error('選択した製品が変更されています。数量を確認してください');
    if(!Number.isInteger(qty)||qty<1||qty>9999)throw Error('数量は1～9999で入力してください');
    return {productId:p.id,serialNo:p.serialNo,productName:p.name,kind:p.kind,quantity:qty,unitCostSen:unitCost(p,products),photo:p.photo,components:p.components.map(c=>{const part=products.find(item=>item.id===c.productId);return {productId:part.id,serialNo:part.serialNo,productName:part.name,quantity:c.quantity,unitCostSen:part.unitCostSen};})};
  });
}
export function cloneProducts(products){return JSON.parse(JSON.stringify(validateProducts(products)));}
