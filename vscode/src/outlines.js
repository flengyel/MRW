'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { sourceSnapshot, digest } = require('./navigation');
const {createContinuation, availability} = require('./annotationContinuation');
const { makeExternal, parseExternal, workspaceRoute, obsidianTarget } = require('./companionLinks');
const { sendOrgCapture } = require('./orgCapture');
const { hostStoragePath } = require('./hostStorage');

const normalize = text => text.replace(/^\uFEFF/u, '').replace(/\r\n|\r/g, '\n');
const point = p => [p.line, p.character];

function retainedPoint(text, offset) {
  const lines = text.slice(0, offset).replace(/^\uFEFF/u, '').split(/\r\n|\r|\n/g);
  return [lines.length - 1, lines.at(-1).length];
}
const sameSpan = (a, b) => !!a && !!b &&
  ['source_revision', 'start_line', 'start_col', 'end_line', 'end_col'].every(key => a[key] === b[key]);

function retainedTextTitle(outline) {
  const name = Array.from(path.basename(outline.source.path).replace(/[\p{C}\\]/gu, ' ')).slice(0, 96).join('').trim();
  const date = /^\d{4}-\d{2}-\d{2}T/u.test(outline.created_at) ? ' ' + outline.created_at.slice(0, 10) : '';
  return (name || 'Source') + ' (retained' + date + ')';
}

function retainedOffsets(text) {
  // Saved ranges count Unicode scalars on lines without the UTF-8 BOM. Atlas
  // positions index the exact retained text in UTF-16, including its EOLs.
  const first = text.startsWith('\uFEFF') ? 1 : 0;
  const body = text.slice(first);
  const lines = body.split(/\r\n|\r|\n/g);
  const starts = [first, ...Array.from(body.matchAll(/\r\n|\r|\n/g), m => first + m.index + m[0].length)];
  return (line, column) => {
    const content = lines[line - 1];
    if (typeof content !== 'string' || !Number.isSafeInteger(column) || column < 0) {
      throw new Error('A retained passage range is outside the atlas source.');
    }
    const prefix = Array.from(content).slice(0, column);
    if (prefix.length !== column) throw new Error('A retained passage range is outside the atlas source.');
    return starts[line - 1] + prefix.join('').length;
  };
}

function samePublishedSpan(first, second) {
  return first && second && ['source_revision', 'start_line', 'start_col', 'end_line', 'end_col']
    .every(field => first[field] === second[field]);
}

function stacksUpstream(published) {
  const parts = typeof published.source_file === 'string' ? published.source_file.split('/') : [];
  if (/^[a-f0-9]{40}$/.test(published.commit) && parts.length &&
      parts.every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')) {
    return `https://github.com/stacks/stacks-project/blob/${published.commit}/${parts.join('/')}`;
  }
  try {
    const citation = new URL(published.citation);
    if (citation.origin === 'https://stacks.math.columbia.edu' && !citation.username &&
        !citation.password && /^\/tag\/[A-Z0-9]{4}$/.test(citation.pathname) && !citation.search && !citation.hash) {
      return citation.href;
    }
  } catch { /* No external destination is available. */ }
  return null;
}

async function retainedAtlasInput(controller, regionId, read) {
  const { outline } = controller.result;
  const published = outline.published;
  if (published?.source_id !== 'stacks-project' || published.error ||
      (published.format && published.format !== 'tex')) {
    throw new Error('Choose a statement or proof in a retained Stacks Project section.');
  }
  const paired = outline.regions.flatMap(region => {
    const part = published.parts?.[region.id];
    return part && ['statement', 'proof'].includes(part.role) && samePublishedSpan(region.span, part.span)
      ? [{ region, part }] : [];
  });
  const selected = paired.find(({region}) => region.id === regionId);
  if (!selected) throw new Error('The retained statement or proof changed. Refresh the saved source and choose it again.');
  if (paired.length > 128) throw new Error('The retained section exceeds the atlas passage limit.');
  const {text, source_revision: revision} = await read('outline_document', {artifact: null});
  if (outline.source.revision !== revision || digest(text) !== revision) {
    throw new Error('The atlas source does not match the exact retained revision.');
  }
  const offset = retainedOffsets(text);
  const title = outline.source.bibliography.title || published.title;
  const upstream = stacksUpstream(published);
  const passages = [];
  let selection;
  for (const {region, part} of paired) {
    const span = part.span;
    const start = offset(span.start_line, span.start_col), end = offset(span.end_line, span.end_col);
    const selectedText = text.slice(start, end);
    if (span.source_revision !== revision || start >= end || selectedText !== part.exact_text) {
      throw new Error('A published passage no longer matches the exact retained revision.');
    }
    const {reference} = await read('outline_reference', {region: region.id});
    if (!/^stacks-project:[A-Z0-9]{4}$/.test(part.qualified_tag) || typeof reference !== 'string' ||
        !reference.startsWith(`mrw-outline:v2/${part.qualified_tag}/`) || !reference.includes(`/${revision}/`)) {
      throw new Error('The retained passage has no qualified Stacks Project reference.');
    }
    passages.push({start, end, reference, qualified_id: part.qualified_tag,
      label: `${part.qualified_tag} ${part.role} · ${title}`, text: selectedText, url: upstream,
      authors: published.authors || outline.source.bibliography.authors, license: published.license || null,
      review: 'published', source_revision: revision});
    if (part.qualified_tag === selected.part.qualified_tag) {
      selection = selection ? {start: Math.min(start, selection.start), end: Math.max(end, selection.end)} : {start, end};
    }
  }
  const {reference: uri} = await read('outline_reference', {region: null});
  return {root: controller.root, language: 'latex', uri, text, revision, title, selection,
    passages: passages.sort((a, b) => a.start - b.start), upstream};
}

// Only retained metadata is needed to find a source; no original-file or
// network lookup, and no changes to its stored revision or annotations.
function savedSourceChoice(source) {
  const titles = source.passage_titles || [];
  const count = source.annotation_count || 0;
  return {
    id: source.id,
    label: source.title || path.basename(source.path),
    description: [source.authors, source.locator].filter(Boolean).join(' · ') || source.path,
    detail: [`${count} reader note${count === 1 ? '' : 's'}`,
      titles.length ? 'Passages: ' + titles.join(' · ') : '',
      'Revision ' + (source.upstream_revision || source.revision)].filter(Boolean).join(' · '),
  };
}

