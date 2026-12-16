'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  KERNEL_INFO_SCHEMA,
  TRACE_SCHEMA,
  RECEIPT_SCHEMA,
  validateKernelInfo,
  validateApplyFlatTrace,
  createReceipt,
  validateReceipt,
  parseSavedDocument,
  milestoneSteps,
  projectStep,
} = require('../src/selectorTrace');
const { renderSelectorTraceHtml, safeJsonForScript } = require('../src/selectorTraceView');

const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'rust-trace-0.json');
const FIXTURE_RAW = fs.readFileSync(FIXTURE_PATH, 'utf8');
const FIXTURE_OBJ = JSON.parse(FIXTURE_RAW);
const FORMULA_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorFormula.js'), 'utf8');
const PROJECTION_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorProjection.js'), 'utf8');
const PROOF_VIEWS_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorProofViews.js'), 'utf8');
const PLAYBACK_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorPlayback.js'), 'utf8');
const { formatFormula, formatRuleLabel } = require('../src/selectorFormula');
const {
  classifyLineRole,
  pickGentzenRoots,
  buildGentzenTree,
  layoutProofNet,
} = require('../src/selectorProofViews');
const katex = require('../media/katex/katex.min.js');

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function sampleKernelInfo() {
  return {
    schema: KERNEL_INFO_SCHEMA,
    version: 1,
    kernel: {
      name: 'ask-kernel',
      crate: 'artemov-selector-kernel',
      version: '0.1.0',
      git_commit: null,
      profile: 'release',
      apply_flat_trace_schema: TRACE_SCHEMA,
      apply_flat_trace_version: 1,
    },
  };
}

function makeFakeDom() {
  const byId = new Map();
  class FakeElement {
    constructor(tag, ns = null) {
      this.tagName = String(tag).toUpperCase();
      this.namespaceURI = ns;
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._textContent = '';
      this.value = '';
      this.min = '';
      this.max = '';
      this.disabled = false;
      this.hidden = false;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }
    get textContent() {
      if (this.children.length) return this.children.map(c => c.textContent).join('');
      return this._textContent;
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') byId.set(String(v), this);
      if (k === 'disabled') this.disabled = true;
    }
    getAttribute(k) {
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatch(type, event = {}) {
      const ev = { target: this, preventDefault() {}, ...event };
      for (const fn of this.listeners.get(type) || []) fn(ev);
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 800, height: 500 };
    }
    findAll(pred, out = []) {
      if (pred(this)) out.push(this);
      for (const c of this.children) c.findAll(pred, out);
      return out;
    }
  }

  const root = new FakeElement('div');
  const ids = [
    'graph-stage',
    'empty-stage-hint',
    'gentzen-stage',
    'gentzen-subbar',
    'gentzen-breadcrumbs',
    'gentzen-dotted-style',
    'gentzen-branch-action',
    'btn-gentzen-refold',
    'gentzen-scroll',
    'proofnet-stage',
    'proofnet-canvas-wrap',
    'dag-stage',
    'view-gentzen',
    'view-proofnet',
    'view-dag',
    'btn-logical-core',
    'zoom-controls',
    'step-slider',
    'step-counter',
    'btn-play',
    'btn-back',
    'btn-forward',
    'btn-start',
    'btn-end',
    'speed-select',
    'btn-fit',
    'btn-zoom-in',
    'btn-zoom-out',
    'btn-save-receipt',
    'milestone-bar',
    'verdict-banner',
    'step-inspector',
    'node-inspector',
    'antecedent-inspector',
    'receipt-inspector',
    'status-live',
  ];
  for (const id of ids) {
    const tag =
      id === 'step-slider'
        ? 'input'
        : id === 'speed-select' || id === 'gentzen-dotted-style' || id === 'gentzen-branch-action'
          ? 'select'
          : id.startsWith('btn-') || id.startsWith('view-')
            ? 'button'
            : 'div';
    const node = new FakeElement(tag);
    node.setAttribute('id', id);
    if (id === 'speed-select') node.value = '1';
    if (id === 'gentzen-dotted-style') node.value = 'vertical';
    if (id === 'gentzen-branch-action') node.value = 'drill';
    root.appendChild(node);
  }

  const docListeners = new Map();
  const document = {
    createElement: tag => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    getElementById: id => byId.get(id) || null,
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchKey: (key, targetTag = 'body') => {
      const ev = { key, target: { tagName: targetTag }, preventDefault() {} };
      for (const fn of docListeners.get('keydown') || []) fn(ev);
    },
  };
  return { document, byId, root };
}

