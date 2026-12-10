import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serialKey,sharedMasterIndex,mergeProductMasters,parsePrice,unitCost,validateProducts,buildEntries,cloneProducts} from '../line_drop_core.mjs';
const photo={url:'https://firebasestorage.googleapis.com/v0/b/example/o/test',path:'dropped-items/test'};
const part=(id,cost)=>({id,serialNo:id,name:id,kind:'part',active:true,unitCostSen:cost,components:[],photo});
const parts=[part('A',1234),part('B',55)];
const assy={id:'ASSY',serialNo:'ASSY',name:'Assembly',kind:'assy',active:true,unitCostSen:0,components:[{productId:'A',quantity:2},{productId:'B',quantity:3}],photo};
test('normalization and exact decimal prices',()=>{assert.equal(serialKey('５ｕ４０'),'6089');assert.equal(parsePrice('12.34'),1234);assert.equal(parsePrice('0'),0);for(const raw of ['','-1','1.234','Infinity','1000001'])assert.throws(()=>parsePrice(raw));});
test('assembly uses component quantities and does not double count individual drops',()=>{const products=[...parts,assy];validateProducts(products);assert.equal(unitCost(assy,products),2633);const entries=buildEntries(products,{ASSY:2,A:1});assert.equal(entries.length,2);assert.equal(entries.reduce((sum,e)=>sum+e.quantity*e.unitCostSen,0),6500);assert.equal(entries[0].components[0].quantity,2);});
test('saved snapshots and copied catalogs do not change with source edits',()=>{const source=cloneProducts([...parts,assy]),copy=cloneProducts(source),entries=buildEntries(source,{ASSY:1});source[0].unitCostSen=5000;assert.equal(entries[0].unitCostSen,2633);assert.equal(entries[0].components[0].unitCostSen,1234);assert.equal(unitCost(copy[2],copy),2633);});
test('missing, cyclic/nested, duplicate components and duplicate serials rejected',()=>{assert.throws(()=>validateProducts([assy]));assert.throws(()=>validateProducts([...parts,{...assy,components:[{productId:'ASSY',quantity:1}]}]));assert.throws(()=>validateProducts([...parts,{...assy,components:[{productId:'A',quantity:1},{productId:'A',quantity:1}]}]));assert.throws(()=>validateProducts([parts[0],{...parts[1],serialNo:'A'}]));});
test('invalid quantities, inactive/removed products, empty photo rejected',()=>{for(const qty of [0.5,-1,10000])assert.throws(()=>buildEntries(parts,{A:qty}));assert.throws(()=>buildEntries([{...parts[0],active:false}],{A:1}));assert.throws(()=>buildEntries(parts,{GONE:1}));assert.deepEqual(buildEntries(parts,{A:0}),[]);assert.throws(()=>validateProducts([{...parts[0],photo:null}]));});
test('shared masters use canonical serials and override line snapshots without changing history',()=>{
 const canonical={id:'canonical',serialNo:'6342',unitCostSen:250,revision:1},alias={id:'alias',serialNo:'50',unitCostSen:100,revision:9};
 for(const records of [[alias,canonical],[canonical,alias]])assert.equal(sharedMasterIndex(records).get('6342').id,'canonical');
 const raw=[{...part('A',1234),serialNo:'6342'},parts[1],assy],photos=sharedMasterIndex([{serialNo:'50',productName:'Shared',photo:{...photo,url:photo.url+'2'}}]),costs=sharedMasterIndex([canonical]);
 const old=buildEntries(raw,{ASSY:1}),linked=mergeProductMasters(raw,photos,costs);
 assert.equal(linked[0].unitCostSen,250);assert.equal(linked[0].photo.url,photo.url+'2');assert.equal(linked[0].name,'Shared');assert.equal(unitCost(linked[2],linked),665);assert.equal(old[0].unitCostSen,2633);assert.equal(raw[0].unitCostSen,1234);
});
