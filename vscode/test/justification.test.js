'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {registerJustification}=require('../src/justification');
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
  async showQuickPick(items){return picks.length?picks.shift()(items):items.find(x=>x.kind==='example');},async showWarningMessage(){return warnings.shift();},async showErrorMessage(e){errors.push(e);},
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
