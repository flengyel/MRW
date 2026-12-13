'use strict';

const path = require('node:path');

function registerRecordReviewCommands({ vscode, register, bridge, recordViews, ordinaryEditor, choosePath }) {
  let reviewGeneration = 0;

  async function review(request) {
    const generation = ++reviewGeneration;
    const result = await bridge(request);
    if (generation !== reviewGeneration) return;
    const current = {
      path: request.path,
      revision: result.revision,
      number: request.mode === 'passage' ? request.number : undefined,
    };
    recordViews.setCurrentReview(current);
    await recordViews.show(result.body, 'Response-review', current);
  }

  function requireReview() {
    const current = recordViews.getCurrentReview();
    if (!current) throw new Error('Open a completed ModelCall with Review Model Response first.');
    return current;
  }

  async function numberInput(prompt, value = 1) {
    const answer = await vscode.window.showInputBox({
      prompt,
      value: String(value),
      validateInput: text =>
        /^[1-9][0-9]*$/.test(text) && Number.isSafeInteger(Number(text)) ? undefined : 'Enter a positive integer.',
    });
    return answer === undefined ? undefined : Number(answer);
  }

  register('mrw.inspect', async () => {
    const options = [
      { label: 'ModelCall (any terminal outcome)', format: 'terminal_call' },
      { label: 'Response projection', format: 'projection' },
      { label: 'Verification and matching bundle', format: 'verification' },
      { label: 'Documentary warrant package', format: 'documentary_package' },
    ];
    const choice = await vscode.window.showQuickPick(options, { placeHolder: 'Choose the retained record kind' });
    if (!choice) return;
    const file = await choosePath('Inspect retained record', choice.format === 'documentary_package');
    if (!file) return;
    const request = { method: 'inspect', path: file, format: choice.format };
    if (choice.format === 'verification') {
      request.companion = await choosePath('Select the exact bundle described by this Verification');
      if (!request.companion) return;
    }
    const result = await bridge(request);
    const sections =
      choice.format === 'terminal_call'
        ? ''
        : result.sections.map(([heading, content]) => `${heading}\n${content}`).join('\n\n');
    await recordViews.show(sections ? `${result.body}\n\n${sections}` : result.body, 'Retained-record');
  });

  register('mrw.review', async () => {
    const file = await choosePath('Review a completed ModelCall');
    if (file) await review({ method: 'review', path: file, mode: 'index', number: 1 });
  });

  for (const [command, mode] of [
    ['mrw.passage', 'passage'],
    ['mrw.index', 'index'],
    ['mrw.fullResponse', 'full'],
  ]) {
    register(command, async () => {
      const record = requireReview();
      const number =
        mode === 'full'
          ? 1
          : await numberInput(mode === 'index' ? 'First passage on this index page' : 'Passage number', record.number || 1);
      if (number !== undefined) await review({ method: 'review', path: record.path, revision: record.revision, mode, number });
    });
  }

  register('mrw.retain', async () => {
    const record = requireReview();
    if (!record.number) throw new Error('Show a response passage before retaining it.');
    const destination = await vscode.window.showSaveDialog({
      title: 'Retain exact passage as a new immutable projection',
      filters: { JSON: ['json'] },
    });
    if (!destination) return;
    if (destination.scheme !== 'file') throw new Error('Choose a local destination.');
    await bridge({
      method: 'project',
      path: record.path,
      revision: record.revision,
      number: record.number,
      destination: destination.fsPath,
    });
    await vscode.window.showInformationMessage(
      `Retained ${path.basename(destination.fsPath)}. No premise or mathematical verification was created.`
    );
  });

  register('mrw.insert', async () => {
    const record = requireReview();
    if (!record.number) throw new Error('Show a response passage before inserting it.');
    const editor = ordinaryEditor();
    const document = editor.document;
    const version = document.version;
    const selection = editor.selection;
    if (document.uri.fsPath === record.path) throw new Error('Choose an ordinary work note, not the ModelCall.');
    const result = await bridge({ method: 'contribution', path: record.path, revision: record.revision, number: record.number });
    if (
      document.isClosed ||
      document.version !== version ||
      vscode.window.activeTextEditor !== editor ||
      !editor.selection.isEqual(selection)
    ) {
      throw new Error('The note or selection changed during preparation. Invoke insertion again at the intended location.');
    }
    // Insert at the cursor; never replace selected work or save the note automatically.
    const applied = await editor.edit(edit => edit.insert(selection.active, result.body), {
      undoStopBefore: true,
      undoStopAfter: true,
    });
    if (!applied) throw new Error('The editor declined the insertion. The note was not saved.');
  });

  return { review, numberInput };
}

module.exports = { registerRecordReviewCommands };
