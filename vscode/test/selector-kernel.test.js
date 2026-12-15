'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { resolveKernelExecutable, inspectKernel, runApplyFlat, writeReceiptFile } = require('../src/selectorKernel');
const { registerSelectorKernel } = require('../src/selectorController');
const { RECEIPT_SCHEMA } = require('../src/selectorTrace');

const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'rust-trace-0.json');
const FIXTURE_RAW = fs.readFileSync(FIXTURE_PATH, 'utf8');
const FIXTURE_OBJ = JSON.parse(FIXTURE_RAW);

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mrw-selector-test-'));
}

function writeFakeKernelScript(dir, mode = 'accept') {
  const scriptPath = path.join(dir, `fake-ask-kernel-${mode}.js`);
  const content = `#!${process.execPath}
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const args = process.argv.slice(2);
const mode = ${JSON.stringify(mode)};
const fixturePath = ${JSON.stringify(FIXTURE_PATH)};

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

if (args[0] === 'info' && args[1] === '--json') {
  process.stdout.write(JSON.stringify({
    schema: 'ask.kernel-info',
    version: 1,
    kernel: {
      name: 'ask-kernel',
      crate: 'artemov-selector-kernel',
      version: '0.1.0',
      git_commit: null,
      profile: 'release',
      apply_flat_trace_schema: 'ask.apply-flat-trace',
      apply_flat_trace_version: 1,
    },
  }));
  process.exit(0);
}

if (mode === 'sleep') {
  setTimeout(() => process.exit(0), 10000);
  return;
}

if (mode === 'usage') {
  process.stderr.write('usage error: missing argument\\n');
  process.exit(2);
}

if (args[0] === 'apply-flat' && args[1] === '--trace-json') {
  const majorPath = args[2];
  const minorPath = args[3];
  const goalPath = args[4];
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

  const trace = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const files = [majorPath, minorPath, goalPath];
  for (let i = 0; i < 3; i++) {
    const buf = fs.readFileSync(files[i]);
    trace.inputs[i].sha256 = sha(buf);
    trace.inputs[i].bytes = buf.length;
  }

  if (mode === 'mutate-input') {
    fs.appendFileSync(majorPath, Buffer.from([0xaa]));
  }

  if (mode === 'reject') {
    trace.steps = trace.steps.slice(0, 33);
    trace.steps.push({
      step: 34,
      kind: 'verdict',
      node_id: null,
      formula: trace.inputs[2].conclusion,
      rule: null,
      premises: [],
      detail: 'Rejected: antecedent mismatch.',
    });
    trace.common_antecedent.matched = false;
    trace.common_antecedent.minor_merged_record_index = trace.common_antecedent.merged_record_index + 1;
    trace.result = null;
    trace.verification = {
      replay_checked: false,
      verdict: 'rejected',
      error: 'antecedent mismatch',
      scope: 'concrete_instance_only',
    };
    process.stdout.write(JSON.stringify(trace));
    process.stderr.write('invalid: antecedent mismatch\\n');
    process.exit(1);
  }

  if (mode === 'bad-trace') {
    trace.steps[33].premises = ['line:11', 'line:25'];
    process.stdout.write(JSON.stringify(trace));
    process.exit(0);
  }

  if (mode === 'bad-utf8') {
    process.stdout.write(Buffer.from([0x7b, 0xff, 0xfe, 0x7d]));
    process.exit(0);
  }

  if (outPath) {
    const hex = trace.result.buss_hex.slice(2);
    const padded = hex.length % 2 ? '0' + hex : hex;
    fs.writeFileSync(outPath, Buffer.from(padded, 'hex'));
  }
  process.stdout.write(JSON.stringify(trace));
  process.exit(0);
}

process.stderr.write('unexpected args: ' + JSON.stringify(args));
process.exit(2);
`;
  fs.writeFileSync(scriptPath, content, { mode: 0o755 });
  return scriptPath;
}

function writeSampleInputs(dir) {
  const majorPath = path.join(dir, 'major.buss');
  const minorPath = path.join(dir, 'minor.buss');
  const goalPath = path.join(dir, 'goal.buss');
  fs.writeFileSync(majorPath, Buffer.from('major-proof-bytes'));
  fs.writeFileSync(minorPath, Buffer.from('minor-proof-bytes'));
  fs.writeFileSync(goalPath, Buffer.from('goal-formula-bytes'));
  return { majorPath, minorPath, goalPath };
}

