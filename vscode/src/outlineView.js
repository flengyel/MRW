'use strict';
(() => {
// Prose stays inert. Imported math and explicitly delimited annotation equations
// use bundled, restricted MathML rendering; their exact text stays accessible.
const api = acquireVsCodeApi();
const root = document.getElementById('reader');
const sourceReader = window.MRWSourceReader?.create({root, onBrowser:()=>post({type:'stacks_citation', tag:model?.outline.published?.qualified_tag}), onReturn:()=>post({type:'reading_return'})});
const levels = ['orientation', 'concepts_results', 'governing_idea', 'argument', 'technical_detail'];
let model, selected, reference, filter = '', busy = false, blocked = false, error = '';
let continuations = [], continuationErrors = {}, citationViews = {};
let notes = [], noteTargets = {}, noteError, lastReadingFocus, orgCapture;
let storageFrozen = false;
let returnDestination;
let toolbarObserver;
const helpText = {
  'study-current': 'Start or resume study of the selected retained passage. No questions or model requests are sent automatically.',
  'proof-study': 'Prepare an exact proof-passage handoff for study; this does not check a proof.',
  'add-reader-note': 'Write a note about this passage.',
  'delete-reader-note': 'Choose an annotation stored in MRW and confirm its deletion. Linked vault notes are not deleted.',
  'link-reader-note': 'Paste a note’s Obsidian URL to link it to this passage.',
  'ask-ai-passage': 'Prepare a question about this exact retained passage. Send is a separate action.',
  'ask-ai-pinned': 'Prepare a question about the earlier range pinned by the citation, even if the current passage changed.',
  'proof-visibility': 'Show or hide all published proofs. Each proof also has its own control.',
  source: 'Open the exact retained source as text. This does not open today’s upstream revision.',
  navigate: 'Open this exact source range as text; changed associations keep the earlier cited range.',
  'navigate-context': 'Open the exact retained range for this shared context.',
  'save-note': 'Save this note; newer typing remains unsaved.',
  'save-metadata': 'Save this reader-supplied source description without changing retained source bytes.',
  'save-region': 'Save this passage’s label and reading level without changing its exact range.',
  'save-context': 'Save this context label without changing its quoted range.',
  'remove-context': 'Remove the shared reading association. The retained original remains available.',
  artifact: 'Open a retained supporting file as text; no checker or compiler runs.',
  'open-note': 'Open the explicitly linked Obsidian note; choose a destination when several are linked.',
  'manage-notes': 'Inspect or remove explicit note associations for this source range.',
  select: 'Select this passage for source, statement and evidence actions. This records no mathematical assessment.',
  toggle: 'Save the default expanded or folded state of this exact source passage; annotation drafts are kept.'
};
let deletingDraft;
const drafts = new Map();
const submittedDrafts = new Map();
const cancelledDrafts = new Map();
const attributionEdits = new Map();
let cancelSequence = 0;
const revealed = new Set();
const hiddenDetails = new Set();
let proofsHidden = false, proofPreferenceLoaded = false;
let diagramAppearance = 'theme', diagramPreferenceLoaded = false;
const openDetails = new Map(), saveFeedback = new Map(), feedbackNodes = new Map();
const noteDraft = key => typeof key === 'string' && key.startsWith('note:');
function feedback(key, text, kind) {
  saveFeedback.set(key, { text, kind });
  const node = feedbackNodes.get(key);
  if (node) {
    node.textContent = text;
    node.className = `save-feedback ${kind === 'error' || kind === 'newer' ? 'warning' : kind === 'saved' ? 'save-confirmation' : 'muted'}`;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }
}
function keepOpen(node, key) {
  node.dataset.disclosure = key;
  node.open = openDetails.get(key) || false;
}
const label = value => value.replace(/_/g, ' ');
function el(tag, text, parent = root, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  parent.append(node); return node;
}
function retainedText(parent, text, format, context, kind, id) {
  if (typeof text !== 'string') return;
  let exact = parent;
  if (format && window.MRWPassagePreview) {
    const prose = el('div', undefined, parent, 'retained-prose');
    prose.dataset.format = format;
    prose.innerHTML = window.MRWPassagePreview.preview(text, format, 16 * 1024, context);
    if (context?.followEquation) prose.addEventListener('click', event => {
      const link = event.target.closest('a[data-equation]');
      if (!link) return;
      event.preventDefault();
      if (!busy && !storageFrozen && !deletingDraft) post({ type: 'open_equation', label: link.dataset.equation });
    });
    exact = el('details', undefined, parent, 'source-exact');
    const key = `exact:${kind}:${id}`;
    keepOpen(exact, key);
    el('summary', 'Exact text', exact).dataset.readerFocus = key;
  }
  el('pre', text, exact).dataset[kind] = id;
}
function passageAssistance(parent, scope) {
  const more = el('details', undefined, parent, 'passage-more');
  const key = `passage-more:${scope}`;
  keepOpen(more, key);
  el('summary', 'More…', more).dataset.readerFocus = key;
  return el('div', undefined, more, 'toolbar');
}
function post(value) {
  if (value.type === 'continue_annotation') {
    const key = `note:${value.region || 'overview'}:${value.annotation}`;
    value.unsaved = drafts.has(key);
  }
  if (value.type === 'delete_annotation') {
    const prefix = `note:${value.region || 'overview'}:`;
    deletingDraft = prefix + (value.annotation || '*');
    if (value.annotation) value.unsaved = drafts.has(deletingDraft);
    else value.unsavedAnnotations = [...drafts.keys()].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
  }
  if (value.draft) {
    submittedDrafts.set(value.draft, drafts.get(value.draft));
    if (noteDraft(value.draft)) feedback(value.draft, 'Saving note…', 'pending');
  }
  if (value.type !== 'reading_return') { busy = true; controls(); }
  api.postMessage(value);
}
function controls() {
  for (const button of root.querySelectorAll('button')) button.disabled = storageFrozen || busy || !!deletingDraft || button.dataset.empty === 'true' || ((blocked || model?.lifecycle?.state === 'trash') && button.dataset.write === 'true');
  for (const input of root.querySelectorAll('input,textarea,select')) {
    input.disabled = storageFrozen || (input.dataset.action === 'proof-visibility'
      ? busy || !!deletingDraft : model?.lifecycle?.state === 'trash');
  }
  if (deletingDraft) for (const form of root.querySelectorAll('form')) {
    if (form.dataset.draft === deletingDraft || deletingDraft.endsWith(':*') && form.dataset.draft?.startsWith(deletingDraft.slice(0, -1))) {
      for (const input of form.querySelectorAll('input,textarea,select')) input.disabled = true;
    }
  }
}
function button(parent, title, value, action, write = false) {
  const node = el('button', title, parent); node.type = 'button';
  node.dataset.action = action; node.dataset.write = String(write);
  if (helpText[action]) node.title = helpText[action];
  node.addEventListener('click', () => { const message = typeof value === 'function' ? value() : value; if (message) post(message); });
  return node;
}
function form(parent, key, values) {
  const node = el('form', undefined, parent); node.dataset.draft = key;
  node.addEventListener('submit', event => event.preventDefault());
  const current = drafts.get(key) || values;
  node.addEventListener('input', () => {
    drafts.set(key, Object.fromEntries(new FormData(node)));
    if (noteDraft(key)) feedback(key, 'Unsaved changes.', 'draft');
    api.postMessage({ type: 'dirty', dirty: true });
  });
  node.addEventListener('change', () => {
    drafts.set(key, Object.fromEntries(new FormData(node)));
    if (noteDraft(key)) feedback(key, 'Unsaved changes.', 'draft');
    api.postMessage({ type: 'dirty', dirty: true });
  });
  return { node, current, read: () => Object.fromEntries(new FormData(node)) };
}
function field(f, name, title, options) {
  const container = el('label', title, f.node);
  const node = el(options ? 'select' : name === 'text' ? 'textarea' : 'input', undefined, container);
  node.name = name;
  if (options) for (const option of options) { const o = el('option', label(option), node); o.value = option; }
  node.value = f.current[name] ?? ''; return node;
}
function closeNoteDraft(key) {
  for (const box of root.querySelectorAll('details')) if (box.dataset.disclosure === key) box.open = false;
  drafts.delete(key); submittedDrafts.delete(key); saveFeedback.delete(key); openDetails.delete(key); attributionEdits.delete(key);
  const [, region, note] = key.split(':');
  api.postMessage({ type: 'dirty', dirty: drafts.size > 0 });
  render(note === 'new' && region !== 'overview' ? `add-note:${region}` : key);
}
function noteForm(parent, region, note) {
  if (note && noteError) return;
  const key = `note:${region || 'overview'}:${note?.id || 'new'}`;
  const box = el('details', undefined, parent, 'note-editor'); keepOpen(box, key);
  const summary = el('summary', note ? 'Edit note' : 'Add a note', box);
  summary.dataset.readerFocus = key;
  const defaults = { text: note?.text || '', origin: note?.provenance.origin || 'unknown', author: note?.provenance.author || '' };
  const f = form(box, key, defaults);
  // A refresh can supply newer attribution while preserving a text draft.
  // Only fields deliberately edited in Attribution may override that metadata.
  for (const name of ['origin', 'author']) if (!attributionEdits.get(key)?.has(name)) f.current = { ...f.current, [name]: defaults[name] };
  const purpose = note?.kind || f.current.purpose || 'note';
  const text = el('textarea', undefined, f.node); text.name = 'text'; text.value = f.current.text;
  text.rows = 6; text.setAttribute('aria-label', 'Note');
  summary.addEventListener('click', () => { if (!box.open) Promise.resolve().then(() => text.focus({preventScroll:true})); });
  const actions = el('div', undefined, f.node, 'toolbar');
  const save = button(actions, 'Save', () => {
    const v = f.read();
    if (!v.text.trim()) { feedback(key, 'Write a note before saving.', 'error'); text.focus(); return; }
    text.focus({preventScroll: true});
    return { type: 'edit', draft: key, change: { kind: 'annotation', region,
      id: note?.id || null, purpose, text: v.text, origin: v.origin, author: v.author || null } };
  }, 'save-note', true);
  const cancel = button(actions, 'Cancel', () => {
    if (!drafts.has(key) || !note && !f.read().text.trim()) { closeNoteDraft(key); return; }
    const request = ++cancelSequence;
    cancelledDrafts.set(request, { key, value: drafts.get(key) });
    text.focus({preventScroll: true});
    busy = true; controls(); api.postMessage({ type: 'cancel_note', draft: key, request });
  }, 'cancel-note');
  text.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save.click(); }
    else if (event.key === 'Escape') { event.preventDefault(); cancel.click(); }
  });
  const status = el('p', '', f.node, 'save-feedback');
  status.dataset.saveFeedback = key; status.setAttribute('aria-live', 'polite');
  feedbackNodes.set(key, status);
  const saved = saveFeedback.get(key);
  if (saved) feedback(key, saved.text, saved.kind);
  else status.setAttribute('role', 'status');
  const attribution = el('details', undefined, f.node); keepOpen(attribution, key + ':attribution');
  el('summary', 'Attribution', attribution);
  if (note) el('p', `Recorded ${note.provenance.at} · ${label(note.kind)}`, attribution, 'muted');
  const origin = field({ ...f, node: attribution }, 'origin', 'Origin', ['unknown', 'human_work', 'ai_proposal', 'source_quotation']);
  const author = field({ ...f, node: attribution }, 'author', 'Author');
  for (const [control, event] of [[origin, 'change'], [author, 'input']]) control.addEventListener(event, () => {
    const edited = attributionEdits.get(key) || new Set(); edited.add(control.name); attributionEdits.set(key, edited);
  });
  const help = el('details', undefined, f.node); keepOpen(help, key + ':help'); el('summary', 'Help', help);
  el('p', 'Use Markdown and LaTeX: \\( ... \\) inline; \\[ ... \\] or $$ ... $$ for a displayed equation.', help, 'muted');
  el('p', 'For diagrams, use a fenced tikz or xymatrix block, save the note, then choose Render diagram beside its code.', help, 'muted');
  el('p', 'Saving a note records no proof check or premise admission.', help, 'muted');
  return { box, text };
}
function renderNotes(parent, annotations, scope, title = 'Reader notes') {
  if (!annotations.length) return;
  const notes = el('details', undefined, parent, 'reader-notes');
  notes.dataset.notesFor = scope;
  keepOpen(notes, `reader-notes:${scope}`);
  el('summary', `${title} (${annotations.length})`, notes);
  for (const note of annotations) {
    el('h3', label(note.kind), notes);
    const attribution = el('details', undefined, notes); el('summary', 'Attribution', attribution);
    el('p', `${label(note.provenance.origin)} · author: ${note.provenance.author || 'unknown'} · recorded ${note.provenance.at}`, attribution, 'muted');
    const linked = continuations.filter(c=>c.annotation===note.id);
    const content = notes;
    for (const continuation of linked) {
      const association=continuation.association;
      el('p',(continuation.phase==='pending'?'Association pending: ':continuation.phase==='unlinked'?'Association removed: ':'Linked note: ')+continuation.destination.label+' · '+continuation.destination.file,notes,'muted');
      if (continuationErrors[association || note.id]) el('p',continuationErrors[association || note.id],notes,'warning');
      if (continuation.phase==='complete') button(notes,'Open linked note',{type:'continue_annotation',annotation:note.id,association,region:scope==='overview'?null:scope,action:'open'},'open-continuation');
      button(notes,continuation.phase==='pending'?'Resume pending association…':'Manage note association…',
        {type:'continue_annotation',annotation:note.id,association,region:scope==='overview'?null:scope},'manage-continuation',true);
      if(continuation.original){
        const retained=el('details',undefined,notes);el('summary','Inspect source snapshot at linking',retained);
        el('p',continuation.original.text,retained,'reader-note-text');
        const p=continuation.original.provenance;
        el('p',`${p.origin} · author: ${p.author || 'unknown'} · recorded ${p.at}`,retained,'muted');
      }
    }
    const action = button(notes,'Link another note…',
      {type:'continue_annotation',annotation:note.id,region:scope==='overview'?null:scope,action:'new'},'continue-annotation',true);
    action.title='Link this source annotation to an independently maintained note. Select, paraphrase or combine its material; exact copying is optional.';
    if (window.MRWAnnotations) window.MRWAnnotations.render(content, note.text, {citationView:citationViews[note.id], fragments: note.fragments,
      appearance: diagramAppearance,
      onRender: block => post({ type: 'render_diagram', annotation: note.id, code: block.key, format: block.kind }),
      onAppearance: value => { diagramAppearance = ['paper', 'dark'].includes(value) ? value : 'theme';
        api.postMessage({ type: 'diagram_appearance', value: diagramAppearance }); render(); } });
    else el('p', note.text, content, 'reader-note-text');
    const remove = button(notes, 'Delete note…', { type: 'delete_annotation',
      region: scope === 'overview' ? null : scope, annotation: note.id }, 'delete-note', true);
    remove.dataset.annotation = note.id;
    remove.title = 'Delete this saved annotation after confirmation.';
  }
}
function spanLocation(span) { return `Lines ${span.start_line}:${span.start_col}–${span.end_line}:${span.end_col} (scalar columns)`; }
const sameSpan = (a, b) => a && b && ['source_revision', 'start_line', 'start_col', 'end_line', 'end_col'].every(k => a[k] === b[k]);
function targetNotes(region, pinned) {
  if (pinned) return notes.filter(n => n.reference === reference.uri);
  const current = model.outline.regions.find(r => r.id === region);
  return notes.filter(n => {
    const target = noteTargets[n.reference];
    return target && target.region === region && (!region || sameSpan(target.span, current?.span));
  });
}
function companionActions(parent, region = null, pinned = false) {
  const data = { region, pinned };
  const passage = pinned || region !== null;
  const box = el('section', undefined, parent, 'companion');
  box.dataset.linkScope = pinned ? 'pinned' : passage ? 'passage' : 'outline';
  el('h3', pinned ? 'Earlier linked passage' : passage ? 'This passage' : 'Whole source', box);
  if (pinned) el('p', 'These actions keep the earlier range from the saved link. Passage actions below use the current range.', box, 'muted');
  else el('p', passage ? 'Links here apply to this passage’s current range.' : 'Links here apply to the whole source.', box, 'muted');
  const directions = el('div', undefined, box, 'companion-directions');
  const into = el('div', undefined, directions);
  el('p', 'From your note to MRW', into);
  button(into, passage ? 'Copy link to this passage' : 'Copy link to this source', { type: 'copy_link', ...data }, 'copy-link').title =
    'Copy a link that opens this retained source or passage in MRW.';
  const back = el('div', undefined, directions);
  el('p', 'From MRW to your note', back);
  if (passage && orgCapture) {
    button(back, 'Capture passage in Emacs', { type: 'capture_emacs', ...data }, 'capture-emacs').title =
      'Open an Emacs capture with this exact passage and its MRW link.';
  }
  const linked = targetNotes(region, pinned);
  if (noteError) el('p', 'Linked notes unavailable. Refresh the saved source to retry.', back, 'muted');
  else if (!linked.length) el('p', `No Obsidian note linked to ${pinned ? 'this earlier range' : passage ? 'this passage' : 'this source'} yet. Link a note to add the return destination.`, back, 'muted');
  else el('p', linked.length === 1 ? linked[0].label : `${linked.length} linked notes — choose when opening`, back, linked.length === 1 ? 'linked-note' : 'muted');
  const open = button(back, 'Open linked note in Obsidian', { type: 'open_note', ...data }, 'open-note');
  open.dataset.empty = String(!linked.length || !!noteError);
  button(back, 'Link an Obsidian note…', { type: 'associate_note', ...data }, 'associate-note', true).title =
    'Set the return destination from MRW by pasting an existing note’s Obsidian URL. Copying an MRW link does not set this destination.';
  const manage = button(back, 'Manage linked notes…', { type: 'manage_notes', ...data }, 'manage-notes', true);
  manage.dataset.empty = String(!linked.length || !!noteError);
}
function noteScope(note) {
  const target = noteTargets[note.reference];
  if (!target) return 'Retained target';
  if (!target.region) return 'Whole source';
  const current = model.outline.regions.find(r => r.id === target.region);
  return `${sameSpan(target.span, current?.span) ? 'Current passage range' : 'Earlier passage range'} · ${spanLocation(target.span)}`;
}
function evidence(parent, artifacts) {
  for (const a of artifacts) {
    const box = el('details', undefined, parent, 'evidence'); box.open = a.kind === 'goal_context';
    box.dataset.artifact = a.id;
    el('summary', `${label(a.kind)}: ${a.label}`, box);
    el('p', `Supplied artifact, unchanged; ${a.region ? 'manual association with this passage' : 'whole-source reference; no passage association'}. Not rechecked.`, box, 'muted');
    el('p', `${a.path} · SHA-256 ${a.revision}`, box, 'muted');
    if (a.kind === 'goal_context') {
      el('p', 'Intermediate tactic goal and recorded local context. Context lists available assumptions and definitions; it does not identify necessary or joint premises.', box);
      for (const goal of a.goals || []) el('pre', goal, box).dataset.goal = a.id;
    }
    if (a.error) el('p', a.error, box, 'warning');
    button(box, 'Open retained artifact', { type: 'artifact', artifact: a.id }, 'artifact');
    const key = `evidence:${a.id}`, f = form(box, key, { region: a.region || '', selector: a.selector ?? '' });
    const regions = field(f, 'region', 'Manual passage association', []);
    for (const [value, title] of [['', 'No passage association (retain reference)'],
      ...model.outline.regions.map(r => [r.id, r.title])]) {
      const option = el('option', title, regions); option.value = value;
    }
    regions.value = f.current.region;
    if (a.kind === 'goal_context') {
      const snapshots = field(f, 'selector', 'Supplied tactic snapshot (goal and available local context)', []);
      for (const e of a.entries || []) { const option = el('option', e.label, snapshots); option.value = String(e.index); }
      snapshots.value = String(f.current.selector);
    }
    el('p', 'Saving or removing this manual association changes only the reading view. Original statements, hypotheses and supplied checking evidence stay unchanged; no correspondence or proof edge is verified.', f.node, 'muted');
    button(f.node, 'Save manual association', () => {
      const v = f.read(); return { type: 'edit', draft: key, change: { kind: 'evidence_association', artifact: a.id,
        region: v.region || null, selector: a.kind === 'goal_context' && v.selector !== '' ? Number(v.selector) : null } };
    }, 'save-evidence', true);
    if (a.region) button(f.node, 'Remove passage association', { type: 'edit', draft: key,
      change: { kind: 'remove_evidence_association', artifact: a.id } }, 'remove-evidence', true);
  }
}
function jumpPublished(region) {
  const current = model?.outline.regions.find(r => r.id === region);
  if (!current) return;
  const part = model.outline.published?.parts?.[region];
  if (part && sameSpan(part.span, current.span)) { revealed.add(region); hiddenDetails.delete(region); }
  filter = ''; selected = region; api.postMessage({ type: 'select', region }); render();
  [...root.querySelectorAll('section')].find(n => n.dataset.region === region)?.scrollIntoView({ block: 'start' });
}
function regionView(region, expanded) {
  if (expanded) { hiddenDetails.delete(region); revealed.add(region); }
  else { hiddenDetails.add(region); revealed.delete(region); }
  render();
  [...root.querySelectorAll('section')].find(n => n.dataset.region === region)?.scrollIntoView({ block: 'start' });
}
function regionExpanded(region, part) {
  return !hiddenDetails.has(region.id) && (revealed.has(region.id) ||
    !region.collapsed && !(part?.role === 'proof' && proofsHidden));
}
function proofViews(hidden) {
  proofsHidden = hidden;
  for (const part of Object.values(model.outline.published?.parts || {})) {
    if (part.role !== 'proof' || !model.outline.regions.some(r => r.id === part.region && sameSpan(r.span, part.span))) continue;
    hiddenDetails.delete(part.region);
    if (hidden) revealed.delete(part.region); else revealed.add(part.region);
  }
  api.postMessage({ type: 'proofVisibility', hidden }); render();
}
function proofNavigation(parent, part) {
  if (!part?.tag || !['statement', 'proof'].includes(part.role)) return;
  const role = part.role === 'statement' ? 'proof' : 'statement';
  // These are the importer's explicit published roles within this retained
  // source, not an inferred dependency or a claim that a proof is correct.
  const candidates = Object.values(model.outline.published.parts).filter(p => p.tag === part.tag && p.role === role);
  const targets = candidates.filter(p => model.outline.regions.some(r => r.id === p.region && sameSpan(r.span, p.span)));
  const atlas = model.outline.published.source_id === 'stacks-project' &&
    [undefined, 'tex'].includes(model.outline.published.format);
  if (!targets.length) {
    if (candidates.length) el('p', `The published ${role}'s reading association changed. Its original text remains in the retained source.`, parent, 'warning');
    if (!atlas) return;
  }
  const nav = el('nav', undefined, parent, 'proof-navigation');
  for (const [index, target] of targets.entries()) {
    const text = role === 'proof' ? 'Proof' : 'Statement';
    const link = el('button', text + (targets.length > 1 ? ` ${index + 1}` : '') + (role === 'proof' ? ' ↓' : ' ↑'), nav);
    link.type = 'button'; link.dataset.action = 'published-companion'; link.dataset.region = target.region;
    link.title = `Read the published ${role} in this exact retained source.`;
    link.addEventListener('click', () => jumpPublished(target.region));
  }
  if (atlas) button(nav, 'Generate atlas…', {type: 'generate_atlas', region: part.region}, 'generate-atlas').title =
    'Outline this result using the retained statement, proof and cited passages.';
}
function publishedAction(type, target) {
  if (type === 'stacks_jump') return jumpPublished(target);
  if (type === 'source_link') {
    if(target.startsWith('#')){const name=decodeURIComponent(target.slice(1)),anchor=[...root.querySelectorAll('[data-source-anchor]')].find(n=>n.dataset.sourceAnchor===name);if(anchor){anchor.scrollIntoView({block:'start'});return;}}
    return post({type,url:target});
  }
  post({ type, tag: target });
}
function updateReturnDestination() {
  const control = [...root.querySelectorAll('button')].find(node => node.dataset.action === 'reading-return');
  if (!control) return;
  control.textContent = returnDestination?.label || 'Choose a document…';
  control.title = [returnDestination?.detail || 'Choose Markdown for Contents before returning.', returnDestination?.path].filter(Boolean).join('\n');
  control.setAttribute('aria-description', control.title);
  const context = [...root.querySelectorAll('p')].find(node => node.className === 'return-context');
  if (context) context.textContent = returnDestination?.detail || 'Opened directly.';
}
function renderReadingBar(o) {
  el('h1', o.source.bibliography.title || 'Saved source');
  if (o.source.bibliography.authors) el('p', o.source.bibliography.authors, root, 'muted');
  const readingBar = el('div', undefined, root, 'toolbar reading-bar');
  const published = o.published;
  const collection = published?.source_name;
  const location = published && !published.error ? [collection, published.chapter,
    published.section_number != null ? `Section ${published.section_number}: ${published.title || o.source.bibliography.title || ''}` : published.title,
    published.qualified_tag].filter(Boolean).join(' · ') : o.source.bibliography.locator || o.source.bibliography.title || 'Retained source';
  el('p', location, readingBar, 'source-location');
  const returnControl = button(readingBar, 'Choose a document…', { type: 'reading_return' }, 'reading-return');
  returnControl.dataset.readerFocus = 'reading-return';
  if (o.published && !o.published.error) {
    button(readingBar, 'Open original source ↗',
      { type: 'stacks_citation', tag: o.published.qualified_tag || o.published.tag }, 'original-source').title =
      'Open the current published page in your browser. The retained source revision and annotations stay unchanged.';
  }
  const proofs = o.regions.filter(r => {
    const part = published?.parts?.[r.id];
    return part?.role === 'proof' && sameSpan(r.span, part.span);
  });
  if (proofs.length) {
    const labelNode = el('label', 'Proofs ', readingBar, 'proof-visibility');
    const control = el('select', undefined, labelNode);
    control.dataset.action = control.dataset.readerFocus = 'proof-visibility';
    control.title = helpText['proof-visibility'];
    const shown = proofs.filter(r => regionExpanded(r, published.parts[r.id])).length;
    if (shown && shown < proofs.length) {
      const mixed = el('option', 'Some shown', control);
      mixed.value = 'mixed'; mixed.disabled = true;
    }
    el('option', 'Show all', control).value = 'show';
    el('option', 'Hide all', control).value = 'hide';
    control.value = !shown ? 'hide' : shown === proofs.length ? 'show' : 'mixed';
    control.addEventListener('change', () => proofViews(control.value === 'hide'));
  }
  if (model.lifecycle?.state === 'trash') {
    el('p', 'This saved source is in Trash. Its retained text, notes and links are kept. Restore it before editing.', root, 'warning');
    button(readingBar, 'Restore saved source', { type: 'restore_source' }, 'restore-source');
  }
  el('p', '', root, 'return-context');
  updateReturnDestination();
  if (reference?.status === 'changed or removed') {
    el('p', reference.notice, root, 'warning').dataset.reference = 'true';
    button(passageAssistance(root, 'pinned'), 'Ask OpenAI API about the earlier linked passage…',
      { type: 'ask_ai', pinned: true }, 'ask-ai-pinned');
  }
  if (o.retained_error) el('p', `Retained source unavailable: ${o.retained_error}. No source text was guessed.`, root, 'warning');
  if (error) el('p', error, root, 'warning').dataset.error = 'true';
  if (blocked) el('p', 'Private writes are blocked. Keep unsaved annotation text and reload the host before further writes.', root, 'warning');
  return readingBar;
}

