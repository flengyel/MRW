'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const katex = require('../media/katex/katex.min.js');
const { outlineHtml } = require('../src/outlines');
const settings = { output: 'mathml', trust: false, strict: 'error', throwOnError: true,
  maxExpand: 1000, maxSize: 20, macros: {}, globalGroup: false };

test('all mathematics in the actual section fixture renders to local MathML', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../tests/fixtures/stacks/topology.tex'), 'utf8');
  const section = source.slice(source.indexOf('\\section{Hausdorff spaces}'), source.indexOf('\\section{Separated maps}'));
  const expressions = [...section.matchAll(/(?<!\\)\$([^$]+)\$/gs)].map(m => m[1]);
  assert.ok(expressions.length > 40);
  for (const text of expressions) {
    const result = katex.renderToString(text, { ...settings, macros: {} });
    assert.match(result, /<math /);
    assert.doesNotMatch(result, /<img|<script|style=|href=/);
  }
});

test('renderer refuses external resources and independent expressions do not share macros', () => {
  assert.doesNotMatch(katex.renderToString('\\href{javascript:bad}{x}', { ...settings, macros: {} }), /href=|<a /);
  const sourceMacros = { '\\Derived': '\\mathfrak{g}_{\\alpha} + \\Custom', '\\Custom': '\\mathbb{C}',
    '\\External': '\\href{https://example.org}{M}' };
  assert.match(katex.renderToString('\\Derived', { ...settings, macros: { ...sourceMacros } }), /fraktur/);
  assert.doesNotMatch(katex.renderToString('\\External', { ...settings, macros: { ...sourceMacros } }), /href=|<a /);
  const first = katex.renderToString('\\gdef\\changed{x}\\changed', { ...settings, macros: {} });
  assert.match(first, /<math /);
  assert.throws(() => katex.renderToString('\\changed', { ...settings, macros: {} }), /Undefined control sequence/);
});

test('bundled math code stays under the existing nonce policy without network/fonts', () => {
  const support = ['media/katex/katex.min.js', 'media/katex/auto-render.min.js', 'src/mathNegation.js', 'src/annotationView.js', 'src/xyMatrix.js', 'src/stacksView.js'].map(n =>
    fs.readFileSync(path.join(__dirname, '..', n), 'utf8'));
  const html = outlineHtml('const inert = "</script>";', support);
  assert.match(html, /default-src 'none'/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
  assert.doesNotMatch(html, /<script[^>]*src=|<link |unsafe-inline|unsafe-eval/);
});

function stacksDom(measure) {
  class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.attrs = {}; this.style = {}; }
    append(n) { n.parent = this; this.children.push(n); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    setAttribute(name, value) { this.attrs[name] = value; }
    getBoundingClientRect() {
      const measured = measure?.(this);
      if (measured) return measured;
      if (this.className === 'xy-diagram-canvas') return { left: 10, top: 20, width: 180, height: 120 };
      if (this.className === 'xy-object') {
        return { left: 40 * Number(this.parent.style.gridColumn), top: 30 * Number(this.parent.style.gridRow),
          width: 12, height: 18 };
      }
      return { width: 10, height: 12 };
    }
    all() { return this.children.flatMap(n => [n, ...n.all()]); }
  }
  const mathCalls = [], mathTexts = [], globals = {
    document: { createElement: tag => new Node(tag), createElementNS: (ns, tag) => {
      const el = new Node(tag);
      el.namespaceURI = ns;
      return el;
    } },
    katex: { render(text, node, options) {
      mathTexts.push(text); mathCalls.push(options); node.innerHTML = katex.renderToString(text, options);
    } },
  };
  globals.window = globals;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/mathNegation.js'), 'utf8'), globals);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/xyMatrix.js'), 'utf8'), globals);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/stacksView.js'), 'utf8'), globals);
  return { Node, reader: globals.MRWStacks, mathCalls, mathTexts };
}

