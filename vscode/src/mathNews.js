'use strict';

const { readingStore } = require('./readingOverview');
const { caption, enable, insertCitation, noteOrigin } = require('./readingCompanions');

function articleCitation(entry, feed) {
  const href = entry.link.replace(/[()<>]/g, char => encodeURIComponent(char));
  const details = [caption(feed), entry.published && 'Published ' + caption(entry.published),
    entry.event && 'Event ' + caption(entry.event)].filter(Boolean);
  return '- [' + caption(entry.title) + '](' + href + ') · ' + details.join(' · ');
}

function registerMathNews({ vscode, context, register, bridge, acquire, projectRoot, checkFile }) {
  let busy = false;
  const request = (root, method, fields = {}) => bridge({ method: 'feed_' + method,
    project_root: root, store: readingStore(vscode, context, root, 'feeds'), ...fields });
  const pickFeed = async (feeds, title) => vscode.window.showQuickPick(feeds.map(feed => ({ feed,
    label: feed.title, description: feed.revision ? String(feed.count) + ' saved items' : 'Awaiting refresh',
    detail: feed.url })), { title, placeHolder: 'Choose one of your feeds', matchOnDetail: true });

  async function refresh(root, feeds) {
    if (!feeds.length) {
      void vscode.window.showInformationMessage('Add a mathematics feed first.');
      return;
    }
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
      title: 'Refreshing mathematics feeds', cancellable: true }, async (progress, token) => {
      const controller = new AbortController();
      const subscription = token.onCancellationRequested(() => controller.abort());
      const failures = [];
      let succeeded = 0;
      try {
        for (const feed of feeds) {
          if (token.isCancellationRequested) break;
          progress.report({ message: feed.title, increment: 100 / feeds.length });
          try {
            const { xml } = await acquire({ method: 'feed_fetch', url: feed.url }, { signal: controller.signal, timeout: 30000 });
            if (token.isCancellationRequested) break;
            await request(root, 'replace', { id: feed.id, previous: feed.revision, xml });
            succeeded++;
          } catch (error) {
            if (!token.isCancellationRequested) failures.push(feed.title + ' · ' + error.message);
          }
        }
      } finally { subscription.dispose(); }
      if (failures.length) {
        void vscode.window.showWarningMessage('Refreshed ' + succeeded + ' feeds. Earlier results remain available. ' +
          failures.map(value => value.slice(0, 300)).join(' / '));
      } else if (!token.isCancellationRequested) {
        void vscode.window.setStatusBarMessage?.('MRW: Refreshed ' + succeeded + ' feeds.', 5000);
      }
      return { succeeded, failures };
    });
  }

  async function read(root, feed, origin) {
    const saved = await request(root, 'items', { id: feed.id });
    if (!saved.entries.length) {
      void vscode.window.showInformationMessage(saved.revision ? 'This feed has no saved headlines.' : 'Choose Refresh Feeds to fetch its headlines.');
      return;
    }
    const items = saved.entries.map(entry => ({ entry, label: entry.title,
      description: [saved.title, entry.published && 'Published ' + entry.published,
        entry.event && 'Event ' + entry.event].filter(Boolean).join(' · '), detail: entry.link }));
    const picked = await vscode.window.showQuickPick(items, { title: 'Mathematics News · ' + saved.title,
      placeHolder: 'Choose a headline', matchOnDescription: true, matchOnDetail: true });
    if (!picked) return;
    const action = await vscode.window.showQuickPick([
      { label: 'Open original', action: 'open', detail: picked.entry.link },
      { label: 'Insert citation in note…', action: 'insert' },
      { label: 'Copy citation', action: 'copy' },
    ], { title: picked.entry.title, placeHolder: 'Choose what to do with this item' });
    if (!action) return;
    if (action.action === 'open') {
      if (!await vscode.env.openExternal(vscode.Uri.parse(picked.entry.link))) throw Error('VS Code could not open the original article.');
      return picked.entry;
    }
    const citation = articleCitation(picked.entry, saved.title);
    if (action.action === 'copy') return vscode.env.clipboard.writeText(citation);
    return insertCitation(vscode, citation, origin, checkFile);
  }

  register('mrw.mathematicsNews', async () => {
    if (busy) return;
    busy = true;
    const origin = noteOrigin(vscode);
    try {
      if (!await enable(vscode, 'mathematicsNews', 'Mathematics News')) return;
      const root = await projectRoot(vscode.window.activeTextEditor);
      const { feeds } = await request(root, 'list');
      const choice = await vscode.window.showQuickPick([
        ...feeds.map(feed => ({ label: feed.title, description: feed.revision ? feed.count + ' saved items' : 'Awaiting refresh',
          detail: feed.url, feed })),
        { label: 'Refresh Feeds', action: 'refresh', description: 'Fetch the selected feeds now' },
        { label: 'Add Feed…', action: 'add' },
        ...(feeds.length ? [{ label: 'Remove Feed…', action: 'remove' }] : []),
      ], { title: 'Mathematics News', placeHolder: 'Open saved headlines or manage feeds', matchOnDescription: true, matchOnDetail: true });
      if (!choice) return;
      if (choice.feed) return await read(root, choice.feed, origin);
      if (choice.action === 'refresh') return await refresh(root, feeds);
      if (choice.action === 'add') {
        const url = await vscode.window.showInputBox({ title: 'Add Mathematics Feed',
          placeHolder: 'HTTPS address of an RSS or Atom feed' });
        if (url?.trim()) {
          const result = await request(root, 'add', { url: url.trim() });
          vscode.window.setStatusBarMessage?.('MRW: Feed added. Choose Refresh Feeds to fetch it.', 7000);
          return result;
        }
      } else {
        const picked = await pickFeed(feeds, 'Remove Mathematics Feed');
        if (!picked) return;
        const confirmed = await vscode.window.showWarningMessage('Remove the feed and its cached headlines? ' + picked.feed.url,
          { modal: true }, 'Remove Feed');
        if (confirmed === 'Remove Feed') return await request(root, 'remove', { id: picked.feed.id });
      }
    } finally { busy = false; }
  });
}

module.exports = { registerMathNews, articleCitation };
