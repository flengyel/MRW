'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { registerAtlas } = require('../src/atlas');
const { createAtlas } = require('../src/atlasModel');
const { extractAtlasText } = require('../src/atlasText');
const { digest } = require('../src/navigation');

async function harness(t, atlasActions = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'mrw-atlas-editor-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const root = path.join(home, 'workspace');
  const outside = path.join(home, 'external');
  await fs.mkdir(root);
  await fs.mkdir(outside);

  const handlers = new Map(), providers = new Map(), docs = new Map();
  const calls = [], errors = [], panels = [], publications = [];
  const writes = { allowed: false };
  let custom;
  const uri = file => ({
    scheme: 'file', fsPath: file, path: file,
    toString: () => 'file:' + file,
  });
  const api = {
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: uri(root) }],
      textDocuments: [],
      getWorkspaceFolder: () => ({ uri: uri(root) }),
      registerTextDocumentContentProvider(scheme, provider) {
        providers.set(scheme, provider);
        return { dispose() {} };
      },
      async openTextDocument(value) {
        calls.push(['openTextDocument', value]);
        const key = value.toString();
        if (docs.has(key)) return docs.get(key);
        const text = value.scheme === 'mrw-atlas-source'
          ? providers.get(value.scheme).provideTextDocumentContent(value)
          : await fs.readFile(value.fsPath, 'utf8');
        const doc = {
          uri: value,
          getText: () => text,
          positionAt(offset) {
            const lines = text.slice(0, offset).split('\n');
            return { line: lines.length - 1, character: lines.at(-1).length };
          },
          offsetAt(position) {
            const prior = text.split('\n').slice(0, position.line);
            return prior.reduce((n, line) => n + line.length + 1, 0) + position.character;
          },
        };
        docs.set(key, doc);
        api.workspace.textDocuments.push(doc);
        return doc;
      },
    },
    window: {
      registerCustomEditorProvider(id, provider, options) {
        custom = { id, provider, options };
        return { dispose() {} };
      },
      onDidChangeTextEditorSelection: () => ({ dispose() {} }),
      showErrorMessage: message => errors.push(message),
      async showTextDocument(doc, options) {
        calls.push(['showTextDocument', doc, options]);
        const selection = options.selection && { ...options.selection, active: options.selection.end, isEmpty: false };
        const editor = { document: doc, selection, revealRange() {} };
        api.window.activeTextEditor = editor;
        return editor;
      },
      createWebviewPanel() {
        const created = panel();
        panels.push(created);
        return created;
      },
    },
    commands: { executeCommand: async (...args) => calls.push(args) },
    Uri: {
      file: uri,
      parse: value => ({
        scheme: value.split(':')[0], fsPath: value.slice(5), path: value.slice(5),
        toString: () => value,
      }),
      from: value => ({ ...value, toString: () => value.scheme + ':' + value.authority + value.path }),
    },
    Range: class Range {
      constructor(start, end) { Object.assign(this, { start, end }); }
    },
    ViewColumn: { Active: 1 },
    TextEditorRevealType: { InCenterIfOutsideViewport: 1 },
  };
  const context = { subscriptions: [], extensionPath: path.resolve(__dirname, '..') };
  const controller = registerAtlas({
    vscode: api, context, ...atlasActions,
    register: (id, fn) => handlers.set(id, fn),
    bridge: async request => {
      assert.ok(writes.allowed, 'Opening must not call bridge');
      assert.equal(request.method, 'atlas_publish');
      assert.equal(request.project_root, root);
      await fs.writeFile(request.path, request.text, { flag: 'wx' });
      publications.push(request);
      return { path: request.path };
    },
    projectRoot: async () => assert.fail('Automatic opening must not select a workspace'),
    choosePath: async () => undefined,
  });
  function panel() {
    let receive;
    const disposes = [];
    return {
      viewColumn: 1,
      webview: {
        options: {},
        onDidReceiveMessage(fn) {
          receive = fn;
          return { dispose() { receive = undefined; } };
        },
      },
      reveal: () => calls.push(['reveal']),
      onDidDispose: fn => disposes.push(fn),
      receive: message => receive?.(message),
      dispose: () => disposes.forEach(fn => fn()),
    };
  }
  const text = '## Lemma A {#a}\n\nA premise.\n\n## Theorem B {#b}\n\nA conclusion uses [A](#a).\n';
  const record = {
    ...createAtlas({
      source: {
        title: 'Fixture', uri: 'file:/never-read-source.tex', text,
        language: 'markdown', revision: digest(text),
      },
      extraction: extractAtlasText(text, 'markdown'),
    }),
    id: randomUUID(), graphs: {},
    previous: { id: randomUUID(), file: 'previous.mrw-atlas.json' },
  };
  return { home, root, outside, record, api, custom, handlers, calls, errors, controller, panel, uri, panels, publications, writes };
}