test('archived 31-line Rust fixture validates cleanly with exact digests and milestones', () => {
  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));
  assert.equal(trace.steps.length, 37);
  assert.equal(trace.result.line_count, 31);
  assert.equal(trace.result.records, 41);
  assert.equal(trace.result.sha256, '136807ec296d18fa3312bd5a9ba2eab54c95420f4a42faf00aa8c8142601932e');
  assert.equal(trace.verification.verdict, 'accepted');
  assert.equal(trace.verification.scope, 'concrete_instance_only');

  const ms = milestoneSteps(trace);
  assert.deepEqual(
    ms.map(m => [m.id, m.step]),
    [
      ['inputs', 1],
      ['major', 4],
      ['minor', 28],
      ['antecedent', 33],
      ['inference', 34],
      ['replay', 36],
      ['verdict', 37],
    ]
  );
});

test('validator rejects tampered result digest, bad buss_hex, forward premises, and invalid scope', () => {
  const badHash = clone(FIXTURE_OBJ);
  badHash.result.sha256 = '0'.repeat(64);
  assert.throws(() => validateApplyFlatTrace(badHash), /does not match result\.sha256/);

  const badHex = clone(FIXTURE_OBJ);
  badHex.result.buss_hex = '0x00ff';
  assert.throws(() => validateApplyFlatTrace(badHex), /non-minimal leading zero/);

  const badScope = clone(FIXTURE_OBJ);
  badScope.verification.scope = 'uniform_pa_theorem';
  assert.throws(() => validateApplyFlatTrace(badScope), /concrete_instance_only/);

  const forwardPremise = clone(FIXTURE_OBJ);
  forwardPremise.steps[3].premises = ['line:30'];
  assert.throws(() => validateApplyFlatTrace(forwardPremise), /must reference an earlier node_id/);

  const nonMonotonic = clone(FIXTURE_OBJ);
  nonMonotonic.steps[1].step = 5;
  assert.throws(() => validateApplyFlatTrace(nonMonotonic), /expected 2/);

  const rejectedWithResult = clone(FIXTURE_OBJ);
  rejectedWithResult.verification.verdict = 'rejected';
  rejectedWithResult.verification.error = 'mismatch';
  assert.throws(() => validateApplyFlatTrace(rejectedWithResult), /result=null/);

  const extraField = clone(FIXTURE_OBJ);
  extraField.unexpected = true;
  assert.throws(() => validateApplyFlatTrace(extraField), /unexpected field/);
});

test('validateKernelInfo and createReceipt/validateReceipt enforce exact bindings', () => {
  const info = validateKernelInfo(sampleKernelInfo());
  assert.equal(info.kernel.name, 'ask-kernel');

  const badInfo = sampleKernelInfo();
  badInfo.version = 2;
  assert.throws(() => validateKernelInfo(badInfo), /Unsupported/);

  const receipt = createReceipt({
    binaryPath: '/opt/ask-kernel',
    binarySha256: 'a'.repeat(64),
    kernelInfo: info,
    inputFiles: FIXTURE_OBJ.inputs.map(i => ({
      role: i.role,
      path: `/tmp/${i.role}.buss`,
      sha256: i.sha256,
      bytes: i.bytes,
    })),
    rawTraceText: FIXTURE_RAW,
    trace: clone(FIXTURE_OBJ),
    exitCode: 0,
    capturedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(receipt.schema, RECEIPT_SCHEMA);
  assert.equal(validateReceipt(receipt).exit_code, 0);

  const parsedReceipt = parseSavedDocument(JSON.stringify(receipt));
  assert.equal(parsedReceipt.kind, 'receipt');
  assert.equal(parsedReceipt.trace.steps.length, 37);

  const parsedTrace = parseSavedDocument(FIXTURE_RAW);
  assert.equal(parsedTrace.kind, 'trace');
  assert.equal(parsedTrace.receipt, null);

  const tamperedReceipt = clone(receipt);
  tamperedReceipt.input_files[0].sha256 = 'b'.repeat(64);
  assert.throws(() => validateReceipt(tamperedReceipt), /digest differs/);
});

test('projectStep tracks stepwise construction and reversible intermediate-vertex hiding', () => {
  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));

  const s3 = projectStep(trace, 3);
  assert.equal(s3.nodes.length, 0);
  assert.equal(s3.antecedentVisible, false);

  const s33 = projectStep(trace, 33);
  assert.equal(s33.nodes.length, 29);
  assert.equal(s33.antecedentVisible, true);
  assert.equal(s33.commonAntecedent.formula, 'eq(num(0), num(0))');

  const s34 = projectStep(trace, 34);
  assert.equal(s34.nodes.length, 30);
  assert.equal(s34.activeStep.node_id, 'line:30');
  assert.deepEqual(s34.activeStep.premises, ['line:11', 'line:26']);
  const activeEdges = s34.edges.filter(e => e.active);
  assert.equal(activeEdges.length, 2);

  // Hide intermediate vertices line:4 and line:5; leaf line:1 and common-antecedent line:11 stay pinned.
  const hiddenProj = projectStep(trace, 37, ['line:1', 'line:4', 'line:5', 'line:11', 'line:31']);
  assert.deepEqual(hiddenProj.hidden.sort(), ['line:4', 'line:5']);
  assert.equal(hiddenProj.nodes.length, 29);
  assert.ok(hiddenProj.pinned.includes('line:1'));
  assert.ok(hiddenProj.pinned.includes('line:11'));
  assert.ok(hiddenProj.pinned.includes('line:31'));
  assert.deepEqual(
    hiddenProj.derivations['line:11'].omittedNodes.map(n => n.id).sort(),
    ['line:4', 'line:5']
  );
  // Transitive edge from line:1 to line:11 must now exist with via containing omitted vertices in step order.
  const projected = hiddenProj.edges.find(e => e.from === 'line:1' && e.to === 'line:11');
  assert.ok(projected);
  assert.deepEqual(projected.via, ['line:4', 'line:5']);

  // Path-specific omitted vertex attribution when hiding line:5 and line:10 into line:11.
  const branchProj = projectStep(trace, 37, ['line:5', 'line:10']);
  const incoming11 = branchProj.edges.filter(e => e.to === 'line:11');
  assert.deepEqual(
    Object.fromEntries(incoming11.map(e => [e.from, e.via])),
    { 'line:4': ['line:5'], 'line:8': [], 'line:9': ['line:10'] }
  );
  // Original ordered and repeated premises are preserved on expansion.
  assert.deepEqual(branchProj.derivations['line:11'].directPremises, ['line:5', 'line:8', 'line:10']);
  const omitted5 = branchProj.derivations['line:11'].omittedNodes.find(n => n.id === 'line:5');
  const omitted10 = branchProj.derivations['line:11'].omittedNodes.find(n => n.id === 'line:10');
  assert.deepEqual(omitted5.premises, ['line:4', 'line:4']);
  assert.deepEqual(omitted10.premises, ['line:9', 'line:9']);
  const expanded = projectStep(trace, 37, []);
  assert.deepEqual(expanded.derivations['line:5'].directPremises, ['line:4', 'line:4']);
  assert.deepEqual(expanded.derivations['line:10'].directPremises, ['line:9', 'line:9']);
  assert.deepEqual(expanded.derivations['line:11'].directPremises, ['line:5', 'line:8', 'line:10']);
});

