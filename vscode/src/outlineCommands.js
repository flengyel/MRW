'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { sourceSnapshot, digest } = require('./navigation');
const { normalize, point, sameSpan, savedSourceChoice } = require('./outlineAtlasBridge');

function registerOutlineCommands({
  vscode,
  register,
  bridge,
  request,
  storage,
  display,
  openDocument,
  send,
  refresh,
  mutate,
  writeMutation,
  writable,
  checkPublication,
  blockedStores,
  locked,
  current,
  retainedViews,
  ordinaryEditor,
  choosePath,
  checkDocument,
  lifecycle,
}) {
  let recentPassage;

  async function markdown(editor = vscode.window.activeTextEditor) {
    const document = editor?.document;
    if (!document || document.languageId !== 'markdown' || !['file', 'untitled'].includes(document.uri.scheme)) {
      throw new Error('Focus an ordinary Markdown document in this workspace.');
    }
    if (!checkDocument && document.uri.scheme === 'file' && !vscode.workspace.getWorkspaceFolder(document.uri)) {
      throw new Error('The Markdown document must belong to the current workspace.');
    }
    if (document.uri.scheme === 'file' && checkDocument) await checkDocument(document.uri);
    const location = await storage(editor);
    if (!checkDocument && document.uri.scheme === 'file') {
      const relative = path.relative(location.root, await fs.realpath(document.uri.fsPath));
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('The Markdown document resolves outside this workspace.');
      }
    }
    return { editor, ...location };
  }

  register('mrw.insertOutlineReference', () =>
    locked(async () => {
      const { editor, store, root } = await markdown();
      const document = editor.document;
      const version = document.version;
      const selection = editor.selection;
      const listed = await bridge({ method: 'outline_list', store, project_root: root });
      if (!listed.outlines.length) throw new Error('No saved sources exist for this project.');
      const choices = listed.outlines.map(o => ({
        label: o.title || path.basename(o.path),
        description: o.locator || o.path,
        detail: o.upstream_revision || o.revision.slice(0, 12),
        id: o.id,
      }));
      const recentSource =
        recentPassage?.store === store && recentPassage.root === root
          ? choices.find(o => o.id === recentPassage.id)
          : undefined;
      if (recentSource) {
        choices.unshift({
          label: recentPassage.title,
          description: 'Recently retained passage',
          detail: recentSource.label,
          recent: true,
        });
      }
      const outline = await vscode.window.showQuickPick(choices, {
        placeHolder: recentSource ? 'Choose a saved source or the recently retained passage' : 'Choose a saved source',
      });
      if (!outline) return;
      const id = outline.recent ? recentPassage.id : outline.id;
      const loaded = await bridge({ method: 'outline_load', store, project_root: root, id });
      let region;
      if (outline.recent) {
        const saved = loaded.outline.regions.find(r => r.id === recentPassage.region);
        if (!sameSpan(saved?.span, recentPassage.span)) {
          recentPassage = undefined;
          throw new Error('The recently retained passage changed. Choose a passage from its saved source.');
        }
        region = saved.id;
      } else {
        const target = await vscode.window.showQuickPick(
          [
            { label: 'Whole saved source', region: null },
            ...loaded.outline.regions.map(r => ({
              label: r.title,
              description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`,
              region: r.id,
            })),
          ],
          { placeHolder: 'Choose the whole source or an exact saved passage' }
        );
        if (!target) return;
        region = target.region;
      }
      const result = await bridge({
        method: 'outline_reference',
        store,
        project_root: root,
        id,
        revision: loaded.revision,
        region,
      });
      if (
        document.isClosed ||
        vscode.window.activeTextEditor !== editor ||
        document.version !== version ||
        !editor.selection.isEqual(selection)
      ) {
        throw new Error('Markdown or cursor changed during selection; no reference was inserted.');
      }
      const link = `[${result.label}](${result.reference})`;
      if (!(await editor.edit(edit => edit.insert(selection.active, link), { undoStopBefore: true, undoStopAfter: true }))) {
        throw new Error('VS Code could not insert the source or passage link.');
      }
      return { ...result, markdown: link };
    })
  );

  async function followReference(reference, originEditor, presentation = {}) {
    return locked(async () => {
      const { editor, store, root } = await markdown(originEditor);
      const document = editor.document;
      const version = document.version;
      const selection = editor.selection;
      const result = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
      if (
        document.isClosed ||
        vscode.window.activeTextEditor !== editor ||
        document.version !== version ||
        !editor.selection.isEqual(selection)
      ) {
        throw new Error('Markdown or cursor changed during navigation; follow the reference again.');
      }
      const c = await display(result, store, root, result.reference, presentation);
      const region = result.outline.regions.find(r => r.id === result.reference.region);
      const part = result.outline.published?.parts?.[region?.id];
      const renderedExact =
        presentation.reading &&
        result.reference.status === 'unchanged' &&
        part &&
        !region.collapsed &&
        sameSpan(part.span, region.span);
      // Changed/removed associations still open their original pinned text. A
      // current rendered region is used only after the existing resolver accepts it.
      if (result.document && !renderedExact) await openDocument(c, null, result.document);
      return result.reference;
    });
  }

  async function selection(c) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      throw new Error('Select a nonempty passage in the original or retained text.');
    }
    const document = editor.document;
    const version = document.version;
    const range = editor.selection;
    const retained = retainedViews.get(document.uri.toString());
    if (retained) {
      if (
        retained.id !== c.result.outline.id ||
        retained.revision !== c.result.outline.source.revision ||
        document.isDirty ||
        digest(normalize(document.getText())) !== retained.textRevision
      ) {
        throw new Error('This view no longer supplies this source’s exact retained text. Open its retained source again.');
      }
    } else {
      ordinaryEditor();
      if (document.isDirty) throw new Error('Save or undo source edits before selecting a retained quotation.');
      const source = await sourceSnapshot(document.uri.fsPath);
      if (
        source.path !== c.result.outline.source.path ||
        source.revision !== c.result.outline.source.revision ||
        normalize(source.text) !== normalize(document.getText())
      ) {
        throw new Error('Select from this source’s exact original or retained source. Changed source is not remapped.');
      }
    }
    if (document.version !== version || !editor.selection.isEqual(range)) {
      throw new Error('Source selection changed during capture.');
    }
    return { start: point(range.start), end: point(range.end) };
  }

  async function selectedRegion(c) {
    if (c.result.outline.regions.some(r => r.id === c.selected)) return c.selected;
    const region = await vscode.window.showQuickPick(
      c.result.outline.regions.map(r => ({ label: r.title, id: r.id })),
      { placeHolder: 'Choose the passage to annotate' }
    );
    if (!region) throw new Error('Select a passage first.');
    c.selected = region.id;
    return region.id;
  }

  async function addPassage(c, selected, announce) {
    const change = { kind: 'add_region', ...selected };
    const result = c.panel ? await mutate(c, change) : await writeMutation(c, change);
    const region = result.outline.regions.at(-1);
    c.selected = region.id;
    if (c.panel) await send(c, result);
    if (announce) {
      recentPassage = {
        store: c.store,
        root: c.root,
        id: result.outline.id,
        region: region.id,
        title: region.title,
        span: region.span,
      };
      const filename = path.basename(result.outline.source.path);
      vscode.window.setStatusBarMessage(`MRW: Retained “${region.title}” from ${filename}.`, 6000);
    }
    return result;
  }

  async function retainOriginal(invocation, citation) {
    const { editor, document, version, range } = invocation;
    if (document.isClosed || document.version !== version) {
      throw new Error('The selected source changed before retention.');
    }
    if (document.isDirty) throw new Error('Save the source before creating an exact saved source.');
    const source = await sourceSnapshot(document.uri.fsPath);
    if (document.version !== version || document.isDirty || normalize(source.text) !== normalize(document.getText())) {
      throw new Error('Source changed during capture; save/reload and select it again.');
    }
    const { store, root } = await storage(editor, citation?.root);
    writable({ store });
    if (
      citation &&
      (source.path !== citation.path ||
        editor !== ordinaryEditor() ||
        document.version !== version ||
        !editor.selection.isEqual(range) ||
        range.isEmpty)
    ) {
      throw new Error('The linked note or selected passage changed. Select the statement again.');
    }
    let result;
    try {
      result = await bridge({
        method: 'outline_create',
        store,
        project_root: root,
        path: source.path,
        source_revision: source.revision,
      });
    } catch (error) {
      if (error.code !== 'ACTION_REJECTED') blockedStores.add(store);
      throw error;
    }
    checkPublication(store, result);
    return { result, store, root };
  }

  async function createFromSelection(invocation, announce = false) {
    const { range } = invocation;
    const { result, store, root } = await retainOriginal(invocation);
    const c = await display(result, store, root);
    if (!range.isEmpty) {
      await addPassage(c, { start: point(range.start), end: point(range.end) }, announce);
    } else if (announce) {
      vscode.window.setStatusBarMessage(`MRW: Retained ${path.basename(result.outline.source.path)} as a source.`, 6000);
    }
    return c.result;
  }

  register('mrw.createOutline', () =>
    locked(async () => {
      const editor = ordinaryEditor();
      return createFromSelection(
        { editor, document: editor.document, version: editor.document.version, range: editor.selection },
        true
      );
    })
  );

  register('mrw.refreshSourceOutline', () => locked(() => refresh(current())));

  register('mrw.openOutline', () =>
    locked(async () => {
      const { store, root } = await storage(vscode.window.activeTextEditor);
      const result = await bridge({ method: 'outline_list', store, project_root: root });
      const picked = await vscode.window.showQuickPick(
        [
          ...result.outlines.map(savedSourceChoice),
          { label: 'Restore saved source…', description: 'Open Saved Source Trash', restore: true },
        ],
        {
          title: 'Saved sources — ' + path.basename(root),
          placeHolder: 'Find a title, author or passage tag (for example, Stacks or 08ZH)',
          matchOnDescription: true,
          matchOnDetail: true,
        }
      );
      if (!picked) return;
      if (picked.restore) return lifecycle.pickRestore({ store, root });
      const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: picked.id });
      return (await display(loaded, store, root)).result;
    })
  );

  register('mrw.addOutlineRegion', () =>
    locked(async () => {
      const c = current();
      const selected = await selection(c);
      const result = await addPassage(c, selected, true);
      c.panel.reveal(c.panel.viewColumn);
      return result;
    })
  );

  register('mrw.setOutlineStatement', () =>
    locked(async () => {
      const c = current();
      const selected = await selection(c);
      const region = await selectedRegion(c);
      const kind = await vscode.window.showQuickPick(
        [
          { label: 'Source statement (reader-selected)', kind: 'source_statement' },
          { label: 'Declaration statement (reader-labeled source)', kind: 'declaration_statement' },
        ],
        { placeHolder: 'Label this exact selected statement' }
      );
      if (kind) {
        await mutate(c, { kind: 'statement', region, statement_kind: kind.kind, ...selected });
        c.panel.reveal(c.panel.viewColumn);
      }
    })
  );

  register('mrw.replaceOutlineRegion', () =>
    locked(async () => {
      const c = current();
      const selected = await selection(c);
      const region = await selectedRegion(c);
      await mutate(c, { kind: 'replace_region', region, ...selected });
      c.panel.reveal(c.panel.viewColumn);
    })
  );

  register('mrw.addOutlineContext', () =>
    locked(async () => {
      const c = current();
      const selected = await selection(c);
      const choice = await vscode.window.showQuickPick(
        ['hypothesis', 'definition', 'local_assumption', 'cited_result', 'source_reference'].map(kind => ({
          label: kind.replace(/_/g, ' '),
          kind,
        })),
        { placeHolder: 'Keep this source quotation available with collapsed details' }
      );
      if (choice) {
        await mutate(c, { kind: 'context', context_kind: choice.kind, label: choice.label, ...selected });
        c.panel.reveal(c.panel.viewColumn);
      }
    })
  );

  register('mrw.replaceOutlineContext', () =>
    locked(async () => {
      const c = current();
      const editor = vscode.window.activeTextEditor;
      const version = editor?.document.version;
      const range = editor?.selection;
      const selected = await selection(c);
      if (!c.result.outline.contexts.length) throw new Error('This source has no shared context to replace.');
      const choice = await vscode.window.showQuickPick(
        c.result.outline.contexts.map(item => ({
          label: item.label,
          description: item.kind.replace(/_/g, ' '),
          id: item.id,
        })),
        { placeHolder: 'Replace the range of this shared context with the source selection' }
      );
      if (!choice) return;
      if (
        vscode.window.activeTextEditor !== editor ||
        editor.document.version !== version ||
        !editor.selection.isEqual(range)
      ) {
        throw new Error('Source selection changed during capture; select it again.');
      }
      await selection(c); // Recheck exact source identity after the chooser.
      await mutate(c, { kind: 'replace_context', context: choice.id, ...selected });
      c.panel.reveal(c.panel.viewColumn);
    })
  );

  register('mrw.attachOutlineEvidence', () =>
    locked(async () => {
      const c = current();
      writable(c);
      const file = await choosePath('Attach existing UTF-8 evidence or supporting artifact (no tool invocation)');
      if (!file) return;
      const inspected = await bridge({ method: 'outline_inspect_artifact', path: file });
      const kinds = [
        { label: 'Supporting artifact (not rechecked)', kind: 'supporting_artifact' },
        { label: 'Supplied declaration statement (not a tactic goal)', kind: 'declaration_statement' },
      ];
      if (inspected.entries.length) {
        kinds.unshift({ label: 'Recorded tactic goal/context (manual association)', kind: 'goal_context' });
      }
      const choice = await vscode.window.showQuickPick(kinds, {
        placeHolder: 'Describe the supplied record; this creates no checking evidence',
      });
      if (!choice) return;
      let selected;
      if (choice.kind === 'goal_context') {
        selected = await vscode.window.showQuickPick(
          inspected.entries.map(e => ({ label: e.label, index: e.index })),
          { placeHolder: 'Manually associate one recorded snapshot; context is availability, not necessary premises' }
        );
        if (!selected) return;
      }
      let result;
      try {
        result = await bridge(
          request(c, 'outline_attach', {
            path: inspected.path,
            artifact_revision: inspected.revision,
            kind: choice.kind,
            label: selected?.label || path.basename(file),
            region: c.selected || null,
            selector: selected?.index ?? null,
          })
        );
      } catch (error) {
        if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store);
        throw error;
      }
      await send(c, result);
      c.panel.reveal(c.panel.viewColumn);
    })
  );

  return { markdown, followReference, addPassage, retainOriginal, createFromSelection };
}

module.exports = { registerOutlineCommands };
