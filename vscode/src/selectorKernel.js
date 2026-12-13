'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const {
  MAX_INPUT_BYTES,
  MAX_TRACE_BYTES,
  decodeStrictUtf8,
  validateKernelInfo,
  assertKernelIdentityMatch,
  validateApplyFlatTrace,
  inspectRawTraceBinding,
  createReceipt,
  validateReceipt,
} = require('./selectorTrace');

const MAX_BINARY_BYTES = 64 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const DEFAULT_INFO_TIMEOUT_MS = 10000;
const DEFAULT_RUN_TIMEOUT_MS = 60000;
const REJECTION_EXIT_CODES = new Set([1, 3, 4, 5]);
const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;

function checkFilePath(filePath, label) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error(`Missing ${label} path.`);
  }
  if (filePath.includes('\0')) {
    throw new Error(`Invalid ${label} path.`);
  }
  return filePath.trim();
}

function defaultKernelNames(platform = process.platform) {
  return platform === 'win32' ? ['ask-kernel.exe', 'ask-kernel'] : ['ask-kernel'];
}

function isExecutableRegularFile(candidate) {
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(candidate, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function findExecutableOnPath(names, envPath = process.env.PATH || '') {
  if (typeof envPath !== 'string' || !envPath) return null;
  const dirs = envPath.split(path.delimiter);
  for (const rawDir of dirs) {
    const dir = rawDir.trim();
    // Skip empty or relative PATH entries (such as ".") so workspace files are never implicitly run.
    if (!dir || !path.isAbsolute(dir)) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (!isExecutableRegularFile(candidate)) continue;
      try {
        return fs.realpathSync(candidate);
      } catch {
        // Ignore broken symlink races and keep searching.
      }
    }
  }
  return null;
}

function resolveKernelExecutable(configuredPath = '', { envPath = process.env.PATH || '', platform = process.platform } = {}) {
  if (configuredPath !== null && configuredPath !== undefined && typeof configuredPath !== 'string') {
    throw new Error('Invalid selector kernel executable setting.');
  }
  const trimmed = (configuredPath || '').trim();
  if (trimmed.includes('\0')) {
    throw new Error('Invalid selector kernel executable path.');
  }
  if (!trimmed) {
    return findExecutableOnPath(defaultKernelNames(platform), envPath);
  }
  if (path.isAbsolute(trimmed) || trimmed.includes('/') || trimmed.includes('\\')) {
    return trimmed;
  }
  return findExecutableOnPath([trimmed], envPath) || trimmed;
}

async function hashRegularFile(filePath, maxBytes, label) {
  const cleaned = checkFilePath(filePath, label);
  let realPath;
  try {
    realPath = await fs.promises.realpath(cleaned);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(`${label} not found: ${cleaned}`);
    }
    throw new Error(`Cannot access ${label} (${cleaned}): ${error.message}`);
  }

  let handle;
  try {
    handle = await fs.promises.open(realPath, fs.constants.O_RDONLY | O_NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new Error(`${label} must be a regular file: ${realPath}`);
    }
    if (stat.size > maxBytes) {
      throw new Error(`${label} exceeds the ${maxBytes}-byte size limit (${stat.size} bytes).`);
    }
    const hash = crypto.createHash('sha256');
    const chunk = Buffer.allocUnsafe(Math.min(65536, Math.max(4096, stat.size || 4096)));
    let total = 0;
    while (true) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw new Error(`${label} grew past the ${maxBytes}-byte size limit while reading.`);
      }
      hash.update(chunk.subarray(0, bytesRead));
    }
    return { realPath, bytes: total, sha256: hash.digest('hex') };
  } catch (error) {
    if (error && (error.code === 'EACCES' || error.code === 'EPERM')) {
      throw new Error(`Permission denied reading ${label}: ${realPath}`);
    }
    throw error;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function spawnKernel(
  executable,
  args,
  {
    maxStdoutBytes = MAX_TRACE_BYTES,
    maxStderrBytes = MAX_STDERR_BYTES,
    timeoutMs = DEFAULT_RUN_TIMEOUT_MS,
    signal = null,
    spawnImpl = spawn,
  } = {}
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const cancelled = new Error('Selector kernel invocation cancelled.');
      cancelled.code = 'ABORT_ERR';
      reject(cancelled);
      return;
    }

    const started = Date.now();
    let child;
    try {
      child = spawnImpl(executable, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
      });
    } catch (error) {
      reject(new Error(`Could not start selector kernel (${executable}): ${error.message}`));
      return;
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stderrTruncated = false;
    let settled = false;
    let abortReason = null;
    let killTimer = null;

    function terminate(reason) {
      if (abortReason) return;
      abortReason = reason;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-exited child.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore already-exited child.
        }
      }, 1500);
      if (killTimer.unref) killTimer.unref();
    }

    const timeout =
      timeoutMs > 0
        ? setTimeout(() => {
            const err = new Error(`Selector kernel timed out after ${timeoutMs} ms.`);
            err.code = 'ETIMEDOUT';
            terminate(err);
          }, timeoutMs)
        : null;
    if (timeout && timeout.unref) timeout.unref();

    const onAbort = () => {
      const err = new Error('Selector kernel invocation cancelled.');
      err.code = 'ABORT_ERR';
      terminate(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    function cleanup() {
      if (timeout) clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }

    function finish(err, value) {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(value);
    }

    child.stdout?.on('data', chunk => {
      if (abortReason) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      stdoutBytes += buf.length;
      if (stdoutBytes > maxStdoutBytes) {
        const err = new Error(`Selector kernel stdout exceeded the ${maxStdoutBytes}-byte limit.`);
        err.code = 'EMSGSIZE';
        terminate(err);
        return;
      }
      stdoutChunks.push(buf);
    });

    child.stderr?.on('data', chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (stderrBytes >= maxStderrBytes) {
        stderrTruncated = true;
        return;
      }
      const remaining = maxStderrBytes - stderrBytes;
      if (buf.length > remaining) {
        stderrChunks.push(buf.subarray(0, remaining));
        stderrBytes += remaining;
        stderrTruncated = true;
      } else {
        stderrChunks.push(buf);
        stderrBytes += buf.length;
      }
    });

    child.on('error', error => {
      if (error && error.code === 'ENOENT') {
        finish(
          new Error(
            `Selector kernel executable not found: ${executable}. Configure mrw.selectorKernelExecutable.`
          )
        );
        return;
      }
      if (error && (error.code === 'EACCES' || error.code === 'EPERM')) {
        finish(new Error(`Selector kernel executable is not runnable (permission denied): ${executable}`));
        return;
      }
      finish(new Error(`Selector kernel execution failed: ${error.message}`));
    });

    child.on('close', (exitCode, exitSignal) => {
      if (abortReason) {
        finish(abortReason);
        return;
      }
      const stdoutBuffer = Buffer.concat(stdoutChunks, stdoutBytes);
      const stderrText = Buffer.concat(stderrChunks, stderrBytes).toString('utf8');
      const stderr = stderrTruncated ? `${stderrText}\n[stderr truncated]` : stderrText;
      finish(null, {
        exitCode,
        exitSignal,
        stdoutBuffer,
        stdout: stdoutBuffer.toString('utf8'),
        stderr: stderr.trim(),
        durationMs: Date.now() - started,
      });
    });
  });
}

