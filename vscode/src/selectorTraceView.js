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
    const proofViews = fs.readFileSync(path.join(__dirname, 'selectorProofViews.js'), 'utf8');
    const playback = fs.readFileSync(path.join(__dirname, 'selectorPlayback.js'), 'utf8');
    cachedPlaybackScript = `${katex}\n${formula}\n${projection}\n${proofViews}\n${playback}`;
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
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--muted);
}
.view-tabs {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 2px;
}
.view-tab {
  background: transparent;
  color: var(--muted);
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 3px 9px;
  font-size: 11.5px;
  font-weight: 600;
}
.view-tab.active {
  background: var(--btn-bg);
  color: var(--btn-fg);
}
.toolbar-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
button#btn-logical-core[aria-pressed="true"] {
  border-color: var(--ca-ring);
  background: rgba(192, 132, 252, 0.16);
  color: var(--fg);
}
.legend { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.legend-swatch { display: inline-flex; align-items: center; gap: 4px; }
.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
.dot-major { background: var(--major-stroke); }
.dot-minor { background: var(--minor-stroke); }
.dot-inf { background: var(--inf-stroke); }
.dot-ca { background: var(--ca-ring); }
#graph-stage { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden; }
.view-panel {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.view-panel[hidden] { display: none; }
#proofnet-canvas-wrap {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
}
.stage-subbar {
  position: relative;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 12px;
  font-size: 11px;
  color: var(--muted);
  border-bottom: 1px dashed var(--border);
  background: var(--panel);
}
#gentzen-scroll {
  flex: 1 1 auto;
  overflow: auto;
  padding: 20px 24px 32px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 18px;
}
.gentzen-stage-inner {
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: max-content;
}
.gentzen-breadcrumbs {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.gentzen-crumb-btn {
  padding: 1px 6px;
  font-size: 11px;
  border-radius: 4px;
}
.gentzen-crumb-btn.current {
  background: var(--btn-bg);
  color: var(--btn-fg);
  border-color: transparent;
}
.gentzen-crumb-sep { color: var(--muted); font-size: 11px; }
.gentzen-subcontrols {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.gentzen-subcontrols select {
  padding: 2px 6px;
  font-size: 11px;
}
.gentzen-dotted-branch {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.gentzen-dotted-trigger {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 2px 6px;
  color: var(--muted);
}
.gentzen-dotted-trigger:hover {
  border-color: var(--focus);
  background: rgba(127, 127, 127, 0.1);
  color: var(--fg);
}
.gentzen-dotted-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--fg);
  white-space: nowrap;
}
.gentzen-dotted-meta {
  font-size: 10px;
  color: var(--muted);
  white-space: nowrap;
}
.gentzen-vertical-dots {
  width: 0;
  height: 24px;
  border-left: 2px dotted var(--muted);
  margin: 1px 0;
}
.gentzen-vertical-dots.origin-major { border-left-color: var(--major-stroke); }
.gentzen-vertical-dots.origin-minor { border-left-color: var(--minor-stroke); }
.gentzen-vertical-dots.origin-inference { border-left-color: var(--inf-stroke); }
.gentzen-cone-svg {
  width: 116px;
  height: 44px;
  display: block;
  overflow: visible;
}
.gentzen-cone-poly {
  fill: rgba(127, 127, 127, 0.08);
  stroke: var(--muted);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
}
.gentzen-cone-poly.origin-major { stroke: var(--major-stroke); fill: var(--major-fill); }
.gentzen-cone-poly.origin-minor { stroke: var(--minor-stroke); fill: var(--minor-fill); }
.gentzen-cone-poly.origin-inference { stroke: var(--inf-stroke); fill: var(--inf-fill); }
.gentzen-cone-title {
  fill: var(--fg);
  font-size: 11.5px;
  font-weight: 700;
}
.gentzen-cone-sub {
  fill: var(--muted);
  font-size: 9.5px;
}
.gentzen-refold-btn {
  padding: 0 5px;
  font-size: 10.5px;
  margin-left: 4px;
  border-radius: 3px;
}
#gentzen-scroll.gentzen-scale-55 .gentzen-conclusion { font-size: 8.5px; padding: 3px 6px; }
#gentzen-scroll.gentzen-scale-55 .gentzen-premises { gap: 8px; }
#gentzen-scroll.gentzen-scale-55 .gentzen-rule-tag { font-size: 8.5px; padding: 1px 4px; }
#gentzen-scroll.gentzen-scale-55 .gentzen-cone-svg { width: 88px; height: 36px; }
#gentzen-scroll.gentzen-scale-65 .gentzen-conclusion { font-size: 9.5px; padding: 4px 7px; }
#gentzen-scroll.gentzen-scale-65 .gentzen-premises { gap: 10px; }
#gentzen-scroll.gentzen-scale-65 .gentzen-rule-tag { font-size: 9px; padding: 1px 4px; }
#gentzen-scroll.gentzen-scale-65 .gentzen-cone-svg { width: 98px; height: 39px; }
#gentzen-scroll.gentzen-scale-80 .gentzen-conclusion { font-size: 11.5px; padding: 5px 9px; }
#gentzen-scroll.gentzen-scale-80 .gentzen-premises { gap: 14px; }
#gentzen-scroll.gentzen-scale-80 .gentzen-rule-tag { font-size: 10px; }
#gentzen-scroll.gentzen-scale-115 .gentzen-conclusion { font-size: 15.5px; padding: 8px 14px; }
.gentzen-tree {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  min-width: max-content;
}
.gentzen-premises {
  display: flex;
  flex-direction: row;
  align-items: flex-end;
  justify-content: center;
  gap: 20px;
  padding: 0 6px 5px;
}
.gentzen-bar-row {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
  margin: 2px 0 5px;
}
.gentzen-bar-line {
  flex: 1 1 auto;
  min-width: 72px;
  height: 1.5px;
  background: var(--fg);
  opacity: 0.8;
}
.gentzen-bar-line.axiom-bar {
  height: 0;
  background: transparent;
  border-top: 1.5px dotted var(--muted);
}
.gentzen-rule-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  white-space: nowrap;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--panel);
}
.gentzen-rule-tag.origin-major { border-color: var(--major-stroke); color: var(--fg); }
.gentzen-rule-tag.origin-minor { border-color: var(--minor-stroke); color: var(--fg); }
.gentzen-rule-tag.origin-inference { border-color: var(--inf-stroke); color: var(--fg); background: var(--inf-fill); }
.gentzen-conclusion {
  background: var(--panel);
  color: var(--fg);
  border: 1.5px solid var(--border);
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 13.5px;
  line-height: 1.45;
  text-align: center;
  transition: border-color 150ms ease, box-shadow 150ms ease, background 150ms ease;
}
.gentzen-conclusion:hover { border-color: var(--focus); }
.gentzen-conclusion.origin-major { background: var(--major-fill); border-color: var(--major-stroke); }
.gentzen-conclusion.origin-minor { background: var(--minor-fill); border-color: var(--minor-stroke); }
.gentzen-conclusion.origin-inference { background: var(--inf-fill); border-color: var(--inf-stroke); }
.gentzen-conclusion.common-antecedent { border-color: var(--ca-ring); box-shadow: 0 0 0 1px var(--ca-ring); }
.gentzen-conclusion.active { border-color: var(--active-ring); box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.35); }
.gentzen-conclusion.selected { border-color: var(--focus); box-shadow: 0 0 0 2px rgba(0, 127, 212, 0.4); }
.gentzen-capsule-btn, .gentzen-ref-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px dashed var(--border);
  background: rgba(127, 127, 127, 0.08);
  color: var(--fg);
  font-size: 11.5px;
}
.gentzen-capsule-btn:hover, .gentzen-ref-btn:hover { border-color: var(--focus); }
.gentzen-capsule-meta { font-size: 10.5px; color: var(--muted); }
.gentzen-pair-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.gentzen-pair-trees {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: center;
  gap: 28px;
}
.gentzen-cut-bridge {
  border: 1.5px solid var(--ca-ring);
  background: rgba(192, 132, 252, 0.14);
  border-radius: 8px;
  padding: 8px 14px;
  text-align: center;
  max-width: 560px;
}
.gentzen-cut-bridge-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ca-ring);
  margin-bottom: 4px;
}
svg.selector-canvas { width: 100%; height: 100%; display: block; cursor: grab; user-select: none; }
svg.selector-canvas:active { cursor: grabbing; }
.net-wire {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.8;
  opacity: 0.72;
  transition: stroke 160ms ease, opacity 160ms ease;
}
.net-wire.omitted { stroke-dasharray: 5 4; opacity: 0.6; }
.net-wire.active { stroke: var(--active-ring); stroke-width: 2.8; opacity: 1; }
.net-wire.conclusion-wire { stroke: var(--inf-stroke); stroke-width: 2.6; opacity: 0.95; }
.net-axiom-cap {
  fill: none;
  stroke: var(--muted);
  stroke-width: 2;
  opacity: 0.75;
}
.net-axiom-cap.origin-major { stroke: var(--major-stroke); }
.net-axiom-cap.origin-minor { stroke: var(--minor-stroke); }
.net-contraction circle {
  fill: var(--bg);
  stroke: var(--fg);
  stroke-width: 2;
}
.net-contraction.origin-major circle { stroke: var(--major-stroke); fill: var(--major-fill); }
.net-contraction.origin-minor circle { stroke: var(--minor-stroke); fill: var(--minor-fill); }
.net-cut-arch {
  fill: none;
  stroke: var(--ca-ring);
  stroke-width: 3;
  opacity: 0.95;
  transition: stroke 200ms ease;
}
.net-cut-arch.state-detached { stroke: var(--active-ring); stroke-dasharray: 8 4; }
.net-cut-arch.state-accepted { stroke: var(--inf-stroke); stroke-width: 3.2; }
.net-cut-arch.state-mismatch { stroke: #f87171; stroke-dasharray: 4 4; }
.net-cut-drop {
  fill: none;
  stroke: var(--ca-ring);
  stroke-width: 2.2;
  stroke-dasharray: 4 3;
}
.net-cut-drop.state-detached { stroke: var(--active-ring); }
.net-cut-drop.state-accepted { stroke: var(--inf-stroke); stroke-dasharray: none; }
.net-cut-pill rect {
  fill: var(--panel);
  stroke: var(--ca-ring);
  stroke-width: 1.6;
}
.net-cut-pill text {
  fill: var(--fg);
  font-size: 10.5px;
  font-weight: 600;
}
.net-capsule { cursor: pointer; }
.net-capsule rect {
  fill: var(--panel);
  stroke: var(--muted);
  stroke-width: 1.4;
  stroke-dasharray: 5 3;
}
.net-capsule:hover rect { stroke: var(--focus); }
.net-capsule text {
  fill: var(--muted);
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
}
.input-overview-card {
  max-width: 640px;
  width: 100%;
  text-align: left;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--panel);
  padding: 14px 16px;
  pointer-events: auto;
}
.input-overview-card h3 { margin: 0 0 8px; font-size: 13px; color: var(--fg); }
.input-overview-row { margin: 8px 0; }
.input-overview-role { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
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
  z-index: 5;
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 52px 20px 20px;
  overflow-y: auto;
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
  .dag-edge, .dag-node rect, .net-wire, .net-cut-arch, .gentzen-conclusion { transition: none; }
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
      <div class="view-tabs" role="tablist" aria-label="Proof display mode">
        <button type="button" id="view-proofnet" class="view-tab active" role="tab" data-view="proofnet" aria-selected="true" title="Animated proof-net geometric view (1)">Proof Net</button>
        <button type="button" id="view-gentzen" class="view-tab" role="tab" data-view="gentzen" aria-selected="false" title="Gentzen-style derivation tree (2)">Gentzen Tree</button>
        <button type="button" id="view-dag" class="view-tab" role="tab" data-view="dag" aria-selected="false" title="Full Hilbert derivation graph (3)">Hilbert Graph</button>
      </div>
      <div class="legend">
        <span class="legend-swatch"><span class="dot dot-major"></span>Major</span>
        <span class="legend-swatch"><span class="dot dot-minor"></span>Minor</span>
        <span class="legend-swatch"><span class="dot dot-inf"></span>New inference</span>
        <span class="legend-swatch"><span class="dot dot-ca"></span>Common antecedent</span>
      </div>
      <div class="toolbar-right">
        <button type="button" id="btn-logical-core" aria-pressed="true" title="Fold syntactic well-formedness lines into expandable capsules (C)">Logical core</button>
        <div id="zoom-controls">
          <button type="button" id="btn-zoom-out" title="Zoom out">−</button>
          <button type="button" id="btn-zoom-in" title="Zoom in">+</button>
          <button type="button" id="btn-fit" title="Fit diagram">Fit</button>
        </div>
      </div>
    </div>
    <div id="graph-stage">
      <div id="empty-stage-hint" class="empty-stage-hint" hidden></div>
      <div id="gentzen-stage" class="view-panel" hidden>
        <div class="stage-subbar" id="gentzen-subbar">
          <div id="gentzen-breadcrumbs" class="gentzen-breadcrumbs"></div>
          <div class="gentzen-subcontrols">
            <label for="gentzen-dotted-style" class="sr-only">Dotted sub-derivation style</label>
            <select id="gentzen-dotted-style" title="Sub-derivation notation style">
              <option value="vertical" selected>Dotted: ⋮ 𝒟ᵢ</option>
              <option value="cone">Dotted: △ 𝒟ᵢ cone</option>
            </select>
            <label for="gentzen-branch-action" class="sr-only">Click dotted sub-derivation action</label>
            <select id="gentzen-branch-action" title="Behavior when clicking a dotted sub-derivation">
              <option value="drill" selected>Click 𝒟ᵢ: Drill in</option>
              <option value="inline">Click 𝒟ᵢ: Expand inline</option>
            </select>
            <button type="button" id="btn-gentzen-refold" hidden>Refold expanded</button>
          </div>
        </div>
        <div id="gentzen-scroll"></div>
      </div>
      <div id="proofnet-stage" class="view-panel">
        <div class="stage-subbar" id="proofnet-subbar">Proof-net geometric view of the checked Hilbert derivation (not an MLL translation). Click any dashed syntax capsule to unfold its wires.</div>
        <div id="proofnet-canvas-wrap"></div>
      </div>
      <div id="dag-stage" class="view-panel" hidden></div>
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
