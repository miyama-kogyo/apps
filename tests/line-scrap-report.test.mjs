import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthRange,monthlyReport,reportCsv,priorLossAverages} from '../line_scrap_report.mjs';
const event=(dateKey,quantity,unitCostSen,extra={})=>({serialNo:'6342',productName:'Part',kind:'part',recordType:'scrap',dateKey,quantity,unitCostSen,...extra});
test('prior periods include weekend costs but divide by all weekdays across the year boundary',()=>{
  const rows=[event('2025-12-01',1,1000),event('2025-12-29',2,125),event('2026-01-03',1,250),event('2026-01-05',1,900),event('2025-12-31',1,999,{recordType:'drop'})];
  assert.deepEqual(priorLossAverages(rows,new Date(2026,0,5)),{
    week:{from:'2025-12-29',to:'2026-01-04',weekdays:5,averageSen:100},
    month:{from:'2025-12-01',to:'2025-12-31',weekdays:23,averageSen:54}});
});
test('on Sunday the current week is excluded; an empty leap month has zero cost',()=>{
  const result=priorLossAverages([],new Date(2024,2,3));
  assert.deepEqual(result.week,{from:'2024-02-19',to:'2024-02-25',weekdays:5,averageSen:0});
  assert.deepEqual(result.month,{from:'2024-02-01',to:'2024-02-29',weekdays:21,averageSen:0});
});
test('calendar handles month ends and leap years',()=>{assert.equal(monthRange('2024-02').days,29);assert.equal(monthRange('2026-02').days,28);assert.equal(monthRange('2026-11').days,30);assert.throws(()=>monthRange('2026-13'));});
test('scrap only, fixed historical prices and canonical serial keys',()=>{const result=monthlyReport([event('2026-11-01',2,125,{serialNo:'50'}),event('2026-11-01',1,200),event('2026-11-30',3,125),event('2026-12-01',99,125),event('2026-11-01',99,125,{recordType:'drop'}),event('2026-11-01',99,125,{recordType:undefined})],'2026-11');assert.equal(result.rows.length,2);assert.equal(result.quantity,6);assert.equal(result.costSen,825);assert.equal(result.dailyQuantity[0],3);assert.equal(result.dailyCost[29],375);assert.equal(result.rows[0].serialNo,'6342');});
test('zero-cost scrap and zero-count active products remain visible',()=>{const result=monthlyReport([event('2026-11-02',1,0)],'2026-11',[{id:'B',serialNo:'B',name:'B',kind:'part',active:true,unitCostSen:250,components:[]}]);assert.equal(result.rows.length,2);assert.equal(result.quantity,1);assert.equal(result.costSen,0);});
test('CSV quotes names, preserves numeric amounts, and prevents formula injection',()=>{const result=monthlyReport([event('2026-11-01',2,125,{productName:'=1+1',serialNo:'A,"B'})],'2026-11');const csv=reportCsv(result,'cost',{serial:'No',name:'Name',type:'Type',price:'JPY',total:'Total',part:'Part'});assert(csv.startsWith('\ufeff'));assert(csv.includes('"\'=1+1"'));assert(csv.includes('"A,""B"'));assert(csv.includes('"1.25","2.5"'));assert(csv.endsWith('"2.5"'));});
