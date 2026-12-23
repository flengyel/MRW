'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {registerJustification}=require('../src/justification');
const {compareWithdrawal}=require('../src/justificationComparison');
const {digest}=require('../src/navigation');
function request(){return {id:'11111111-1111-4111-8111-111111111111',goal:['atom',{id:'E'}],claims:[{id:'E',display_name:'Euclid lemma'}],sources:[],context:{id:'original',admissions:['a','bridge']},admissions:[{id:'a',scope:'This claim',rationale:'Chosen source'},{id:'bridge',scope:'This implication',rationale:'Chosen argument'}],withdrawal:null};}
function result(q,revision='a'.repeat(64)){return {revision,effective:structuredClone(q),record:{request:structuredClone(q),response:{routes:[{admission_ids:['a','bridge']}],statistics:{limits_hit:[]}},verification:{checked_at:'2026-11-15T12:00:00Z'}}};}
function harness(store={intents:new Map(),results:new Map()},selectPassages){
 const commands=new Map(),requests=[],panels=[],errors=[],clients=[],picks=[],warnings=[],origins=[],fileOnlyReturns=[],fileChecks=[],context={extensionPath:path.resolve(__dirname,'..'),storageUri:{scheme:'file',fsPath:'/tmp/mrw-unit-private'},globalStorageUri:{scheme:'file',fsPath:'/tmp/mrw-unit-global'},subscriptions:[]};
 const q=request();let location={uri:'file:///tmp/source.md',revision:'a'.repeat(64),start:0,end:0};
 const defaultService=async p=>{
  if(p.method==='route_list')return {records:[...store.results.values()].map(r=>({goal:'Euclid lemma',revision:r.revision,routes:1,checked:'now'}))};
  if(p.method==='route_material_list')return {materials:[]};
  if(p.method==='route_pending')return {pending:[...store.intents.entries()].filter(([id])=>!store.results.has(id)).map(([id,v])=>({goal:'Euclid lemma',intent:v.intent,request_id:id}))};
  if(p.method==='route_example')return {request:structuredClone(q)};
  if(p.method==='route_stage'){
   let value=store.intents.get(p.request.id);
   if(!value){value={intent:'c'.repeat(64),request:structuredClone(p.request),origin:structuredClone(p.origin)};store.intents.set(p.request.id,value);}
   return {intent:value.intent,origin:value.origin};
  }
  if(p.method==='route_resume'){
   const entry=[...store.intents.entries()].find(([,v])=>v.intent===p.intent),saved=entry[1];
   return store.results.has(entry[0])?{result:store.results.get(entry[0]),origin:saved.origin}:structuredClone(saved);
  }
  if(p.method==='route_run'){const r=result(p.request);store.results.set(p.request.id,r);return r;}
  if(p.method==='route_read')return result(q,p.revision);
  if(p.method==='route_successor')return {request:{...structuredClone(q),id:p.request_id,withdrawal:{predecessor:p.revision}}};
  return {};
 };let service=defaultService;
 const vscode={Uri:{parse(value){const url=new URL(value);return {scheme:'file',fsPath:url.pathname,toString:()=>value};}},ViewColumn:{Active:1,One:1},ProgressLocation:{Notification:1},workspace:{textDocuments:[]},window:{
  async showQuickPick(items,options){return picks.length?picks.shift()(items,options):items.find(x=>x.kind==='example');},async showWarningMessage(message,options,...actions){const next=warnings.shift();return typeof next==='function'?next(message,options,actions):next;},async showErrorMessage(e){errors.push(e);},
  async withProgress(_options,fn){return fn({}, {onCancellationRequested(){return {dispose(){}};}});},
  createWebviewPanel(){const messages=[];let listener,disposed;const panel={messages,webview:{html:'',onDidReceiveMessage(fn){listener=fn;return{dispose(){}};},async postMessage(v){messages.push(v);}},onDidDispose(fn){disposed=fn;return{dispose(){}};},onDidChangeViewState(){return{dispose(){}};},dispose(){disposed?.();},receive(v){return listener(v);}};panels.push(panel);return panel;}
 }};
 const raw=async p=>{requests.push(p);return service(p);};
 const controller=registerJustification({vscode,context,register:(id,fn)=>commands.set(id,fn),bridge:raw,rawBridge:raw,projectRoot:async()=>'/tmp/mrw-unit-project',reading:{currentLocation:()=>structuredClone(location),checkFile:async uri=>{
  fileChecks.push(uri.toString());
  if(!vscode.workspace.textDocuments.some(doc=>doc.uri.toString()===uri.toString()))throw Error('No fixture file');
 },returnToStudy:async(loc,fileOnly)=>{origins.push(loc);fileOnlyReturns.push(fileOnly);}},show:async()=>{},artifactClients:clients,selectPassages});
 const open=async()=>{await commands.get('mrw.openJustification')();return panels.at(-1);};
 const send=async(type,panel=panels.at(-1),fields={})=>{await panel.receive({type,generation:panel.messages.at(-1).generation,...fields});await new Promise(r=>setTimeout(r,15));};
 return {store,defaultService,setLocation(v){location=v;},commands,requests,panels,errors,clients,picks,warnings,origins,fileOnlyReturns,fileChecks,controller,vscode,context,open,send,setService(fn){service=fn;}};
}
test('local Linux userdata storage reaches checker setup and stages the search in private workspace storage',{skip:process.platform!=='linux'},async()=>{
 const h=harness();
 h.vscode.env={};
 h.context.storageUri.scheme='vscode-userdata';
 h.context.globalStorageUri.scheme='vscode-userdata';
 const cache=path.join(h.context.globalStorageUri.fsPath,'justification-checkers');
 await h.commands.get('mrw.setupJustificationChecker')();
 assert.equal(h.requests.find(p=>p.method==='route_setup').cache,cache);

 await h.open();await h.send('search');
 const [stage,run]=h.requests.filter(p=>p.method==='route_stage'||p.method==='route_run');
 assert.equal(stage.method,'route_stage');assert.equal(run.method,'route_run');
 assert.equal(path.dirname(stage.store),h.context.storageUri.fsPath);
 assert.equal(run.store,stage.store);assert.equal(run.cache,cache);
 assert.deepEqual(h.errors,[]);
});
test('the checker reader shows the actionable missing toolchain message', async () => {
 const h = harness();
 await h.open();
 const message = 'Lean 4.32.2 is missing or incomplete on this workspace host. Run `elan toolchain install leanprover/lean4:v4.32.2` in its terminal, then run Build Local Justification Checker again.';
 h.setService(async request => {
  if (request.method === 'route_setup') throw Error(message);
  return h.defaultService(request);
 });
 await h.send('build');
 assert.deepEqual(h.errors, ['MRW: ' + message]);
 assert.equal(h.panels[0].messages.at(-1).error, message);
});
test('remote userdata storage cannot stage or run a justification search',async()=>{
 const h=harness();await h.open();
 h.vscode.env={remoteName:'wsl'};
 h.context.globalStorageUri.scheme='vscode-userdata';
 await assert.rejects(h.commands.get('mrw.setupJustificationChecker')(),/host-local/);
 await h.send('search');
 assert.match(h.errors[0],/host-local/);
 assert.equal(h.requests.some(p=>['route_setup','route_stage','route_run'].includes(p.method)),false);
});
test('opening an example performs no build, search, admission or persistence',async()=>{
 const h=harness(),p=await h.open();assert.deepEqual(h.requests.map(r=>r.method),['route_list','route_pending','route_material_list','route_example']);
 assert.ok(p.webview.html.includes('Opening justification'));assert.ok(p.messages.at(-1).pending);assert.equal(p.messages.at(-1).result,null);
});
test('failed search preserves exact pending request and reenables controls for explicit retry',async()=>{
 const h=harness();await h.open();const id=h.controller.current.request.id;
 h.setService(async p=>{if(p.method==='route_run')throw Error('interrupted');return h.defaultService(p);});await h.send('search');
 assert.equal(h.controller.current.request.id,id);assert.equal(h.controller.current.busy,false);assert.match(h.errors[0],/interrupted/);
 h.setService(h.defaultService);await h.send('search');assert.equal(h.controller.current.value.revision,'a'.repeat(64));assert.equal(h.controller.current.request,null);
 assert.deepEqual(h.requests.filter(p=>p.method==='route_run').map(p=>p.request.id),[id,id]);
});
test('stale reader messages cannot run a new operation',async()=>{
 const h=harness(),p=await h.open();await p.receive({type:'search',generation:0});assert.equal(h.requests.some(r=>r.method==='route_run'),false);
});
test('cancelled withdrawal leaves the existing result and never searches',async()=>{
 const h=harness();await h.open();await h.send('search');const before=h.controller.current.value;
 h.picks.push(()=>undefined);await h.send('withdraw');assert.equal(h.controller.current.value,before);
 assert.equal(h.requests.filter(r=>r.method==='route_run').length,1);assert.equal(h.requests.some(r=>r.method==='route_successor'),false);
});
test('closed reader keeps its move guard until the in-flight action settles',async()=>{
 const h=harness();await h.open();let finish;h.setService(p=>p.method==='route_run'?new Promise(resolve=>finish=resolve):h.defaultService(p));
 const work=h.send('search');await new Promise(r=>setTimeout(r,5));await assert.rejects(h.clients[0].freeze(),/Finish or cancel/);
 const q=h.controller.current.request;h.panels.at(-1).dispose();await assert.rejects(h.clients[0].freeze(),/Finish or cancel/);finish(result(q));await work;
 assert.equal(h.controller.current,undefined);
});
test('reopening a retained result uses no live checker',async()=>{
 const h=harness(),rev='b'.repeat(64);h.setService(async p=>p.method==='route_list'?{records:[{goal:'Euclid lemma',revision:rev,routes:1,checked:'now'}]}:p.method==='route_material_list'?{materials:[]}:p.method==='route_pending'?{pending:[]}:result(request(),rev));
 h.picks.push(items=>items.find(i=>i.revision===rev));await h.open();assert.deepEqual(h.requests.map(r=>r.method),['route_list','route_pending','route_material_list','route_read']);
 assert.equal(h.controller.current.value.revision,rev);await h.send('return');assert.equal(h.origins.length,1);
});