test('published prose remains inert and retained/external references have distinct actions', () => {
  const { Node, reader, mathCalls } = stacksDom(), actions = [];
  const parent = new Node('section');
  const objectFormula = String.raw`X \in \Ob(\mathcal{B})`;
  const macros = Object.freeze({ '\\Ob': String.raw`\mathop{\mathrm{Ob}}\nolimits` });
  reader.part(parent, { region: 'fixture', exact_text: 'Exact retained source',
    tokens: [{ kind: 'text', text: '<img src=x onerror=bad>' }, { kind: 'math', text: 'X \\times_Z Y', display: false },
      { kind: 'math', text: String.raw`g\not\approx_T z`, display: false },
      { kind: 'group', children: [{ kind: 'math', text: objectFormula, display: false }] },
      { kind: 'reference', tag: '08ZE', label: 'lemma', retained: true },
      { kind: 'reference', tag: '004E', label: 'section', retained: false }] },
  (...args) => actions.push(args), macros);
  assert.equal(parent.all().some(n => n.tag === 'img'), false);
  assert.ok(parent.all().some(n => n.textContent === '<img src=x onerror=bad>'));
  assert.equal(mathCalls[0].trust, false); assert.equal(mathCalls[0].output, 'mathml');
  const math = parent.all().filter(n => n.innerHTML);
  assert.equal(math.length, 3);
  assert.match(math[1].innerHTML, /<msub><mo[^>]*>≉<\/mo><mi>T<\/mi><\/msub>/u);
  assert.doesNotMatch(math[1].innerHTML, /\u0338/u);

  assert.match(math[2].innerHTML, /<mo><mrow><mi mathvariant="normal">O<\/mi><mi mathvariant="normal">b<\/mi><\/mrow><\/mo>/u);
  assert.ok(parent.all().every(n => n.className !== 'warning'));
  assert.notEqual(mathCalls[0].macros, mathCalls[2].macros);
  const unscoped = new Node('section');
  reader.part(unscoped, { region: 'other', exact_text: objectFormula,
    tokens: [{ kind: 'math', text: objectFormula, display: false }] }, () => {});
  assert.ok(unscoped.all().some(n => n.className === 'warning' && n.textContent.includes('Undefined control sequence')));
  assert.ok(unscoped.all().some(n => n.tag === 'pre' && n.textContent === objectFormula));
  assert.ok(parent.all().some(n => n.tag === 'pre' && n.textContent === 'Exact retained source'));
  const buttons = parent.all().filter(n => n.tag === 'button');
  for (const button of buttons) button.listeners.click();
  assert.deepEqual(actions.map(v => [...v]), [['stacks_reference', '08ZE'], ['stacks_citation', '004E']]);
});

test('the 05SG proof displays the full Xy-pic square with correctly placed labels', () => {
  const { Node, reader, mathCalls, mathTexts } = stacksDom();
  const parent = new Node('section');
  const matrix = '\\xymatrix{ X \\ar[r]_-{i_X} \\ar[d]_{\\phi} & F(j(X)) \\ar[d]^{F\\circ j(\\phi)} \\\\ Y \\ar[r]^-{i_Y} & F(j(Y)) }';
  const original = 'By construction the diagram\n$$' + matrix + '$$\ncommutes.';
  reader.part(parent, { region:'05SG-proof', exact_text:original, tokens:[
    {kind:'text', text:'By construction the diagram '}, {kind:'math', text:matrix, display:true},
    {kind:'text', text:'commutes.'},
  ] }, () => assert.fail('Viewing a diagram must not invoke an action'));
  const figure = parent.all().find(n => n.tag === 'figure');
  assert.equal(figure.attrs['aria-label'], 'Xy-pic diagram');
  assert.deepEqual(figure.all().filter(n => n.tag === 'tr').map(r => r.children.length), [3, 3, 3]);
  const arrowTracks = figure.all().filter(n => ['xy-horizontal', 'xy-vertical'].includes(n.className));
  assert.deepEqual(arrowTracks.map(track => track.children[1].dataset.direction), ['r', 'd', 'd', 'r']);
  assert.deepEqual(arrowTracks.map(track => track.children.map(n => !!n.innerHTML)), [
    [false, false, true], [true, false, false], [false, false, true], [true, false, false],
  ]);
  assert.deepEqual(mathTexts, ['X', 'i_X', 'F(j(X))', '\\phi', 'F\\circ j(\\phi)', 'Y', 'i_Y', 'F(j(Y))']);
  assert.ok(mathCalls.every(options => options.trust === false && options.output === 'mathml'));
  assert.equal(new Set(mathCalls.map(options => options.macros)).size, mathCalls.length);
  const tikz = String.raw`\begin{tikzcd}
  X \arrow[r, "{i_X}"{swap, pos=0.5}] \arrow[d, "{\phi}"{swap}] & F(j(X)) \arrow[d, "{F\circ j(\phi)}"] \\
  Y \arrow[r, "{i_Y}"{pos=0.5}] & F(j(Y))
\end{tikzcd}`;
  assert.ok(parent.all().some(n => n.tag === 'summary' && n.textContent === 'TikZ code'));
  assert.ok(parent.all().some(n => n.tag === 'pre' && n.textContent === tikz));
  assert.ok(parent.all().some(n => n.tag === 'pre' && n.textContent === original));
  assert.ok(parent.all().every(n => n.className !== 'warning'));
});

