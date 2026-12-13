'use strict';

const crypto = require('node:crypto');

const KERNEL_INFO_SCHEMA = 'ask.kernel-info';
const TRACE_SCHEMA = 'ask.apply-flat-trace';
const RECEIPT_SCHEMA = 'mrw.selector-kernel-receipt';

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_TRACE_BYTES = 8 * 1024 * 1024;
const MAX_TRACE_LINES = 4096;
const MAX_TRACE_STEPS = 8192;
const MAX_FORMULA_BYTES = 65536;
const MAX_INLINE_RESULT_BYTES = 131072;
const MAX_PROJECTED_ROUTES = 1024;

const HEX64 = /^[0-9a-f]{64}$/;
const NODE_ID = /^line:([1-9][0-9]*)$/;
const STEP_KINDS = new Set(['input', 'import', 'antecedent_identification', 'inference', 'literal_replay', 'verdict']);
const INPUT_ROLES = ['major', 'minor', 'goal'];
const VERDICTS = new Set(['accepted', 'rejected']);
const PROFILES = new Set(['debug', 'release']);

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function checkFields(value, required, optional = [], label = 'object') {
  if (!isPlainObject(value)) throw new Error(`Invalid ${label}: expected an object.`);
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  for (const key of required) {
    if (!Object.hasOwn(value, key)) throw new Error(`Invalid ${label}: missing field "${key}".`);
  }
  for (const key of keys) {
    if (!allowed.has(key)) throw new Error(`Invalid ${label}: unexpected field "${key}".`);
  }
}

function checkString(value, label, maxBytes = MAX_FORMULA_BYTES, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new Error(`Invalid ${label}: expected string.`);
  if (!allowEmpty && !value.trim()) throw new Error(`Invalid ${label}: must be nonempty.`);
  if (Buffer.byteLength(value, 'utf8') > maxBytes) throw new Error(`Invalid ${label}: exceeds ${maxBytes} bytes.`);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error(`Invalid ${label}: contains control characters.`);
  return value;
}

function checkSha256(value, label) {
  if (typeof value !== 'string' || !HEX64.test(value)) throw new Error(`Invalid ${label}: expected 64-char hex SHA-256.`);
  return value;
}

function checkNonNegativeInt(value, label, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error(`Invalid ${label}: expected integer in 0..${max}.`);
  }
  return value;
}

function checkPositiveInt(value, label, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`Invalid ${label}: expected integer in 1..${max}.`);
  }
  return value;
}

function decodeMinimalBigEndianHex(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-f]+$/.test(hex)) {
    throw new Error('Invalid buss_hex: expected lowercase 0x-prefixed hex string.');
  }
  const digits = hex.slice(2);
  if (digits.length > 1 && digits.startsWith('0')) {
    throw new Error('Invalid buss_hex: non-minimal leading zero.');
  }
  const padded = digits.length % 2 === 1 ? '0' + digits : digits;
  return Buffer.from(padded, 'hex');
}

function validateKernelInfo(raw) {
  checkFields(raw, ['schema', 'version', 'kernel'], [], 'kernel info');
  if (raw.schema !== KERNEL_INFO_SCHEMA || raw.version !== 1) {
    throw new Error('Unsupported ask-kernel info schema or version.');
  }
  const k = raw.kernel;
  checkFields(
    k,
    ['name', 'crate', 'version', 'git_commit', 'profile', 'apply_flat_trace_schema', 'apply_flat_trace_version'],
    [],
    'kernel descriptor'
  );
  checkString(k.name, 'kernel.name', 128);
  checkString(k.crate, 'kernel.crate', 128);
  checkString(k.version, 'kernel.version', 128);
  if (k.git_commit !== null) checkString(k.git_commit, 'kernel.git_commit', 128);
  if (!PROFILES.has(k.profile)) throw new Error('Invalid kernel.profile.');
  if (k.apply_flat_trace_schema !== TRACE_SCHEMA || k.apply_flat_trace_version !== 1) {
    throw new Error('Unsupported apply-flat trace contract reported by ask-kernel.');
  }
  return raw;
}

