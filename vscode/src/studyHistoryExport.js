'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { selectHistoryContext } = require('./studyHistory');

function createStudyHistoryExport({ vscode, store, recorder, show, io }) {
  async function inspect() {
    await store.load();
    const events = await recorder.events();
    await show(recorder.activity(events), 'Study-history');
  }

  async function exportHistory() {
    await store.load();
    const all = await recorder.events();
    const sessions = [...new Set(all.map(e => e.session))];
    const picked = await vscode.window.showQuickPick(
      sessions.map(id => ({
        label: all.find(e => e.session === id).at + ' · ' + id.slice(0, 8),
        description: all.find(e => e.session === id).software.version,
        id,
        picked: id === recorder.session,
      })),
      { canPickMany: true, placeHolder: 'Export available sessions (other devices may be offline)' }
    );
    if (!picked?.length) {
      recorder.record('operation.cancel', { operation: 'history.export' });
      return;
    }
    const selection = selectHistoryContext(
      all,
      picked.map(p => p.id)
    );
    const selected = selection.events;
    const kind = await vscode.window.showQuickPick(
      [
        { label: 'Detailed comparison and coverage', kind: 'md' },
        { label: 'Events and submitted snapshots', kind: 'json' },
      ],
      { placeHolder: 'Export format' }
    );
    if (!kind) return;
    const uri = await vscode.window.showSaveDialog({
      title: 'Export selected study history',
      defaultUri: vscode.Uri.file(
        path.join(
          recorder.shared?.binding?.directory || recorder.directory,
          'MRW-history-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8) + '.' + kind.kind
        )
      ),
      filters: { 'Study history': [kind.kind] },
    });
    if (!uri) return;
    let text = recorder.report(selected);
    if (selection.missing.length) {
      text +=
        '\n\nMissing linked context (unsupported derived values excluded):\n' +
        selection.missing.map(x => JSON.stringify(x)).join('\n');
    }
    if (kind.kind === 'json') {
      const snapshots = await recorder.exportSnapshots(selected);
      text = JSON.stringify(
        {
          schema: 1,
          warning: 'Descriptive, not causal. No pre-instrumentation baseline.',
          history_status: recorder.historyStatus,
          selected_sessions: selection.selected_sessions,
          missing_context: selection.missing,
          events: selected,
          snapshots,
        },
        null,
        2
      );
    }
    // Host-owned ordinary export: native creation/save, refusing overwrite.
    try {
      await io.lstat(uri.fsPath);
      throw new Error('Choose a new export filename.');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const edit = new vscode.WorkspaceEdit();
    edit.createFile(uri, { overwrite: false, ignoreIfExists: false });
    edit.insert(uri, new vscode.Position(0, 0), text + '\n');
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The editor declined export.');
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });
    if (!(await doc.save())) throw new Error('Export remains unsaved in its ordinary document.');
    recorder.record('history.export', { sessions: picked.map(p => p.id), format: kind.kind });
  }

  return { inspect, exportHistory };
}

module.exports = { createStudyHistoryExport };
