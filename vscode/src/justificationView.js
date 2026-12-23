'use strict';
(() => {
 const api=acquireVsCodeApi(),root=document.getElementById('reader');let current,source,selectionKey,draft,capture;const selected=new Set();
 function el(tag,label,parent=root){const n=document.createElement(tag);if(label!==undefined)n.textContent=label;parent.append(n);return n;}
 function button(label,type,parent=root,fields={}){const n=el('button',label,parent);n.disabled=current.busy;n.addEventListener('click',()=>api.postMessage({type,generation:current.generation,...fields}));return n;}
 function localButton(label,parent,action){
  const n=el('button',label,parent);n.type='button';n.disabled=current.busy;n.addEventListener('click',action);return n;
 }
 function showCapture(parent,s){
  el('h3',s.title,parent);
  window.MRWAnnotations.render(parent,s.text,{inlineDollars:true,exact:false});
  const exact=el('details',undefined,parent);el('summary','Exact source and reference',exact);
  el('p',s.reference,exact);el('p','Reported source revision: '+s.source_revision,exact);
  el('p','Retained passage SHA-256: '+s.sha256,exact);el('pre',s.text,exact);
 }
 function choose(label,parent,options,value,onChange){
  const field=el('label',label,parent),input=el('select',undefined,field);
  for(const option of options) el('option',option.title,input).value=option.id;
  input.value=value;
  input.disabled=current.busy;
  input.addEventListener('change',()=>onChange(input.value));
  return input;
 }
 function captures(material){
  const box=el('section');box.className='region';
  el('h2','Captured passages',box);
  if(current.sourceStatus) el('p',current.sourceStatus,box).className='warning';
  const sources=material.sources,s=sources.find(row=>row.id===capture)||sources[0];
  if(sources.length>1) choose('Passage',box,sources,s.id,id=>{capture=id;render();});
  showCapture(box,s);
 }
 function freshId(rows,kind){
  let n=rows.length+1;
  while(rows.some(row=>row.id===kind+'-'+n)) n++;
  return kind+'-'+n;
 }
 function addClaim(title){
  const claims=draft.review.claims;
  const claim={id:freshId(claims,'claim'),title,text:'',sources:[]};
  claims.push(claim);draft.created.add(claim.id);return claim.id;
 }
 function discardBlankClaim(id){
  const review=draft.review,claim=review.claims.find(row=>row.id===id);
  if(draft.created.has(id)&&!claim.text.trim()&&review.goal!==id&&
     !review.grounds.some(g=>g.conclusion===id||g.premises.includes(id))) {
   review.claims=review.claims.filter(row=>row.id!==id);
   draft.created.delete(id);
  }
 }
 function startWriting(groundId){
  const material=current.material,prior=material.review;
  const review=prior?structuredClone({claims:prior.claims,grounds:prior.grounds,goal:prior.goal}):{claims:[],grounds:[],goal:''};
  const carriedSupport=new Map([...review.claims,...review.grounds].map(record=>[record,new Set(record.sources)]));
  draft={review,groundId,carriedSupport,created:new Set(),reader:material.reader?.name||'local-reader',correcting:Boolean(groundId)};
  if(!groundId){
   const conclusion=review.goal||addClaim('Conclusion'),id=freshId(review.grounds,'ground');
   review.grounds.push({id,reason:id,premises:[],conclusion,sources:[],scope:'',rationale:''});
   draft.groundId=id;
   if(!review.goal) review.goal=conclusion;
  }
  render();
 }
 function proseField(parent,label,value,set,{lines=1,limit,required=true}={}){
  const row=el('label',label,parent),input=el(lines===1?'input':'textarea',undefined,row);
  if(lines===1) input.type='text';
  else input.rows=lines;
  input.value=value;input.maxLength=limit;input.required=required;input.disabled=current.busy;
  input.addEventListener('input',()=>set(input.value));
  return input;
 }
 function reconsiderSupport(record){
  // Unchanged evidence remains attached until the reader changes the claim or rule.
  // An explicit checkbox choice during this edit belongs to the reader.
  const earlier=draft.carriedSupport.get(record);
  if(!earlier?.size) return;
  record.sources=record.sources.filter(id=>!earlier.has(id));
  draft.carriedSupport.delete(record);
  for(const [id,box] of draft.evidenceInputs.get(record)||[]) box.checked=record.sources.includes(id);
 }
 function supportingPassages(parent,record){
  const field=el('details',undefined,parent),boxes=new Map();el('summary','Supporting passages (optional)',field);
  draft.evidenceInputs.set(record,boxes);
  field.open=record.sources.length>0;
  for(const s of current.material.sources){
   const label=el('label',undefined,field),box=el('input',undefined,label);
   box.type='checkbox';box.checked=record.sources.includes(s.id);box.disabled=current.busy;
   boxes.set(s.id,box);
   box.addEventListener('change',()=>{
    draft.carriedSupport.get(record)?.delete(s.id);
    record.sources=box.checked?[...record.sources,s.id]:record.sources.filter(id=>id!==s.id);
   });
   el('span',s.title,label);
  }
 }
 function editClaim(parent,claim,kind){
  proseField(parent,kind+' name',claim.title,value=>{claim.title=value;},{limit:240});
  proseField(parent,kind+' text',claim.text,value=>{
   if(value===claim.text) return;
   claim.text=value;
   reconsiderSupport(claim);
   for(const ground of draft.review.grounds) {
    if(ground.conclusion===claim.id||ground.premises.includes(claim.id)) reconsiderSupport(ground);
   }
  },{lines:3,limit:8192});
  supportingPassages(parent,claim);
 }
 function inferenceEditor(){
  draft.evidenceInputs=new Map();
  const review=draft.review,ground=review.grounds.find(row=>row.id===draft.groundId);
  const claim=id=>review.claims.find(row=>row.id===id);
  const form=el('form');form.className='region';
  el('h2',draft.correcting?'Correct inference':'Write an inference',form);
  const conclusion=el('fieldset',undefined,form);el('legend','Conclusion',conclusion);
  choose('Use claim',conclusion,review.claims,ground.conclusion,id=>{
   const old=ground.conclusion;
   ground.conclusion=id;
   if(old!==id) reconsiderSupport(ground);
   if(review.goal===old&&draft.created.has(old)&&!claim(old).text.trim()) review.goal=id;
   discardBlankClaim(old);render();
  });
  localButton('Write another conclusion',conclusion,()=>{
   const old=ground.conclusion;
   ground.conclusion=addClaim('Conclusion '+(review.claims.length+1));
   reconsiderSupport(ground);
   if(review.goal===old&&draft.created.has(old)&&!claim(old).text.trim()) review.goal=ground.conclusion;
   discardBlankClaim(old);render();
  }).disabled=current.busy||review.claims.length>=32;
  editClaim(conclusion,claim(ground.conclusion),'Conclusion');

  const premises=el('fieldset',undefined,form);el('legend','Premises',premises);
  ground.premises.forEach((id,index)=>{
   const row=el('section',undefined,premises);
   el('h3','Premise '+(index+1),row);
   if(id===ground.conclusion) el('p',claim(id).title,row);
   else editClaim(row,claim(id),'Premise');
   localButton('Remove premise',row,()=>{
    ground.premises=ground.premises.filter(item=>item!==id);
    reconsiderSupport(ground);
    if(review.goal===id&&draft.created.has(id)&&!claim(id).text.trim()) review.goal=ground.conclusion;
    discardBlankClaim(id);render();
   });
  });
  const choices=review.claims.filter(row=>!ground.premises.includes(row.id));
  if(choices.length&&ground.premises.length<8) {
   choose('Add an earlier claim as a premise',premises,[{id:'',title:'Choose a claim…'},...choices],'',id=>{
    if(!id) return;
    ground.premises.push(id);reconsiderSupport(ground);render();
   });
  }
  localButton('Add premise',premises,()=>{
   ground.premises.push(addClaim('Premise '+(ground.premises.length+1)));reconsiderSupport(ground);render();
  }).disabled=current.busy||review.claims.length>=32||ground.premises.length>=8;

  proseField(form,'Reason name',ground.reason,value=>{ground.reason=value;},{limit:80});
  for(const [field,label,lines] of [['rationale','Why the inference holds',3],['scope','Where it applies',2]]){
   proseField(form,label,ground[field],value=>{
    if(ground[field]!==value) reconsiderSupport(ground);
    ground[field]=value;
   },{lines,limit:2048});
  }
  supportingPassages(form,ground);
  choose('Goal',form,review.claims,review.goal,id=>{review.goal=id;});
  proseField(form,'Reader',draft.reader,value=>{draft.reader=value;},{limit:240});
  const save=el('button','Save inference',form);save.type='submit';save.disabled=current.busy;
  localButton('Cancel',form,()=>{draft=null;render();});
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(current.busy||save.disabled) return;
   save.disabled=true;
   api.postMessage({type:'write_material',generation:current.generation,reader:draft.reader.trim(),review:draft.review});
  });
 }
 function render(){
  if(!current)return;root.replaceChildren();
  el('h1',current.title);
  const nav=el('nav',undefined);nav.className='toolbar';
  if(current.origin)button(current.sourceChanged?'Open current note':'← Return to document','return',nav);
  if(source){
   const back=el('button',current.material?(current.material.review?'← Back to inference':'← Back to selected passages'):'← Back to routes',nav);back.onclick=()=>{source=null;render();};
   const s=(current.material?.sources||current.request.sources).find(s=>s.id===source);
   if(current.sourceStatus) el('p',current.sourceStatus).className='warning';
   if(s) showCapture(root,s);
   return;
  }
  if(current.material){
   const m=current.material,review=m.review;
   if(draft){
    captures(m);
    inferenceEditor();
    if(current.busy)el('p','Saving inference…').setAttribute('role','status');
    if(current.error)el('p',current.error).className='warning';
    return;
   }
   localButton('Write an inference',nav,()=>startWriting()).disabled=current.busy||(review?.grounds.length||0)>=32;
   button('Copy passages for Codex','copy_material',nav);
   if(!m.reader) button('Import proposal from clipboard','import_material',nav);
   captures(m);
   if(review){
    if(m.reader) el('p','Reader revision by '+m.reader.name+' · '+m.reader.at).className='muted';
    else el('p','Supplied attribution: '+review.attribution).className='muted';
    el('h2','Claims');
    const names=Object.fromEntries(review.claims.map(c=>[c.id,c.title]));
    review.claims.forEach(c=>{
     const row=el('section');row.className='region';el('h3',(c.id===review.goal?'Goal: ':'')+c.title,row);
     window.MRWAnnotations.render(row,c.text,{inlineDollars:true,exact:false});
     if(!m.reader){
      button('Edit summary','edit_material',row,{claim:c.id,field:'text'});
      button('Edit title','edit_material',row,{claim:c.id,field:'title'});
     }
     c.sources.forEach(id=>{const selectedSource=m.sources.find(s=>s.id===id);
      if(selectedSource) localButton(selectedSource.title,row,()=>sourceId(id));});
    });
    el('h2',m.reader?'Reviewed grounds':'Proposed grounds');
    el('p','Select grounds to admit. Then search under those admissions.');
    review.grounds.forEach(g=>{
     const row=el('section');row.className='region';
     const label=el('label',undefined,row),box=el('input',undefined,label);box.type='checkbox';box.checked=selected.has(g.id);box.disabled=current.busy;
     box.addEventListener('change',()=>{if(box.checked)selected.add(g.id);else selected.delete(g.id);});
     el('span',g.reason+' : '+g.premises.reduceRight((tail,id)=>names[id]+' → ('+tail+')',names[g.conclusion]),label);
     el('p',g.rationale,row);el('p','Scope: '+g.scope,row);
     localButton('Correct inference',row,()=>startWriting(g.id));
     g.sources.forEach(id=>{const selectedSource=m.sources.find(s=>s.id===id);
      if(selectedSource) localButton(selectedSource.title,row,()=>sourceId(id));});
    });
    localButton('Admit selected grounds',root,()=>api.postMessage({
     type:'accept_material',generation:current.generation,selected:[...selected],
    }));
    if(m.proposal){
     const original=el('details');el('summary','Supplied proposal before corrections',original);el('pre',m.proposal,original);
    }
   }
   if(current.busy)el('p',current.busyLabel||'Saving…').setAttribute('role','status');
   if(current.error)el('p',current.error).className='warning';
   return;
  }
  el('p',current.revision?'Retained Lean run: checked relative to these admissions. Reopened views perform no new check.':'Review the supplied context before searching. Opening it admits nothing.');
  const goal=current.request.goal,claim=goal[0]==='atom'?current.request.claims.find(c=>c.id===goal[1].id):null;
  if(claim)window.MRWAnnotations.render(root,claim.assertion,{inlineDollars:true,exact:false});
  el('p','This engine checks the stated composition of grounds; it does not check the arithmetic proofs or a paper–Lean correspondence.').className='muted';
  if(current.proposalRevision){
   button('Review inference','open_material');
   button('Inspect inference record','proposal_record');
  }
  if(current.pending){
   el('p',current.pendingSaved?'Unfinished context saved. Reopen it through Justification; search runs only when requested.':current.error?'Saving has not been confirmed. Keep this view open and retry.':'Search saves this context before starting Lean.').className='muted';
   button(current.request.withdrawal?'Search / retry successor':'Search under these admissions','search');
   if(current.request.withdrawal)button('Keep earlier context','cancel_successor');}
  else{
   if(current.request.context.admissions.length)button('Withdraw a ground…','withdraw');
   if(current.request.context.predecessor)button('Open earlier context','predecessor');
   button('Inspect retained JSON','record');
  }
  const sources=Object.fromEntries(current.request.sources.map(s=>[s.id,s]));
  const admissions=Object.fromEntries(current.request.admissions.map(a=>[a.id,a]));
  function showSource(id,parent){const s=sources[id];if(!s)return;const n=el('button',s.title,parent);n.onclick=()=>{source=id;render();};}
  function labelAdmission(id){return id.replaceAll('-',' ');}
  const comparison=!current.pending&&current.result&&current.comparison?current.comparison:null;
  if(comparison){
   const box=el('section');box.className='region';box.setAttribute('aria-label','Comparison with earlier context');
   el('h2','Comparison with earlier context',box);
   el('p','Withdrawn ground: '+comparison.removed.map(labelAdmission).join(', '),box).className='muted';
   if(comparison.status==='discrepancy'&&comparison.discrepancy){
    const d=comparison.discrepancy,alert=el('div',undefined,box);alert.className='warning';alert.setAttribute('role','alert');
    el('p',d.message,alert);
    el('p','First differing position: '+d.first_differing_route+' (index '+d.first_differing_position+').',alert);
    el('p','Earlier revision: '+comparison.predecessor_revision,alert);
    el('p','Current revision: '+comparison.successor_revision,alert);
    el('p','Limits: rounds '+comparison.limits.rounds+', routes '+comparison.limits.routes+', pairs '+comparison.limits.pairs+', nodes '+comparison.limits.nodes+'.',alert);
    el('p','Earlier limits hit: '+(comparison.parent_limits_hit.length?comparison.parent_limits_hit.join(', '):'none')+' · Current limits hit: '+(comparison.child_limits_hit.length?comparison.child_limits_hit.join(', '):'none')+'.',alert);
    const diag=el('details',undefined,box);el('summary','Discrepancy details',diag);
    el('pre',JSON.stringify({kind:d.kind,first_differing_position:d.first_differing_position,first_differing_route:d.first_differing_route,
     expected_earlier_route:d.expected_earlier_route,predecessor_revision:comparison.predecessor_revision,successor_revision:comparison.successor_revision,
     limits:comparison.limits,parent_limits_hit:comparison.parent_limits_hit,child_limits_hit:comparison.child_limits_hit,
     parent_statistics:comparison.parent_statistics,child_statistics:comparison.child_statistics,
     using_withdrawn:comparison.using_withdrawn,predicted_survivors:comparison.predicted_survivors,found_again:comparison.found_again},null,2),diag);
   }else{
    el('h3','Found again',box);
    if(!comparison.found_again.length)el('p','None.',box).className='muted';
    else{
     const list=el('ul',undefined,box);
     comparison.found_again.forEach(entry=>{
      const item=el('li',undefined,list);
      el('p','Earlier Route '+entry.earlier_route+' → Route '+entry.current_route+': '+entry.admission_ids.map(labelAdmission).join(', '),item);
     });
    }
    el('h3','Earlier routes using the withdrawn ground',box);
    if(!comparison.using_withdrawn.length)el('p','None.',box).className='muted';
    else{
     const list=el('ul',undefined,box);
     comparison.using_withdrawn.forEach(entry=>{
      const item=el('li',undefined,list);
      el('p','Earlier Route '+entry.earlier_route+': '+entry.admission_ids.map(labelAdmission).join(', '),item);
      const seenSources=new Set();
      entry.admission_ids.forEach(id=>{
       const a=admissions[id];
       if(a?.basis_refs)a.basis_refs.forEach(ref=>{if(!seenSources.has(ref.id)){seenSources.add(ref.id);showSource(ref.id,item);}});
      });
     });
    }
    el('h3','Newly found in this search',box);
    if(!comparison.newly_found.length)el('p','None.',box).className='muted';
    else{
     const list=el('ul',undefined,box);
     comparison.newly_found.forEach(entry=>{
      const item=el('li',undefined,list);
      el('p','Route '+entry.current_route+': '+entry.admission_ids.map(labelAdmission).join(', '),item);
     });
    }
   }
  }
  if(current.result){
   el('h2','Checked routes');
   if(!current.result.routes.length)el('p','No route found within this search. This is not a disproof or a completeness result.');
   const foundAgainByRoute=comparison&&comparison.status==='ok'?new Map(comparison.found_again.map(e=>[e.current_route,e])):null;
   const newlyFoundByRoute=comparison&&comparison.status==='ok'?new Set(comparison.newly_found.map(e=>e.current_route)):null;
   current.result.routes.forEach((route,index)=>{
    const card=el('section');card.className='region';el('h3','Route '+(index+1),card);
    if(foundAgainByRoute?.has(index+1))el('p','Found again (earlier Route '+foundAgainByRoute.get(index+1).earlier_route+')',card).className='muted';
    else if(newlyFoundByRoute?.has(index+1))el('p','Newly found in this search',card).className='muted';
    route.admission_ids.forEach(id=>{const a=admissions[id];el('p',labelAdmission(id),card);
     if(a?.basis_refs)a.basis_refs.forEach(ref=>showSource(ref.id,card));});
    const detail=el('details',undefined,card);el('summary','Term and admission IDs',detail);el('pre',JSON.stringify({term:route.term,admission_ids:route.admission_ids},null,2),detail);
   });
   const stats=current.result.statistics;
   if(stats.limits_hit.length)el('p','Search limits reached: '+stats.limits_hit.join(', ')+'. Other routes may exist.').className='warning';
  }
  const assumptions=el('details');el('summary','Admissions and their scope',assumptions);
  const active=new Set(current.request.context.admissions);
  current.request.admissions.filter(a=>active.has(a.id)).forEach(a=>{const row=el('section',undefined,assumptions);row.className='region';
   el('h3',a.id.replaceAll('-',' '),row);el('p',a.rationale,row);el('p','Scope: '+a.scope,row);el('p','Supplied by '+a.admitted_by.id+' · '+a.at,row);a.basis_refs.forEach(ref=>showSource(ref.id,row));});
  if(current.pending)assumptions.open=true;
  const setup=el('details');el('summary','Local checker setup',setup);el('p','Build MRW’s checker using an already installed Lean 4.32.2 toolchain on Linux/WSL. No download or build occurs when opening this view.',setup);button('Build local checker','build',setup);
  if(current.busy){
   const statusText=current.busyLabel||(current.pendingSaved?'Working… The exact unfinished context is saved.':'Saving the exact context before checking… Keep this view open until confirmed.');
   el('p',statusText).setAttribute('role','status');
  }
  if(current.error)el('p',current.error).className='warning';
 }
 function sourceId(id){source=id;render();}
 window.addEventListener('message',event=>{if(event.data?.type!=='grounds')return;
  const key=event.data.materialRevision||event.data.revision||event.data.request.id;if(selectionKey!==key){source=null;capture=null;draft=null;selected.clear();selectionKey=key;}
  current=event.data;render();});
 api.postMessage({type:'ready'});
})();