function framePolicy(options) {
  const origins = options.frameOrigins || (options.stacksFrame ? ['https://stacks.math.columbia.edu'] : []);
  if (!Array.isArray(origins) || origins.some(o => typeof o !== 'string' || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(o) || new URL(o).origin !== o)) throw new Error('Invalid source frame origin');
  return origins.length ? 'frame-src ' + [...new Set(origins)].join(' ') + '; ' : '';
}
function outlineHtml(script, support = [], diagramStyle = '', options = {}) {
  const caption = ({ justification: 'Justification', proof: 'Proof outline', proofStudy: 'Proof work', study: 'Study' })[options.kind] || 'Saved source';
  script = [...support, script].join('\n;\n');
  const nonce = crypto.randomBytes(24).toString('base64');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ${framePolicy(options)}base-uri 'none'; form-action 'none'">
<title>${caption}</title><style nonce="${nonce}">
body{font-family:var(--vscode-font-family);color:var(--vscode-editor-foreground);background:var(--vscode-editor-background);padding:12px;max-width:1000px;margin:auto;overflow-wrap:anywhere}
h1{font-size:1.35em}h2{font-size:1.1em}h3{font-size:1em}button,input,select,textarea{font:inherit}
button{color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;padding:6px 9px;margin:3px;cursor:pointer}
button:disabled{opacity:.55;cursor:default}.proof-visibility{display:inline-flex;gap:6px;align-items:center;margin:3px;padding-inline:4px}.passage-actions button:not([data-action="add-reader-note"]){background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}input,textarea,select{color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px;max-width:100%;box-sizing:border-box}
textarea{display:block;width:100%;min-height:90px;resize:vertical}input{width:100%}label{display:block;margin:6px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;tab-size:4;font-family:var(--vscode-editor-font-family);font-size:var(--vscode-editor-font-size)}
.region,.context,.evidence,.note{border:1px solid var(--vscode-panel-border);padding:10px;margin:12px 0}.statement{border-left:3px solid var(--vscode-focusBorder);padding-left:9px}.note{border-left:3px solid var(--vscode-editorWarning-foreground)}.note-editor{scroll-margin-top:var(--reader-toolbar-height,60px);border:1px solid var(--vscode-panel-border);padding:12px;margin:12px 0}.note-editor>summary{cursor:pointer}.note-editor textarea{margin:8px 0;min-height:8em}.note-editor details{margin-top:10px}@media(max-width:480px){.reading-bar{position:static!important}.note-editor{scroll-margin-top:12px}}.muted{opacity:.8;font-size:.9em}.warning{color:var(--vscode-editorWarning-foreground)}.toolbar{display:flex;flex-wrap:wrap;gap:3px}.selected{outline:2px solid var(--vscode-focusBorder)}.metadata{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:8px}
.companion{border:1px solid var(--vscode-panel-border);padding:10px;margin:12px 0}.companion h3{margin:0 0 6px}.companion p{margin:6px 0}.companion-directions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px}.linked-note{font-weight:600;unicode-bidi:plaintext}.linked-note-row{padding:8px 0;border-bottom:1px solid var(--vscode-panel-border)}
.published-content{line-height:1.65;font-size:1.05em;margin:12px 0}.published-math math{font-size:1.15em}.source-reference{display:inline;padding:1px 4px;margin:0 2px}.published-toc{display:flex;flex-wrap:wrap;margin:12px 0}.source-slogan{border-left:2px solid var(--vscode-panel-border);padding:8px;margin:10px 0}
.published-xymatrix{direction:ltr;overflow-x:auto;margin:.6em 0}
.published-xymatrix table{border-collapse:collapse;margin:0 auto}
.published-xymatrix td{padding:0;text-align:center;vertical-align:middle;white-space:nowrap}
.xy-object{display:inline-block;padding:.1em .3em}
.xy-horizontal,.xy-vertical{display:grid;align-items:center;justify-items:center}
.xy-horizontal{grid-template-rows:1fr .6em 1fr;min-width:3em;padding:0 .25em}
.xy-vertical{grid-template-columns:1fr .8em 1fr;column-gap:.3em;padding:.1em 0}
.xy-label{font-size:.9em;min-height:.85em}
.xy-horizontal.xy-two-cell{grid-template-rows:auto auto auto}
.xy-vertical.xy-two-cell{grid-template-columns:auto auto auto}
.xy-two-cell-center{display:block;position:relative}
.xy-two-cell-center svg{display:block;width:6.5em;height:2em}
.xy-vertical .xy-two-cell-center svg{width:2em;height:6.5em}
.xy-two-cell-label{position:absolute;font-size:.9em}
.xy-two-cell[data-direction="r"] .xy-two-cell-label{top:50%;left:59%;transform:translateY(-50%)}
.xy-two-cell[data-direction="l"] .xy-two-cell-label{top:50%;right:59%;transform:translateY(-50%)}
.xy-two-cell[data-direction="d"] .xy-two-cell-label{left:50%;top:59%;transform:translateX(-50%)}
.xy-two-cell[data-direction="u"] .xy-two-cell-label{left:50%;bottom:59%;transform:translateX(-50%)}
.xy-diagram-canvas{position:relative;width:max-content;margin:0 auto;padding:1em}
.xy-diagram-grid{display:grid;grid-auto-rows:minmax(1em,max-content);gap:1.7em 2.2em}
.xy-grid-cell{display:grid;place-items:center;min-width:.7em;white-space:nowrap}
.xy-diagram-arrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.xy-diagram-label{position:absolute;transform:translate(-50%,-50%);font-size:.9em;white-space:nowrap}
.xy-on-arrow{background:var(--vscode-editor-background)}
.xy-horizontal .xy-arrow{width:100%;height:1px}
.xy-vertical .xy-arrow{width:1px;height:2em}
.xy-arrow{position:relative;display:block;background:currentColor}
.xy-arrow::after{content:'';position:absolute;width:.34em;height:.34em;border-top:1px solid;border-right:1px solid}
.xy-arrow[data-direction="r"]::after{right:0;top:50%;transform:translateY(-50%) rotate(45deg)}
.xy-arrow[data-direction="l"]::after{left:0;top:50%;transform:translateY(-50%) rotate(-135deg)}
.xy-arrow[data-direction="d"]::after{bottom:0;left:50%;transform:translateX(-50%) rotate(135deg)}
.xy-arrow[data-direction="u"]::after{top:0;left:50%;transform:translateX(-50%) rotate(-45deg)}
.reading-bar{position:sticky;top:0;z-index:2;background:var(--vscode-editor-background);padding:4px 0}.reading-bar button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:5px 8px}.reader-tools{margin:10px 0 20px}.reader-tools>summary,.passage-tools>summary{cursor:pointer;font-size:.9em;opacity:.8}.region{scroll-margin-top:60px;border:0;border-top:1px solid var(--vscode-panel-border);padding:12px 0;margin:18px 0}.region>h2{font-size:1.15em}.passage-tools{margin:12px 0}.published-content{font-size:1.15em;line-height:1.75}
.proof-navigation{display:flex;gap:12px;margin:10px 0}.proof-navigation button{background:none;color:var(--vscode-textLink-foreground);padding:3px 0;margin:0;text-decoration:underline}.reader-note-text{white-space:pre-wrap;line-height:1.6}
.save-feedback{min-height:1.2em}.save-confirmation{color:var(--vscode-testing-iconPassed,var(--vscode-foreground))}
.source-location{flex-basis:100%;margin:3px 0;font-size:.9em}.return-context{font-size:.9em}.region,[data-reference]{scroll-margin-top:var(--reader-toolbar-height,60px)}.control-help{position:fixed;bottom:8px;left:12px;right:12px;z-index:5;margin:0;padding:8px;border:1px solid var(--vscode-focusBorder);background:var(--vscode-editorHoverWidget-background,var(--vscode-editor-background));color:var(--vscode-editorHoverWidget-foreground,var(--vscode-editor-foreground));pointer-events:none;white-space:pre-wrap}button:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
.region.compact-proof{border:0;margin:0;padding:2px 0}.region.selected{padding-inline:10px}.proof-disclosure{background:none;color:var(--vscode-textLink-foreground);padding:2px 0;margin:0;text-align:left}.reader-notes{margin:14px 0}.reader-notes>summary{cursor:pointer;font-weight:600;padding:4px 0}
.reader-diagram{margin:14px 0}.reader-diagram img{max-width:100%;height:auto;background:white;padding:6px;box-sizing:border-box}.reader-diagram figcaption{margin:4px 0}
.reader-diagram[data-appearance="dark"] img{background:#1e1e1e}.reader-diagram label{display:inline-block;margin-right:8px}
.proof-map{overflow:auto;max-width:100%;margin:12px 0}.proof-map svg{display:block}.proof-map text{cursor:pointer}
.region,.region>h2,.retained-prose,.source-exact{min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box}
.region>h2,.passage-tools>summary{white-space:normal}
.retained-prose{line-height:1.6;overflow-x:auto}
.retained-prose[data-format="latex"]{font-size:1.2em;line-height:1.7}
.retained-prose a{color:var(--vscode-textLink-foreground)}.retained-prose a:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
.retained-prose[data-format="latex"] math{font-size:1.08em}.retained-prose .atlas-math-display{display:block}.retained-prose .atlas-math-display,.retained-prose table{max-width:100%;overflow-x:auto}.retained-prose table{display:block}
.source-exact>summary,.passage-more>summary{cursor:pointer}.passage-more>summary{padding:6px 9px;margin:3px}.passage-actions>.passage-more[open]{flex-basis:100%}
${diagramStyle}
.published-svg{max-width:100%;height:auto;color:var(--vscode-editor-foreground)}
</style></head><body><main id="reader" aria-live="polite">Opening ${caption.toLowerCase()}…</main>
<script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}

