'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
// This descriptor is loaded with the extension code, rather than reread after
// an installation replaces the package on disk while the old host stays open.
const descriptor = require('../package.json');

const GUIDE_ROOT = 'https://github.com/flengyel/MRW/blob/main/';
const GUIDES = new Set([
  'PROOF_STUDY_WORKFLOW.md', 'ACTIVE_STUDY_WORKFLOW.md',
  'GETTING_STARTED_WSL_SAGEPOD.md', 'READING_OUTLINE_WORKFLOW.md', 'READING_COMPANIONS.md',
  'OBSIDIAN_WORKFLOW.md', 'ARTIFACT_STORAGE.md', 'READER_AI_WORKFLOW.md', 'STACKS_WORKFLOW.md',
]);

function rewriteGuideLinks(text) {
  return text.replace(/\]\((?:\.\.\/)?docs\/([A-Z_]+\.md)(#[A-Za-z0-9_-]+)?\)/g,
    (whole, file, fragment = '') => GUIDES.has(file) ? `](${GUIDE_ROOT}docs/${file}${fragment})` : whole);
}

function renderTutorial(text, identity) {
  const version = identity.version || 'unknown';
  const build = identity.commit ? ` · build \`${identity.commit}\`${identity.localChanges ? ' with local changes' : ''}` : ' · build identity unavailable';
  const heading = /^# [^\r\n]+(?:\r?\n|$)/;
  const banner = `\nActive extension: **MRW ${version}**${build}.\n`;
  const source = rewriteGuideLinks(text);
  return heading.test(source) ? source.replace(heading, first => first + banner) : banner + '\n' + source;
}

function registerTutorial({ vscode, context, register }) {
  const active = context.extension?.packageJSON || descriptor;
  const identity = { version: typeof active.version === 'string' ? active.version : undefined };
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(context.extensionPath, 'media', 'build-info.json'), 'utf8'));
    // A newer package may have reached disk before this activation's metadata.
    // Its commit must not be presented as the identity of the running code.
    if (marker.version === identity.version && /^[0-9a-f]{7,64}$/i.test(marker.commit || '')) {
      identity.commit = marker.commit;
      identity.localChanges = marker.localChanges === true;
    }
  } catch (_) { /* Unavailable build identity does not make help unavailable. */ }

  // Snapshot the active package once. A later on-disk install does not change
  // this activation's help or claim that the new extension has been adopted.
  const query = `activation=${randomUUID()}`;
  const contents = new Map();
  const changed = new vscode.EventEmitter();
  const provider = {
    onDidChange: changed.event,
    provideTextDocumentContent: uri => contents.get(uri.path),
  };
  context.subscriptions.push(changed, vscode.workspace.registerTextDocumentContentProvider('mrw-help', provider));
  function page(command, title, file) {
    const uri = vscode.Uri.from({ scheme: 'mrw-help', path: `/${title}.md`, query });
    const source = fs.readFileSync(path.join(context.extensionPath, 'media', file), 'utf8');
    contents.set(uri.path, renderTutorial(source, identity));
    register(command, async () => {
      // Invalidate only this page, even if VS Code retained both text models.
      changed.fire(uri);
      return vscode.commands.executeCommand('markdown.showPreview', uri, undefined, { locked: true });
    });
    return uri;
  }
  const uri = page('mrw.openTutorial', 'Using MRW', 'first-steps.md');
  page('mrw.openSelectorTutorial', 'Artemov selector theory', 'selector-proofs.md');
  return { identity: Object.freeze(identity), uri, provider };
}

module.exports = { registerTutorial, renderTutorial, rewriteGuideLinks };
