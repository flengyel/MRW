'use strict';

const crypto = require('node:crypto');
const { milestoneSteps, projectStep } = require('./selectorProjection');

const KERNEL_INFO_SCHEMA = 'ask.kernel-info';
const TRACE_SCHEMA = 'ask.apply-flat-trace';
const RECEIPT_SCHEMA = 'mrw.selector-kernel-receipt';

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_TRACE_BYTES = 8 * 1024 * 1024;
const MAX_EMBEDDED_RAW_TRACE_BYTES = 4 * 1024 * 1024;
const MAX_TRACE_LINES = 4096;
const MAX_TRACE_STEPS = 8192;
const MAX_FORMULA_BYTES = 65536;
const MAX_INLINE_RESULT_BYTES = 131072;

const HEX64 = /^[0-9a-f]{64}$/;
const NODE_ID = /^line:([1-9][0-9]*)$/;
const STEP_KINDS = new Set(['input', 'import', 'antecedent_identification', 'inference', 'literal_replay', 'verdict']);
const INPUT_ROLES = ['major', 'minor', 'goal'];
const VERDICTS = new Set(['accepted', 'rejected']);
const PROFILES = new Set(['debug', 'release']);
const REJECTION_EXIT_CODES = new Set([1, 3, 4, 5]);
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function decodeStrictUtf8(input, label = 'document') {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    if (input.byteLength > MAX_TRACE_BYTES) {
      throw new Error(`${label} exceeds ${MAX_TRACE_BYTES} bytes.`);
    }
    try {
      return UTF8_STRICT.decode(input);
    } catch {
      throw new Error(`${label} is not valid UTF-8.`);
    }
  }
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > MAX_TRACE_BYTES) {
      throw new Error(`${label} exceeds ${MAX_TRACE_BYTES} bytes.`);
    }
    return input;
  }
  throw new Error(`Invalid ${label}: expected UTF-8 string or bytes.`);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function jsonDeepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!jsonDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.hasOwn(b, k) || !jsonDeepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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

function assertKernelIdentityMatch(kernelInfo, trace) {
  const info = kernelInfo.kernel;
  const tk = trace.kernel;
  if (
    info.name !== tk.name ||
    info.crate !== tk.crate ||
    info.version !== tk.version ||
    info.profile !== tk.profile ||
    info.git_commit !== tk.git_commit ||
    info.apply_flat_trace_schema !== trace.schema ||
    info.apply_flat_trace_version !== trace.version
  ) {
    throw new Error('Receipt kernel_info disagrees with trace.kernel metadata.');
  }
}