async function inspectKernel(
  executable,
  { timeoutMs = DEFAULT_INFO_TIMEOUT_MS, signal = null, spawnImpl = spawn, envPath = process.env.PATH || '' } = {}
) {
  const resolved = resolveKernelExecutable(executable, { envPath });
  if (!resolved) {
    throw new Error(
      'Selector kernel executable (ask-kernel) not found on PATH and mrw.selectorKernelExecutable is not set.'
    );
  }
  const binary = await hashRegularFile(resolved, MAX_BINARY_BYTES, 'selector kernel executable');
  const run = await spawnKernel(binary.realPath, ['info', '--json'], {
    maxStdoutBytes: 65536,
    maxStderrBytes: MAX_STDERR_BYTES,
    timeoutMs,
    signal,
    spawnImpl,
  });
  if (run.exitCode !== 0) {
    const detail = run.stderr || `exit code ${run.exitCode ?? run.exitSignal}`;
    throw new Error(`Selector kernel identity check failed: ${detail}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(decodeStrictUtf8(run.stdoutBuffer, 'selector kernel identity stdout'));
  } catch (error) {
    throw new Error(`Selector kernel identity output is not valid UTF-8 JSON: ${error.message}`);
  }
  const kernelInfo = validateKernelInfo(parsed);
  return {
    binaryPath: binary.realPath,
    binarySha256: binary.sha256,
    binaryBytes: binary.bytes,
    kernelInfo,
    durationMs: run.durationMs,
  };
}

async function runApplyFlat({
  executable,
  majorPath,
  minorPath,
  goalPath,
  outPath = null,
  timeoutMs = DEFAULT_RUN_TIMEOUT_MS,
  signal = null,
  capturedAt = null,
  spawnImpl = spawn,
}) {
  const identity = await inspectKernel(executable, {
    timeoutMs: Math.min(timeoutMs, DEFAULT_INFO_TIMEOUT_MS),
    signal,
    spawnImpl,
  });

  const majorPre = await hashRegularFile(majorPath, MAX_INPUT_BYTES, 'major proof (.buss)');
  const minorPre = await hashRegularFile(minorPath, MAX_INPUT_BYTES, 'minor proof (.buss)');
  const goalPre = await hashRegularFile(goalPath, MAX_INPUT_BYTES, 'goal formula (.buss)');

  const resolvedOut = outPath !== null && outPath !== undefined ? path.resolve(checkFilePath(outPath, 'output proof')) : null;
  const args = ['apply-flat', '--trace-json', majorPre.realPath, minorPre.realPath, goalPre.realPath];
  if (resolvedOut) args.push('--out', resolvedOut);

  const run = await spawnKernel(identity.binaryPath, args, {
    maxStdoutBytes: MAX_TRACE_BYTES,
    maxStderrBytes: MAX_STDERR_BYTES,
    timeoutMs,
    signal,
    spawnImpl,
  });

  if (run.exitCode === 2) {
    throw new Error(`Selector kernel CLI/I/O error (exit 2): ${run.stderr || 'no diagnostic output'}`);
  }
  if (run.exitCode !== 0 && !REJECTION_EXIT_CODES.has(run.exitCode)) {
    const why = run.exitSignal ? `signal ${run.exitSignal}` : `exit code ${run.exitCode}`;
    const detail = run.stderr ? `: ${run.stderr}` : '';
    throw new Error(`Selector kernel terminated unexpectedly (${why})${detail}`);
  }

  let stdoutText;
  let parsed;
  try {
    stdoutText = decodeStrictUtf8(run.stdoutBuffer, 'selector kernel trace stdout');
    parsed = JSON.parse(stdoutText);
  } catch (error) {
    const detail = run.stderr ? ` (stderr: ${run.stderr})` : '';
    throw new Error(`Selector kernel did not emit valid UTF-8 JSON trace: ${error.message}${detail}`);
  }
  const trace = validateApplyFlatTrace(parsed);
  assertKernelIdentityMatch(identity.kernelInfo, trace);

  if (run.exitCode === 0 && trace.verification.verdict !== 'accepted') {
    throw new Error('Selector kernel exited 0 but reported a non-accepted verdict.');
  }
  if (REJECTION_EXIT_CODES.has(run.exitCode) && trace.verification.verdict !== 'rejected') {
    throw new Error(`Selector kernel exited ${run.exitCode} without a rejected verdict.`);
  }

  // Re-hash binary and all inputs after execution to catch concurrent modification.
  const binaryPost = await hashRegularFile(identity.binaryPath, MAX_BINARY_BYTES, 'selector kernel executable');
  if (binaryPost.sha256 !== identity.binarySha256) {
    throw new Error('Selector kernel executable changed during execution.');
  }

  const preInputs = [
    { role: 'major', pre: majorPre },
    { role: 'minor', pre: minorPre },
    { role: 'goal', pre: goalPre },
  ];
  const verifiedInputs = [];
  for (let i = 0; i < preInputs.length; i++) {
    const { role, pre } = preInputs[i];
    const post = await hashRegularFile(pre.realPath, MAX_INPUT_BYTES, `${role} input (.buss)`);
    if (post.sha256 !== pre.sha256 || post.bytes !== pre.bytes) {
      throw new Error(`Input file for ${role} changed during selector-kernel execution.`);
    }
    if (trace.inputs[i].sha256 !== pre.sha256 || trace.inputs[i].bytes !== pre.bytes) {
      throw new Error(`Selector kernel trace digest for ${role} does not match the hashed input file.`);
    }
    verifiedInputs.push({ role, path: pre.realPath, sha256: pre.sha256, bytes: pre.bytes });
  }

  let outputFile = null;
  if (resolvedOut && trace.verification.verdict === 'accepted') {
    const outStat = await hashRegularFile(resolvedOut, MAX_INPUT_BYTES, 'output proof (.buss)');
    if (outStat.sha256 !== trace.result.sha256 || outStat.bytes !== trace.result.bytes) {
      throw new Error('Written output .buss file digest does not match result.sha256 in the trace.');
    }
    outputFile = outStat;
  }

  const receipt = createReceipt({
    binaryPath: identity.binaryPath,
    binarySha256: identity.binarySha256,
    kernelInfo: identity.kernelInfo,
    inputFiles: verifiedInputs,
    outputPath: outputFile ? outputFile.realPath : null,
    rawTraceBytes: run.stdoutBuffer,
    trace,
    exitCode: run.exitCode,
    capturedAt: capturedAt || new Date().toISOString(),
  });

  return {
    receipt,
    originMode: 'live',
    rawTraceBinding: inspectRawTraceBinding(receipt),
    identity,
    stderr: run.stderr,
    durationMs: run.durationMs,
    outputFile,
  };
}

async function syncDirectory(dirPath) {
  const dirFlags = fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | O_NOFOLLOW;
  let dirHandle;
  try {
    dirHandle = await fs.promises.open(dirPath, dirFlags);
    await dirHandle.sync();
  } catch (error) {
    if (error && (error.code === 'EINVAL' || error.code === 'EBADF')) return;
    throw error;
  } finally {
    if (dirHandle) await dirHandle.close().catch(() => {});
  }
}

async function writeReceiptFile(targetPath, receipt) {
  const cleaned = path.resolve(checkFilePath(targetPath, 'receipt output'));
  validateReceipt(receipt);
  const payload = Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  if (payload.length > MAX_TRACE_BYTES) {
    throw new Error('Serialized selector kernel receipt exceeds the 8 MiB size limit.');
  }

  const parentDir = path.dirname(cleaned);
  const baseName = path.basename(cleaned);
  if (!baseName || baseName === '.' || baseName === '..') {
    throw new Error(`Invalid receipt output filename: ${cleaned}`);
  }

  let parentStat;
  try {
    parentStat = await fs.promises.lstat(parentDir);
  } catch (error) {
    throw new Error(`Cannot access receipt destination directory (${parentDir}): ${error.message}`);
  }
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new Error(`Refusing to publish receipt into non-directory or symlink parent: ${parentDir}`);
  }

  // Reject pre-existing files and symlinks (including dangling symlinks) before staging.
  let existing = null;
  try {
    existing = await fs.promises.lstat(cleaned);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  if (existing) {
    if (existing.isSymbolicLink()) {
      throw new Error(`Refusing to write receipt through symlink: ${cleaned}`);
    }
    throw new Error(`Refusing to overwrite existing receipt file: ${cleaned}. Choose a new filename.`);
  }

  const stagePath = path.join(
    parentDir,
    `.mrw-selector-stage-${process.pid}-${crypto.randomBytes(12).toString('hex')}.tmp`
  );
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW;
  let handle = null;
  let stageCreated = false;
  let linked = false;

  try {
    handle = await fs.promises.open(stagePath, flags, 0o600);
    stageCreated = true;
    await handle.chmod(0o600);
    await handle.writeFile(payload);
    await handle.sync();
    const stageStat = await handle.stat();
    if (!stageStat.isFile() || stageStat.dev !== parentStat.dev || stageStat.size !== payload.length) {
      throw new Error('Staged selector receipt failed integrity verification before publication.');
    }
    await handle.close();
    handle = null;

    // Atomic, no-replace publication: link(2) fails with EEXIST if another writer won the race.
    try {
      await fs.promises.link(stagePath, cleaned);
      linked = true;
    } catch (error) {
      if (error && error.code === 'EEXIST') {
        throw new Error(`Refusing to overwrite existing receipt file: ${cleaned}. Choose a new filename.`);
      }
      throw error;
    }

    const destStat = await fs.promises.lstat(cleaned);
    if (destStat.isSymbolicLink() || destStat.dev !== stageStat.dev || destStat.ino !== stageStat.ino) {
      throw Object.assign(new Error('Published receipt inode verification failed.'), { published: true });
    }
    const parentAfter = await fs.promises.lstat(parentDir);
    if (parentAfter.isSymbolicLink() || parentAfter.dev !== parentStat.dev || parentAfter.ino !== parentStat.ino) {
      throw Object.assign(new Error('Parent directory changed during receipt publication.'), { published: true });
    }

    try {
      await syncDirectory(parentDir);
    } catch (syncError) {
      throw Object.assign(
        new Error(`Receipt published at ${cleaned}, but parent directory sync failed: ${syncError.message}`),
        { published: true, cause: syncError }
      );
    }
  } finally {
    if (handle) await handle.close().catch(() => {});
    if (stageCreated) {
      try {
        await fs.promises.unlink(stagePath);
      } catch (cleanupError) {
        if (!cleanupError || cleanupError.code !== 'ENOENT') {
          if (linked) {
            throw Object.assign(
              new Error(`Receipt published at ${cleaned}, but staging cleanup failed: ${cleanupError.message}`),
              { published: true, cause: cleanupError }
            );
          }
        }
      }
    }
  }

  return cleaned;
}

module.exports = {
  MAX_BINARY_BYTES,
  MAX_STDERR_BYTES,
  DEFAULT_INFO_TIMEOUT_MS,
  DEFAULT_RUN_TIMEOUT_MS,
  resolveKernelExecutable,
  hashRegularFile,
  spawnKernel,
  inspectKernel,
  runApplyFlat,
  writeReceiptFile,
};
