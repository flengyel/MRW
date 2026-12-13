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
const PROJECTION_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorProjection.js'), 'utf8');
const PLAYBACK_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', 'selectorPlayback.js'), 'utf8');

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
    const tag = id === 'step-slider' ? 'input' : id === 'speed-select' ? 'select' : id.startsWith('btn-') ? 'button' : 'div';
    const node = new FakeElement(tag);
    node.setAttribute('id', id);
    if (id === 'speed-select') node.value = '1';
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
  // Transitive edge from line:1 to line:11 must now exist with via containing omitted vertices.
  const projected = hiddenProj.edges.find(e => e.from === 'line:1' && e.to === 'line:11');
  assert.ok(projected);
  assert.ok(projected.via.includes('line:5'));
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
  vm.runInNewContext(`${PROJECTION_SOURCE}\n${PLAYBACK_SOURCE}`, sandbox);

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