test('renderSelectorTraceHtml enforces nonce CSP and escapes hostile strings safely', () => {
  const hostileTrace = clone(FIXTURE_OBJ);
  hostileTrace.steps[0].detail = '</script><img src=x onerror=alert(1)>';
  const html = renderSelectorTraceHtml({ trace: hostileTrace, title: 'Test <script>' });
  assert.match(html, /default-src 'none'; script-src 'nonce-[^']+'; style-src 'nonce-[^']+'; base-uri 'none'; form-action 'none'/);
  assert.equal(html.includes('</script><img'), false);
  assert.ok(safeJsonForScript({ x: '</script>&' }).includes('\\u003c/script\\u003e\\u0026'));
  assert.ok(html.includes('Test &lt;script&gt;'));
});

test('selectorPlayback UI supports Play/Pause, stepping, milestones, vertex hiding, and reduced motion', () => {
  const { document, byId } = makeFakeDom();
  const posted = [];
  const intervals = [];
  let nextTimerId = 1;
  const window = {
    document,
    matchMedia: query => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    acquireVsCodeApi: () => ({ postMessage: msg => posted.push(msg) }),
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      intervals.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearInterval: id => {
      const entry = intervals.find(i => i.id === id);
      if (entry) entry.cleared = true;
    },
    performance: { now: () => 0 },
  };
  const sandbox = { window, document };
  vm.runInNewContext(`${FORMULA_SOURCE}\n${PROJECTION_SOURCE}\n${PROOF_VIEWS_SOURCE}\n${PLAYBACK_SOURCE}`, sandbox);

  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));
  const receipt = createReceipt({
    binaryPath: '/opt/ask-kernel',
    binarySha256: 'c'.repeat(64),
    kernelInfo: sampleKernelInfo(),
    inputFiles: FIXTURE_OBJ.inputs.map(i => ({
      role: i.role,
      path: `/tmp/${i.role}.buss`,
      sha256: i.sha256,
      bytes: i.bytes,
    })),
    rawTraceText: FIXTURE_RAW,
    trace,
    exitCode: 0,
    capturedAt: '2026-12-13T00:00:00.000Z',
  });

  const ui = window.MRWSelectorPlayback.mount({ trace, receipt, initialStep: 1 }, document, window);
  assert.equal(ui.getState().currentStep, 1);

  // Step forward & backward
  byId.get('btn-forward').dispatch('click');
  assert.equal(ui.getState().currentStep, 2);
  byId.get('btn-back').dispatch('click');
  assert.equal(ui.getState().currentStep, 1);

  // Play & advance timer ticks, then pause
  byId.get('btn-play').dispatch('click');
  assert.equal(ui.getState().playing, true);
  assert.equal(intervals.length, 1);
  intervals[0].fn();
  intervals[0].fn();
  assert.equal(ui.getState().currentStep, 3);
  byId.get('btn-play').dispatch('click');
  assert.equal(ui.getState().playing, false);
  assert.equal(intervals[0].cleared, true);

  // Milestone jump to New inferences (step 34)
  const infChip = byId
    .get('milestone-bar')
    .findAll(n => n.getAttribute('data-milestone') === 'inference')[0];
  assert.ok(infChip);
  infChip.dispatch('click');
  assert.equal(ui.getState().currentStep, 34);
  assert.match(byId.get('step-inspector').textContent, /modus ponens/);

  // Jump to end (step 37) and verify verdict banner + scope disclaimer
  byId.get('btn-end').dispatch('click');
  assert.equal(ui.getState().currentStep, 37);
  assert.match(byId.get('verdict-banner').textContent, /Accepted after complete literal replay/);
  assert.match(byId.get('verdict-banner').textContent, /concrete_instance_only/);

  // Hide an intermediate vertex (line:4) and restore all
  ui.hideVertex('line:4');
  assert.deepEqual(Array.from(ui.getState().hiddenIds), ['line:4']);
  const restoreBtn = byId
    .get('node-inspector')
    .findAll(n => n.getAttribute('data-action') === 'restore-all')[0];
  assert.ok(restoreBtn);
  restoreBtn.dispatch('click');
  assert.deepEqual(Array.from(ui.getState().hiddenIds), []);

  // Keyboard navigation
  document.dispatchKey('ArrowLeft');
  assert.equal(ui.getState().currentStep, 36);
  document.dispatchKey('Home');
  assert.equal(ui.getState().currentStep, 1);

  // Save receipt button posts message to VS Code host
  byId.get('btn-save-receipt').dispatch('click');
  assert.deepEqual(JSON.parse(JSON.stringify(posted)), [{ type: 'save_receipt' }]);

  ui.dispose();
});

