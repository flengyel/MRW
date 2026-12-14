'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let cachedPlaybackScript = null;

function playbackScriptSource() {
  if (cachedPlaybackScript === null) {
    const katex = fs.readFileSync(path.join(__dirname, '..', 'media', 'katex', 'katex.min.js'), 'utf8');
    const formula = fs.readFileSync(path.join(__dirname, 'selectorFormula.js'), 'utf8');
    const projection = fs.readFileSync(path.join(__dirname, 'selectorProjection.js'), 'utf8');
    const playback = fs.readFileSync(path.join(__dirname, 'selectorPlayback.js'), 'utf8');
    cachedPlaybackScript = `${katex}\n${formula}\n${projection}\n${playback}`;
  }
  return cachedPlaybackScript;
}

function safeJsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSelectorTraceHtml({
  trace,
  receipt = null,
  originMode = null,
  rawTraceBinding = null,
  title = 'Selector Kernel Proof Playback',
  initialStep = 1,
}) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;
  const effectiveOrigin = originMode || (receipt ? 'saved_receipt' : 'raw_trace');
  const payload = safeJsonForScript({ trace, receipt, originMode: effectiveOrigin, rawTraceBinding, initialStep });
  const scriptBody = playbackScriptSource();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style nonce="${nonce}">
:root {
  --bg: var(--vscode-editor-background, #1e1e1e);
  --fg: var(--vscode-editor-foreground, #d4d4d4);
  --muted: var(--vscode-descriptionForeground, #9aa0a6);
  --border: var(--vscode-panel-border, #3c3c3c);
  --panel: var(--vscode-sideBar-background, #252526);
  --btn-bg: var(--vscode-button-background, #0e639c);
  --btn-fg: var(--vscode-button-foreground, #ffffff);
  --btn-sec-bg: var(--vscode-button-secondaryBackground, #3a3d41);
  --btn-sec-fg: var(--vscode-button-secondaryForeground, #ffffff);
  --focus: var(--vscode-focusBorder, #007fd4);
  --major-stroke: #4ea1ff;
  --major-fill: rgba(78, 161, 255, 0.14);
  --minor-stroke: #f0ad4e;
  --minor-fill: rgba(240, 173, 78, 0.15);
  --inf-stroke: #34d399;
  --inf-fill: rgba(52, 211, 153, 0.18);
  --ca-ring: #c084fc;
  --active-ring: #f97316;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: var(--vscode-font-family, system-ui, -apple-system, sans-serif);
  font-size: 13px;
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
}
header.topbar {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#verdict-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.badge {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 12px;
}
.badge-progress { background: rgba(78, 161, 255, 0.2); border: 1px solid var(--major-stroke); }
.badge-replay { background: rgba(192, 132, 252, 0.22); border: 1px solid var(--ca-ring); }
.badge-accepted { background: rgba(52, 211, 153, 0.22); border: 1px solid var(--inf-stroke); }
.badge-rejected { background: rgba(248, 113, 113, 0.24); border: 1px solid #f87171; }
.scope-note { color: var(--muted); font-size: 11.5px; }
.transport {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
button, select {
  background: var(--btn-sec-bg);
  color: var(--btn-sec-fg);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 4px 9px;
  font-size: 12px;
  cursor: pointer;
}
button#btn-play, button#btn-save-receipt {
  background: var(--btn-bg);
  color: var(--btn-fg);
  border-color: transparent;
}
button:disabled { opacity: 0.45; cursor: default; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
#step-slider { flex: 1 1 160px; min-width: 120px; accent-color: var(--focus); }
#step-counter { font-variant-numeric: tabular-nums; font-size: 12px; color: var(--muted); min-width: 150px; }
#milestone-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.milestone-chip {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  opacity: 0.7;
}
.milestone-chip.reached { opacity: 1; border-color: var(--major-stroke); }
.milestone-chip.current { background: var(--btn-bg); color: var(--btn-fg); border-color: transparent; }
main.workspace {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  min-height: 0;
}
.canvas-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--border);
}
.canvas-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--muted);
}
.legend { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.legend-swatch { display: inline-flex; align-items: center; gap: 4px; }
.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
.dot-major { background: var(--major-stroke); }
.dot-minor { background: var(--minor-stroke); }
.dot-inf { background: var(--inf-stroke); }
.dot-ca { background: var(--ca-ring); }
#graph-stage { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden; }
svg.selector-canvas { width: 100%; height: 100%; display: block; cursor: grab; user-select: none; }
svg.selector-canvas:active { cursor: grabbing; }
.dag-edge {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.5;
  opacity: 0.55;
  transition: stroke 160ms ease, opacity 160ms ease;
}
.dag-edge.omitted { stroke-dasharray: 5 4; }
.dag-edge.related { stroke: var(--fg); stroke-width: 2.1; opacity: 0.92; }
.dag-edge.active { stroke: var(--active-ring); stroke-width: 2.6; opacity: 1; }
.dag-node { cursor: pointer; }
.dag-node rect {
  fill: var(--panel);
  stroke: var(--border);
  stroke-width: 1.6;
  transition: stroke-width 150ms ease, filter 150ms ease;
}
.dag-node.origin-major rect { fill: var(--major-fill); stroke: var(--major-stroke); }
.dag-node.origin-minor rect { fill: var(--minor-fill); stroke: var(--minor-stroke); }
.dag-node.origin-inference rect { fill: var(--inf-fill); stroke: var(--inf-stroke); stroke-width: 2.2; }
.dag-node.common-antecedent rect { stroke: var(--ca-ring); stroke-width: 2.6; }
.dag-node.active-premise rect { stroke: var(--active-ring); stroke-width: 2.4; }
.dag-node.active rect { stroke: var(--active-ring); stroke-width: 3.2; }
.dag-node.selected rect { stroke: var(--focus); stroke-width: 3; }
.dag-node text.node-head { fill: var(--fg); font-size: 11px; font-weight: 600; pointer-events: none; }
.dag-node text.node-formula { fill: var(--muted); font-size: 10.5px; font-family: var(--vscode-editor-font-family, monospace); pointer-events: none; }
aside.inspector {
  background: var(--panel);
  padding: 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
section.card {
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 10px;
  background: var(--bg);
}
section.card h3 { margin: 0 0 6px; font-size: 12.5px; }
.detail-text { margin: 0 0 8px; line-height: 1.4; }
.muted, .meta-small { color: var(--muted); font-size: 11.5px; margin: 4px 0; }
.meta-row { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 6px; }
.pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--border);
}
.pill-major { border-color: var(--major-stroke); }
.pill-minor { border-color: var(--minor-stroke); }
.pill-inference { border-color: var(--inf-stroke); }
.pill-rule { font-family: var(--vscode-editor-font-family, monospace); }
pre.formula-box {
  margin: 6px 0;
  padding: 7px 8px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--panel);
  font-family: var(--vscode-editor-font-family, monospace);
  font-size: 11.5px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 140px;
  overflow-y: auto;
}
.math-display {
  margin: 6px 0;
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--panel);
  font-size: 13.5px;
  line-height: 1.5;
  overflow-x: auto;
}
.math-display math {
  font-size: 1.05em;
}
.inference-box {
  margin: 8px 0;
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--panel);
  overflow-x: auto;
}
.inference-premises {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 5px;
}
.inference-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 2px 0 5px;
}
.inference-bar-line {
  flex: 1 1 auto;
  height: 1px;
  background: var(--fg);
  opacity: 0.7;
}
.inference-bar-rule {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
}
.inference-premise-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
}
details.raw-term-toggle {
  margin-top: 6px;
  font-size: 11px;
  color: var(--muted);
}
details.raw-term-toggle summary {
  cursor: pointer;
}
.empty-stage-hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 20px;
  color: var(--muted);
  font-size: 12.5px;
  pointer-events: none;
}
.empty-stage-hint[hidden] { display: none; }
.premise-list { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 6px; }
.premise-btn { font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; padding: 2px 6px; }
.action-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.omitted-box { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--border); }
details.receipt-drawer { border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; background: var(--bg); }
details.receipt-drawer summary { cursor: pointer; font-weight: 600; font-size: 12.5px; }
dl.receipt-dl { margin: 8px 0 0; display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 4px 8px; font-size: 11.5px; }
dl.receipt-dl dt { color: var(--muted); }
dl.receipt-dl dd { margin: 0; font-family: var(--vscode-editor-font-family, monospace); overflow-wrap: anywhere; word-break: normal; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
@media (max-width: 820px) {
  main.workspace { grid-template-columns: 1fr; grid-template-rows: 55% 45%; }
  .canvas-pane { border-right: none; border-bottom: 1px solid var(--border); }
}
@media (prefers-reduced-motion: reduce) {
  .dag-edge, .dag-node rect { transition: none; }
}
</style>
</head>
<body>
<header class="topbar">
  <div id="verdict-banner"></div>
  <div class="transport" role="toolbar" aria-label="Proof playback controls">
    <button type="button" id="btn-start" title="First step (Home)">⏮ Start</button>
    <button type="button" id="btn-back" title="Step backward (Left Arrow)">◀ Back</button>
    <button type="button" id="btn-play" title="Play or pause (Space)" aria-pressed="false">▶ Play</button>
    <button type="button" id="btn-forward" title="Step forward (Right Arrow)">Forward ▶</button>
    <button type="button" id="btn-end" title="Last step (End)">End ⏭</button>
    <label for="speed-select" class="sr-only">Playback speed</label>
    <select id="speed-select" title="Playback speed">
      <option value="0.5">0.5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
    </select>
    <input type="range" id="step-slider" min="1" max="1" value="1" aria-label="Proof construction step">
    <span id="step-counter"></span>
    <button type="button" id="btn-save-receipt" title="Save immutable verification record (.mrw-selector.json)">Save Verification Record…</button>
  </div>
  <div id="milestone-bar" aria-label="Proof milestones"></div>
</header>
<main class="workspace">
  <div class="canvas-pane">
    <div class="canvas-toolbar">
      <div class="legend">
        <span class="legend-swatch"><span class="dot dot-major"></span>Major</span>
        <span class="legend-swatch"><span class="dot dot-minor"></span>Minor</span>
        <span class="legend-swatch"><span class="dot dot-inf"></span>New inference</span>
        <span class="legend-swatch"><span class="dot dot-ca"></span>Common antecedent</span>
      </div>
      <div>
        <button type="button" id="btn-zoom-out" title="Zoom out">−</button>
        <button type="button" id="btn-zoom-in" title="Zoom in">+</button>
        <button type="button" id="btn-fit" title="Fit proof graph">Fit</button>
      </div>
    </div>
    <div id="graph-stage">
      <div id="empty-stage-hint" class="empty-stage-hint" hidden></div>
    </div>
  </div>
  <aside class="inspector">
    <section class="card" id="step-inspector"></section>
    <section class="card" id="antecedent-inspector" hidden></section>
    <section class="card" id="node-inspector"></section>
    <details class="receipt-drawer">
      <summary>Verification Record &amp; Digests</summary>
      <div id="receipt-inspector"></div>
    </details>
  </aside>
</main>
<div id="status-live" class="sr-only" aria-live="polite"></div>
<script type="application/json" id="selector-payload">${payload}</script>
<script nonce="${nonce}">
${scriptBody}
</script>
</body>
</html>`;
}

function createSelectorTracePanel({
  vscode,
  title,
  trace,
  receipt = null,
  originMode = null,
  rawTraceBinding = null,
  initialStep = 1,
  onSaveReceipt = null,
}) {
  const panel = vscode.window.createWebviewPanel(
    'mrw.selectorTrace',
    title || 'Selector Kernel Playback',
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [],
    }
  );
  panel.webview.html = renderSelectorTraceHtml({ trace, receipt, originMode, rawTraceBinding, title, initialStep });
  if (typeof onSaveReceipt === 'function') {
    panel.webview.onDidReceiveMessage(async message => {
      if (message?.type === 'save_receipt' && receipt) {
        try {
          await onSaveReceipt(receipt);
        } catch (error) {
          void vscode.window.showErrorMessage(`MRW: ${error.message}`);
        }
      }
    });
  }
  return panel;
}

module.exports = {
  renderSelectorTraceHtml,
  safeJsonForScript,
  createSelectorTracePanel,
};
