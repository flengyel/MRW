'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { registerTutorial, renderTutorial } = require('../src/tutorial');

async function fixture(t, version = '0.20.0', marker = { version, commit: 'a'.repeat(40) }) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mrw-help-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, 'media'));
  await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({ version: '9.9.9' }));
  await fs.writeFile(path.join(directory, 'media/build-info.json'), JSON.stringify(marker));
  await fs.writeFile(path.join(directory, 'media/first-steps.md'), '# Using MRW\n\nActive package instructions.\n');
  await fs.writeFile(path.join(directory, 'media/selector-proofs.md'), '# Artemov selector theory\n\nParity example.\n');
  const commands = new Map(), changes = [], previews = [], providers = new Map();
  class EventEmitter {
    constructor() { this.event = listener => { this.listener = listener; return { dispose() {} }; }; }
    fire(value) { changes.push(value); this.listener?.(value); }
    dispose() {}
  }
  const context = { extensionPath: directory, extension: { packageJSON: { version } }, subscriptions: [] };
  const vscode = {
    EventEmitter, Uri: { from: fields => ({ ...fields, toString: () => `${fields.scheme}:${fields.path}?${fields.query}` }) },
    workspace: { registerTextDocumentContentProvider: (scheme, provider) => { providers.set(scheme, provider); return { dispose() {} }; } },
    commands: { executeCommand: async (...args) => { previews.push(args); } },
  };
  return { directory, context, vscode, commands, changes, previews, providers,
    register: (name, handler) => commands.set(name, handler) };
}

test('tutorial reports activation metadata and keeps that build after an on-disk update', async t => {
  const h = await fixture(t);
  const active = registerTutorial(h);
  assert.equal(active.identity.version, '0.20.0');
  assert.equal(active.uri.scheme, 'mrw-help');
  assert.equal(active.uri.path, '/Using MRW.md');
  assert.match(active.provider.provideTextDocumentContent(active.uri), /Active extension: \*\*MRW 0\.20\.0\*\*/);
  assert.match(active.provider.provideTextDocumentContent(active.uri), new RegExp('a'.repeat(40)));
  assert.doesNotMatch(active.provider.provideTextDocumentContent(active.uri), /9\.9\.9/);
  await fs.writeFile(path.join(h.directory, 'media/first-steps.md'), '# Using MRW\n\nNewly installed instructions.\n');
  await fs.writeFile(path.join(h.directory, 'media/build-info.json'), JSON.stringify({ version: '0.20.1', commit: 'b'.repeat(40) }));
  await h.commands.get('mrw.openTutorial')();
  await h.commands.get('mrw.openTutorial')();
  assert.match(active.provider.provideTextDocumentContent(active.uri), /Active package instructions/);
  assert.doesNotMatch(active.provider.provideTextDocumentContent(active.uri), /Newly installed|0\.20\.1/);
  assert.equal(h.changes.length, 2, 'each reopen invalidates any cached virtual text');
  assert.deepEqual(h.previews, [1, 2].map(() => ['markdown.showPreview', active.uri, undefined, { locked: true }]));

  h.context.extension.packageJSON.version = '0.20.1';
  const adopted = registerTutorial(h);
  assert.notEqual(adopted.uri.toString(), active.uri.toString(), 'a new activation cannot reuse the previous text model');
  assert.match(adopted.provider.provideTextDocumentContent(adopted.uri), /MRW 0\.20\.1/);
  assert.match(adopted.provider.provideTextDocumentContent(adopted.uri), /Newly installed instructions/);
  assert.match(adopted.provider.provideTextDocumentContent(adopted.uri), new RegExp('b'.repeat(40)));
});

test('a newer marker on disk is not called the active build and help still opens', async t => {
  const h = await fixture(t, '0.19.2', { version: '0.20.0', commit: 'c'.repeat(40) });
  const active = registerTutorial(h);
  await h.commands.get('mrw.openTutorial')();
  const text = active.provider.provideTextDocumentContent(active.uri);
  assert.match(text, /MRW 0\.19\.2/);
  assert.match(text, /build identity unavailable/);
  assert.doesNotMatch(text, /0\.20\.0|cccccccc/);
  assert.equal(h.previews.length, 1);
});