test('structural validator and receipt consistency reject single-field contradictions on both new and legacy receipts', () => {
  function makeReceipt({ legacy = false } = {}) {
    const r = createReceipt({
      binaryPath: '/opt/ask-kernel',
      binarySha256: 'a'.repeat(64),
      kernelInfo: sampleKernelInfo(),
      inputFiles: FIXTURE_OBJ.inputs.map(i => ({
        role: i.role,
        path: `/tmp/${i.role}.buss`,
        sha256: i.sha256,
        bytes: i.bytes,
      })),
      rawTraceText: FIXTURE_RAW,
      trace: clone(FIXTURE_OBJ),
      exitCode: 0,
      capturedAt: '2026-12-13T12:00:00.000Z',
    });
    if (legacy) delete r.raw_trace_utf8;
    return r;
  }

  // New receipt verifies exact captured stdout; legacy v1 receipt still opens but flags unverifiable digest.
  const newParsed = parseSavedDocument(JSON.stringify(makeReceipt({ legacy: false })));
  assert.equal(newParsed.originMode, 'saved_receipt');
  assert.equal(newParsed.rawTraceBinding.status, 'verified_exact_stdout');

  const legacyParsed = parseSavedDocument(JSON.stringify(makeReceipt({ legacy: true })));
  assert.equal(legacyParsed.originMode, 'saved_receipt');
  assert.equal(legacyParsed.rawTraceBinding.status, 'legacy_unverifiable');

  // Strict UTF-8 rejects invalid byte sequences.
  assert.throws(() => parseSavedDocument(Buffer.from([0x7b, 0xff, 0x7d])), /not valid UTF-8/);

  // Tampering raw_trace_utf8 or trace out-of-sync fails.
  const tamperedRaw = makeReceipt({ legacy: false });
  tamperedRaw.raw_trace_utf8 = tamperedRaw.raw_trace_utf8 + ' ';
  assert.throws(() => validateReceipt(tamperedRaw), /does not match raw_trace_sha256/);

  const mutations = [
    ['exit_code 3 on accepted receipt', r => { r.exit_code = 3; }],
    ['conflicting kernel profile', r => { r.kernel_info.kernel.profile = 'debug'; }],
    ['missing literal_replay with renumbered verdict', r => {
      r.trace.steps.splice(-2, 1);
      r.trace.steps.at(-1).step -= 1;
    }],
    ['modus ponens cites line:25 instead of minor theorem line:26', r => {
      r.trace.steps[33].premises = ['line:11', 'line:25'];
    }],
    ['swapped modus ponens premises [line:26, line:11]', r => {
      r.trace.steps[33].premises = ['line:26', 'line:11'];
    }],
    ['result conclusion disagrees with goal', r => {
      r.trace.result.conclusion = 'eq(num(0), num(1))';
    }],
    ['result line_count disagrees with constructed proof', r => {
      r.trace.result.line_count = 30;
    }],
    ['sentence closure cites wrong closure premise', r => {
      r.trace.steps[34].premises = ['line:21', 'line:30'];
    }],
  ];

  for (const legacy of [false, true]) {
    for (const [label, mutate] of mutations) {
      const candidate = makeReceipt({ legacy });
      mutate(candidate);
      assert.throws(
        () => parseSavedDocument(JSON.stringify(candidate)),
        `Expected rejection (legacy=${legacy}) for: ${label}`
      );
    }
  }

  // Genuine partial rejections (early parse failure before imports, and post-replay failure) still validate cleanly.
  const earlyReject = clone(FIXTURE_OBJ);
  earlyReject.inputs[0].bits = null;
  earlyReject.inputs[0].records = null;
  earlyReject.inputs[0].line_count = null;
  earlyReject.inputs[0].conclusion = null;
  earlyReject.inputs[1].bits = null;
  earlyReject.inputs[1].records = null;
  earlyReject.inputs[1].line_count = null;
  earlyReject.inputs[1].conclusion = null;
  earlyReject.inputs[2].bits = null;
  earlyReject.inputs[2].records = null;
  earlyReject.inputs[2].conclusion = null;
  earlyReject.common_antecedent = null;
  earlyReject.result = null;
  earlyReject.verification = {
    replay_checked: false,
    verdict: 'rejected',
    error: 'invalid major .buss',
    scope: 'concrete_instance_only',
  };
  earlyReject.steps = [
    {
      step: 1,
      kind: 'verdict',
      node_id: null,
      formula: null,
      rule: null,
      premises: [],
      detail: 'Rejected: invalid major .buss',
    },
  ];
  assert.equal(validateApplyFlatTrace(earlyReject).verification.verdict, 'rejected');

  const postReplayReject = clone(FIXTURE_OBJ);
  postReplayReject.result = null;
  postReplayReject.verification = {
    replay_checked: true,
    verdict: 'rejected',
    error: 'goal mismatch at replay',
    scope: 'concrete_instance_only',
  };
  postReplayReject.steps[35].detail = 'Literal replay rejected constructed proof: goal mismatch';
  postReplayReject.steps[36].detail = 'Rejected: goal mismatch at replay';
  assert.equal(validateApplyFlatTrace(postReplayReject).verification.verdict, 'rejected');
});