test('fresh activation reopens the exact failed context without checking or changing its origin',async()=>{
 const h=harness();await h.open();const q=structuredClone(h.controller.current.request),origin=structuredClone(h.controller.current.origin);
 h.setService(p=>p.method==='route_run'?Promise.reject(Error('interrupted')):h.defaultService(p));await h.send('search');
 assert.ok(h.panels[0].messages.at(-1).pendingSaved);h.panels[0].dispose();assert.equal(h.controller.current,undefined);
 const next=harness(h.store);next.setLocation({uri:'file:///tmp/different.md',revision:'b'.repeat(64),start:3,end:3});
 next.picks.push(items=>items.find(i=>i.intent));await next.open();
 assert.deepEqual(next.controller.current.request,q);assert.deepEqual(next.controller.current.origin,origin);
 assert.deepEqual(next.requests.map(p=>p.method),['route_list','route_pending','route_material_list','route_resume']);
 await next.send('search');assert.equal(next.controller.current.value.revision,'a'.repeat(64));
 next.panels[0].dispose();next.picks.push(items=>{assert.ok(!items.some(i=>i.intent));return undefined;});await next.commands.get('mrw.openJustification')();
});
test('failed durable staging never starts Lean and preserves the in-memory request',async()=>{
 const h=harness();await h.open();const q=h.controller.current.request;
 h.setService(p=>p.method==='route_stage'?Promise.reject(Error('save failed')):h.defaultService(p));await h.send('search');
 assert.equal(h.controller.current.request,q);assert.equal(h.requests.some(p=>p.method==='route_run'),false);
 assert.equal(h.panels[0].messages.at(-1).pendingSaved,false);
});

