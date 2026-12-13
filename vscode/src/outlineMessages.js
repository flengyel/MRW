'use strict';

const path = require('node:path');
const { digest } = require('./navigation');
const { retainedAtlasInput, retainedOffsets, retainedPoint, sameSpan } = require('./outlineAtlasBridge');

function createOutlineMessageHandler({
  vscode,
  context,
  bridge,
  request,
  writable,
  blockedStores,
  locked,
  send,
  refresh,
  mutate,
  openDocument,
  navigate,
  lifecycle,
  continuation,
  companions,
  compareWithLean,
  recorder,
  onMaterial,
  setActive,
}) {
  async function deleteAnnotation(c, value) {
    writable(c);
    const region = value.region === null ? null : c.result.outline.regions.find(r => r.id === value.region);
    if (value.region !== null && !region) throw new Error('Unknown passage.');
    const notes = region ? region.annotations : c.result.outline.annotations;
    const revision = c.result.revision;
    let note;
    if (value.annotation === undefined) {
      if (!notes.length) throw new Error('This passage has no saved reader notes to delete.');
      if (notes.length === 1) {
        note = notes[0];
      } else {
        const picked = await vscode.window.showQuickPick(
          notes.map(n => ({
            label: Array.from(n.text.replace(/\s+/gu, ' ').trim()).slice(0, 120).join(''),
            description: `${n.kind} · ${n.provenance.author || 'unknown author'}`,
            detail: `${n.provenance.origin} · ${n.provenance.at}`,
            id: n.id,
          })),
          {
            title: `Delete reader note — ${region?.title || 'Source notes'}`,
            placeHolder: 'Choose the note to delete',
            matchOnDescription: true,
          }
        );
        if (!picked) return;
        note = notes.find(n => n.id === picked.id);
      }
    } else {
      note = notes.find(n => n.id === value.annotation);
    }
    if (!note) throw new Error('Reader note changed; refresh the saved source.');
    if (c.result.revision !== revision) {
      throw new Error('The saved source changed while choosing a note; refresh and choose it again.');
    }
    const unsaved =
      value.unsaved || (Array.isArray(value.unsavedAnnotations) && value.unsavedAnnotations.includes(note.id));
    const excerpt = Array.from(note.text.replace(/\s+/gu, ' ').trim()).slice(0, 180).join('');
    const choice = await vscode.window.showWarningMessage(
      `Delete this reader note from ${region?.title || 'Source notes'}?\n${excerpt}` +
        (unsaved ? '\nUnsaved edits to this note will also be discarded.' : ''),
      { modal: true },
      'Delete note'
    );
    if (choice !== 'Delete note') return;
    if (c.result.revision !== revision) {
      throw new Error('The saved source changed while confirming deletion; refresh and choose the note again.');
    }
    return mutate(c, { kind: 'remove_annotation', region: value.region, id: note.id });
  }

  async function handleCompareLean(c, value) {
    const read = (method, extra) => bridge(request(c, method, extra));
    const outline = c.result.outline;
    const region = outline.regions.find(item => item.id === value.region);
    if (!region || /\.lean$/i.test(outline.source.path)) {
      throw new Error('Choose a printed statement or passage.');
    }
    const span = region.statement?.span || region.span;
    const { text, source_revision: revision } = await read('outline_document', { artifact: null });
    if (span.source_revision !== revision || digest(text) !== revision) {
      throw new Error('The statement does not match the retained source revision.');
    }
    const offset = retainedOffsets(text);
    const language =
      /\.tex$/i.test(outline.source.path) || outline.published?.format === 'tex'
        ? 'latex'
        : /\.(?:md|markdown)$/i.test(outline.source.path)
          ? 'markdown'
          : 'plaintext';
    const start = offset(span.start_line, span.start_col);
    const end = offset(span.end_line, span.end_col);
    const reference = sameSpan(span, region.span)
      ? (await read('outline_reference', { region: region.id })).reference
      : undefined;
    await compareWithLean({
      root: c.root,
      source: {
        title: outline.source.bibliography.title || path.basename(outline.source.path),
        label: region.title,
        uri: vscode.Uri.file(outline.source.path).toString(),
        revision,
        language,
        text,
        start,
        end,
        ...(reference ? { reference } : {}),
      },
    });
  }

  async function handleSourceLink(c, value) {
    const source = c.result.outline.published;
    if (!source?.links?.includes(value.url)) {
      throw new Error('This link is not in the retained source display.');
    }
    if (value.url.startsWith('#')) {
      const anchor = decodeURIComponent(value.url.slice(1));
      const contains = items =>
        items.some(
          t => (t.kind === 'anchor' && t.name === anchor) || contains(t.children || []) || (t.items || []).some(contains)
        );
      const part = Object.values(source.parts).find(p => p.anchor === anchor || contains(p.tokens));
      if (!part) {
        throw new Error('This anchor is outside the retained section. Open the original page to follow it.');
      }
      c.selected = part.region;
      await send(c, c.result);
      await c.panel.webview.postMessage({ type: 'publishedFocus', region: part.region, anchor });
    } else if (!(await vscode.env.openExternal(vscode.Uri.parse(value.url)))) {
      throw new Error('The source link could not be opened.');
    }
  }

  async function handleStacksCitation(c, value) {
    const source = c.result.outline.published;
    const allowed = new Set([
      source?.tag,
      source?.chapter_tag,
      source?.previous?.tag,
      source?.next?.tag,
      ...(source?.reference_tags || []),
    ]);
    const sourceId = source?.source_id;
    const sourceIdentifiers = require('./sourceIdentifiers');
    const qualified =
      sourceIdentifiers.qualifiedIdentifier(value.tag) ||
      (/^[A-Z0-9]{4}$/.test(value.tag) ? sourceId + ':' + value.tag : undefined);
    if (
      !qualified ||
      !qualified.startsWith(sourceId + ':') ||
      !allowed.has(decodeURIComponent(qualified.slice(sourceId.length + 1)))
    ) {
      throw new Error('This is not an identified citation in the retained section.');
    }
    const target =
      source.citations?.[qualified] ||
      (qualified === source.qualified_tag ? source.citation : sourceIdentifiers.canonicalCitation(qualified));
    if (!(await vscode.env.openExternal(vscode.Uri.parse(target)))) {
      throw new Error('The canonical source citation could not be opened.');
    }
  }

  async function message(c, value) {
    if (!value || typeof value.type !== 'string') return;
    if (value.type === 'storageStatus') {
      c.storageCheck?.(!!value.dirty);
      return;
    }
    if (value.type === 'ready') return send(c, c.result);
    if (value.type === 'diagram_appearance') {
      if (!['theme', 'paper', 'dark'].includes(value.value)) return;
      try {
        await context.workspaceState.update('mrw.diagramAppearance.v2', value.value);
      } catch (error) {
        void vscode.window.showErrorMessage(`MRW: Could not save the diagram appearance: ${error.message}`);
      }
      return;
    }
    if (value.type === 'proofVisibility') {
      if (typeof value.hidden !== 'boolean') return;
      recorder?.record('source.visibility', {
        outline: c.result.outline.id,
        hidden: value.hidden,
        meaning: 'Exposure opportunity only.',
      });
      try {
        await context.workspaceState.update('mrw.readerProofsHidden.v1', value.hidden);
      } catch (error) {
        void vscode.window.showErrorMessage(`MRW: Could not save the proof visibility preference: ${error.message}`);
      }
      return;
    }
    if (value.type === 'select') {
      if (c.result.outline.regions.some(r => r.id === value.region)) c.selected = value.region;
      setActive(c.result.outline.id);
      onMaterial?.({ root: c.root, outline: c.result.outline.id, region: c.selected });
      recorder?.record('navigation.reader_select', {
        outline: c.result.outline.id,
        region: c.selected,
        source_revision: c.result.outline.source.revision,
      });
      return;
    }
    if (value.type === 'dirty') {
      c.panel.title = `${value.dirty ? '• ' : ''}Source: ${
        c.result.outline.source.bibliography.title || path.basename(c.result.outline.source.path)
      }`;
      return;
    }
    c.pending++;
    recorder?.record('navigation.reader_action', {
      action: value.type,
      outline: c.result.outline.id,
      region: c.selected,
      source_revision: c.result.outline.source.revision,
    });
    try {
      await locked(async () => {
        setActive(c.result.outline.id);
        if (
          c.result.lifecycle?.state === 'trash' &&
          [
            'edit',
            'link_note',
            'continue_annotation',
            'delete_annotation',
            'associate_note',
            'manage_notes',
            'render_diagram',
          ].includes(value.type)
        ) {
          writable(c);
        }
        if (value.type === 'trash_source') await lifecycle.trash(c);
        else if (value.type === 'restore_source') await lifecycle.restore(c);
        else if (value.type === 'ask_ai') await companions.askPassage(c, value);
        else if (value.type === 'copy_companion') await companions.askPassage(c, { ...value, companion: true });
        else if (value.type === 'capture_emacs') {
          await companions.captureInEmacs(c, await companions.readerTarget(c, value));
        } else if (value.type === 'cancel_note') {
          if (
            typeof value.draft !== 'string' ||
            !value.draft.startsWith('note:') ||
            value.draft.length > 256 ||
            !Number.isSafeInteger(value.request) ||
            value.request < 1
          ) {
            throw Error('Invalid note draft.');
          }
          const choice = await vscode.window.showWarningMessage(
            'Discard unsaved note changes?',
            { modal: true, detail: 'Saved notes remain unchanged.' },
            'Discard'
          );
          await c.panel.webview.postMessage({
            type: 'noteCancel',
            draft: value.draft,
            request: value.request,
            discard: choice === 'Discard',
          });
        } else if (value.type === 'edit') await mutate(c, value.change, value.draft);
        else if (value.type === 'continue_annotation') {
          try {
            const dirty = await new Promise((resolve, reject) => {
              const timer = setTimeout(() => {
                c.storageCheck = undefined;
                reject(Error('Reader draft check timed out. Keep its text and try again.'));
              }, 5000);
              c.storageCheck = status => {
                clearTimeout(timer);
                c.storageCheck = undefined;
                resolve(status);
              };
              c.panel.webview.postMessage({ type: 'storageCheck' });
            });
            if (dirty) {
              throw Error('Save or discard the reader drafts before continuing an annotation. Their text is kept.');
            }
            await continuation.manage(c, value);
          } finally {
            await c.panel.webview.postMessage({ type: 'storageRelease' });
          }
        } else if (value.type === 'delete_annotation') await deleteAnnotation(c, value);
        else if (value.type === 'render_diagram') {
          writable(c);
          let result;
          try {
            result = await bridge(
              request(c, 'outline_render_diagram', {
                annotation: value.annotation,
                code: value.code,
                format: value.format,
              })
            );
          } catch (error) {
            if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store);
            throw error;
          }
          await send(c, result);
          vscode.window.setStatusBarMessage('MRW: Diagram rendered and retained.', 6000);
        } else if (value.type === 'toggle') {
          const region = c.result.outline.regions.find(r => r.id === value.region);
          if (!region) throw new Error('Unknown passage.');
          await mutate(c, {
            kind: 'region',
            region: region.id,
            title: region.title,
            level: region.level,
            collapsed: !region.collapsed,
          });
        } else if (value.type === 'source') await openDocument(c);
        else if (value.type === 'study_current') {
          const ref = await bridge(request(c, 'outline_reference', { region: c.selected || null }));
          await vscode.commands.executeCommand('mrw.studyCurrent', { reference: ref.reference });
        } else if (value.type === 'proof_study') await vscode.commands.executeCommand('mrw.prepareProofStudy');
        else if (value.type === 'reading_return') {
          if (c.returnContext?.open) await c.returnContext.open();
          else {
            await vscode.commands.executeCommand('mrw.returnToReadingOutline', {
              retained: true,
              location: c.returnContext?.location || null,
            });
          }
        } else if (value.type === 'artifact') await openDocument(c, value.artifact);
        else if (value.type === 'compare_lean' && compareWithLean) await handleCompareLean(c, value);
        else if (value.type === 'generate_atlas') {
          const retained = await retainedAtlasInput(c, value.region, (method, extra) => bridge(request(c, method, extra)));
          await vscode.commands.executeCommand('mrw.generateAtlas', { retained });
        } else if (value.type === 'navigate') {
          await navigate(c, { region: value.region, statement: !!value.statement });
        } else if (value.type === 'open_equation') {
          const outline = c.result.outline;
          if (outline.published || !/\.tex$/i.test(outline.source.path) || typeof value.label !== 'string') return;
          const result = await bridge(request(c, 'outline_document', { artifact: null }));
          if (result.source_revision !== outline.source.revision || digest(result.text) !== outline.source.revision) {
            throw new Error('The equation does not match the retained source revision.');
          }
          const equation = require('./atlasPreview').literalEquations(result.text).get(value.label);
          if (!equation) throw new Error('The equation label has no unique target in the retained source.');
          await openDocument(
            c,
            null,
            {
              ...result,
              start: retainedPoint(result.text, equation.start),
              end: retainedPoint(result.text, equation.end),
            },
            c.panel.viewColumn
          );
        } else if (value.type === 'navigate_context') await navigate(c, { context: value.context });
        else if (value.type === 'stacks_reference') {
          const result = await bridge(request(c, 'outline_source_reference', { tag: value.tag }));
          c.reference = result.reference;
          c.selected = result.reference.region;
          await send(c, result);
          await openDocument(c, null, result.document);
          await c.panel.webview.postMessage({ type: 'publishedFocus', region: c.selected });
        } else if (value.type === 'source_link') await handleSourceLink(c, value);
        else if (value.type === 'stacks_citation') await handleStacksCitation(c, value);
        else if (value.type === 'published_backlinks') {
          const pub = c.result.outline.published;
          const id = pub?.parts?.[c.selected]?.qualified_tag || pub?.qualified_tag;
          if (!id) throw new Error('This source has no qualified identifier.');
          await vscode.commands.executeCommand('mrw.showBacklinks', id);
        } else if (value.type === 'refresh') await refresh(c);
        else if (['copy_link', 'associate_note', 'open_note', 'manage_notes'].includes(value.type)) {
          const target = await companions.readerTarget(c, value);
          await companions.companionAction(value.type, c, target);
        } else {
          throw new Error('Unknown reader action.');
        }
      });
    } catch (error) {
      await c.panel.webview.postMessage({
        type: 'error',
        message: error.message,
        draft: value.draft,
        writesBlocked: blockedStores.has(c.store),
      });
      void vscode.window.showErrorMessage(`MRW: ${error.message}`);
    } finally {
      c.pending--;
      if (!c.pending) await c.panel.webview.postMessage({ type: 'idle' });
    }
  }

  return { message };
}

module.exports = { createOutlineMessageHandler };