function registerOutlines({ vscode, context, register, bridge, sourcePlugins, show, projectRoot, ordinaryEditor, choosePath, changed, artifactClients, askRetained, compareWithLean, recorder, onMaterial, checkDocument, readingDestination, handleDocumentUri, relocateRoute = async value=>value }) {
  const panels = new Map(), retainedViews = new Map(), blockedStores = new Set();
  context.subscriptions.push({ dispose() { for (const c of [...panels.values()]) c.panel.dispose?.(); panels.clear(); } });
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => {
    if (document.isClosed) retainedViews.delete(document.uri.toString());
  }));
  let active, recentPassage, busy = false, focusSerial = 0;
  artifactClients?.push({
    async cancelFreeze(){for(const c of panels.values())await c.panel.webview.postMessage({type:'storageRelease'});},
    async freeze(allowDirty = false) {
      if (busy) throw new Error('Wait for the current reader action before moving artifacts.');
      for (const c of panels.values()) {
        const dirty = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { c.storageCheck = undefined; reject(new Error('Reader did not confirm its draft state. Keep its text and try again.')); }, 5000);
          c.storageCheck = value => { clearTimeout(timer); c.storageCheck = undefined; resolve(value); };
          c.panel.webview.postMessage({ type: 'storageCheck' });
        });
        if (dirty && !allowDirty) throw new Error('Save the unsaved reader annotations before moving or opening an artifact directory. Your text is retained.');
      }
    },
    async release() {
      for (const c of panels.values()) {
        await c.panel.webview.postMessage({ type: 'storageRelease' });
        try { await send(c, await bridge({ method: 'outline_load', store: c.store, project_root: c.root, id: c.result.outline.id })); }
        catch (error) { await c.panel.webview.postMessage({ type: 'error', message: error.message, writesBlocked: true }); }
      }
    },
  });
  async function freezeReader(c) {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{c.storageCheck=undefined;reject(new Error('Reader did not confirm its draft state. Keep its text and try again.'));},5000);
      c.storageCheck=value=>{clearTimeout(timer);c.storageCheck=undefined;resolve(value);};
      c.panel.webview.postMessage({type:'storageCheck'});
    });
  }
  const lifecycle=require('./sourceLifecycle').sourceLifecycle({vscode,bridge,panels,refresh,freeze:freezeReader,storage,register,locked,choice:savedSourceChoice,
    block:location=>blockedStores.add(location.store),writable:location=>writable({store:location.store})});
  const current = () => {
    const controller = panels.get(active);
    if (!controller) throw new Error('Retain a document as a source or open a saved source first.');
    return controller;
  };
  const request = (c, method, extra = {}) => ({ method, store: c.store, project_root: c.root,
    id: c.result.outline.id, revision: c.result.revision, ...extra });
  const writable = c => {
    if (c.result?.lifecycle?.state === 'trash') throw new Error('Saved source is in Trash; restore it before editing.');
    if (blockedStores.has(c.store)) throw new Error('Saved source writes are blocked after a failed or uncertain publication. '
      + 'Keep unsaved annotation text and reload the extension host before further private writes.');
  };
  async function locked(action) {
    if (busy) throw new Error('Wait for the current saved source action to finish.');
    busy = true; changed.fire();
    try { await vscode.commands.executeCommand?.('setContext', 'mrw.outlineBusy', true); return await action(); }
    finally { busy = false; changed.fire(); await vscode.commands.executeCommand?.('setContext', 'mrw.outlineBusy', false); }
  }
  function checkPublication(store, result) {
    if (result.blocked) {
      blockedStores.add(store);
      throw new Error(`Saved source publication failed: ${result.write_error}. Retained sources remain unchanged. `
        + 'The live view and unsaved annotation text are kept; reload before further private writes.');
    }
  }
  async function send(c, result, clearDraft, annotationSaved = false, deletedAnnotation) {
    checkPublication(c.store, result);
    c.result = result;
    try {
      c.notes = await bridge({ method: 'outline_notes', store: c.store, project_root: c.root, id: result.outline.id });
      c.noteError = null;
    } catch (error) { c.notes = null; c.noteError = error.message; }
    if (c.selected === undefined) c.selected = result.outline.regions.at(-1)?.id;
    c.panel.title = `Source: ${result.outline.source.bibliography.title || path.basename(result.outline.source.path)}`;
    const citationViews={};
    const citationConfig=vscode.workspace.getConfiguration('mrw'),citationRoot=citationConfig.get('notesFolder','');
    if(citationRoot&&vscode.workspace.isTrusted!==false){
      const cfg={executable:citationConfig.get('citationExecutable',''),bibliography:citationConfig.get('citationBibliography',''),style:citationConfig.get('citationStyle',''),source:citationConfig.get('citationSource','auto'),zoteroLibraries:citationConfig.get('citationZoteroLibraries',[]),zoteroConnection:context.workspaceState.get('mrw.zotero.v1',{})?.connection,host:vscode.env.remoteName};
      const cfgKey=JSON.stringify([citationRoot,cfg]);
      c.citationCache||=new Map();
      if(c.citationCacheKey!==cfgKey){c.citationCache.clear();c.citationCacheKey=cfgKey;}
      const citationsMod=require('./citations');
      for(const note of [...result.outline.annotations,...result.outline.regions.flatMap(r=>r.annotations)]){
        if(!citationsMod.candidates(note.text).length)continue;
        const cacheKey=note.id+':'+digest(note.text);
        if(c.citationCache.has(cacheKey)){citationViews[note.id]=c.citationCache.get(cacheKey);continue;}
        try{citationViews[note.id]=await citationsMod.prepare({text:note.text,file:path.join(citationRoot,'MRW-source-annotation.md'),root:citationRoot,configuration:cfg});}
        catch(e){citationViews[note.id]={citations:{},status:e.message};}
        if(c.citationCache.size>=256)c.citationCache.clear();
        c.citationCache.set(cacheKey,citationViews[note.id]);
      }
    }
    await c.panel.webview.postMessage({ type: 'outline', citationViews, model: result, selected: c.selected, clearDraft, annotationSaved, deletedAnnotation,
      proofsHidden: context.workspaceState.get('mrw.readerProofsHidden.v1', false) === true,
      diagramAppearance: context.workspaceState.get('mrw.diagramAppearance.v2', 'theme'),
      orgCapture: !!citationConfig.get('orgCaptureTemplate', ''),
      returnDestination: c.returnContext?.destination || readingDestination?.(c.returnContext?.location || null),
      reference: c.reference, readingFocus: c.readingFocus, continuations: c.notes?.continuations || [], continuationErrors: await availability(vscode,c.notes?.continuations || []), notes: c.notes?.links || [], noteTargets: c.notes?.targets || {}, noteError: c.noteError, writesBlocked: blockedStores.has(c.store) });
    changed.fire();
    return result;
  }
  const continuation = createContinuation({vscode,bridge,show,refresh,publish:async(c,change)=>{
    writable(c);
    let result;
    try { result = await bridge({method:'outline_continue_note',store:c.store,project_root:c.root,id:c.result.outline.id,revision:c.notes.revision,change}); }
    catch(error) { if(error.code !== 'ACTION_REJECTED') blockedStores.add(c.store); throw error; }
    if(result.blocked) { blockedStores.add(c.store); throw Error('Continuation publication failed: '+result.write_error+'. The transfer can be recovered after reload. Do not paste again.'); }
    return refresh(c);
  }});
  async function refresh(c) {
    return send(c, await bridge({ method: 'outline_load', store: c.store, project_root: c.root, id: c.result.outline.id }));
  }
  async function writeMutation(c, change) {
    writable(c);
    let result;
    try { result = await bridge(request(c, 'outline_mutate', { change })); }
    catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store); throw error; }
    checkPublication(c.store, result);
    return result;
  }
  async function mutate(c, change, clearDraft) {
    const result = await writeMutation(c, change);
    const deleted = change.kind === 'remove_annotation' ? { region: change.region, id: change.id } : undefined;
    const saved = await send(c, result, clearDraft, change.kind === 'annotation', deleted);
    if (change.kind === 'annotation') vscode.window.setStatusBarMessage('MRW: Submitted note saved.', 6000);
    if (deleted) vscode.window.setStatusBarMessage('MRW: Reader note deleted.', 6000);
    return saved;
  }
  async function deleteAnnotation(c, value) {
    writable(c);
    const region = value.region === null ? null : c.result.outline.regions.find(r => r.id === value.region);
    if (value.region !== null && !region) throw new Error('Unknown passage.');
    const notes = region ? region.annotations : c.result.outline.annotations;
    const revision = c.result.revision;
    let note;
    if (value.annotation === undefined) {
      if (!notes.length) throw new Error('This passage has no saved reader notes to delete.');
      if (notes.length === 1) note = notes[0];
      else {
        const picked = await vscode.window.showQuickPick(notes.map(n => ({
          label: Array.from(n.text.replace(/\s+/gu, ' ').trim()).slice(0, 120).join(''),
          description: `${n.kind} · ${n.provenance.author || 'unknown author'}`,
          detail: `${n.provenance.origin} · ${n.provenance.at}`, id: n.id
        })), { title: `Delete reader note — ${region?.title || 'Source notes'}`, placeHolder: 'Choose the note to delete', matchOnDescription: true });
        if (!picked) return;
        note = notes.find(n => n.id === picked.id);
      }
    } else note = notes.find(n => n.id === value.annotation);
    if (!note) throw new Error('Reader note changed; refresh the saved source.');
    if (c.result.revision !== revision) throw new Error('The saved source changed while choosing a note; refresh and choose it again.');
    const unsaved = value.unsaved || Array.isArray(value.unsavedAnnotations) && value.unsavedAnnotations.includes(note.id);
    const excerpt = Array.from(note.text.replace(/\s+/gu, ' ').trim()).slice(0, 180).join('');
    const choice = await vscode.window.showWarningMessage(
      `Delete this reader note from ${region?.title || 'Source notes'}?\n${excerpt}`
      + (unsaved ? '\nUnsaved edits to this note will also be discarded.' : ''),
      { modal: true }, 'Delete note');
    if (choice !== 'Delete note') return;
    if (c.result.revision !== revision) throw new Error('The saved source changed while confirming deletion; refresh and choose the note again.');
    return mutate(c, { kind: 'remove_annotation', region: value.region, id: note.id });
  }
  async function openDocument(c, artifact = null, pinned, viewColumn = vscode.ViewColumn.One, onOpened) {
    const result = pinned || await bridge(request(c, 'outline_document', { artifact }));
    const uri = await show(artifact ? result.text : result.text.replace(/^\uFEFF/u, ''), artifact ? 'Retained artifact' : retainedTextTitle(c.result.outline), undefined,
      { viewColumn });
    if (!artifact) retainedViews.set(uri.toString(), { id: c.result.outline.id, revision: result.source_revision,
      textRevision: digest(normalize(result.text)) });
    if (pinned) {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.uri.toString() !== uri.toString()) throw new Error('The retained view lost focus; follow the reference again.');
      const range = new vscode.Range(...pinned.start, ...pinned.end);
      if (!editor.document.validateRange(range).isEqual(range)) throw new Error('Referenced retained range is unavailable.');
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
    // Publish the exact Return route when the selection is ready, before the
    // write lock and outer editor action finish their asynchronous cleanup.
    onOpened?.(uri);
  }
  async function navigate(c, extra) {
    const result = await bridge(request(c, 'outline_navigation', { region: null, context: null, statement: false, ...extra }));
    if (result.retained) return openDocument(c, null, result);
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(result.path));
    const version = document.version;
    const observed = await sourceSnapshot(result.path);
    if (document.isDirty || document.version !== version || observed.path !== result.path ||
        observed.revision !== result.source_revision || digest(normalize(document.getText())) !== result.text_revision) {
      throw new Error('Original source or editor content changed. The saved source was not remapped; open its retained source.');
    }
    const range = new vscode.Range(...result.start, ...result.end);
    if (!document.validateRange(range).isEqual(range)) throw new Error('The pinned source range is unavailable.');
    const editor = await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One });
    if (document.version !== version || document.isDirty) throw new Error('The source changed while opening; the pinned selection remains retained.');
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  async function message(c, value) {
    if (!value || typeof value.type !== 'string') return;
    if (value.type === 'storageStatus') { c.storageCheck?.(!!value.dirty); return; }
    if (value.type === 'ready') return send(c, c.result);
    if (value.type === 'diagram_appearance') {
      if (!['theme', 'paper', 'dark'].includes(value.value)) return;
      try { await context.workspaceState.update('mrw.diagramAppearance.v2', value.value); }
      catch (error) { void vscode.window.showErrorMessage(`MRW: Could not save the diagram appearance: ${error.message}`); }
      return;
    }
    if (value.type === 'proofVisibility') {
      if (typeof value.hidden !== 'boolean') return;
      recorder?.record('source.visibility',{outline:c.result.outline.id,hidden:value.hidden,meaning:'Exposure opportunity only.'});
      try { await context.workspaceState.update('mrw.readerProofsHidden.v1', value.hidden); }
      catch (error) { void vscode.window.showErrorMessage(`MRW: Could not save the proof visibility preference: ${error.message}`); }
      return;
    }
    if (value.type === 'select') {
      if (c.result.outline.regions.some(r => r.id === value.region)) c.selected = value.region;
      active = c.result.outline.id; onMaterial?.({ root:c.root, outline:c.result.outline.id, region:c.selected }); recorder?.record('navigation.reader_select',{outline:c.result.outline.id,region:c.selected,source_revision:c.result.outline.source.revision}); return;
    }
    if (value.type === 'dirty') { c.panel.title = `${value.dirty ? '• ' : ''}Source: ${c.result.outline.source.bibliography.title || path.basename(c.result.outline.source.path)}`; return; }
    c.pending++;
    recorder?.record('navigation.reader_action',{action:value.type,outline:c.result.outline.id,region:c.selected,source_revision:c.result.outline.source.revision});
    try {
      await locked(async () => {
        active = c.result.outline.id;
        if (c.result.lifecycle?.state === 'trash' && ['edit','link_note','continue_annotation','delete_annotation','associate_note','manage_notes','render_diagram'].includes(value.type)) writable(c);
        if (value.type === 'trash_source') await lifecycle.trash(c);
        else if(value.type === 'restore_source') await lifecycle.restore(c);
        else if (value.type === 'ask_ai') await askPassage(c, value);
        else if(value.type==='copy_companion')await askPassage(c,{...value,companion:true});
        else if (value.type === 'capture_emacs') await captureInEmacs(c, await readerTarget(c, value));
        else if (value.type === 'cancel_note') {
          if (typeof value.draft !== 'string' || !value.draft.startsWith('note:') || value.draft.length > 256 || !Number.isSafeInteger(value.request) || value.request < 1) throw Error('Invalid note draft.');
          const choice = await vscode.window.showWarningMessage('Discard unsaved note changes?',
            { modal: true, detail: 'Saved notes remain unchanged.' }, 'Discard');
          await c.panel.webview.postMessage({ type: 'noteCancel', draft: value.draft, request: value.request, discard: choice === 'Discard' });
        }
        else if (value.type === 'edit') await mutate(c, value.change, value.draft);
        else if (value.type === 'continue_annotation') {
          try {
            const dirty = await new Promise((resolve,reject)=>{
              const timer=setTimeout(()=>{c.storageCheck=undefined;reject(Error('Reader draft check timed out. Keep its text and try again.'));},5000);
              c.storageCheck=value=>{clearTimeout(timer);c.storageCheck=undefined;resolve(value);};
              c.panel.webview.postMessage({type:'storageCheck'});
            });
            if(dirty) throw Error('Save or discard the reader drafts before continuing an annotation. Their text is kept.');
            await continuation.manage(c,value);
          } finally { await c.panel.webview.postMessage({type:'storageRelease'}); }
        }
        else if (value.type === 'delete_annotation') await deleteAnnotation(c, value);
        else if (value.type === 'render_diagram') {
          writable(c);
          let result;
          try { result = await bridge(request(c, 'outline_render_diagram', { annotation: value.annotation, code: value.code, format: value.format })); }
          catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store); throw error; }
          await send(c, result);
          vscode.window.setStatusBarMessage('MRW: Diagram rendered and retained.', 6000);
        }
        else if (value.type === 'toggle') {
          const region = c.result.outline.regions.find(r => r.id === value.region);
          if (!region) throw new Error('Unknown passage.');
          await mutate(c, { kind: 'region', region: region.id, title: region.title, level: region.level, collapsed: !region.collapsed });
        } else if (value.type === 'source') await openDocument(c);
        else if (value.type === 'study_current') { const ref=await bridge(request(c,'outline_reference',{region:c.selected||null})); await vscode.commands.executeCommand('mrw.studyCurrent',{reference:ref.reference}); }
        else if (value.type === 'proof_study') await vscode.commands.executeCommand('mrw.prepareProofStudy');
        else if (value.type === 'reading_return') {
          if (c.returnContext?.open) await c.returnContext.open();
          else await vscode.commands.executeCommand('mrw.returnToReadingOutline', { retained: true, location: c.returnContext?.location || null });
        }
        else if (value.type === 'artifact') await openDocument(c, value.artifact);
        else if (value.type === 'compare_lean' && compareWithLean) {
          const read = (method, extra) => bridge(request(c, method, extra));
          const outline = c.result.outline;
          const region = outline.regions.find(item => item.id === value.region);
          if (!region || /\.lean$/i.test(outline.source.path)) throw new Error('Choose a printed statement or passage.');
          const span = region.statement?.span || region.span;
          const {text, source_revision: revision} = await read('outline_document', {artifact: null});
          if (span.source_revision !== revision || digest(text) !== revision) {
            throw new Error('The statement does not match the retained source revision.');
          }
          const offset = retainedOffsets(text);
          const language = /\.tex$/i.test(outline.source.path) || outline.published?.format === 'tex' ? 'latex'
            : /\.(?:md|markdown)$/i.test(outline.source.path) ? 'markdown' : 'plaintext';
          const start = offset(span.start_line, span.start_col), end = offset(span.end_line, span.end_col);
          const reference = sameSpan(span, region.span) ? (await read('outline_reference', {region: region.id})).reference : undefined;
          await compareWithLean({ root: c.root, source: {
            title: outline.source.bibliography.title || path.basename(outline.source.path),
            label: region.title, uri: vscode.Uri.file(outline.source.path).toString(),
            revision, language, text, start, end, ...(reference ? {reference} : {}),
          } });
        }
        else if (value.type === 'generate_atlas') {
          const retained = await retainedAtlasInput(c, value.region,
            (method, extra) => bridge(request(c, method, extra)));
          await vscode.commands.executeCommand('mrw.generateAtlas', {retained});
        }
        else if (value.type === 'navigate') await navigate(c, { region: value.region, statement: !!value.statement });
        else if (value.type === 'open_equation') {
          const outline = c.result.outline;
          if (outline.published || !/\.tex$/i.test(outline.source.path) || typeof value.label !== 'string') return;
          const result = await bridge(request(c, 'outline_document', { artifact: null }));
          if (result.source_revision !== outline.source.revision || digest(result.text) !== outline.source.revision) {
            throw new Error('The equation does not match the retained source revision.');
          }
          const equation = require('./atlasPreview').literalEquations(result.text).get(value.label);
          if (!equation) throw new Error('The equation label has no unique target in the retained source.');
          await openDocument(c, null, { ...result, start: retainedPoint(result.text, equation.start),
            end: retainedPoint(result.text, equation.end) }, c.panel.viewColumn);
        }
        else if (value.type === 'navigate_context') await navigate(c, { context: value.context });
        else if (value.type === 'stacks_reference') {
          const result = await bridge(request(c, 'outline_source_reference', { tag: value.tag }));
          c.reference = result.reference; c.selected = result.reference.region;
          await send(c, result);
          await openDocument(c, null, result.document);
          await c.panel.webview.postMessage({ type: 'publishedFocus', region: c.selected });
        } else if (value.type === 'source_link') {
          const source=c.result.outline.published;
          if(!source?.links?.includes(value.url))throw new Error('This link is not in the retained source display.');
          if(value.url.startsWith('#')){
            const anchor=decodeURIComponent(value.url.slice(1));
            const contains=items=>items.some(t=>(t.kind==='anchor'&&t.name===anchor)||contains(t.children||[])||(t.items||[]).some(contains));
            const part=Object.values(source.parts).find(p=>p.anchor===anchor||contains(p.tokens));
            if(!part)throw new Error('This anchor is outside the retained section. Open the original page to follow it.');
            c.selected=part.region;await send(c,c.result);await c.panel.webview.postMessage({type:'publishedFocus',region:part.region,anchor});
          }else if(!await vscode.env.openExternal(vscode.Uri.parse(value.url)))throw new Error('The source link could not be opened.');
        } else if (value.type === 'stacks_citation') {
          const source = c.result.outline.published;
          const allowed = new Set([source?.tag, source?.chapter_tag, source?.previous?.tag,
            source?.next?.tag, ...(source?.reference_tags || [])]);
          const sourceId = source?.source_id;
          const qualified = require('./sourceIdentifiers').qualifiedIdentifier(value.tag) || (/^[A-Z0-9]{4}$/.test(value.tag) ? sourceId + ':' + value.tag : undefined);
          if (!qualified || !qualified.startsWith(sourceId + ':') || !allowed.has(decodeURIComponent(qualified.slice(sourceId.length + 1)))) {
            throw new Error('This is not an identified citation in the retained section.');
          }
          const target=source.citations?.[qualified] || (qualified===source.qualified_tag?source.citation:require('./sourceIdentifiers').canonicalCitation(qualified));
          if (!await vscode.env.openExternal(vscode.Uri.parse(target))) {
            throw new Error('The canonical source citation could not be opened.');
          }
        }
        else if (value.type === 'published_backlinks') {
          const pub = c.result.outline.published;
          const id = pub?.parts?.[c.selected]?.qualified_tag || pub?.qualified_tag;
          if (!id) throw new Error('This source has no qualified identifier.');
          await vscode.commands.executeCommand('mrw.showBacklinks', id);
        }
        else if (value.type === 'refresh') await refresh(c);
        else if (['copy_link', 'associate_note', 'open_note', 'manage_notes'].includes(value.type)) {
          const target = await readerTarget(c, value);
          await companionAction(value.type, c, target);
        }
        else throw new Error('Unknown reader action.');
      });
    } catch (error) {
      await c.panel.webview.postMessage({ type: 'error', message: error.message, draft: value.draft, writesBlocked: blockedStores.has(c.store) });
      void vscode.window.showErrorMessage(`MRW: ${error.message}`);
    } finally {
      c.pending--;
      if (!c.pending) await c.panel.webview.postMessage({ type: 'idle' });
    }
  }
  async function display(result, store, root, reference = null, presentation = {}) {
    if (result.blocked) { blockedStores.add(store); throw new Error(`Saved source publication failed: ${result.write_error}. Reload before further private writes.`); }
    const id = result.outline.id;
    let c = panels.get(id);
    if (c && (c.store !== store || c.root !== root)) throw new Error('This saved source identity is already open in a different private-storage scope. Close that reader before opening this reference.');
    if (!c) {
      // Restart can leave a stale webview tab focused in the research group.
      // Beside would then keep creating additional empty editor groups.
      const column = [...panels.values()].find(p => p.panel.viewColumn)?.panel.viewColumn || vscode.ViewColumn.Two;
      const panel = vscode.window.createWebviewPanel('mrw.sourceOutline', 'Saved source', column,
        { enableScripts: true, retainContextWhenHidden: true,
          localResourceRoots: [] });
      c = { panel, result, store, root, selected: result.outline.regions.at(-1)?.id, pending: 0, disposed: false };
      panels.set(id, c);
      const disposables = [
        panel.webview.onDidReceiveMessage(value => {const action=()=>message(c,value);return recorder?.operations&&['ask_ai','edit','continue_annotation','delete_annotation','link_note','reading_return','render_diagram','stacks_citation'].includes(value?.type)?recorder.operations.run('reader.'+value.type,action):action();}),
        panel.onDidChangeViewState(event => {
          if (event.webviewPanel.active) active = id;
          if (event.webviewPanel.visible && !c.pending) void panel.webview.postMessage({ type: 'idle' });
        }),
      ];
      disposables.push(panel.onDidDispose(() => {
        c.disposed = true;
        c.storageCheck?.(false);
        c.returnContext?.release();
        panels.delete(id);
        if (active === id) active = undefined;
        for (const d of disposables.splice(0)) d?.dispose?.();
        changed.fire();
      }));
      // Trusted bundled code only: no source/annotation text enters this HTML.
      // Inline the nonce script so offline WSL use needs no resource fetch.
      try {
        const support = [];
        for (const name of ['media/markdown-it/markdown-it.js', 'media/katex/katex.min.js', 'media/katex/auto-render.min.js', 'src/mathNegation.js', 'src/annotationView.js', 'src/atlasPreview.js']) {
          support.push(await fs.readFile(path.join(context.extensionPath, name), 'utf8'));
        }
        for(const name of ['sourceReader.js','sourceRendering.js'])support.push(await fs.readFile(path.join(context.extensionPath, 'src',name), 'utf8'));
        if (result.outline.published) {
          support.push(await fs.readFile(path.join(context.extensionPath, 'src/xyMatrix.js'), 'utf8'));
          support.push(await fs.readFile(path.join(context.extensionPath, 'src/stacksView.js'), 'utf8'));
        }
        const diagramStyle = await fs.readFile(path.join(context.extensionPath, 'media', 'diagram-theme.css'), 'utf8');
        const viewScript = await fs.readFile(path.join(context.extensionPath, 'src', 'outlineView.js'), 'utf8');
        if (c.disposed) return c;
        panel.webview.html = outlineHtml(viewScript, support, diagramStyle, { frameOrigins: result.outline.published?.online?.origins || [] });
      } catch (error) {
        panel.dispose?.();
        throw error;
      }
    } else c.panel.reveal(c.panel.viewColumn);
    c.returnContext?.release();
    c.returnContext = presentation.returnContext;
    c.reference = reference;
    if (reference) c.selected = reference.region;
    c.readingFocus = presentation.reading ? { serial: ++focusSerial,
      region: reference?.status === 'changed or removed' ? null : reference?.region || null } : undefined;
    active = id;
    onMaterial?.({root:c.root,outline:id,region:c.selected});
    recorder?.record('navigation.source_open',{outline:id,region:c.selected,source_revision:result.outline.source.revision});
    await send(c, result);
    return c;
  }
  async function storage(editor, root = undefined) {
    root ??= await projectRoot(editor);
    const home = hostStoragePath(vscode, context.storageUri);
    if (!home) throw new Error('Open a local workspace for private saved sources.');
    return { root, store: path.join(home, `outlines-${digest(root)}`) };
  }
  async function readerTarget(c, value) {
    if (value.note) {
      const note = c.notes?.links.find(n => n.id === value.note);
      if (!note) throw new Error('Note association missing. Refresh the reader.');
      return { reference: note.reference, label: note.label };
    }
    if (value.pinned) {
      if (!c.reference?.uri) throw new Error('No originally linked passage is open.');
      return { reference: c.reference.uri, label: c.reference.label };
    }
    return bridge(request(c, 'outline_reference', { region: value.region ?? null }));
  }
  async function askPassage(c, value = {}) {
    let region = value.region;
    if (!value.pinned && region === undefined) {
      if (!c.result.outline.regions.length) throw new Error('Add a retained source passage before asking the AI.');
      const choice = await vscode.window.showQuickPick(c.result.outline.regions.map(r => ({
        label: r.title, description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`, region: r.id,
      })), { placeHolder: 'Choose the exact retained passage to ask about' });
      if (!choice) return;
      region = choice.region;
    }
    if (!value.pinned && !region) throw new Error('Add or select a retained source passage first.');
    const target = await readerTarget(c, { region, pinned: value.pinned === true });
    const result = await bridge({ method: 'outline_assistance_context', store: c.store,
      project_root: c.root, reference: target.reference });
    if(value.companion){await vscode.env.clipboard.writeText(result.context.text+'\n\nRetained source: '+target.reference+'\nRevision: '+result.context.source_revision);await vscode.window.showInformationMessage('Exact passage and retained reference copied. Paste into Codex or your chosen companion. Nothing was sent.');}
    else await askRetained(result.context, c.root);
  }
  register('mrw.askReader', () => locked(() => askPassage(current())));
  async function chooseTarget(passagesOnly = false, location, { showReader = true, passagePrompt = 'Choose the passage for the imported annotation' } = {}) {
    const { root, store } = location || await storage();
    const listed = await bridge({ method: 'outline_list', store, project_root: root });
    if (!listed.outlines.length) throw new Error('No saved sources exist for this project.');
    const outline = await vscode.window.showQuickPick(listed.outlines.map(o => ({ label: o.title || path.basename(o.path), description: o.locator || o.path, detail: o.upstream_revision || undefined, id: o.id })),
      { placeHolder: 'Choose a saved source' });
    if (!outline) return;
    const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: outline.id });
    if (passagesOnly && !loaded.outline.regions.length) throw new Error('This source has no passages. Add a passage before importing an annotation.');
    const choice = await vscode.window.showQuickPick([...(passagesOnly ? [] : [{ label: 'Whole saved source', region: null }]),
      ...loaded.outline.regions.map(r => ({ label: r.title, description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`, region: r.id }))],
    { placeHolder: passagesOnly ? passagePrompt : 'Choose a saved source or exact retained passage' });
    if (!choice) return;
    const target = await bridge({ method: 'outline_reference', store, project_root: root, id: outline.id, revision: loaded.revision, region: choice.region });
    if (!showReader) return { c: { store, root }, target, region: choice.region };
    const c = await display(loaded, store, root);
    if (passagesOnly) c.selected = choice.region;
    return { c, target, region: choice.region };
  }
  async function captureInEmacs(c, target) {
    const { context } = await bridge({
      method: 'outline_assistance_context', store: c.store, project_root: c.root, reference: target.reference,
    });
    const link = makeExternal({ workspace: workspaceRoute(vscode, c.root), project: c.root, reference: target.reference }, vscode.env.uriScheme);
    // Remove Markdown escapes from the label. Keep percent escapes for Org's
    // template expansion when an Org-roam header includes the source title.
    const title = target.label.replace(/\\([^%])/gu, '$1');
    await sendOrgCapture(vscode, { link, title, text: context.text });
  }
  register('mrw.capturePassageInEmacs', () => locked(async () => {
    const picked = await chooseTarget(true, undefined, { showReader: false, passagePrompt: 'Choose the retained passage to capture in Emacs' });
    if (picked) await captureInEmacs(picked.c, picked.target);
  }));
  async function companionAction(action, c, target) {
    if (action === 'copy_link') {
      const uri = makeExternal({ workspace: workspaceRoute(vscode, c.root), project: c.root, reference: target.reference }, vscode.env.uriScheme);
      const markdown = `[${target.label}](${uri})`;
      await vscode.env.clipboard.writeText(markdown);
      vscode.window.setStatusBarMessage('MRW link copied. Paste it into the Obsidian note.', 6000);
      return markdown;
    }
    if (c.noteError) throw new Error(`Obsidian associations unavailable: ${c.noteError}. Refresh the reader; retained material remains accessible.`);
    const previousNotes = c.notes;
    const selectedNotes = await bridge({ method: 'outline_notes', store: c.store, project_root: c.root,
      id: c.result.outline.id, reference: target.reference });
    if (selectedNotes.revision !== previousNotes.revision) throw new Error('Obsidian associations changed. Refresh the reader before choosing a linked note.');
    const links = selectedNotes.selected_links;
    let existing;
    if (action === 'open_note' || action === 'manage_notes') {
      if (!links.length) throw new Error('No Obsidian note is linked to this exact target. Choose Link an Obsidian note… in the reader.');
      existing = links.length === 1 ? links[0] : await vscode.window.showQuickPick(links.map(n => ({ ...n, description: n.url })), { placeHolder: 'Choose a linked Obsidian note' });
      if (!existing) return;
      if (action === 'open_note') {
        // Revalidate stored URL through the core immediately before dispatch.
        const fresh = await bridge({ method: 'outline_notes', store: c.store, project_root: c.root, id: c.result.outline.id });
        const selected = fresh.links.find(n => n.id === existing.id && n.reference === existing.reference && n.url === existing.url);
        if (!selected) throw new Error('Note association changed or is missing. Refresh the reader and choose it again.');
        const continued=fresh.continuations?.find(n=>n.association===selected.id);
        if(continued) return continuation.open(continued);
        if (!await vscode.env.openExternal(obsidianTarget(vscode, selected.url))) throw new Error('Obsidian could not open the URL. Start Windows Obsidian, then try Open linked note in Obsidian again.');
        vscode.window.setStatusBarMessage('Sent to Obsidian. If it reports a missing note/vault, replace this association using that note’s current Obsidian URL.', 12000);
        return;
      }
    }
    const continued=c.notes?.continuations?.find(n=>n.association===existing?.id);
    const present=continued && [...c.result.outline.annotations,...c.result.outline.regions.flatMap(r=>r.annotations)].some(n=>n.id===continued.annotation);
    if(present) return continuation.manage(c,{annotation:continued.annotation,association:continued.association});
    writable(c);
    let choice = 'Replace linked note';
    if (existing) choice = await vscode.window.showQuickPick(['Replace linked note', 'Remove note link'], { placeHolder: existing.label });
    if (!choice) return;
    let url = null, label = null;
    if (choice !== 'Remove note link') {
      url = await vscode.window.showInputBox({ prompt: 'In Obsidian, open the note to link and run “Copy Obsidian URL for current file”. Paste that URL here to link this MRW target.', value: existing?.url || '', ignoreFocusOut: true });
      if (url === undefined) return;
      label = await vscode.window.showInputBox({ prompt: 'Short title or ID of that Obsidian note (navigation label)', value: existing?.label || '', ignoreFocusOut: true });
      if (label === undefined) return;
    }
    let result;
    try {
      result = await bridge({ method: 'outline_update_note', store: c.store, project_root: c.root, id: c.result.outline.id,
        revision: previousNotes.revision, change: { id: existing?.id || null, reference: existing?.reference || target.reference, url, label } });
    } catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store); throw error; }
    if (result.blocked) { blockedStores.add(c.store); throw new Error(`Obsidian association publication failed: ${result.write_error}. Reload before further private writes.`); }
    await send(c, c.result);
  }
  for (const [command, action] of [['mrw.copyOutlineLink', 'copy_link'], ['mrw.associateObsidianNote', 'associate_note'],
    ['mrw.openObsidianNote', 'open_note'], ['mrw.manageObsidianNotes', 'manage_notes']]) {
    register(command, () => locked(async () => { const picked = await chooseTarget(); if (picked) return companionAction(action, picked.c, picked.target); }));
  }
  async function openExternalLink(value) {
    const target = await relocateRoute(parseExternal(value, vscode.env.uriScheme));
    await bridge({ method: 'outline_parse_reference', reference: target.reference });
    let location;
    for (const folder of vscode.workspace.workspaceFolders || []) {
      if (folder.uri.scheme === 'file' && await fs.realpath(folder.uri.fsPath) === target.project) {
        location = await storage({ document: { uri: folder.uri } }); break;
      }
    }
    if (!location || workspaceRoute(vscode, location.root) !== target.workspace) {
      // Only an explicitly adopted, verified store can translate old routing
      // to this computer. Matching folder names alone never establishes identity.
      location = undefined;
      for (const folder of vscode.workspace.workspaceFolders || []) {
        if (folder.uri.scheme !== 'file') continue;
        const local = await storage({ document: { uri: folder.uri } });
        const match = await bridge({ method: 'artifact_match_reference', reference: target.reference,
          project: target.project, local_root: local.root });
        if (match.matches) { location = local; break; }
      }
      if (!location) return { recovery: target.workspace, link: value };
    }
    const result = await bridge({ method: 'outline_follow_reference', ...{ store: location.store, project_root: location.root }, reference: target.reference });
    const c = await display(result, location.store, location.root, result.reference);
    if (result.document) await openDocument(c, null, result.document);
    return result.reference;
  }
  async function followExternalLink(value) {
    const result = await locked(() => openExternalLink(value));
    if (result?.recovery) {
      // A notification can hide without resolving its promise. Release the
      // reader-action guard before waiting for the user's routing decision.
      const choice = await vscode.window.showWarningMessage(`This MRW link belongs to ${result.recovery}. This window has not resolved its private target. `
        + 'Choose Copy Link and Open Workspace, then run MRW: Open Link from Clipboard. Hidden warnings remain in Notifications.', 'Copy Link and Open Workspace');
      if (choice === 'Copy Link and Open Workspace') {
        await vscode.env.clipboard.writeText(result.link);
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.parse(result.recovery));
      }
      return;
    }
    return result;
  }
  register('mrw.openLinkFromClipboard', async () => {
    const value = (await vscode.env.clipboard.readText()).trim();
    const match = /^\[(?:\\.|[^\\\]])*\]\(([^\s)]+)\)$/u.exec(value);
    const link = match ? match[1] : value;
    if (await handleDocumentUri?.(vscode.Uri.parse(link))) return;
    return followExternalLink(link);
  });
  context.subscriptions.push(vscode.window.registerUriHandler({ handleUri: async uri => {
    try {
      if (!vscode.workspace.isTrusted) throw new Error('Open and trust the intended workspace before following the MRW link.');
      if (await handleDocumentUri?.(uri)) return;
      // VS Code's default serializer escapes the whole query, including its
      // '=' and '&' delimiters. Our payload is already restricted to base64url;
      // preserve those delimiters when passing it to the strict URL parser.
      await followExternalLink(uri.toString(true));
    } catch (error) { void vscode.window.showErrorMessage(`MRW: ${error.message}`); }
  } }));
  async function markdown(editor = vscode.window.activeTextEditor) {
    const document = editor?.document;
    if (!document || document.languageId !== 'markdown' || !['file', 'untitled'].includes(document.uri.scheme)) {
      throw new Error('Focus an ordinary Markdown document in this workspace.');
    }
    if (!checkDocument && document.uri.scheme === 'file' && !vscode.workspace.getWorkspaceFolder(document.uri)) {
      throw new Error('The Markdown document must belong to the current workspace.');
    }
    if (document.uri.scheme === 'file' && checkDocument) await checkDocument(document.uri);
    const location = await storage(editor);
    if (!checkDocument && document.uri.scheme === 'file') {
      const relative = path.relative(location.root, await fs.realpath(document.uri.fsPath));
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('The Markdown document resolves outside this workspace.');
      }
    }
    return { editor, ...location };
  }
  register('mrw.insertOutlineReference', () => locked(async () => {
    const { editor, store, root } = await markdown();
    const document = editor.document, version = document.version, selection = editor.selection;
    const listed = await bridge({ method: 'outline_list', store, project_root: root });
    if (!listed.outlines.length) throw new Error('No saved sources exist for this project.');
    const choices = listed.outlines.map(o => ({ label: o.title || path.basename(o.path),
      description: o.locator || o.path, detail: o.upstream_revision || o.revision.slice(0, 12), id: o.id }));
    const recentSource = recentPassage?.store === store && recentPassage.root === root
      ? choices.find(o => o.id === recentPassage.id) : undefined;
    if (recentSource) choices.unshift({ label: recentPassage.title, description: 'Recently retained passage',
      detail: recentSource.label, recent: true });
    const outline = await vscode.window.showQuickPick(choices, {
      placeHolder: recentSource ? 'Choose a saved source or the recently retained passage' : 'Choose a saved source',
    });
    if (!outline) return;
    const id = outline.recent ? recentPassage.id : outline.id;
    const loaded = await bridge({ method: 'outline_load', store, project_root: root, id });
    let region;
    if (outline.recent) {
      const saved = loaded.outline.regions.find(r => r.id === recentPassage.region);
      if (!sameSpan(saved?.span, recentPassage.span)) {
        recentPassage = undefined;
        throw new Error('The recently retained passage changed. Choose a passage from its saved source.');
      }
      region = saved.id;
    } else {
      const target = await vscode.window.showQuickPick([{ label: 'Whole saved source', region: null },
        ...loaded.outline.regions.map(r => ({ label: r.title,
          description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`, region: r.id }))],
      { placeHolder: 'Choose the whole source or an exact saved passage' });
      if (!target) return;
      region = target.region;
    }
    const result = await bridge({ method: 'outline_reference', store, project_root: root, id,
      revision: loaded.revision, region });
    if (document.isClosed || vscode.window.activeTextEditor !== editor || document.version !== version || !editor.selection.isEqual(selection)) {
      throw new Error('Markdown or cursor changed during selection; no reference was inserted.');
    }
    const link = `[${result.label}](${result.reference})`;
    if (!await editor.edit(edit => edit.insert(selection.active, link), { undoStopBefore: true, undoStopAfter: true })) {
      throw new Error('VS Code could not insert the source or passage link.');
    }
    return { ...result, markdown: link };
  }));
  async function followReference(reference, originEditor, presentation = {}) {
    return locked(async () => {
    const { editor, store, root } = await markdown(originEditor);
    const document = editor.document, version = document.version, selection = editor.selection;
    const result = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
    if (document.isClosed || vscode.window.activeTextEditor !== editor || document.version !== version || !editor.selection.isEqual(selection)) {
      throw new Error('Markdown or cursor changed during navigation; follow the reference again.');
    }
    const c = await display(result, store, root, result.reference, presentation);
    const region = result.outline.regions.find(r => r.id === result.reference.region);
    const part = result.outline.published?.parts?.[region?.id];
    const renderedExact = presentation.reading && result.reference.status === 'unchanged' && part && !region.collapsed &&
      sameSpan(part.span, region.span);
    // Changed/removed associations still open their original pinned text. A
    // current rendered region is used only after the existing resolver accepts it.
    if (result.document && !renderedExact) await openDocument(c, null, result.document);
    return result.reference;
    });
  }
  async function selection(c) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) throw new Error('Select a nonempty passage in the original or retained text.');
    const document = editor.document, version = document.version, range = editor.selection;
    const retained = retainedViews.get(document.uri.toString());
    if (retained) {
      if (retained.id !== c.result.outline.id || retained.revision !== c.result.outline.source.revision ||
          document.isDirty || digest(normalize(document.getText())) !== retained.textRevision) {
        throw new Error('This view no longer supplies this source’s exact retained text. Open its retained source again.');
      }
    } else {
      ordinaryEditor();
      if (document.isDirty) throw new Error('Save or undo source edits before selecting a retained quotation.');
      const source = await sourceSnapshot(document.uri.fsPath);
      if (source.path !== c.result.outline.source.path || source.revision !== c.result.outline.source.revision ||
          normalize(source.text) !== normalize(document.getText())) {
        throw new Error('Select from this source’s exact original or retained source. Changed source is not remapped.');
      }
    }
    if (document.version !== version || !editor.selection.isEqual(range)) throw new Error('Source selection changed during capture.');
    return { start: point(range.start), end: point(range.end) };
  }
  async function selectedRegion(c) {
    if (c.result.outline.regions.some(r => r.id === c.selected)) return c.selected;
    const region = await vscode.window.showQuickPick(c.result.outline.regions.map(r => ({ label: r.title, id: r.id })),
      { placeHolder: 'Choose the passage to annotate' });
    if (!region) throw new Error('Select a passage first.');
    c.selected = region.id; return region.id;
  }
  async function importSource(shortcut, reparse) {
    const registry=await sourcePlugins.load();
    const available=registry.sources.filter(s=>s.enabled&&s.capabilities.savedImport);
    const selected=shortcut?available.find(s=>s.sourceId===shortcut.sourceId):await vscode.window.showQuickPick(available.map(s=>({label:s.name,description:s.sourceId+' · '+s.pluginId+' '+s.pluginVersion,...s})),{placeHolder:'Import from a registered source'});
    if(!selected){if(shortcut)throw new Error('Source plugin unavailable or disabled: '+shortcut.sourceId);return;}
    const {store,root}=await storage();writable({store});
    let prepared;
    if(reparse)prepared=await bridge(request(reparse,'outline_source_reparse'));
    else {
      const input = await vscode.window.showInputBox({
        title: 'Import ' + selected.name,
        prompt: 'Enter a source-qualified identifier or the canonical HTTPS page URL.',
        value: shortcut?.value || '',
        placeHolder: shortcut?.example,
        ignoreFocusOut: true,
      });
      if(input===undefined)return;
      const download=()=>bridge({method:'outline_source_prepare',store,project_root:root,source_id:selected.sourceId,input},{timeout:120000});
      prepared=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'Obtaining '+selected.name+' source',cancellable:false},download);
    }
    const preview=prepared.preview;let section=preview.choices.find(c=>c.id===preview.default);
    if(preview.capabilities.sectionSelection){
      section=await vscode.window.showQuickPick([...preview.choices].sort((a,b)=>(b.id===preview.default)-(a.id===preview.default)).map(c=>({label:c.title,description:c.id===preview.default?'Selected by supplied heading or default':'',...c})),{placeHolder:'Choose Whole page or a heading with its subsections'});
      if(!section)return;
    }
    const destination = await bridge({ method: 'artifact_status' });
    const choice = section.title === 'Whole section' ? 'Import section' : 'Import source';
    const confirm=await vscode.window.showWarningMessage('Import '+preview.attribution.authors+' — '+preview.title+' ('+preview.sourceId+')?\n'
      +'Plugin: '+preview.producer.pluginId+' '+preview.producer.pluginVersion+' · API '+preview.producer.apiVersion+'\n'
      +'Revision: '+(preview.revision.label||'Dated, hashed snapshot')+'\nSHA-256: '+preview.sourceRevision+'\n'
      +'Scope: '+section.title+'\nDestination: '+destination.location+'\nProject: '+root+'\nEarlier citations and annotations are preserved.',{modal:true},choice);
    if(confirm!==choice)return;
    let result;
    try{result=await bridge({method:'outline_source_import',store,project_root:root,ticket:prepared.ticket,section:section.id});}
    catch(error){if(error.code!=='ACTION_REJECTED')blockedStores.add(store);throw error;}
    if(result.blocked){blockedStores.add(store);throw new Error('Source import publication failed: '+result.write_error+'. Existing work and drafts are preserved.');}
    const controller=await display(result,store,root);
    void vscode.window.showInformationMessage(result.reused?'This source revision is already retained. Its annotations and links were kept.':selected.name+' source retained. Reading and annotation work offline.');
    return controller.result;
  }
  register('mrw.importStacksSection',()=>locked(()=>importSource({sourceId:'stacks-project',value:'stacks-project:08ZD'})));
  register('mrw.importKerodonSection',()=>locked(()=>importSource({sourceId:'kerodon',value:'kerodon:0004'})));
  register('mrw.importNlabPage', () => locked(() => importSource({
    sourceId: 'nlab',
    example: 'https://ncatlab.org/nlab/show/adjoint+functor',
  })));
  register('mrw.importClowder', () => locked(() => importSource({
    sourceId: 'clowder',
    example: 'https://clowderproject.com/tag/02HX.html',
  })));
  register('mrw.importSource',()=>locked(()=>importSource()));
  register('mrw.reparseSource',()=>locked(()=>importSource({sourceId:current().result.outline.published?.source_id},current())));
  register('mrw.importObsidianNote', () => locked(async () => {
    const choice = await vscode.window.showQuickPick([
      { label: 'Retain a source copy', kind: 'source', description: 'Retain a copy for reading, passages and annotations' },
      { label: 'Add text to a passage annotation', kind: 'annotation', description: 'Choose a saved passage; up to 16 KiB of note text' },
      { label: 'Insert text into a Markdown document', kind: 'overview', description: 'Insert Markdown at the document cursor; save with Ctrl+S' },
    ], { placeHolder: 'Where should the imported Markdown text go?' });
    if (!choice) return;
    let overview;
    if (choice.kind === 'overview') {
      let editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'markdown' || !['file', 'untitled'].includes(editor.document.uri.scheme)
          || (editor.document.uri.scheme === 'file' && !vscode.workspace.getWorkspaceFolder(editor.document.uri))) {
        const selected = await vscode.window.showOpenDialog({ title: 'Choose a Markdown document for insertion',
          canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { Markdown: ['md', 'markdown'] } });
        if (!selected?.length) return;
        if (selected[0].scheme !== 'file' || !/\.(md|markdown)$/i.test(selected[0].path)) throw new Error('Choose a Markdown document in this workspace.');
        await markdown({ document: { uri: selected[0], languageId: 'markdown' } });
        const doc = await vscode.workspace.openTextDocument(selected[0]);
        await markdown({ document: doc });
        editor = await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });
      }
      await markdown(editor);
      overview = { editor, document: editor.document, version: editor.document.version, selection: editor.selection };
    }
    const destination = choice.kind === 'overview' ? null : await storage(vscode.window.activeTextEditor);
    const selected = await vscode.window.showOpenDialog({ title: 'Import Markdown text', openLabel: 'Import Text',
      canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { Markdown: ['md', 'markdown'] } });
    if (!selected?.length) return;
    const uri = selected[0];
    if (uri.scheme !== 'file' || !/\.(md|markdown)$/i.test(uri.path)) throw new Error('Choose a .md or .markdown note on this workspace host.');
    const savedNote = canonical => {
      if ((vscode.workspace.textDocuments || []).some(d => d.isDirty && d.uri.scheme === 'file'
          && [uri.fsPath, canonical].includes(d.uri.fsPath))) throw new Error('Save the Markdown document’s editor changes before importing its text.');
    };
    savedNote(uri.fsPath);
    const note = await sourceSnapshot(uri.fsPath);
    savedNote(note.path);
    if (!note.text.trim()) throw new Error('The selected note is empty.');
    const unchanged = async () => {
      savedNote(note.path);
      if ((await sourceSnapshot(uri.fsPath)).revision !== note.revision) throw new Error('The note changed during import. Select it again.');
      savedNote(note.path);
    };
    if (choice.kind === 'source') {
      writable(destination);
      let result;
      try { result = await bridge({ method: 'outline_import_note', store: destination.store, project_root: destination.root,
        path: note.path, source_revision: note.revision }); }
      catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(destination.store); throw error; }
      await display(result, destination.store, destination.root);
      vscode.window.setStatusBarMessage(result.reused ? 'MRW: Opened the saved copy of this note.' : 'MRW: Note imported as a saved source.', 6000);
      return result;
    }
    if (choice.kind === 'annotation') {
      if (Buffer.byteLength(note.text, 'utf8') > 16384) throw new Error('A reader annotation holds up to 16 KiB. Import this note as a saved source or into the document.');
      const picked = await chooseTarget(true, destination);
      if (!picked) return;
      await unchanged();
      const saved = await mutate(picked.c, { kind: 'annotation', region: picked.region, id: null, purpose: 'explanation',
        text: note.text, origin: 'unknown', author: null });
      picked.c.panel.reveal(picked.c.panel.viewColumn);
      await picked.c.panel.webview.postMessage({ type: 'publishedFocus', region: picked.region });
      return saved;
    }
    await unchanged();
    const { editor, document, version, selection } = overview;
    if (document.isClosed || document.version !== version || vscode.window.activeTextEditor !== editor || !editor.selection.isEqual(selection)) {
      throw new Error('The document or cursor changed during import. Run import again at the intended location.');
    }
    if (Buffer.byteLength(document.getText(), 'utf8') + Buffer.byteLength(note.text, 'utf8') > 4 * 1024 * 1024) throw new Error('The combined Markdown document exceeds the 4 MiB navigation limit.');
    const applied = await editor.edit(edit => edit.insert(selection.active, note.text), { undoStopBefore: true, undoStopAfter: true });
    if (!applied) throw new Error('The editor declined the note insertion.');
    vscode.window.setStatusBarMessage('MRW: Note inserted into the document. Save with Ctrl+S.', 6000);
  }));
  async function addPassage(c, selected, announce) {
    const change = { kind: 'add_region', ...selected };
    const result = c.panel ? await mutate(c, change) : await writeMutation(c, change);
    const region = result.outline.regions.at(-1);
    c.selected = region.id;
    if (c.panel) await send(c, result);
    if (announce) {
      recentPassage = { store: c.store, root: c.root, id: result.outline.id, region: region.id, title: region.title, span: region.span };
      const filename = path.basename(result.outline.source.path);
      vscode.window.setStatusBarMessage(`MRW: Retained “${region.title}” from ${filename}.`, 6000);
    }
    return result;
  }
  async function retainOriginal(invocation, citation) {
    const {editor,document,version,range}=invocation;
    if(document.isClosed||document.version!==version)throw new Error('The selected source changed before retention.');
    if (document.isDirty) throw new Error('Save the source before creating an exact saved source.');
    const source = await sourceSnapshot(document.uri.fsPath);
    if (document.version !== version || document.isDirty || normalize(source.text) !== normalize(document.getText())) {
      throw new Error('Source changed during capture; save/reload and select it again.');
    }
    const { store, root } = await storage(editor, citation?.root);
    writable({ store });
    if (citation && (source.path !== citation.path || editor !== ordinaryEditor() ||
        document.version !== version || !editor.selection.isEqual(range) || range.isEmpty)) {
      throw new Error('The linked note or selected passage changed. Select the statement again.');
    }
    let result;
    try { result = await bridge({ method: 'outline_create', store, project_root: root, path: source.path, source_revision: source.revision }); }
    catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(store); throw error; }
    checkPublication(store, result);
    return { result, store, root };
  }
  async function createFromSelection(invocation, announce = false) {
    const { range } = invocation;
    const { result, store, root } = await retainOriginal(invocation);
    const c = await display(result, store, root);
    if (!range.isEmpty) {
      await addPassage(c, { start: point(range.start), end: point(range.end) }, announce);
    } else if (announce) {
      vscode.window.setStatusBarMessage(`MRW: Retained ${path.basename(result.outline.source.path)} as a source.`, 6000);
    }
    return c.result;
  }
  register('mrw.createOutline', () => locked(async()=>{const editor=ordinaryEditor();return createFromSelection({editor,document:editor.document,version:editor.document.version,range:editor.selection}, true);}));
  register('mrw.refreshSourceOutline', () => locked(() => refresh(current())));
  register('mrw.openOutline', () => locked(async () => {
    const { store, root } = await storage(vscode.window.activeTextEditor);
    const result = await bridge({ method: 'outline_list', store, project_root: root });
    const picked = await vscode.window.showQuickPick([...result.outlines.map(savedSourceChoice),{label:'Restore saved source…',description:'Open Saved Source Trash',restore:true}], {
      title: 'Saved sources — ' + path.basename(root),
      placeHolder: 'Find a title, author or passage tag (for example, Stacks or 08ZH)',
      matchOnDescription: true, matchOnDetail: true,
    });
    if (!picked) return;
    if (picked.restore) return lifecycle.pickRestore({store,root});
    const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: picked.id });
    return (await display(loaded, store, root)).result;
  }));
  register('mrw.addOutlineRegion', () => locked(async () => {
    const c = current(); const selected = await selection(c);
    const result = await addPassage(c, selected, true);
    c.panel.reveal(c.panel.viewColumn); return result;
  }));
  register('mrw.setOutlineStatement', () => locked(async () => {
    const c = current(), selected = await selection(c), region = await selectedRegion(c);
    const kind = await vscode.window.showQuickPick([{ label: 'Source statement (reader-selected)', kind: 'source_statement' },
      { label: 'Declaration statement (reader-labeled source)', kind: 'declaration_statement' }], { placeHolder: 'Label this exact selected statement' });
    if (kind) { await mutate(c, { kind: 'statement', region, statement_kind: kind.kind, ...selected }); c.panel.reveal(c.panel.viewColumn); }
  }));
  register('mrw.replaceOutlineRegion', () => locked(async () => {
    const c = current(), selected = await selection(c), region = await selectedRegion(c);
    await mutate(c, { kind: 'replace_region', region, ...selected }); c.panel.reveal(c.panel.viewColumn);
  }));
  register('mrw.addOutlineContext', () => locked(async () => {
    const c = current(), selected = await selection(c);
    const choice = await vscode.window.showQuickPick(['hypothesis', 'definition', 'local_assumption', 'cited_result', 'source_reference']
      .map(kind => ({ label: kind.replace(/_/g, ' '), kind })), { placeHolder: 'Keep this source quotation available with collapsed details' });
    if (choice) { await mutate(c, { kind: 'context', context_kind: choice.kind, label: choice.label, ...selected }); c.panel.reveal(c.panel.viewColumn); }
  }));
  register('mrw.replaceOutlineContext', () => locked(async () => {
    const c = current(), editor = vscode.window.activeTextEditor;
    const version = editor?.document.version, range = editor?.selection;
    const selected = await selection(c);
    if (!c.result.outline.contexts.length) throw new Error('This source has no shared context to replace.');
    const choice = await vscode.window.showQuickPick(c.result.outline.contexts.map(item => ({
      label: item.label, description: item.kind.replace(/_/g, ' '), id: item.id
    })), { placeHolder: 'Replace the range of this shared context with the source selection' });
    if (!choice) return;
    if (vscode.window.activeTextEditor !== editor || editor.document.version !== version || !editor.selection.isEqual(range)) {
      throw new Error('Source selection changed during capture; select it again.');
    }
    await selection(c); // Recheck exact source identity after the chooser.
    await mutate(c, { kind: 'replace_context', context: choice.id, ...selected }); c.panel.reveal(c.panel.viewColumn);
  }));
  register('mrw.attachOutlineEvidence', () => locked(async () => {
    const c = current(); writable(c);
    const file = await choosePath('Attach existing UTF-8 evidence or supporting artifact (no tool invocation)');
    if (!file) return;
    const inspected = await bridge({ method: 'outline_inspect_artifact', path: file });
    const kinds = [{ label: 'Supporting artifact (not rechecked)', kind: 'supporting_artifact' },
      { label: 'Supplied declaration statement (not a tactic goal)', kind: 'declaration_statement' }];
    if (inspected.entries.length) kinds.unshift({ label: 'Recorded tactic goal/context (manual association)', kind: 'goal_context' });
    const choice = await vscode.window.showQuickPick(kinds, { placeHolder: 'Describe the supplied record; this creates no checking evidence' });
    if (!choice) return;
    let selected;
    if (choice.kind === 'goal_context') {
      selected = await vscode.window.showQuickPick(inspected.entries.map(e => ({ label: e.label, index: e.index })),
        { placeHolder: 'Manually associate one recorded snapshot; context is availability, not necessary premises' });
      if (!selected) return;
    }
    let result;
    try { result = await bridge(request(c, 'outline_attach', { path: inspected.path, artifact_revision: inspected.revision,
      kind: choice.kind, label: selected?.label || path.basename(file), region: c.selected || null, selector: selected?.index ?? null })); }
    catch (error) { if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store); throw error; }
    await send(c, result); c.panel.reveal(c.panel.viewColumn);
  }));
  const rows = () => [['New Note…', 'mrw.newZettel'], ['Recent notes…', 'mrw.recentNotes'], ['Open document…', 'mrw.openDocument'], ['Choose notes folder…', 'mrw.chooseNotesFolder'],
    ['Follow document link', 'mrw.followDocumentLink'], ['Show backlinks…', 'mrw.showBacklinks'], ['Reopen document', 'mrw.reopenDocument'], ['Show contents', 'mrw.openReadingOutline'],
    ['Open tutorial', 'mrw.openTutorial'],
    ['Return to document', 'mrw.returnToReadingOutline'], ['Import Stacks Project…', 'mrw.importStacksSection'], ['Import Kerodon section…', 'mrw.importKerodonSection'],
    ['Import nLab page…', 'mrw.importNlabPage'], ['Import Clowder…', 'mrw.importClowder'],
    ['Import source…','mrw.importSource'], ['Add source plugin…','mrw.addSourcePlugin'], ['Manage source plugins…','mrw.manageSourcePlugins'], ['Reparse saved source…','mrw.reparseSource'],
    ['Import Markdown text…', 'mrw.importObsidianNote'],
    ['Retain document as source', 'mrw.createOutline'], ['Open saved source…', 'mrw.openOutline'],
    ['Copy source or passage link…', 'mrw.copyOutlineLink'], ['Open link from clipboard', 'mrw.openLinkFromClipboard'],
    ['Link an Obsidian note…', 'mrw.associateObsidianNote'],
    ['Insert source or passage link…', 'mrw.insertOutlineReference'], ['Follow source or passage link at cursor', 'mrw.followOutlineReference'],
    ...(panels.has(active) ? [['Refresh saved source', 'mrw.refreshSourceOutline'],
      ['Add selected passage', 'mrw.addOutlineRegion'], ['Use selection as exact statement', 'mrw.setOutlineStatement'],
      ['Replace selected passage range', 'mrw.replaceOutlineRegion'], ['Keep selected hypothesis / cited result', 'mrw.addOutlineContext'],
      ['Replace shared context with selection…', 'mrw.replaceOutlineContext'], ['Attach recorded evidence…', 'mrw.attachOutlineEvidence']] : [])];
  rows.resolveReferenceIdentities = async references => { const {store,root} = await storage(); return bridge({method:'outline_reference_identities',store,project_root:root,references}); };
  rows.studyPassage = async (reference, root) => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const followed = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
    const { context: selected } = await bridge({ method: 'outline_assistance_context', store, project_root: root, reference });
    const pub = followed.outline.published, bib = followed.outline.source.bibliography;
    const url = pub?.source_id === 'stacks-project' && /^[a-f0-9]{40}$/.test(pub.commit) ? `https://github.com/stacks/stacks-project/blob/${pub.commit}/${pub.source_file}` : bib.reference;
    const part = pub?.parts?.[followed.reference.region];
    return { reference, qualified_id: followed.reference.qualified_id || pub?.qualified_tag, label: part ? `${part.qualified_tag || part.tag} ${part.role} · ${bib.title}` : followed.reference.label, text: selected.text, source_revision: selected.source_revision,
      url, authors: pub?.authors || bib.authors || null, license: pub?.license || null, review: pub ? 'published' : 'awaiting_human_review' };
  };
  rows.selectStudyPassages = async root => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const listed = await bridge({ method: 'outline_list', store, project_root: root }), choices = [];
    for (const item of listed.outlines) {
      const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: item.id });
      for (const region of loaded.outline.regions) choices.push({ label: region.title, description: item.title || item.path,
        id: item.id, revision: loaded.revision, region: region.id, role: loaded.outline.published?.parts?.[region.id]?.role });
    }
    if (!choices.length) throw new Error('Retain a proof passage before preparing a study.');
    const proofs = choices.filter(c => c.role === 'proof');
    const proof = await vscode.window.showQuickPick(proofs.length ? proofs : choices, { placeHolder: 'Choose the retained proof' });
    if (!proof) return;
    const prerequisites = await vscode.window.showQuickPick(choices.filter(c => c !== proof),
      { canPickMany: true, placeHolder: 'Select prerequisite passages to include; no others will be copied' });
    if (!prerequisites) return;
    if (prerequisites.length > 15) throw new Error('Select at most fifteen prerequisites.');
    const result = [];
    for (const selected of [proof, ...prerequisites]) {
      const target = await bridge({ method: 'outline_reference', store, project_root: root,
        id: selected.id, revision: selected.revision, region: selected.region });
      result.push(await rows.studyPassage(target.reference, root));
    }
    return result;
  };
  rows.selectStudyPrerequisites = async (root,existing) => {
    const store=path.join(context.storageUri.fsPath,`outlines-${digest(root)}`),listed=await bridge({method:'outline_list',store,project_root:root}),choices=[];
    for(const item of listed.outlines){const loaded=await bridge({method:'outline_load',store,project_root:root,id:item.id});
      for(const r of loaded.outline.regions)choices.push({label:r.title,description:item.title||item.path,id:item.id,revision:loaded.revision,region:r.id});}
    const selected=await vscode.window.showQuickPick(choices,{canPickMany:true,placeHolder:'Add explicitly selected prerequisite passages'});if(!selected)return null;
    const result=[];for(const choice of selected){const target=await bridge({method:'outline_reference',store,project_root:root,id:choice.id,revision:choice.revision,region:choice.region});
      if(!existing.some(p=>p.reference===target.reference))result.push(await rows.studyPassage(target.reference,root));}
    if(existing.length+result.length>16)throw new Error('Keep at most sixteen selected passages.');return result;
  };
  rows.currentStudyPassage = async root => {
    const c=panels.get(active); if(!c || c.root!==root)return null;
    const target=await bridge(request(c,'outline_reference',{region:c.selected||null}));
    return rows.studyPassage(target.reference,root);
  };
  rows.openBundledNote = (document, revision, bundle) => locked(async () => {
    const { store, root } = await storage(vscode.window.activeTextEditor);
    const source = await sourceSnapshot(document.uri.fsPath);
    if (document.isClosed || document.isDirty || digest(document.getText()) !== revision ||
        normalize(document.getText()) !== normalize(source.text)) {
      throw new Error('The bundled notes changed. Reopen the preview to annotate the current text.');
    }
    writable({ store });
    let result;
    try {
      result = await bridge({ method: 'outline_import_note', store, project_root: root,
        path: source.path, source_revision: source.revision, bundle });
    } catch (error) {
      if (error.code !== 'ACTION_REJECTED') blockedStores.add(store);
      throw error;
    }
    return (await display(result, store, root)).result;
  });
  rows.loadStudyExample = () => locked(async () => {
    const {store,root}=await storage(vscode.window.activeTextEditor);writable({store});
    const source=await sourceSnapshot(path.join(context.extensionPath,'media/study-example.md'));
    const result=await bridge({method:'outline_import_note',store,project_root:root,path:source.path,source_revision:source.revision});
    const target=await bridge({method:'outline_reference',store,project_root:root,id:result.outline.id,revision:result.revision,region:result.outline.regions[0].id});
    return {root,passage:{...await rows.studyPassage(target.reference,root),authors:'Codex companion (OpenAI)',license:'CC0-1.0'}};
  });
  rows.captureStudySelection = async (root,invocation) => {
    const result=await locked(()=>createFromSelection(invocation));
    if(!result)return null;
    const store=path.join(context.storageUri.fsPath,`outlines-${digest(root)}`);
    const target=await bridge({method:'outline_reference',store,project_root:root,id:result.outline.id,revision:result.revision,region:result.outline.regions.at(-1)?.id||null});
    return rows.studyPassage(target.reference,root);
  };
  rows.savedDocuments = {
    async list(token, invokingUri) {
      const controller=new AbortController(),subscription=token?.onCancellationRequested(()=>controller.abort());
      try {
      // Background discovery must never open a workspace-folder picker.
      const folders=vscode.workspace.workspaceFolders || [];
      const folder=(invokingUri && vscode.workspace.getWorkspaceFolder?.(invokingUri)) || (folders.length===1?folders[0]:undefined);
      const home=hostStoragePath(vscode,context.storageUri);
      if (!folder || folder.uri.scheme!=='file' || !home) throw new Error('Use Saved copy… to choose a project.');
      const root=await fs.realpath(folder.uri.fsPath),store=path.join(home,`outlines-${digest(root)}`);
      if(token?.isCancellationRequested)throw new Error('Saved-copy listing cancelled.');
      const result=await bridge({method:'outline_list',store,project_root:root},{signal:controller.signal});
      return result.outlines.map(o => ({ ...savedSourceChoice(o), store, root }));
      } finally { subscription?.dispose(); }
    },
    open: choice => locked(async()=>{
      const loaded=await bridge({method:'outline_load',store:choice.store,project_root:choice.root,id:choice.id});
      return (await display(loaded,choice.store,choice.root)).result;
    }),
  };
  rows.followReference = followReference;
  rows.updateReturnDestinations = () => {
    for (const controller of panels.values()) void controller.panel.webview.postMessage({ type: 'return_destination',
      destination: controller.returnContext?.destination || readingDestination?.(controller.returnContext?.location || null) });
  };
  rows.readPinned = (reference, root) => bridge({ method: 'outline_follow_reference',
    store: path.join(context.storageUri.fsPath, `outlines-${digest(root)}`), project_root: root, reference });
  rows.openAtlasPassage = (reference, root, column, onOpened) => locked(async () => {
    const result = await rows.readPinned(reference, root);
    if (!result.document) throw new Error('The citation must name an exact retained passage.');
    return openDocument({ result }, null, result.document, column, onOpened);
  });
  rows.retainAtlasSelection = (invocation, citation) => locked(async () => {
    const c = await retainOriginal(invocation, citation);
    const { start, end } = invocation.range;
    const result = await addPassage(c, { start: point(start), end: point(end) }, true);
    return bridge(request({ ...c, result }, 'outline_reference', { region: c.selected }));
  });
  rows.followPinned = (reference, root, returnContext) => locked(async () => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const result = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
    const c = await display(result, store, root, result.reference, { reading: true, returnContext });
    if (result.document && result.reference.status !== 'unchanged') await openDocument(c, null, result.document);
    return result.reference;
  });
  return rows;
}

module.exports = { registerOutlines, outlineHtml, normalize, retainedAtlasInput };