function validateApplyFlatTrace(raw) {
  checkFields(
    raw,
    ['schema', 'version', 'kernel', 'inputs', 'common_antecedent', 'steps', 'result', 'verification'],
    [],
    'apply-flat trace'
  );
  if (raw.schema !== TRACE_SCHEMA || raw.version !== 1) {
    throw new Error('Unsupported apply-flat trace schema or version.');
  }

  const k = raw.kernel;
  checkFields(k, ['name', 'crate', 'version', 'command', 'schema_version', 'git_commit', 'profile'], [], 'trace.kernel');
  checkString(k.name, 'trace.kernel.name', 128);
  checkString(k.crate, 'trace.kernel.crate', 128);
  checkString(k.version, 'trace.kernel.version', 128);
  if (k.command !== 'apply-flat') throw new Error('Invalid trace.kernel.command.');
  if (k.schema_version !== 1) throw new Error('Invalid trace.kernel.schema_version.');
  if (k.git_commit !== null) checkString(k.git_commit, 'trace.kernel.git_commit', 128);
  if (!PROFILES.has(k.profile)) throw new Error('Invalid trace.kernel.profile.');

  if (!Array.isArray(raw.inputs) || raw.inputs.length !== 3) {
    throw new Error('Invalid trace.inputs: expected exactly 3 inputs (major, minor, goal).');
  }
  for (let i = 0; i < 3; i++) {
    const input = raw.inputs[i];
    checkFields(input, ['role', 'sha256', 'bytes', 'bits', 'records', 'line_count', 'conclusion'], [], `trace.inputs[${i}]`);
    if (input.role !== INPUT_ROLES[i]) throw new Error(`Invalid trace.inputs[${i}].role: expected "${INPUT_ROLES[i]}".`);
    checkSha256(input.sha256, `trace.inputs[${i}].sha256`);
    checkNonNegativeInt(input.bytes, `trace.inputs[${i}].bytes`, MAX_INPUT_BYTES);
    if (input.bits !== null) checkNonNegativeInt(input.bits, `trace.inputs[${i}].bits`);
    if (input.records !== null) checkNonNegativeInt(input.records, `trace.inputs[${i}].records`);
    if (input.role === 'goal') {
      if (input.line_count !== null) throw new Error('Invalid goal input: line_count must be null.');
    } else if (input.line_count !== null) {
      checkNonNegativeInt(input.line_count, `trace.inputs[${i}].line_count`, MAX_TRACE_LINES);
    }
    if (input.conclusion !== null) checkString(input.conclusion, `trace.inputs[${i}].conclusion`);
  }

  if (raw.common_antecedent !== null) {
    const ca = raw.common_antecedent;
    checkFields(
      ca,
      [
        'formula',
        'matched',
        'major_record_index',
        'minor_record_index',
        'merged_record_index',
        'minor_merged_record_index',
        'major_theorem_line',
        'minor_theorem_line',
        'minor_source_line',
        'major_closure_line',
      ],
      [],
      'common_antecedent'
    );
    checkString(ca.formula, 'common_antecedent.formula');
    if (typeof ca.matched !== 'boolean') throw new Error('Invalid common_antecedent.matched.');
    for (const field of ['major_record_index', 'minor_record_index', 'merged_record_index', 'minor_merged_record_index']) {
      checkNonNegativeInt(ca[field], `common_antecedent.${field}`);
    }
    for (const field of ['major_theorem_line', 'minor_theorem_line', 'minor_source_line', 'major_closure_line']) {
      checkPositiveInt(ca[field], `common_antecedent.${field}`, MAX_TRACE_LINES);
    }
  }

  if (!Array.isArray(raw.steps) || raw.steps.length === 0 || raw.steps.length > MAX_TRACE_STEPS) {
    throw new Error(`Invalid trace.steps: expected 1..${MAX_TRACE_STEPS} steps.`);
  }
  const seenNodes = new Set();
  for (let i = 0; i < raw.steps.length; i++) {
    const s = raw.steps[i];
    checkFields(s, ['step', 'kind', 'node_id', 'formula', 'rule', 'premises', 'detail'], [], `trace.steps[${i}]`);
    if (s.step !== i + 1) throw new Error(`Invalid trace.steps[${i}].step: expected ${i + 1}.`);
    if (!STEP_KINDS.has(s.kind)) throw new Error(`Invalid trace.steps[${i}].kind: "${s.kind}".`);
    if (s.node_id !== null) {
      if (typeof s.node_id !== 'string' || !NODE_ID.test(s.node_id)) {
        throw new Error(`Invalid trace.steps[${i}].node_id.`);
      }
      if (seenNodes.has(s.node_id)) throw new Error(`Duplicate node_id "${s.node_id}" in trace.steps.`);
    }
    if (s.formula !== null) checkString(s.formula, `trace.steps[${i}].formula`);
    if (s.rule !== null) checkString(s.rule, `trace.steps[${i}].rule`, 256);
    if (!Array.isArray(s.premises) || s.premises.length > 32) {
      throw new Error(`Invalid trace.steps[${i}].premises.`);
    }
    for (const premise of s.premises) {
      if (typeof premise !== 'string' || !seenNodes.has(premise)) {
        throw new Error(`Invalid premise "${premise}" at step ${s.step}: must reference an earlier node_id.`);
      }
    }
    checkString(s.detail, `trace.steps[${i}].detail`, 2048);
    if (s.node_id !== null) {
      seenNodes.add(s.node_id);
      if (seenNodes.size > MAX_TRACE_LINES) {
        throw new Error(`Trace exceeds maximum ${MAX_TRACE_LINES} proof lines.`);
      }
    }
  }

  const v = raw.verification;
  checkFields(v, ['replay_checked', 'verdict', 'error', 'scope'], [], 'trace.verification');
  if (typeof v.replay_checked !== 'boolean') throw new Error('Invalid verification.replay_checked.');
  if (!VERDICTS.has(v.verdict)) throw new Error('Invalid verification.verdict.');
  if (v.error !== null) checkString(v.error, 'verification.error', 4096);
  if (v.scope !== 'concrete_instance_only') {
    throw new Error('Invalid verification.scope: expected "concrete_instance_only".');
  }

  if (v.verdict === 'accepted') {
    if (!v.replay_checked || v.error !== null) {
      throw new Error('Accepted trace must have replay_checked=true and error=null.');
    }
    if (raw.result === null) throw new Error('Accepted trace must include a non-null result.');
  } else if (raw.result !== null) {
    throw new Error('Rejected trace must have result=null.');
  }

  if (raw.result !== null) {
    const r = raw.result;
    checkFields(
      r,
      ['sha256', 'bytes', 'bits', 'records', 'line_count', 'conclusion', 'encoding', 'buss_hex', 'truncated'],
      [],
      'trace.result'
    );
    checkSha256(r.sha256, 'trace.result.sha256');
    checkNonNegativeInt(r.bytes, 'trace.result.bytes', MAX_INPUT_BYTES);
    checkNonNegativeInt(r.bits, 'trace.result.bits');
    checkNonNegativeInt(r.records, 'trace.result.records');
    checkPositiveInt(r.line_count, 'trace.result.line_count', MAX_TRACE_LINES);
    checkString(r.conclusion, 'trace.result.conclusion');
    if (r.encoding !== 'minimal-big-endian-hex') throw new Error('Unsupported trace.result.encoding.');
    if (typeof r.truncated !== 'boolean') throw new Error('Invalid trace.result.truncated.');
    if (r.truncated) {
      if (r.buss_hex !== null) throw new Error('Truncated result must set buss_hex=null.');
    } else {
      if (r.bytes > MAX_INLINE_RESULT_BYTES) throw new Error('Non-truncated result exceeds inline byte limit.');
      const decoded = decodeMinimalBigEndianHex(r.buss_hex);
      if (decoded.length !== r.bytes) {
        throw new Error(`Result buss_hex length (${decoded.length}) does not match result.bytes (${r.bytes}).`);
      }
      if (sha256Hex(decoded) !== r.sha256) {
        throw new Error('Result buss_hex SHA-256 does not match result.sha256.');
      }
    }
  }

  return raw;
}