function renderSourceTools(o) {
  const tools = el('details', undefined, root, 'reader-tools');
  keepOpen(tools, 'source-tools');
  el('summary', 'Source details and tools', tools);
  el('p', 'Source argument · reader reconstruction · supplied checking evidence are separate. A faithful outline does not establish correctness.', tools, 'muted');
  if (!o.published) el('p', `${o.source.path} · SHA-256 ${o.source.revision}`, tools, 'muted');
  el('p', `Original source: ${o.source_status}. Selections refer to the retained revision.`, tools,
    ['unchanged', 'retained upstream import'].includes(o.source_status) ? 'muted' : 'warning');
  if (reference) el('p', reference.notice, tools, 'muted');
  const toolbar = el('div', undefined, tools, 'toolbar');
  button(toolbar, 'Open retained source', { type: 'source' }, 'source');
  const refresh = button(toolbar, 'Refresh saved source', { type: 'refresh' }, 'refresh');
  refresh.title = 'Reload saved reader state and annotations from MRW storage.';
  refresh.dataset.readerFocus = 'refresh';
  if (model.lifecycle?.state !== 'trash') {
    button(toolbar, 'Move to Trash…', { type: 'trash_source' }, 'trash-source', true).title =
      'Move this saved copy to Trash. Restore keeps its passages, notes and links.';
  }
  if (o.published?.error) el('p', o.published.error, root, 'warning');
  else if (o.published && window.MRWStacks) window.MRWStacks.header(tools, o.published, publishedAction);
  if (o.published) {
    const links = el('details', undefined, tools); el('summary', 'Source links and Obsidian notes', links); companionActions(links);
  } else companionActions(tools);
  if (reference?.status === 'changed or removed') companionActions(tools, null, true);
  if (noteError) el('p', `Obsidian associations unavailable: ${noteError}. Refresh the reader to retry.`, tools, 'warning');
  if (notes.length) {
    const linked = el('details', undefined, tools); el('summary', 'All linked notes and earlier passage ranges', linked);
    for (const note of notes) {
      const row = el('div', undefined, linked, 'linked-note-row'); el('p', note.label, row, 'linked-note');
      el('p', noteScope(note), row, 'muted');
      button(row, 'Open linked note in Obsidian', { type: 'open_note', note: note.id }, 'open-note');
      button(row, 'Manage linked notes…', { type: 'manage_notes', note: note.id }, 'manage-notes', true);
    }
  }
  el('p', 'Select text in the saved original or retained source, then use MRW: Add Selected Passage, Use Selection as Exact Statement, or Keep Selected Hypothesis / Cited Result. Save annotations explicitly before closing or restarting.', tools, 'muted');
  const metadata = el('details', undefined, tools); el('summary', 'Bibliographic identity and source authorship', metadata);
  const f = form(metadata, 'metadata', { ...o.source.bibliography, authorship: o.source.authorship });
  f.node.className = 'metadata';
  for (const key of ['title', 'authors', 'edition', 'revision', 'locator', 'reference']) field(f, key, `${label(key)} (blank means unknown)`);
  field(f, 'authorship', 'Supplied source authorship', ['unknown', 'human', 'ai_generated', 'ai_assisted']);
  button(f.node, 'Save source description', () => {
    const v = f.read(), bibliography = {};
    for (const key of ['title', 'authors', 'edition', 'revision', 'locator', 'reference']) bibliography[key] = v[key] || null;
    return { type: 'edit', draft: 'metadata', change: { kind: 'metadata', bibliography, authorship: v.authorship } };
  }, 'save-metadata', true);
  el('h2', 'Reader notes', tools);
  for (const n of o.annotations) noteForm(tools, null, n);
  noteForm(tools, null, null);
  return tools;
}