test('selected dirty Markdown is captured before the picker without saving or sending',async()=>{
 const h=harness(),doc={uri:{scheme:'file',fsPath:'/tmp/note.md',toString:()=> 'file:///tmp/note.md'},languageId:'markdown',isDirty:true,getText:()=> '# Original\nExact buffer text',offsetAt:p=>p};
 h.vscode.window.activeTextEditor={document:doc,selection:{isEmpty:false,start:11,end:28}};
 h.picks.push(items=>{doc.getText=()=> 'later edit';return items.find(i=>i.kind==='selection');});
 h.setService(async p=>p.method==='route_material_create'?{material:{id:'capture',sources:p.sources,origin:p.origin,review:null},material_revision:'b'.repeat(64)}:h.defaultService(p));
 await h.open();const created=h.requests.find(p=>p.method==='route_material_create');
 assert.equal(created.sources[0].text,'Exact buffer text');assert.equal(h.controller.current.material.sources[0].text,'Exact buffer text');
 assert.equal(h.requests.some(p=>p.method==='route_stage'||p.method==='route_run'),false);
});
test('proposal corrections replace the view only after confirmed persistence; acceptance never searches',async()=>{
 const h=harness(),m={id:'capture',sources:[{id:'s',title:'Chosen source',text:'exact'}],origin:null,proposal:'supplied',review:{goal:'g',attribution:'Supplied companion',claims:[{id:'g',title:'Goal',text:'Earlier'}],grounds:[]}};
 h.setService(async p=>p.method==='route_material_list'?{materials:[{material_revision:'b'.repeat(64),title:'Goal',proposed:true}]}:p.method==='route_material_read'?{material:structuredClone(m),material_revision:'b'.repeat(64)}:p.method==='route_material_edit'?Promise.reject(Error('write failed')):p.method==='route_material_accept'?{request:request(),intent:'c'.repeat(64),origin:null,material:'b'.repeat(64)}:h.defaultService(p));
 h.picks.push(items=>items.find(i=>i.materialRevision));await h.open();h.vscode.window.showInputBox=async()=> 'Corrected';
 await h.send('edit_material',undefined,{claim:'g',field:'text'});assert.equal(h.controller.current.material.review.claims[0].text,'Earlier');
 assert.match(h.errors[0],/write failed/);
 await h.send('accept_material',undefined,{selected:['a']});assert.equal(h.controller.current.material,null);assert.ok(h.controller.current.intent);
 assert.equal(h.requests.some(p=>p.method==='route_run'),false);
});