test('native custom editor renders a saved atlas without publishing or choosing a workspace', async t => {
  const h = await harness(t);
  const file = path.join(h.root, 'sample.mrw-atlas.json');
  await fs.writeFile(file, JSON.stringify(h.record));
  const before = await fs.readFile(file);
  assert.equal(h.custom.id, 'mrw.atlasEditor');
  assert.equal(h.custom.options.supportsMultipleEditorsPerDocument, false);

  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const c = await h.custom.provider.resolveCustomEditor(document, panel, {});
  assert.equal(c.readOnly, false);
  assert.equal(c.panel, panel);
  assert.equal(h.panels.length, 0, 'Native resolution uses the supplied panel');
  assert.match(panel.webview.html, /Proof map/);
  assert.match(panel.webview.html, /data-type="saveAtlas"/);
  assert.equal(h.calls.length, 0);
  assert.deepEqual(await fs.readFile(file), before);

  await h.handlers.get('mrw.openAtlas')(h.uri(file));
  assert.ok(h.calls.some(call => call[0] === 'reveal'));
  assert.equal(h.errors.length, 0);
});

test('the saved LaTeX atlas filters results in its panel and toggles prose without rewriting the record', async t => {
  const h = await harness(t);
  const text = String.raw`\newtheorem{theorem}{Theorem}
\begin{document}
\section{Context}
Original explanatory passage for the atlas.

\begin{theorem}\label{thm:result}
A retained statement.
\end{theorem}
\end{document}`;
  const record = { ...createAtlas({
    source: { title: 'Fixture', uri: 'file:/never-read-source.tex', text, language: 'latex', revision: digest(text) },
    extraction: extractAtlasText(text, 'latex'),
  }), id: randomUUID() };
  const file = path.join(h.outside, 'source.mrw-atlas.json');
  const saved = JSON.stringify(record);
  await fs.writeFile(file, saved);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const c = await h.custom.provider.resolveCustomEditor(document, panel, {});
  assert.equal(c.readOnly, true);
  assert.match(panel.webview.html, /data-readable="0\.75"/);
  assert.match(panel.webview.html, /Theorem 1/);
  assert.match(panel.webview.html, /Show prose/);
  assert.doesNotMatch(panel.webview.html, /Original explanatory passage/);
  await panel.receive({ type: 'selectView', view: 'list' });
  await panel.receive({ type: 'toggleProse' });
  assert.match(panel.webview.html, /aria-pressed="true" data-type="toggleProse">Hide prose/);
  assert.match(panel.webview.html, /Original explanatory passage/);
  await panel.receive({ type: 'toggleProse' });
  assert.doesNotMatch(panel.webview.html, /Original explanatory passage/);
  assert.equal(await fs.readFile(file, 'utf8'), saved);
  assert.deepEqual(h.errors, []);
});