function validateTraceStructure(raw, nodeById) {
  const steps = raw.steps;
  const inputs = raw.inputs;
  const ca = raw.common_antecedent;
  const v = raw.verification;

  // Enforce monotonic phase ordering and exactly one terminal verdict step.
  const phaseRank = {
    input: 0,
    import: 1,
    antecedent_identification: 2,
    inference: 3,
    literal_replay: 4,
    verdict: 5,
  };
  const byKind = {
    input: [],
    import: [],
    antecedent_identification: [],
    inference: [],
    literal_replay: [],
    verdict: [],
  };

  let maxRank = -1;
  let expectedLineNo = 1;
  for (const s of steps) {
    const rank = phaseRank[s.kind];
    if (rank < maxRank) {
      throw new Error(`Out-of-order trace phase "${s.kind}" at step ${s.step}.`);
    }
    maxRank = rank;
    byKind[s.kind].push(s);

    if (s.kind === 'import' || s.kind === 'inference') {
      const expectedId = `line:${expectedLineNo}`;
      if (s.node_id !== expectedId) {
        throw new Error(`Invalid ${s.kind} node_id "${s.node_id}" at step ${s.step}: expected "${expectedId}".`);
      }
      if (s.rule === null) throw new Error(`Missing rule on ${s.kind} step ${s.step}.`);
      if (s.formula === null) throw new Error(`Missing formula on ${s.kind} step ${s.step}.`);
      expectedLineNo += 1;
    } else {
      if (s.node_id !== null) throw new Error(`Unexpected node_id on "${s.kind}" step ${s.step}.`);
      if (s.rule !== null) throw new Error(`Unexpected rule on "${s.kind}" step ${s.step}.`);
    }
  }

  if (byKind.verdict.length !== 1 || steps[steps.length - 1].kind !== 'verdict') {
    throw new Error('Trace must end with exactly one terminal verdict step.');
  }
  const verdictStep = byKind.verdict[0];

  if (byKind.input.length > 3) {
    throw new Error(`Too many input steps (${byKind.input.length}); expected at most 3.`);
  }
  for (let i = 0; i < byKind.input.length; i++) {
    const inpStep = byKind.input[i];
    if (inpStep.premises.length !== 0) {
      throw new Error(`Input step ${inpStep.step} must have empty premises.`);
    }
    if (inputs[i].conclusion === null || inpStep.formula !== inputs[i].conclusion) {
      throw new Error(`Input step ${inpStep.step} formula disagrees with inputs[${i}].conclusion.`);
    }
  }

  const majorLines = inputs[0].line_count;
  const minorLines = inputs[1].line_count;
  const goalConclusion = inputs[2].conclusion;
  const hasAllInputs = byKind.input.length === 3 && majorLines !== null && minorLines !== null && goalConclusion !== null;

  if ((ca !== null || byKind.import.length > 0) && !hasAllInputs) {
    throw new Error('Trace contains proof merge/import steps before all three inputs were checked.');
  }

  if (ca !== null) {
    if (majorLines < 1 || minorLines < 1) {
      throw new Error('Common antecedent requires positive major and minor line counts.');
    }
    if (ca.major_theorem_line > majorLines) {
      throw new Error('common_antecedent.major_theorem_line exceeds major line_count.');
    }
    if (ca.major_closure_line > majorLines) {
      throw new Error('common_antecedent.major_closure_line exceeds major line_count.');
    }
    if (ca.minor_source_line > minorLines) {
      throw new Error('common_antecedent.minor_source_line exceeds minor line_count.');
    }
    if (ca.minor_theorem_line !== majorLines + ca.minor_source_line) {
      throw new Error('common_antecedent.minor_theorem_line disagrees with major line_count + minor_source_line.');
    }
    const recordsMatch = ca.merged_record_index === ca.minor_merged_record_index;
    if (ca.matched !== recordsMatch) {
      throw new Error('common_antecedent.matched disagrees with merged record indices.');
    }
  }

  if (byKind.import.length > 0) {
    const expectedImports = majorLines + minorLines;
    if (byKind.import.length > expectedImports) {
      throw new Error(`Import step count (${byKind.import.length}) exceeds major + minor lines (${expectedImports}).`);
    }
    if (byKind.import.length === expectedImports && ca !== null) {
      const majorFinal = nodeById.get(`line:${majorLines}`);
      const minorFinal = nodeById.get(`line:${expectedImports}`);
      if (!majorFinal || majorFinal.rule !== 'rule_60:sentence' || majorFinal.premises.length !== 2) {
        throw new Error(`Major final line:${majorLines} must be a 2-premise rule_60:sentence step.`);
      }
      if (majorFinal.premises[1] !== `line:${ca.major_theorem_line}`) {
        throw new Error(`Major final line:${majorLines} theorem premise disagrees with common_antecedent.major_theorem_line.`);
      }
      const impClosed = nodeById.get(majorFinal.premises[0]);
      if (!impClosed || impClosed.rule !== 'rule_29:bf_imp' || impClosed.premises.length !== 2) {
        throw new Error(`Major closure premise ${majorFinal.premises[0]} must be a 2-premise rule_29:bf_imp step.`);
      }
      if (impClosed.premises[1] !== `line:${ca.major_closure_line}`) {
        throw new Error('Major implication closure disagrees with common_antecedent.major_closure_line.');
      }
      if (!minorFinal || minorFinal.rule !== 'rule_60:sentence' || minorFinal.premises.length !== 2) {
        throw new Error(`Minor final line:${expectedImports} must be a 2-premise rule_60:sentence step.`);
      }
      if (minorFinal.premises[1] !== `line:${ca.minor_theorem_line}`) {
        throw new Error(`Minor final line:${expectedImports} theorem premise disagrees with common_antecedent.minor_theorem_line.`);
      }
    }
  }

  if (byKind.antecedent_identification.length > 1) {
    throw new Error('Trace must contain at most one antecedent_identification step.');
  }
  if (byKind.antecedent_identification.length === 1) {
    if (ca === null || byKind.import.length !== majorLines + minorLines) {
      throw new Error('antecedent_identification requires complete major/minor imports and common_antecedent.');
    }
    const antStep = byKind.antecedent_identification[0];
    const expectedAntPremises = [`line:${ca.major_theorem_line}`, `line:${ca.minor_theorem_line}`];
    if (!arraysEqual(antStep.premises, expectedAntPremises)) {
      throw new Error(
        `antecedent_identification premises [${antStep.premises.join(', ')}] disagree with expected [${expectedAntPremises.join(', ')}].`
      );
    }
    if (antStep.formula !== ca.formula) {
      throw new Error('antecedent_identification formula disagrees with common_antecedent.formula.');
    }
  }

  if (byKind.inference.length > 2) {
    throw new Error(`Too many inference steps (${byKind.inference.length}); expected at most 2.`);
  }
  if (byKind.inference.length > 0) {
    if (ca === null || !ca.matched || byKind.antecedent_identification.length !== 1) {
      throw new Error('Inference steps require a matched common_antecedent and antecedent_identification step.');
    }
    const detachLine = majorLines + minorLines + 1;
    const detachStep = byKind.inference[0];
    const expectedDetachPremises = [`line:${ca.major_theorem_line}`, `line:${ca.minor_theorem_line}`];
    if (detachStep.node_id !== `line:${detachLine}` || detachStep.rule !== 'rule_47:modus_ponens') {
      throw new Error(`First inference step must be rule_47:modus_ponens at line:${detachLine}.`);
    }
    if (!arraysEqual(detachStep.premises, expectedDetachPremises)) {
      throw new Error(
        `Modus ponens premises [${detachStep.premises.join(', ')}] disagree with expected [${expectedDetachPremises.join(', ')}].`
      );
    }
    if (byKind.inference.length === 2) {
      const closeLine = detachLine + 1;
      const closeStep = byKind.inference[1];
      const expectedClosePremises = [`line:${ca.major_closure_line}`, `line:${detachLine}`];
      if (closeStep.node_id !== `line:${closeLine}` || closeStep.rule !== 'rule_60:sentence') {
        throw new Error(`Second inference step must be rule_60:sentence at line:${closeLine}.`);
      }
      if (!arraysEqual(closeStep.premises, expectedClosePremises)) {
        throw new Error(
          `Sentence closure premises [${closeStep.premises.join(', ')}] disagree with expected [${expectedClosePremises.join(', ')}].`
        );
      }
    }
  }

  if (byKind.literal_replay.length > 1) {
    throw new Error('Trace must contain at most one literal_replay step.');
  }
  if (byKind.literal_replay.length === 1) {
    if (!v.replay_checked) {
      throw new Error('Trace has a literal_replay step while verification.replay_checked is false.');
    }
    if (byKind.inference.length !== 2) {
      throw new Error('literal_replay step requires both detachment and sentence-closure inference steps.');
    }
    const finalLineId = `line:${majorLines + minorLines + 2}`;
    const replayStep = byKind.literal_replay[0];
    if (steps[steps.length - 2] !== replayStep) {
      throw new Error('literal_replay step must immediately precede the terminal verdict step.');
    }
    if (!arraysEqual(replayStep.premises, [finalLineId])) {
      throw new Error(`literal_replay premises must cite final line ${finalLineId}.`);
    }
    if (replayStep.formula !== goalConclusion) {
      throw new Error('literal_replay formula disagrees with goal conclusion.');
    }
    if (!arraysEqual(verdictStep.premises, [finalLineId])) {
      throw new Error(`Terminal verdict premises must cite final line ${finalLineId} after literal replay.`);
    }
  } else {
    if (v.replay_checked) {
      throw new Error('verification.replay_checked is true, but trace has no literal_replay step.');
    }
    if (verdictStep.premises.length !== 0) {
      throw new Error('Pre-replay rejection verdict must have empty premises.');
    }
  }

  if (v.verdict === 'accepted') {
    if (!hasAllInputs || ca === null || !ca.matched) {
      throw new Error('Accepted trace requires all checked inputs and a matched common antecedent.');
    }
    if (
      byKind.import.length !== majorLines + minorLines ||
      byKind.antecedent_identification.length !== 1 ||
      byKind.inference.length !== 2 ||
      byKind.literal_replay.length !== 1
    ) {
      throw new Error('Accepted trace is missing required import, antecedent, inference, or literal_replay steps.');
    }
    const totalLines = majorLines + minorLines + 2;
    if (raw.result.line_count !== totalLines) {
      throw new Error(`result.line_count (${raw.result.line_count}) disagrees with constructed lines (${totalLines}).`);
    }
    if (raw.result.conclusion !== goalConclusion) {
      throw new Error('result.conclusion disagrees with the declared goal formula.');
    }
    if (verdictStep.formula !== goalConclusion) {
      throw new Error('Accepted verdict formula disagrees with the declared goal formula.');
    }
    if (byKind.inference[0].formula !== `th(${goalConclusion})`) {
      throw new Error('Accepted modus ponens formula disagrees with th(goal).');
    }
    if (byKind.inference[1].formula !== `sentence(${goalConclusion})`) {
      throw new Error('Accepted sentence closure formula disagrees with sentence(goal).');
    }
  } else {
    if (v.error === null) {
      throw new Error('Rejected trace must include a non-null verification.error.');
    }
    if (goalConclusion !== null && verdictStep.formula !== null && verdictStep.formula !== goalConclusion) {
      throw new Error('Rejected verdict formula disagrees with goal conclusion.');
    }
  }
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
  const nodeById = new Map();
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
      nodeById.set(s.node_id, s);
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

  validateTraceStructure(raw, nodeById);
  return raw;
}