function renderSharedContexts(o, tools, format, context) {
  if (!o.contexts.length) return;
  el('h2', 'Available source context and cited results');
  el('p', 'Reader-selected quotations remain accessible when argument details are hidden. These are available context, not an analysis of required premises.', root, 'muted');
  for (const c of o.contexts) {
    const box = el('details', undefined, root, 'context'); box.open = true;
    box.dataset.contextItem = c.id;
    el('summary', `${label(c.kind)}: ${c.label}`, box); el('p', spanLocation(c.span), box, 'muted');
    retainedText(box, c.text, format, context, 'context', c.id);
    button(box, 'Go to source context', { type: 'navigate_context', context: c.id }, 'navigate-context');
    const contextTools = el('details', undefined, tools); el('summary', `Edit context: ${c.label}`, contextTools);
    const key = `context:${c.id}`, cf = form(contextTools, key, { context_kind: c.kind, label: c.label });
    field(cf, 'context_kind', 'Reading role', ['hypothesis', 'definition', 'local_assumption', 'cited_result', 'source_reference']);
    field(cf, 'label', 'Reader label (quotation above stays source-derived)');
    button(cf.node, 'Save context description', () => ({ type: 'edit', draft: key, change: {
      kind: 'edit_context', context: c.id, context_kind: cf.read().context_kind, label: cf.read().label
    } }), 'save-context', true);
    el('p', 'To replace its quoted range, select original or retained source text and run MRW: Replace Shared Context with Selection…. Removing shared context changes only this reading association; the original statement and hypotheses remain in Open retained source.', contextTools, 'muted');
    button(contextTools, 'Remove shared context', { type: 'edit', draft: key,
      change: { kind: 'remove_context', context: c.id } }, 'remove-context', true);
  }
}

