'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { digest } = require('./navigation');
const { studyPassages, sources } = require('./proofStudy');
const { DETAIL_LIMIT, validateAtlas, handoffEntries } = require('./atlasModel');

const SUFFIX = '.mrw-atlas.json';
const MAX_ATLAS = 2 * 1024 * 1024;
const SOURCE_SCHEME = 'mrw-atlas-source';
const READ_ONLY_ACTIONS = new Set([
  'selectView',
  'selectNode',
  'showDiagramPage',
  'fitDiagramLayout',
  'selectComponent',
  'showOverview',
  'selectPage',
  'followEntry',
  'openSource',
  'return',
  'openAsText',
  'toggleProse',
]);

const encode = value => JSON.stringify(value, null, 2) + '\n';

function format(doc) {
  if (doc.languageId === 'markdown' || /\.(md|markdown)$/i.test(doc.uri.path)) return 'markdown';
  if (['latex', 'tex'].includes(doc.languageId) || /\.tex$/i.test(doc.uri.path)) return 'latex';
  if (['lean', 'lean4'].includes(doc.languageId) || /\.lean$/i.test(doc.uri.path)) return 'lean';
  throw new Error('Choose a Markdown, LaTeX or Lean text editor.');
}

function captureSource(doc) {
  const text = doc.getText();
  if (!text.trim() || text.includes('\0') || Buffer.byteLength(text) > MAX_ATLAS) {
    throw new Error('Choose nonempty source text up to 2 MiB.');
  }
  if (Buffer.from(text).toString('utf8') !== text) {
    throw new Error('The source contains an incomplete Unicode character.');
  }
  return {
    text,
    revision: digest(text),
    uri: doc.uri.toString(),
    title: path.basename(doc.uri.path),
    language: format(doc),
  };
}

function sourceExcerpt(atlas, entry, part) {
  const span = part || entry.statement || entry;
  const exact = atlas.source.text.slice(span.start, span.end);
  const retained = atlas.source.passages?.find(
    passage => passage.start === span.start && passage.end === span.end && passage.text === exact
  );
  if (retained) {
    const { start, end, ...passage } = retained;
    return passage;
  }
  return {
    anchor: `${atlas.source.revision}#${span.start}-${span.end}`,
    label: entry.title.slice(0, 240),
    text: exact,
    source_revision: atlas.source.revision,
    review: 'awaiting_human_review',
  };
}

function componentEntries(atlas, component) {
  const entries = new Map(atlas.extraction.entries.map(entry => [entry.id, entry]));
  return component.itemIds.map(id => entries.get(id)).filter(Boolean);
}

function referencedEntries(atlas, entries) {
  const ranges = entries.flatMap(entry => [entry.statement || entry, ...(entry.proof ? [entry.proof] : [])]);
  const targets = new Set(
    atlas.extraction.references
      .filter(ref => ref.target && ranges.some(span => ref.start >= span.start && ref.end <= span.end))
      .map(ref => ref.target)
  );
  return atlas.extraction.entries.filter(entry => targets.has(entry.id) && !entries.includes(entry));
}

function proposalStudy(atlas, component, include, page = 0, includeProofs = []) {
  const { primary, optional } = handoffEntries(atlas, component.id, page);
  const approved = new Set(include === undefined ? optional.map(entry => entry.id) : include);
  if ([...approved].some(id => !optional.some(entry => entry.id === id))) {
    throw new Error('Choose from the displayed source inputs.');
  }
  const selection = atlas.extraction.selection;
  const withinSelection = span => span && span.start >= selection.start && span.end <= selection.end;
  const useProof = withinSelection(primary.proof) ? primary.proof : undefined;
  const selected = primary.selected && primary.partial ? primary.selectedRange : undefined;
  const inputs = [sourceExcerpt(atlas, primary, useProof || selected)];
  if (useProof && primary.statement && withinSelection(primary.statement)) inputs.push(sourceExcerpt(atlas, primary));
  if (
    !Array.isArray(includeProofs) ||
    includeProofs.some(id => !approved.has(id) || !optional.some(entry => entry.id === id && entry.proof))
  ) {
    throw new Error('Choose a cited proof from the displayed inputs.');
  }
  for (const entry of optional) {
    if (approved.has(entry.id)) {
      inputs.push(sourceExcerpt(atlas, entry));
      if (includeProofs.includes(entry.id)) inputs.push(sourceExcerpt(atlas, entry, entry.proof));
    }
  }
  return {
    version: 1,
    title: component.title.slice(0, 240),
    question: component.question || 'Which results do the decisive work and why do their hypotheses apply?',
    passages: studyPassages(inputs, true),
    outline: null,
  };
}