test('external atlas stays read-only, uses only captured evidence and preserves Return', async t => {
  const h = await harness(t);
  const file = path.join(h.outside, 'external.mrw-atlas.json');
  h.record.graphs = { [h.record.components[0].id + ':0']: 'missing.mrw-proof.json' };
  await fs.writeFile(file, JSON.stringify(h.record));
  const before = await fs.readFile(file), names = await fs.readdir(h.outside);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const c = await h.custom.provider.resolveCustomEditor(document, panel, {});
  assert.equal(c.readOnly, true);
  assert.equal(c.root, null);
  for (const type of ['saveAtlas', 'regenerate', 'edit', 'openPrevious', 'openGraph', 'openOriginal', 'copyHandoff', 'startDraft', 'importProposal']) {
    assert.ok(!panel.webview.html.includes('data-type="' + type + '"'));
  }

  const entry = c.atlas.extraction.entries[0];
  await panel.receive({ type: 'selectComponent', component: entry.id });
  assert.match(panel.webview.html, /Passages/);
  assert.doesNotMatch(panel.webview.html, /data-change="component"|Copy handoff|Write an outline|Open proof outline/);
  await panel.receive({
    type: 'edit',
    change: { type: 'component', component: entry.id, fields: { title: 'Disallowed' } },
  });
  assert.equal(c.atlas.components[0].title, h.record.components[0].title);

  await panel.receive({ type: 'openSource', entry: entry.id, part: 'entry' });
  assert.equal(h.calls.find(call => call[0] === 'showTextDocument')[2].preview, false);
  assert.ok(!h.calls.some(call => call[0] === 'workbench.action.keepEditor'));
  assert.ok(await h.controller.returnFromCapture());
  await panel.receive({ type: 'return' });
  assert.ok(h.calls.filter(call => call[0] === 'openTextDocument').every(call => call[1].scheme === 'mrw-atlas-source'));
  assert.deepEqual(await fs.readFile(file), before);
  assert.deepEqual(await fs.readdir(h.outside), names);
  assert.equal(h.errors.length, 0);
});

test('bad direct open has inline error, Text Editor route and retry after correction', async t => {
  const h = await harness(t);
  const file = path.join(h.root, 'broken.mrw-atlas.json');
  await fs.writeFile(file, '{ invalid JSON <script>');
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  await h.custom.provider.resolveCustomEditor(document, panel, {});
  assert.match(panel.webview.html, /Could not open this atlas/);
  assert.match(panel.webview.html, /data-type="retryOpen"/);
  assert.match(panel.webview.html, /data-type="openAsText"/);
  assert.equal(h.errors.length, 0);

  await panel.receive({ type: 'openAsText' });
  assert.deepEqual(h.calls.at(-1).slice(0, 3), ['vscode.openWith', document.uri, 'default']);
  await fs.writeFile(file, JSON.stringify(h.record));
  await panel.receive({ type: 'retryOpen' });
  assert.match(panel.webview.html, /Proof map/);
  assert.doesNotMatch(panel.webview.html, /Could not open this atlas/);
});

test('Open Mathematical Atlas command uses native editor routing when registered', async t => {
  const h = await harness(t);
  const file = path.join(h.outside, 'sample.mrw-atlas.json');
  await fs.writeFile(file, JSON.stringify(h.record));
  await h.handlers.get('mrw.openAtlas')(h.uri(file));
  const call = h.calls.at(-1);
  assert.equal(call[0], 'vscode.openWith');
  assert.equal(call[1].fsPath, file);
  assert.equal(call[2], 'mrw.atlasEditor');
});


test('switching from the 08ZE component opens the wrapped 08ZH Blueprint', async t => {
  const h = await harness(t);
  const text = await fs.readFile(path.join(__dirname, '../../tests/fixtures/stacks/topology.tex'), 'utf8');
  const start = text.indexOf('\\begin{lemma}\n\\label{lemma-fibre-product-closed}');
  const end = text.indexOf('\\end{proof}', start) + '\\end{proof}'.length;
  const file = path.join(h.root, 'hausdorff.mrw-atlas.json');
  const record = {
    ...createAtlas({
      source: { title: 'Hausdorff spaces', uri: 'file:///topology.tex', text, language: 'latex', revision: digest(text) },
      extraction: extractAtlasText(text, 'latex', { start, end }),
    }),
    id: randomUUID(),
  };
  await fs.writeFile(file, JSON.stringify(record));
  const original = await fs.readFile(file);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const current = await h.custom.provider.resolveCustomEditor(document, panel, {});
  assert.equal(current.diagram.nodes.length, 2);

  const viewport = { width: 570, height: 540 };
  await panel.receive({ type: 'fitDiagramLayout', view: 'map', ...viewport });
  const lemma = record.extraction.entries.find(entry => entry.label === 'lemma-Hausdorff');
  await panel.receive({ type: 'selectComponent', component: lemma.id });
  await panel.receive({ type: 'selectView', view: 'blueprint' });
  assert.equal(current.component, undefined);
  assert.equal(current.diagram.nodes.length, 4);
  assert.equal(new Set(current.diagram.nodes.map(node => node.y)).size, 2);
  assert.match(panel.webview.html, /id="atlas-view-blueprint" aria-pressed="true"/);

  const proof = current.diagram.nodes.find(node => node.entryId === lemma.id && node.part === 'proof');
  await panel.receive({ type: 'selectNode', node: proof.id });
  assert.equal(current.diagram.selected, proof.id);
  assert.match(panel.webview.html, /data-part="proof"/);
  assert.match(panel.webview.html, /<math\b/);
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(h.errors, []);
});

