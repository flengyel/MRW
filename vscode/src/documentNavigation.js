'use strict';

const path = require('node:path');
const { digest } = require('./navigation');
const { qualifiedIdentifier, canonicalCitation } = require('./sourceIdentifiers');
const { parseReadingMarkdown, wikiTarget } = require('./readingMarkdown');
const { resolveNoteLink, backlinks, within, markdown, isRelativeMarkdownFile } = require('./documentLinks');
const { isNotebookResultLink } = require('./notebookResults');

function createDocumentNavigation({
  vscode,
  scope,
  display,
  repairSupersededDisplay,
  onNavigated,
  sourcePlugins,
  followNotebookResult,
  followFromAtlas,
}) {
  async function resolve(doc, node) {
    await scope.check(doc.uri);
    if (node.syntax === 'markdown' && (/^[a-z][a-z0-9+.-]*:/i.test(node.target) || /^[/\\]/u.test(node.target))) {
      throw new Error('MRW follows relative local file links here. Open other targets explicitly through the host.');
    }
    if (node.syntax === 'zettel') {
      const wiki = wikiTarget(node.target);
      if (wiki.lookupId) return resolveNoteLink(await scope.index(false, wiki.lookupId), doc.uri.fsPath, node.target, node.syntax);
      const root = await scope.folderRoot();
      let file = wiki.file
        ? path.resolve(wiki.file.startsWith('./') || wiki.file.startsWith('../') ? path.dirname(doc.uri.fsPath) : root, wiki.file)
        : doc.uri.fsPath;
      if (wiki.file && !markdown(file)) file += '.md';
      const uri = vscode.Uri.file(file);
      await scope.check(uri);
      if (!within(root, await scope.canonical(uri))) throw Error('This WikiLink leaves the selected notes folder.');
      const target = await vscode.workspace.openTextDocument(uri);
      return resolveNoteLink(
        {
          root,
          files: new Map([[await scope.canonical(uri), { text: target.getText(), parsed: parseReadingMarkdown(target.getText()) }]]),
          ids: new Map(),
          complete: true,
        },
        doc.uri.fsPath,
        node.target,
        node.syntax
      );
    }
    // Relative-file navigation need not scan any directory. This temporary map
    // supplies heading text only; final scope is independently checked below.
    const source = await scope.canonical(doc.uri);
    const files = new Map();
    const marker = node.target.indexOf('#');
    let destination;
    try {
      destination = path.resolve(
        path.dirname(source),
        decodeURIComponent(marker < 0 ? node.target : node.target.slice(0, marker)) || path.basename(source)
      );
    } catch (_) {
      throw new Error('This link has invalid percent encoding.');
    }
    const targetUri = vscode.Uri.file(destination);
    await scope.check(targetUri);
    if (markdown(destination)) {
      const target = await vscode.workspace.openTextDocument(targetUri);
      files.set(await scope.canonical(targetUri), { text: target.getText(), parsed: parseReadingMarkdown(target.getText()) });
    }
    return resolveNoteLink({ root: path.parse(source).root, files, ids: new Map(), complete: true }, source, node.target, node.syntax);
  }

  async function resolveAtlasNote(from, target) {
    if (from.scheme !== 'file' || !markdown(from.fsPath) || !isRelativeMarkdownFile(target)) {
      throw new Error('Choose a relative Markdown link from a saved note.');
    }
    const root = await scope.folderRoot();
    let document;
    let version;
    const result = await resolveNoteLink({ root, files: new Map() }, from.fsPath, target, 'markdown', {
      async readNote(file) {
        document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        version = document.version;
        return { parsed: parseReadingMarkdown(document.getText()) };
      },
    });
    if (!result.ok) throw new Error(result.error);
    if (result.type !== 'markdown' || result.path === (await scope.canonical(from))) {
      throw new Error('Choose a link to another Markdown note in the selected notes folder.');
    }
    if (!document) {
      document = await vscode.workspace.openTextDocument(vscode.Uri.file(result.path));
      version = document.version;
    }
    const check = async () => {
      if ((await scope.folderRoot()) !== root || (await scope.canonical(document.uri)) !== result.path) {
        throw new Error('The linked note or selected notes folder moved. Follow the citation again.');
      }
    };
    await check();
    if (document.isClosed || document.version !== version) {
      throw new Error('The linked document changed while opening. Follow the citation again.');
    }
    return { document, version, heading: result.heading, path: result.path, check };
  }

  async function follow(doc, node) {
    const parsed = parseReadingMarkdown(doc.getText());
    const current = parsed.all.find(
      n =>
        n.kind === 'document_link' &&
        n.id === node.id &&
        n.start === node.start &&
        n.end === node.end &&
        n.target === node.target &&
        n.syntax === node.syntax
    );
    if (!current || (node.revision && node.revision !== parsed.revision)) {
      throw new Error('The document link changed. Follow its current occurrence again.');
    }
    const attempt = scope.supersede();
    const candidate = { location: scope.snapshot(doc, node.start, node.end) };
    scope.candidates.add(candidate);
    try {
      if (isNotebookResultLink(current.target, vscode.env.uriScheme || 'vscode') && current.syntax === 'markdown') {
        await scope.check(doc.uri);
        scope.validateOrigin(doc, candidate);
        if (!followNotebookResult) throw Error('Retained notebook results are unavailable in this reader.');
        const opened = await followNotebookResult(vscode.Uri.parse(current.target));
        if (!scope.isCurrent(attempt)) return repairSupersededDisplay();
        scope.validateOrigin(doc, candidate);
        if (!opened) throw Error('The retained notebook result could not be opened.');
        // Keep the ordinary note as Reopen's document; the notebook owner
        // retains the result identity. No kernel, file grant or new record.
        scope.state.origin = candidate.location;
        scope.state.last = doc.uri.toString();
        scope.state.lastLocation = structuredClone(scope.state.origin);
        await scope.persist();
        await onNavigated();
        return true;
      }
      if (current.qualified_id) {
        await scope.check(doc.uri);
        await sourcePlugins?.load();
        const opened = await vscode.env.openExternal(vscode.Uri.parse(canonicalCitation(current.target || current.qualified_id)));
        if (!scope.isCurrent(attempt)) return;
        scope.validateOrigin(doc, candidate);
        if (opened) {
          scope.state.origin = candidate.location;
          await scope.persist();
          await onNavigated();
          return true;
        }
        throw new Error('The canonical published citation could not be opened.');
      }
      const resolved = await resolve(doc, node);
      if (!scope.isCurrent(attempt)) return;
      if (!resolved.ok) throw new Error(resolved.error);
      scope.validateOrigin(doc, candidate);
      const uri = vscode.Uri.file(resolved.path);
      const location = resolved.heading && {
        revision: resolved.note.parsed.revision,
        start: resolved.heading.start,
        end: resolved.heading.end,
      };
      if (!(await display(uri, location, attempt, () => scope.validateOrigin(doc, candidate)))) return;
      scope.state.origin = candidate.location;
      scope.state.last = uri.toString();
      await scope.persist();
      await onNavigated();
      return true;
    } finally {
      scope.candidates.delete(candidate);
    }
  }

  async function followAtCursor() {
    const editor = vscode.window.activeTextEditor;
    const doc = editor?.document;
    if (doc?.uri.scheme === 'mrw-atlas-source' && followFromAtlas) return followFromAtlas(editor);
    if (!doc || !markdown(doc.uri.fsPath || '') || doc.uri.scheme !== 'file') {
      throw new Error('Place the cursor on a link in a saved Markdown document.');
    }
    const at = doc.offsetAt(editor.selection.active || editor.selection.start);
    const node = parseReadingMarkdown(doc.getText()).all.find(n => n.kind === 'document_link' && n.start <= at && at <= n.end);
    if (!node) throw new Error('Place the cursor on a Markdown file link or [[ID]] link.');
    return follow(doc, node);
  }

  async function showBacklinks(identifier) {
    // Editor-title menus pass the clicked tab's URI, which can differ from
    // the active editor after focus changes. Preserve that explicit target.
    const targetUri = identifier?.scheme === 'file' ? identifier : undefined;
    const qualified = targetUri ? undefined : qualifiedIdentifier(identifier);
    if (identifier !== undefined && !targetUri && !qualified) {
      throw new Error('Choose a complete source-qualified identifier.');
    }
    const attempt = scope.supersede();
    const invocationEditor = vscode.window.activeTextEditor;
    // A rendered Markdown custom editor has no activeTextEditor. Use its URI,
    // not an unrelated text editor left visible in another group.
    const previewUri = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri;
    const active = targetUri || previewUri || invocationEditor?.document?.uri;
    const uri = active?.scheme === 'file' ? active : scope.state.last && vscode.Uri.parse(scope.state.last);
    if (!uri && !qualified) throw new Error('Open a document before inspecting backlinks.');
    const invocationDoc =
      active?.scheme === 'file' &&
      markdown(active.fsPath) &&
      invocationEditor?.document.uri.toString() === active.toString()
        ? invocationEditor.document
        : undefined;
    const pending = {
      location: invocationDoc
        ? scope.snapshot(invocationDoc, invocationDoc.offsetAt(invocationEditor.selection.start), invocationDoc.offsetAt(invocationEditor.selection.end))
        : { uri: uri?.toString(), fileOnly: true },
    };
    scope.candidates.add(pending);
    try {
      if (!qualified) await scope.check(uri);
      const result = await backlinks(await scope.index(!!qualified), qualified || uri.fsPath);
      if (!scope.isCurrent(attempt)) return;
      const notice = !result.complete
        ? `Incomplete backlinks${result.cancelled ? ' (cancelled)' : ''}: ${result.errors[0]?.message || 'index limit or cancellation'}.`
        : '';
      if (!result.occurrences.length) {
        await vscode.window.showInformationMessage(notice || 'No backlinks in the selected notes folder.');
        return;
      }
      const folder = scope.getFolder();
      const choices = result.occurrences.map(hit => ({
        label: `${path.relative(folder.canonical, hit.sourcePath)}:${hit.node.line + 1}`,
        description: hit.node.label,
        hit,
      }));
      const choice = await vscode.window.showQuickPick(choices, {
        title: notice || 'Backlinks',
        placeHolder: 'Open the exact source occurrence',
      });
      if (!choice?.hit || !scope.isCurrent(attempt)) return;
      const validate = qualified ? undefined : () => scope.validateOrigin(invocationDoc, pending);
      validate?.();
      const hit = choice.hit;
      const sourceUri = vscode.Uri.file(hit.sourcePath);
      // The picker is a snapshot, not permission to read its old pathname.
      // Recheck redirects/scope before asking the host to load current contents.
      await scope.check(sourceUri);
      if (!scope.isCurrent(attempt)) return;
      validate?.();
      const source = await vscode.workspace.openTextDocument(sourceUri);
      if (!scope.isCurrent(attempt)) return;
      const node = parseReadingMarkdown(source.getText()).all.find(
        n => n.id === hit.node.id && n.start === hit.node.start && n.end === hit.node.end
      );
      if (!node || digest(source.getText()) !== hit.sourceRevision || source.getText().slice(node.start, node.end) !== hit.sourceText) {
        throw new Error('The backlink changed. Inspect backlinks again.');
      }
      if (await display(source.uri, scope.snapshot(source, node.start, node.end), attempt, validate)) {
        if (!qualified) scope.state.origin = pending.location;
        scope.state.last = source.uri.toString();
        await scope.persist();
        await onNavigated();
      }
    } finally {
      scope.candidates.delete(pending);
    }
  }

  return { resolve, resolveAtlasNote, follow, followAtCursor, showBacklinks };
}

module.exports = { createDocumentNavigation };
