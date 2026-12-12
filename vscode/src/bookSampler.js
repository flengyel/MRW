'use strict';

const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { captureInput, selectedRange, languageOf, passageName, readingStore } = require('./readingOverview');
const { caption, enable, enabled, insertCitation, noteOrigin } = require('./readingCompanions');
const { escape, preview } = require('./atlasPreview');
const { noteIdentity } = require('./noteIdentity');

const BOOK = 'bookSampler';
const RESULT_KINDS = new Set(['theorem', 'lemma', 'proposition', 'corollary']);
const filters = [
  { label: 'Definitions', kind: 'definition' },
  { label: 'Theorems, lemmas, propositions and corollaries', kind: 'theorem' },
  { label: 'Both', kind: 'both' },
];

function indexEntries(input) {
  const { entries, selection } = input.extraction;
  return entries.filter(entry => {
    const span = entry.statement || entry;
    return (entry.kind === 'definition' || RESULT_KINDS.has(entry.kind)) &&
      span.start >= selection.start && span.end <= selection.end;
  }).map(entry => ({
    kind: entry.kind === 'definition' ? 'definition' : 'theorem',
    ...input.passage(entry.statement || entry, passageName(entry)),
  }));
}

function bookHtml(item, pool, nonce) {
  const b = item.book, title = escape(item.label);
  const origin = item.origin === 'transcription' ? 'Reader transcription' : 'Extracted statement';
  const work = [b.title, b.edition, item.locator].filter(Boolean).join(' · ');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body{color:var(--vscode-editor-foreground);background:var(--vscode-editor-background);font:var(--vscode-editor-font-size,14px)/1.5 var(--vscode-font-family);max-width:76ch;margin:2rem auto;padding:0 1rem}
h1{line-height:1.25}p{overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere}button{font:inherit;margin:0 .5em .5em 0;padding:.35em .65em;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent)}button:focus-visible{outline:2px solid var(--vscode-focusBorder)}.origin{color:var(--vscode-descriptionForeground)}
</style></head><body>
<h1>${title}</h1><p>${escape(work)}</p><p class="origin">${origin} · SHA-256 ${b.revision.slice(0, 12)}</p>
${preview(item.statement, languageOf(b.path) || 'markdown', 32768)}
<div aria-label="Book entry actions">
<button type="button" data-action="open">Open in context</button>
${item.page ? '<button type="button" data-action="pdf">Open recorded PDF</button>' : ''}
<button type="button" data-action="insert">Insert link in note…</button>
<button type="button" data-action="copy">Copy passage link</button>
${pool ? '<button type="button" data-action="draw">' + (pool.eligible === 1 ? 'Draw again (1 eligible entry)' : 'Draw again') + '</button>' : ''}
</div>
<script nonce="${nonce}">const api=acquireVsCodeApi();document.addEventListener('click',event=>{const button=event.target.closest('button[data-action]');if(button)api.postMessage(button.dataset.action)});</script></body></html>`;
}

function registerBookSampler({ vscode, context, register, bridge, projectRoot, checkFile, followPinned, openDocument }) {
  let view, busy = false;
  const request = (root, method, fields = {}, options) => bridge({
    method: 'book_' + method, store: readingStore(vscode, context, root, 'books'), project_root: root, ...fields,
  }, options);
  async function bookChoices(root) {
    const { books } = await request(root, 'list');
    if (!books.length) {
      void vscode.window.showInformationMessage('Index a Markdown or LaTeX book or add a PDF passage first.');
      return [];
    }
    return books.map(book => ({ book, label: book.title,
      description: [book.edition || 'Saved file', book.revision.slice(0, 12)].join(' · '),
      detail: book.counts.definition + ' definitions · ' + book.counts.theorem + ' theorems · ' + book.path }));
  }
  const oneBook = async root => {
    const choices = await bookChoices(root);
    if (choices.length) return vscode.window.showQuickPick(choices, {
      title: 'Indexed Works', placeHolder: 'Choose a work revision', matchOnDescription: true, matchOnDetail: true,
    });
  };
  async function chooseEntry(root, book) {
    const { entries } = await request(root, 'entries', { book });
    const choice = await vscode.window.showQuickPick(entries.map(entry => ({ ...entry,
      description: entry.kind + (entry.page === null ? '' : ' · Page ' + entry.page) })),
    { title: 'Indexed Passages', placeHolder: 'Choose a recorded statement', matchOnDescription: true });
    if (choice) return request(root, 'entry', { book, id: choice.id });
  }

  async function draw(root, pool, origin) {
    const { item, eligible } = await request(root, 'draw', { books: pool.books, kind: pool.kind });
    if (!item) {
      void vscode.window.showInformationMessage('No entries match this kind in the selected work revisions.');
      return;
    }
    return present(root, item, { ...pool, eligible }, origin);
  }
  function present(root, item, pool, origin) {
    if (!view) {
      const panel = vscode.window.createWebviewPanel('mrw.bookSample', 'Book Sample', vscode.ViewColumn.Active,
        { enableScripts: true, localResourceRoots: [] });
      const owner = { panel };
      view = owner;
      const disposables = [];
      disposables.push(panel.onDidDispose(() => {
        if (view === owner) view = undefined;
        for (const d of disposables.splice(0)) d?.dispose?.();
      }));
      disposables.push(panel.webview.onDidReceiveMessage(async action => {
        if (busy || view !== owner) return;
        busy = true;
        try {
          if (!enabled(vscode, BOOK)) throw Error('Enable Book Sampler to use its actions.');
          const { root, item, pool, origin } = owner;
          const identity = { book: item.book.id, id: item.id };
          const link = '[' + caption([item.label, item.book.title, item.book.edition, item.locator].filter(Boolean).join(' · ')) +
            '](' + item.reference + ')';
          if (action === 'draw' && pool) await draw(root, pool, origin);
          else if (action === 'copy') await vscode.env.clipboard.writeText(link);
          else if (action === 'insert') await insertCitation(vscode, link, origin, checkFile, async doc => {
            if (await projectRoot({ document: doc }) !== root) throw Error('Choose a note in the same MRW project.');
          });
          else if (action === 'open') await followPinned(item.reference, root, {
            destination: { label: 'Return to Book Sample', detail: item.label },
            open: () => owner.panel.reveal(owner.panel.viewColumn), release() {},
          });
          else if (action === 'pdf' && item.page !== null) {
            const current = await request(root, 'open_pdf', identity);
            if (await openDocument(vscode.Uri.file(current.path))) {
              vscode.window.setStatusBarMessage?.(current.locator + ' · MRW: Return to Book Sample', 8000);
            }
          }
        } catch (error) { void vscode.window.showErrorMessage('MRW: ' + error.message); }
        finally { busy = false; }
      }));
    }
    Object.assign(view, { root, item, pool, origin });
    view.panel.title = 'Book Sample · ' + item.book.title;
    view.panel.webview.html = bookHtml(item, pool, randomBytes(18).toString('hex'));
    view.panel.reveal(view.panel.viewColumn);
    return item;
  }
  context.subscriptions.push({ dispose() { view?.panel.dispose?.(); view = undefined; } });

  async function sourceDocument(editor) {
    const active = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri || editor?.document.uri;
    const here = active?.scheme === 'file' && languageOf(active.path);
    const choices = [ ...(here ? [{ label: 'Current document', uri: active }] : []),
      { label: 'Choose a Markdown or LaTeX file…' } ];
    const choice = here ? await vscode.window.showQuickPick(choices, {
      title: 'Index Book Text', placeHolder: 'Choose the work to index',
    }) : choices[0];
    if (!choice) return;
    const uri = choice.uri || (await vscode.window.showOpenDialog({
      title: 'Choose book text', canSelectMany: false, canSelectFiles: true,
      filters: { 'Markdown or LaTeX': ['md', 'markdown', 'tex'] },
    }))?.[0];
    if (uri) return vscode.workspace.openTextDocument(uri);
  }

  async function index(editor) {
    const doc = await sourceDocument(editor);
    if (!doc) return;
    const input = await captureInput(doc, selectedRange(editor, doc));
    const entries = indexEntries(input);
    if (!entries.length) throw Error('No complete named definitions or theorems were found in the selected text.');
    const edition = await vscode.window.showInputBox({ title: 'Work edition', placeHolder: 'Edition or version (optional)' });
    if (edition === undefined) return;
    const root = await projectRoot({ document: doc });
    if (!input.visible()) throw Error('The source changed. Index its current revision.');
    const result = await request(root, 'index', { path: input.path, source_revision: input.source_revision,
      selection: input.selection, title: noteIdentity(doc, { headingFallback: true }).title || path.basename(doc.uri.path),
      edition: edition.trim(), entries }, { timeout: 120000 });
    void vscode.window.showInformationMessage(result.book.title + ' · added ' + result.added + ' entries');
    return result;
  }

  async function pdf(editor) {
    const statement = editor && !editor.selection.isEmpty ? editor.document.getText(editor.selection) : '';
    const uri = (await vscode.window.showOpenDialog({ title: 'Choose a PDF edition',
      canSelectMany: false, canSelectFiles: true, filters: { PDF: ['pdf'] } }))?.[0];
    if (!uri) return;
    if (uri.scheme !== 'file') throw Error('Choose a local PDF.');
    const kind = await vscode.window.showQuickPick(filters.slice(0, 2), { placeHolder: 'Choose the kind of passage' });
    if (!kind) return;
    const locator = await vscode.window.showInputBox({ title: 'PDF edition and page', placeHolder: 'Edition | page as printed or shown in the viewer',
      validateInput: value => /^\s*[^|]+\|[^|]+$/u.test(value) && value.split('|').every(part => part.trim()) ? undefined : 'Enter edition | page' });
    if (!locator || !locator.includes('|')) return;
    const [edition, page] = locator.split('|').map(value => value.trim());
    const label = await vscode.window.showInputBox({ title: 'PDF passage title', placeHolder: 'Name or printed number of the result' });
    if (!label?.trim()) return;
    const exact = statement || await vscode.window.showInputBox({ title: 'Reader Transcription', placeHolder: 'Paste the statement and its hypotheses' });
    if (!exact?.trim()) return;
    const root = await projectRoot({ document: { uri } });
    const result = await request(root, 'pdf_add', { path: uri.fsPath, title: path.basename(uri.fsPath, '.pdf'),
      edition, page, label: label.trim(), kind: kind.kind, statement: exact }, { timeout: 120000 });
    void vscode.window.showInformationMessage(result.book.title + ' · page ' + page + ' · added ' + result.added + ' entries');
    return result;
  }

  async function browse(root, origin, editor, correct) {
    const choice = await oneBook(root);
    if (!choice) return;
    const item = await chooseEntry(root, choice.book.id);
    if (!item) return;
    if (!correct) return present(root, item, undefined, origin);
    const actions = filters.slice(0, 2).map(value => ({ ...value, label: 'Classify as ' + (value.kind === 'definition' ? 'definition' : 'theorem') }));
    if (item.page === null && editor?.document.uri.fsPath === item.book.path &&
        selectedRange(editor, editor.document)) actions.push({ label: 'Use the current selection as the statement', kind: item.kind, boundary: true });
    const action = await vscode.window.showQuickPick(actions, { title: 'Correct Book Entry', placeHolder: item.label });
    if (!action) return;
    let boundary = null;
    if (action.boundary) {
      const range = selectedRange(editor, editor.document);
      if (!range) throw Error('Select the statement in the original source.');
      const input = await captureInput(editor.document, range);
      if (input.source_revision !== item.book.revision) throw Error('Select the statement in the recorded edition.');
      const span = input.selection === null ? range : { start: 0, end: input.text.length };
      const { start, end } = input.passage(span, item.label);
      boundary = { path: input.path, selection: input.selection, start, end };
    }
    const saved = await request(root, 'correct', { book: item.book.id, id: item.id, entry_revision: item.entry_revision, kind: action.kind, boundary });
    return present(root, saved, undefined, origin);
  }

  register('mrw.bookSampler', async () => {
    if (busy) return;
    busy = true;
    try {
      if (!await enable(vscode, BOOK, 'Book Sampler')) return;
      const editor = vscode.window.activeTextEditor, origin = noteOrigin(vscode);
      const pick = await vscode.window.showQuickPick([
        { label: 'Draw a definition or theorem…', action: 'draw' },
        { label: 'Browse indexed passages…', action: 'browse' },
        { label: 'Index a book or chapter…', action: 'index' },
        { label: 'Add a PDF passage…', action: 'pdf' },
        { label: 'Correct an indexed entry…', action: 'correct' },
      ], { title: 'Book Sampler', placeHolder: 'Choose an action' });
      if (!pick) return;
      if (pick.action === 'index') return await index(editor);
      if (pick.action === 'pdf') return await pdf(editor);
      const root = await projectRoot(editor);
      if (pick.action !== 'draw') return await browse(root, origin, editor, pick.action === 'correct');
      const choices = await bookChoices(root);
      if (!choices.length) return;
      const works = await vscode.window.showQuickPick(choices, { title: 'Draw from Work Revisions',
        canPickMany: true, placeHolder: 'Select one or more indexed works', matchOnDescription: true });
      if (!works?.length) return;
      const filter = await vscode.window.showQuickPick(filters, { placeHolder: 'Choose eligible kinds of statement' });
      if (filter) return await draw(root, { books: works.map(choice => choice.book.id), kind: filter.kind }, origin);
    } finally { busy = false; }
  });
  register('mrw.returnToBookSample', () => {
    if (!view) throw Error('Open a book sample first.');
    view.panel.reveal(view.panel.viewColumn);
  });
}

module.exports = { registerBookSampler, indexEntries, bookHtml };
