'use strict';
const vscode=require('vscode'),fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const guard=require('./fixtureGuard');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(fn,label,ms=30000){const end=Date.now()+ms;while(!fn()){if(Date.now()>end)throw Error('Timed out: '+label);await pause(50);}}
async function run(context){
 const {marker,config}=await guard.assertFixture(vscode,context,context.extensionPath),root=marker.root;
 if(config.sourceWorkflow||config.inferenceWorkflow)return sourceWorkflow(context,marker,config);
 const reportPath=path.join(root,'native-result.json'),cfgPath=path.join(context.extensionPath,'host-test.json');
 const report=config.phase?JSON.parse(await fs.readFile(reportPath,'utf8')):{host:vscode.version,remote:vscode.env.remoteName,checks:[],requests:[],errors:[]};
 let realBridge,bridgeModule,last,panel,observed='',note,baseline,draft,draftBaseline,reloading=false;
 const original={pick:vscode.window.showQuickPick,warn:vscode.window.showWarningMessage,create:vscode.window.createWebviewPanel,error:vscode.window.showErrorMessage};
 const save=async()=>{const sync=require('node:fs'),temp=reportPath+'.next';sync.writeFileSync(temp,JSON.stringify(report,null,2));sync.renameSync(temp,reportPath);};
 try{
  bridgeModule=require('../../src/bridge');realBridge=bridgeModule.runBridge;bridgeModule.runBridge=async(...args)=>{report.requests.push(args[2].method);if(!config.phase&&args[2].method==='route_run')throw Error('Synthetic search interruption after durable staging');return realBridge(...args);};
  vscode.window.showErrorMessage=async message=>{if(message==='MRW: Synthetic search interruption after durable staging')report.expectedFailureDisplayed=true;else report.errors.push(message);await save();};
  vscode.window.showWarningMessage=async(message,_options,...choices)=>{
   if(choices.includes('Search successor')){report.withdrawalPrompt=message;return 'Search successor';}
   return undefined;
  };
  vscode.window.showQuickPick=async items=>{
   if(items.some(i=>i.kind==='example'))return config.phase==='restart'?items.find(i=>i.revision===config.successor):config.phase==='resume_pending'?items.find(i=>i.requestId===config.pendingId):items.find(i=>i.kind==='example');
   if(items.some(i=>i.admission))return items.find(i=>i.admission==='bezout-proof-bridge');
   throw Error('Unexpected native picker');
  };
  vscode.window.createWebviewPanel=(...args)=>{
   const native=original.create.apply(vscode.window,args);
   if(args[0]!=='mrw.justification')return native;
   const webview=new Proxy(native.webview,{get(target,key){
    if(key==='postMessage')return async value=>{if(value.type==='grounds')last=value;return target.postMessage(value);};
    if(key==='onDidReceiveMessage')return (listener,...rest)=>target.onDidReceiveMessage(value=>{
     if(value.type==='fixture_dom'){observed=value.text;report.domMath=value.math;return;}return listener(value);
    },...rest);
    const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
   },set(target,key,value){
    if(key==='html'){
     value=value.replace('const api=acquireVsCodeApi(),root=', 'const api=acquireVsCodeApi();window.__fixture_api=api;const root=');
     const nonce=/script nonce="([^"]+)"/.exec(value)?.[1];assert.ok(nonce);
     const fixture=`window.addEventListener('message',e=>{if(e.data.type==='fixture_click'){const b=[...document.querySelectorAll('button')].find(b=>b.textContent===e.data.label);if(b)b.click();}if(e.data.type==='grounds'||e.data.type==='fixture_click')setTimeout(()=>window.__fixture_api.postMessage({type:'fixture_dom',text:document.getElementById('reader').innerText,math:document.querySelectorAll('math').length}),0);});`;
     value=value.replace('</body>',`<script nonce="${nonce}">${fixture}</script></body>`);
    }Reflect.set(target,key,value,target);return true;
   }});
   panel=new Proxy(native,{get(target,key){if(key==='webview')return webview;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;},set(target,key,value){Reflect.set(target,key,value,target);return true;}});
   return panel;
  };
  require('../../src/extension').activate(context);
  note=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(config.project,'reading.md')));baseline=await fs.readFile(note.uri.fsPath,'utf8');
  const editor=await vscode.window.showTextDocument(note,{viewColumn:1,preview:false});
  await wait(()=>vscode.window.activeTextEditor?.document===note,'native originating document');
  const openedAt=report.requests.length;
  await vscode.commands.executeCommand('mrw.openJustification');
  await wait(()=>last&&observed.includes('Euclid lemma'),'native reader and renderer');
  const click=async label=>{observed='';await panel.webview.postMessage({type:'fixture_click',label});};
  if(config.phase!=='restart'){
   const draftFile=path.join(config.project,'unrelated.md');
   if(!await fs.stat(draftFile).catch(()=>null))await fs.writeFile(draftFile,'# Unrelated fixture note\n');
   draft=await vscode.workspace.openTextDocument(vscode.Uri.file(draftFile));draftBaseline=await fs.readFile(draftFile,'utf8');
   const unrelated=await vscode.window.showTextDocument(draft,{viewColumn:1,preview:false});
   assert.ok(await unrelated.edit(edit=>edit.insert(new vscode.Position(0,0),'Unsent grounds fixture\n')));assert.ok(draft.isDirty);panel.reveal();
   if(!config.phase){
    await click('Search under these admissions');await wait(()=>last?.error&&!last.busy,'saved failed search');
    assert.ok(last.pendingSaved);assert.ok(report.expectedFailureDisplayed);config.pendingId=last.request.id;
    config.pendingRequestFile=path.join(root,'pending-request.json');await fs.writeFile(config.pendingRequestFile,JSON.stringify(last.request));
    report.checks.push('failed search leaves its exact request and sources durably staged while preserving an unrelated dirty buffer');
    const own=await vscode.window.showTextDocument(draft,{viewColumn:1,preview:false});assert.ok(await own.edit(edit=>edit.delete(new vscode.Range(0,0,1,0))));
    assert.equal(draft.getText(),draftBaseline);if(draft.isDirty)assert.ok(await draft.save());
    config.phase='resume_pending';await fs.writeFile(cfgPath,JSON.stringify(config,null,2));await save();
    reloading=true;void vscode.commands.executeCommand('workbench.action.reloadWindow');return;
   }
   assert.equal(last.request.id,config.pendingId);assert.deepEqual(last.request,JSON.parse(await fs.readFile(config.pendingRequestFile,'utf8')));
   assert.ok(last.pendingSaved);assert.ok(!report.requests.slice(openedAt).some(m=>['route_run','route_setup','route_stage'].includes(m)));
   report.checks.push('after a real reload, the exact unfinished context and source snapshots reopen without a build, stage or search');
   assert.ok(last.pending);await click('Search under these admissions');
   await wait(()=>last?.revision&&!last.busy,'first retained search');const first=last.revision;assert.equal(last.result.routes.length,2);await save();
   assert.ok(draft.isDirty);assert.equal(draft.getText(),'Unsent grounds fixture\n'+draftBaseline);assert.equal(await fs.readFile(draft.uri.fsPath,'utf8'),draftBaseline);
   report.checks.push('real native reader obtains two Lean-checked routes and retains an unrelated unsent document without saving it');
   await click('Withdraw a ground…');await wait(()=>last?.revision&&last.revision!==first&&!last.busy,'successor search');
   assert.match(report.withdrawalPrompt||'',/Prediction from recorded dependencies/);
   assert.match(report.withdrawalPrompt||'',/Earlier routes using this ground: Route 1/);
   assert.match(report.withdrawalPrompt||'',/Predicted survivors: Route 2/);
   assert.equal(last.result.routes.length,1);assert.deepEqual(last.result.routes[0].admission_ids,['factorization-proof-bridge','factorization-theorem']);
   assert.equal(last.comparison?.status,'ok');assert.equal(last.comparison.predecessor_revision,first);
   assert.deepEqual(last.comparison.using_withdrawn.map(e=>e.earlier_route),[1]);
   assert.deepEqual(last.comparison.found_again.map(e=>[e.earlier_route,e.current_route]),[[2,1]]);
   assert.deepEqual(last.comparison.newly_found,[]);
   await wait(()=>observed.includes('Comparison with earlier context')&&observed.includes('Earlier Route 2 → Route 1'),'visible withdrawal comparison');
   config.successor=last.revision;config.first=first;report.checks.push('native withdrawal previews recorded dependencies and renders read-only comparison with earlier context');
   await click('Unique factorization argument');await wait(()=>observed.includes('prime factorizations concatenate'),'exact retained source');assert.ok(report.domMath>0);
   await click('← Back to routes');await wait(()=>observed.includes('Checked routes')&&observed.includes('Comparison with earlier context'),'source Return');
   await click('Open earlier context');await wait(()=>last.revision===first&&!last.busy,'earlier context');assert.equal(last.result.routes.length,2);assert.equal(last.comparison,null);
   await wait(()=>!observed.includes('Comparison with earlier context'),'cleared comparison on earlier context');
   report.checks.push('same reader shows exact retained mathematical source, rendered mathematics, Back to routes, and clears comparison on the preserved earlier context');
   await click('← Return to document');await wait(()=>vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.toString()===note.uri.toString(),'origin Return to rendered document');await pause(150);
   assert.ok(draft.isDirty);assert.equal(draft.getText(),'Unsent grounds fixture\n'+draftBaseline);
   // Restore only the verified synthetic edit before a real host reload.
   const own=await vscode.window.showTextDocument(draft,{viewColumn:1,preview:false});assert.ok(await own.edit(edit=>edit.delete(new vscode.Range(0,0,1,0))));
   assert.equal(draft.getText(),draftBaseline);if(draft.isDirty)assert.ok(await draft.save());
   config.phase='restart';await fs.writeFile(cfgPath,JSON.stringify(config,null,2));await save();
   reloading=true;void vscode.commands.executeCommand('workbench.action.reloadWindow');return;
  }
  assert.equal(last.revision,config.successor);assert.equal(last.result.routes.length,1);
  assert.equal(last.comparison?.status,'ok');assert.equal(last.comparison.predecessor_revision,config.first);
  assert.deepEqual(last.comparison.found_again.map(e=>[e.earlier_route,e.current_route]),[[2,1]]);
  await wait(()=>observed.includes('Comparison with earlier context')&&observed.includes('Earlier Route 2 → Route 1'),'reopened comparison after real host reload');
  assert.ok(!report.requests.slice(openedAt).some(m=>['route_run','route_setup','route_stage'].includes(m)));
  report.checks.push('after a real extension-host/window reload, the saved successor reopens and reconstructs its withdrawal comparison without another Lean build or search');
  assert.equal(report.errors.length,0);report.complete=true;await save();await fs.writeFile(path.join(root,'ready'),'complete');
  // Keep the isolated reader visible briefly for a scoped screenshot.
  for(let i=0;i<160&&!await fs.stat(path.join(root,'finish')).catch(()=>null);i++)await pause(250);
  await guard.clearOwnedState(context);
 }catch(error){if(!reloading){report.failure=error.stack;await save();}}
 finally{
  if(bridgeModule&&realBridge)bridgeModule.runBridge=realBridge;
  vscode.window.showQuickPick=original.pick;vscode.window.showWarningMessage=original.warn;vscode.window.createWebviewPanel=original.create;vscode.window.showErrorMessage=original.error;
  if(!reloading)await save();if(report.complete&&!vscode.workspace.textDocuments.some(d=>d.isDirty))await vscode.commands.executeCommand('workbench.action.closeWindow');
 }
}
async function sourceWorkflow(context,marker,config){
 const root=marker.root,reportPath=path.join(root,'source-result.json'),cfgPath=path.join(context.extensionPath,'host-test.json');
 const report=config.sourcePhase?JSON.parse(await fs.readFile(reportPath,'utf8')):{requests:[],errors:[],checks:[],host:vscode.version,remote:vscode.env.remoteName};
 const save=async()=>{const temp=reportPath+'.next';await fs.writeFile(temp,JSON.stringify(report,null,2));await fs.rename(temp,reportPath);};
 const original={pick:vscode.window.showQuickPick,input:vscode.window.showInputBox,create:vscode.window.createWebviewPanel,
  error:vscode.window.showErrorMessage,warn:vscode.window.showWarningMessage};
 let bridge,raw,last,panel,dom='',reloading=false,clipboard=await vscode.env.clipboard.readText();
 const ownedClipboard=new Set(),fixture={sequence:0};
 let pickInference,withdraw;
 try{
  bridge=require('../../src/bridge');raw=bridge.runBridge;bridge.runBridge=(...args)=>{report.requests.push(args[2].method);return raw(...args);};
  vscode.window.showErrorMessage=async value=>{report.errors.push(value);await save();};
  vscode.window.showInputBox=async()=> 'For injective f:A→B and g:B→C, the composite g ∘ f:A→C is injective.';
  vscode.window.showQuickPick=async(items,options)=>{
   items=await items;
   if(config.inferenceWorkflow){
    if(options?.canPickMany)return items;
    if(items.some(item=>item.admission))return items.find(item=>item.admission===withdraw);
    return pickInference(items);
   }
   return config.sourcePhase?items.find(v=>v.revision===config.sourceResult):items.find(v=>v.kind==='selection');
  };
  vscode.window.showWarningMessage=async(message,_options,...choices)=>{
   if(choices.includes('Search successor')){report.withdrawalPrompt=message;return 'Search successor';}
   return undefined;
  };
  vscode.window.createWebviewPanel=(...args)=>{
   const native=original.create.apply(vscode.window,args);if(args[0]!=='mrw.justification')return native;
   let ownedPanel;
   const webview=new Proxy(native.webview,{get(target,key){
    if(key==='postMessage')return async value=>{if(value.type==='grounds'&&ownedPanel===panel)last=value;return target.postMessage(value);};
    if(key==='onDidReceiveMessage')return (fn,...rest)=>target.onDidReceiveMessage(value=>{if(value.type==='fixture_dom'){if(ownedPanel===panel){dom=value.text;fixture.rendered=value.generation??fixture.rendered;}return;}
     if(value.type==='fixture_input_result'){if(ownedPanel===panel)fixture.input=value;return;}
     return fn(value);},...rest);
    const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
   },set(target,key,value){if(key==='html'){
    value=value.replace('const api=acquireVsCodeApi(),root=', 'const api=acquireVsCodeApi();window.__fixture_api=api;const root=');
    const nonce=/script nonce="([^"]+)"/.exec(value)[1];
    const js=`let generation;window.addEventListener('message',e=>{if(e.data.type==='grounds')generation=e.data.generation;if(e.data.type==='fixture_click'){[...document.querySelectorAll('button')].filter(b=>b.textContent===e.data.label)[e.data.index||0]?.click();}if(e.data.type==='fixture_select'){document.querySelectorAll('input[type=checkbox]').forEach(b=>{b.checked=true;b.dispatchEvent(new Event('change'));});}setTimeout(()=>window.__fixture_api.postMessage({type:'fixture_dom',generation,text:document.getElementById('reader').innerText}),30);});`;
    value=value.replace('</body>',`<script nonce="${nonce}">${js}
${inferenceFixtureScript}</script></body>`);
   }Reflect.set(target,key,value,target);return true;}});
   fixture.rendered=undefined;
   panel=ownedPanel=new Proxy(native,{get(target,key){if(key==='webview')return webview;const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;},set(target,key,value){Reflect.set(target,key,value,target);return true;}});return panel;
  };
  await require('../../src/extension').activate(context);
  const file=vscode.Uri.file(path.join(config.project,'reading.md'));
  if(config.inferenceWorkflow){
   const reload=async()=>{await fs.writeFile(cfgPath,JSON.stringify(config,null,2));await save();
    if(ownedClipboard.has(await vscode.env.clipboard.readText()))await vscode.env.clipboard.writeText(clipboard);
    reloading=true;void vscode.commands.executeCommand('workbench.action.reloadWindow');};
   return await inferenceWorkflow({context,root,config,report,file,save,reload,ownedClipboard,
    pick:fn=>{pickInference=fn;},withdraw:id=>{withdraw=id;},state:()=>last,dom:()=>dom,action:async(type,fields)=>{
     await wait(()=>!last?.busy&&fixture.rendered===last?.generation,'active fixture panel generation',45000);
     const id=++fixture.sequence;
     await panel.webview.postMessage({type:'fixture_input',id,action:type,...fields});
     await wait(()=>fixture.input?.id===id,'fixture input '+(fields.label||type),45000);
     assert.ok(fixture.input.matched,JSON.stringify({type,fields,dom:fixture.input.text}));
    }});
  }
  if(!config.sourcePhase){
   await fs.writeFile(file.fsPath,'# Composition of injections\n\nLet f:A→B and g:B→C be injective functions. If g(f(x))=g(f(y)), injectivity of g and then f gives x=y. Thus g ∘ f is injective.\n');
   const doc=await vscode.workspace.openTextDocument(file),editor=await vscode.window.showTextDocument(doc,{preview:false});
   editor.selection=new vscode.Selection(doc.positionAt(0),doc.positionAt(doc.getText().length));
  }
  const opened=report.requests.length;await vscode.commands.executeCommand('mrw.openJustification');
  await wait(()=>last&&(config.sourcePhase?last.revision===config.sourceResult:!!last.material),'source workflow reader',45000);
  if(config.sourcePhase){
   assert.equal(last.result.routes.length,1);assert.ok(last.proposalRevision);assert.ok(!report.requests.slice(opened).some(m=>['route_run','route_stage','route_material_accept','route_setup'].includes(m)));
   assert.deepEqual(report.errors,[]);report.checks.push('real host restart reopens checked grounds with proposal provenance, without search or admission');report.complete=true;
   await guard.clearOwnedState(context);await save();await fs.writeFile(path.join(root,'ready'),'complete');return;
  }
  const click=async(label,index=0)=>{await wait(()=>!last.busy&&dom.includes(label),label,45000);const generation=last.generation;await panel.webview.postMessage({type:'fixture_click',label,index});await wait(()=>last.generation>generation&&!last.busy,label+' completes',45000);};
  await click('Copy passages for Codex');const copied=await vscode.env.clipboard.readText();ownedClipboard.add(copied);assert.ok(copied.includes('If g(f(x))=g(f(y))'));assert.ok(copied.includes('mrw.grounds-proposal'));
  const m=last.material,source=m.sources[0].id,proposal={schema:'mrw.grounds-proposal',version:1,source_set:m.id,attribution:'Synthetic native acceptance fixture; no provider call',claims:[{id:'I',title:'Injectivity hypotheses',text:'f:A→B and g:B→C are injective.',sources:[source]},{id:'G',title:'Composite injectivity',text:'g composed with f is injective.',sources:[source]}],grounds:[{id:'h',reason:'h',premises:[],conclusion:'I',sources:[source],scope:'The displayed functions.',rationale:'Selected hypotheses.'},{id:'a',reason:'a',premises:['I'],conclusion:'G',sources:[source],scope:'This composition.',rationale:'Injectivity applied twice.'}],goal:'G'};
  const supplied=JSON.stringify(proposal);ownedClipboard.add(supplied);await vscode.env.clipboard.writeText(supplied);await click('Import proposal from clipboard');
  assert.equal(report.requests.filter(m=>m==='route_material_accept'||m==='route_run').length,0);
  await click('Edit summary',1);assert.match(last.material.review.claims[1].text,/For injective/);assert.equal(last.material.proposal,supplied);
  await panel.webview.postMessage({type:'fixture_select'});await pause(100);await click('Admit selected grounds');assert.ok(last.pendingSaved);assert.equal(report.requests.filter(m=>m==='route_run').length,0);
  await click('Search under these admissions');assert.equal(last.result.routes.length,1);assert.ok(last.proposalRevision);
  report.checks.push('native source capture, exact clipboard handoff, attributed import, summary correction, explicit admission and Lean search');
  config.sourcePhase='restart';config.sourceResult=last.revision;await fs.writeFile(cfgPath,JSON.stringify(config,null,2));await save();
  if(ownedClipboard.has(await vscode.env.clipboard.readText()))await vscode.env.clipboard.writeText(clipboard);
  reloading=true;void vscode.commands.executeCommand('workbench.action.reloadWindow');
 }catch(error){report.failure=error.stack;await save();}
 finally{
  if(bridge&&raw)bridge.runBridge=raw;
  vscode.window.showQuickPick=original.pick;vscode.window.showInputBox=original.input;vscode.window.createWebviewPanel=original.create;vscode.window.showErrorMessage=original.error;vscode.window.showWarningMessage=original.warn;
  if(ownedClipboard.has(await vscode.env.clipboard.readText()))await vscode.env.clipboard.writeText(clipboard);
  if(!reloading){await save();if(report.complete)await vscode.commands.executeCommand('workbench.action.closeWindow');}
 }
}

