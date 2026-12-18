import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthRange,monthlyReport,reportCsv,priorBestScores,reportHeatScale,comparisonDates,dayReport} from '../line_scrap_report.mjs';
const event=(dateKey,quantity,unitCostSen,extra={})=>({serialNo:'6342',productName:'Part',kind:'part',recordType:'scrap',dateKey,quantity,unitCostSen,...extra});
test('hourly scrap reconciles to daily totals without counting historical placeholders at midnight',()=>{
  const day='2026-12-17',at=iso=>({toDate:()=>new Date(iso)});
  const row=event(day,2,123,{catalogId:'NK',occurredAt:at('2026-12-16T15:00:00Z')});
  const report=dayReport([row,{...row,quantity:1,unitCostSen:153,occurredAt:at('2026-12-16T15:59:59Z')},
    {...row,occurredAt:at('2026-12-17T14:59:59Z')},
    {...row,submissionId:'12345678-0000-5000-a000-000000000000'},
    {...row,occurredAt:null},{...row,occurredAt:at('2026-12-17T15:00:00Z')},
    {...row,recordType:'drop'},{...row,catalogId:'NL'},{...row,dateKey:'2026-12-16'}],'NK',day);
  assert.equal(report.products.length,1);
  assert.equal(report.hourlyQuantity[0],3);assert.equal(report.hourlyCost[0],399);
  assert.equal(report.products[0].hourlyCost[23],246);assert.equal(report.unknownQuantity,6);
  assert.equal(report.hourlyCost.reduce((a,b)=>a+b)+report.unknownCost,report.sen);
  assert.equal(report.quantity,11);
});
test('comparison markers follow the Tokyo date and only appear in their own month',()=>{
  const now=new Date('2027-01-03T15:00:00Z');
  const jan=comparisonDates('2027-01','ja-JP',now);
  assert.deepEqual(jan.days[3],{date:'1/4',weekday:'月',marker:'本日'});
  assert.equal(jan.days[0].marker,'前日');
  assert.equal(jan.nextMidnight,Date.parse('2027-01-04T15:00:00Z'));
  const rollover=new Date('2026-12-31T15:00:00Z');
  assert.equal(comparisonDates('2026-12','ja-JP',rollover).days.at(-1).marker,'前日');
  assert.deepEqual(comparisonDates('2027-01','ja-JP',rollover).days.filter(d=>d.marker).map(d=>d.marker),['本日']);
  assert(!comparisonDates('2026-11','ja-JP',rollover).days.some(d=>d.marker));
});
test('heat scale uses positive cells across the whole table, independently per metric',()=>{
  const report={rows:[{dailyQuantity:[0,2],dailyCost:[0,900]},{dailyQuantity:[6,10],dailyCost:[500,100]}]};
  const qty=reportHeatScale(report,false),cost=reportHeatScale(report,true);
  assert.deepEqual([qty.min,qty.max,qty.level(0),qty.level(2),qty.level(6),qty.level(10)],[2,10,null,0,2,4]);
  assert.deepEqual([cost.min,cost.max,cost.level(900),cost.level(500),cost.level(100)],[100,900,4,2,0]);
  assert.equal(reportHeatScale({rows:[{dailyCost:[0,55,55]}]},true).level(55),0);
  assert.equal(reportHeatScale({rows:[]},false).max,0);
});
test('best registered weekday sums the entire day, keeps ties, excludes weekends and non-scrap',()=>{
  const rows=[event('2025-12-01',1,12),event('2025-12-29',2,125),event('2025-12-29',1,50),event('2025-12-30',1,300),event('2026-01-03',1,0),event('2026-01-05',1,0),event('2025-12-31',1,0,{recordType:'drop'})];
  assert.deepEqual(priorBestScores(rows,new Date(2026,0,5)),{
    week:{from:'2025-12-29',to:'2026-01-04',bestSen:300,dates:['2025-12-29','2025-12-30']},
    month:{from:'2025-12-01',to:'2025-12-31',bestSen:12,dates:['2025-12-01']}});
});
test('no eligible day is distinct from a registered zero-cost day',()=>{
  const result=priorBestScores([event('2024-02-29',1,0)],new Date(2024,2,3));
  assert.deepEqual(result.week,{from:'2024-02-19',to:'2024-02-25',bestSen:null,dates:[]});
  assert.deepEqual(result.month,{from:'2024-02-01',to:'2024-02-29',bestSen:0,dates:['2024-02-29']});
});
test('calendar handles month ends and leap years',()=>{assert.equal(monthRange('2024-02').days,29);assert.equal(monthRange('2026-02').days,28);assert.equal(monthRange('2026-11').days,30);assert.throws(()=>monthRange('2026-13'));});
test('scrap only, fixed historical prices and canonical serial keys',()=>{const result=monthlyReport([event('2026-11-01',2,125,{serialNo:'50'}),event('2026-11-01',1,200),event('2026-11-30',3,125),event('2026-12-01',99,125),event('2026-11-01',99,125,{recordType:'drop'}),event('2026-11-01',99,125,{recordType:undefined})],'2026-11');assert.equal(result.rows.length,2);assert.equal(result.quantity,6);assert.equal(result.costSen,825);assert.equal(result.dailyQuantity[0],3);assert.equal(result.dailyCost[29],375);assert.equal(result.rows[0].serialNo,'6342');});
test('zero-cost scrap and zero-count active products remain visible',()=>{const result=monthlyReport([event('2026-11-02',1,0)],'2026-11',[{id:'B',serialNo:'B',name:'B',kind:'part',active:true,unitCostSen:250,components:[]}]);assert.equal(result.rows.length,2);assert.equal(result.quantity,1);assert.equal(result.costSen,0);});
test('CSV quotes names, preserves numeric amounts, and prevents formula injection',()=>{const result=monthlyReport([event('2026-11-01',2,125,{productName:'=1+1',serialNo:'A,"B'})],'2026-11');const csv=reportCsv(result,'cost',{serial:'No',name:'Name',type:'Type',price:'JPY',total:'Total',part:'Part'});assert(csv.startsWith('\ufeff'));assert(csv.includes('"\'=1+1"'));assert(csv.includes('"A,""B"'));assert(csv.includes('"1.25","2.5"'));assert(csv.endsWith('"2.5"'));});
