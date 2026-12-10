import {serialKey,unitCost,dateKey} from './line_drop_core.mjs?v=touch-2';

export function priorLossAverages(events,today=new Date()){
  const at=offset=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset);
  const mondayOffset=-((today.getDay()+6)%7);
  const summarize=(start,end)=>{
    const from=dateKey(start),to=dateKey(end);
    let weekdays=0,costSen=0;
    for(const d=new Date(start);d<=end;d.setDate(d.getDate()+1)){
      if(d.getDay()!==0&&d.getDay()!==6)weekdays++;
    }
    for(const row of events){
      if(row.recordType==='scrap'&&row.dateKey>=from&&row.dateKey<=to)costSen+=row.quantity*row.unitCostSen;
    }
    return {from,to,weekdays,averageSen:Math.round(costSen/weekdays)};
  };
  return {week:summarize(at(mondayOffset-7),at(mondayOffset-1)),
    month:summarize(new Date(today.getFullYear(),today.getMonth()-1,1),new Date(today.getFullYear(),today.getMonth(),0))};
}

export function monthRange(month){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('対象月を選択してください');
  const [year,m]=month.split('-').map(Number),days=new Date(Date.UTC(year,m,0)).getUTCDate();
  return {year,month:m,days,from:month+'-01',to:month+'-'+String(days).padStart(2,'0')};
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

export function reportCsv(report,metric,labels){
  const cost=metric==='cost';
  const header=[labels.serial,labels.name,labels.type,labels.price,...Array.from({length:report.days},(_,i)=>i+1),labels.total];
  const body=report.rows.map(row=>[row.serialNo,row.name,row.kind==='assy'?'Assy':labels.part,row.unitCostSen/100,...(cost?row.dailyCost.map(v=>v/100):row.dailyQuantity),cost?row.costSen/100:row.quantity]);
  body.push([labels.total,'','','',...(cost?report.dailyCost.map(v=>v/100):report.dailyQuantity),cost?report.costSen/100:report.quantity]);
  const cell=value=>{let text=String(value??'');if(typeof value==='string'&&/^[\s]*[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
  return '\ufeff'+[header,...body].map(row=>row.map(cell).join(',')).join('\r\n');
}
