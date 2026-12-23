'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {digest,matchesTextPosition,sourceSnapshot}=require('./navigation'),{outlineHtml}=require('./outlineHtml');
const locations=require('./workspacePaths');
const materialTools=require('./groundsMaterial');
const {hostStoragePath}=require('./hostStorage');
const {predictWithdrawal,formatRouteList,formatWithdrawalPreview,compareWithdrawal}=require('./justificationComparison');
const HEX=/^[a-f0-9]{64}$/;

function savedPreparations(rows, selected, origin, root) {
 const choices=rows.map(row=>{
  const location=locations.decode(row.origin,root);
  const inNote=!!origin && location?.uri===origin.uri;
  const exact=inNote && !!selected && location.revision===selected.origin.revision &&
   location.start===selected.origin.start && location.end===selected.origin.end;
  const action=row.written?'Resume inference: ':row.proposed?'Review proposal: ':'Selected sources: ';
  return {label:action+row.title,materialRevision:row.material_revision,
   description:exact?'This exact passage':inNote?'From this note':'Saved source capture',
   detail:row.accepted?'Review the inference or make a further correction':undefined,
   relevance:exact?2:inNote?1:0};
 });
 return choices.sort((a,b)=>b.relevance-a.relevance);
}

function goalLabel(request){const goal=request.goal;return goal?.[0]==='atom'?request.claims.find(c=>c.id===goal[1].id)?.display_name||'Selected claim':'Selected claim';}
function registerJustification({vscode,context,register,bridge,rawBridge,projectRoot,reading,show,artifactClients,recorder,selectPassages}){
 let current,opening=0,frozen=false;const views=new Set();
 const cache=()=>{
  const home=hostStoragePath(vscode,context.globalStorageUri);
  if(!home)throw Error('Use a host-local MRW extension installation.');
  return path.join(home,'justification-checkers');
 };
 const project=async()=>{
  const home=hostStoragePath(vscode,context.storageUri);
  if(!home)throw Error('Open a saved workspace to retain justification results.');
  const root=await projectRoot();return {root,store:path.join(home,'justification-'+digest(root))};
 };
 const call=(c,method,fields={},options)=>bridge({method:'route_'+method,store:c.store,project_root:c.root,...fields},options);
 const reportError=e=>void vscode.window.showErrorMessage('MRW: '+e.message);
 const requestOf=c=>c.value?.effective||c.request;
 async function originState(origin){
  if(!origin || !reading.checkFile)return {};
  try{
   const uri=vscode.Uri.parse(origin.uri);
   await reading.checkFile(uri);
   const open=vscode.workspace.textDocuments?.find(doc=>!doc.isClosed&&doc.uri.toString()===origin.uri);
   const text=open?open.getText():(await sourceSnapshot(uri.fsPath)).text;
   if(matchesTextPosition(text,origin))return {};
   return {sourceChanged:true,sourceStatus:'The note has changed since capture. The passage here is from the captured revision.'};
  }catch{return {sourceStatus:'The originating note is unavailable. The captured passage is available here.'};}
 }
 async function returnToOrigin(c){
  if(!c.origin)throw Error('This view has no originating document.');
  c.originState=await originState(c.origin);
  await reading.returnToStudy(c.origin,c.originState.sourceChanged===true);
 }
 function send(c){if(c.disposed)return;void c.panel.webview.postMessage({type:'grounds',generation:++c.generation,
  material:c.material||null,materialRevision:c.materialRevision||null,request:requestOf(c),result:c.value?.record.response||null,revision:c.value?.revision||null,
  verification:c.value?.record.verification||null,comparison:c.comparison||null,origin:!!c.origin,busy:c.busy,busyLabel:c.busyLabel||'',error:c.error||'',
  sourceStatus:c.originState?.sourceStatus||'',sourceChanged:c.originState?.sourceChanged===true,
  proposalRevision:c.proposalRevision||c.value?.material||null,pending:!!c.request,pendingSaved:!!c.intent,title:c.material?(c.material.review?.claims.find(v=>v.id===c.material.review.goal)?.title||c.material.sources[0].title):goalLabel(requestOf(c))});}
 async function resolveComparison(scope,value,cachedParent=null){
  const w=value?.record?.request?.withdrawal;
  if(!w)return null;
  const pred=w.predecessor;
  if(typeof pred!=='string'||!HEX.test(pred))throw Error('Invalid predecessor revision digest.');
  const parent=(cachedParent&&cachedParent.revision===pred)?cachedParent:await call(scope,'read',{revision:pred});
  if(!parent||parent.revision!==pred)throw Error('Predecessor revision mismatch.');
  return compareWithdrawal(parent.revision,parent.record,value.revision,value.record);
 }
 async function progress(title,action){
  const controller=new AbortController();
  return vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title,cancellable:true},async(_p,token)=>{
   const subscription=token.onCancellationRequested(()=>controller.abort());
   try{return await action({signal:controller.signal,timeout:240000});}finally{subscription.dispose();}
  });
 }
 async function setup(){return progress('MRW: building the local justification checker (no downloads)',options=>
  rawBridge({method:'route_setup',assets:path.join(context.extensionPath,'media/route-engine'),cache:cache()},options));}
 async function run(c,cachedParent=null){
  if(!c.request)throw Error('Choose an explicit context before searching.');
  const request=c.request;
  const checkerCache=cache();
  const notes=vscode.workspace.getConfiguration?.('mrw').get('notesFolder','')||'';
  c.busyLabel='Saving the exact context before checking… Keep this view open until confirmed.';
  send(c);
  const staged=await call(c,'stage',{request,origin:locations.encode(c.origin||null,c.root,notes)});
  c.intent=staged.intent;c.origin=locations.decode(staged.origin,c.root);
  c.busyLabel='Working… The exact unfinished context is saved.';
  send(c);
  const result=await progress('MRW: checking routes under the displayed admissions',options=>call(c,'run',{request,cache:checkerCache},options));
  if(!c.disposed){
   c.value=result;c.comparison=null;c.request=null;c.panel.title='Grounds: '+goalLabel(result.effective);
   const comparison=await resolveComparison(c,result,cachedParent);
   if(!c.disposed){c.comparison=comparison;c.error='';}
  }
 }
 function initialBusyLabel(c,value){
  if(value?.type==='withdraw')return 'Choose a ground to withdraw…';
  if(value?.type==='search')return c.intent?'Working… The exact unfinished context is saved.':'Saving the exact context before checking… Keep this view open until confirmed.';
  if(value?.type==='copy_material')return 'Copying passages…';
  if(c.material)return 'Saving…';
  return 'Working…';
 }
 async function message(c,value){
  if(value?.type==='ready'){send(c);return;}
  if(c.disposed||value?.generation!==c.generation)return;
  if(c.busy||frozen)return;
  c.busy=true;c.busyLabel=initialBusyLabel(c,value);c.error='';send(c);
  try{
   if(c.material){
    const revision=c.materialRevision;
    if(value.type==='return'){await returnToOrigin(c);return;}
    if(value.type==='copy_material'){
     const schema=JSON.parse(await fs.readFile(path.join(context.extensionPath,'media/grounds-proposal.schema.json'),'utf8'));
     await vscode.env.clipboard.writeText(materialTools.handoff(c.material,schema));
     void vscode.window.setStatusBarMessage?.('MRW: exact selected passages and proposal schema copied for Codex.',5000);return;
    }
    let saved;
    if(value.type==='import_material'){
     const proposal=materialTools.parseClipboard(await vscode.env.clipboard.readText());
     saved=await call(c,'material_import',{revision,proposal});
    }else if(value.type==='write_material'){
     saved=await call(c,'material_write',{revision,reader:value.reader,review:value.review});
    }else if(value.type==='edit_material'){
     const claim=c.material.review?.claims.find(v=>v.id===value.claim);
     if(!claim||!['title','text'].includes(value.field))throw Error('Choose a proposed claim summary.');
     const text=await vscode.window.showInputBox({title:value.field==='title'?'Edit claim title':'Edit claim summary',value:claim[value.field],ignoreFocusOut:true});
     if(text===undefined)return;
     saved=await call(c,'material_edit',{revision,claim:claim.id,field:value.field,value:text});
    }else if(value.type==='accept_material'){
     const accepted=await call(c,'material_accept',{revision,selected:value.selected});
     c.proposalRevision=accepted.material;c.material=null;c.materialRevision=null;c.comparison=null;c.request=accepted.request;c.intent=accepted.intent;
     c.origin=locations.decode(accepted.origin,c.root);c.panel.title='Grounds: '+goalLabel(c.request);return;
    }else return;
    if(saved){c.material=saved.material;c.materialRevision=saved.material_revision;}return;
   }
   if(value.type==='search')await run(c);
   else if(value.type==='open_material'){
    const revision=c.proposalRevision||c.value?.material;
    if(!revision)throw Error('This context has no saved inference.');
    const saved=await call(c,'material_read',{revision});
    if(!c.disposed)await display({root:c.root,store:c.store},null,null,
     locations.decode(saved.material.origin,c.root),null,saved);
   }else if(value.type==='proposal_record'){
    const revision=c.proposalRevision||c.value?.material;if(!revision)throw Error('No supplied proposal is attached.');
    const saved=await call(c,'material_read',{revision});await show(JSON.stringify(saved.material,null,2)+'\n','Supplied-and-reviewed-proposal');
   }else if(value.type==='build')await setup();
   else if(value.type==='return')await returnToOrigin(c);
   else if(value.type==='record'){
    if(!c.value)throw Error('Search has not produced a retained result.');
    await show(JSON.stringify(c.value.record,null,2)+'\n','Retained-justification');
   }else if(value.type==='predecessor'){
    const ref=c.value?.record.request.withdrawal?.predecessor;
    if(!ref||!HEX.test(ref))throw Error('This is the initial context.');
    const prior=await call(c,'read',{revision:ref});
    const comparison=await resolveComparison(c,prior);
    if(!c.disposed){c.value=prior;c.comparison=comparison;c.request=null;c.panel.title='Grounds: '+goalLabel(prior.effective);}
   }else if(value.type==='withdraw'){
    if(!c.value||c.request)throw Error('Finish or cancel the pending successor first.');
    const observed=c.value,request=observed.effective,active=new Set(request.context.admissions);
    const routes=observed.record.response.routes;
    const choice=await vscode.window.showQuickPick(request.admissions.filter(a=>active.has(a.id)).map(a=>{
      const prediction=predictWithdrawal(routes,[a.id]);
      const summary='Prediction from recorded dependencies · Uses ground: '+formatRouteList(prediction.using_withdrawn)+' · Predicted survivors: '+formatRouteList(prediction.predicted_survivors);
      return {
       label:a.id.replaceAll('-',' '),
       description:a.scope,
       detail:a.rationale?summary+' — '+a.rationale:summary,
       admission:a.id,
       prediction,
      };
     }),
      {title:'Withdraw one ground from this context',placeHolder:'Earlier contexts and source notes will be preserved',matchOnDescription:true});
    if(!choice||c.value!==observed||c.disposed)return;
    const confirm=await vscode.window.showWarningMessage(
     formatWithdrawalPreview(choice.label,choice.prediction),
     {modal:true},'Search successor');
    if(confirm!=='Search successor'||c.value!==observed||c.disposed)return;
    c.busyLabel='Preparing successor context…';send(c);
    const prepared=await call(c,'successor',{revision:observed.revision,removed:[choice.admission],request_id:crypto.randomUUID()});
    if(c.value!==observed||c.disposed)return;
    c.request=prepared.request;c.value=null;c.comparison=null;c.intent=null;send(c);
    await run(c,observed);
   }else if(value.type==='cancel_successor'){
    const ref=c.request?.withdrawal?.predecessor;
    if(!ref||!HEX.test(ref))throw Error('No successor is pending.');
    const prior=await call(c,'read',{revision:ref});
    const comparison=await resolveComparison(c,prior);
    if(!c.disposed){c.value=prior;c.comparison=comparison;c.request=null;c.intent=null;c.panel.title='Grounds: '+goalLabel(prior.effective);}
   }
  }catch(e){c.error=e.message;reportError(e);}
  finally{c.busy=false;c.busyLabel='';if(c.disposed)views.delete(c);send(c);}
 }
 async function display(scope,request,result,origin,intent=null,prepared=null,proposalRevision=null,comparison=null){
  const generation=opening;
  const state=await originState(origin);
  if(generation!==opening||frozen)return;
  const panel=vscode.window.createWebviewPanel('mrw.justification','Grounds: '+(prepared?prepared.material.sources[0].title:goalLabel(result?.effective||request)),vscode.ViewColumn.Active||vscode.ViewColumn.One,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
  const c={...scope,panel,request,value:result,comparison:comparison||null,origin,originState:state,intent,busy:false,busyLabel:'',generation:0,disposed:false,material:prepared?.material,materialRevision:prepared?.material_revision,proposalRevision};current=c;views.add(c);
  const disposables=[
   panel.webview.onDidReceiveMessage(value=>{const action=()=>message(c,value);const known=['search','build','return','record','predecessor','withdraw','cancel_successor','copy_material','import_material','edit_material','write_material','accept_material','open_material','proposal_record'];void (recorder?.operations&&known.includes(value?.type)?recorder.operations.run('justification.'+value.type,action):action());}),
   panel.onDidChangeViewState(event=>{if(event.webviewPanel.visible)send(c);}),
  ];
  disposables.push(panel.onDidDispose(()=>{c.disposed=true;if(!c.busy)views.delete(c);if(current===c)current=undefined;for(const d of disposables.splice(0))d?.dispose?.();}));
  try{
   const support=[];
   for(const name of ['media/markdown-it/markdown-it.js','media/katex/katex.min.js','media/katex/auto-render.min.js','src/mathNegation.js','src/annotationView.js'])support.push(await fs.readFile(path.join(context.extensionPath,name),'utf8'));
   if(c.disposed)return;
   const formStyle='input[type=checkbox]{width:auto;margin-inline-end:.5em}form fieldset{min-inline-size:0}';
   panel.webview.html=outlineHtml(await fs.readFile(path.join(context.extensionPath,'src/justificationView.js'),'utf8'),support,formStyle,{kind:'justification'});
  }catch(error){panel.dispose?.();throw error;}
  send(c);return c;
 }
 context.subscriptions.push({dispose(){for(const c of [...views])c.panel.dispose?.();views.clear();}});
 register('mrw.openJustification',async()=>{
  if([...views].some(c=>c.busy)||frozen)throw Error('Wait for the current justification action to finish.');
  const generation=++opening,editor=vscode.window.activeTextEditor,selected=materialTools.capture(editor);
  const origin=editor?.document.uri.scheme==='file'&&editor.document.languageId==='markdown'?{uri:editor.document.uri.toString(),revision:digest(editor.document.getText()),start:editor.document.offsetAt(editor.selection.start),end:editor.document.offsetAt(editor.selection.end)}:reading.currentLocation();
  const scope=await project();
  // These calls share the artifact coordinator's nonblocking process lock.
  const listed=await call(scope,'list'),unfinished=await call(scope,'pending'),materials=await call(scope,'material_list');
  const preparations=savedPreparations(materials.materials,selected,origin,scope.root);
  const choice=await vscode.window.showQuickPick([
    ...preparations.filter(row=>row.relevance),
    ...(selected?[{label:'Use selected Markdown text',kind:'selection',description:'Capture the selection as it is in the editor'}]:[]),
    ...(selected&&selectPassages?[{label:'Use selection with saved passages…',kind:'selection-with-passages',description:'Capture the selection alongside passages you choose'}]:[]),
    ...(selectPassages?[{label:'Choose saved passages…',kind:'passages',description:'Use explicitly selected retained passages'}]:[]),
    ...preparations.filter(row=>!row.relevance),
    ...unfinished.pending.map(r=>({label:'Unfinished: '+r.goal,description:'Saved context · search requires an explicit action',intent:r.intent,requestId:r.request_id})),
    ...listed.records.slice().reverse().map(r=>({label:r.goal,description:r.checked+' · '+r.routes+' route(s)',detail:r.predecessor?'Successor context':'Initial context',revision:r.revision})),
    {label:'Explore Euclid’s lemma',kind:'example',description:'Two supplied arguments; arithmetic checking remains separate'},
    {label:'Open an explicit context file…',kind:'file',description:'Reviewed source snapshots and scoped admissions; no registration form'}],
    {title:'Justification',placeHolder:'Open saved grounds or inspect the Euclid example',matchOnDescription:true});
  if(!choice||generation!==opening)return;
  if(choice.materialRevision){
   const saved=await call(scope,'material_read',{revision:choice.materialRevision});
   if(generation===opening)return display(scope,null,null,locations.decode(saved.material.origin,scope.root),null,saved);return;
  }
  if(['selection','selection-with-passages','passages'].includes(choice.kind)){
   const fromEditor=choice.kind!=='passages';
   if(fromEditor&&!selected)return;
   const selectedPassages=choice.kind==='selection'?[]:await selectPassages(scope.root);
   if(!selectedPassages||generation!==opening)return;
   if(choice.kind!=='selection'&&!selectedPassages.length)return;
   const start=fromEditor?[selected.source]:[];
   const sources=[...start,...materialTools.passages(selectedPassages,start.length)];
   const notes=vscode.workspace.getConfiguration?.('mrw').get('notesFolder','')||'';
   const saved=await call(scope,'material_create',{sources,origin:locations.encode(fromEditor?selected.origin:origin,scope.root,notes)});
   if(generation===opening)return display(scope,null,null,locations.decode(saved.material.origin,scope.root),null,saved);return;
  }
  if(choice.intent){
   const saved=await call(scope,'resume',{intent:choice.intent});if(generation!==opening)return;
   const comparison=saved.result?await resolveComparison(scope,saved.result):null;if(generation!==opening)return;
   const destination=locations.decode(saved.origin,scope.root);
   return display(scope,saved.request||null,saved.result||null,destination,saved.intent||null,null,saved.material||null,comparison);
  }
  if(choice.revision){
   const result=await call(scope,'read',{revision:choice.revision});if(generation!==opening)return;
   const comparison=await resolveComparison(scope,result);if(generation!==opening)return;
   return display(scope,null,result,Object.hasOwn(result,'origin')?locations.decode(result.origin,scope.root):origin,null,null,null,comparison);
  }
  let prepared;
  if(choice.kind==='example')prepared=await bridge({method:'route_example',path:path.join(context.extensionPath,'media/euclid-grounds.md')});
  else{
    const picked=await vscode.window.showOpenDialog({title:'Open an explicit justification context',canSelectMany:false,filters:{'MRW route context':['json']}});
    if(!picked?.length||generation!==opening)return;
    if(picked[0].scheme!=='file')throw Error('Choose a local context file.');
    const open=vscode.workspace.textDocuments?.find(d=>d.uri.toString()===picked[0].toString());
    if(open?.isDirty)throw Error('Save the context file before using it; its unsaved text has been left intact.');
    const stat=await fs.stat(picked[0].fsPath);if(stat.size>1024*1024)throw Error('The context exceeds 1 MiB.');
    const revision=digest(await fs.readFile(picked[0].fsPath));
    prepared=await bridge({method:'route_prepare',path:picked[0].fsPath,revision});
  }
  if(generation===opening)return display(scope,prepared.request,null,origin);
 });
 register('mrw.setupJustificationChecker',setup);
 artifactClients.push({async freeze(){if([...views].some(c=>c.busy))throw Error('Finish or cancel the justification action before moving saved work.');frozen=true;},async cancelFreeze(){frozen=false;},async release(){frozen=false;}});
 return {get current(){return current;},message};
}
module.exports={registerJustification,goalLabel};
