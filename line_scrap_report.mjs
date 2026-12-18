import {serialKey,unitCost,dateKey} from './line_drop_core.mjs?v=touch-2';

export function priorBestScores(events,today=new Date()){
  const at=offset=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset);
  const mondayOffset=-((today.getDay()+6)%7);
  const summarize=(start,end)=>{
    const from=dateKey(start),to=dateKey(end),totals=new Map();
    for(const row of events){
      if(row.recordType!=='scrap'||!(row.dateKey>=from&&row.dateKey<=to))continue;
      const day=new Date(row.dateKey+'T00:00:00Z').getUTCDay();
      if(day>=1&&day<=5)totals.set(row.dateKey,(totals.get(row.dateKey)||0)+row.quantity*row.unitCostSen);
    }
    const bestSen=totals.size?Math.min(...totals.values()):null;
    return {from,to,bestSen,dates:[...totals.keys()].filter(d=>totals.get(d)===bestSen).sort()};
  };
  return {week:summarize(at(mondayOffset-7),at(mondayOffset-1)),
    month:summarize(new Date(today.getFullYear(),today.getMonth()-1,1),new Date(today.getFullYear(),today.getMonth(),0))};
}

export function monthRange(month){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('対象月を選択してください');
  const [year,m]=month.split('-').map(Number),days=new Date(Date.UTC(year,m,0)).getUTCDate();
  return {year,month:m,days,from:month+'-01',to:month+'-'+String(days).padStart(2,'0')};
}

const tokyoDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'});
const tokyoHour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',hourCycle:'h23'});
function scrapHour(row){
  const at=row.occurredAt?.toDate?.()??row.occurredAt;
  if(!(at instanceof Date)||!Number.isFinite(at.getTime())||tokyoDay.format(at)!==row.dateKey)return null;
  // Historical Excel imports use a deterministic v5 submission ID and a midnight placeholder.
  if(row.submissionId?.[14]==='5'&&at.getTime()===Date.parse(row.dateKey+'T00:00:00+09:00'))return null;
  return Number(tokyoHour.format(at));
}

export function dayReport(events,catalogId,day){
  const items=new Map(),bins=()=>Array(24).fill(0);
  const report={products:[],quantity:0,sen:0,hourlyQuantity:bins(),hourlyCost:bins(),unknownQuantity:0,unknownCost:0};
  for(const row of events){
    if(row.catalogId!==catalogId||row.dateKey!==day||row.recordType!=='scrap')continue;
    const key=serialKey(row.serialNo),qty=row.quantity,sen=qty*row.unitCostSen;
    const item=items.get(key)||{key,name:row.productName,quantity:0,sen:0,hourlyQuantity:bins(),hourlyCost:bins()};
    item.photo||=row.photo?.url;
    items.set(key,item);
    const hour=scrapHour(row);
    for(const group of [item,report]){
      group.quantity+=qty;group.sen+=sen;
      if(hour!==null){group.hourlyQuantity[hour]+=qty;group.hourlyCost[hour]+=sen;}
    }
    if(hour===null){report.unknownQuantity+=qty;report.unknownCost+=sen;}
  }
  report.products=[...items.values()];
  return report;
}

export function comparisonDates(month,language,now=new Date()){
  const range=monthRange(month),today=tokyoDay.format(now),prev=new Date(today+'T00:00:00Z');
  do{prev.setUTCDate(prev.getUTCDate()-1);}while([0,6].includes(prev.getUTCDay()));
  const previous=prev.toISOString().slice(0,10);
  const fmt=opts=>new Intl.DateTimeFormat(language,{timeZone:'UTC',calendar:'gregory',...opts});
  const md=fmt({month:'numeric',day:'numeric'}),wd=fmt({weekday:'short'});
  const days=Array.from({length:range.days},(_,i)=>{
    const key=month+'-'+String(i+1).padStart(2,'0'),d=new Date(key+'T00:00:00Z');
    return {date:md.format(d),weekday:wd.format(d),marker:key===today?'本日':key===previous?'前日':null};
  });
  return {days,nextMidnight:Date.parse(today+'T00:00:00+09:00')+86400000};
}

export function monthlyReport(events,month,products=[]){
  const range=monthRange(month),rows=new Map(),dailyQuantity=Array(range.days).fill(0),dailyCost=Array(range.days).fill(0);
  const makeRow=p=>({serialNo:serialKey(p.serialNo),name:p.productName??p.name??'',kind:p.kind,unitCostSen:p.unitCostSen,photo:p.photo,dailyQuantity:Array(range.days).fill(0),dailyCost:Array(range.days).fill(0),quantity:0,costSen:0});
  // Separate unit-price changes into rows so daily and monthly amounts reconcile.
  for(const event of events){
    if(event.recordType!=='scrap'||event.dateKey<range.from||event.dateKey>range.to)continue;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(event.dateKey)||!Number.isInteger(event.quantity)||event.quantity<1||!Number.isSafeInteger(event.unitCostSen)||event.unitCostSen<0)throw Error('集計データを確認してください');
    const index=Number(event.dateKey.slice(-2))-1;if(index<0||index>=range.days)throw Error('集計データを確認してください');
    const key=JSON.stringify([serialKey(event.serialNo),event.kind,event.unitCostSen]);
    if(!rows.has(key))rows.set(key,makeRow(event));
    const row=rows.get(key),cost=event.quantity*event.unitCostSen;
    row.dailyQuantity[index]+=event.quantity;row.dailyCost[index]+=cost;row.quantity+=event.quantity;row.costSen+=cost;
    dailyQuantity[index]+=event.quantity;dailyCost[index]+=cost;
  }
  const represented=new Set([...rows.values()].map(row=>row.serialNo));
  for(const product of products){if(product.active&&!represented.has(serialKey(product.serialNo))){rows.set(product.id,makeRow({...product,unitCostSen:unitCost(product,products)}));represented.add(serialKey(product.serialNo));}}
  return {...range,rows:[...rows.values()].sort((a,b)=>a.serialNo.localeCompare(b.serialNo,'ja',{numeric:true})||a.unitCostSen-b.unitCostSen),dailyQuantity,dailyCost,quantity:dailyQuantity.reduce((a,b)=>a+b,0),costSen:dailyCost.reduce((a,b)=>a+b,0)};
}

export function reportHeatScale(report,cost){
  return heatScale(report.rows.map(row=>cost?row.dailyCost:row.dailyQuantity));
}
export function heatScale(valueGroups){
  let min=Infinity,max=0;
  for(const group of valueGroups)for(const n of group){
    if(n>0){min=Math.min(min,n);max=Math.max(max,n);}
  }
  return {min:max?min:0,max,level:n=>!n?null:min===max?0:Math.round(4*(n-min)/(max-min))};
}

export function reportCsv(report,metric,labels){
  const cost=metric==='cost';
  const header=[labels.serial,labels.name,labels.type,labels.price,...Array.from({length:report.days},(_,i)=>i+1),labels.total];
  const body=report.rows.map(row=>[row.serialNo,row.name,row.kind==='assy'?'Assy':labels.part,row.unitCostSen/100,...(cost?row.dailyCost.map(v=>v/100):row.dailyQuantity),cost?row.costSen/100:row.quantity]);
  body.push([labels.total,'','','',...(cost?report.dailyCost.map(v=>v/100):report.dailyQuantity),cost?report.costSen/100:report.quantity]);
  const cell=value=>{let text=String(value??'');if(typeof value==='string'&&/^[\s]*[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
  return '\ufeff'+[header,...body].map(row=>row.map(cell).join(',')).join('\r\n');
}