test('inspectKernel hashes executable and validates ask.kernel-info v1', async () => {
  const dir = makeTempDir();
  try {
    const bin = writeFakeKernelScript(dir, 'accept');
    const id = await inspectKernel(bin);
    assert.equal(id.binaryPath, fs.realpathSync(bin));
    assert.equal(id.binarySha256, sha256(fs.readFileSync(bin)));
    assert.equal(id.kernelInfo.kernel.name, 'ask-kernel');
    assert.equal(id.kernelInfo.kernel.apply_flat_trace_version, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runApplyFlat produces verified receipt on accept (exit 0) and verifies --out bytes', async () => {
  const dir = makeTempDir();
  try {
    const bin = writeFakeKernelScript(dir, 'accept');
    const { majorPath, minorPath, goalPath } = writeSampleInputs(dir);
    const outPath = path.join(dir, 'application.buss');

    const res = await runApplyFlat({ executable: bin, majorPath, minorPath, goalPath, outPath });
    assert.equal(res.receipt.schema, RECEIPT_SCHEMA);
    assert.equal(res.receipt.exit_code, 0);
    assert.equal(res.receipt.trace.verification.verdict, 'accepted');
    assert.equal(res.outputFile.sha256, FIXTURE_OBJ.result.sha256);
    assert.equal(res.outputFile.bytes, FIXTURE_OBJ.result.bytes);

    // writeReceiptFile writes mode 0600 and refuses overwrite.
    const receiptPath = path.join(dir, 'saved.mrw-selector.json');
    await writeReceiptFile(receiptPath, res.receipt);
    const mode = fs.statSync(receiptPath).mode & 0o777;
    assert.equal(mode, 0o600);
    await assert.rejects(() => writeReceiptFile(receiptPath, res.receipt), /Refusing to overwrite/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runApplyFlat wraps rejected trace (exit 1) as a valid rejected receipt', async () => {
  const dir = makeTempDir();
  try {
    const bin = writeFakeKernelScript(dir, 'reject');
    const { majorPath, minorPath, goalPath } = writeSampleInputs(dir);

    const res = await runApplyFlat({ executable: bin, majorPath, minorPath, goalPath });
    assert.equal(res.receipt.exit_code, 1);
    assert.equal(res.receipt.trace.verification.verdict, 'rejected');
    assert.equal(res.receipt.trace.result, null);
    assert.equal(res.receipt.trace.steps.length, 34);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runApplyFlat rejects exit 2 CLI errors, concurrent input mutation, timeout, abort, and missing binary', async () => {
  const dir = makeTempDir();
  try {
    const { majorPath, minorPath, goalPath } = writeSampleInputs(dir);

    await assert.rejects(
      () => runApplyFlat({ executable: path.join(dir, 'missing-ask-kernel'), majorPath, minorPath, goalPath }),
      /not found/
    );

    const usageBin = writeFakeKernelScript(dir, 'usage');
    await assert.rejects(
      () => runApplyFlat({ executable: usageBin, majorPath, minorPath, goalPath }),
      /CLI\/I\/O error \(exit 2\)/
    );

    const mutBin = writeFakeKernelScript(dir, 'mutate-input');
    await assert.rejects(
      () => runApplyFlat({ executable: mutBin, majorPath, minorPath, goalPath }),
      /changed during selector-kernel execution/
    );

    const sleepBin = writeFakeKernelScript(dir, 'sleep');
    await assert.rejects(
      () => runApplyFlat({ executable: sleepBin, majorPath, minorPath, goalPath, timeoutMs: 120 }),
      /timed out/
    );

    const badTraceBin = writeFakeKernelScript(dir, 'bad-trace');
    await assert.rejects(
      () => runApplyFlat({ executable: badTraceBin, majorPath, minorPath, goalPath }),
      /Modus ponens premises/
    );

    const badUtf8Bin = writeFakeKernelScript(dir, 'bad-utf8');
    await assert.rejects(
      () => runApplyFlat({ executable: badUtf8Bin, majorPath, minorPath, goalPath }),
      /not valid UTF-8/
    );

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await assert.rejects(
      () => runApplyFlat({ executable: sleepBin, majorPath, minorPath, goalPath, signal: ac.signal }),
      /cancelled/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('selectorController opens traces offline with zero executable and wires run/inspect/save commands', async () => {
  const dir = makeTempDir();
  try {
    const handlers = new Map();
    const panels = [];
    const shown = [];
    const warnings = [];
    const infos = [];
    let configuredExecutable = '';
    let saveTarget = path.join(dir, 'saved-from-ui.mrw-selector.json');

    const updates = [];
    let nextOpenDialogResult = null;
    let openDialogCount = 0;

    const vscode = {
      ViewColumn: { Beside: 2 },
      ProgressLocation: { Notification: 15 },
      ConfigurationTarget: { Global: 1 },
      Uri: {
        file: p => ({ fsPath: p }),
        joinPath: (base, name) => ({ fsPath: path.join(base.fsPath, name) }),
      },
      workspace: {
        workspaceFolders: [{ uri: { fsPath: dir } }],
        getConfiguration: () => ({
          get: (key, fallback) => (key === 'selectorKernelExecutable' ? configuredExecutable : fallback),
          update: async (key, value, target) => {
            updates.push({ key, value, target });
            if (key === 'selectorKernelExecutable') configuredExecutable = value;
          },
        }),
      },
      window: {
        activeTextEditor: null,
        showOpenDialog: async () => {
          openDialogCount += 1;
          return nextOpenDialogResult;
        },
        createWebviewPanel: (viewType, title) => {
          let onMsg = null;
          const panel = {
            viewType,
            title,
            webview: {
              html: '',
              onDidReceiveMessage: fn => {
                onMsg = fn;
              },
            },
            sendMessage: msg => onMsg?.(msg),
            dispose() {},
          };
          panels.push(panel);
          return panel;
        },
        showSaveDialog: async () => ({ fsPath: saveTarget }),
        showWarningMessage: m => warnings.push(m),
        showInformationMessage: m => infos.push(m),
        showErrorMessage: m => {
          throw new Error(m);
        },
        withProgress: async (_opts, fn) => fn({}, { onCancellationRequested: () => ({ dispose() {} }) }),
      },
    };

    const context = { subscriptions: [] };
    registerSelectorKernel({
      vscode,
      context,
      register: (id, fn) => handlers.set(id, fn),
      show: async (body, title) => shown.push({ body, title }),
    });

    // 1. Offline trace viewing works with empty mrw.selectorKernelExecutable.
    const opened = await handlers.get('mrw.openSelectorTrace')(FIXTURE_PATH);
    assert.equal(opened.kind, 'trace');
    assert.equal(panels.length, 1);
    assert.match(panels[0].webview.html, /ask\.apply-flat-trace/);

    // 2. When unconfigured and absent from PATH, cancelling the locate picker returns null cleanly.
    nextOpenDialogResult = null;
    assert.equal(await handlers.get('mrw.inspectSelectorKernel')({ envPath: '' }), null);
    assert.equal(openDialogCount, 1);
    assert.equal(updates.length, 0);

    // 2b. Selecting an invalid binary via picker rejects and does NOT save it to settings.
    const badFile = path.join(dir, 'not-a-kernel.sh');
    fs.writeFileSync(badFile, '#!/bin/sh\necho bad\nexit 1\n', { mode: 0o755 });
    nextOpenDialogResult = [{ fsPath: badFile }];
    await assert.rejects(
      () => handlers.get('mrw.inspectSelectorKernel')({ envPath: '' }),
      /identity check failed/
    );
    assert.equal(updates.length, 0);
    assert.equal(configuredExecutable, '');

    // 2c. Auto-discovery from PATH works with zero picker prompt when ask-kernel is on PATH.
    const binDir = path.join(dir, 'bin');
    fs.mkdirSync(binDir);
    const acceptBin = writeFakeKernelScript(dir, 'accept');
    const pathBin = path.join(binDir, 'ask-kernel');
    fs.copyFileSync(acceptBin, pathBin);
    fs.chmodSync(pathBin, 0o755);
    assert.equal(resolveKernelExecutable('', { envPath: `.:${binDir}` }), fs.realpathSync(pathBin));
    assert.equal(resolveKernelExecutable('', { envPath: '.' }), null);

    const beforePathCount = openDialogCount;
    const fromPath = await handlers.get('mrw.inspectSelectorKernel')({ envPath: binDir });
    assert.equal(fromPath.kernelInfo.kernel.name, 'ask-kernel');
    assert.equal(openDialogCount, beforePathCount);
    assert.equal(updates.length, 0);

    // 2d. Selecting a valid binary via picker verifies, saves to settings, and completes immediately.
    nextOpenDialogResult = [{ fsPath: acceptBin }];
    const id = await handlers.get('mrw.inspectSelectorKernel')({ envPath: '' });
    assert.equal(id.kernelInfo.kernel.name, 'ask-kernel');
    assert.equal(updates.length, 1);
    assert.equal(updates[0].key, 'selectorKernelExecutable');
    assert.equal(updates[0].value, fs.realpathSync(acceptBin));
    assert.equal(shown.length, 2);
    assert.equal(shown[1].title, 'Artemov-selector-kernel-identity');
    assert.match(shown[1].body, /concrete_instance_only/);
    assert.match(shown[1].body, /Binary SHA-256/);

    // 3. Subsequent run uses the saved setting directly without re-prompting.
    const { majorPath, minorPath, goalPath } = writeSampleInputs(dir);
    await handlers.get('mrw.runSelectorApplication')({ majorPath, minorPath, goalPath, envPath: '' });
    assert.equal(panels.length, 2);
    assert.match(panels[1].title, /Accepted/);

    await panels[1].sendMessage({ type: 'save_receipt' });
    assert.equal(fs.existsSync(saveTarget), true);
    assert.equal(infos.length, 1);

    // 4. Reopen saved receipt offline (unset executable first to prove zero Rust invocation!).
    configuredExecutable = '';
    const reopened = await handlers.get('mrw.openSelectorTrace')(saveTarget);
    assert.equal(reopened.kind, 'receipt');
    assert.equal(reopened.receipt.schema, RECEIPT_SCHEMA);
    assert.equal(panels.length, 3);

    // 5. Rejected run opens playback panel and warns user.
    configuredExecutable = writeFakeKernelScript(dir, 'reject');
    await handlers.get('mrw.runSelectorApplication')({ majorPath, minorPath, goalPath });
    assert.equal(panels.length, 4);
    assert.match(panels[3].title, /Rejected/);
    assert.equal(warnings.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeReceiptFile uses atomic no-overwrite staging with cleanup on ENOSPC, races, symlinks, and post-link failure', async () => {
  const dir = fs.realpathSync(makeTempDir());
  const fsp = fs.promises;
  const { createReceipt, parseSavedDocument } = require('../src/selectorTrace');
  const makeReceipt = capturedAt =>
    createReceipt({
      binaryPath: '/opt/ask-kernel',
      binarySha256: 'c'.repeat(64),
      kernelInfo: {
        schema: 'ask.kernel-info',
        version: 1,
        kernel: {
          name: 'ask-kernel',
          crate: 'artemov-selector-kernel',
          version: '0.1.0',
          git_commit: null,
          profile: 'release',
          apply_flat_trace_schema: 'ask.apply-flat-trace',
          apply_flat_trace_version: 1,
        },
      },
      inputFiles: FIXTURE_OBJ.inputs.map(i => ({ ...i, path: `/tmp/${i.role}.buss` })),
      rawTraceText: FIXTURE_RAW,
      trace: JSON.parse(FIXTURE_RAW),
      exitCode: 0,
      capturedAt,
    });

  try {
    // 1. Mid-write ENOSPC leaves destination free and removes staging temp file; retry succeeds.
    const retryTarget = path.join(dir, 'retry.mrw-selector.json');
    const origOpen = fsp.open;
    let injected = false;
    fsp.open = async (...args) => {
      const h = await origOpen(...args);
      if (typeof args[0] === 'string' && path.dirname(args[0]) === dir && !injected) {
        const origWrite = h.writeFile.bind(h);
        h.writeFile = async value => {
          await origWrite(Buffer.from(value).subarray(0, 37));
          injected = true;
          throw Object.assign(new Error('Simulated ENOSPC'), { code: 'ENOSPC' });
        };
      }
      return h;
    };
    try {
      await assert.rejects(() => writeReceiptFile(retryTarget, makeReceipt('2026-12-13T12:00:00.000Z')), /ENOSPC/);
    } finally {
      fsp.open = origOpen;
    }
    assert.equal(injected, true);
    assert.equal(fs.existsSync(retryTarget), false);
    assert.deepEqual(fs.readdirSync(dir), []);

    await writeReceiptFile(retryTarget, makeReceipt('2026-12-13T12:00:01.000Z'));
    assert.equal(fs.statSync(retryTarget).mode & 0o777, 0o600);
    assert.equal(parseSavedDocument(fs.readFileSync(retryTarget, 'utf8')).kind, 'receipt');
    assert.deepEqual(fs.readdirSync(dir), ['retry.mrw-selector.json']);

    // 2. Two concurrent writers racing on the same target: exactly one wins, file stays valid & 0600, no temp debris.
    const raceTarget = path.join(dir, 'race.mrw-selector.json');
    const results = await Promise.allSettled([
      writeReceiptFile(raceTarget, makeReceipt('2026-12-13T12:01:00.000Z')),
      writeReceiptFile(raceTarget, makeReceipt('2026-12-13T12:02:00.000Z')),
    ]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter(r => r.status === 'rejected').length, 1);
    assert.match(results.find(r => r.status === 'rejected').reason.message, /Refusing to overwrite/);
    assert.equal(fs.statSync(raceTarget).mode & 0o777, 0o600);
    assert.equal(parseSavedDocument(fs.readFileSync(raceTarget, 'utf8')).kind, 'receipt');
    assert.equal(fs.readdirSync(dir).some(f => f.startsWith('.mrw-selector-stage-')), false);

    // 3. Symlink destination (dangling and live) and symlink parent directory are rejected cleanly.
    const danglingLink = path.join(dir, 'dangling.mrw-selector.json');
    fs.symlinkSync(path.join(dir, 'nonexistent-target.json'), danglingLink);
    await assert.rejects(
      () => writeReceiptFile(danglingLink, makeReceipt('2026-12-13T12:03:00.000Z')),
      /symlink/
    );
    assert.equal(fs.existsSync(path.join(dir, 'nonexistent-target.json')), false);

    const realSub = path.join(dir, 'real-sub');
    const linkSub = path.join(dir, 'link-sub');
    fs.mkdirSync(realSub);
    fs.symlinkSync(realSub, linkSub);
    await assert.rejects(
      () => writeReceiptFile(path.join(linkSub, 'out.mrw-selector.json'), makeReceipt('2026-12-13T12:03:00.000Z')),
      /symlink parent/
    );

    // 4. Failure after publication (post-link unlink failure) preserves the published destination intact.
    const postFailTarget = path.join(dir, 'post-fail.mrw-selector.json');
    const origUnlink = fsp.unlink;
    let unlinkedStagePath = null;
    fsp.unlink = async p => {
      if (typeof p === 'string' && path.basename(p).startsWith('.mrw-selector-stage-')) {
        unlinkedStagePath = p;
        throw Object.assign(new Error('Simulated post-link unlink failure'), { code: 'EIO' });
      }
      return origUnlink(p);
    };
    try {
      await assert.rejects(
        () => writeReceiptFile(postFailTarget, makeReceipt('2026-12-13T12:04:00.000Z')),
        err => err.published === true && /staging cleanup failed/.test(err.message)
      );
    } finally {
      fsp.unlink = origUnlink;
    }
    assert.equal(fs.existsSync(postFailTarget), true);
    assert.equal(parseSavedDocument(fs.readFileSync(postFailTarget, 'utf8')).kind, 'receipt');
    if (unlinkedStagePath && fs.existsSync(unlinkedStagePath)) fs.unlinkSync(unlinkedStagePath);

    // 5. Size limit (> 8 MiB) refused without creating any destination or staging file.
    const hugeTarget = path.join(dir, 'huge.mrw-selector.json');
    const hugeReceipt = makeReceipt('2026-12-13T12:05:00.000Z');
    hugeReceipt.trace.steps[0].detail = 'x'.repeat(2048);
    // Construct an oversized valid-looking receipt via an 8 MiB+ JSON serialization check
    const oversized = { ...hugeReceipt, captured_at: '2026-12-13T12:05:00.000Z' };
    oversized.trace.steps = Array.from({ length: 100 }, (_, i) => ({ ...oversized.trace.steps[0], step: i + 1 }));
    await assert.rejects(() => writeReceiptFile(hugeTarget, oversized));
    assert.equal(fs.existsSync(hugeTarget), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mrw.openSelectorTrace honors editor/title Uri, preserves palette/picker/string routes, and rejects unsupported resources', async () => {
  const dir = fs.realpathSync(makeTempDir());
  const { pathToFileURL } = require('node:url');
  const { createReceipt } = require('../src/selectorTrace');
  const receipt = createReceipt({
    binaryPath: '/opt/ask-kernel',
    binarySha256: 'c'.repeat(64),
    kernelInfo: {
      schema: 'ask.kernel-info',
      version: 1,
      kernel: {
        name: 'ask-kernel',
        crate: 'artemov-selector-kernel',
        version: '0.1.0',
        git_commit: null,
        profile: 'release',
        apply_flat_trace_schema: 'ask.apply-flat-trace',
        apply_flat_trace_version: 1,
      },
    },
    inputFiles: FIXTURE_OBJ.inputs.map(i => ({ ...i, path: `/tmp/${i.role}.buss` })),
    rawTraceText: FIXTURE_RAW,
    trace: JSON.parse(FIXTURE_RAW),
    exitCode: 0,
    capturedAt: '2026-12-13T12:00:00.000Z',
  });

  try {
    const fileA = path.join(dir, 'A.mrw-selector.json');
    const fileB = path.join(dir, 'B.mrw-selector.json');
    await writeReceiptFile(fileA, receipt);
    await writeReceiptFile(fileB, receipt);

    const fileUri = fsPath => ({ scheme: 'file', path: fsPath, fsPath, toString: () => pathToFileURL(fsPath).href });
    const handlers = new Map();
    let pickerCalls = 0;
    let pickerSelection = null;
    const vscode = {
      Uri: { file: fileUri, isUri: u => !!u?.scheme && typeof u.path === 'string' },
      ViewColumn: { Beside: 2 },
      window: {
        activeTextEditor: { document: { uri: fileUri(fileB) } },
        showOpenDialog: async () => {
          pickerCalls += 1;
          return pickerSelection;
        },
        createWebviewPanel: () => ({ webview: { html: '', onDidReceiveMessage() {} }, dispose() {} }),
      },
    };
    registerSelectorKernel({
      vscode,
      context: { subscriptions: [] },
      register: (id, fn) => handlers.set(id, fn),
    });
    const openTrace = handlers.get('mrw.openSelectorTrace');

    // 1. Supplied editor/title Uri for A takes precedence when B is active.
    const fromTitleWithB = await openTrace(fileUri(fileA), { groupId: 1 });
    assert.equal(fromTitleWithB.filePath, fileA);
    assert.equal(fromTitleWithB.originMode, 'saved_receipt');
    assert.equal(pickerCalls, 0);

    // 2. Supplied editor/title Uri for A works when no editor is active.
    vscode.window.activeTextEditor = null;
    const fromTitleNoEditor = await openTrace(fileUri(fileA), { groupId: 1 });
    assert.equal(fromTitleNoEditor.filePath, fileA);
    assert.equal(pickerCalls, 0);

    // 3. Unsupported scheme rejects cleanly without falling back to B or picker.
    vscode.window.activeTextEditor = { document: { uri: fileUri(fileB) } };
    await assert.rejects(
      () => openTrace({ scheme: 'untitled', path: '/untitled-1', fsPath: '/untitled-1' }),
      /unsupported resource \(untitled\)/
    );
    await assert.rejects(
      () => openTrace({ scheme: 'git', path: fileA, fsPath: fileA }),
      /unsupported resource \(git\)/
    );
    assert.equal(pickerCalls, 0);

    // 4. Command Palette (no arg) opens active .mrw-selector.json editor B without picker.
    const fromPaletteActive = await openTrace();
    assert.equal(fromPaletteActive.filePath, fileB);
    assert.equal(pickerCalls, 0);

    // 5. Command Palette (no arg, non-selector active editor) uses picker; cancel returns null.
    vscode.window.activeTextEditor = { document: { uri: fileUri(path.join(dir, 'notes.md')) } };
    pickerSelection = null;
    assert.equal(await openTrace(), null);
    assert.equal(pickerCalls, 1);

    pickerSelection = [fileUri(fileA)];
    const fromPicker = await openTrace();
    assert.equal(fromPicker.filePath, fileA);
    assert.equal(pickerCalls, 2);

    // 6. Direct string path continues to work.
    const fromString = await openTrace(fileB);
    assert.equal(fromString.filePath, fileB);
    assert.equal(pickerCalls, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mrw.openSelectorExample, workspace QuickPick, and binary-picker .json/.buss guards work cleanly', async () => {
  const dir = fs.realpathSync(makeTempDir());
  const { createReceipt } = require('../src/selectorTrace');
  const { BUNDLED_EXAMPLE_PATH, BUNDLED_RUN_SAMPLES, resolveDefaultBussDir, listSavedSelectorRecords } = require('../src/selectorController');
  const receipt = createReceipt({
    binaryPath: '/opt/ask-kernel',
    binarySha256: 'c'.repeat(64),
    kernelInfo: {
      schema: 'ask.kernel-info',
      version: 1,
      kernel: {
        name: 'ask-kernel',
        crate: 'artemov-selector-kernel',
        version: '0.1.0',
        git_commit: null,
        profile: 'release',
        apply_flat_trace_schema: 'ask.apply-flat-trace',
        apply_flat_trace_version: 1,
      },
    },
    inputFiles: FIXTURE_OBJ.inputs.map(i => ({ ...i, path: `/tmp/${i.role}.buss` })),
    rawTraceText: FIXTURE_RAW,
    trace: JSON.parse(FIXTURE_RAW),
    exitCode: 0,
    capturedAt: '2026-12-13T12:00:00.000Z',
  });

  try {
    assert.equal(fs.existsSync(BUNDLED_EXAMPLE_PATH), true);
    const proofsDir = path.join(dir, 'selector-proofs');
    fs.mkdirSync(proofsDir);
    const recPath = path.join(proofsDir, 'demo.mrw-selector.json');
    await writeReceiptFile(recPath, receipt);
    const listed = listSavedSelectorRecords(dir);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].filePath, recPath);

    const handlers = new Map();
    const panels = [];
    const quickPicks = [];
    let openDialogSelection = null;
    const vscode = {
      Uri: { file: p => ({ scheme: 'file', path: p, fsPath: p }) },
      ViewColumn: { Beside: 2 },
      workspace: {
        workspaceFolders: [{ uri: { fsPath: dir } }],
        getConfiguration: () => ({ get: (_k, d) => d }),
      },
      window: {
        activeTextEditor: null,
        showQuickPick: async items => quickPicks.shift()?.(items),
        showOpenDialog: async () => openDialogSelection,
        createWebviewPanel: (viewType, title) => {
          const panel = { viewType, title, webview: { html: '', onDidReceiveMessage() {} }, dispose() {} };
          panels.push(panel);
          return panel;
        },
      },
    };
    registerSelectorKernel({
      vscode,
      context: { subscriptions: [] },
      register: (id, fn) => handlers.set(id, fn),
    });

    // 1. Bundled example opens directly offline with zero executable.
    const ex = await handlers.get('mrw.openSelectorExample')();
    assert.equal(ex.filePath, fs.realpathSync(BUNDLED_EXAMPLE_PATH));
    assert.equal(ex.trace.steps.length, 37);
    assert.match(panels[0].title, /Example.*PA Modus Ponens/);

    // 2. QuickPick lists saved workspace record, bundled example, and browse fallback.
    quickPicks.push(items => {
      assert.ok(items.some(i => i.label === 'demo.mrw-selector.json'));
      assert.ok(items.some(i => i.action === 'example'));
      assert.ok(items.some(i => i.action === 'browse'));
      return items.find(i => i.label === 'demo.mrw-selector.json');
    });
    const pickedRec = await handlers.get('mrw.openSelectorTrace')();
    assert.equal(pickedRec.filePath, recPath);
    assert.equal(pickedRec.originMode, 'saved_receipt');

    // 3. Binary picker rejects accidental .json and .buss selections with helpful guidance.
    openDialogSelection = [{ fsPath: recPath }];
    await assert.rejects(
      () => handlers.get('mrw.inspectSelectorKernel')({ envPath: '' }),
      /Play Artemov Proof/
    );
    openDialogSelection = [{ fsPath: path.join(dir, 'major-0.buss') }];
    await assert.rejects(
      () => handlers.get('mrw.inspectSelectorKernel')({ envPath: '' }),
      /\.buss proof file/
    );

    // 4. All 3 bundled .buss live samples exist on disk and run with zero file-picker prompts via QuickPick.
    assert.equal(BUNDLED_RUN_SAMPLES.length, 3);
    for (const s of BUNDLED_RUN_SAMPLES) {
      assert.equal(fs.existsSync(s.major), true, `missing ${s.major}`);
      assert.equal(fs.existsSync(s.minor), true, `missing ${s.minor}`);
      assert.equal(fs.existsSync(s.goal), true, `missing ${s.goal}`);
    }
    const acceptBin = writeFakeKernelScript(dir, 'accept');
    const stateStore = new Map();
    const handlers2 = new Map();
    const panels2 = [];
    let openDialogCount2 = 0;
    const quickPicks2 = [];
    const vscode2 = {
      Uri: { file: p => ({ scheme: 'file', path: p, fsPath: p }) },
      ViewColumn: { Beside: 2 },
      workspace: {
        workspaceFolders: [{ uri: { fsPath: dir } }],
        getConfiguration: () => ({ get: (k, d) => (k === 'selectorKernelExecutable' ? acceptBin : d) }),
      },
      window: {
        activeTextEditor: null,
        showQuickPick: async items => quickPicks2.shift()?.(items),
        showOpenDialog: async () => {
          openDialogCount2 += 1;
          return null;
        },
        showSaveDialog: async () => ({ fsPath: path.join(os.tmpdir(), `mrw-recent-${Date.now()}.mrw-selector.json`) }),
        showInformationMessage: () => {},
        createWebviewPanel: (viewType, title) => {
          let onMsg = null;
          const panel = {
            viewType,
            title,
            webview: { html: '', onDidReceiveMessage: fn => { onMsg = fn; } },
            sendMessage: msg => onMsg?.(msg),
            dispose() {},
          };
          panels2.push(panel);
          return panel;
        },
        withProgress: async (_opts, fn) => fn({}, { onCancellationRequested: () => ({ dispose() {} }) }),
      },
    };
    registerSelectorKernel({
      vscode: vscode2,
      context: {
        subscriptions: [],
        globalState: {
          get: (k, d) => (stateStore.has(k) ? stateStore.get(k) : d),
          update: async (k, v) => { stateStore.set(k, v); },
        },
      },
      register: (id, fn) => handlers2.set(id, fn),
    });

    quickPicks2.push(items => {
      assert.equal(items.filter(i => i.action === 'sample').length, 3);
      return items.find(i => i.sample?.id === 'pa-0');
    });
    const sampleRun = await handlers2.get('mrw.runSelectorApplication')();
    assert.equal(sampleRun.receipt.exit_code, 0);
    assert.equal(openDialogCount2, 0);
    assert.ok(resolveDefaultBussDir('', dir) === dir);

    // Saving a verification record outside the workspace remembers it in recent records for Play Artemov Proof.
    let savedRecent = null;
    try {
      await panels2[0].sendMessage({ type: 'save_receipt' });
      const recentList = stateStore.get('mrw.selectorRecentRecords') || [];
      assert.equal(recentList.length, 1);
      savedRecent = recentList[0];
      const merged = listSavedSelectorRecords(dir, recentList);
      assert.ok(merged.some(r => r.filePath === savedRecent));
    } finally {
      if (savedRecent && fs.existsSync(savedRecent)) fs.unlinkSync(savedRecent);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