test('saving from a native atlas preserves its opened revision and continues a separate successor', async t => {
  const h = await harness(t);
  const file = path.join(h.root, 'original.mrw-atlas.json');
  await fs.writeFile(file, JSON.stringify(h.record));
  const originalBytes = await fs.readFile(file);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const original = await h.custom.provider.resolveCustomEditor(document, panel, {});
  const component = original.atlas.components[0];
  await panel.receive({ type: 'selectComponent', component: component.id });
  await panel.receive({
    type: 'edit',
    change: { type: 'component', component: component.id, fields: { title: 'A developed successor' } },
  });
  assert.equal(original.unsaved, true);
  assert.equal(original.atlas.components[0].title, 'A developed successor');

  h.writes.allowed = true;
  await panel.receive({ type: 'saveAtlas' });
  assert.equal(h.publications.length, 1);
  assert.equal(h.panels.length, 1);
  const saved = h.publications[0];
  const successor = JSON.parse(await fs.readFile(saved.path, 'utf8'));
  assert.notEqual(saved.path, file);
  assert.equal(successor.previous.file, path.basename(file));
  assert.equal(successor.components[0].title, 'A developed successor');
  assert.equal(original.file, file);
  assert.equal(original.atlas.components[0].title, component.title);
  assert.equal(original.unsaved, false);
  assert.deepEqual(await fs.readFile(file), originalBytes);
  assert.match(h.panels[0].webview.html, /A developed successor/);

  await h.panels[0].receive({ type: 'openPrevious' });
  assert.equal(original.atlas.components[0].title, component.title);
  assert.match(panel.webview.html, /This|Fixture|Lemma A/);
  assert.ok(!panel.webview.html.includes('<h1 id="atlas-heading" tabindex="-1">A developed successor'));
  assert.deepEqual(await fs.readFile(file), originalBytes);
  assert.equal(h.errors.length, 0);
});

test('a numbered equation link opens retained text from a 0.23.61 atlas without changing its bytes', async t => {
  const h = await harness(t);
  const text = String.raw`\newtheorem{theorem}{Theorem}
\begin{equation}\label{eq:target}x=x\end{equation}
\begin{theorem}\label{thm:result}By \eqref{eq:target}, the claim follows.\end{theorem}
`;
  const extraction = extractAtlasText(text, 'latex');
  const equation = extraction.entries.find(entry => entry.label === 'eq:target');
  const theorem = extraction.entries.find(entry => entry.label === 'thm:result');
  for (const entry of extraction.entries) delete entry.labelNumbers;
  delete equation.printedNumber;
  delete equation.printedTitle;
  const record = { ...createAtlas({ source: {
    title: 'Prior capture', uri: 'file:///capture.tex', text, language: 'latex', revision: digest(text),
  }, extraction }), id: randomUUID() };
  const file = path.join(h.root, 'prior.mrw-atlas.json');
  await fs.writeFile(file, JSON.stringify(record));
  const original = await fs.readFile(file);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  await h.custom.provider.resolveCustomEditor(document, panel, {});
  await panel.receive({ type: 'selectComponent', component: theorem.id });
  const [, type, entry, part] = /<a class="atlas-inline-reference"[^>]+data-type="([^"]+)" data-entry="([^"]+)" data-part="([^"]+)">\(1\)<\/a>/
    .exec(panel.webview.html);
  await panel.receive({ type, entry, part });
  const [, exactDocument, options] = h.calls.findLast(call => call[0] === 'showTextDocument');
  assert.equal(exactDocument.uri.scheme, 'mrw-atlas-source');
  assert.equal(exactDocument.getText().slice(
    exactDocument.offsetAt(options.selection.start), exactDocument.offsetAt(options.selection.end)),
  String.raw`\begin{equation}\label{eq:target}x=x\end{equation}`);
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(h.errors, []);
});

