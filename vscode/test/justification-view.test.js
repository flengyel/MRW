'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; this.attrs = {}; }
  append(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  setAttribute(name, value) { this.attrs[name] = value; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  get descendants() { return this.children.flatMap(child => [child, ...child.descendants]); }
  get text() { return (this.textContent || '') + this.children.map(child => child.text).join(''); }
  event(name) { this.listeners[name]({ preventDefault() {} }); }
}

function view() {
  const root = new Node('main'), messages = [];
  let receive;
  const globals = {
    document: { getElementById: () => root, createElement: tag => new Node(tag) },
    acquireVsCodeApi: () => ({ postMessage: message => messages.push(structuredClone(message)) }),
    addEventListener: (_, listener) => { receive = listener; },
    MRWAnnotations: { render: (parent, text) => { const line = new Node('p'); line.textContent = text; parent.append(line); } },
    structuredClone,
  };
  globals.window = globals;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/justificationView.js'), 'utf8'), globals);
  const find = (tag, text, parent = root) => parent.descendants.find(node => node.tag === tag &&
    (text === undefined || node.textContent === text));
  const click = (label, parent) => find('button', label, parent).event('click');
  const field = (label, parent) => find('label', label, parent).children[0];
  const entry = (label, value, parent) => {
    const input = field(label, parent);
    input.value = value;
    input.event(input.tag === 'select' ? 'change' : 'input');
    return input;
  };
  const check = node => { node.checked = true; node.event('change'); };
  const send = data => receive({ data: { type:'grounds', title:'Selected text', generation:1, ...data } });
  return { root,messages,find,click,field,entry,check,send };
}

const note = 'The usual adjacency matrix suffices.';
const sources = [
  { id:'note', title:'Source note', text:note, reference:'note.md', sha256:'1', source_revision:'2' },
  { id:'paper', title:'Manuscript', text:'The rank statement uses insertion.', reference:'paper.md', sha256:'3', source_revision:'4' },
];
const fresh = { material:{ sources }, origin:true, sourceChanged:true, sourceStatus:'Note changed. Showing the captured passage.',
  materialRevision:'original' };

test('a reader can write an inference without a proposal and label its supporting passage explicitly', () => {
  const h = view();
  h.send(fresh);
  assert.ok(h.find('button','Open current note'));
  assert.match(h.root.text, /Note changed\. Showing the captured passage\./);
  assert.match(h.root.text, /The usual adjacency matrix suffices\./);
  h.click('Write an inference');
  h.entry('Conclusion text','The boundary has full rank.');
  h.click('Add premise');
  h.entry('Premise name','Inserted matrix');
  h.entry('Premise text','Insert one isolated vertex at every gap.');
  h.entry('Why the inference holds','The cited theorem applies.');
  h.entry('Where it applies','Finite simple graphs on at least two vertices');
  h.entry('Reader','Mathematician');
  const form = h.find('form'), evidence = form.children.find(node => node.tag === 'details');
  assert.match(h.root.text, /The usual adjacency matrix suffices\./);
  assert.equal(evidence.descendants.filter(n => n.tag === 'input').some(n => n.checked), false);
  h.check(evidence.descendants.filter(n => n.tag === 'input')[1]);
  form.event('submit');

  const saved = h.messages.at(-1);
  assert.equal(saved.type,'write_material');
  assert.equal(saved.reader,'Mathematician');
  const [conclusion, premise] = saved.review.claims;
  assert.equal(saved.review.goal,conclusion.id);
  assert.deepEqual(saved.review.grounds[0].premises,[premise.id]);
  assert.deepEqual(saved.review.grounds[0].sources,['paper']);
  assert.deepEqual(conclusion.sources,[]);
  assert.deepEqual(premise.sources,[]);
  assert.equal(h.messages.some(msg => ['accept_material','search'].includes(msg.type)),false);

  h.send({ ...fresh, generation:3, error:'Could not save.' });
  assert.equal(h.field('Premise text').value,'Insert one isolated vertex at every gap.');
  assert.match(h.root.text,/Could not save\./);
  const count = h.messages.length;
  h.click('Cancel');
  assert.equal(h.find('form'),undefined);
  assert.equal(h.messages.length,count);
});

test('correcting an imported inference can change its premise, conclusion and goal without inheriting admissions', () => {
  const h = view();
  const proposal = '  {"exact": "unchanged"}\n';
  const claims = [
    {id:'h',title:'Hamiltonian order',text:'The order follows a Hamiltonian path.',sources:['note']},
    {id:'c',title:'Ordinary rank',text:'The ordinary boundary has full rank.',sources:['note']},
    {id:'corrected',title:'Inserted rank',text:'The inserted boundary has full rank.',sources:['paper']},
  ];
  const ground = {id:'step',reason:'rule',premises:['h'],conclusion:'c',scope:'Three vertices',rationale:'As proposed',sources:['note']};
  const imported = { ...fresh, material:{ sources, proposal, review:{ attribution:'Supplied',claims, grounds:[ground],goal:'c' } } };
  h.send(imported);
  h.check(h.find('input'));
  h.click('Correct inference');
  h.click('Remove premise');
  h.click('Add premise');
  h.entry('Premise text','Use the inserted adjacency matrix.');
  h.entry('Use claim','corrected');
  h.entry('Goal','corrected');
  h.entry('Why the inference holds','This is the matrix specified by the theorem.');
  const form = h.find('form'), evidence = form.children.find(node => node.tag === 'details');
  const [faultyGround, manuscript] = evidence.descendants.filter(node => node.tag === 'input');
  assert.equal(faultyGround.checked,false);
  h.check(manuscript);
  form.event('submit');
  const corrected = h.messages.at(-1).review;
  assert.equal(corrected.goal,'corrected');
  assert.equal(corrected.grounds[0].conclusion,'corrected');
  assert.deepEqual(corrected.grounds[0].premises,[corrected.claims.at(-1).id]);
  assert.deepEqual(corrected.grounds[0].sources,['paper']);
  assert.deepEqual(imported.material.review.grounds[0],ground);
  h.send({ ...imported, materialRevision:'successor', material:{sources,proposal,review:corrected,reader:{name:'Reader',at:'now'}} });
  assert.ok(h.find('pre',proposal));
  assert.match(h.root.text,/Reader revision by Reader/);
  assert.equal(h.find('input').checked,false);
  h.click('Admit selected grounds');
  assert.deepEqual(h.messages.at(-1).selected,[]);
});

test('the reader can write a separate ground for an already written claim', () => {
  const h = view();
  const claims = [
    {id:'h',title:'Hamiltonian order',text:'The order follows a Hamiltonian path.',sources:[]},
    {id:'c',title:'Full rank',text:'The inserted boundary has full rank.',sources:[]},
  ];
  const grounds = [{id:'rule',reason:'rule',premises:['h'],conclusion:'c',scope:'Path',rationale:'The theorem applies',sources:[]}];
  h.send({ ...fresh, material:{sources,review:{claims,grounds,goal:'c'},reader:{name:'Reader',at:'now'}} });
  h.click('Write an inference');
  h.entry('Use claim','h');
  h.entry('Why the inference holds','The consecutive vertices are adjacent.');
  h.entry('Where it applies','The order 0, 1, 2');
  h.find('form').event('submit');
  const reviewed = h.messages.at(-1).review;
  assert.equal(reviewed.goal,'c');
  assert.deepEqual(reviewed.claims,claims);
  assert.equal(reviewed.grounds[1].conclusion,'h');
  assert.deepEqual(reviewed.grounds[1].premises,[]);
});

test('a checked result offers its exact saved inference revision', () => {
  const h = view();
  h.send({ revision:'checked', proposalRevision:'saved-writing',
    request:{ id:'request', goal:['atom',{id:'c'}], claims:[], sources:[], context:{admissions:[]}, admissions:[] },
  });
  h.click('Review inference');
  assert.equal(h.messages.at(-1).type,'open_material');
});

function euclidViewState(overrides = {}) {
  const refB = [{ kind:'SourcePassage', id:'euclid:1', revision:'b1' }];
  const refF = [{ kind:'SourcePassage', id:'euclid:2', revision:'f1' }];
  return {
    revision: '2'.repeat(64),
    origin: true,
    busy: false,
    pending: false,
    request: {
      id: 'req-2',
      goal: ['atom', { id:'euclid-lemma' }],
      claims: [{ id:'euclid-lemma', display_name:'Euclid lemma', assertion:'Euclid lemma assertion.' }],
      sources: [
        { id:'euclid:1', title:'Bézout argument', text:'Bézout source text.', reference:'euclid#1', sha256:'b1', source_revision:'rev' },
        { id:'euclid:2', title:'Unique factorization argument', text:'Factorization source text.', reference:'euclid#2', sha256:'f1', source_revision:'rev' },
      ],
      context: { id:'ctx-2', predecessor:'ctx-1', admissions:['bezout-theorem', 'factorization-theorem', 'factorization-proof-bridge'] },
      admissions: [
        { id:'bezout-theorem', rationale:'Bézout', scope:'Integers', admitted_by:{ id:'local-reader' }, at:'now', basis_refs:refB },
        { id:'bezout-proof-bridge', rationale:'Bézout bridge', scope:'Euclid', admitted_by:{ id:'local-reader' }, at:'now', basis_refs:refB },
        { id:'factorization-theorem', rationale:'Factorization', scope:'Integers', admitted_by:{ id:'local-reader' }, at:'now', basis_refs:refF },
        { id:'factorization-proof-bridge', rationale:'Factorization bridge', scope:'Euclid', admitted_by:{ id:'local-reader' }, at:'now', basis_refs:refF },
      ],
    },
    result: {
      routes: [{ term:['app',['atom','d'],['atom','u']], admission_ids:['factorization-proof-bridge','factorization-theorem'] }],
      statistics: { known_routes:4, attempted_pairs:8, completed_rounds:1, limits_hit:['pairs'] },
    },
    ...overrides,
  };
}

test('reader distinguishes found again, earlier routes using withdrawn ground, and newly found routes across all three rows', () => {
  const h = view();
  // Row 2: eight pairs, withdraw bezout-proof-bridge -> factorization route is newly found
  h.send(euclidViewState({
    comparison: {
      status: 'ok',
      predecessor_revision: '1'.repeat(64),
      successor_revision: '2'.repeat(64),
      removed: ['bezout-proof-bridge'],
      limits: { rounds:1, routes:16, pairs:8, nodes:64 },
      parent_limits_hit: ['pairs'],
      child_limits_hit: ['pairs'],
      equality_required: false,
      using_withdrawn: [{ earlier_route:1, admission_ids:['bezout-proof-bridge','bezout-theorem'] }],
      found_again: [],
      newly_found: [{ current_route:1, admission_ids:['factorization-proof-bridge','factorization-theorem'] }],
      discrepancy: null,
    },
  }));
  assert.match(h.root.text, /Comparison with earlier context/);
  assert.match(h.root.text, /Withdrawn ground: bezout proof bridge/);
  assert.match(h.root.text, /Found againNone\./);
  assert.match(h.root.text, /Earlier routes using the withdrawn groundEarlier Route 1: bezout proof bridge, bezout theorem/);
  assert.match(h.root.text, /Newly found in this searchRoute 1: factorization proof bridge, factorization theorem/);
  assert.ok(h.find('button', 'Open earlier context'));
  assert.ok(h.find('button', 'Inspect retained JSON'));
  assert.ok(h.find('button', '← Return to document'));
  // Source passage of withdrawn route remains directly inspectable
  const bezoutBtn = h.find('button', 'Bézout argument');
  assert.ok(bezoutBtn);
  bezoutBtn.onclick();
  assert.match(h.root.text, /Bézout source text\./);
  h.find('button', '← Back to routes').onclick();
  assert.match(h.root.text, /Comparison with earlier context/);

  // Row 1: normal limits, withdraw bezout-proof-bridge -> Earlier Route 2 -> Route 1
  h.send(euclidViewState({
    comparison: {
      status: 'ok',
      predecessor_revision: '1'.repeat(64),
      successor_revision: '2'.repeat(64),
      removed: ['bezout-proof-bridge'],
      limits: { rounds:4, routes:16, pairs:4096, nodes:64 },
      parent_limits_hit: [],
      child_limits_hit: [],
      equality_required: true,
      using_withdrawn: [{ earlier_route:1, admission_ids:['bezout-proof-bridge','bezout-theorem'] }],
      found_again: [{ earlier_route:2, current_route:1, admission_ids:['factorization-proof-bridge','factorization-theorem'] }],
      newly_found: [],
      discrepancy: null,
    },
  }));
  assert.match(h.root.text, /Earlier Route 2 → Route 1: factorization proof bridge, factorization theorem/);
  assert.match(h.root.text, /Found again \(earlier Route 2\)/);
  assert.match(h.root.text, /Newly found in this searchNone\./);

  // Empty bounded result keeps derivability-open caveat alongside comparison
  h.send(euclidViewState({
    result: { routes: [], statistics: { known_routes:2, attempted_pairs:2, completed_rounds:1, limits_hit:[] } },
    comparison: {
      status: 'ok',
      predecessor_revision: '1'.repeat(64),
      successor_revision: '2'.repeat(64),
      removed: ['factorization-proof-bridge'],
      limits: { rounds:4, routes:16, pairs:4096, nodes:64 },
      parent_limits_hit: [],
      child_limits_hit: [],
      equality_required: true,
      using_withdrawn: [{ earlier_route:1, admission_ids:['factorization-proof-bridge','factorization-theorem'] }],
      found_again: [],
      newly_found: [],
      discrepancy: null,
    },
  }));
  assert.match(h.root.text, /No route found within this search\. This is not a disproof or a completeness result\./);
  assert.match(h.root.text, /Earlier routes using the withdrawn groundEarlier Route 1/);
});

test('reader renders discrepancy alert with revisions, limits, flags, and position without relabeling, and avoids Saving status while choosing', () => {
  const h = view();
  h.send(euclidViewState({
    busy: true,
    busyLabel: 'Choose a ground to withdraw…',
    comparison: null,
  }));
  const status = h.root.descendants.find(n => n.attrs.role === 'status');
  assert.equal(status.textContent, 'Choose a ground to withdraw…');
  assert.doesNotMatch(h.root.text, /Saving the exact context/);

  h.send(euclidViewState({
    busy: false,
    busyLabel: '',
    comparison: {
      status: 'discrepancy',
      predecessor_revision: 'a'.repeat(64),
      successor_revision: 'b'.repeat(64),
      removed: ['<script>bad</script>'],
      limits: { rounds:1, routes:6, pairs:16, nodes:64 },
      parent_limits_hit: ['rounds'],
      child_limits_hit: ['rounds'],
      parent_statistics: { known_routes:6, attempted_pairs:16, completed_rounds:1, limits_hit:['rounds'] },
      child_statistics: { known_routes:5, attempted_pairs:9, completed_rounds:1, limits_hit:['rounds'] },
      equality_required: true,
      using_withdrawn: [],
      predicted_survivors: [{ earlier_route:1, admission_ids:['factorization-proof-bridge'] }],
      found_again: [],
      newly_found: [],
      discrepancy: {
        kind: 'unexpected_extension',
        first_differing_position: 1,
        first_differing_route: 2,
        expected_earlier_route: null,
        message: 'Discrepancy at position 2: unexpected extension.',
      },
    },
  }));
  const alert = h.root.descendants.find(n => n.attrs.role === 'alert');
  assert.ok(alert);
  assert.match(alert.text, /Discrepancy at position 2/);
  assert.match(alert.text, /First differing position: 2 \(index 1\)/);
  assert.match(alert.text, new RegExp('a'.repeat(64)));
  assert.match(alert.text, new RegExp('b'.repeat(64)));
  assert.match(alert.text, /Earlier limits hit: rounds/);
  assert.equal(h.root.descendants.some(n => n.tag === 'script'), false);
  assert.doesNotMatch(h.root.text, /Newly found in this search/);
});