test('opening catalogs never overlaps calls sharing the artifact coordinator lock',async()=>{
 const h=harness();let active=false;
 h.setService(async p=>{
  if(!['route_list','route_pending','route_material_list'].includes(p.method))return h.defaultService(p);
  assert.equal(active,false,'catalog requests overlap');active=true;
  try{await new Promise(resolve=>setTimeout(resolve,5));return await h.defaultService(p);}finally{active=false;}
 });
 await h.open();assert.equal(h.errors.length,0);assert.ok(h.controller.current);
});

function selectedNote(h, text, filename='/tmp/mrw-unit-project/graph.md'){
 const doc={uri:{scheme:'file',fsPath:filename,toString:()=> 'file://'+filename},
  languageId:'markdown',getText:()=>text,isDirty:true,offsetAt:p=>p};
 h.vscode.workspace.textDocuments=[doc];
 h.vscode.window.activeTextEditor={document:doc,selection:{isEmpty:false,start:0,end:text.length}};
 return doc;
}

test('selection and independent evidence are captured together only after the picker completes',async()=>{
 const proof={label:'Statement in the manuscript',text:'Retained theorem',reference:'exact-manuscript',source_revision:'a'.repeat(64)};
 let passages;
 const h=harness(undefined,async()=>passages);
 selectedNote(h,'Faulty inference in this dirty buffer');
 const capture=q=>({material:{id:'capture',sources:q.sources,origin:q.origin},material_revision:'b'.repeat(64)});
 h.setService(q=>q.method==='route_material_create'?capture(q):h.defaultService(q));
 const choose=items=>items.find(item=>item.kind==='selection-with-passages');
 h.picks.push(choose);await h.open();
 assert.equal(h.requests.some(q=>q.method==='route_material_create'),false);
 passages=[proof];h.picks.push(choose);await h.open();
 const [origin,evidence]=h.controller.current.material.sources;
 assert.equal(origin.id,'passage-1');assert.equal(origin.text,'Faulty inference in this dirty buffer');
 assert.equal(evidence.id,'passage-2');assert.equal(evidence.reference,proof.reference);
 assert.equal(h.requests.some(q=>q.method==='route_stage'||q.method==='route_run'),false);
});

test('local correction saves an immutable revision and reopens from its selected or changed note',async()=>{
 const revisions=new Map();
 const first='a'.repeat(64), second='b'.repeat(64);
 const exact='Faulty inference: the ordinary matrix has full boundary rank.';
 const setup=h=>{
  h.setService(async q=>{
   if(q.method==='route_material_create'){
    const material={id:'capture',sources:q.sources,origin:q.origin,proposal:null,review:null};
    revisions.set(first,material);
    return {material,material_revision:first};
   }
   if(q.method==='route_material_list'){
    const latest=revisions.has(second)?second:first, saved=revisions.get(latest);
    return {materials:saved?[{title:'Full boundary rank',written:latest===second,material_revision:latest,origin:saved.origin}]:[]};
   }
   if(q.method==='route_material_read')return {material:revisions.get(q.revision),material_revision:q.revision};
   if(q.method==='route_material_write'){
    assert.equal(q.revision,first);assert.equal(q.reader,'Reader');
    assert.deepEqual(q.review.grounds[0].premises,['H','I']);
    const material={...revisions.get(first),parent:first,reader:{name:q.reader},review:q.review};
    revisions.set(second,material);
    return {material,material_revision:second};
   }
   return h.defaultService(q);
  });
 };
 const h=harness();const doc=selectedNote(h,exact);setup(h);
 h.picks.push(items=>items.find(i=>i.kind==='selection'));await h.open();
 const review={goal:'C',claims:[{id:'C',title:'Full boundary rank'},{id:'H',title:'Hamiltonian path'},{id:'I',title:'Interleaved matrix'}],
  grounds:[{id:'r',premises:['H','I'],conclusion:'C',sources:[]}]};
 await h.send('write_material',undefined,{reader:'Reader',review});
 assert.equal(h.controller.current.materialRevision,second);
 assert.equal(revisions.get(first).review,null);
 assert.ok(doc.isDirty);
 assert.equal(h.requests.filter(q=>q.method==='route_material_write').length,1);
 assert.equal(h.requests.some(q=>['route_material_accept','route_stage','route_run'].includes(q.method)),false);

 const next=harness();const changed=selectedNote(next,exact);setup(next);
 const resume=items=>items.find(i=>i.label==='Resume inference: Full boundary rank');
 next.picks.push(items=>{assert.equal(resume(items).description,'This exact passage');return resume(items);});
 const panel=await next.open();assert.equal(panel.messages.at(-1).sourceChanged,false);
 assert.equal(next.controller.current.origin.revision,digest(exact));
 await next.send('return');assert.deepEqual(next.fileOnlyReturns,[false]);
 panel.dispose();

 changed.getText=()=>exact+' Changed.';
 next.picks.push(items=>{assert.equal(resume(items).description,'From this note');return resume(items);});
 const changedPanel=await next.open();
 assert.match(changedPanel.messages.at(-1).sourceStatus,/changed since capture/);
 assert.equal(changedPanel.messages.at(-1).material.sources[0].text,exact);
 await next.send('return');assert.deepEqual(next.fileOnlyReturns,[false,true]);
 assert.equal(next.requests.some(q=>['route_material_write','route_material_accept','route_stage','route_run','route_setup'].includes(q.method)),false);
});