test('unsupported or invalid Xy-pic stays exact without an incomplete diagram', () => {
  for (const text of [
    '\\xymatrix{A \\ar[r] & B \\ar[l]}',
    '\\xymatrix{A \\ar@/^1pc/[r] & B}',
    '\\xymatrix{A \\ar[d] & B}',
    '\\xymatrix{A \\ar[r] & B % hidden \\\\ C}',
    '\\xymatrix{A \\ar[r] & \\unknown}',
  ]) {
    const { Node, reader, mathTexts } = stacksDom();
    const parent = new Node('section');
    reader.part(parent, { region:'fixture', exact_text:text, tokens:[{kind:'math', text, display:true}] },
      () => assert.fail('Unsupported diagrams are displayed as source'));
    assert.ok(parent.all().some(n => n.tag === 'pre' && n.textContent === text));
    assert.ok(parent.all().some(n => n.className === 'warning'));
    assert.ok(parent.all().every(n => n.tag !== 'figure'));
    assert.ok(mathTexts.every(value => !value.includes('\\xymatrix')));
  }
});

test('the reader exposes curved TikZ code alongside the exact Xy-pic source', () => {
  const { Node, reader, mathCalls } = stacksDom();
  const parent = new Node('section');
  const text = String.raw`\xymatrix{A \ar@(ur,ul)[r]^(.3){f} & B \ar@(r,u)[]^{\ell}}`;
  reader.part(parent, { region: 'proof', exact_text: text, tokens: [{ kind: 'math', text, display: true }] },
    () => assert.fail('Viewing a diagram must not invoke an action'));
  const elements = parent.all();
  assert.ok(elements.some(n => n.tag === 'pre' && n.textContent === text));
  assert.ok(elements.some(n => n.tag === 'summary' && n.textContent === 'TikZ code'));
  assert.ok(elements.some(n => n.tag === 'pre' && n.textContent.includes('out=45, in=135, distance=3pc, "{f}"{pos=.3}')
    && n.textContent.includes('to=1-2, out=0, in=90, distance=3pc')));
  assert.ok(elements.every(n => n.tag !== 'figure'));
  assert.equal(mathCalls.length, 0);
});

