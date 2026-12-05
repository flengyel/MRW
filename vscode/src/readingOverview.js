'use strict';

const path = require('node:path');
const { digest, sourceSnapshot } = require('./navigation');
const { hostStoragePath } = require('./hostStorage');
const { extractAtlasText } = require('./atlasText');
const { noteIdentity } = require('./noteIdentity');
const { openMarkdownNotes } = require('./readingCompanions');

const CAPTURE_LIMIT = 2 * 1024 * 1024;
const WORK_LIMIT = 16 * 1024 * 1024;
const OVERVIEW_LIMIT = 40;
const kinds = new Set(['definition', 'notation', 'theorem', 'lemma', 'proposition', 'corollary', 'example', 'equation']);
const clean = value => value.replace(/\s+/gu, ' ').trim();
const escape = value => clean(value).replace(/[\\[\]<>*_~$`#!&]/g, '\\$&');
const languageOf = file => /\.tex$/i.test(file) ? 'latex' : /\.(md|markdown)$/i.test(file) ? 'markdown' : undefined;
const normal = text => text.replace(/\r\n|\r/g, '\n');

function points(text) {
  const starts = [0, ...Array.from(text.matchAll(/\r\n|\r|\n/g), match => match.index + match[0].length)];
  return offset => {
    let left = 0, right = starts.length;
    while (right - left > 1) {
      const middle = (left + right) >> 1;
      if (starts[middle] <= offset) left = middle; else right = middle;
    }
    return [left, offset - starts[left]];
  };
}

async function captureInput(doc, range) {
  const language = languageOf(doc.uri.path);
  if (doc.uri.scheme !== 'file' || !language || doc.isDirty || doc.isClosed) {
    throw Error('Save the Markdown or LaTeX source before retaining its passages.');
  }
  const version = doc.version, fullText = doc.getText();
  const visible = () => !doc.isClosed && !doc.isDirty && doc.version === version;
  const snapshot = await sourceSnapshot(doc.uri.fsPath, WORK_LIMIT);
  if (!visible() || normal(snapshot.text) !== normal(fullText)) throw Error('The source changed. Reopen it before capturing passages.');
  const excerpt = Buffer.byteLength(snapshot.text) > CAPTURE_LIMIT;
  if (excerpt && !range) throw Error('Select a chapter of at most 2 MiB in this work.');
  const text = excerpt ? fullText.slice(range.start, range.end) : fullText;
  if (!text.trim() || Buffer.byteLength(text) > CAPTURE_LIMIT) throw Error('Select nonempty source text of at most 2 MiB.');
  const toPoint = points(text), originalPoint = points(fullText);
  return {
    text, language, visible, path: snapshot.path, source_revision: snapshot.revision,
    selection: excerpt ? { start: originalPoint(range.start), end: originalPoint(range.end) } : null,
    extraction: extractAtlasText(text, language, excerpt ? undefined : range),
    passage: (span, title) => ({ title, start: toPoint(span.start), end: toPoint(span.end) }),
  };
}

function selectedRange(editor, doc) {
  if (editor?.document !== doc || editor.selection.isEmpty) return undefined;
  return { start: doc.offsetAt(editor.selection.start), end: doc.offsetAt(editor.selection.end) };
}

function sectionRanges(text, language) {
  const sections = extractAtlasText(text, language).entries.filter(entry => entry.section);
  const point = points(text);
  return sections.map((entry, index) => {
    const next = sections.slice(index + 1).find(other => (other.level ?? 0) <= (entry.level ?? 0));
    return { label: entry.title, description: 'Line ' + (point(entry.start)[0] + 1),
      start: entry.start, end: next?.start ?? text.length };
  });
}

function passageName(entry) {
  const title = clean(entry.title);
  if (entry.printedTitle) {
    const generic = title.toLowerCase() === entry.kind || title === entry.printedTitle;
    const useTitle = !generic && !/^(?:lemma|theorem|proposition|corollary|definition|equation)\s*\(/i.test(title);
    return useTitle ? entry.printedTitle + ' · ' + title : entry.printedTitle;
  }
  const named = /^(\p{L}+(?:\s+\([^()]{1,72}\)|\s+\d+(?:\.\d+)*))(?=[.:\s]|$)/u.exec(title);
  if (named && kinds.has(entry.kind)) return named[1];
  if (entry.section || title.length < 96) return title;
  const prefix = Array.from(title).slice(0, 95).join('');
  return prefix.replace(/\s+\S*$/u, '') + '…';
}

function passagePlan(input) {
  const { entries, references } = input.extraction;
  const sections = entries.filter(entry => entry.selected && entry.section);
  const explicit = new Map(references.filter(ref => ref.status === 'resolved').map(ref => [ref.target, ref]));
  const prose = entries.filter(entry => entry.selected && entry.kind === 'prose');
  const purpose = prose.find(entry => {
    const heading = sections.findLast(section => section.start < entry.start);
    return heading && /^(?:purpose|introduction|overview|motivation)\b/i.test(heading.title);
  }) || (sections.length <= 1 ? prose[0] : undefined);
  const uses = prose.filter(entry => {
    const heading = sections.findLast(section => section.start < entry.start);
    return heading && /^(?:uses?|applications?)\b/i.test(heading.title);
  });
  const accessible = entries.filter(entry => entry.selected || explicit.has(entry.id)).filter(entry => {
    if (entry.section || entry === purpose || uses.includes(entry)) return true;
    if (!kinds.has(entry.kind)) return false;
    const span = entry.statement || entry;
    return explicit.has(entry.id) || (span.start >= input.extraction.selection.start && span.end <= input.extraction.selection.end);
  });
  if (!accessible.length && prose.length) accessible.push(prose[0]);
  const plan = accessible.slice(0, OVERVIEW_LIMIT).map(entry => {
    const span = entry.statement || (entry.partial && !explicit.has(entry.id) ? entry.selectedRange : entry);
    const heading = entry.section ? input.passage({ start: entry.start,
      end: Math.min(span.end, entry.start + 4096) }, entry.title) : undefined;
    const name = entry === purpose ? 'Opening passage' : uses.includes(entry) ? 'Use described in the text' : passageName(entry);
    const passage = heading || input.passage(span, name);
    return { entry, name, span, passage };
  });
  if (!plan.length) throw Error('Select a section with some readable prose or a named result.');

  const seen = new Map(), passages = [];
  for (const item of plan) {
    const key = JSON.stringify([item.passage.start, item.passage.end]);
    if (!seen.has(key)) { seen.set(key, passages.length); passages.push(item.passage); }
    item.link = seen.get(key);
  }
  return { plan, passages, limited: accessible.length > plan.length || input.extraction.limitations.some(note => note.startsWith('Only the first')) };
}

function workMarkdown(title, input, plan, references, append) {
  const lines = append ? ['', '## ' + escape(title)] : ['# ' + escape(title) + ' — Reading overview'];
  const heading = append ? '### ' : '## ';
  for (const { entry, name, span, link } of plan.plan) {
    const citation = '[' + escape(name) + '](' + references[link] + ')';
    if (entry.section) {
      if (clean(name) === clean(title)) continue;
      lines.push('', heading + escape(name), '', '[Section heading](' + references[link] + ')');
      continue;
    }
    lines.push('', '- ' + citation);
    if (input.language === 'markdown') {
      const quote = input.text.slice(span.start, span.end).trim()
        .replace(/!?\[([^\]\r\n]*)\]\([^\r\n)]*\)/gu, '$1');
      if (quote.length <= 1100 && !/[<>]|\]\(|\[\[/u.test(quote) && !/^\s*[`~]{3}/m.test(quote)) {
        lines.push('', ...quote.split(/\r\n|\r|\n/).map(line => '> ' + line));
      }
    }
  }
  if (plan.limited) lines.push('', 'For more of this work, select a chapter and add its outline here.');
  return lines.join('\n') + '\n';
}