function inspectRawTraceBinding(receipt) {
  if (!Object.hasOwn(receipt, 'raw_trace_utf8')) {
    return {
      status: 'legacy_unverifiable',
      verified: false,
      detail: 'Legacy v1 receipt without embedded raw stdout; raw_trace_sha256 cannot be verified offline.',
    };
  }
  if (typeof receipt.raw_trace_utf8 !== 'string' || !receipt.raw_trace_utf8.length) {
    throw new Error('Invalid receipt.raw_trace_utf8: expected non-empty UTF-8 string.');
  }
  const bytes = Buffer.from(receipt.raw_trace_utf8, 'utf8');
  if (bytes.length > MAX_EMBEDDED_RAW_TRACE_BYTES) {
    throw new Error(`Invalid receipt.raw_trace_utf8: exceeds ${MAX_EMBEDDED_RAW_TRACE_BYTES} bytes.`);
  }
  const digest = sha256Hex(bytes);
  if (digest !== receipt.raw_trace_sha256) {
    throw new Error('Receipt raw_trace_utf8 SHA-256 does not match raw_trace_sha256.');
  }
  let parsedRaw;
  try {
    parsedRaw = JSON.parse(receipt.raw_trace_utf8);
  } catch (error) {
    throw new Error(`Receipt raw_trace_utf8 is not valid JSON: ${error.message}`);
  }
  if (!jsonDeepEqual(parsedRaw, receipt.trace)) {
    throw new Error('Receipt trace object disagrees with embedded raw_trace_utf8 stdout.');
  }
  return {
    status: 'verified_exact_stdout',
    verified: true,
    detail: 'Exact captured stdout bytes match raw_trace_sha256 and displayed trace (local integrity check only; cannot authenticate authorship).',
  };
}