test('a saved successor that fails to open leaves the current atlas correction available', async t => {
  const h = await harness(t);
  const file = path.join(h.root, 'original.mrw-atlas.json');
  await fs.writeFile(file, JSON.stringify(h.record));
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  const original = await h.custom.provider.resolveCustomEditor(document, panel, {});
  const component = original.atlas.components[0].id;
  await panel.receive({
    type: 'edit',
    change: { type: 'component', component, fields: { title: 'Keep this correction' } },
  });
  h.writes.allowed = true;
  h.api.window.createWebviewPanel = () => { throw new Error('Viewer unavailable'); };
  await panel.receive({ type: 'saveAtlas' });
  assert.equal(h.publications.length, 1);
  assert.equal(original.file, file);
  assert.equal(original.unsaved, true);
  assert.equal(original.atlas.components[0].title, 'Keep this correction');
  assert.match(h.errors[0], /Saved .*but its viewer could not open/);
});

test('regenerating an unchanged LaTeX atlas keeps deliberate front matter and uses fresh printed labels', async t => {
  const h = await harness(t);
  h.api.window.visibleTextEditors = [];
  const file = path.join(h.root, 'article.tex');
  const auxiliary = path.join(h.root, 'article.aux');
  const text = String.raw`\newtheorem{theorem}{Theorem}
\begin{document}
\maketitle
\begin{abstract}
A summary meant for the title page.
\end{abstract}

\section{Results}
\begin{theorem}\label{thm:result}
A retained statement.
\end{theorem}
\end{document}`;
  const source = { title: 'Article', uri: h.uri(file).toString(), text, language: 'latex', revision: digest(text) };
  await fs.writeFile(file, text);
  await fs.writeFile(auxiliary, String.raw`\newlabel{thm:result}{{17}{1}}`);
  await fs.utimes(file, 1000, 1000);
  await fs.utimes(auxiliary, 1100, 1100);

  for (const explicit of [false, true]) {
    const selection = explicit ? { start: 0, end: text.length } : undefined;
    const record = { ...createAtlas({ source, extraction: extractAtlasText(text, 'latex', selection) }),
      id: randomUUID() };
    const savedFile = path.join(h.root, (explicit ? 'selected' : 'implicit') + '.mrw-atlas.json');
    const original = JSON.stringify(record);
    await fs.writeFile(savedFile, original);
    const saved = await h.custom.provider.openCustomDocument(h.uri(savedFile), {}, {});
    const panel = h.panel();
    await h.custom.provider.resolveCustomEditor(saved, panel, {});
    await panel.receive({ type: 'regenerate' });
    const successor = h.panels.at(-1);
    assert.ok(successor);
    await successor.receive({ type: 'selectView', view: 'list' });
    assert.match(successor.webview.html, />Theorem 17<\/button>/);
    assert.equal(successor.webview.html.includes('>Abstract</button>'), explicit);
    assert.equal(await fs.readFile(savedFile, 'utf8'), original);
  }
  assert.deepEqual(h.errors, []);
});

test('atlas comparison hands off the selected pinned statement and leaves the atlas untouched', async t => {
  const captured = [];
  const h = await harness(t, { compareWithLean: async input => captured.push(input) });
  const file = path.join(h.root, 'sample.mrw-atlas.json');
  const text = String.raw`\newtheorem{theorem}{Theorem}
\begin{theorem}The retained statement.\end{theorem}
\begin{proof}A separate proof.\end{proof}
`;
  const record = { ...createAtlas({
    source: { title: 'Paper', uri: 'file:///paper.tex', language: 'latex', text, revision: digest(text) },
    extraction: extractAtlasText(text, 'latex'),
  }), id: randomUUID() };
  const original = JSON.stringify(record);
  await fs.writeFile(file, original);
  const document = await h.custom.provider.openCustomDocument(h.uri(file), {}, {});
  const panel = h.panel();
  await h.custom.provider.resolveCustomEditor(document, panel, {});
  const theorem = record.extraction.entries.find(entry => entry.kind === 'theorem');
  await panel.receive({type: 'selectComponent', component: theorem.id});
  assert.match(panel.webview.html, /Compare with Lean declaration…/);
  await panel.receive({type: 'compareLean', component: theorem.id, entry: theorem.id,
    source: {text: 'Message data cannot replace the retained statement.'}});
  assert.equal(captured.length, 1);
  const {root, source} = captured[0];
  assert.equal(root, h.root);
  assert.equal(source.text, record.source.text);
  assert.equal(source.revision, record.source.revision);
  assert.equal(source.start, theorem.statement.start);
  assert.equal(source.end, theorem.statement.end);
  assert.equal(await fs.readFile(file, 'utf8'), original);
  assert.deepEqual(h.errors, []);
});

