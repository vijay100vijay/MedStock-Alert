'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing source '+start);
  return html.slice(a,b).trim();
}
const realSource=[
  extract('function validateStoredQuantities(data,source=', '\n  function validateBackupPayload(root){'),
  extract('function validateBackupPayload(root){','\n  function restoreBackup(e){'),
  extract('function restoreBackup(e){','function csvCell(v)'),
  extract('function validateCloudInventoryPayload(payload){','\n\n  function validateBackupPayload(root){'),
  extract('function applyCloudPayload(payload){','\n  async function pushCloudSnapshot(')
].join('\n\n');

const initialState={
  settings:{orgName:'Existing organisation',userName:'Existing operator',lowStockDefault:10},
  products:[{id:'existing-product',name:'Existing item'}],
  batches:[{id:'existing-batch',productId:'existing-product',batchNumber:'EXISTING-LOT',openingQty:10,currentQty:7,minStock:1}],
  movements:[],discarded:[],alerts:[],equipment:[]
};
function makeContext(){
  const messages=[];
  const storage=new Map();
  const context={
    state:JSON.parse(JSON.stringify(initialState)),
    cloudApplying:false,
    KEY:'medstock-inventory-v3',
    defaultState:()=>({settings:{orgName:'My Organisation',userName:'Administrator',lowStockDefault:10},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}),
    isReusableEquipmentCategory:()=>false,
    isQuantityOnlyHealthcareSupplyCategory:()=>false,
    isSaneInventoryDate:()=>true,
    canEditOrganisationInventory:()=>true,
    confirm:()=>true,
    save:()=>true,
    render:()=>{},
    toast:message=>messages.push(String(message)),
    console,
    generateAlerts:()=>{},
    updateHeader:()=>{},
    queueNativeNotificationRefresh:()=>{},
    localStorage:{
      getItem:key=>storage.get(key)||null,
      setItem:(key,value)=>storage.set(key,String(value))
    },
    FileReader:class{
      readAsText(file){this.result=file.text;this.onload();}
    }
  };
  vm.createContext(context);
  vm.runInContext(realSource,context,{filename:'index.html'});
  return {context,messages,storage};
}
function goodBackup(){
  return {app:'MedStock Alert',version:2,data:{
    products:[{id:'product-1',name:'Paracetamol 500 mg',category:'Medicine'}],
    batches:[{id:'batch-1',productId:'product-1',batchNumber:'TEST-LOT',expiryDate:'2027-12-31',openingQty:5,currentQty:2.5,minStock:0,unit:'strips'}],
    movements:[{id:'movement-1',batchId:'batch-1',productId:'product-1',type:'received',quantity:5,before:0,after:5}],
    discarded:[{id:'discard-1',batchId:'batch-1',productId:'product-1',quantity:0.5,before:5,after:4.5}],
    alerts:[],equipment:[],settings:{lowStockDefault:10}
  }};
}
function performRestore(payload){
  const {context,messages}=makeContext();
  const json=JSON.stringify(payload);
  context.restoreBackup({target:{files:[{size:Buffer.byteLength(json),text:json}],value:'backup.json'}});
  return {context,messages};
}
function performCloudApply(payload){
  const result=makeContext();
  result.storage.set('medstock-existing','keep');
  let error=null;
  try{result.context.applyCloudPayload(payload);}catch(e){error=e;}
  return {...result,error};
}
function clone(value){return JSON.parse(JSON.stringify(value));}