function createReceipt({
  binaryPath,
  binarySha256,
  kernelInfo,
  inputFiles,
  outputPath = null,
  rawTraceText,
  trace,
  exitCode,
  capturedAt = new Date().toISOString(),
}) {
  validateKernelInfo(kernelInfo);
  validateApplyFlatTrace(trace);
  const receipt = {
    schema: RECEIPT_SCHEMA,
    version: 1,
    captured_at: capturedAt,
    exit_code: exitCode,
    kernel_binary: { path: binaryPath, sha256: binarySha256 },
    kernel_info: kernelInfo,
    input_files: inputFiles.map(item => ({
      role: item.role,
      path: item.path,
      sha256: item.sha256,
      bytes: item.bytes,
    })),
    output_file: outputPath,
    raw_trace_sha256: sha256Hex(Buffer.from(rawTraceText, 'utf8')),
    scope_notice:
      'Concrete instance replay receipt only. Does not claim the open uniform PA verification theorem or create a Justification Logic PremiseAdmission.',
    trace,
  };
  return validateReceipt(receipt);
}

function validateReceipt(raw) {
  checkFields(
    raw,
    [
      'schema',
      'version',
      'captured_at',
      'exit_code',
      'kernel_binary',
      'kernel_info',
      'input_files',
      'output_file',
      'raw_trace_sha256',
      'scope_notice',
      'trace',
    ],
    [],
    'selector kernel receipt'
  );
  if (raw.schema !== RECEIPT_SCHEMA || raw.version !== 1) {
    throw new Error('Unsupported selector kernel receipt schema or version.');
  }
  checkString(raw.captured_at, 'receipt.captured_at', 128);
  checkNonNegativeInt(raw.exit_code, 'receipt.exit_code', 255);
  checkFields(raw.kernel_binary, ['path', 'sha256'], [], 'receipt.kernel_binary');
  checkString(raw.kernel_binary.path, 'receipt.kernel_binary.path', 4096);
  checkSha256(raw.kernel_binary.sha256, 'receipt.kernel_binary.sha256');
  validateKernelInfo(raw.kernel_info);
  validateApplyFlatTrace(raw.trace);
  if (!Array.isArray(raw.input_files) || raw.input_files.length !== 3) {
    throw new Error('Invalid receipt.input_files: expected 3 inputs.');
  }
  for (let i = 0; i < 3; i++) {
    const file = raw.input_files[i];
    checkFields(file, ['role', 'path', 'sha256', 'bytes'], [], `receipt.input_files[${i}]`);
    if (file.role !== INPUT_ROLES[i]) throw new Error(`Invalid receipt.input_files[${i}].role.`);
    checkString(file.path, `receipt.input_files[${i}].path`, 4096);
    checkSha256(file.sha256, `receipt.input_files[${i}].sha256`);
    checkNonNegativeInt(file.bytes, `receipt.input_files[${i}].bytes`, MAX_INPUT_BYTES);
    if (file.sha256 !== raw.trace.inputs[i].sha256 || file.bytes !== raw.trace.inputs[i].bytes) {
      throw new Error(`Receipt input "${file.role}" digest differs from trace.inputs[${i}].`);
    }
  }
  if (raw.output_file !== null) checkString(raw.output_file, 'receipt.output_file', 4096);
  checkSha256(raw.raw_trace_sha256, 'receipt.raw_trace_sha256');
  checkString(raw.scope_notice, 'receipt.scope_notice', 1024);
  return raw;
}