test('the second atlas citation keeps its selected note passage and exact Return after reopening', async t => {
  const criterion = 'Hausdorffness is equivalent to closedness of the diagonal.';
  const originalNote = '## Closed diagonal\n\n' + criterion + '\n';
  const link = '[closed diagonal](separation.md#closed-diagonal)';
  const given = '## Lemma. Closed fiber products\n\n### Proof\n\nConsider ' + link + '.\n\nApply ' + link + '.\n';
  const fingerprint = digest(originalNote);
  const pin = 'mrw-outline:v1/' + 'a'.repeat(64) + '/' + randomUUID() + '/' + fingerprint + '/' + randomUUID() +
    '/3.0-3.' + criterion.length;
  let notePath, target, h, shownRetained, finishOpen;
  const retainedReady = new Promise(resolve => { shownRetained = resolve; });
  const finishedOpening = new Promise(resolve => { finishOpen = resolve; });
  const actions = [];
  h = await harness(t, {
    async resolveAtlasNote(source, destination) {
      actions.push(['follow', source.fsPath, destination]);
      const current = await fs.readFile(notePath, 'utf8').catch(() => undefined);
      if (!current) throw new Error('The linked document is missing.');
      target = await h.api.workspace.openTextDocument(h.uri(notePath));
      return { document: target, version: target.version, heading: { start: 0, end: 18 },
        path: notePath, async check() { await fs.access(notePath); } };
    },
    async retainAtlasSelection(invocation, scope) {
      actions.push(['retain', scope]);
      assert.equal(scope.path, notePath);
      assert.equal(scope.root, h.root);
      assert.equal(invocation.document.getText().slice(invocation.document.offsetAt(invocation.range.start),
        invocation.document.offsetAt(invocation.range.end)), criterion);
      return { reference: pin };
    },
    async openAtlasPassage(reference, root, viewColumn, onOpened) {
      actions.push(['openRetained', reference]);
      assert.equal(reference, pin);
      assert.equal(root, h.root);
      const uri = h.api.Uri.from({ scheme: 'mrw-record', authority: 'retained', path: '/separation.md' });
      const document = { uri, getText: () => criterion };
      await h.api.window.showTextDocument(document, { viewColumn });
      onOpened(uri);
      shownRetained();
      await finishedOpening;
    },
  });
  notePath = path.join(h.root, 'separation.md');
  const origin = path.join(h.root, 'products.md');
  await fs.writeFile(notePath, originalNote);
  await fs.writeFile(origin, given);
  const atlasFile = h.uri(path.join(h.root, 'original.mrw-atlas.json'));
  const legacy = { ...createAtlas({ source: { uri: h.uri(origin).toString(), language: 'markdown',
    title: 'Fiber products', text: given, revision: digest(given) }, extraction: extractAtlasText(given, 'markdown') }),
    id: randomUUID() };
  await fs.writeFile(atlasFile.fsPath, JSON.stringify(legacy));
  const doc = await h.custom.provider.openCustomDocument(atlasFile, {}, {});
  const originalPanel = h.panel();
  const c = await h.custom.provider.resolveCustomEditor(doc, originalPanel, {});
  assert.equal(actions.length, 0, 'Opening an old atlas leaves the linked notes alone');
  const [first, second] = c.atlas.extraction.references;
  const component = second.owner;
  await originalPanel.receive({ type: 'selectComponent', component });
  assert.match(originalPanel.webview.html, /Open linked note/);
  await originalPanel.receive({ type: 'openSource', reference: second.id });
  await h.controller.followFromCapture(h.api.window.activeTextEditor);
  assert.equal(h.api.window.activeTextEditor.document, target);
  assert.deepEqual(h.api.window.activeTextEditor.selection.end, target.positionAt(18));
  const editor = h.api.window.activeTextEditor;
  editor.selection = { start: target.positionAt(20), end: target.positionAt(20 + criterion.length), isEmpty: false };
  await h.handlers.get('mrw.retainAtlasCitation')();
  const [one, two] = c.atlas.extraction.references;
  assert.equal(one.retainedPassage, undefined);
  assert.equal(two.retainedPassage, pin);
  assert.equal(c.unsaved, true);
  function assertSecondOccurrence() {
    const { document, selection } = h.api.window.activeTextEditor;
    assert.equal(document.uri.scheme, 'mrw-atlas-source');
    assert.equal(document.offsetAt(selection.start), second.start);
    assert.equal(document.offsetAt(selection.end), second.end);
  }
  assertSecondOccurrence();
  await h.handlers.get('mrw.returnToAtlas')();
  h.writes.allowed = true;
  await originalPanel.receive({ type: 'saveAtlas' });
  assert.equal(h.publications.length, 1);
  const latestFile = h.uri(h.publications[0].path);
  assert.deepEqual(JSON.parse(await fs.readFile(atlasFile.fsPath)), legacy, 'The old atlas bytes were preserved');
  await fs.writeFile(notePath, '## Closed diagonal\n\nThe note has been revised.\n');
  const saved = await h.custom.provider.openCustomDocument(latestFile, {}, {});
  const reopened = h.panel();
  const next = await h.custom.provider.resolveCustomEditor(saved, reopened, {});
  await reopened.receive({ type: 'selectComponent', component });
  assert.match(reopened.webview.html, /Open retained passage/);
  await fs.rename(notePath, notePath + '.away');
  await reopened.receive({ type: 'openCitation', reference: first.id });
  assert.match(h.errors.at(-1), /linked document is missing/);
  assert.equal(next.atlas.extraction.references[0].retainedPassage, undefined);
  const opening = reopened.receive({ type: 'openCitation', reference: second.id });
  try {
    await retainedReady;
    assert.equal(h.api.window.activeTextEditor.document.getText(), criterion);
    assert.ok(await h.controller.returnFromCapture());
    assertSecondOccurrence();
  } finally { finishOpen(); }
  await opening;
  assert.deepEqual(actions.map(call => call[0]), ['follow', 'retain', 'follow', 'openRetained']);
});

