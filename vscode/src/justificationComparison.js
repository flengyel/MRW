'use strict';

// Pure, read-only withdrawal prediction and structural comparison between a
// validated successor route result and its immediate validated predecessor.
// Mirrors src/mrw/route_comparison.py without persisting derived comparison
// fields or altering verification digests.

const HEX = /^[a-f0-9]{64}$/;
const TOTAL_LIMIT_FLAGS = new Set(['routes', 'pairs']);

function canonicalJson(value) {
 if (value === null) return 'null';
 if (typeof value === 'boolean') return value ? 'true' : 'false';
 if (typeof value === 'number') {
  if (!Number.isFinite(value)) throw Error('Non-finite number in canonical JSON');
  return JSON.stringify(value);
 }
 if (typeof value === 'string') return JSON.stringify(value);
 if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
 if (typeof value === 'object') {
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
 }
 throw Error('Unsupported value in canonical JSON');
}

function canonicalCertificate(certificate) {
 if (!certificate || typeof certificate !== 'object' || Array.isArray(certificate)) {
  throw Error('Invalid route certificate');
 }
 const keys = Object.keys(certificate);
 if (keys.length !== 2 || !Object.hasOwn(certificate, 'conclusion') || !Object.hasOwn(certificate, 'nodes')) {
  throw Error('Invalid route certificate fields');
 }
 const { nodes } = certificate;
 if (!Array.isArray(nodes) || !nodes.length) {
  throw Error('Route certificate must contain at least one node');
 }
 const premiseIds = [];
 for (let i = 0; i < nodes.length; i++) {
  const node = nodes[i];
  if (!node || typeof node !== 'object' || Array.isArray(node)) throw Error('Invalid certificate node');
  const nodeKeys = Object.keys(node);
  if (
   nodeKeys.length !== 3 ||
   !Object.hasOwn(node, 'index') ||
   !Object.hasOwn(node, 'formula') ||
   !Object.hasOwn(node, 'rule')
  ) {
   throw Error('Invalid certificate node fields');
  }
  if (!Number.isInteger(node.index) || node.index !== i) throw Error('Certificate index mismatch');
  if (!node.rule || typeof node.rule !== 'object' || typeof node.rule.kind !== 'string') {
   throw Error('Invalid certificate rule');
  }
  if (node.rule.kind === 'premise') {
   if (typeof node.rule.admission_id !== 'string') throw Error('Invalid certificate premise admission_id');
   if (!premiseIds.includes(node.rule.admission_id)) premiseIds.push(node.rule.admission_id);
  }
 }
 return { key: canonicalJson(certificate), premiseIds };
}

function checkedRouteCertificate(route, goalJson) {
 if (!route || typeof route !== 'object' || Array.isArray(route)) throw Error('Invalid route entry');
 if (!Array.isArray(route.admission_ids)) throw Error('Route is missing validated admission_ids');
 if (canonicalJson(route.claim) !== goalJson) throw Error('Route claim does not match exact request goal');
 const { key, premiseIds } = canonicalCertificate(route.certificate);
 if (canonicalJson(route.certificate.conclusion) !== canonicalJson(['reason', route.term, route.claim])) {
  throw Error('Route conclusion binding mismatch');
 }
 if (canonicalJson(premiseIds) !== canonicalJson(route.admission_ids)) {
  throw Error('Admission footprint differs from retained certificate premises');
 }
 return key;
}

function effectiveRequest(record) {
 const req = structuredClone(record.request);
 const w = req.withdrawal;
 if (w) {
  req.context = {
   ...req.context,
   id: w.successor_id,
   predecessor: req.context.id,
   admissions: req.context.admissions.filter(id => !w.removed.includes(id)),
   added: [],
   removed: [...w.removed],
   change_kind: 'withdrawal',
   created_at: w.at,
   created_by: w.actor,
   rationale: w.rationale,
  };
 }
 req.withdrawal = null;
 return req;
}

function predictWithdrawal(routes, removed) {
 if (!Array.isArray(removed) || !removed.length || new Set(removed).size !== removed.length) {
  throw Error('Withdraw distinct active admission IDs');
 }
 if (!Array.isArray(routes)) throw Error('Missing validated routes');
 const removedSet = new Set(removed);
 const using_withdrawn = [];
 const predicted_survivors = [];
 for (let i = 0; i < routes.length; i++) {
  const route = routes[i];
  const ids = route?.admission_ids;
  if (!Array.isArray(ids)) throw Error('Route is missing validated admission_ids');
  const entry = {
   earlier_route: i + 1,
   term: route.term === undefined ? null : structuredClone(route.term),
   admission_ids: [...ids],
  };
  if (ids.some(id => removedSet.has(id))) using_withdrawn.push(entry);
  else predicted_survivors.push(entry);
 }
 return { removed: [...removed], using_withdrawn, predicted_survivors };
}