function euclidFixture(limits={rounds:4,routes:16,pairs:4096,nodes:64}){
 const gHash={algorithm:'sha256',value:'1'.repeat(64)};
 const bHash={algorithm:'sha256',value:'2'.repeat(64)};
 const uHash={algorithm:'sha256',value:'3'.repeat(64)};
 const G=['atom',{id:'euclid-lemma',content_hash:gHash}];
 const B=['atom',{id:'bezout',content_hash:bHash}];
 const U=['atom',{id:'factorization',content_hash:uHash}];
 const srcSha='4'.repeat(64);
 const ref=[{kind:'SourcePassage',id:'euclid:0',revision:srcSha}];
 const admissions=[
  {id:'bezout-theorem',formula:['reason',['atom','b'],B],basis_refs:ref,admitted_by:{kind:'person',id:'local-reader'},at:'2026-12-23T00:00:00Z',scope:'Bézout',rationale:'Bézout theorem'},
  {id:'bezout-proof-bridge',formula:['reason',['atom','c'],['implication',B,G]],basis_refs:ref,admitted_by:{kind:'person',id:'local-reader'},at:'2026-12-23T00:00:00Z',scope:'Bézout bridge',rationale:'Bézout implies Euclid'},
  {id:'factorization-theorem',formula:['reason',['atom','u'],U],basis_refs:ref,admitted_by:{kind:'person',id:'local-reader'},at:'2026-12-23T00:00:00Z',scope:'Factorization',rationale:'Unique factorization'},
  {id:'factorization-proof-bridge',formula:['reason',['atom','d'],['implication',U,G]],basis_refs:ref,admitted_by:{kind:'person',id:'local-reader'},at:'2026-12-23T00:00:00Z',scope:'Factorization bridge',rationale:'Factorization implies Euclid'},
 ];
 const req={
  schema:'mrw.route-request',version:1,id:'10000000-0000-4000-8000-000000000010',profile:'mrw.jl.j.v1',
  context:{id:'ctx-root',profile:'mrw.jl.j.v1',predecessor:null,admissions:admissions.map(a=>a.id),added:admissions.map(a=>a.id),removed:[],change_kind:'initial',created_at:'2026-12-23T00:00:00Z',created_by:{kind:'person',id:'local-reader'},rationale:'Euclid'},
  claims:[
   {id:'euclid-lemma',display_name:'Euclid lemma',assertion:'Euclid',description:'d',content_hash:gHash,representation_refs:ref},
   {id:'bezout',display_name:'Bézout',assertion:'Bézout',description:'d',content_hash:bHash,representation_refs:ref},
   {id:'factorization',display_name:'Factorization',assertion:'Factorization',description:'d',content_hash:uHash,representation_refs:ref},
  ],
  sources:[{id:'euclid:0',title:'Euclid lemma',reference:'mrw-example:euclid#0',source_revision:srcSha,sha256:srcSha,text:'Euclid source'}],
  admissions,goal:G,limits:structuredClone(limits),withdrawal:null,
 };
 const routeBezout={
  term:['app',['atom','c'],['atom','b']],claim:structuredClone(G),admission_ids:['bezout-proof-bridge','bezout-theorem'],
  certificate:{conclusion:['reason',['app',['atom','c'],['atom','b']],structuredClone(G)],nodes:[
   {index:0,formula:structuredClone(admissions[1].formula),rule:{kind:'premise',admission_id:'bezout-proof-bridge'}},
   {index:1,formula:structuredClone(admissions[0].formula),rule:{kind:'premise',admission_id:'bezout-theorem'}},
   {index:2,formula:['reason',['app',['atom','c'],['atom','b']],structuredClone(G)],rule:{kind:'application',major:0,minor:1}},
  ]},
 };
 const routeFactor={
  term:['app',['atom','d'],['atom','u']],claim:structuredClone(G),admission_ids:['factorization-proof-bridge','factorization-theorem'],
  certificate:{conclusion:['reason',['app',['atom','d'],['atom','u']],structuredClone(G)],nodes:[
   {index:0,formula:structuredClone(admissions[3].formula),rule:{kind:'premise',admission_id:'factorization-proof-bridge'}},
   {index:1,formula:structuredClone(admissions[2].formula),rule:{kind:'premise',admission_id:'factorization-theorem'}},
   {index:2,formula:['reason',['app',['atom','d'],['atom','u']],structuredClone(G)],rule:{kind:'application',major:0,minor:1}},
  ]},
 };
 return {req,routeBezout,routeFactor};
}