function renderRegionSection(r, o, tools, { sourcePath, format, context, compareInPassage }) {
  const originalPart = o.published?.parts?.[r.id];
  const publishedPart = originalPart && sameSpan(originalPart.span, r.span) ? originalPart : null;
  const expanded = regionExpanded(r, publishedPart);
  const compactProof = publishedPart?.role === 'proof' && !expanded;
  const box = el('section', undefined, root, `region${compactProof ? ' compact-proof' : ''}${selected === r.id ? ' selected' : ''}`); box.dataset.region = r.id;
  const title = compareInPassage ? window.MRWPassagePreview?.texPassageTitle(r.title) ?? r.title : r.title;
  if (!compactProof) el('h2', title, box);
  if (originalPart && !publishedPart) el('p', 'This passage range was edited. The original published reference still pins its retained range; current text is shown below.', box, 'warning');
  if (publishedPart && expanded && window.MRWStacks) {
    window.MRWStacks.part(box, publishedPart, publishedAction, o.published.math_macros);
  }
  if (r.statement && !publishedPart) {
    const statement = el('div', undefined, box, 'statement');
    el('p', r.statement.kind === 'declaration_statement' ? 'Exact declaration statement (reader-labeled source selection)' : 'Exact source statement (reader-selected)', statement);
    retainedText(statement, r.statement_text, format, context, 'statement', r.id);
    button(statement, 'Go to statement', { type: 'navigate', region: r.id, statement: true }, 'navigate-statement');
  } else if (!publishedPart && !compareInPassage) el('p', 'No separate exact statement selected. Reader explanations below do not supply a checked claim.', box, 'muted');
  if (!expanded && !compactProof) el('p', 'Argument detail hidden.', box, 'muted');
  else if (!publishedPart) retainedText(box, r.argument_text, format, context, 'argument', r.id);
  if (!publishedPart || publishedPart.role === 'proof') {
    const proof = publishedPart?.role === 'proof';
    const control = el('button', compactProof ? `▸ ${r.title}` : (expanded ? 'Hide ' : 'Show ') + (proof ? 'proof' : 'details'), box,
      compactProof ? 'proof-disclosure' : undefined);
    control.type = 'button'; control.dataset.action = (expanded ? 'hide-' : 'show-') + (proof ? 'proof' : 'details');
    control.dataset.readerFocus = `disclosure:${r.id}`;
    control.title = `${expanded ? 'Fold' : 'Reveal'} this ${proof ? 'published proof' : 'source passage'} in the reader. Its exact text and annotation drafts are kept.`;
    control.dataset.write = String(!expanded && !publishedPart && r.argument_text === null);
    control.setAttribute('aria-expanded', String(expanded));
    control.addEventListener('click', () => {
      // Manual collapsed regions load exact source through the existing action.
      if (!expanded && !publishedPart && r.argument_text === null) post({ type: 'toggle', region: r.id });
      else regionView(r.id, !expanded);
    });
  }
  if (publishedPart && !compactProof) proofNavigation(box, publishedPart);
  renderNotes(box, r.annotations, r.id);
  const linked = targetNotes(r.id, false);
  if (linked.length && !noteError) {
    const linkedNotes = el('details', undefined, box, 'reader-notes');
    keepOpen(linkedNotes, `linked-reader-notes:${r.id}`);
    el('summary', `Linked reader notes (${linked.length})`, linkedNotes);
    for (const note of linked) {
      el('p', note.label, linkedNotes, 'linked-note');
      button(linkedNotes, 'Open in Obsidian', { type: 'open_note', note: note.id }, 'open-note');
      button(linkedNotes, 'Change or remove link…', { type: 'manage_notes', note: note.id }, 'manage-notes', true).title =
        'Change or remove this passage’s link. The vault note itself is not changed or deleted.';
    }
  }
  // Editing forms live outside the statement/proof reading sequence. Opening
  // an annotation editor must not insert a panel between them.
  const passageTools = el('details', undefined, tools, 'passage-tools'); el('summary', `Notes and tools: ${title}`, passageTools);
  keepOpen(passageTools, `passage:${r.id}`);
  el('p', spanLocation(r.span), passageTools, 'muted');
  const actions = el('div', undefined, passageTools, 'toolbar');
  const choose = button(actions, selected === r.id ? 'Selected for statement / evidence' : 'Select this passage', { type: 'select', region: r.id }, 'select');
  // Selection is local view state, not a publication; it requires no idle reply.
  choose.addEventListener('click', () => { selected = r.id; busy = false; render(); });
  button(actions, r.collapsed ? (expanded ? 'Keep source expanded' : 'Expand exact source') : 'Hide argument detail', () => {
    revealed.delete(r.id); hiddenDetails.delete(r.id); return { type: 'toggle', region: r.id };
  }, 'toggle', true);
  button(actions, o.published ? 'Open exact retained passage' : 'Go to original source', { type: 'navigate', region: r.id }, 'navigate');
  if (!compareInPassage && !/\.lean$/i.test(sourcePath)) button(actions, 'Compare with Lean declaration…',
    { type: 'compare_lean', region: r.id }, 'compare-lean');
  if (o.published) {
    const links = el('details', undefined, passageTools); el('summary', 'Passage links and Obsidian note', links); companionActions(links, r.id);
  } else companionActions(passageTools, r.id);
  evidence(passageTools, o.artifacts.filter(a => a.region === r.id));
  const settings = el('details', undefined, passageTools); el('summary', 'Edit passage title / reading level', settings);
  const key = `region:${r.id}`, rf = form(settings, key, { title: r.title, level: r.level });
  field(rf, 'title', 'Region title'); field(rf, 'level', 'Reading level', levels);
  button(rf.node, 'Save passage description', () => ({ type: 'edit', draft: key, change: { kind: 'region', region: r.id,
    title: rf.read().title, level: rf.read().level, collapsed: r.collapsed } }), 'save-region', true);
  for (const n of r.annotations) noteForm(passageTools, r.id, n);
  const editor = noteForm(passageTools, r.id, null);
  if (!compactProof) {
    const assistance = el('div', undefined, box, 'toolbar passage-actions');
    const add = el('button', 'Add a note', assistance);
    add.type = 'button'; add.dataset.action = 'add-reader-note'; add.title = helpText['add-reader-note'];
    add.dataset.readerFocus = `add-note:${r.id}`; add.dataset.write = 'true';
    add.addEventListener('click', () => {
      for (const disclosure of [tools, passageTools, editor.box]) disclosure.open = true;
      editor.box.scrollIntoView({ block: 'start' }); editor.text.focus({ preventScroll: true });
    });
    if (r.annotations.length) {
      button(assistance, 'Delete reader note…', { type: 'delete_annotation', region: r.id }, 'delete-reader-note', true);
    }
    button(assistance, 'Link Obsidian note…', { type: 'associate_note', region: r.id, pinned: false }, 'link-reader-note', true);
    if (compareInPassage) button(assistance, 'Compare with Lean declaration…',
      { type: 'compare_lean', region: r.id }, 'compare-lean');
    const more = passageAssistance(assistance, r.id);
    button(more, 'Ask OpenAI API about this passage…', { type: 'ask_ai', region: r.id }, 'ask-ai-passage');
    button(more, 'Copy passage for Codex…', { type: 'copy_companion', region: r.id }, 'copy-companion');
  }
}