function formatRouteList(entries) {
 if (!entries.length) return 'None';
 return entries.map(e => 'Route ' + e.earlier_route).join(', ');
}

function formatWithdrawalPreview(label, prediction) {
 return [
  'Withdraw “' + label + '” and search a successor context?',
  'Prediction from recorded dependencies:',
  '• Earlier routes using this ground: ' + formatRouteList(prediction.using_withdrawn),
  '• Predicted survivors: ' + formatRouteList(prediction.predicted_survivors),
  'Earlier routes and all source text remain saved.',
 ].join('\n');
}

function compareWithdrawal(parentRevision, parentRecord, childRevision, childRecord) {
 if (typeof parentRevision !== 'string' || !HEX.test(parentRevision)) {
  throw Error('Invalid predecessor revision digest');
 }
 if (typeof childRevision !== 'string' || !HEX.test(childRevision)) {
  throw Error('Invalid successor revision digest');
 }
 if (!parentRecord?.request || !parentRecord?.response || !childRecord?.request || !childRecord?.response) {
  throw Error('Invalid retained route result');
 }
 if (parentRecord.project_root !== childRecord.project_root) {
  throw Error('Predecessor and successor belong to different workspace projects');
 }

 const w = childRecord.request.withdrawal;
 if (!w) throw Error('Child record is not a withdrawal successor');
 if (w.predecessor !== parentRevision || w.predecessor_digest !== parentRevision) {
  throw Error('Successor predecessor digest does not match supplied parent revision');
 }

 const parentEff = effectiveRequest(parentRecord);
 const childEff = effectiveRequest(childRecord);
 const childReq = childRecord.request;

 if (w.successor_id === parentEff.context.id) {
  throw Error('Successor must use a fresh context ID');
 }
 if (!Array.isArray(w.removed) || !w.removed.length || new Set(w.removed).size !== w.removed.length) {
  throw Error('Withdraw distinct active admission IDs');
 }
 const activeSet = new Set(parentEff.context.admissions);
 if (w.removed.some(id => !activeSet.has(id))) {
  throw Error('Successor withdrew an inactive admission ID');
 }

 for (const key of ['profile', 'context', 'claims', 'sources', 'admissions', 'goal', 'limits']) {
  if (canonicalJson(childReq[key]) !== canonicalJson(parentEff[key])) {
   throw Error('Successor changed prior ' + key);
  }
 }
 if (
  canonicalJson(parentRecord.response.goal) !== canonicalJson(parentEff.goal) ||
  canonicalJson(childRecord.response.goal) !== canonicalJson(parentEff.goal)
 ) {
  throw Error('Response goal does not match exact request goal');
 }

 const removed = [...w.removed];
 const removedSet = new Set(removed);

 const parentCtxAdmissions = parentRecord.response.context?.admissions;
 const childCtx = childRecord.response.context;
 if (!Array.isArray(parentCtxAdmissions) || !childCtx || !Array.isArray(childCtx.admissions)) {
  throw Error('Missing validated response context admissions');
 }
 const expectedSurvivingCtx = parentCtxAdmissions.filter(a => !removedSet.has(a.id));
 if (
  childCtx.id !== w.successor_id ||
  childCtx.profile_id !== parentEff.context.profile ||
  canonicalJson(childCtx.admissions) !== canonicalJson(expectedSurvivingCtx)
 ) {
  throw Error('Successor context does not preserve surviving admissions in relative order');
 }

 const parentRoutes = parentRecord.response.routes;
 const childRoutes = childRecord.response.routes;
 const parentStats = structuredClone(parentRecord.response.statistics);
 const childStats = structuredClone(childRecord.response.statistics);
 const parentLimitsHit = [...(parentStats.limits_hit || [])];
 const childLimitsHit = [...(childStats.limits_hit || [])];
 const equalityRequired = !parentLimitsHit.some(flag => TOTAL_LIMIT_FLAGS.has(flag));

 const goalJson = canonicalJson(parentEff.goal);
 const usingWithdrawn = [];
 const predictedSurvivors = [];
 const survivorCerts = [];

 for (let i = 0; i < parentRoutes.length; i++) {
  const route = parentRoutes[i];
  const certKey = checkedRouteCertificate(route, goalJson);
  const entry = {
   earlier_route: i + 1,
   term: structuredClone(route.term),
   admission_ids: [...route.admission_ids],
  };
  if (route.admission_ids.some(id => removedSet.has(id))) {
   usingWithdrawn.push(entry);
  } else {
   predictedSurvivors.push(entry);
   survivorCerts.push(certKey);
  }
 }

 const childCerts = childRoutes.map(route => checkedRouteCertificate(route, goalJson));
 const foundAgain = [];
 let discrepancy = null;

 for (let i = 0; i < survivorCerts.length; i++) {
  const expectedCert = survivorCerts[i];
  const expectedEntry = predictedSurvivors[i];
  if (i >= childCerts.length) {
   discrepancy = {
    kind: 'missing_survivor',
    first_differing_position: i,
    first_differing_route: i + 1,
    expected_earlier_route: expectedEntry.earlier_route,
    parent_route_count: parentRoutes.length,
    child_route_count: childRoutes.length,
    message:
     'Discrepancy at position ' +
     (i + 1) +
     ': expected surviving earlier Route ' +
     expectedEntry.earlier_route +
     ' is missing from the successor result.',
   };
   break;
  }
  if (childCerts[i] !== expectedCert) {
   const reordered =
    childCerts.slice(i + 1).includes(expectedCert) || survivorCerts.slice(i + 1).includes(childCerts[i]);
   const kind = reordered ? 'reordered_survivor' : 'altered_survivor';
   const detail = reordered ? 'reordered survivor' : 'altered survivor certificate';
   discrepancy = {
    kind,
    first_differing_position: i,
    first_differing_route: i + 1,
    expected_earlier_route: expectedEntry.earlier_route,
    parent_route_count: parentRoutes.length,
    child_route_count: childRoutes.length,
    message:
     'Discrepancy at position ' +
     (i + 1) +
     ': successor Route ' +
     (i + 1) +
     ' does not structurally match surviving earlier Route ' +
     expectedEntry.earlier_route +
     ' (' +
     detail +
     ').',
   };
   break;
  }
  foundAgain.push({
   earlier_route: expectedEntry.earlier_route,
   current_route: i + 1,
   term: structuredClone(childRoutes[i].term),
   admission_ids: [...childRoutes[i].admission_ids],
  });
 }

 const newlyFound = [];
 if (!discrepancy) {
  const extra = childRoutes.slice(survivorCerts.length);
  if (extra.length && equalityRequired) {
   const pos = survivorCerts.length;
   discrepancy = {
    kind: 'unexpected_extension',
    first_differing_position: pos,
    first_differing_route: pos + 1,
    expected_earlier_route: null,
    parent_route_count: parentRoutes.length,
    child_route_count: childRoutes.length,
    message:
     'Discrepancy at position ' +
     (pos + 1) +
     ': successor returned ' +
     childRoutes.length +
     ' route(s) vs. ' +
     survivorCerts.length +
     ' predicted survivor(s), although the earlier search hit neither routes nor pairs limits.',
   };
  } else {
   for (let j = 0; j < extra.length; j++) {
    newlyFound.push({
     current_route: survivorCerts.length + j + 1,
     term: structuredClone(extra[j].term),
     admission_ids: [...extra[j].admission_ids],
    });
   }
  }
 }

 return {
  status: discrepancy ? 'discrepancy' : 'ok',
  predecessor_revision: parentRevision,
  successor_revision: childRevision,
  predecessor_context_id: parentEff.context.id,
  successor_context_id: childEff.context.id,
  removed,
  limits: structuredClone(parentEff.limits),
  parent_statistics: parentStats,
  child_statistics: childStats,
  parent_limits_hit: parentLimitsHit,
  child_limits_hit: childLimitsHit,
  equality_required: equalityRequired,
  using_withdrawn: usingWithdrawn,
  predicted_survivors: predictedSurvivors,
  found_again: foundAgain,
  newly_found: newlyFound,
  discrepancy,
 };
}

module.exports = {
 canonicalJson,
 canonicalCertificate,
 predictWithdrawal,
 formatRouteList,
 formatWithdrawalPreview,
 compareWithdrawal,
};