function makeStoredResult(req,routes,limitsHit,revision,projectRoot='/tmp/mrw-unit-project'){
 const eff=structuredClone(req);
 if(eff.withdrawal){
  const w=eff.withdrawal;
  eff.context={...eff.context,id:w.successor_id,predecessor:eff.context.id,admissions:eff.context.admissions.filter(id=>!w.removed.includes(id)),added:[],removed:[...w.removed],change_kind:'withdrawal',created_at:w.at,created_by:w.actor,rationale:w.rationale};
  eff.withdrawal=null;
 }
 const byId=Object.fromEntries(req.admissions.map(a=>[a.id,a]));
 const record={
  schema:'mrw.route-result',version:1,project_root:projectRoot,request:structuredClone(req),
  response:{
   schema:'mrw.route-response',version:1,request_id:req.id,request:structuredClone(req),
   context:{id:eff.context.id,profile_id:eff.context.profile,admissions:eff.context.admissions.map(id=>({id,formula:structuredClone(byId[id].formula)}))},
   goal:structuredClone(req.goal),routes:structuredClone(routes),
   statistics:{known_routes:routes.length+2,attempted_pairs:limitsHit.includes('pairs')?8:25,completed_rounds:1,limits_hit:[...limitsHit]},
  },
  verification:{checked_at:'2026-12-23T00:00:00Z'},
 };
 return {revision,effective:eff,record};
}

function withdrawalService(initialReq,runResolver){
 const byRev=new Map(),intents=new Map(),byReqId=new Map();
 let seq=1;
 const nextRev=()=>String(seq++).padStart(64,'0');
 const service=async p=>{
  if(p.method==='route_list')return {records:[...byRev.values()].map(r=>({goal:'Euclid lemma',revision:r.revision,routes:r.record.response.routes.length,checked:'now',predecessor:r.record.request.withdrawal?.predecessor||null}))};
  if(p.method==='route_material_list')return {materials:[]};
  if(p.method==='route_pending')return {pending:[...intents.entries()].filter(([id])=>!byReqId.has(id)).map(([id,v])=>({goal:'Euclid lemma',intent:v.intent,request_id:id}))};
  if(p.method==='route_example')return {request:structuredClone(initialReq)};
  if(p.method==='route_stage'){
   let value=intents.get(p.request.id);
   if(!value){value={intent:nextRev(),request:structuredClone(p.request),origin:structuredClone(p.origin)};intents.set(p.request.id,value);}
   return {intent:value.intent,origin:value.origin};
  }
  if(p.method==='route_resume'){
   const entry=[...intents.entries()].find(([,v])=>v.intent===p.intent),saved=entry[1];
   return byReqId.has(entry[0])?{result:structuredClone(byReqId.get(entry[0])),origin:saved.origin}:structuredClone(saved);
  }
  if(p.method==='route_successor'){
   const parent=byRev.get(p.revision);
   const base=structuredClone(parent.effective);
   base.id=p.request_id;
   base.withdrawal={predecessor:p.revision,predecessor_digest:p.revision,successor_id:'ctx-succ-'+seq,removed:[...p.removed],at:'2026-12-23T00:01:00Z',actor:{kind:'person',id:'local-reader'},rationale:'Withdraw ground.'};
   return {request:base};
  }
  if(p.method==='route_run'){
   const out=await runResolver(p.request,nextRev);
   byRev.set(out.revision,out);byReqId.set(p.request.id,out);
   return structuredClone(out);
  }
  if(p.method==='route_read'){
   const found=byRev.get(p.revision);
   if(!found)throw Error('Missing revision '+p.revision);
   return structuredClone(found);
  }
  return {};
 };
 return {service,byRev,intents,byReqId};
}