test('selectorPlayback distinguishes live verification, saved receipt (verified/legacy), and raw trace as historical', () => {
  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));
  const receipt = createReceipt({
    binaryPath: '/opt/ask-kernel',
    binarySha256: 'c'.repeat(64),
    kernelInfo: sampleKernelInfo(),
    inputFiles: FIXTURE_OBJ.inputs.map(i => ({
      role: i.role,
      path: `/tmp/${i.role}.buss`,
      sha256: i.sha256,
      bytes: i.bytes,
    })),
    rawTraceText: FIXTURE_RAW,
    trace,
    exitCode: 0,
    capturedAt: '2026-12-13T12:00:00.000Z',
  });
  const legacyReceipt = clone(receipt);
  delete legacyReceipt.raw_trace_utf8;

  for (const scenario of [
    {
      originMode: 'live',
      receipt,
      rawTraceBinding: { status: 'verified_exact_stdout' },
      expectBanner: /Live check: Accepted/,
      expectDrawer: /Exact kernel output matches Trace SHA-256/,
    },
    {
      originMode: 'saved_receipt',
      receipt: legacyReceipt,
      rawTraceBinding: { status: 'legacy_unverifiable' },
      expectBanner: /Recorded verdict: Accepted/,
      expectDrawer: /Unverifiable legacy v1 digest/,
    },
    {
      originMode: 'raw_trace',
      receipt: null,
      rawTraceBinding: { status: 'raw_trace_only' },
      expectBanner: /Imported trace \(offline/,
      expectDrawer: /Imported ask\.apply-flat-trace JSON/,
    },
  ]) {
    const { document, byId } = makeFakeDom();
    const window = {
      document,
      matchMedia: () => ({ matches: true }),
      setInterval: () => 1,
      clearInterval: () => {},
      performance: { now: () => 0 },
    };
    vm.runInNewContext(`${FORMULA_SOURCE}\n${PROJECTION_SOURCE}\n${PROOF_VIEWS_SOURCE}\n${PLAYBACK_SOURCE}`, { window, document });
    const ui = window.MRWSelectorPlayback.mount(
      {
        trace,
        receipt: scenario.receipt,
        originMode: scenario.originMode,
        rawTraceBinding: scenario.rawTraceBinding,
        initialStep: 37,
      },
      document,
      window
    );
    assert.match(byId.get('verdict-banner').textContent, scenario.expectBanner);
    assert.doesNotMatch(byId.get('verdict-banner').textContent, /\bhistorical\b|\braw\b|\breceipt\b/i);
    assert.match(byId.get('verdict-banner').textContent, /cannot authenticate external authorship/);
    assert.match(byId.get('receipt-inspector').textContent, scenario.expectDrawer);
    assert.equal(byId.get('empty-stage-hint').hidden, true);
    ui.goToStep(1);
    assert.equal(byId.get('empty-stage-hint').hidden, false);
    assert.match(byId.get('empty-stage-hint').textContent, /Checking Input Proofs & Goal/);
    ui.dispose();
  }
});

