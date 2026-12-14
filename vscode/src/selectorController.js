'use strict';

const fs = require('fs');
const path = require('path');
const { MAX_TRACE_BYTES, decodeStrictUtf8, parseSavedDocument } = require('./selectorTrace');
const { resolveKernelExecutable, inspectKernel, runApplyFlat, writeReceiptFile } = require('./selectorKernel');
const { createSelectorTracePanel } = require('./selectorTraceView');

const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
const BUNDLED_EXAMPLE_PATH = path.join(__dirname, '..', 'media', 'selector-examples', 'pa-modus-ponens.json');
const MAX_WORKSPACE_RECORDS = 50;

function listSavedSelectorRecords(workspaceRoot) {
  if (!workspaceRoot || typeof workspaceRoot !== 'string') return [];
  const dirs = [
    { dir: path.join(workspaceRoot, 'selector-proofs'), folderLabel: 'selector-proofs/' },
    { dir: workspaceRoot, folderLabel: 'workspace root' },
  ];
  const found = [];
  const seen = new Set();
  for (const { dir, folderLabel } of dirs) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (found.length >= MAX_WORKSPACE_RECORDS) break;
      if (!entry.isFile() || !/\.mrw-selector\.json$/i.test(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);
      try {
        const stat = fs.lstatSync(fullPath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        found.push({
          name: entry.name,
          filePath: fullPath,
          folderLabel,
          mtimeMs: stat.mtimeMs || 0,
        });
      } catch {
        // Ignore unreadable or transiently removed files.
      }
    }
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  return found;
}

async function readBoundedUtf8File(filePath, maxBytes = MAX_TRACE_BYTES, label = 'selector trace file') {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0')) {
    throw new Error(`Invalid ${label} path.`);
  }
  const realPath = await fs.promises.realpath(filePath.trim());
  let handle;
  try {
    handle = await fs.promises.open(realPath, fs.constants.O_RDONLY | O_NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error(`${label} must be a regular file.`);
    if (stat.size > maxBytes) {
      throw new Error(`${label} exceeds the ${maxBytes}-byte limit (${stat.size} bytes).`);
    }
    const chunks = [];
    const buf = Buffer.allocUnsafe(Math.min(65536, Math.max(4096, stat.size || 4096)));
    let total = 0;
    while (true) {
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw new Error(`${label} grew past the ${maxBytes}-byte limit while reading.`);
      }
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
    const rawBytes = Buffer.concat(chunks, total);
    return { realPath, bytes: rawBytes, text: decodeStrictUtf8(rawBytes, label) };
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function formatIdentityMarkdown(identity) {
  const k = identity.kernelInfo.kernel;
  const lines = [
    '# Selector Kernel Identity (Rust)',
    '',
    `- **Executable:** \`${identity.binaryPath}\``,
    `- **Binary SHA-256:** \`${identity.binarySha256}\``,
    `- **Binary size:** ${identity.binaryBytes} bytes`,
    `- **Kernel:** \`${k.name}\` (${k.crate} ${k.version}, profile: \`${k.profile}\`)`,
    `- **Git commit:** ${k.git_commit ? `\`${k.git_commit}\`` : '_none embedded at build time_'}`,
    `- **Trace schema:** \`${k.apply_flat_trace_schema}\` v${k.apply_flat_trace_version}`,
    `- **Inspection time:** ${identity.durationMs} ms`,
    '',
    '> **Scope boundary:** `ask-kernel` checks concrete Hilbert proof instances via literal replay (`scope: concrete_instance_only`). It does not claim the open uniform PA verification theorem and never creates a Justification Logic `PremiseAdmission`.',
  ];
  return lines.join('\n');
}

function getConfiguredExecutable(vscode) {
  return String(vscode.workspace.getConfiguration('mrw').get('selectorKernelExecutable', '') || '').trim();
}

async function saveConfiguredExecutable(vscode, binaryPath) {
  const config = vscode.workspace.getConfiguration('mrw');
  if (typeof config?.update !== 'function') return;
  const target = vscode.ConfigurationTarget?.Global ?? true;
  await config.update('selectorKernelExecutable', binaryPath, target);
}

async function resolveOrLocateExecutable(vscode, kernelRunner, { explicit = null, envPath = process.env.PATH || '' } = {}) {
  if (explicit) return { executable: explicit, inspected: null, located: false };
  const configured = getConfiguredExecutable(vscode);
  if (configured) return { executable: configured, inspected: null, located: false };
  const onPath = (kernelRunner.resolveKernelExecutable || resolveKernelExecutable)('', { envPath });
  if (onPath) return { executable: onPath, inspected: null, located: false };

  const picked = await pickSingleFile(vscode, {
    title: 'Locate Rust ask-kernel executable (saved to mrw.selectorKernelExecutable)',
    filters: { 'All files': ['*'] },
  });
  if (!picked) return null;

  const pickedBase = path.basename(picked);
  if (/\.json$/i.test(pickedBase)) {
    throw new Error(
      `You selected a JSON file (${pickedBase}), not the Rust ask-kernel executable. To view a saved proof trace or record, run "MRW: Play Artemov Proof…" instead. To configure the Rust kernel, select the ask-kernel binary (for example, target/release/ask-kernel).`
    );
  }
  if (/\.buss$/i.test(pickedBase)) {
    throw new Error(
      `You selected a .buss proof file (${pickedBase}), not the Rust ask-kernel executable. First select the compiled ask-kernel binary (for example, target/release/ask-kernel); MRW will ask for the major, minor, and goal .buss files next.`
    );
  }

  // Verify the selected binary speaks ask.kernel-info v1 before saving it to settings.
  const inspected = await withCancellableProgress(vscode, 'Verifying selected ask-kernel executable…', signal =>
    kernelRunner.inspectKernel(picked, { signal })
  );
  await saveConfiguredExecutable(vscode, inspected.binaryPath);
  return { executable: inspected.binaryPath, inspected, located: true };
}

function withCancellableProgress(vscode, title, work) {
  if (typeof vscode.window.withProgress !== 'function') {
    return work(null);
  }
  const location = vscode.ProgressLocation?.Notification ?? 15;
  return vscode.window.withProgress({ location, title, cancellable: true }, async (_progress, token) => {
    const controller = new AbortController();
    const sub = token?.onCancellationRequested?.(() => controller.abort());
    try {
      return await work(controller.signal);
    } finally {
      sub?.dispose?.();
    }
  });
}

async function pickSingleFile(vscode, { title, filters, defaultUri = undefined }) {
  const selected = await vscode.window.showOpenDialog({
    title,
    canSelectMany: false,
    canSelectFiles: true,
    canSelectFolders: false,
    filters,
    ...(defaultUri ? { defaultUri } : {}),
  });
  return selected?.length ? selected[0].fsPath : null;
}

function registerSelectorKernel({ vscode, context, register, show, runner = null }) {
  const kernelRunner = runner || { resolveKernelExecutable, inspectKernel, runApplyFlat, writeReceiptFile };

  async function saveReceiptInteractive(receipt) {
    const defaultName =
      receipt.trace?.verification?.verdict === 'accepted'
        ? 'selector-application.mrw-selector.json'
        : 'selector-rejected.mrw-selector.json';
    const rootFolder = vscode.workspace.workspaceFolders?.[0]?.uri;
    let defaultUri;
    if (rootFolder && vscode.Uri?.joinPath) {
      const proofsDir = rootFolder.fsPath ? path.join(rootFolder.fsPath, 'selector-proofs') : null;
      const hasProofsDir = proofsDir && (() => {
        try {
          return fs.statSync(proofsDir).isDirectory();
        } catch {
          return false;
        }
      })();
      defaultUri = hasProofsDir
        ? vscode.Uri.joinPath(rootFolder, 'selector-proofs', defaultName)
        : vscode.Uri.joinPath(rootFolder, defaultName);
    }
    const target = await vscode.window.showSaveDialog({
      title: 'Save Selector Verification Record',
      filters: { 'MRW Selector Record': ['json'] },
      ...(defaultUri ? { defaultUri } : {}),
    });
    if (!target) return null;
    const saved = await kernelRunner.writeReceiptFile(target.fsPath, receipt);
    void vscode.window.showInformationMessage(`Saved selector verification record: ${saved}`);
    return saved;
  }

  function openPlayback({ title, trace, receipt = null, originMode = null, rawTraceBinding = null, initialStep = 1 }) {
    const panel = createSelectorTracePanel({
      vscode,
      title,
      trace,
      receipt,
      originMode,
      rawTraceBinding,
      initialStep,
      onSaveReceipt: receipt ? saveReceiptInteractive : null,
    });
    context?.subscriptions?.push?.(panel);
    return panel;
  }

  register('mrw.inspectSelectorKernel', async (options = null) => {
    const resolved = await resolveOrLocateExecutable(vscode, kernelRunner, {
      explicit: options?.executable || null,
      envPath: options?.envPath !== undefined ? options.envPath : process.env.PATH || '',
    });
    if (!resolved) return null;
    const identity =
      resolved.inspected ||
      (await withCancellableProgress(vscode, 'Checking Rust selector kernel identity…', signal =>
        kernelRunner.inspectKernel(resolved.executable, { signal })
      ));
    if (typeof show === 'function') {
      await show('Selector Kernel Identity', formatIdentityMarkdown(identity));
    }
    return identity;
  });

  register('mrw.runSelectorApplication', async (options = null) => {
    const resolved = await resolveOrLocateExecutable(vscode, kernelRunner, {
      explicit: options?.executable || null,
      envPath: options?.envPath !== undefined ? options.envPath : process.env.PATH || '',
    });
    if (!resolved) return null;
    const executable = resolved.executable;

    const bussFilters = { 'Buss proof / formula': ['buss'], 'All files': ['*'] };
    const majorPath =
      options?.majorPath ||
      (await pickSingleFile(vscode, { title: 'Select major implication proof (.buss)', filters: bussFilters }));
    if (!majorPath) return null;

    const baseDir = vscode.Uri?.file ? vscode.Uri.file(path.dirname(majorPath)) : undefined;
    const minorPath =
      options?.minorPath ||
      (await pickSingleFile(vscode, {
        title: 'Select minor premise proof (.buss)',
        filters: bussFilters,
        defaultUri: baseDir,
      }));
    if (!minorPath) return null;

    const goalPath =
      options?.goalPath ||
      (await pickSingleFile(vscode, {
        title: 'Select standalone goal formula (.buss)',
        filters: bussFilters,
        defaultUri: baseDir,
      }));
    if (!goalPath) return null;

    const outPath = options?.outPath ?? null;

    const runResult = await withCancellableProgress(
      vscode,
      'Running Rust selector kernel (ask-kernel apply-flat)…',
      signal =>
        kernelRunner.runApplyFlat({
          executable,
          majorPath,
          minorPath,
          goalPath,
          outPath,
          signal,
        })
    );

    const verdict = runResult.receipt.trace.verification.verdict;
    const label = verdict === 'accepted' ? 'Accepted' : 'Rejected';
    const title = `Artemov Proof Playback (Live · ${label})`;
    openPlayback({
      title,
      trace: runResult.receipt.trace,
      receipt: runResult.receipt,
      originMode: 'live',
      rawTraceBinding: runResult.rawTraceBinding || null,
      initialStep: 1,
    });

    if (verdict === 'rejected') {
      void vscode.window.showWarningMessage(
        `Selector kernel rejected concrete instance (exit ${runResult.receipt.exit_code}). Step through the trace up to the rejection point.`
      );
    }
    return runResult;
  });

  function resolveExplicitTraceResource(resource) {
    if (resource === null || resource === undefined) return null;
    if (typeof resource === 'string') {
      const trimmed = resource.trim();
      if (!trimmed) throw new Error('Invalid selector trace path.');
      return trimmed;
    }
    const isUriLike =
      Boolean(vscode.Uri?.isUri?.(resource)) ||
      (typeof resource === 'object' && typeof resource.scheme === 'string');
    if (isUriLike) {
      if (resource.scheme !== 'file' || typeof resource.fsPath !== 'string' || !resource.fsPath.trim()) {
        throw new Error(
          `Cannot open selector trace from unsupported resource (${resource.scheme || 'unknown'}). Save or choose a local .json file.`
        );
      }
      return resource.fsPath.trim();
    }
    throw new Error('Unsupported selector trace target. Choose a local .json file.');
  }

  async function openTraceFromPath(targetPath, { displayTitle = null } = {}) {
    const { realPath, bytes } = await readBoundedUtf8File(targetPath, MAX_TRACE_BYTES);
    const parsed = parseSavedDocument(bytes);
    const baseName = path.basename(realPath);
    const modeLabel = parsed.originMode === 'saved_receipt' ? 'Saved Record' : 'Imported Trace';
    const panel = openPlayback({
      title: displayTitle || `Artemov Proof Playback (${modeLabel}) · ${baseName}`,
      trace: parsed.trace,
      receipt: parsed.receipt,
      originMode: parsed.originMode,
      rawTraceBinding: parsed.rawTraceBinding,
      initialStep: 1,
    });
    return {
      kind: parsed.kind,
      originMode: parsed.originMode,
      rawTraceBinding: parsed.rawTraceBinding,
      filePath: realPath,
      panel,
      trace: parsed.trace,
      receipt: parsed.receipt,
    };
  }

  register('mrw.openSelectorExample', async () => {
    if (!fs.existsSync(BUNDLED_EXAMPLE_PATH)) {
      throw new Error('Bundled Artemov proof example is missing from this extension installation.');
    }
    return openTraceFromPath(BUNDLED_EXAMPLE_PATH, {
      displayTitle: 'Artemov Proof Playback (Example) · PA Modus Ponens',
    });
  });

  register('mrw.openSelectorTrace', async (resource = null) => {
    let targetPath = resolveExplicitTraceResource(resource);
    let customTitle = null;
    if (!targetPath) {
      const activeUri = vscode.window.activeTextEditor?.document?.uri;
      const activePath = activeUri?.scheme === 'file' ? activeUri.fsPath : null;
      if (activePath && /\.mrw-selector\.json$/i.test(activePath)) {
        targetPath = activePath;
      }
    }
    if (!targetPath && typeof vscode.window.showQuickPick === 'function') {
      const workspaceRoot = vscode.workspace?.workspaceFolders?.[0]?.uri?.fsPath || null;
      const savedRecords = listSavedSelectorRecords(workspaceRoot);
      const items = savedRecords.map(rec => ({
        label: rec.name,
        description: `Saved verification record · ${rec.folderLabel}`,
        action: 'open',
        filePath: rec.filePath,
      }));
      if (fs.existsSync(BUNDLED_EXAMPLE_PATH)) {
        items.push({
          label: 'Example: PA modus ponens (31-line Hilbert proof)',
          description: 'Bundled Artemov selector proof · ready to play offline',
          action: 'example',
          filePath: BUNDLED_EXAMPLE_PATH,
        });
      }
      items.push({
        label: 'Browse for another proof trace or record (.json)…',
        description: 'Choose any .mrw-selector.json or ask.apply-flat-trace file',
        action: 'browse',
      });
      const picked = await vscode.window.showQuickPick(items, {
        title: 'Play Artemov Proof',
        placeHolder: 'Choose a saved verification record, bundled example, or browse for a .json file',
        matchOnDescription: true,
      });
      if (!picked) return null;
      if (picked.action === 'open') {
        targetPath = picked.filePath;
      } else if (picked.action === 'example') {
        targetPath = picked.filePath;
        customTitle = 'Artemov Proof Playback (Example) · PA Modus Ponens';
      }
    }
    if (!targetPath) {
      targetPath = await pickSingleFile(vscode, {
        title: 'Choose saved Artemov proof trace or verification record (.json)',
        filters: { 'Artemov Proof / Record': ['json'] },
      });
    }
    if (!targetPath) return null;
    return openTraceFromPath(targetPath, { displayTitle: customTitle });
  });

  return { openPlayback, saveReceiptInteractive };
}

module.exports = {
  BUNDLED_EXAMPLE_PATH,
  listSavedSelectorRecords,
  readBoundedUtf8File,
  formatIdentityMarkdown,
  registerSelectorKernel,
};