test('the bundled task-first help resolves every advanced guide from its virtual URI', async () => {
  const text = await fs.readFile(path.join(__dirname, '../media/first-steps.md'), 'utf8');
  const rendered = renderTutorial(text, { version: '0.20.0' });
  const openDocument = rendered.search(/\*\*(?:MRW: )?Open Document…\*\*/);
  assert.ok(openDocument >= 0 && openDocument < rendered.indexOf('## Work through a difficult step'));
  assert.match(rendered, /Choose Notes Folder/);
  assert.match(rendered, /Show Backlinks/);
  assert.match(rendered, /Return to Document/);
  assert.match(rendered, /PDF page restoration depends on/);
  assert.match(rendered, /Pause \/ save/);
  const targets = [...rendered.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
  assert.ok(targets.length >= 6);
  const zettelGuide = 'https://github.com/flengyel/Zettel/blob/main/doc/OpenInMRW.md';
  assert.equal(targets.filter(target => target === zettelGuide).length, 1, 'the companion template guide keeps its explicit external repository address');
  for (const target of targets) {
    if (target === zettelGuide) continue;
    assert.match(target, /^https:\/\/github\.com\/flengyel\/MRW\/blob\/main\/docs\/[A-Z_]+\.md(?:#[a-z0-9-]+)?$/);
    const url = new URL(target);
    const guide = await fs.readFile(path.resolve(__dirname, '../../docs', url.pathname.split('/').at(-1)), 'utf8');
    if (url.hash) {
      const anchors = [...guide.matchAll(/^#{1,6} (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^\w -]/g, '').replace(/ /g, '-'));
      assert.ok(anchors.includes(url.hash.slice(1)), 'Guide section exists: '+target);
    }
  }
});

test('the two help pages share one provider and retain separate activation snapshots', async t => {
  const h = await fixture(t);
  const active = registerTutorial(h);
  const provider = h.providers.get('mrw-help');
  assert.equal(h.providers.size, 1);
  assert.deepEqual(h.previews, []);
  await fs.writeFile(path.join(h.directory, 'media/selector-proofs.md'), '# Replacement\n');
  await h.commands.get('mrw.openSelectorTutorial')();
  await h.commands.get('mrw.openTutorial')();
  await h.commands.get('mrw.openSelectorTutorial')();
  const selector = h.previews[0][1];
  assert.equal(selector.path, '/Artemov selector theory.md');
  assert.equal(selector.query, active.uri.query);
  assert.deepEqual(h.changes, [selector, active.uri, selector]);
  assert.deepEqual(h.previews, h.changes.map(uri => ['markdown.showPreview', uri, undefined, { locked: true }]));
  const text = provider.provideTextDocumentContent(selector);
  assert.match(text, /Active extension: \*\*MRW 0\.20\.0\*\*/);
  assert.match(text, /Parity example/);
  assert.doesNotMatch(text, /Replacement|Active package instructions/);
  assert.match(provider.provideTextDocumentContent(active.uri), /Active package instructions/);
  assert.equal(provider.provideTextDocumentContent({ path: '/not-bundled.md' }), undefined);
  registerTutorial(h);
  await h.commands.get('mrw.openSelectorTutorial')();
  const next = h.previews.at(-1)[1];
  assert.notEqual(next.query, selector.query);
  assert.match(h.providers.get('mrw-help').provideTextDocumentContent(next), /Replacement/);
});

test('the selector lesson follows the distributed trace, including both premises of closure', async () => {
  const { validateApplyFlatTrace } = require('../src/selectorTrace');
  const trace = validateApplyFlatTrace(require('../media/selector-examples/pa-modus-ponens.json'));
  const lesson = await fs.readFile(path.join(__dirname, '../media/selector-proofs.md'), 'utf8');
  assert.equal(trace.verification.scope, 'concrete_instance_only');
  assert.ok(lesson.includes(trace.verification.scope));
  assert.equal(trace.common_antecedent.formula, 'eq(num(0), num(0))');
  const rows = [...lesson.matchAll(/^\| (\d+) \| Rule (\d+) (.+)$/gm)];
  assert.equal(rows.length, 4);
  for (const [, line, rule] of rows) {
    const step = trace.steps.find(s => s.node_id === 'line:' + line);
    assert.ok(step.rule.startsWith('rule_' + rule + ':'), 'line ' + line);
  }
  const inferences = trace.steps.filter(s => s.kind === 'inference');
  assert.deepEqual(inferences.map(s => [s.node_id, s.premises]), [
    ['line:30', ['line:11', 'line:26']], ['line:31', ['line:22', 'line:30']],
  ]);
  assert.equal(trace.inputs.find(i => i.role === 'goal').conclusion,
    'imp(all(0, imp(eq(var(0), var(0)), eq(succ(var(0)), succ(var(0))))), all(0, eq(var(0), var(0))))');
  assert.doesNotMatch(lesson, /\]\(command:|<script/i);
});

test('all selector lesson mathematics renders with the bundled KaTeX and no trusted commands', async () => {
  const katex = require('../media/katex/katex.min.js');
  const source = await fs.readFile(path.join(__dirname, '../media/selector-proofs.md'), 'utf8');
  const maths = [...source.matchAll(/\$\$\n([\s\S]+?)\n\$\$|\$([^\n$]+?)\$/g)];
  assert.ok(maths.some(m => m[1]) && maths.some(m => m[2]));
  assert.equal(maths.map(m => m[0]).join('').split('$').length, source.split('$').length);
  assert.doesNotMatch(source, /\\operatorname\b/);
  for (const match of maths) {
    katex.renderToString(match[1] || match[2], {
      displayMode: !!match[1], strict: 'error', trust: false, throwOnError: true,
    });
  }
});

test('the Beal pilot tutorial section states the verified encoding, scope and MRW boundary accurately', async () => {
  const source = await fs.readFile(path.join(__dirname, '../media/selector-proofs.md'), 'utf8');
  const workflow = await fs.readFile(path.join(__dirname, '../../docs/SELECTOR_KERNEL_WORKFLOW.md'), 'utf8');
  assert.match(source, /^## 7\. A verified infinite family — the Beal pilot$/m);
  assert.ok(source.includes('x_n=2^n-1'));
  assert.ok(source.includes('q_n=4^n'));
  assert.ok(source.includes('w_n=\\mathrm{enc}([x_n])=4^n+\\sum_{j=0}^{n-1}3\\cdot 4^j=2q_n-1'));
  assert.ok(source.includes('b_n=P(4q_n)+w_n'));
  assert.ok(source.includes('| 0 | 0 | $1$ | 1 | 4 |'));
  assert.ok(source.includes('| 1 | 1 | $13$ | 7 | 16 |'));
  assert.ok(source.includes('| 2 | 3 | $133$ | 31 | 64 |'));
  assert.ok(source.includes('| 3 | 7 | $1333$ | 127 | 256 |'));
  assert.ok(source.includes('46 packed records'));
  assert.ok(source.includes('4,992,576 packed records'));
  assert.ok(source.includes('n=0,1,16,336'));
  assert.ok(source.includes('167 proof rows, 27 formula rows and 121 Hilbert lines'));
  assert.ok(source.includes('H_{74}\\to(J\\to(C\\to B))'));
  assert.doesNotMatch(source, /\\bot\$ for the false equation \$0=1\$/);
  assert.ok(source.includes('primitive falsity constant'));
  assert.ok(source.includes('`bot`') && source.includes('`["false"]`'));
  assert.ok(source.includes('different literal syntax and different Buss'));
  assert.ok(source.includes('\\neg P(x,\\ulcorner 0=1\\urcorner)'));
  assert.doesNotMatch(source, /\/home\/|\/mnt\/c\//);
  assert.doesNotMatch(workflow, /\/home\/|\/mnt\/c\//);
  assert.ok(workflow.includes('#7-a-verified-infinite-family--the-beal-pilot'));
});