test('selectorFormula formats all PA constructors and every formula in rust-trace-0.json into strict KaTeX MathML', () => {
  // Every single formula in the archived 31-line PA induction proof must parse and render cleanly in strict KaTeX!
  for (const step of FIXTURE_OBJ.steps) {
    if (!step.formula) continue;
    const f = formatFormula(step.formula);
    assert.equal(f.parsed, true, `Failed to parse step ${step.step} formula: ${step.formula}`);
    assert.ok(f.latex && f.unicode);
    const mathml = katex.renderToString(f.latex, {
      output: 'mathml',
      displayMode: true,
      trust: false,
      strict: 'error',
      throwOnError: true,
    });
    assert.match(mathml, /<math\b/);
  }

  // Spot-check judgments and mathematical notation.
  const thEq = formatFormula('th(eq(num(0), num(0)))');
  assert.equal(thEq.judgment, 'PA theorem');
  assert.equal(thEq.latex, '\\vdash_{\\mathrm{PA}} 0 = 0');
  assert.equal(thEq.unicode, '⊢_PA 0 = 0');

  const sent = formatFormula('sentence(all(0, eq(var(0), var(0))))');
  assert.equal(sent.judgment, 'Closed PA theorem (sentence)');
  assert.equal(sent.latex, '\\vdash_{\\mathrm{PA}}^{\\mathrm{sent}} \\forall x_{0}\\, x_{0} = x_{0}');
  assert.equal(sent.unicode, '⊢_PAˢᵉⁿᵗ ∀x₀ x₀ = x₀');

  const subst = formatFormula('sf(0, succ(var(0)), eq(var(0), var(0)), eq(succ(var(0)), succ(var(0))))');
  assert.equal(subst.judgment, 'Formula substitution');
  assert.equal(subst.unicode, '(x₀ = x₀)[x₀ := S(x₀)] ≡ (S(x₀) = S(x₀))');

  const arith = formatFormula('eq(mul(add(var(0), num(1)), var(1)), bot)');
  assert.equal(arith.unicode, '(x₀ + 1) · x₁ = ⊥');

  const fresh = formatFormula('ff(2, imp(bot, eq(var(0), num(0))))');
  assert.equal(fresh.judgment, 'Fresh variable (formula)');
  assert.equal(fresh.unicode, 'x₂ ∉ FV(⊥ → x₀ = 0)');

  assert.equal(formatRuleLabel('rule_47:modus_ponens'), 'Modus ponens');
  assert.equal(formatRuleLabel('rule_59:pa_induction'), 'PA induction');

  // Unknown or hostile strings safely fall back to inert raw text without throwing.
  const bad = formatFormula('<script>alert(1)</script>');
  assert.equal(bad.parsed, false);
  assert.equal(bad.latex, null);
  assert.equal(bad.unicode, '<script>alert(1)</script>');
});

