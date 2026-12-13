'use strict';

const { sourceSnapshot } = require('./navigation');

function registerOutlineImports({
  vscode,
  register,
  bridge,
  sourcePlugins,
  request,
  storage,
  writable,
  blockedStores,
  display,
  locked,
  current,
  markdown,
  chooseTarget,
  mutate,
}) {
  async function importSource(shortcut, reparse) {
    const registry = await sourcePlugins.load();
    const available = registry.sources.filter(s => s.enabled && s.capabilities.savedImport);
    const selected = shortcut
      ? available.find(s => s.sourceId === shortcut.sourceId)
      : await vscode.window.showQuickPick(
          available.map(s => ({ label: s.name, description: s.sourceId + ' · ' + s.pluginId + ' ' + s.pluginVersion, ...s })),
          { placeHolder: 'Import from a registered source' }
        );
    if (!selected) {
      if (shortcut) throw new Error('Source plugin unavailable or disabled: ' + shortcut.sourceId);
      return;
    }
    const { store, root } = await storage();
    writable({ store });
    let prepared;
    if (reparse) {
      prepared = await bridge(request(reparse, 'outline_source_reparse'));
    } else {
      const input = await vscode.window.showInputBox({
        title: 'Import ' + selected.name,
        prompt: 'Enter a source-qualified identifier or the canonical HTTPS page URL.',
        value: shortcut?.value || '',
        placeHolder: shortcut?.example,
        ignoreFocusOut: true,
      });
      if (input === undefined) return;
      const download = () =>
        bridge({ method: 'outline_source_prepare', store, project_root: root, source_id: selected.sourceId, input }, { timeout: 120000 });
      prepared = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Obtaining ' + selected.name + ' source', cancellable: false },
        download
      );
    }
    const preview = prepared.preview;
    let section = preview.choices.find(c => c.id === preview.default);
    if (preview.capabilities.sectionSelection) {
      section = await vscode.window.showQuickPick(
        [...preview.choices]
          .sort((a, b) => (b.id === preview.default) - (a.id === preview.default))
          .map(c => ({ label: c.title, description: c.id === preview.default ? 'Selected by supplied heading or default' : '', ...c })),
        { placeHolder: 'Choose Whole page or a heading with its subsections' }
      );
      if (!section) return;
    }
    const destination = await bridge({ method: 'artifact_status' });
    const choice = section.title === 'Whole section' ? 'Import section' : 'Import source';
    const confirm = await vscode.window.showWarningMessage(
      'Import ' +
        preview.attribution.authors +
        ' — ' +
        preview.title +
        ' (' +
        preview.sourceId +
        ')?\n' +
        'Plugin: ' +
        preview.producer.pluginId +
        ' ' +
        preview.producer.pluginVersion +
        ' · API ' +
        preview.producer.apiVersion +
        '\n' +
        'Revision: ' +
        (preview.revision.label || 'Dated, hashed snapshot') +
        '\nSHA-256: ' +
        preview.sourceRevision +
        '\n' +
        'Scope: ' +
        section.title +
        '\nDestination: ' +
        destination.location +
        '\nProject: ' +
        root +
        '\nEarlier citations and annotations are preserved.',
      { modal: true },
      choice
    );
    if (confirm !== choice) return;
    let result;
    try {
      result = await bridge({
        method: 'outline_source_import',
        store,
        project_root: root,
        ticket: prepared.ticket,
        section: section.id,
      });
    } catch (error) {
      if (error.code !== 'ACTION_REJECTED') blockedStores.add(store);
      throw error;
    }
    if (result.blocked) {
      blockedStores.add(store);
      throw new Error('Source import publication failed: ' + result.write_error + '. Existing work and drafts are preserved.');
    }
    const controller = await display(result, store, root);
    void vscode.window.showInformationMessage(
      result.reused
        ? 'This source revision is already retained. Its annotations and links were kept.'
        : selected.name + ' source retained. Reading and annotation work offline.'
    );
    return controller.result;
  }

  register('mrw.importStacksSection', () => locked(() => importSource({ sourceId: 'stacks-project', value: 'stacks-project:08ZD' })));
  register('mrw.importKerodonSection', () => locked(() => importSource({ sourceId: 'kerodon', value: 'kerodon:0004' })));
  register('mrw.importNlabPage', () =>
    locked(() =>
      importSource({
        sourceId: 'nlab',
        example: 'https://ncatlab.org/nlab/show/adjoint+functor',
      })
    )
  );
  register('mrw.importClowder', () =>
    locked(() =>
      importSource({
        sourceId: 'clowder',
        example: 'https://clowderproject.com/tag/02HX.html',
      })
    )
  );
  register('mrw.importSource', () => locked(() => importSource()));
  register('mrw.reparseSource', () => locked(() => importSource({ sourceId: current().result.outline.published?.source_id }, current())));

  register('mrw.importObsidianNote', () =>
    locked(async () => {
      const choice = await vscode.window.showQuickPick(
        [
          { label: 'Retain a source copy', kind: 'source', description: 'Retain a copy for reading, passages and annotations' },
          { label: 'Add text to a passage annotation', kind: 'annotation', description: 'Choose a saved passage; up to 16 KiB of note text' },
          { label: 'Insert text into a Markdown document', kind: 'overview', description: 'Insert Markdown at the document cursor; save with Ctrl+S' },
        ],
        { placeHolder: 'Where should the imported Markdown text go?' }
      );
      if (!choice) return;
      let overview;
      if (choice.kind === 'overview') {
        let editor = vscode.window.activeTextEditor;
        if (
          !editor ||
          editor.document.languageId !== 'markdown' ||
          !['file', 'untitled'].includes(editor.document.uri.scheme) ||
          (editor.document.uri.scheme === 'file' && !vscode.workspace.getWorkspaceFolder(editor.document.uri))
        ) {
          const selected = await vscode.window.showOpenDialog({
            title: 'Choose a Markdown document for insertion',
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: { Markdown: ['md', 'markdown'] },
          });
          if (!selected?.length) return;
          if (selected[0].scheme !== 'file' || !/\.(md|markdown)$/i.test(selected[0].path)) {
            throw new Error('Choose a Markdown document in this workspace.');
          }
          await markdown({ document: { uri: selected[0], languageId: 'markdown' } });
          const doc = await vscode.workspace.openTextDocument(selected[0]);
          await markdown({ document: doc });
          editor = await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });
        }
        await markdown(editor);
        overview = { editor, document: editor.document, version: editor.document.version, selection: editor.selection };
      }
      const destination = choice.kind === 'overview' ? null : await storage(vscode.window.activeTextEditor);
      const selected = await vscode.window.showOpenDialog({
        title: 'Import Markdown text',
        openLabel: 'Import Text',
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        filters: { Markdown: ['md', 'markdown'] },
      });
      if (!selected?.length) return;
      const uri = selected[0];
      if (uri.scheme !== 'file' || !/\.(md|markdown)$/i.test(uri.path)) {
        throw new Error('Choose a .md or .markdown note on this workspace host.');
      }
      const savedNote = canonical => {
        if (
          (vscode.workspace.textDocuments || []).some(
            d => d.isDirty && d.uri.scheme === 'file' && [uri.fsPath, canonical].includes(d.uri.fsPath)
          )
        ) {
          throw new Error('Save the Markdown document’s editor changes before importing its text.');
        }
      };
      savedNote(uri.fsPath);
      const note = await sourceSnapshot(uri.fsPath);
      savedNote(note.path);
      if (!note.text.trim()) throw new Error('The selected note is empty.');
      const unchanged = async () => {
        savedNote(note.path);
        if ((await sourceSnapshot(uri.fsPath)).revision !== note.revision) {
          throw new Error('The note changed during import. Select it again.');
        }
        savedNote(note.path);
      };
      if (choice.kind === 'source') {
        writable(destination);
        let result;
        try {
          result = await bridge({
            method: 'outline_import_note',
            store: destination.store,
            project_root: destination.root,
            path: note.path,
            source_revision: note.revision,
          });
        } catch (error) {
          if (error.code !== 'ACTION_REJECTED') blockedStores.add(destination.store);
          throw error;
        }
        await display(result, destination.store, destination.root);
        vscode.window.setStatusBarMessage(
          result.reused ? 'MRW: Opened the saved copy of this note.' : 'MRW: Note imported as a saved source.',
          6000
        );
        return result;
      }
      if (choice.kind === 'annotation') {
        if (Buffer.byteLength(note.text, 'utf8') > 16384) {
          throw new Error('A reader annotation holds up to 16 KiB. Import this note as a saved source or into the document.');
        }
        const picked = await chooseTarget(true, destination);
        if (!picked) return;
        await unchanged();
        const saved = await mutate(picked.c, {
          kind: 'annotation',
          region: picked.region,
          id: null,
          purpose: 'explanation',
          text: note.text,
          origin: 'unknown',
          author: null,
        });
        picked.c.panel.reveal(picked.c.panel.viewColumn);
        await picked.c.panel.webview.postMessage({ type: 'publishedFocus', region: picked.region });
        return saved;
      }
      await unchanged();
      const { editor, document, version, selection } = overview;
      if (
        document.isClosed ||
        document.version !== version ||
        vscode.window.activeTextEditor !== editor ||
        !editor.selection.isEqual(selection)
      ) {
        throw new Error('The document or cursor changed during import. Run import again at the intended location.');
      }
      if (Buffer.byteLength(document.getText(), 'utf8') + Buffer.byteLength(note.text, 'utf8') > 4 * 1024 * 1024) {
        throw new Error('The combined Markdown document exceeds the 4 MiB navigation limit.');
      }
      const applied = await editor.edit(edit => edit.insert(selection.active, note.text), {
        undoStopBefore: true,
        undoStopAfter: true,
      });
      if (!applied) throw new Error('The editor declined the note insertion.');
      vscode.window.setStatusBarMessage('MRW: Note inserted into the document. Save with Ctrl+S.', 6000);
    })
  );
}

module.exports = { registerOutlineImports };