function parseSavedDocument(rawText) {
  if (typeof rawText !== 'string' || Buffer.byteLength(rawText, 'utf8') > MAX_TRACE_BYTES) {
    throw new Error('Selector trace or receipt exceeds 8 MiB.');
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error('File is not valid UTF-8 JSON: ' + error.message);
  }
  if (parsed?.schema === RECEIPT_SCHEMA) {
    const receipt = validateReceipt(parsed);
    return { kind: 'receipt', receipt, trace: receipt.trace };
  }
  if (parsed?.schema === TRACE_SCHEMA) {
    const trace = validateApplyFlatTrace(parsed);
    return { kind: 'trace', receipt: null, trace };
  }
  throw new Error('Choose an ask.apply-flat-trace v1 JSON file or an MRW .mrw-selector.json receipt.');
}

function nodeOrigin(step, majorLineCount) {
  if (step.kind === 'inference') return 'constructed';
  const match = step.node_id && NODE_ID.exec(step.node_id);
  const lineNumber = match ? Number(match[1]) : 0;
  if (Number.isSafeInteger(majorLineCount) && majorLineCount > 0) {
    return lineNumber <= majorLineCount ? 'major' : 'minor';
  }
  return 'major';
}

function milestoneSteps(trace) {
  const milestones = [];
  const firstOf = predicate => trace.steps.find(predicate)?.step;
  const push = (id, label, step) => {
    if (step) milestones.push({ id, label, step });
  };
  const majorLines = trace.inputs[0]?.line_count ?? 0;
  push('inputs', 'Inputs', firstOf(s => s.kind === 'input'));
  push('major', 'Major proof', firstOf(s => s.kind === 'import' && nodeOrigin(s, majorLines) === 'major'));
  push('minor', 'Minor proof', firstOf(s => s.kind === 'import' && nodeOrigin(s, majorLines) === 'minor'));
  push('antecedent', 'Common antecedent', firstOf(s => s.kind === 'antecedent_identification'));
  push('inference', 'New inferences', firstOf(s => s.kind === 'inference'));
  push('replay', 'Literal replay', firstOf(s => s.kind === 'literal_replay'));
  push('verdict', 'Verdict', firstOf(s => s.kind === 'verdict'));
  return milestones;
}