test('selectorProofViews builds faithful Gentzen trees and animated proof-net layouts across milestones', () => {
  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));

  // Step 33 (antecedent_identification) pairs major line:11 and minor line:26 with a matched cut arch.
  const p32 = projectStep(trace, 32);
  assert.equal(layoutProofNet(p32, { logicalCoreOnly: true }).cutArch, null);

  const p33 = projectStep(trace, 33);
  const roots33 = pickGentzenRoots(p33);
  assert.equal(roots33.mode, 'antecedent_pair');
  assert.deepEqual(roots33.rootIds, ['line:11', 'line:26']);
  const net33 = layoutProofNet(p33, { logicalCoreOnly: true });
  assert.ok(net33.cutArch);
  assert.equal(net33.cutArch.state, 'matched');
  assert.equal(net33.cutArch.majorId, 'line:11');
  assert.equal(net33.cutArch.minorId, 'line:26');

  // Step 34 (modus ponens) transitions cut arch to detached into line:30.
  const p34 = projectStep(trace, 34);
  const net34 = layoutProofNet(p34, { logicalCoreOnly: true });
  assert.equal(net34.cutArch.state, 'detached');
  assert.equal(net34.cutArch.modusPonensId, 'line:30');

  // Step 37 (verdict accepted) roots Gentzen tree at line:31 and transitions cut arch to accepted.
  const p37 = projectStep(trace, 37);
  assert.equal(classifyLineRole(p37.byId.get('line:11')), 'theorem');
  assert.equal(classifyLineRole(p37.byId.get('line:30')), 'theorem');
  assert.equal(classifyLineRole(p37.byId.get('line:31')), 'theorem');
  assert.equal(classifyLineRole(p37.byId.get('line:5')), 'syntax');

  const roots37 = pickGentzenRoots(p37);
  assert.deepEqual(roots37.rootIds, ['line:31']);
  const treeCore = buildGentzenTree(p37, 'line:31', { logicalCoreOnly: true, maxDepth: 2 });
  assert.equal(treeCore.kind, 'rule');
  assert.equal(treeCore.id, 'line:31');
  assert.equal(treeCore.premises[0].kind, 'dotted_subproof'); // line:22 folded as 𝒟₁
  assert.equal(treeCore.premises[0].label, '𝒟₁');
  assert.equal(treeCore.premises[1].kind, 'rule'); // line:30 modus ponens
  assert.equal(treeCore.premises[1].premises[0].kind, 'dotted_subproof'); // line:11 depth-bounded as 𝒟₂
  assert.equal(treeCore.premises[1].premises[0].label, '𝒟₂');
  assert.equal(treeCore.premises[1].premises[1].kind, 'dotted_subproof'); // line:26 depth-bounded as 𝒟₃
  assert.equal(treeCore.premises[1].premises[1].label, '𝒟₃');

  // Expanding a dotted sub-derivation reveals its literal inference bar inline.
  const treeExpanded = buildGentzenTree(p37, 'line:31', {
    logicalCoreOnly: true,
    maxDepth: 2,
    expandedCapsules: new Set(['line:22']),
  });
  assert.equal(treeExpanded.premises[0].kind, 'rule');
  assert.equal(treeExpanded.premises[0].id, 'line:22');
  assert.equal(treeExpanded.premises[0].expandedInline, true);

  // Full proof-net layout exposes explicit fan-out contraction junctions for reused lines (e.g. line:2).
  const net37Core = layoutProofNet(p37, { logicalCoreOnly: true });
  assert.equal(net37Core.cutArch.state, 'accepted');
  assert.ok(net37Core.nodes.some(n => n.kind === 'capsule'));
  assert.ok(net37Core.wires.some(w => w.kind === 'conclusion'));

  const net37Full = layoutProofNet(p37, { logicalCoreOnly: false });
  assert.equal(net37Full.nodes.filter(n => n.kind === 'capsule').length, 0);
  assert.ok(net37Full.contractions.some(c => c.sourceId === 'line:2'));
});