function readingStore(vscode, context, root, family) {
  const home = hostStoragePath(vscode, context.storageUri);
  if (!home) throw Error('Open a local workspace for private reading records.');
  return path.join(home, family + '-' + digest(root));
}

function registerReadingOverview({ vscode, context, register, bridge, projectRoot, checkFile }) {
  register('mrw.outlineWork', async () => {
    const editor = vscode.window.activeTextEditor;
    const tab = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri;
    const uri = tab?.scheme === 'file' ? tab : editor?.document.uri;
    if (uri?.scheme !== 'file') throw Error('Open the work in a Markdown, LaTeX or Lean file first.');
    const doc = editor?.document.uri.toString() === uri.toString() ? editor.document : await vscode.workspace.openTextDocument(uri);
    const version = doc.version, selected = selectedRange(editor, doc);
    const scale = await vscode.window.showQuickPick([
      { label: 'Book or paper overview', scale: 'work', description: 'Purpose, sections and results in the author’s order' },
      { label: 'Chapter or section overview', scale: 'section', description: 'Outline a selected passage or section' },
      { label: 'Proof or equation', scale: 'argument', description: 'Open the Mathematical Atlas' },
    ], { title: 'Outline a Work', placeHolder: 'Choose the scale of reading' });
    if (!scale) return;
    if (doc.isClosed || doc.version !== version) throw Error('The source changed while choosing the reading scale.');
    if (scale.scale === 'argument') {
      if (editor?.document !== doc) await vscode.window.showTextDocument(doc, { preview: false });
      return vscode.commands.executeCommand('mrw.generateAtlas');
    }

    const language = languageOf(uri.path), text = doc.getText();
    if (!language) throw Error('Choose a Markdown or LaTeX document for a reading overview.');
    let scope, title = language === 'markdown' ? noteIdentity(doc, { headingFallback: true }).title || path.basename(uri.path) : path.basename(uri.path);
    if (scale.scale === 'section') {
      scope = selected;
      if (!scope) {
        if (Buffer.byteLength(text) > 4 * 1024 * 1024) throw Error('Select the chapter in this large work first.');
        scope = await vscode.window.showQuickPick(sectionRanges(text, language), {
          title: 'Chapter or Section', placeHolder: 'Choose a heading in the work',
        });
        if (!scope) return;
        title = scope.label;
      }
    }
    const root = await projectRoot({ document: doc });
    if (doc.isClosed || doc.version !== version) throw Error('The source changed while choosing the section.');
    const input = await captureInput(doc, scope), plan = passagePlan(input);
    const notes = (await openMarkdownNotes(vscode, checkFile)).filter(note => note !== doc)
      .map(note => ({ label: noteIdentity(note).label || path.basename(note.uri.path), description: note.uri.fsPath,
        note, version: note.version }));
    let target;
    if (notes.length) {
      target = await vscode.window.showQuickPick([{ label: 'New Markdown overview' }, ...notes], {
        title: 'Place the Reading Overview', placeHolder: 'Start an overview or add to an open Markdown note',
      });
      if (!target) return;
    }
    if (target?.note?.uri.scheme === 'file') {
      await checkFile(target.note.uri);
      if (await projectRoot({ document: target.note }) !== root) {
        throw Error('Choose a note in the same MRW project so its retained links resolve.');
      }
    }
    const validate = () => {
      if (!input.visible()) throw Error('The source changed. Outline its current revision again.');
      if (target?.note && (target.note.isClosed || target.note.version !== target.version)) {
        throw Error('The note changed. Choose its current version.');
      }
    };
    validate();
    const result = await bridge({ method: 'outline_capture_ranges', store: readingStore(vscode, context, root, 'outlines'),
      project_root: root, path: input.path, source_revision: input.source_revision, selection: input.selection,
      title, passages: plan.passages });
    validate();
    const body = workMarkdown(title, input, plan, result.references, !!target?.note);
    if (!target?.note) {
      const note = await vscode.workspace.openTextDocument({ content: body, language: 'markdown' });
      return vscode.window.showTextDocument(note, { preview: false });
    }
    const destination = await vscode.window.showTextDocument(target.note, { preview: false });
    validate();
    if (!await destination.edit(edit => edit.insert(target.note.positionAt(target.note.getText().length), '\n' + body))) {
      throw Error('VS Code declined the insertion. The retained passages remain available.');
    }
    return destination;
  });
}

module.exports = { registerReadingOverview, captureInput, sectionRanges, passageName, passagePlan, workMarkdown, readingStore, selectedRange, languageOf };