function sourceGraph(atlas, component, page, include, includeProofs = []) {
  if (!Number.isSafeInteger(page) || page < 0) throw new Error('Choose a detail page.');
  const entries = componentEntries(atlas, component).slice(page * DETAIL_LIMIT, (page + 1) * DETAIL_LIMIT);
  if (!entries.length) throw new Error('There are no entries on this detail page.');
  const inputs = entries.map(entry => sourceExcerpt(atlas, entry));
  const all = new Set(entries);
  const targets = referencedEntries(atlas, entries);
  const ids = new Set(include === undefined ? targets.map(item => item.id) : include);
  const allowed = new Map([...entries, ...targets].map(item => [item.id, item]));
  if (
    [...ids].some(id => !allowed.has(id)) ||
    !Array.isArray(includeProofs) ||
    includeProofs.some(id => !allowed.get(id)?.proof || !ids.has(id))
  ) {
    throw new Error('Choose from the displayed source inputs.');
  }
  for (const entry of targets) {
    if (inputs.length === 16 && include === undefined) break;
    if (ids.has(entry.id)) {
      inputs.push(sourceExcerpt(atlas, entry));
      all.add(entry);
    }
  }
  for (const id of includeProofs) inputs.push(sourceExcerpt(atlas, allowed.get(id), allowed.get(id).proof));
  const study = { passages: studyPassages(inputs, true) };
  const description = {
    author: 'MRW source extraction',
    origin: 'human',
    text: 'Exact source entries. Follow references in the atlas. Add mathematical reasons after inspecting the passages.',
  };
  const nodes = [...all].map((entry, i) => {
    const passage = study.passages[i];
    const chars = Array.from(passage.text);
    return {
      id: 'claim-' + (i + 1),
      title: entry.title.slice(0, 240),
      claim: chars.slice(0, 7500).join('') + (chars.length > 7500 ? '\n[Open the exact passage for the remainder.]' : ''),
      explanation: description,
      scope: 'document',
      citations: [
        {
          source: passage.id,
          start_line: 1,
          end_line: passage.text.split(/\r\n|\r|\n/u).length,
          ...(passage.reference ? { reference: passage.reference } : {}),
        },
      ],
    };
  });
  return {
    study,
    graph: {
      version: 1,
      title: component.title.slice(0, 240),
      description,
      sources: sources(study),
      scopes: [{ id: 'document', parent: null, variables: [], assumptions: [] }],
      nodes,
      inferences: [],
      goals: nodes.slice(0, entries.length).map(node => node.id),
      suggested_hidden: [],
    },
  };
}

function localRecord(record) {
  validateAtlas(record);
  if (digest(record.source.text) !== record.source.revision || !/^[a-f0-9-]{36}$/.test(record.id)) {
    throw new Error('Atlas capture differs from its pinned revision.');
  }
  const sameFolder = (name, suffix) =>
    typeof name === 'string' && name.length <= 240 && path.basename(name) === name && !name.includes('\\') && name.endsWith(suffix);
  if (
    record.graphOriginals != null &&
    (typeof record.graphOriginals !== 'object' ||
      Array.isArray(record.graphOriginals) ||
      Object.values(record.graphOriginals).some(value => !sameFolder(value, '.mrw-proof.json')))
  ) {
    throw new Error('Invalid earlier proposal links.');
  }
  if (record.previous?.file && !sameFolder(record.previous.file, SUFFIX)) throw new Error('Invalid earlier atlas link.');
  if (
    record.graphs !== undefined &&
    (!record.graphs ||
      typeof record.graphs !== 'object' ||
      Array.isArray(record.graphs) ||
      Object.entries(record.graphs).some(
        ([key, value]) => !/^[a-zA-Z0-9_.:-]+:[0-9]+$/.test(key) || !sameFolder(value, '.mrw-proof.json')
      ))
  ) {
    throw new Error('Invalid proof outline links.');
  }
  if (record.source.passages !== undefined) {
    const passages = record.source.passages;
    if (
      !Array.isArray(passages) ||
      passages.length > 128 ||
      passages.some(
        p =>
          !p ||
          !Number.isSafeInteger(p.start) ||
          !Number.isSafeInteger(p.end) ||
          p.start < 0 ||
          p.end <= p.start ||
          p.end > record.source.text.length ||
          p.text !== record.source.text.slice(p.start, p.end) ||
          p.source_revision !== record.source.revision ||
          typeof p.reference !== 'string' ||
          !p.reference.startsWith('mrw-outline:v2/')
      )
    ) {
      throw new Error('Invalid retained atlas passages.');
    }
  }
  return record;
}

async function reviewDraft(bridge, proposal, change, add = false) {
  const graph = structuredClone(proposal.graph);
  const reason = typeof change?.reason === 'string' && change.reason.trim();
  const author = typeof change?.author === 'string' && change.author.trim();
  if (!reason || !author || !Array.isArray(change.premises)) {
    throw new Error('Give the reason, its author, and the premises used together.');
  }
  const base = { premises: change.premises, explanation: { text: reason, author, origin: 'human' } };
  if (add) {
    const p = proposal.study.passages.find(item => item.id === change.source);
    if (!p) throw new Error('Select the exact source of the reason.');
    const citation = {
      source: p.id,
      start_line: 1,
      end_line: p.text.split(/\r\n|\r|\n/u).length,
      ...(p.reference ? { reference: p.reference } : {}),
    };
    graph.inferences.push({
      ...base,
      id: 'reader-' + randomUUID().slice(0, 12),
      conclusion: change.conclusion,
      citations: [citation],
      discharges: [],
    });
  } else {
    const inference = graph.inferences.find(item => item.id === change.rule);
    if (!inference) throw new Error('The proposed inference is unavailable.');
    Object.assign(inference, base);
  }
  const checked = await bridge({ method: 'proof_graph', graph, hidden: [] });
  return { ...proposal, graph: checked.graph, corrected: true };
}

module.exports = {
  SUFFIX,
  MAX_ATLAS,
  SOURCE_SCHEME,
  READ_ONLY_ACTIONS,
  encode,
  format,
  captureSource,
  sourceExcerpt,
  componentEntries,
  referencedEntries,
  proposalStudy,
  sourceGraph,
  localRecord,
  reviewDraft,
};