function createReceipt({
  binaryPath,
  binarySha256,
  kernelInfo,
  inputFiles,
  outputPath = null,
  rawTraceBytes = null,
  rawTraceText = null,
  trace,
  exitCode,
  capturedAt = new Date().toISOString(),
}) {
  validateKernelInfo(kernelInfo);
  validateApplyFlatTrace(trace);
  const rawSource = rawTraceBytes !== null && rawTraceBytes !== undefined ? rawTraceBytes : rawTraceText;
  const decodedRawText = decodeStrictUtf8(rawSource, 'raw trace stdout');
  const exactBytes = Buffer.isBuffer(rawSource) || rawSource instanceof Uint8Array
    ? Buffer.from(rawSource)
    : Buffer.from(decodedRawText, 'utf8');

  let parsedRaw;
  try {
    parsedRaw = JSON.parse(decodedRawText);
  } catch (error) {
    throw new Error(`Captured raw trace stdout is not valid JSON: ${error.message}`);
  }
  if (!jsonDeepEqual(parsedRaw, trace)) {
    throw new Error('Captured raw trace stdout disagrees with the trace object.');
  }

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
    raw_trace_sha256: sha256Hex(exactBytes),
    ...(exactBytes.length <= MAX_EMBEDDED_RAW_TRACE_BYTES ? { raw_trace_utf8: decodedRawText } : {}),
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
    ['raw_trace_utf8'],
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
  assertKernelIdentityMatch(raw.kernel_info, raw.trace);

  if (raw.trace.verification.verdict === 'accepted') {
    if (raw.exit_code !== 0) {
      throw new Error(`Accepted receipt must have exit_code 0 (got ${raw.exit_code}).`);
    }
  } else {
    if (!REJECTION_EXIT_CODES.has(raw.exit_code)) {
      throw new Error(`Rejected receipt must have exit_code in {1, 3, 4, 5} (got ${raw.exit_code}).`);
    }
    if (raw.output_file !== null) {
      throw new Error('Rejected receipt must have output_file=null.');
    }
  }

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
  inspectRawTraceBinding(raw);
  return raw;
}

