'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { makeExternal, parseExternal, workspaceRoute, obsidianTarget } = require('./companionLinks');
const { sendOrgCapture } = require('./orgCapture');

function createOutlineCompanions({
  vscode,
  context,
  register,
  bridge,
  request,
  storage,
  display,
  openDocument,
  send,
  writable,
  blockedStores,
  locked,
  current,
  askRetained,
  continuation,
  handleDocumentUri,
  relocateRoute,
}) {
  async function readerTarget(c, value) {
    if (value.note) {
      const note = c.notes?.links.find(n => n.id === value.note);
      if (!note) throw new Error('Note association missing. Refresh the reader.');
      return { reference: note.reference, label: note.label };
    }
    if (value.pinned) {
      if (!c.reference?.uri) throw new Error('No originally linked passage is open.');
      return { reference: c.reference.uri, label: c.reference.label };
    }
    return bridge(request(c, 'outline_reference', { region: value.region ?? null }));
  }

  async function askPassage(c, value = {}) {
    let region = value.region;
    if (!value.pinned && region === undefined) {
      if (!c.result.outline.regions.length) throw new Error('Add a retained source passage before asking the AI.');
      const choice = await vscode.window.showQuickPick(
        c.result.outline.regions.map(r => ({
          label: r.title,
          description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`,
          region: r.id,
        })),
        { placeHolder: 'Choose the exact retained passage to ask about' }
      );
      if (!choice) return;
      region = choice.region;
    }
    if (!value.pinned && !region) throw new Error('Add or select a retained source passage first.');
    const target = await readerTarget(c, { region, pinned: value.pinned === true });
    const result = await bridge({
      method: 'outline_assistance_context',
      store: c.store,
      project_root: c.root,
      reference: target.reference,
    });
    if (value.companion) {
      await vscode.env.clipboard.writeText(
        result.context.text + '\n\nRetained source: ' + target.reference + '\nRevision: ' + result.context.source_revision
      );
      await vscode.window.showInformationMessage(
        'Exact passage and retained reference copied. Paste into Codex or your chosen companion. Nothing was sent.'
      );
    } else {
      await askRetained(result.context, c.root);
    }
  }

  register('mrw.askReader', () => locked(() => askPassage(current())));

  async function chooseTarget(
    passagesOnly = false,
    location,
    { showReader = true, passagePrompt = 'Choose the passage for the imported annotation' } = {}
  ) {
    const { root, store } = location || (await storage());
    const listed = await bridge({ method: 'outline_list', store, project_root: root });
    if (!listed.outlines.length) throw new Error('No saved sources exist for this project.');
    const outline = await vscode.window.showQuickPick(
      listed.outlines.map(o => ({
        label: o.title || path.basename(o.path),
        description: o.locator || o.path,
        detail: o.upstream_revision || undefined,
        id: o.id,
      })),
      { placeHolder: 'Choose a saved source' }
    );
    if (!outline) return;
    const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: outline.id });
    if (passagesOnly && !loaded.outline.regions.length) {
      throw new Error('This source has no passages. Add a passage before importing an annotation.');
    }
    const choice = await vscode.window.showQuickPick(
      [
        ...(passagesOnly ? [] : [{ label: 'Whole saved source', region: null }]),
        ...loaded.outline.regions.map(r => ({
          label: r.title,
          description: `Lines ${r.span.start_line}:${r.span.start_col}–${r.span.end_line}:${r.span.end_col}`,
          region: r.id,
        })),
      ],
      { placeHolder: passagesOnly ? passagePrompt : 'Choose a saved source or exact retained passage' }
    );
    if (!choice) return;
    const target = await bridge({
      method: 'outline_reference',
      store,
      project_root: root,
      id: outline.id,
      revision: loaded.revision,
      region: choice.region,
    });
    if (!showReader) return { c: { store, root }, target, region: choice.region };
    const c = await display(loaded, store, root);
    if (passagesOnly) c.selected = choice.region;
    return { c, target, region: choice.region };
  }

  async function captureInEmacs(c, target) {
    const { context: ctx } = await bridge({
      method: 'outline_assistance_context',
      store: c.store,
      project_root: c.root,
      reference: target.reference,
    });
    const link = makeExternal(
      { workspace: workspaceRoute(vscode, c.root), project: c.root, reference: target.reference },
      vscode.env.uriScheme
    );
    // Remove Markdown escapes from the label. Keep percent escapes for Org's
    // template expansion when an Org-roam header includes the source title.
    const title = target.label.replace(/\\([^%])/gu, '$1');
    await sendOrgCapture(vscode, { link, title, text: ctx.text });
  }

  register('mrw.capturePassageInEmacs', () =>
    locked(async () => {
      const picked = await chooseTarget(true, undefined, {
        showReader: false,
        passagePrompt: 'Choose the retained passage to capture in Emacs',
      });
      if (picked) await captureInEmacs(picked.c, picked.target);
    })
  );

  async function companionAction(action, c, target) {
    if (action === 'copy_link') {
      const uri = makeExternal(
        { workspace: workspaceRoute(vscode, c.root), project: c.root, reference: target.reference },
        vscode.env.uriScheme
      );
      const markdown = `[${target.label}](${uri})`;
      await vscode.env.clipboard.writeText(markdown);
      vscode.window.setStatusBarMessage('MRW link copied. Paste it into the Obsidian note.', 6000);
      return markdown;
    }
    if (c.noteError) {
      throw new Error(`Obsidian associations unavailable: ${c.noteError}. Refresh the reader; retained material remains accessible.`);
    }
    const previousNotes = c.notes;
    const selectedNotes = await bridge({
      method: 'outline_notes',
      store: c.store,
      project_root: c.root,
      id: c.result.outline.id,
      reference: target.reference,
    });
    if (selectedNotes.revision !== previousNotes.revision) {
      throw new Error('Obsidian associations changed. Refresh the reader before choosing a linked note.');
    }
    const links = selectedNotes.selected_links;
    let existing;
    if (action === 'open_note' || action === 'manage_notes') {
      if (!links.length) {
        throw new Error('No Obsidian note is linked to this exact target. Choose Link an Obsidian note… in the reader.');
      }
      existing =
        links.length === 1
          ? links[0]
          : await vscode.window.showQuickPick(
              links.map(n => ({ ...n, description: n.url })),
              { placeHolder: 'Choose a linked Obsidian note' }
            );
      if (!existing) return;
      if (action === 'open_note') {
        // Revalidate stored URL through the core immediately before dispatch.
        const fresh = await bridge({
          method: 'outline_notes',
          store: c.store,
          project_root: c.root,
          id: c.result.outline.id,
        });
        const selected = fresh.links.find(
          n => n.id === existing.id && n.reference === existing.reference && n.url === existing.url
        );
        if (!selected) throw new Error('Note association changed or is missing. Refresh the reader and choose it again.');
        const continued = fresh.continuations?.find(n => n.association === selected.id);
        if (continued) return continuation.open(continued);
        if (!(await vscode.env.openExternal(obsidianTarget(vscode, selected.url)))) {
          throw new Error('Obsidian could not open the URL. Start Windows Obsidian, then try Open linked note in Obsidian again.');
        }
        vscode.window.setStatusBarMessage(
          'Sent to Obsidian. If it reports a missing note/vault, replace this association using that note’s current Obsidian URL.',
          12000
        );
        return;
      }
    }
    const continued = c.notes?.continuations?.find(n => n.association === existing?.id);
    const present =
      continued &&
      [...c.result.outline.annotations, ...c.result.outline.regions.flatMap(r => r.annotations)].some(
        n => n.id === continued.annotation
      );
    if (present) return continuation.manage(c, { annotation: continued.annotation, association: continued.association });
    writable(c);
    let choice = 'Replace linked note';
    if (existing) {
      choice = await vscode.window.showQuickPick(['Replace linked note', 'Remove note link'], {
        placeHolder: existing.label,
      });
    }
    if (!choice) return;
    let url = null;
    let label = null;
    if (choice !== 'Remove note link') {
      url = await vscode.window.showInputBox({
        prompt:
          'In Obsidian, open the note to link and run “Copy Obsidian URL for current file”. Paste that URL here to link this MRW target.',
        value: existing?.url || '',
        ignoreFocusOut: true,
      });
      if (url === undefined) return;
      label = await vscode.window.showInputBox({
        prompt: 'Short title or ID of that Obsidian note (navigation label)',
        value: existing?.label || '',
        ignoreFocusOut: true,
      });
      if (label === undefined) return;
    }
    let result;
    try {
      result = await bridge({
        method: 'outline_update_note',
        store: c.store,
        project_root: c.root,
        id: c.result.outline.id,
        revision: previousNotes.revision,
        change: { id: existing?.id || null, reference: existing?.reference || target.reference, url, label },
      });
    } catch (error) {
      if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store);
      throw error;
    }
    if (result.blocked) {
      blockedStores.add(c.store);
      throw new Error(`Obsidian association publication failed: ${result.write_error}. Reload before further private writes.`);
    }
    await send(c, c.result);
  }

  for (const [command, action] of [
    ['mrw.copyOutlineLink', 'copy_link'],
    ['mrw.associateObsidianNote', 'associate_note'],
    ['mrw.openObsidianNote', 'open_note'],
    ['mrw.manageObsidianNotes', 'manage_notes'],
  ]) {
    register(command, () =>
      locked(async () => {
        const picked = await chooseTarget();
        if (picked) return companionAction(action, picked.c, picked.target);
      })
    );
  }

  async function openExternalLink(value) {
    const target = await relocateRoute(parseExternal(value, vscode.env.uriScheme));
    await bridge({ method: 'outline_parse_reference', reference: target.reference });
    let location;
    for (const folder of vscode.workspace.workspaceFolders || []) {
      if (folder.uri.scheme === 'file' && (await fs.realpath(folder.uri.fsPath)) === target.project) {
        location = await storage({ document: { uri: folder.uri } });
        break;
      }
    }
    if (!location || workspaceRoute(vscode, location.root) !== target.workspace) {
      // Only an explicitly adopted, verified store can translate old routing
      // to this computer. Matching folder names alone never establishes identity.
      location = undefined;
      for (const folder of vscode.workspace.workspaceFolders || []) {
        if (folder.uri.scheme !== 'file') continue;
        const local = await storage({ document: { uri: folder.uri } });
        const match = await bridge({
          method: 'artifact_match_reference',
          reference: target.reference,
          project: target.project,
          local_root: local.root,
        });
        if (match.matches) {
          location = local;
          break;
        }
      }
      if (!location) return { recovery: target.workspace, link: value };
    }
    const result = await bridge({
      method: 'outline_follow_reference',
      store: location.store,
      project_root: location.root,
      reference: target.reference,
    });
    const c = await display(result, location.store, location.root, result.reference);
    if (result.document) await openDocument(c, null, result.document);
    return result.reference;
  }

  async function followExternalLink(value) {
    const result = await locked(() => openExternalLink(value));
    if (result?.recovery) {
      const choice = await vscode.window.showWarningMessage(
        `This MRW link belongs to ${result.recovery}. This window has not resolved its private target. ` +
          'Choose Copy Link and Open Workspace, then run MRW: Open Link from Clipboard. Hidden warnings remain in Notifications.',
        'Copy Link and Open Workspace'
      );
      if (choice === 'Copy Link and Open Workspace') {
        await vscode.env.clipboard.writeText(result.link);
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.parse(result.recovery));
      }
      return;
    }
    return result;
  }

  register('mrw.openLinkFromClipboard', async () => {
    const value = (await vscode.env.clipboard.readText()).trim();
    const match = /^\[(?:\\.|[^\\\]])*\]\(([^\s)]+)\)$/u.exec(value);
    const link = match ? match[1] : value;
    if (await handleDocumentUri?.(vscode.Uri.parse(link))) return;
    return followExternalLink(link);
  });

  context.subscriptions.push(
    vscode.window.registerUriHandler({
      handleUri: async uri => {
        try {
          if (!vscode.workspace.isTrusted) {
            throw new Error('Open and trust the intended workspace before following the MRW link.');
          }
          if (await handleDocumentUri?.(uri)) return;
          // VS Code's default serializer escapes the whole query, including its
          // '=' and '&' delimiters. Our payload is already restricted to base64url;
          // preserve those delimiters when passing it to the strict URL parser.
          await followExternalLink(uri.toString(true));
        } catch (error) {
          void vscode.window.showErrorMessage(`MRW: ${error.message}`);
        }
      },
    })
  );

  return { readerTarget, askPassage, chooseTarget, captureInEmacs, companionAction };
}

module.exports = { createOutlineCompanions };
