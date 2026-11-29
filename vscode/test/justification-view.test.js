'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; }
  append(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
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
