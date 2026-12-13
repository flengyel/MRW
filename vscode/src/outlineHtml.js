'use strict';

const crypto = require('node:crypto');

function framePolicy(options) {
  const origins = options.frameOrigins || (options.stacksFrame ? ['https://stacks.math.columbia.edu'] : []);
  if (
    !Array.isArray(origins) ||
    origins.some(
      o => typeof o !== 'string' || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(o) || new URL(o).origin !== o
    )
  ) {
    throw new Error('Invalid source frame origin');
  }
  return origins.length ? 'frame-src ' + [...new Set(origins)].join(' ') + '; ' : '';
}

function outlineHtml(script, support = [], diagramStyle = '', options = {}) {
  const caption =
    ({ justification: 'Justification', proof: 'Proof outline', proofStudy: 'Proof work', study: 'Study' })[
      options.kind
    ] || 'Saved source';
  script = [...support, script].join('\n;\n');
  const nonce = crypto.randomBytes(24).toString('base64');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ${framePolicy(options)}base-uri 'none'; form-action 'none'">
<title>${caption}</title><style nonce="${nonce}">
body{font-family:var(--vscode-font-family);color:var(--vscode-editor-foreground);background:var(--vscode-editor-background);padding:12px;max-width:1000px;margin:auto;overflow-wrap:anywhere}
h1{font-size:1.35em}h2{font-size:1.1em}h3{font-size:1em}button,input,select,textarea{font:inherit}
button{color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;padding:6px 9px;margin:3px;cursor:pointer}
button:disabled{opacity:.55;cursor:default}.proof-visibility{display:inline-flex;gap:6px;align-items:center;margin:3px;padding-inline:4px}.passage-actions button:not([data-action="add-reader-note"]){background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}input,textarea,select{color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px;max-width:100%;box-sizing:border-box}
textarea{display:block;width:100%;min-height:90px;resize:vertical}input{width:100%}label{display:block;margin:6px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;tab-size:4;font-family:var(--vscode-editor-font-family);font-size:var(--vscode-editor-font-size)}
.region,.context,.evidence,.note{border:1px solid var(--vscode-panel-border);padding:10px;margin:12px 0}.statement{border-left:3px solid var(--vscode-focusBorder);padding-left:9px}.note{border-left:3px solid var(--vscode-editorWarning-foreground)}.note-editor{scroll-margin-top:var(--reader-toolbar-height,60px);border:1px solid var(--vscode-panel-border);padding:12px;margin:12px 0}.note-editor>summary{cursor:pointer}.note-editor textarea{margin:8px 0;min-height:8em}.note-editor details{margin-top:10px}@media(max-width:480px){.reading-bar{position:static!important}.note-editor{scroll-margin-top:12px}}.muted{opacity:.8;font-size:.9em}.warning{color:var(--vscode-editorWarning-foreground)}.toolbar{display:flex;flex-wrap:wrap;gap:3px}.selected{outline:2px solid var(--vscode-focusBorder)}.metadata{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:8px}
.companion{border:1px solid var(--vscode-panel-border);padding:10px;margin:12px 0}.companion h3{margin:0 0 6px}.companion p{margin:6px 0}.companion-directions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px}.linked-note{font-weight:600;unicode-bidi:plaintext}.linked-note-row{padding:8px 0;border-bottom:1px solid var(--vscode-panel-border)}
.published-content{line-height:1.65;font-size:1.05em;margin:12px 0}.published-math math{font-size:1.15em}.source-reference{display:inline;padding:1px 4px;margin:0 2px}.published-toc{display:flex;flex-wrap:wrap;margin:12px 0}.source-slogan{border-left:2px solid var(--vscode-panel-border);padding:8px;margin:10px 0}
.published-xymatrix{direction:ltr;overflow-x:auto;margin:.6em 0}
.published-xymatrix table{border-collapse:collapse;margin:0 auto}
.published-xymatrix td{padding:0;text-align:center;vertical-align:middle;white-space:nowrap}
.xy-object{display:inline-block;padding:.1em .3em}
.xy-horizontal,.xy-vertical{display:grid;align-items:center;justify-items:center}
.xy-horizontal{grid-template-rows:1fr .6em 1fr;min-width:3em;padding:0 .25em}
.xy-vertical{grid-template-columns:1fr .8em 1fr;column-gap:.3em;padding:.1em 0}
.xy-label{font-size:.9em;min-height:.85em}
.xy-horizontal.xy-two-cell{grid-template-rows:auto auto auto}
.xy-vertical.xy-two-cell{grid-template-columns:auto auto auto}
.xy-two-cell-center{display:block;position:relative}
.xy-two-cell-center svg{display:block;width:6.5em;height:2em}
.xy-vertical .xy-two-cell-center svg{width:2em;height:6.5em}
.xy-two-cell-label{position:absolute;font-size:.9em}
.xy-two-cell[data-direction="r"] .xy-two-cell-label{top:50%;left:59%;transform:translateY(-50%)}
.xy-two-cell[data-direction="l"] .xy-two-cell-label{top:50%;right:59%;transform:translateY(-50%)}
.xy-two-cell[data-direction="d"] .xy-two-cell-label{left:50%;top:59%;transform:translateX(-50%)}
.xy-two-cell[data-direction="u"] .xy-two-cell-label{left:50%;bottom:59%;transform:translateX(-50%)}
.xy-diagram-canvas{position:relative;width:max-content;margin:0 auto;padding:1em}
.xy-diagram-grid{display:grid;grid-auto-rows:minmax(1em,max-content);gap:1.7em 2.2em}
.xy-grid-cell{display:grid;place-items:center;min-width:.7em;white-space:nowrap}
.xy-diagram-arrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.xy-diagram-label{position:absolute;transform:translate(-50%,-50%);font-size:.9em;white-space:nowrap}
.xy-on-arrow{background:var(--vscode-editor-background)}
.xy-horizontal .xy-arrow{width:100%;height:1px}
.xy-vertical .xy-arrow{width:1px;height:2em}
.xy-arrow{position:relative;display:block;background:currentColor}
.xy-arrow::after{content:'';position:absolute;width:.34em;height:.34em;border-top:1px solid;border-right:1px solid}
.xy-arrow[data-direction="r"]::after{right:0;top:50%;transform:translateY(-50%) rotate(45deg)}
.xy-arrow[data-direction="l"]::after{left:0;top:50%;transform:translateY(-50%) rotate(-135deg)}
.xy-arrow[data-direction="d"]::after{bottom:0;left:50%;transform:translateX(-50%) rotate(135deg)}
.xy-arrow[data-direction="u"]::after{top:0;left:50%;transform:translateX(-50%) rotate(-45deg)}
.reading-bar{position:sticky;top:0;z-index:2;background:var(--vscode-editor-background);padding:4px 0}.reading-bar button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:5px 8px}.reader-tools{margin:10px 0 20px}.reader-tools>summary,.passage-tools>summary{cursor:pointer;font-size:.9em;opacity:.8}.region{scroll-margin-top:60px;border:0;border-top:1px solid var(--vscode-panel-border);padding:12px 0;margin:18px 0}.region>h2{font-size:1.15em}.passage-tools{margin:12px 0}.published-content{font-size:1.15em;line-height:1.75}
.proof-navigation{display:flex;gap:12px;margin:10px 0}.proof-navigation button{background:none;color:var(--vscode-textLink-foreground);padding:3px 0;margin:0;text-decoration:underline}.reader-note-text{white-space:pre-wrap;line-height:1.6}
.save-feedback{min-height:1.2em}.save-confirmation{color:var(--vscode-testing-iconPassed,var(--vscode-foreground))}
.source-location{flex-basis:100%;margin:3px 0;font-size:.9em}.return-context{font-size:.9em}.region,[data-reference]{scroll-margin-top:var(--reader-toolbar-height,60px)}.control-help{position:fixed;bottom:8px;left:12px;right:12px;z-index:5;margin:0;padding:8px;border:1px solid var(--vscode-focusBorder);background:var(--vscode-editorHoverWidget-background,var(--vscode-editor-background));color:var(--vscode-editorHoverWidget-foreground,var(--vscode-editor-foreground));pointer-events:none;white-space:pre-wrap}button:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
.region.compact-proof{border:0;margin:0;padding:2px 0}.region.selected{padding-inline:10px}.proof-disclosure{background:none;color:var(--vscode-textLink-foreground);padding:2px 0;margin:0;text-align:left}.reader-notes{margin:14px 0}.reader-notes>summary{cursor:pointer;font-weight:600;padding:4px 0}
.reader-diagram{margin:14px 0}.reader-diagram img{max-width:100%;height:auto;background:white;padding:6px;box-sizing:border-box}.reader-diagram figcaption{margin:4px 0}
.reader-diagram[data-appearance="dark"] img{background:#1e1e1e}.reader-diagram label{display:inline-block;margin-right:8px}
.proof-map{overflow:auto;max-width:100%;margin:12px 0}.proof-map svg{display:block}.proof-map text{cursor:pointer}
.region,.region>h2,.retained-prose,.source-exact{min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box}
.region>h2,.passage-tools>summary{white-space:normal}
.retained-prose{line-height:1.6;overflow-x:auto}
.retained-prose[data-format="latex"]{font-size:1.2em;line-height:1.7}
.retained-prose a{color:var(--vscode-textLink-foreground)}.retained-prose a:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
.retained-prose[data-format="latex"] math{font-size:1.08em}.retained-prose .atlas-math-display{display:block}.retained-prose .atlas-math-display,.retained-prose table{max-width:100%;overflow-x:auto}.retained-prose table{display:block}
.source-exact>summary,.passage-more>summary{cursor:pointer}.passage-more>summary{padding:6px 9px;margin:3px}.passage-actions>.passage-more[open]{flex-basis:100%}
${diagramStyle}
.published-svg{max-width:100%;height:auto;color:var(--vscode-editor-foreground)}
</style></head><body><main id="reader" aria-live="polite">Opening ${caption.toLowerCase()}…</main>
<script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}

module.exports = { framePolicy, outlineHtml };
