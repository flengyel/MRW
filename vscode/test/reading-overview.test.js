'use strict';
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const test = require('node:test'), assert = require('node:assert/strict');
const { captureInput, passagePlan, workMarkdown, sectionRanges } = require('../src/readingOverview');
const { runBridge } = require('../src/bridge');

const extension = path.join(__dirname, '..');
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'mrw-reading-work-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const project = path.join(base, 'project'), store = path.join(base, 'store');
  await fs.cp(path.join(__dirname, 'fixtures/reading-work'), project, { recursive: true });
  return { project, store, file: name => path.join(project, name),
    call: (method, extra) => runBridge(extension, 'python3', { method, store, project_root: project, ...extra }) };
}
async function input(file, range) {
  const text = await fs.readFile(file, 'utf8');
  return captureInput({ uri: { fsPath: file, path: file, scheme: 'file' }, getText: () => text, version: 1 }, range);
}
const capture = (f, title, input, plan) => f.call('outline_capture_ranges', {
  title, path: input.path, source_revision: input.source_revision, selection: input.selection, passages: plan.passages,
});

test('overview connects two works in author order and keeps a statement available after source edits', async t => {
  const f = await fixture(t);
  const chapter = await input(f.file('quotient-sets.md')), proof = await input(f.file('quotient-factorization.tex'));
  const plan = passagePlan(chapter), theoremPlan = passagePlan(proof);
  assert.deepEqual(plan.plan.filter(p => p.entry.section).map(p => p.name), ['Quotients of a set','Purpose','Construction','Use']);
  const a = await capture(f, 'Quotients of a set', chapter, plan);
  const b = await capture(f, 'Functions on quotient sets', proof, theoremPlan);
  const initial = workMarkdown('Quotients of a set', chapter, plan, a.references);
  const text = initial + '\nReader · A. Mathematician. The same-class condition is needed here.\n' +
    workMarkdown('Functions on quotient sets', proof, theoremPlan, b.references, true);
  assert.match(text, /A quotient lets us work with classes/);
  assert.match(text, /\[Example \(Identifying two points\)\]\(mrw-outline:v1/);
  assert.match(text, /\[Theorem 1 · Factorization through a quotient\]\(mrw-outline:v1/);
  assert.match(text, /To define a function out of the quotient/);
  assert.match(text, /same-class condition/);
  const example = plan.plan.find(p => p.entry.kind === 'example');
  const theorem = theoremPlan.plan.find(p => p.entry.kind === 'theorem');
  assert.match((await f.call('outline_assistance_context', { reference: a.references[example.link] })).context.text, /Identifying two points/);
  assert.deepEqual(await capture(f, 'Functions on quotient sets', proof, theoremPlan), b);
  await fs.writeFile(proof.path, 'Another edition');
  const prior = await f.call('outline_assistance_context', { reference: b.references[theorem.link] });
  assert.match(prior.context.text, /constant on each/);
  assert.doesNotMatch(prior.context.text, /begin\{proof\}|independence of the representative/);
  assert.match(text, new RegExp(b.references[theorem.link]));
});

test('a chapter capture fits an oversized work and retains its original coordinates', async t => {
  const f = await fixture(t), file = f.file('long.md');
  const chapter = '# Example\n\nDefinition 1. Two classes.\n';
  const supplement = 'x'.repeat(2 * 1024 * 1024) + '\n';
  await fs.writeFile(file, supplement + chapter);
  const scope = { start: supplement.length, end: supplement.length + chapter.length };
  const selected = await input(file, scope);
  const plan = passagePlan(selected), result = await capture(f, 'A chapter', selected, plan);
  const loaded = await f.call('outline_follow_reference', { reference: result.references.at(-1) });
  assert.equal(loaded.outline.capture.span.start_line, 2);
  assert.equal(loaded.outline.capture.original, selected.source_revision);
  assert.equal(loaded.outline.source_status, 'unchanged');
  assert.match(loaded.document.text, /Two classes/);
});

test('chapter picker uses the next heading of the same or higher rank', () => {
  const text = '# Book\n\n## One\n\n### Nested\n\nA.\n\n## Two\n\nB.\n';
  const one = sectionRanges(text, 'markdown').find(section => section.label === 'One');
  assert.match(text.slice(one.start, one.end), /Nested/);
  assert.doesNotMatch(text.slice(one.start, one.end), /Two/);
});