test('0013 renders the sheaf category and the labeled natural transformation offline', () => {
  const { Node, reader, mathTexts } = stacksDom();
  const parent = new Node('section');
  const sheaves = String.raw`\Sh(X)`;
  const diagram = String.raw`\xymatrix{ \mathcal{A} \rtwocell^F_G{t} & \mathcal{B} }`;
  const original = '$' + sheaves + '$\n$$' + diagram + '$$';
  reader.part(parent, { region: '0013', exact_text: original, tokens: [
    { kind: 'math', text: sheaves, display: false }, { kind: 'math', text: diagram, display: true },
  ] }, () => assert.fail('Viewing saved text requires no action'),
  { '\\Sh': String.raw`\mathop{\mathit{Sh}}\nolimits` });
  const all = parent.all();
  assert.match(all.find(n => n.className === 'published-math').innerHTML, /Sh/);
  const figure = all.find(n => n.tag === 'figure');
  const svg = figure.all().find(n => n.tag === 'svg');
  assert.equal(svg.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.match(svg.attrs['aria-label'], /double arrow/);
  assert.deepEqual(mathTexts, [sheaves, '\\mathcal{A}', 'F', 't', 'G', '\\mathcal{B}']);
  assert.ok(all.some(n => n.tag === 'pre' && n.textContent.includes('Rightarrow, from=mrwxy-1-1-1-upper')));
  assert.ok(all.some(n => n.tag === 'pre' && n.textContent === original));
  assert.ok(all.every(n => n.className !== 'warning'));
});

test('the reader lays out long and diagonal arrows with matrix spacing and fractional labels', () => {
  const { Node, reader, mathTexts } = stacksDom();
  const parent = new Node('section');
  const text = String.raw`\xymatrix@C=15pt{X \ar[rr]^(.4){f} \ar[dr]_g & & Y \\ & Z & }`;
  reader.part(parent, { region: 'proof', exact_text: text, tokens: [{ kind: 'math', text, display: true }] },
    () => assert.fail('Laying out retained diagrams requires no command'));
  const all = parent.all();
  const figure = all.find(n => n.tag === 'figure');
  const grid = figure.all().find(n => n.className === 'xy-diagram-grid');
  assert.equal(grid.style.gridTemplateColumns, 'repeat(3, max-content)');
  assert.equal(grid.style.columnGap, (15 * 72 / 72.27) + 'pt');
  const svg = figure.all().find(n => n.tag === 'svg');
  assert.equal(svg.attrs.viewBox, '0 0 180 120');
  assert.equal(svg.children.length, 2);
  assert.match(svg.children[0].attrs.d, /^M44 19 L108 19/);
  assert.match(svg.children[1].attrs.d, /^M43\.6 24\.7 L68\.4 43\.3/);
  assert.deepEqual(mathTexts, ['X', 'Y', 'Z', 'f', 'g']);
  const placedLabels = figure.all().filter(n => n.className === 'xy-diagram-label');
  assert.equal(placedLabels[0].style.left, '68px');
  assert.ok(Number.parseFloat(placedLabels[0].style.top) < 19);
  assert.ok(all.some(n => n.tag === 'pre' && n.textContent === text));
  assert.ok(all.every(n => n.className !== 'warning'));
});

test('wide matrix objects clip both ends of a horizontal arrow to the visible gap', () => {
  const { Node, reader } = stacksDom(element => {
    if (element.className !== 'xy-object') return;
    const first = element.parent.style.gridColumn === '1';
    return { left: first ? 20 : 95, top: 36, width: first ? 58 : 76, height: 20 };
  });
  const parent = new Node('section');
  const text = String.raw`\xymatrix@C=15pt{\Ker(\gamma)\ar[r]^(.45){\delta} & \Coker(\alpha)}`;
  reader.part(parent, { region: 'proof', exact_text: text, tokens: [{ kind: 'math', text, display: true }] },
    () => assert.fail('Viewing the retained diagram requires no action'),
    { '\\Ker': String.raw`\mathop{\mathrm{Ker}}`, '\\Coker': String.raw`\mathop{\mathrm{Coker}}` });
  const all = parent.all();
  const svg = all.find(n => n.attrs['class'] === 'xy-diagram-arrows');
  // The object edges are x=68 and x=85 relative to the canvas.
  assert.match(svg.children[0].attrs.d, /^M70 26 L83 26 /);
  assert.ok(all.every(n => n.className !== 'warning'));
});