async function main(){
  const valid=performRestore(goodBackup());
  assert.equal(valid.messages.at(-1),'Backup validated and restored.');
  assert.equal(valid.context.state.batches[0].currentQty,2.5);
  assert.equal(valid.context.state.movements[0].quantity,5);
  assert.equal(valid.context.state.discarded[0].quantity,0.5);
  console.log('PASS normal JSON backup restores with movement and discard history.');

  const zero=goodBackup();
  zero.data.batches[0].openingQty=0;
  zero.data.batches[0].currentQty=0;
  zero.data.batches[0].minStock=0;
  zero.data.movements[0].quantity=0;zero.data.movements[0].before=0;zero.data.movements[0].after=0;
  zero.data.discarded[0].quantity=0;zero.data.discarded[0].before=0;zero.data.discarded[0].after=0;
  const zeroResult=performRestore(zero);
  assert.equal(zeroResult.context.state.batches[0].currentQty,0);
  console.log('PASS zero quantity is accepted in batch, movement and discard fields.');

  for(const invalid of [-99,'abc','',null]){
    const bad=goodBackup();bad.data.batches[0].currentQty=invalid;
    const rejected=performRestore(bad);
    assert.equal(JSON.stringify(rejected.context.state),JSON.stringify(initialState),'Rejected backup must leave existing state unchanged.');
    assert.match(rejected.messages.at(-1),/TEST-LOT/,'Rejection must identify the affected batch.');
  }
  console.log('PASS -99, text, blank and null batch stock are rejected without changing current data; batch identifier is shown.');
  const missingCurrent=goodBackup();
  delete missingCurrent.data.batches[0].currentQty;
  const missingRejected=performRestore(missingCurrent);
  assert.equal(JSON.stringify(missingRejected.context.state),JSON.stringify(initialState),'A batch without its own currentQty must leave existing state unchanged.');
  assert.match(missingRejected.messages.at(-1),/TEST-LOT/,'Missing currentQty rejection must identify the affected batch.');
  const missingCloud=clone(missingCurrent.data);
  const cloudMissing=performCloudApply(missingCloud);
  assert.ok(cloudMissing.error,'Cloud restore must reject a batch without currentQty.');
  assert.equal(JSON.stringify(cloudMissing.context.state),JSON.stringify(initialState));
  assert.equal(cloudMissing.context.cloudApplying,false);
  assert.equal(cloudMissing.storage.size,1);
  console.log('PASS missing currentQty is rejected for backup and cloud restore; openingQty is not used as a substitute.');


  for(const invalid of [NaN,Infinity]){
    const bad=goodBackup();bad.data.batches[0].currentQty=invalid;
    const {context}=makeContext();
    assert.throws(()=>context.validateBackupPayload(bad),/TEST-LOT/);
  }
  console.log('PASS NaN and Infinity are rejected by the actual backup validator.');

  for(const [section,field,value] of [
    ['movements','quantity',-1],['movements','before',''],['movements','after',null],
    ['discarded','quantity','abc'],['discarded','before',-1],['discarded','after',null]
  ]){
    const bad=goodBackup();bad.data[section][0][field]=value;
    const rejected=performRestore(bad);
    assert.equal(JSON.stringify(rejected.context.state),JSON.stringify(initialState));
    assert.match(rejected.messages.at(-1),section==='movements'?/stock movement/:/discard record/);
  }
  console.log('PASS movement and discard quantity/before/after fields are validated before backup replacement.');

  for(const invalid of [-99,'abc','',null,NaN,Infinity]){
    const cloud=clone(goodBackup().data);cloud.batches[0].currentQty=invalid;
    const rejected=performCloudApply(cloud);
    assert.ok(rejected.error,'Cloud restore must reject invalid current stock.');
    assert.equal(JSON.stringify(rejected.context.state),JSON.stringify(initialState),'Rejected cloud payload must leave current data unchanged.');
    assert.equal(rejected.context.cloudApplying,false);
    assert.equal(rejected.storage.size,1,'Rejected cloud payload must not write inventory storage.');
  }
  for(const [section,field,value] of [['movements','quantity',-1],['discarded','before',''],['batches',null,null],['movements',null,null]]){
    const cloud=clone(goodBackup().data);
    if(field===null)cloud[section][0]=null;else cloud[section][0][field]=value;
    const rejected=performCloudApply(cloud);
    assert.ok(rejected.error);
    assert.equal(JSON.stringify(rejected.context.state),JSON.stringify(initialState));
    assert.equal(rejected.storage.size,1);
  }
  console.log('PASS cloud restore rejects invalid batch, movement and discard quantities atomically.');

  const cloudGood=clone(goodBackup().data);
  const cloudAccepted=performCloudApply(cloudGood);
  assert.equal(cloudAccepted.error,null);
  assert.equal(cloudAccepted.context.state.batches[0].currentQty,2.5);
  console.log('PASS cloud restore accepts valid decimal stock quantities.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
