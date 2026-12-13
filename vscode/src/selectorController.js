'use strict';

const fs = require('fs');
const path = require('path');
const { MAX_TRACE_BYTES, decodeStrictUtf8, parseSavedDocument } = require('./selectorTrace');
const { resolveKernelExecutable, inspectKernel, runApplyFlat, writeReceiptFile } = require('./selectorKernel');
const { createSelectorTracePanel } = require('./selectorTraceView');

const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;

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
    const defaultUri =
      rootFolder && vscode.Uri?.joinPath ? vscode.Uri.joinPath(rootFolder, defaultName) : undefined;
    const target = await vscode.window.showSaveDialog({
      title: 'Save Selector Kernel Verification Receipt',
      filters: { 'MRW Selector Receipt': ['json'] },
      ...(defaultUri ? { defaultUri } : {}),
    });
    if (!target) return null;
    const saved = await kernelRunner.writeReceiptFile(target.fsPath, receipt);
    void vscode.window.showInformationMessage(`Saved selector kernel verification receipt: ${saved}`);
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
    const title = `Selector Proof Playback (Live · ${label})`;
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

  register('mrw.openSelectorTrace', async (resource = null) => {
    let targetPath = resolveExplicitTraceResource(resource);
    if (!targetPath) {
      const activeUri = vscode.window.activeTextEditor?.document?.uri;
      const activePath = activeUri?.scheme === 'file' ? activeUri.fsPath : null;
      if (activePath && /\.mrw-selector\.json$/i.test(activePath)) {
        targetPath = activePath;
      }
    }
    if (!targetPath) {
      targetPath = await pickSingleFile(vscode, {
        title: 'Open saved selector trace or verification receipt (.json)',
        filters: { 'Selector Trace / Receipt': ['json'] },
      });
    }
    if (!targetPath) return null;

    const { realPath, bytes } = await readBoundedUtf8File(targetPath, MAX_TRACE_BYTES);
    const parsed = parseSavedDocument(bytes);
    const baseName = path.basename(realPath);
    const modeLabel = parsed.originMode === 'saved_receipt' ? 'Saved Receipt' : 'Imported Trace';
    const panel = openPlayback({
      title: `Selector Playback (${modeLabel}) · ${baseName}`,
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
  });

  return { openPlayback, saveReceiptInteractive };
}

module.exports = {
  readBoundedUtf8File,
  formatIdentityMarkdown,
  registerSelectorKernel,
};