// Only the guarded development fixture can drive the real webview controls.
const inferenceFixtureScript=`
window.addEventListener('message',e=>{
 const d=e.data;if(d.type!=='fixture_input')return;
 const all=(selector,root=document)=>[...root.querySelectorAll(selector)];
 const scope=d.scope ? all('fieldset').find(x=>x.querySelector('legend')?.textContent===d.scope) : document;
 let matched=false;
 if(scope&&d.action==='click'){
  const button=all('button',scope).filter(x=>x.textContent===d.label)[d.index||0];
  if(button&&!button.disabled){button.click();matched=true;}
 }else if(scope&&d.action==='set'){
  const label=all('label',scope).filter(x=>x.firstChild?.textContent===d.label)[d.index||0];
  const field=label?.querySelector('input[type=text],textarea,select');
  if(field&&!field.disabled){
   field.value=d.value;matched=field.value===d.value;
   field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));
  }
 }else if(d.action==='cite'){
  const checkbox=all('form > details input[type=checkbox]')[d.index];
  if(checkbox&&!checkbox.disabled){checkbox.closest('details').open=true;if(!checkbox.checked)checkbox.click();matched=checkbox.checked;}
 }else if(d.action==='check-admissions'){
  const boxes=all('#reader > section label input[type=checkbox]').filter(x=>!x.disabled);
  matched=boxes.length===d.count&&boxes.every(x=>!x.checked);
  if(matched)boxes.forEach(x=>x.click());
 }
 setTimeout(()=>{
  const text=document.getElementById('reader').innerText;
  window.__fixture_api.postMessage({type:'fixture_dom',text});
  window.__fixture_api.postMessage({type:'fixture_input_result',id:d.id,matched,text});
 },30);
});`;