function wireReaderHelpAndFocus(readingBar, focusKey, caret, destinationFocus) {
  const help = el('p', '', root, 'control-help');
  help.id = 'reader-control-help'; help.hidden = true; help.setAttribute('role', 'status');
  let focusedHelp, hoveredHelp;
  const describe = () => {
    const control = focusedHelp || hoveredHelp;
    help.textContent = control?.title || ''; help.hidden = !control;
  };
  for (const control of root.querySelectorAll('button,select')) {
    if (!control.title) continue;
    control.setAttribute('aria-description', control.title);
    control.setAttribute('aria-describedby', help.id);
    control.addEventListener('focus', () => { focusedHelp = control; describe(); });
    control.addEventListener('blur', () => { if (focusedHelp === control) focusedHelp = undefined; describe(); });
    control.addEventListener('mouseenter', () => { hoveredHelp = control; describe(); });
    control.addEventListener('mouseleave', () => { if (hoveredHelp === control) hoveredHelp = undefined; describe(); });
    control.addEventListener('keydown', event => { if (event.key === 'Escape') help.hidden = true; });
  }
  if (typeof ResizeObserver === 'function') {
    const measureToolbar = () => root.style.setProperty('--reader-toolbar-height', `${readingBar.getBoundingClientRect().height + 12}px`);
    toolbarObserver = new ResizeObserver(measureToolbar); toolbarObserver.observe(readingBar); measureToolbar();
  }
  controls();
  if (focusKey) {
    const control = [...root.querySelectorAll('button,select,summary')].find(node => node.dataset.readerFocus === focusKey);
    if (control && !control.disabled) control.focus({ preventScroll: true });
  } else if (caret && !destinationFocus) {
    const targetForm = [...root.querySelectorAll('form')].find(f => f.dataset.draft === caret.key);
    const targetField = targetForm && [...targetForm.querySelectorAll('input,textarea,select')].find(f => f.name === caret.name);
    if (targetField && !targetField.disabled) {
      targetField.focus({ preventScroll: true });
      if (Number.isInteger(caret.start)) targetField.setSelectionRange?.(caret.start, caret.end);
    }
  }
}