test('regenerating an unchanged saved atlas preserves only the second retained citation, reader text, and Return after target move', async t => {
  const criterion = 'A space Z is Hausdorff if and only if its diagonal is closed in Z × Z.';
  const reason = 'The common target Z must be Hausdorff for this step. Test the identity maps on a two-point indiscrete Z.';
  const originalNote = '## Closed diagonal\n\n' + criterion + '\n';
  const link = '[closed diagonal](separation.md#closed-diagonal)';
  const given = '## Lemma. Closed fiber products\n\nFor continuous maps to a Hausdorff space Z the fiber product is closed in the product.\n\n### Proof\n\nConsider the ' + link + '.\n\nApply the ' + link + '.\n';
  const pin = 'mrw-outline:v1/' + 'b'.repeat(64) + '/' + randomUUID() + '/' + digest(originalNote) + '/' + randomUUID() + '/3.0-3.' + criterion.length;
  let notePath, h, shownRetained, finishOpen;
  const retainedReady = new Promise(resolve => { shownRetained = resolve; });
  const finishedOpening = new Promise(resolve => { finishOpen = resolve; });
  h = await harness(t, {
    async resolveAtlasNote(source, destination) {
      const current = await fs.readFile(notePath, 'utf8').catch(() => undefined);
      if (!current) throw new Error('The linked document is missing.');
      const target = await h.api.workspace.openTextDocument(h.uri(notePath));
      return { document: target, version: target.version, heading: { start: 0, end: 18 }, path: notePath, async check() { await fs.access(notePath); } };
    },
    async retainAtlasSelection() {
      return { reference: pin };
    },
    async openAtlasPassage(reference, root, viewColumn, onOpened) {
      assert.equal(reference, pin);
      assert.equal(root, h.root);
      const uri = h.api.Uri.from({ scheme: 'mrw-record', authority: 'retained', path: '/separation.md' });
      await h.api.window.showTextDocument({ uri, getText: () => criterion }, { viewColumn });
      onOpened(uri);
      shownRetained();
      await finishedOpening;
    },
  });
  notePath = path.join(h.root, 'separation.md');
  const origin = path.join(h.root, 'products.md');
  await fs.writeFile(notePath, originalNote);
  await fs.writeFile(origin, given);
  const initialFile = path.join(h.root, 'initial.mrw-atlas.json');
  const initial = { ...createAtlas({
    source: { uri: h.uri(origin).toString(), language: 'markdown', title: 'products.md', text: given, revision: digest(given) },
    extraction: extractAtlasText(given, 'markdown'),
  }), id: randomUUID() };
  await fs.writeFile(initialFile, JSON.stringify(initial));

  const doc = await h.custom.provider.openCustomDocument(h.uri(initialFile), {}, {});
  const panel = h.panel();
  const opened = await h.custom.provider.resolveCustomEditor(doc, panel, {});
  const [first, second] = opened.atlas.extraction.references;
  const component = second.owner;
  await panel.receive({ type: 'selectComponent', component });
  await panel.receive({ type: 'edit', change: { type: 'component', component, fields: { hypotheses: 'Z is Hausdorff.', nextUse: reason } } });
  await panel.receive({ type: 'openCitation', reference: second.id });
  const targetDoc = h.api.window.activeTextEditor.document;
  h.api.window.activeTextEditor.selection = { start: targetDoc.positionAt(20), end: targetDoc.positionAt(20 + criterion.length), isEmpty: false };
  await h.handlers.get('mrw.retainAtlasCitation')();
  await h.handlers.get('mrw.returnToAtlas')();

  h.writes.allowed = true;
  await panel.receive({ type: 'saveAtlas' });
  const savedBeforeRegen = h.publications.at(-1).path;
  const savedBytes = await fs.readFile(savedBeforeRegen);

  // Reopen saved atlas and regenerate from identical products.md.
  const reopenedDoc = await h.custom.provider.openCustomDocument(h.uri(savedBeforeRegen), {}, {});
  const reopenedPanel = h.panel();
  await h.custom.provider.resolveCustomEditor(reopenedDoc, reopenedPanel, {});
  await reopenedPanel.receive({ type: 'regenerate' });
  const regenPanel = h.panels.at(-1);
  assert.deepEqual(await fs.readFile(savedBeforeRegen), savedBytes, 'Predecessor atlas bytes must stay untouched');
  await regenPanel.receive({ type: 'saveAtlas' });
  const regenFile = h.publications.at(-1).path;
  const regenRecord = JSON.parse(await fs.readFile(regenFile, 'utf8'));
  assert.equal(regenRecord.extraction.references[0].retainedPassage, undefined);
  assert.equal(regenRecord.extraction.references[1].retainedPassage, pin);
  const regenComp = regenRecord.components.find(c => c.id === component);
  assert.equal(regenComp.nextUse, reason);
  assert.equal(regenComp.attribution, 'Reader');

  // Edit and move separation.md, reopen the regenerated atlas, open original wording, and Return to the second occurrence.
  await fs.writeFile(notePath, '## Closed diagonal\n\nRewritten target.\n');
  await fs.rename(notePath, notePath + '.moved');
  const afterRestartDoc = await h.custom.provider.openCustomDocument(h.uri(regenFile), {}, {});
  const afterRestartPanel = h.panel();
  await h.custom.provider.resolveCustomEditor(afterRestartDoc, afterRestartPanel, {});
  await afterRestartPanel.receive({ type: 'selectComponent', component });
  const openPromise = afterRestartPanel.receive({ type: 'openCitation', reference: regenRecord.extraction.references[1].id });
  try {
    await retainedReady;
    assert.equal(h.api.window.activeTextEditor.document.getText(), criterion);
    assert.ok(await h.controller.returnFromCapture());
    const { document, selection } = h.api.window.activeTextEditor;
    assert.equal(document.uri.scheme, 'mrw-atlas-source');
    assert.equal(document.offsetAt(selection.start), second.start);
    assert.equal(document.offsetAt(selection.end), second.end);
  } finally { finishOpen(); }
  await openPromise;
});