test('three withdrawal rows show pre-confirmation prediction, avoid misleading Saving status, and compute exact comparisons',async()=>{
 // Row 1: Normal limits, withdraw c
 {
  const {req,routeBezout,routeFactor}=euclidFixture({rounds:4,routes:16,pairs:4096,nodes:64});
  const ws=withdrawalService(req,(q,rev)=>q.withdrawal?makeStoredResult(q,[routeFactor],[],rev()):makeStoredResult(q,[routeBezout,routeFactor],[],rev()));
  const h=harness();h.setService(ws.service);
  const panel=await h.open();await h.send('search');
  let modalText='',pickDetail='',busyDuringPick='';
  h.picks.push(items=>{
   busyDuringPick=panel.messages.at(-1).busyLabel;
   const item=items.find(i=>i.admission==='bezout-proof-bridge');
   pickDetail=item.detail;return item;
  });
  h.warnings.push((msg,_opts,actions)=>{modalText=msg;assert.deepEqual(actions,['Search successor']);return 'Search successor';});
  await h.send('withdraw');
  assert.equal(busyDuringPick,'Choose a ground to withdraw…');
  assert.doesNotMatch(busyDuringPick,/Saving/);
  assert.match(pickDetail,/Prediction from recorded dependencies/);
  assert.match(modalText,/Prediction from recorded dependencies/);
  assert.match(modalText,/Earlier routes using this ground: Route 1/);
  assert.match(modalText,/Predicted survivors: Route 2/);
  const cmp=panel.messages.at(-1).comparison;
  assert.equal(cmp.status,'ok');
  assert.equal(cmp.equality_required,true);
  assert.deepEqual(cmp.using_withdrawn.map(e=>e.earlier_route),[1]);
  assert.deepEqual(cmp.found_again.map(e=>[e.earlier_route,e.current_route]),[[2,1]]);
  assert.deepEqual(cmp.newly_found,[]);
  assert.equal(h.requests.filter(r=>r.method==='route_read').length,0,'uses cached observed parent without extra read');
 }

 // Rows 2 & 3 from the SAME eight-pair predecessor
 {
  const {req,routeBezout,routeFactor}=euclidFixture({rounds:1,routes:16,pairs:8,nodes:64});
  const ws=withdrawalService(req,(q,rev)=>{
   if(!q.withdrawal)return makeStoredResult(q,[routeBezout],['pairs'],rev());
   if(q.withdrawal.removed.includes('bezout-proof-bridge'))return makeStoredResult(q,[routeFactor],['pairs'],rev());
   return makeStoredResult(q,[routeBezout],['pairs'],rev());
  });
  const h=harness();h.setService(ws.service);
  const panel=await h.open();await h.send('search');
  const parentRev=h.controller.current.value.revision;

  // Row 2: withdraw c -> newly found d·u
  let modalRow2='';
  h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
  h.warnings.push(msg=>{modalRow2=msg;return 'Search successor';});
  await h.send('withdraw');
  assert.match(modalRow2,/Earlier routes using this ground: Route 1/);
  assert.match(modalRow2,/Predicted survivors: None/);
  const cmp2=panel.messages.at(-1).comparison;
  assert.equal(cmp2.status,'ok');
  assert.equal(cmp2.equality_required,false);
  assert.deepEqual(cmp2.found_again,[]);
  assert.deepEqual(cmp2.using_withdrawn.map(e=>e.earlier_route),[1]);
  assert.deepEqual(cmp2.newly_found.map(e=>e.admission_ids),[['factorization-proof-bridge','factorization-theorem']]);

  // Navigate back to the SAME predecessor -> comparison clears
  await h.send('predecessor');
  assert.equal(h.controller.current.value.revision,parentRev);
  assert.equal(panel.messages.at(-1).comparison,null);

  // Row 3: withdraw d from the SAME predecessor -> found again c·b, newly found None
  let modalRow3='';
  h.picks.push(items=>items.find(i=>i.admission==='factorization-proof-bridge'));
  h.warnings.push(msg=>{modalRow3=msg;return 'Search successor';});
  await h.send('withdraw');
  assert.match(modalRow3,/Earlier routes using this ground: None/);
  assert.match(modalRow3,/Predicted survivors: Route 1/);
  const cmp3=panel.messages.at(-1).comparison;
  assert.equal(cmp3.status,'ok');
  assert.equal(cmp3.predecessor_revision,parentRev);
  assert.deepEqual(cmp3.using_withdrawn,[]);
  assert.deepEqual(cmp3.found_again.map(e=>[e.earlier_route,e.current_route]),[[1,1]]);
  assert.deepEqual(cmp3.newly_found,[]);
 }
});