function render(destinationFocus) {
  if (!model) return;
  sourceReader?.update(model.outline.published?.online);
  toolbarObserver?.disconnect();
  const o = model.outline;
  const sourcePath = o.source.path;
  const format = /\.tex$/i.test(sourcePath) ? 'latex' : /\.(?:md|markdown)$/i.test(sourcePath) ? 'markdown' : undefined;
  const context = format === 'latex' && o.tex_preview_source
    ? window.MRWPassagePreview?.texPreviewContext(o.tex_preview_source) : undefined;
  if (context) context.followEquation = !o.published;
  const compareInPassage = format === 'latex' && !o.published;
  const focused = document.activeElement;
  const focusKey = destinationFocus || focused?.dataset?.readerFocus;
  const focusedForm = focused?.name && [...root.querySelectorAll('form')].find(f => f.contains?.(focused));
  const caret = focusedForm ? { key: focusedForm.dataset.draft, name: focused.name, start: focused.selectionStart, end: focused.selectionEnd } : null;
  for (const node of root.querySelectorAll('details')) if (node.dataset.disclosure) openDetails.set(node.dataset.disclosure, !!node.open);
  feedbackNodes.clear(); root.replaceChildren();

  const readingBar = renderReadingBar(o);
  const tools = renderSourceTools(o);
  renderNotes(root, o.annotations, 'overview', 'Source notes');
  renderSharedContexts(o, tools, format, context);

  const importedArtifacts = new Set(o.published?.acquisition_artifacts || []);
  if (importedArtifacts.size) {
    const files = el('details', undefined, tools); el('summary', 'Retained source metadata and license', files);
    for (const a of o.artifacts.filter(a => importedArtifacts.has(a.id))) {
      el('p', a.label, files);
      button(files, 'Open retained file', { type: 'artifact', artifact: a.id }, 'artifact');
    }
  }
  evidence(tools, o.artifacts.filter(a => !a.region && !importedArtifacts.has(a.id)));
  const nav = el('label', 'Reading level (freely navigable)', tools); const select = el('select', undefined, nav);
  for (const key of ['', ...levels]) { const op = el('option', key ? label(key) : 'All levels', select); op.value = key; }
  select.value = filter; select.dataset.readingLevel = 'true'; select.dataset.readerFocus = 'reading-level';
  select.addEventListener('change', () => { filter = select.value; render(); });
  if (!o.regions.length) el('p', 'Select a passage in the source and add a passage. Formal evidence is optional.');
  for (const r of o.regions.filter(r => !filter || r.level === filter)) {
    renderRegionSection(r, o, tools, { sourcePath, format, context, compareInPassage });
  }
  wireReaderHelpAndFocus(readingBar, focusKey, caret, destinationFocus);
}
window.addEventListener('message', event => {
  if (event.origin !== window.origin || sourceReader?.fromFrame(event)) return;
  const value = event.data;
  if (value.type === 'noteCancel') {
    const pending = cancelledDrafts.get(value.request);
    if (!pending || pending.key !== value.draft) return;
    cancelledDrafts.delete(value.request); busy = false;
    if (value.discard && drafts.get(pending.key) === pending.value) closeNoteDraft(pending.key);
    else { if (value.discard) feedback(pending.key, 'Newer changes kept.', 'draft'); controls(); }
    return;
  }
  if (value.type === 'return_destination') { returnDestination = value.destination; updateReturnDestination(); return; }
  if (value.type === 'storageCheck') {
    storageFrozen = true; controls(); api.postMessage({ type: 'storageStatus', dirty: drafts.size > 0 }); return;
  }
  if (value.type === 'storageRelease') { storageFrozen = false; controls(); return; }
  if (value.type === 'outline') {
      citationViews=value.citationViews||{};
    model = value.model; selected = value.selected; reference = value.reference; blocked = !!value.writesBlocked; busy = false; error = '';
    continuations = value.continuations || []; continuationErrors = value.continuationErrors || {};
    notes = value.notes || []; noteTargets = value.noteTargets || {}; noteError = value.noteError;
    orgCapture = value.orgCapture === true;
    returnDestination = value.returnDestination;
    if (!proofPreferenceLoaded) { proofsHidden = value.proofsHidden === true; proofPreferenceLoaded = true; }
    if (!diagramPreferenceLoaded) { diagramAppearance = ['paper', 'dark'].includes(value.diagramAppearance) ? value.diagramAppearance : 'theme'; diagramPreferenceLoaded = true; }
    if (value.readingFocus && value.readingFocus.serial !== lastReadingFocus) {
      const region = model.outline.regions.find(r => r.id === value.readingFocus.region);
      const part = region && model.outline.published?.parts?.[region.id];
      if (part && sameSpan(part.span, region.span)) { revealed.add(region.id); hiddenDetails.delete(region.id); }
    }
    if (value.deletedAnnotation) {
      const key = `note:${value.deletedAnnotation.region || 'overview'}:${value.deletedAnnotation.id}`;
      drafts.delete(key); submittedDrafts.delete(key); saveFeedback.delete(key); openDetails.delete(key); attributionEdits.delete(key);
      if (deletingDraft === key || deletingDraft === `note:${value.deletedAnnotation.region || 'overview'}:*`) deletingDraft = undefined;
    }
    if (value.clearDraft) {
      // Text fields stay editable while publication is in flight. A reply may
      // clear only the submitted draft, not newer typing in the same form.
      const latest = drafts.get(value.clearDraft) === submittedDrafts.get(value.clearDraft);
      if (latest) { drafts.delete(value.clearDraft); attributionEdits.delete(value.clearDraft); }
      if (value.annotationSaved && noteDraft(value.clearDraft)) feedback(value.clearDraft,
        latest ? 'Note saved.' : 'Submitted version saved. Your newer edits are still unsaved.', latest ? 'saved' : 'newer');
      submittedDrafts.delete(value.clearDraft);
    }
    api.postMessage({ type: 'dirty', dirty: drafts.size > 0 }); render();
    if (value.readingFocus && value.readingFocus.serial !== lastReadingFocus) {
      lastReadingFocus = value.readingFocus.serial;
      const destination = [...root.querySelectorAll('section')].find(n => n.dataset.region === value.readingFocus.region);
      if (destination) destination.scrollIntoView({ block: 'start' });
      else if (reference?.status === 'changed or removed') root.querySelector('[data-reference]')?.scrollIntoView({ block: 'start' });
      else root.scrollIntoView({ block: 'start' });
    } else if (reference?.status === 'changed or removed') root.querySelector('[data-reference]')?.scrollIntoView({ block: 'start' });
  } else if (value.type === 'error') {
    error = value.message; blocked = !!value.writesBlocked; busy = false; deletingDraft = undefined;
    if (noteDraft(value.draft)) feedback(value.draft, 'Save not confirmed. ' + value.message, 'error');
    render();
  }
  else if (value.type === 'idle') { busy = false; deletingDraft = undefined; controls(); }
  else if (value.type === 'publishedFocus') jumpPublished(value.region);
});
api.postMessage({ type: 'ready' });
})();