async function inferenceWorkflow(fixture){
 const {context,root,config,report,file,save,reload,ownedClipboard,pick,withdraw,state,dom,action}=fixture;
 const fault='The order $0,1,2$ is Hamiltonian, so the simplicial boundary of its adjacency matrix has full rank over $\\mathbb F_2$.';
 const H='The chosen vertex order traces a Hamiltonian path.';
 const I='The matrix is the adjacency matrix after inserting one isolated vertex between successive vertices, retaining the original edges.';
 const C='The simplicial boundary of the matrix has full rank over the field with two elements.';
 const reason='The cited proposition identifies the determinant with the product of the adjacency entries for successive vertices. Each factor equals one.';
 const scope='A finite simple graph on at least two vertices, in the chosen vertex order.';
 const reader='Fixture mathematician';
 const forbidden=['route_material_accept','route_stage','route_run','route_setup'];
 const count=method=>report.requests.filter(m=>m===method).length;
 const doc=await vscode.workspace.openTextDocument(file);
 const baseline=await fs.readFile(file.fsPath,'utf8');
 const show=async()=>vscode.window.showTextDocument(doc,{viewColumn:1,preview:false});
 async function insertFault(){
  const editor=await show(),start=doc.positionAt(doc.getText().length);
  assert.ok(await editor.edit(edit=>edit.insert(start,fault)));
  const end=doc.positionAt(doc.offsetAt(start)+fault.length);
  editor.selection=new vscode.Selection(start,end);
  assert.equal(doc.getText(editor.selection),fault);assert.ok(doc.isDirty);
  assert.equal(await fs.readFile(file.fsPath,'utf8'),baseline);
 }
 async function undoFault(){
  await show();
  await vscode.commands.executeCommand('undo');
  await wait(()=>doc.getText()===baseline&&!doc.isDirty,'native undo of the fixture-only note edit');
  assert.equal(await fs.readFile(file.fsPath,'utf8'),baseline);
 }
 async function open(choice){
  const before=state();
  pick(items=>{const item=choice(items);assert.ok(item,'Expected justification choice was absent');return item;});
  await vscode.commands.executeCommand('mrw.openJustification');
  await wait(()=>state()&&state()!==before&&!state().busy&&dom().includes(state().title),'opened justification',45000);
 }
 const click=(label,index=0,scope)=>action('click',{label,index,scope});
 const set=(label,value,index=0,scope)=>action('set',{label,value,index,scope});
 async function completeClick(label,test){
  const generation=state().generation;
  await click(label);
  await wait(()=>state().generation>generation&&!state().busy&&test(state()),label,45000);
 }
 async function saveDraft(){
  const revision=state().materialRevision;
  await completeClick('Save inference',s=>s.materialRevision&&s.materialRevision!==revision);
  assert.equal(state().material.reader.name,reader);
  return state().materialRevision;
 }
 const checkNone=at=>assert.ok(!report.requests.slice(at).some(m=>forbidden.includes(m)),report.requests.slice(at).join(', '));
 const captured=()=>assert.equal(state().material.sources[0].text,fault);
 async function search(){
  const before=count('route_run');
  await completeClick('Search under these admissions',s=>!!s.result);
  assert.equal(count('route_run'),before+1);
  return {revision:state().revision,routes:state().result.routes};
 }
 async function keepEvidence(name){
  const source=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(config.project,name)));
  const editor=await vscode.window.showTextDocument(source,{viewColumn:1,preview:false});
  editor.selection=new vscode.Selection(source.positionAt(0),source.positionAt(source.getText().length));
  await vscode.commands.executeCommand('mrw.createOutline');
 }
 async function useSource(mention){
  const i=state().material.sources.findIndex(s=>s.text.includes(mention));
  assert.ok(i>0,'Select explicit support outside the captured error');
  await action('cite',{index:i});
  return state().material.sources[i].id;
 }
 const chooseWithEvidence=items=>items.find(row=>row.kind==='selection-with-passages');
 if(!config.sourcePhase){
  await keepEvidence('inference-manuscript.md');
  await keepEvidence('inference-calculation.md');
  await insertFault();await open(chooseWithEvidence);captured();
  assert.equal(state().material.sources.length,3);
  const opened=report.requests.length;
  await click('Write an inference');
  await set('Conclusion name','Full rank');
  await set('Conclusion text',C);
  await click('Add premise');
  await set('Premise name','Hamiltonian order');
  await set('Premise text',H);
  await click('Add premise');
  await click('Remove premise',1);
  await click('Add premise');
  await set('Premise name','Inserted matrix',1);
  await set('Premise text',I,1);
  await set('Reason name','rank-rule');
  await set('Why the inference holds',reason);
  await set('Where it applies',scope);
  const citation=await useSource('prop:ordered-graph-ranks');
  await set('Reader',reader);
  await set('Goal','claim-2');
  await saveDraft();
  const written=state().material.review;
  assert.equal(written.goal,'claim-2');
  assert.equal(written.grounds[0].premises.length,2);
  assert.deepEqual(written.grounds[0].sources,[citation]);
  assert.equal(state().material.proposal,null);
  checkNone(opened);
  report.checks.push('native fresh prose inference and changed goal save an attributed revision without admission, checking, or saving the dirty note');
  const editor=await show();
  editor.selection=new vscode.Selection(doc.positionAt(baseline.length),doc.positionAt(doc.getText().length));
  await open(chooseWithEvidence);captured();
  const note=state().material.sources[0].id;
  const proposal={schema:'mrw.grounds-proposal',version:1,source_set:state().material.id,attribution:'Synthetic fixture',
   claims:[{id:'H',title:'Hamiltonian order',text:H,sources:[note]},
    {id:'C',title:'Full rank of ordinary boundary',text:'The ordinary adjacency boundary has full rank.',sources:[note]}],
   grounds:[{id:'rank-rule',reason:'rank-rule',premises:['H'],conclusion:'C',sources:[note],
    scope:'Chosen order.',rationale:'Faulty assertion from the note.'},
    {id:'hamiltonian-order',reason:'hamiltonian-order',premises:[],conclusion:'H',sources:[note],
     scope:'The path on three vertices.',rationale:'The endpoints are joined to the middle vertex.'}],goal:'C'};
  config.supplied=JSON.stringify(proposal,null,2)+'\n';
  ownedClipboard.add(config.supplied);await vscode.env.clipboard.writeText(config.supplied);
  await completeClick('Import proposal from clipboard',s=>s.material?.proposal===config.supplied);

  await action('check-admissions',{count:2});
  await completeClick('Admit selected grounds',s=>s.pendingSaved);
  assert.equal(count('route_run'),0);
  const old=await search();assert.equal(old.routes.length,1);
  config.original=old.revision;
  await click('Review inference');
  await wait(()=>state().material?.proposal===config.supplied&&!state().busy,'return to original inference',45000);

  const prior=state().materialRevision, beforeCancel=report.requests.length;
  await click('Correct inference');
  await click('Add premise');
  await set('Premise text','A discarded correction.',1);
  await click('Cancel');
  assert.equal(state().materialRevision,prior);
  assert.equal(report.requests[beforeCancel],undefined);
  assert.ok(!dom().includes('A discarded correction.'));
  await click('Correct inference');
  await click('Add premise');
  await set('Premise name','Inserted matrix',1);
  await set('Premise text',I,1);
  await click('Write another conclusion');
  await set('Conclusion name','Full rank after insertion');
  await set('Conclusion text',C);
  await set('Why the inference holds',reason);
  await set('Where it applies',scope);
  const correctedCitation=await useSource('prop:ordered-graph-ranks');
  await set('Goal','claim-4');
  await set('Reader',reader);
  const noAdmission=report.requests.length;
  await saveDraft();
  const fullRule=state().material.review.grounds.find(g=>g.id==='rank-rule');
  assert.deepEqual(fullRule.premises,['H','claim-3']);
  assert.equal(fullRule.conclusion,'claim-4');
  assert.equal(state().material.review.goal,fullRule.conclusion);
  assert.deepEqual(fullRule.sources,[correctedCitation]);
  assert.deepEqual(state().material.review.claims.find(c=>c.id==='claim-3').sources,[]);

  await click('Write an inference');
  await set('Use claim','claim-3');
  await set('Reason name','inserted-matrix');
  await set('Where it applies','The chosen order on the three-vertex path.');
  await set('Why the inference holds','The retained calculation uses the specified insertion before taking the boundary.');
  const calculation=await useSource('0, 1, 2');
  config.corrected=await saveDraft();
  const construction=state().material.review.grounds.find(g=>g.reason==='inserted-matrix');
  assert.deepEqual(construction.sources,[calculation]);
  config.withdraw=construction.id;
  assert.equal(state().material.proposal,config.supplied);
  checkNone(noAdmission);
  assert.ok(doc.isDirty);assert.equal(await fs.readFile(file.fsPath,'utf8'),baseline);
  report.checks.push('native imported rule correction cancels without writes, then adds a premise, replaces the conclusion and goal, selects supporting citations, and retains exact proposal bytes and earlier checked context');
  await undoFault();
  config.sourcePhase='restart-inference';
  await reload();
  return;
 }

 const afterRestart=report.requests.length;
 await insertFault();
 await open(items=>{
  const item=items.find(row=>row.materialRevision===config.corrected);
  assert.match(item?.label||'',/^Resume inference: /);assert.equal(item.description,'This exact passage');
  return item;
 });
 checkNone(afterRestart);captured();
 assert.equal(state().sourceChanged,false);assert.equal(state().material.proposal,config.supplied);
 assert.equal(state().material.reader.name,reader);
 assert.ok(!state().pending);assert.ok(!state().result);
 report.checks.push('real extension-host reload reopens the exact corrected selection before admission without any search or build');

 await undoFault();
 await open(items=>{
  const item=items.find(row=>row.materialRevision===config.corrected);
  assert.equal(item?.description,'From this note');return item;
 });
 checkNone(afterRestart);captured();
 assert.ok(state().sourceChanged);await wait(()=>dom().includes('changed since capture'),'changed note notice');
 await completeClick('Open current note',s=>s.sourceChanged);
 await wait(()=>vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.toString()===file.toString()
  ||vscode.window.activeTextEditor?.document.uri.toString()===file.toString(),'return to the edited note');
 assert.equal(await fs.readFile(file.fsPath,'utf8'),baseline);
 await show();
 await open(items=>items.find(row=>row.materialRevision===config.corrected));
 checkNone(afterRestart);

 await action('check-admissions',{count:3});
 await completeClick('Admit selected grounds',s=>s.pendingSaved);
 assert.equal(count('route_run'),1);
 assert.equal(state().proposalRevision,config.corrected);
 assert.deepEqual([...state().request.context.admissions].sort(),[config.withdraw,'hamiltonian-order','rank-rule'].sort());
 report.first=await search();
 assert.equal(report.first.routes.length,1);
 assert.deepEqual([...report.first.routes[0].admission_ids].sort(),[config.withdraw,'hamiltonian-order','rank-rule'].sort());

 withdraw(config.withdraw);
 await completeClick('Withdraw a ground…',s=>s.revision!==report.first.revision&&!!s.result);
 report.second={revision:state().revision,routes:state().result.routes};
 assert.equal(report.second.routes.length,0);
 assert.notEqual(report.second.revision,report.first.revision);
 const preOpen=report.requests.length;
 await completeClick('Open earlier context',s=>s.revision===report.first.revision);
 assert.deepEqual(state().result.routes,report.first.routes);
 await show();await open(items=>items.find(row=>row.revision===report.second.revision));
 assert.deepEqual(state().result.routes,report.second.routes);assert.equal(state().proposalRevision,config.corrected);
 await show();await open(items=>items.find(row=>row.revision===config.original));
 assert.equal(state().result.routes.length,1);assert.equal(state().request.goal[1].id,'C');
 checkNone(preOpen);
 assert.equal(await fs.readFile(file.fsPath,'utf8'),baseline);
 assert.deepEqual(report.errors,[]);
 report.checks.push('changed note is identified beside captured text; native Return opens it; checked routes reopen offline: corrected with construction 1, without construction 0, earlier faulty admitted context 1');
 report.complete=true;
 await guard.clearOwnedState(context);
 await save();await fs.writeFile(path.join(root,'ready'),'complete');
}

module.exports={activate:context=>{void run(context).catch(console.error);}};
module.exports=require('./fixtureGuard').protect(module.exports,{vscode,filename:__filename});