function parseSavedDocument(rawInput) {
  const rawText = decodeStrictUtf8(rawInput, 'Selector trace or receipt');
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error('File is not valid UTF-8 JSON: ' + error.message);
  }
  if (parsed?.schema === RECEIPT_SCHEMA) {
    const receipt = validateReceipt(parsed);
    const rawTraceBinding = inspectRawTraceBinding(receipt);
    return {
      kind: 'receipt',
      originMode: 'saved_receipt',
      receipt,
      trace: receipt.trace,
      rawTraceBinding,
    };
  }
  if (parsed?.schema === TRACE_SCHEMA) {
    const trace = validateApplyFlatTrace(parsed);
    return {
      kind: 'trace',
      originMode: 'raw_trace',
      receipt: null,
      trace,
      rawTraceBinding: {
        status: 'raw_trace_only',
        verified: false,
        detail: 'Imported raw ask.apply-flat-trace JSON without receipt metadata; opened offline with no kernel run.',
      },
    };
  }
  throw new Error('Choose an ask.apply-flat-trace v1 JSON file or an MRW .mrw-selector.json receipt.');
}

module.exports = {
  KERNEL_INFO_SCHEMA,
  TRACE_SCHEMA,
  RECEIPT_SCHEMA,
  MAX_INPUT_BYTES,
  MAX_TRACE_BYTES,
  MAX_EMBEDDED_RAW_TRACE_BYTES,
  MAX_TRACE_LINES,
  MAX_TRACE_STEPS,
  MAX_FORMULA_BYTES,
  MAX_INLINE_RESULT_BYTES,
  sha256Hex,
  decodeStrictUtf8,
  decodeMinimalBigEndianHex,
  validateKernelInfo,
  assertKernelIdentityMatch,
  validateApplyFlatTrace,
  inspectRawTraceBinding,
  createReceipt,
  validateReceipt,
  parseSavedDocument,
  milestoneSteps,
  projectStep,
};