test('cancellation at modal, disposed view during prompt, failed successor retry, multi-generation navigation, and offline reopen',async()=>{
 const {req,routeBezout,routeFactor}=euclidFixture({rounds:4,routes:16,pairs:4096,nodes:64});
 let failOnce=true;
 const ws=withdrawalService(req,(q,rev)=>{
  if(!q.withdrawal)return makeStoredResult(q,[routeBezout,routeFactor],[],rev());
  if(q.withdrawal.removed.includes('bezout-proof-bridge')){
   if(failOnce){failOnce=false;throw Error('interrupted successor');}
   return makeStoredResult(q,[routeFactor],[],rev());
  }
  return makeStoredResult(q,[],[],rev());
 });
 const h=harness();h.setService(ws.service);
 const panel=await h.open();await h.send('search');
 const gen0=h.controller.current.value.revision;

 // Cancel at modal warning -> no successor/stage/run
 h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
 h.warnings.push(()=>undefined);
 await h.send('withdraw');
 assert.equal(h.controller.current.value.revision,gen0);
 assert.equal(h.requests.some(r=>r.method==='route_successor'),false);

 // Disposed panel during modal confirmation -> never prepares/stages/runs
 let resumeModal;
 h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
 h.warnings.push(()=>new Promise(resolve=>{resumeModal=resolve;}));
 const pendingWithdraw=h.send('withdraw');
 await new Promise(r=>setTimeout(r,10));
 panel.dispose();
 resumeModal('Search successor');
 await pendingWithdraw;
 assert.equal(h.requests.some(r=>r.method==='route_successor'),false);

 // Reopen gen0, run withdrawal that fails once after staging, verify no comparison while pending, then retry
 h.picks.push(items=>items.find(i=>i.revision===gen0));
 const p2=await h.open();
 h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
 h.warnings.push(()=>'Search successor');
 await h.send('withdraw',p2);
 assert.equal(p2.messages.at(-1).pending,true);
 assert.equal(p2.messages.at(-1).comparison,null);
 assert.match(h.errors.at(-1),/interrupted successor/);

 // Cancel pending successor restores gen0 with comparison cleared; re-run fails? No, failOnce is now false
 await h.send('cancel_successor',p2);
 assert.equal(h.controller.current.value.revision,gen0);
 assert.equal(p2.messages.at(-1).comparison,null);

 // Retry path: fail once again, then explicit 'search' retry succeeds and reconstructs comparison via route_read
 failOnce=true;
 h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
 h.warnings.push(()=>'Search successor');
 await h.send('withdraw',p2);
 assert.equal(p2.messages.at(-1).pending,true);
 await h.send('search',p2);
 const gen1=h.controller.current.value.revision;
 assert.equal(p2.messages.at(-1).comparison.status,'ok');
 assert.equal(p2.messages.at(-1).comparison.predecessor_revision,gen0);

 // Second generation withdrawal (gen1 -> gen2) then navigate back gen2 -> gen1 -> gen0
 h.picks.push(items=>items.find(i=>i.admission==='factorization-proof-bridge'));
 h.warnings.push(()=>'Search successor');
 await h.send('withdraw',p2);
 const gen2=h.controller.current.value.revision;
 assert.equal(p2.messages.at(-1).comparison.predecessor_revision,gen1);
 assert.deepEqual(p2.messages.at(-1).comparison.using_withdrawn.map(e=>e.earlier_route),[1]);
 assert.deepEqual(p2.messages.at(-1).comparison.found_again,[]);

 await h.send('predecessor',p2);
 assert.equal(h.controller.current.value.revision,gen1);
 assert.equal(p2.messages.at(-1).comparison.predecessor_revision,gen0);
 await h.send('predecessor',p2);
 assert.equal(h.controller.current.value.revision,gen0);
 assert.equal(p2.messages.at(-1).comparison,null);
 p2.dispose();

 // Offline reopen after restart (via route_read AND completed route_resume): zero route_run/stage/setup
 const fresh=harness();fresh.setService(ws.service);
 fresh.picks.push(items=>items.find(i=>i.revision===gen2));
 const reopened=await fresh.open();
 assert.equal(reopened.messages.at(-1).comparison.predecessor_revision,gen1);
 assert.equal(reopened.messages.at(-1).comparison.successor_revision,gen2);
 assert.equal(fresh.requests.some(r=>['route_run','route_stage','route_setup'].includes(r.method)),false);
});

test('deliberate prefix violation surfaces discrepancy and mismatched parent fails validation',async()=>{
 const {req,routeBezout,routeFactor}=euclidFixture({rounds:4,routes:16,pairs:4096,nodes:64});
 // Deliberate prefix violation: parent had [routeBezout, routeFactor] with limits_hit=[], child drops routeFactor
 const ws=withdrawalService(req,(q,rev)=>q.withdrawal?makeStoredResult(q,[],[],rev()):makeStoredResult(q,[routeBezout,routeFactor],[],rev()));
 const h=harness();h.setService(ws.service);
 const panel=await h.open();await h.send('search');
 h.picks.push(items=>items.find(i=>i.admission==='bezout-proof-bridge'));
 h.warnings.push(()=>'Search successor');
 await h.send('withdraw');
 const cmp=panel.messages.at(-1).comparison;
 assert.equal(cmp.status,'discrepancy');
 assert.equal(cmp.discrepancy.kind,'missing_survivor');
 assert.equal(cmp.discrepancy.first_differing_position,0);

 // Mismatched parent revision fails validation cleanly
 const parentRev=cmp.predecessor_revision, childRev=cmp.successor_revision;
 const parentRec=ws.byRev.get(parentRev).record, childRec=ws.byRev.get(childRev).record;
 assert.throws(()=>compareWithdrawal('f'.repeat(64),parentRec,childRev,childRec),/predecessor digest/);

 // Changed goal hash fails validation cleanly
 const badChild=structuredClone(childRec);
 badChild.request.goal=['atom',{id:'euclid-lemma',content_hash:{algorithm:'sha256',value:'9'.repeat(64)}}];
 assert.throws(()=>compareWithdrawal(parentRev,parentRec,childRev,badChild),/changed prior goal/);
});