test('selectorPlayback switches between Gentzen Tree, Proof Net, and Hilbert Graph with Logical Core toggle', () => {
  const { document, byId } = makeFakeDom();
  const window = {
    document,
    matchMedia: () => ({ matches: true }),
    setInterval: () => 1,
    clearInterval: () => {},
    performance: { now: () => 0 },
  };
  vm.runInNewContext(`${FORMULA_SOURCE}\n${PROJECTION_SOURCE}\n${PROOF_VIEWS_SOURCE}\n${PLAYBACK_SOURCE}`, {
    window,
    document,
  });

  const trace = validateApplyFlatTrace(clone(FIXTURE_OBJ));
  const ui = window.MRWSelectorPlayback.mount({ trace, initialStep: 37 }, document, window);

  // Default view is Proof Net in Logical core mode with animated cut arch.
  assert.equal(ui.getState().activeView, 'proofnet');
  assert.equal(ui.getState().logicalCoreOnly, true);
  assert.equal(byId.get('proofnet-stage').hidden, false);
  assert.equal(byId.get('gentzen-stage').hidden, true);
  assert.equal(byId.get('dag-stage').hidden, true);
  const cutArch = byId.get('proofnet-canvas-wrap').findAll(n => n.getAttribute('data-cut-arch') === 'accepted')[0];
  assert.ok(cutArch);

  // Switch to Gentzen Tree via tab click, test zoom controls, dotted styles (vertical vs cone),
  // and click behaviors (drill-in with breadcrumbs vs expand inline with refold).
  byId.get('view-gentzen').dispatch('click');
  assert.equal(ui.getState().activeView, 'gentzen');
  assert.equal(ui.getState().gentzenDottedStyle, 'vertical');
  assert.equal(ui.getState().gentzenBranchAction, 'drill');
  assert.equal(byId.get('gentzen-stage').hidden, false);
  assert.equal(byId.get('proofnet-stage').hidden, true);
  assert.equal(byId.get('gentzen-scroll').getAttribute('class'), 'gentzen-scale-80');
  byId.get('btn-zoom-out').dispatch('click');
  assert.equal(byId.get('gentzen-scroll').getAttribute('class'), 'gentzen-scale-65');
  byId.get('btn-zoom-in').dispatch('click');
  assert.equal(byId.get('gentzen-scroll').getAttribute('class'), 'gentzen-scale-80');
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:30').length > 0);
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('class')?.includes('gentzen-vertical-dots')).length > 0);

  // Clicking a conclusion node inspects it WITHOUT hijacking or collapsing the Gentzen root!
  const line30Concl = byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-node') === 'line:30')[0];
  assert.ok(line30Concl);
  line30Concl.dispatch('click');
  assert.equal(ui.getState().selectedNodeId, 'line:30');
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:31').length > 0);

  // Switch dotted style to cone (△ 𝒟ᵢ) via dropdown.
  byId.get('gentzen-dotted-style').value = 'cone';
  byId.get('gentzen-dotted-style').dispatch('change');
  assert.equal(ui.getState().gentzenDottedStyle, 'cone');
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('class') === 'gentzen-cone-svg').length > 0);

  // Default click action ('drill'): clicking 𝒟₁ (line:22) drills into line:22 with breadcrumbs.
  const drillTrigger = byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-capsule') === 'line:22')[0];
  assert.ok(drillTrigger);
  drillTrigger.dispatch('click');
  assert.equal(ui.getState().gentzenDrillStack.length, 1);
  assert.equal(ui.getState().gentzenDrillStack[0].id, 'line:22');
  assert.match(byId.get('gentzen-breadcrumbs').textContent, /Main \(line:31\)/);
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:22').length > 0);

  // Stepping via goToStep clears drill stack automatically so Gentzen never stays stuck.
  ui.goToStep(36);
  assert.equal(ui.getState().gentzenDrillStack.length, 0);
  ui.goToStep(37);
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:31').length > 0);

  // Switch click action to 'inline': clicking 𝒟₁ (line:22) unfolds line:22 in place with a refold button.
  byId.get('gentzen-branch-action').value = 'inline';
  byId.get('gentzen-branch-action').dispatch('change');
  assert.equal(ui.getState().gentzenBranchAction, 'inline');
  const inlineTrigger = byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-capsule') === 'line:22')[0];
  assert.ok(inlineTrigger);
  inlineTrigger.dispatch('click');
  assert.ok(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:22').length > 0);
  const refoldBtn = byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-refold-node') === 'line:22')[0];
  assert.ok(refoldBtn);
  refoldBtn.dispatch('click');
  assert.equal(byId.get('gentzen-scroll').findAll(n => n.getAttribute('data-gentzen-node') === 'line:22').length, 0);

  // Auto-fit shrinks scale automatically when Gentzen overflows container width (simulated clientWidth/scrollWidth).
  const scrollEl = byId.get('gentzen-scroll');
  Object.defineProperty(scrollEl, 'clientWidth', { value: 600, configurable: true });
  Object.defineProperty(scrollEl, 'scrollWidth', {
    get() {
      const cls = scrollEl.getAttribute('class') || '';
      if (cls === 'gentzen-scale-55') return 580;
      if (cls === 'gentzen-scale-65') return 660;
      return 780;
    },
    configurable: true,
  });
  byId.get('btn-fit').dispatch('click');
  assert.equal(scrollEl.getAttribute('class'), 'gentzen-scale-55');

  // Gentzen subbar stays populated at Step 1 (checking inputs) so dropdown controls remain visible from the start.
  ui.goToStep(1);
  assert.match(byId.get('gentzen-breadcrumbs').textContent, /checking inputs \(step 1 \/ 37\)/);
  ui.goToStep(37);

  // Toggle Logical core -> Full proof via button and keyboard shortcuts 3 -> 2 -> 1.
  byId.get('btn-logical-core').dispatch('click');
  assert.equal(ui.getState().logicalCoreOnly, false);
  assert.equal(byId.get('btn-logical-core').textContent, 'Full proof');

  document.dispatchKey('3');
  assert.equal(ui.getState().activeView, 'dag');
  assert.equal(byId.get('dag-stage').hidden, false);

  document.dispatchKey('2');
  assert.equal(ui.getState().activeView, 'gentzen');
  ui.goToStep(33);
  assert.match(byId.get('gentzen-scroll').textContent, /Common Antecedent Matched/);

  document.dispatchKey('1');
  assert.equal(ui.getState().activeView, 'proofnet');

  ui.dispose();
});
