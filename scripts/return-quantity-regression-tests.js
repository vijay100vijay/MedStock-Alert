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
const source=[
  extract('function parseReturnDecimal(value){','\n  function movement(batch,type,qty,reason,extra={}){'),
  extract('function movement(batch,type,qty,reason,extra={}){','\n  const nav='),
  extract('function submitStockAction(e){','\n  function deleteBatch('),
  extract('function load(){','\n  function save()'),
  extract('function validateStoredQuantities(data,source=','function csvCell(v)')
].join('\n\n');
function clone(value){return JSON.parse(JSON.stringify(value))}
function initialState(){
  return {
    settings:{orgName:'Test organisation',userName:'Tester',lowStockDefault:10},
    products:[{id:'product-1',name:'Test medicine',category:'Medicine'}],
    batches:[{id:'batch-1',productId:'product-1',batchNumber:'LOT-1',expiryDate:'2027-12-31',openingQty:10,currentQty:10,minStock:0,unit:'tablets',status:'active'}],
    movements:[],discarded:[],alerts:[],equipment:[]
  };
}
function makeApp(stateValue,storage){
  const store=storage||new Map(),messages=[];
  let movementId=0,saveCount=0;
  const context={
    state:clone(stateValue||initialState()),
    KEY:'medstock-inventory-v3',
    localStorage:{
      getItem:key=>store.has(key)?store.get(key):null,
      setItem:(key,value)=>store.set(key,String(value)),
      removeItem:key=>store.delete(key)
    },
    FileReader:class{readAsText(file){this.result=file.text;this.onload()}},
    FormData:class{constructor(form){this.form=form}get(key){return Object.prototype.hasOwnProperty.call(this.form.values,key)?this.form.values[key]:null}},
    canEditOrganisationInventory:()=>true,
    remainingDays:()=>60,
    isExpiryQuarantineWarehouse:()=>false,
    isReusableEquipmentCategory:()=>false,
    isQuantityOnlyHealthcareSupplyCategory:()=>false,
    isSaneInventoryDate:()=>true,
    defaultState:()=>({settings:{orgName:'My Organisation',userName:'Administrator',lowStockDefault:10},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}),
    confirm:()=>true,
    toast:message=>messages.push(String(message)),
    uid:()=>'move-'+(++movementId),
    currentOperator:()=>'Regression Tester',
    authSession:null,
    save:()=>{saveCount++;store.set('medstock-inventory-v3',JSON.stringify(context.state));return true},
    render:()=>{},
    closeModal:()=>{},
    console
  };
  vm.createContext(context);
  vm.runInContext(source,context,{filename:'index.html'});
  return {context,messages,store,get saveCount(){return saveCount}};
}
function submit(app,batchId,type,quantity){
  const form={dataset:{id:batchId},values:{type,quantity:String(quantity),reason:'',reasonOther:'',warehouse:'Main store',reference:''}};
  const beforeWrites=app.saveCount;
  app.context.submitStockAction({preventDefault(){},target:form});
  return {beforeWrites,afterWrites:app.saveCount};
}
function assertUnchanged(app,batchId,stock,historyLength,writes){
  assert.equal(app.context.state.batches.find(x=>x.id===batchId).currentQty,stock);
  assert.equal(app.context.state.movements.length,historyLength);
  assert.equal(app.saveCount,writes,'Rejected transactions must not save any data.');
}
function validBackupData(state){return {app:'MedStock Alert',version:2,data:clone(state)}}
async function main(){
  const app=makeApp();
  submit(app,'batch-1','dispatched',5);
  assert.equal(app.context.state.batches[0].currentQty,5);
  assert.deepEqual(app.context.state.movements.map(x=>[x.type,x.quantity]),[['dispatched',5]]);
  console.log('PASS dispatch of 5 units creates the per-batch dispatch history.');

  let attempt=submit(app,'batch-1','returned',6);
  assertUnchanged(app,'batch-1',5,1,attempt.beforeWrites);
  assert.match(app.messages.at(-1),/Maximum allowed: 5 tablets/);
  console.log('PASS return 6 after dispatch 5 is rejected; stock, history and storage remain unchanged.');

  submit(app,'batch-1','returned',3);
  assert.equal(app.context.state.batches[0].currentQty,8);
  assert.deepEqual(app.context.state.movements.map(x=>[x.type,x.quantity]),[['returned',3],['dispatched',5]]);
  attempt=submit(app,'batch-1','returned',3);
  assertUnchanged(app,'batch-1',8,2,attempt.beforeWrites);
  assert.match(app.messages.at(-1),/Maximum allowed: 2 tablets/);
  console.log('PASS return 3 is accepted, then another 3 is rejected with maximum 2.');

  submit(app,'batch-1','returned',2);
  assert.equal(app.context.state.batches[0].currentQty,10);
  assert.deepEqual(app.context.state.movements.filter(x=>x.type==='returned').map(x=>x.quantity).sort(),[2,3]);
  console.log('PASS the remaining return of 2 is accepted.');

  attempt=submit(app,'batch-1','returned',0.01);
  assertUnchanged(app,'batch-1',10,3,attempt.beforeWrites);
  assert.match(app.messages.at(-1),/Maximum allowed: 0 tablets/);
  console.log('PASS no further return is allowed after all 5 dispatched units have been returned.');

  const noDispatch=makeApp();
  noDispatch.context.state.batches[0].currentQty=4;
  attempt=submit(noDispatch,'batch-1','returned',1);
  assertUnchanged(noDispatch,'batch-1',4,0,attempt.beforeWrites);
  assert.match(noDispatch.messages.at(-1),/Maximum allowed: 0 tablets/);
  console.log('PASS a return without any dispatch is rejected.');

  const decimal=makeApp();
  decimal.context.state.batches[0].currentQty=1;
  submit(decimal,'batch-1','dispatched',0.3);
  submit(decimal,'batch-1','returned',0.1);
  assert.equal(decimal.context.returnAvailabilityForBatch('batch-1').maxText,'0.2');
  submit(decimal,'batch-1','returned',0.2);
  assert.equal(decimal.context.state.batches[0].currentQty,1);
  assert.equal(decimal.context.returnAvailabilityForBatch('batch-1').maxText,'0');
  console.log('PASS decimal quantities 0.3, 0.1 and 0.2 are compared exactly; stock balance is added without binary rounding drift.');

  const persisted=app.store.get('medstock-inventory-v3');
  const reopened=makeApp(initialState(),new Map([['medstock-inventory-v3',persisted]]));
  reopened.context.state=reopened.context.load();
  assert.equal(reopened.context.returnAvailabilityForBatch('batch-1').maxText,'0');
  attempt=submit(reopened,'batch-1','returned',1);
  assertUnchanged(reopened,'batch-1',10,3,attempt.beforeWrites);
  assert.match(reopened.messages.at(-1),/Maximum allowed: 0 tablets/);
  console.log('PASS return cap persists after reopening through the actual app load() code.');

  const restored=makeApp();
  const backup=validBackupData(JSON.parse(persisted));
  const backupJson=JSON.stringify(backup);
  const input={files:[{size:Buffer.byteLength(backupJson),text:backupJson}],value:'backup.json'};
  restored.context.restoreBackup({target:input});
  assert.equal(restored.messages.at(-1),'Backup validated and restored.');
  assert.equal(restored.context.state.movements.filter(x=>x.type==='returned').length,2);
  assert.equal(restored.context.returnAvailabilityForBatch('batch-1').maxText,'0');
  attempt=submit(restored,'batch-1','returned',1);
  assertUnchanged(restored,'batch-1',10,3,attempt.beforeWrites);
  assert.match(restored.messages.at(-1),/Maximum allowed: 0 tablets/);
  console.log('PASS return cap persists after real JSON backup validation and restore.');

  const direct=makeApp();
  submit(direct,'batch-1','dispatched',5);
  const beforeStock=direct.context.state.batches[0].currentQty,beforeHistory=direct.context.state.movements.length;
  assert.equal(direct.context.movement(direct.context.state.batches[0],'returned',999,'',{warehouse:'Main store'}),false);
  assert.equal(direct.context.state.batches[0].currentQty,beforeStock);
  assert.equal(direct.context.state.movements.length,beforeHistory);
  assert.match(direct.messages.at(-1),/Maximum allowed: 5 tablets/);
  console.log('PASS central movement/save logic rejects return-bypass attempts and preserves stock/history.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