function projectStep(trace, stepNumber = trace.steps.length, hiddenIds = []) {
  const clamped = Math.max(1, Math.min(trace.steps.length, Math.floor(stepNumber || 1)));
  const prefix = trace.steps.slice(0, clamped);
  const activeStep = prefix[prefix.length - 1];
  const majorLines = trace.inputs[0]?.line_count ?? 0;
  const ca = trace.common_antecedent;

  const antecedentNodes = new Set();
  const antecedentReady = prefix.some(s => s.kind === 'antecedent_identification');
  if (ca && antecedentReady) {
    antecedentNodes.add(`line:${ca.major_theorem_line}`);
    antecedentNodes.add(`line:${ca.minor_theorem_line}`);
    antecedentNodes.add(`line:${ca.major_closure_line}`);
  }

  const allNodes = [];
  const byId = new Map();
  const incoming = new Map();
  const outgoing = new Map();

  for (const s of prefix) {
    if (!s.node_id) continue;
    const origin = nodeOrigin(s, majorLines);
    const node = {
      id: s.node_id,
      step: s.step,
      kind: s.kind,
      origin,
      formula: s.formula || '',
      rule: s.rule || '',
      premises: [...s.premises],
      detail: s.detail,
      isCommonAntecedent: antecedentNodes.has(s.node_id),
      isActive: activeStep.node_id === s.node_id,
      isActivePremise: activeStep.premises.includes(s.node_id),
    };
    allNodes.push(node);
    byId.set(node.id, node);
    incoming.set(node.id, [...s.premises]);
    outgoing.set(node.id, []);
  }

  for (const node of allNodes) {
    for (const p of node.premises) {
      if (outgoing.has(p)) outgoing.get(p).push(node.id);
    }
  }

  // Reversible intermediate-vertex hiding: premises (zero incoming), goals/leaves
  // (zero outgoing), active step's node, and common-antecedent endpoints stay visible.
  const pinned = new Set();
  for (const node of allNodes) {
    if (!incoming.get(node.id).length || !outgoing.get(node.id).length || node.isActive || node.isCommonAntecedent) {
      pinned.add(node.id);
    }
  }

  const hidden = new Set(hiddenIds.filter(id => byId.has(id) && !pinned.has(id)));
  const visibleNodes = allNodes.filter(node => !hidden.has(node.id));
  const visibleIds = new Set(visibleNodes.map(n => n.id));

  // Project edges through hidden intermediate vertices while preserving exact joint premises
  // and witnesses of omitted vertices so the user can expand original steps.
  const projectedEdges = [];
  const edgeKeys = new Set();
  const derivations = {};

  function resolveVisiblePremises(nodeId) {
    const node = byId.get(nodeId);
    const result = new Set();
    const omitted = new Set();
    const stack = [...node.premises];
    const visited = new Set();
    let routeCount = 0;
    while (stack.length) {
      const current = stack.pop();
      if (visited.has(current)) continue;
      visited.add(current);
      if (++routeCount > MAX_PROJECTED_ROUTES) {
        throw new Error('Hiding these vertices exceeds the projected derivation bound.');
      }
      if (visibleIds.has(current)) {
        result.add(current);
      } else {
        omitted.add(current);
        for (const p of byId.get(current)?.premises || []) stack.push(p);
      }
    }
    return { visible: [...result], omitted: [...omitted] };
  }

  for (const node of visibleNodes) {
    const { visible, omitted } = resolveVisiblePremises(node.id);
    derivations[node.id] = {
      directPremises: node.premises,
      visiblePremises: visible,
      omittedNodes: omitted.map(id => ({
        id,
        rule: byId.get(id).rule,
        formula: byId.get(id).formula,
        premises: byId.get(id).premises,
      })),
    };
    for (const from of visible) {
      const key = `${from}->${node.id}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      const via = omitted.length && !node.premises.includes(from) ? omitted : [];
      projectedEdges.push({
        from,
        to: node.id,
        via,
        active: activeStep.node_id === node.id && activeStep.premises.includes(from),
      });
    }
  }

  const replayed = prefix.some(s => s.kind === 'literal_replay');
  const verdictReached = prefix.some(s => s.kind === 'verdict');

  return {
    step: clamped,
    totalSteps: trace.steps.length,
    activeStep,
    nodes: visibleNodes,
    totalNodes: allNodes.length,
    edges: projectedEdges,
    hidden: [...hidden],
    pinned: [...pinned],
    derivations,
    antecedentVisible: antecedentReady,
    commonAntecedent: antecedentReady ? ca : null,
    replayed,
    verdictReached,
    verification: trace.verification,
    result: verdictReached ? trace.result : null,
    milestones: milestoneSteps(trace),
  };
}

module.exports = {
  KERNEL_INFO_SCHEMA,
  TRACE_SCHEMA,
  RECEIPT_SCHEMA,
  MAX_INPUT_BYTES,
  MAX_TRACE_BYTES,
  MAX_TRACE_LINES,
  MAX_TRACE_STEPS,
  MAX_FORMULA_BYTES,
  MAX_INLINE_RESULT_BYTES,
  sha256Hex,
  decodeMinimalBigEndianHex,
  validateKernelInfo,
  validateApplyFlatTrace,
  createReceipt,
  validateReceipt,
  parseSavedDocument,
  milestoneSteps,
  projectStep,
};
