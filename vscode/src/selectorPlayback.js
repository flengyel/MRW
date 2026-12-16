'use strict';
// Stepwise animated SVG playback for Rust ask-kernel proof-construction traces.
// All formulas, rules, details, and hashes are inserted strictly via textContent.
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BASE_STEP_MS = 900;
  const { milestoneSteps: computeMilestones, projectStep, layoutGraph } = window.MRWSelectorProjection;
  const proofViewsApi = window.MRWSelectorProofViews || null;
  const formulaApi = window.MRWSelectorFormula || {
    formatFormula: raw => ({ parsed: false, latex: null, unicode: raw || '', judgment: null, raw: raw || '' }),
    formatRuleLabel: rule => {
      if (!rule) return '';
      const idx = rule.indexOf(':');
      return idx >= 0 ? rule.slice(idx + 1) : rule;
    },
  };

  function el(tag, attrs = {}, text = null) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) node.setAttribute(k, String(v));
    }
    if (text !== null && text !== undefined) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) node.setAttribute(k, String(v));
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function truncateFormula(text, maxLen = 30) {
    if (!text) return '';
    return text.length > maxLen ? text.slice(0, maxLen - 1) + '…' : text;
  }

  function shortRule(rule) {
    return formulaApi.formatRuleLabel(rule);
  }

  function renderMathInto(container, rawFormula, { display = true, win = window } = {}) {
    const formatted = formulaApi.formatFormula(rawFormula);
    if (formatted.parsed && formatted.latex && win.katex && typeof win.katex.render === 'function') {
      try {
        win.katex.render(formatted.latex, container, {
          output: 'mathml',
          displayMode: display,
          trust: false,
          strict: 'error',
          throwOnError: true,
          maxExpand: 1000,
          maxSize: 20,
          macros: {},
          globalGroup: false,
        });
        return formatted;
      } catch {
        // Fall back to inert Unicode math text below.
      }
    }
    container.textContent = formatted.unicode || rawFormula || '';
    return formatted;
  }

  function buildFormulaView(rawFormula, win = window) {
    const wrap = el('div', { class: 'formula-view' });
    const mathBox = el('div', { class: 'math-display' });
    const formatted = renderMathInto(mathBox, rawFormula, { display: true, win });
    if (formatted.judgment) {
      wrap.appendChild(el('div', { class: 'meta-small' }, `Judgment: ${formatted.judgment}`));
    }
    wrap.appendChild(mathBox);
    if (formatted.parsed) {
      const details = el('details', { class: 'raw-term-toggle' });
      details.appendChild(el('summary', {}, 'Exact kernel term'));
      details.appendChild(el('pre', { class: 'formula-box' }, rawFormula));
      wrap.appendChild(details);
    }
    return wrap;
  }

  function shortHash(hex) {
    if (!hex || hex.length < 16) return hex || '—';
    return `${hex.slice(0, 12)}…${hex.slice(-8)}`;
  }

  function mount(payload, rootDoc = document, win = window) {
    const vscodeApi = typeof win.acquireVsCodeApi === 'function' ? win.acquireVsCodeApi() : null;
    const trace = payload.trace;
    const receipt = payload.receipt || null;
    const originMode = payload.originMode || (receipt ? 'saved_receipt' : 'raw_trace');
    const rawTraceBinding = payload.rawTraceBinding || null;
    const milestones = computeMilestones(trace);

    let currentStep = Math.max(1, Math.min(trace.steps.length, payload.initialStep || 1));
    let playing = false;
    let speed = 1;
    let timer = null;
    const hiddenIds = new Set();
    let selectedNodeId = null;
    let lastProjection = null;
    let activeView = proofViewsApi && rootDoc.getElementById('proofnet-stage') ? 'proofnet' : 'dag';
    let logicalCoreOnly = true;
    const GENTZEN_SCALES = [55, 65, 80, 100, 115];
    let gentzenScaleIdx = 2; // 80% default so wide trees fit comfortably on standard monitors
    let gentzenManualZoom = false;
    let gentzenDottedStyle = 'vertical'; // 'vertical' (⋮ 𝒟ᵢ) | 'cone' (△ 𝒟ᵢ)
    let gentzenBranchAction = 'drill'; // 'drill' | 'inline'
    let gentzenDrillStack = []; // [{ id, label }]
    const expandedRefs = new Set();
    const expandedCapsules = new Set();

    const svgWrap = rootDoc.getElementById('dag-stage') || rootDoc.getElementById('graph-stage');
    const gentzenStage = rootDoc.getElementById('gentzen-stage');
    const gentzenBreadcrumbs = rootDoc.getElementById('gentzen-breadcrumbs');
    const gentzenDottedSelect = rootDoc.getElementById('gentzen-dotted-style');
    const gentzenBranchSelect = rootDoc.getElementById('gentzen-branch-action');
    const gentzenRefoldBtn = rootDoc.getElementById('btn-gentzen-refold');
    const gentzenScroll = rootDoc.getElementById('gentzen-scroll');
    const proofnetStage = rootDoc.getElementById('proofnet-stage');
    const proofnetWrap = rootDoc.getElementById('proofnet-canvas-wrap');
    const dagStage = rootDoc.getElementById('dag-stage');
    const viewGentzenBtn = rootDoc.getElementById('view-gentzen');
    const viewProofnetBtn = rootDoc.getElementById('view-proofnet');
    const viewDagBtn = rootDoc.getElementById('view-dag');
    const logicalCoreBtn = rootDoc.getElementById('btn-logical-core');
    const zoomControls = rootDoc.getElementById('zoom-controls');
    const emptyHint = rootDoc.getElementById('empty-stage-hint');
    const stepSlider = rootDoc.getElementById('step-slider');
    const stepCounter = rootDoc.getElementById('step-counter');
    const playBtn = rootDoc.getElementById('btn-play');
    const backBtn = rootDoc.getElementById('btn-back');
    const fwdBtn = rootDoc.getElementById('btn-forward');
    const startBtn = rootDoc.getElementById('btn-start');
    const endBtn = rootDoc.getElementById('btn-end');
    const speedSelect = rootDoc.getElementById('speed-select');
    const fitBtn = rootDoc.getElementById('btn-fit');
    const zoomInBtn = rootDoc.getElementById('btn-zoom-in');
    const zoomOutBtn = rootDoc.getElementById('btn-zoom-out');
    const saveBtn = rootDoc.getElementById('btn-save-receipt');
    const milestoneBar = rootDoc.getElementById('milestone-bar');
    const verdictBanner = rootDoc.getElementById('verdict-banner');
    const stepDetailEl = rootDoc.getElementById('step-inspector');
    const nodeDetailEl = rootDoc.getElementById('node-inspector');
    const antecedentEl = rootDoc.getElementById('antecedent-inspector');
    const receiptEl = rootDoc.getElementById('receipt-inspector');
    const statusLive = rootDoc.getElementById('status-live');

    stepSlider.min = '1';
    stepSlider.max = String(trace.steps.length);
    stepSlider.value = String(currentStep);

    if (saveBtn) {
      saveBtn.hidden = !receipt;
    }

    // Build SVG canvas
    const svg = svgEl(
      'svg',
      {
        class: 'selector-canvas',
        role: 'group',
        tabindex: '0',
        'aria-label': 'Selector kernel proof construction DAG. Drag to pan, Ctrl+wheel to zoom.',
      },
      svgWrap
    );
    const edgesLayer = svgEl('g', { class: 'edges-layer' }, svg);
    const nodesLayer = svgEl('g', { class: 'nodes-layer' }, svg);

    // Build Proof-Net SVG canvas
    const netSvg = proofnetWrap
      ? svgEl(
          'svg',
          {
            class: 'selector-canvas proofnet-canvas',
            role: 'group',
            tabindex: '0',
            'aria-label': 'Animated proof-net geometric view. Drag to pan, Ctrl+wheel to zoom.',
          },
          proofnetWrap
        )
      : null;
    const netWiresLayer = netSvg ? svgEl('g', { class: 'net-wires-layer' }, netSvg) : null;
    const netCutLayer = netSvg ? svgEl('g', { class: 'net-cut-layer' }, netSvg) : null;
    const netNodesLayer = netSvg ? svgEl('g', { class: 'net-nodes-layer' }, netSvg) : null;

    let positions = {};
    let bounds = { width: 520, height: 380 };
    let netBounds = { width: 600, height: 380 };
    let layoutAnim = null;
    const nodeGroups = new Map();
    const edgePaths = new Map();

    const reducedMotion = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const now = () => win.performance?.now?.() ?? Date.now();
    const reqFrame = fn => (win.requestAnimationFrame ? win.requestAnimationFrame(fn) : (fn(now() + 1000), 0));
    const cancelFrame = id => {
      if (id !== null && id !== undefined) win.cancelAnimationFrame?.(id);
    };

    function createCameraController(targetSvg, getBounds) {
      let cam = null;
      let manual = false;
      let anim = null;
      let drag = null;
      let didDrag = false;

      function setCam(value) {
        cam = value;
        targetSvg.setAttribute('viewBox', `${value.x} ${value.y} ${value.w} ${value.h}`);
      }

      function moveCam(target, animated = true) {
        cancelFrame(anim);
        if (!cam || reducedMotion() || !animated || !win.requestAnimationFrame) {
          setCam(target);
          return;
        }
        const start = { ...cam };
        const t0 = now();
        function tick(t) {
          const f = Math.min(1, (t - t0) / 240);
          const ease = 1 - (1 - f) ** 3;
          setCam({
            x: start.x + (target.x - start.x) * ease,
            y: start.y + (target.y - start.y) * ease,
            w: start.w + (target.w - start.w) * ease,
            h: start.h + (target.h - start.h) * ease,
          });
          if (f < 1) anim = reqFrame(tick);
        }
        anim = reqFrame(tick);
      }

      function fit(animated = true) {
        manual = false;
        const b = getBounds();
        const rect = targetSvg.getBoundingClientRect?.();
        const aspect = rect?.width && rect?.height ? rect.width / rect.height : 1.45;
        const w = Math.max(b.width + 40, (b.height + 40) * aspect);
        const h = w / aspect;
        moveCam({ x: (b.width - w) / 2, y: (b.height - h) / 2, w, h }, animated);
      }

      function zoom(factor, anchor = null) {
        if (!cam) return;
        manual = true;
        cancelFrame(anim);
        const b = getBounds();
        const minW = Math.max(180, b.width * 0.18);
        const maxW = Math.max(1200, b.width * 4.5);
        const nextW = Math.max(minW, Math.min(maxW, cam.w * factor));
        const actualFactor = nextW / cam.w;
        const pivot = anchor || { x: cam.x + cam.w / 2, y: cam.y + cam.h / 2 };
        setCam({
          x: pivot.x - (pivot.x - cam.x) * actualFactor,
          y: pivot.y - (pivot.y - cam.y) * actualFactor,
          w: cam.w * actualFactor,
          h: cam.h * actualFactor,
        });
      }

      function pt(e) {
        const rect = targetSvg.getBoundingClientRect?.() || { left: 0, top: 0, width: 800, height: 500 };
        const w = rect.width || 800;
        const h = rect.height || 500;
        return {
          x: cam.x + ((e.clientX - rect.left) * cam.w) / w,
          y: cam.y + ((e.clientY - rect.top) * cam.h) / h,
        };
      }

      targetSvg.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !cam) return;
        drag = { x: e.clientX, y: e.clientY, camera: { ...cam } };
        didDrag = false;
      });
      targetSvg.addEventListener('pointermove', e => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) didDrag = true;
        if (!didDrag) return;
        manual = true;
        const rect = targetSvg.getBoundingClientRect?.() || { width: 800, height: 500 };
        setCam({
          ...drag.camera,
          x: drag.camera.x - (dx * drag.camera.w) / (rect.width || 800),
          y: drag.camera.y - (dy * drag.camera.h) / (rect.height || 500),
        });
      });
      const stopDrag = () => {
        drag = null;
      };
      targetSvg.addEventListener('pointerup', stopDrag);
      targetSvg.addEventListener('pointercancel', stopDrag);
      targetSvg.addEventListener(
        'wheel',
        e => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          zoom(e.deltaY > 0 ? 1.18 : 1 / 1.18, pt(e));
        },
        { passive: false }
      );

      return {
        fit,
        zoom,
        hasCamera: () => Boolean(cam),
        isManual: () => manual,
        wasDragged: () => didDrag,
        dispose: () => cancelFrame(anim),
      };
    }

    const dagCam = createCameraController(svg, () => bounds);
    const netCam = netSvg ? createCameraController(netSvg, () => netBounds) : null;

    function applyGentzenScale() {
      if (!gentzenScroll) return;
      const pct = GENTZEN_SCALES[gentzenScaleIdx] || 100;
      gentzenScroll.setAttribute('class', pct === 100 ? '' : `gentzen-scale-${pct}`);
    }

    function autoFitGentzen(force = false) {
      if (!gentzenScroll || (!force && gentzenManualZoom)) return;
      const clientW = gentzenScroll.clientWidth || 0;
      if (!clientW) {
        applyGentzenScale();
        return;
      }
      // Start from comfortable 80% default and step down automatically if the tree overflows.
      let idx = 2;
      gentzenScaleIdx = idx;
      applyGentzenScale();
      while (idx > 0 && (gentzenScroll.scrollWidth || 0) > clientW + 4) {
        idx -= 1;
        gentzenScaleIdx = idx;
        applyGentzenScale();
      }
    }

    const fitCamera = (animated = true) => {
      if (activeView === 'gentzen') {
        gentzenManualZoom = false;
        autoFitGentzen(true);
      } else if (activeView === 'proofnet' && netCam) {
        netCam.fit(animated);
      } else {
        dagCam.fit(animated);
      }
    };
    const zoomCamera = (factor, anchor = null) => {
      if (activeView === 'gentzen') {
        gentzenManualZoom = true;
        gentzenScaleIdx = Math.max(
          0,
          Math.min(GENTZEN_SCALES.length - 1, gentzenScaleIdx + (factor < 1 ? 1 : -1))
        );
        applyGentzenScale();
      } else if (activeView === 'proofnet' && netCam) {
        netCam.zoom(factor, anchor);
      } else {
        dagCam.zoom(factor, anchor);
      }
    };

    function paintGeometry(edges) {
      for (const [id, group] of nodeGroups) {
        const p = positions[id];
        if (p) group.setAttribute('transform', `translate(${p.x} ${p.y})`);
      }
      for (const { edge, pathNode } of edges.values()) {
        const a = positions[edge.from];
        const b = positions[edge.to];
        if (!a || !b) continue;
        const x1 = a.x + 96;
        const x2 = b.x - 96;
        const mid = (x1 + x2) / 2;
        pathNode.setAttribute(
          'd',
          `M ${x1} ${a.y} C ${mid} ${a.y}, ${mid} ${b.y}, ${x2} ${b.y} M ${x2 - 8} ${b.y - 5} L ${x2} ${b.y} L ${x2 - 8} ${b.y + 5}`
        );
      }
    }

    function renderGraph(proj) {
      cancelFrame(layoutAnim);
      const target = layoutGraph(proj.nodes, proj.edges);
      const starts = { ...positions };
      bounds = target;

      const wantedNodes = new Set(proj.nodes.map(n => n.id));
      for (const [id, group] of nodeGroups) {
        if (!wantedNodes.has(id)) {
          group.remove();
          nodeGroups.delete(id);
          delete positions[id];
        }
      }

      for (const node of proj.nodes) {
        let group = nodeGroups.get(node.id);
        if (!group) {
          group = svgEl(
            'g',
            {
              class: 'dag-node',
              role: 'button',
              tabindex: '0',
              'data-node': node.id,
            },
            nodesLayer
          );
          const formatted = formulaApi.formatFormula(node.formula);
          svgEl('rect', { x: -96, y: -28, width: 192, height: 56, rx: 8 }, group);
          const head = svgEl('text', { class: 'node-head', x: 0, y: -7, 'text-anchor': 'middle' }, group);
          head.textContent = `${node.id} · ${shortRule(node.rule)}`;
          const sub = svgEl('text', { class: 'node-formula', x: 0, y: 13, 'text-anchor': 'middle' }, group);
          sub.textContent = truncateFormula(formatted.unicode || node.formula, 27);
          const title = svgEl('title', {}, group);
          title.textContent = `${node.id} · ${shortRule(node.rule)} (${node.rule})\n${formatted.unicode || node.formula}\nKernel term: ${node.formula}`;
          group.addEventListener('click', () => {
            if (dagCam.wasDragged()) return;
            selectedNodeId = node.id;
            renderAll();
          });
          group.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              selectedNodeId = node.id;
              renderAll();
            }
          });
          nodeGroups.set(node.id, group);
          positions[node.id] = starts[node.id] || target.positions[node.id];
        }

        const classes = ['dag-node', `origin-${node.origin}`];
        if (node.isActive) classes.push('active');
        if (node.isActivePremise) classes.push('active-premise');
        if (node.isCommonAntecedent) classes.push('common-antecedent');
        if (node.id === selectedNodeId) classes.push('selected');
        group.setAttribute('class', classes.join(' '));
        group.setAttribute('aria-pressed', String(node.id === selectedNodeId));
      }

      const oldEdges = new Map(edgePaths);
      edgePaths.clear();
      for (const edge of proj.edges) {
        const key = `${edge.from}->${edge.to}`;
        const existing = oldEdges.get(key);
        const pathNode = existing ? existing.pathNode : svgEl('path', { class: 'dag-edge' }, edgesLayer);
        oldEdges.delete(key);
        const cls = ['dag-edge'];
        if (edge.via.length) cls.push('omitted');
        if (edge.active) cls.push('active');
        if (selectedNodeId && (edge.from === selectedNodeId || edge.to === selectedNodeId)) cls.push('related');
        pathNode.setAttribute('class', cls.join(' '));
        edgePaths.set(key, { edge, pathNode });
      }
      for (const obsolete of oldEdges.values()) obsolete.pathNode.remove();

      const t0 = now();
      const duration = reducedMotion() || !win.requestAnimationFrame ? 0 : 260;
      function tick(t) {
        const f = duration ? Math.min(1, (t - t0) / duration) : 1;
        const ease = 1 - (1 - f) ** 3;
        for (const [id, end] of Object.entries(target.positions)) {
          const start = starts[id] || end;
          positions[id] = {
            x: start.x + (end.x - start.x) * ease,
            y: start.y + (end.y - start.y) * ease,
          };
        }
        paintGeometry(edgePaths);
        if (f < 1) layoutAnim = reqFrame(tick);
      }
      layoutAnim = reqFrame(tick);
      if (!dagCam.isManual() || !dagCam.hasCamera()) dagCam.fit(dagCam.hasCamera());
    }

    function renderEmptyStageHint(proj) {
      if (!emptyHint) return;
      clearChildren(emptyHint);
      if (proj.nodes.length > 0) {
        emptyHint.hidden = true;
        return;
      }
      emptyHint.hidden = false;
      const card = el('div', { class: 'input-overview-card' });
      card.appendChild(
        el(
          'h3',
          {},
          `Step ${proj.step} / ${proj.totalSteps} — Checking Input Proofs & Goal`
        )
      );
      card.appendChild(
        el(
          'p',
          { class: 'meta-small' },
          'Press Play, click Forward, or jump to Major proof / New inferences / Verdict to watch the derivation.'
        )
      );
      const labels = { major: 'Major implication (A → B)', minor: 'Minor premise (A)', goal: 'Goal conclusion (B)' };
      for (const inp of trace.inputs || []) {
        const row = el('div', { class: 'input-overview-row' });
        const extra = inp.line_count !== null ? ` · ${inp.line_count} lines` : '';
        row.appendChild(el('div', { class: 'input-overview-role' }, `${labels[inp.role] || inp.role}${extra}`));
        if (inp.conclusion) {
          const mathBox = el('div', { class: 'math-display' });
          renderMathInto(mathBox, inp.conclusion, { display: false, win });
          row.appendChild(mathBox);
        }
        card.appendChild(row);
      }
      emptyHint.appendChild(card);
    }

    function renderGentzenConclusionBtn(node) {
      const conclClasses = ['gentzen-conclusion', `origin-${node.origin}`];
      if (node.isCommonAntecedent) conclClasses.push('common-antecedent');
      if (node.isActive) conclClasses.push('active');
      if (node.id === selectedNodeId) conclClasses.push('selected');

      const conclBtn = el('button', {
        type: 'button',
        class: conclClasses.join(' '),
        'data-node': node.id,
        'aria-pressed': String(node.id === selectedNodeId),
        title: `Inspect ${node.id} (${shortRule(node.rule) || 'axiom'}) in the right panel`,
      });
      renderMathInto(conclBtn, node.formula, { display: false, win });
      conclBtn.addEventListener('click', () => {
        selectedNodeId = node.id;
        renderAll();
      });
      return conclBtn;
    }

    function renderGentzenNode(treeNode) {
      if (!treeNode) return el('div');
      if (treeNode.kind === 'dotted_subproof') {
        const branch = el('div', { class: 'gentzen-dotted-branch', 'data-dotted-branch': treeNode.id });
        const stepWord = treeNode.count === 1 ? 'step' : 'steps';
        const actionHint =
          gentzenBranchAction === 'drill'
            ? `Click to drill into ${treeNode.label} (${treeNode.id})`
            : `Click to expand ${treeNode.label} (${treeNode.id}) inline`;
        const trigger = el('button', {
          type: 'button',
          class: 'gentzen-dotted-trigger',
          'data-capsule': treeNode.id,
          'data-dotted-style': gentzenDottedStyle,
          'data-subproof-label': treeNode.label,
          title: `${treeNode.label}: ${treeNode.count} ${stepWord} (${shortRule(treeNode.node.rule) || 'derivation'}) — ${actionHint}`,
        });

        if (gentzenDottedStyle === 'cone') {
          const coneSvg = svgEl(
            'svg',
            { class: 'gentzen-cone-svg', viewBox: '0 0 116 44', 'aria-hidden': 'true' },
            trigger
          );
          svgEl('polygon', { class: `gentzen-cone-poly origin-${treeNode.node.origin}`, points: '58,3 4,41 112,41' }, coneSvg);
          const lbl = svgEl('text', { class: 'gentzen-cone-title', x: 58, y: 24, 'text-anchor': 'middle' }, coneSvg);
          lbl.textContent = treeNode.label;
          const sub = svgEl('text', { class: 'gentzen-cone-sub', x: 58, y: 36, 'text-anchor': 'middle' }, coneSvg);
          sub.textContent = `${treeNode.count} ${stepWord}`;
        } else {
          trigger.appendChild(el('span', { class: 'gentzen-dotted-label' }, treeNode.label));
          trigger.appendChild(
            el('span', { class: 'gentzen-dotted-meta' }, `${treeNode.count} ${stepWord}`)
          );
          trigger.appendChild(
            el('span', { class: `gentzen-vertical-dots origin-${treeNode.node.origin}`, 'aria-hidden': 'true' })
          );
        }

        trigger.addEventListener('click', () => {
          if (gentzenBranchAction === 'drill') {
            gentzenDrillStack.push({ id: treeNode.id, label: treeNode.label });
            selectedNodeId = treeNode.id;
          } else {
            expandedCapsules.add(treeNode.pathKey);
            gentzenManualZoom = false;
          }
          renderAll();
        });
        branch.appendChild(trigger);
        branch.appendChild(renderGentzenConclusionBtn(treeNode.node));
        return branch;
      }

      if (treeNode.kind === 'ref') {
        const btn = el('button', {
          type: 'button',
          class: 'gentzen-ref-btn',
          'data-ref': treeNode.id,
          title: `Shared derivation ${treeNode.id} — click to ${gentzenBranchAction === 'drill' ? 'drill in' : 'expand inline'}`,
        });
        const mathSpan = el('span', {});
        renderMathInto(mathSpan, treeNode.node.formula, { display: false, win });
        btn.appendChild(mathSpan);
        btn.appendChild(
          el(
            'span',
            { class: 'gentzen-capsule-meta' },
            `↑ ${treeNode.id} (shared · click to ${gentzenBranchAction === 'drill' ? 'drill in' : 'expand'})`
          )
        );
        btn.addEventListener('click', () => {
          if (gentzenBranchAction === 'drill') {
            gentzenDrillStack.push({ id: treeNode.id, label: treeNode.id });
          } else {
            expandedRefs.add(treeNode.pathKey);
          }
          selectedNodeId = treeNode.id;
          renderAll();
        });
        return btn;
      }

      const wrap = el('div', { class: 'gentzen-tree', 'data-gentzen-node': treeNode.id });
      if (treeNode.premises.length) {
        const premRow = el('div', { class: 'gentzen-premises' });
        for (const child of treeNode.premises) {
          premRow.appendChild(renderGentzenNode(child));
        }
        wrap.appendChild(premRow);
      }

      const barRow = el('div', { class: 'gentzen-bar-row' });
      barRow.appendChild(el('span', { class: `gentzen-bar-line${treeNode.premises.length ? '' : ' axiom-bar'}` }));
      const ruleCls = `gentzen-rule-tag origin-${treeNode.node.origin}`;
      barRow.appendChild(
        el(
          'span',
          { class: ruleCls, title: `${treeNode.node.rule || 'axiom'} · step ${treeNode.node.step}` },
          `${shortRule(treeNode.node.rule) || 'Axiom'} · ${treeNode.id}`
        )
      );
      if (treeNode.expandedInline) {
        const refoldOne = el(
          'button',
          {
            type: 'button',
            class: 'gentzen-refold-btn',
            'data-refold-node': treeNode.id,
            title: `Refold ${treeNode.id} back into a dotted sub-derivation`,
          },
          '↩'
        );
        refoldOne.addEventListener('click', () => {
          expandedCapsules.delete(treeNode.pathKey);
          expandedCapsules.delete(treeNode.id);
          renderAll();
        });
        barRow.appendChild(refoldOne);
      }
      wrap.appendChild(barRow);

      wrap.appendChild(renderGentzenConclusionBtn(treeNode.node));
      return wrap;
    }

    function renderGentzenView(proj) {
      if (!gentzenStage || !gentzenScroll || !proofViewsApi) return;
      clearChildren(gentzenScroll);
      if (gentzenBreadcrumbs) clearChildren(gentzenBreadcrumbs);
      if (gentzenDottedSelect) gentzenDottedSelect.value = gentzenDottedStyle;
      if (gentzenBranchSelect) gentzenBranchSelect.value = gentzenBranchAction;
      if (gentzenRefoldBtn) gentzenRefoldBtn.hidden = !(expandedCapsules.size || expandedRefs.size);
      if (proj.nodes.length === 0) {
        if (gentzenBreadcrumbs) {
          gentzenBreadcrumbs.appendChild(
            el('span', {}, `Gentzen derivation · checking inputs (step ${proj.step} / ${proj.totalSteps})`)
          );
        }
        return;
      }

      // Prune drill stack if any drilled line is no longer present at current step.
      gentzenDrillStack = gentzenDrillStack.filter(entry => proj.byId.has(entry.id));
      const drillRoot = gentzenDrillStack.length ? gentzenDrillStack[gentzenDrillStack.length - 1].id : null;
      const rootPick = proofViewsApi.pickGentzenRoots(proj, drillRoot);
      const basePick = proofViewsApi.pickGentzenRoots(proj, null);

      if (gentzenDottedSelect) gentzenDottedSelect.value = gentzenDottedStyle;
      if (gentzenBranchSelect) gentzenBranchSelect.value = gentzenBranchAction;
      if (gentzenRefoldBtn) gentzenRefoldBtn.hidden = !(expandedCapsules.size || expandedRefs.size);

      if (gentzenBreadcrumbs) {
        if (gentzenDrillStack.length > 0) {
          const mainLabel = `Main (${basePick.rootIds.join(', ') || 'active'})`;
          const mainBtn = el('button', { type: 'button', class: 'gentzen-crumb-btn', 'data-crumb': 'main' }, mainLabel);
          mainBtn.addEventListener('click', () => {
            gentzenDrillStack = [];
            renderAll();
          });
          gentzenBreadcrumbs.appendChild(mainBtn);
          gentzenDrillStack.forEach((entry, idx) => {
            gentzenBreadcrumbs.appendChild(el('span', { class: 'gentzen-crumb-sep' }, '›'));
            const isLast = idx === gentzenDrillStack.length - 1;
            const crumbBtn = el(
              'button',
              {
                type: 'button',
                class: `gentzen-crumb-btn${isLast ? ' current' : ''}`,
                'data-crumb': entry.id,
              },
              entry.label === entry.id ? entry.id : `${entry.label} (${entry.id})`
            );
            if (!isLast) {
              crumbBtn.addEventListener('click', () => {
                gentzenDrillStack = gentzenDrillStack.slice(0, idx + 1);
                renderAll();
              });
            }
            gentzenBreadcrumbs.appendChild(crumbBtn);
          });
        } else {
          gentzenBreadcrumbs.appendChild(
            el(
              'span',
              {},
              rootPick.mode === 'antecedent_pair'
                ? `Comparing Major (${rootPick.rootIds[0]}) & Minor (${rootPick.rootIds[1]}) before modus ponens`
                : `Gentzen derivation · ${rootPick.rootIds.join(', ')} (${logicalCoreOnly ? 'Logical core' : 'Full proof'})`
            )
          );
        }
      }

      const stageInner = el('div', { class: 'gentzen-stage-inner' });
      const labelCounter = { next: 1 };
      const opts = { logicalCoreOnly, maxDepth: 2, expandedRefs, expandedCapsules, labelCounter };
      if (rootPick.mode === 'antecedent_pair' && proj.commonAntecedent) {
        const pairWrap = el('div', { class: 'gentzen-pair-wrap' });
        const pairTrees = el('div', { class: 'gentzen-pair-trees' });
        for (const rid of rootPick.rootIds) {
          const tree = proofViewsApi.buildGentzenTree(proj, rid, opts);
          if (tree) pairTrees.appendChild(renderGentzenNode(tree));
        }
        pairWrap.appendChild(pairTrees);
        const bridge = el('div', { class: 'gentzen-cut-bridge' });
        bridge.appendChild(
          el(
            'div',
            { class: 'gentzen-cut-bridge-title' },
            proj.commonAntecedent.matched
              ? 'Common Antecedent Matched — Ready for Modus Ponens (Cut / Detachment)'
              : 'Common Antecedent Mismatch'
          )
        );
        const bridgeMath = el('div', {});
        renderMathInto(bridgeMath, proj.commonAntecedent.formula, { display: false, win });
        bridge.appendChild(bridgeMath);
        pairWrap.appendChild(bridge);
        stageInner.appendChild(pairWrap);
      } else {
        for (const rid of rootPick.rootIds) {
          const tree = proofViewsApi.buildGentzenTree(proj, rid, opts);
          if (tree) stageInner.appendChild(renderGentzenNode(tree));
        }
      }
      gentzenScroll.appendChild(stageInner);
      autoFitGentzen(false);
    }

    function renderProofNetView(proj) {
      if (!netSvg || !netWiresLayer || !netCutLayer || !netNodesLayer || !proofViewsApi) return;
      clearChildren(netWiresLayer);
      clearChildren(netCutLayer);
      clearChildren(netNodesLayer);
      if (proj.nodes.length === 0) return;

      const layout = proofViewsApi.layoutProofNet(proj, { logicalCoreOnly, expandedCapsules });
      netBounds = layout.bounds;

      // 1. Wires (top-to-bottom cubic Bezier proof wires)
      for (const w of layout.wires) {
        const cls = ['net-wire'];
        if (w.omitted) cls.push('omitted');
        if (w.active) cls.push('active');
        if (w.kind === 'conclusion') cls.push('conclusion-wire');
        let d;
        if (w.kind === 'conclusion') {
          d = `M ${w.fromX} ${w.fromY} L ${w.toX} ${w.toY} M ${w.toX - 6} ${w.toY - 7} L ${w.toX} ${w.toY} L ${w.toX + 6} ${w.toY - 7}`;
        } else {
          const midY = (w.fromY + w.toY) / 2;
          d = `M ${w.fromX} ${w.fromY} C ${w.fromX} ${midY}, ${w.toX} ${midY}, ${w.toX} ${w.toY}`;
        }
        svgEl('path', { class: cls.join(' '), d }, netWiresLayer);
        if (w.kind === 'conclusion' && proj.verdictReached && trace.verification.verdict === 'accepted') {
          const lbl = svgEl(
            'text',
            { class: 'node-head', x: w.toX, y: w.toY + 15, 'text-anchor': 'middle' },
            netWiresLayer
          );
          lbl.textContent = 'Accepted (concrete instance)';
        }
      }

      // 2. Contraction / sharing fan-out dots
      for (const dot of layout.contractions) {
        const g = svgEl('g', { class: `net-contraction origin-${dot.origin}` }, netWiresLayer);
        svgEl('line', { x1: dot.x, y1: dot.y - 18, x2: dot.x, y2: dot.y, class: 'net-wire' }, g);
        svgEl('circle', { cx: dot.x, cy: dot.y, r: 5.5 }, g);
        const title = svgEl('title', {}, g);
        title.textContent = `Shared premise ${dot.sourceId} · fans out to ${dot.targets.length} inferences (${dot.targets.join(', ')})`;
      }

      // 3. Girard-style Cut / Detachment Arch
      if (layout.cutArch) {
        const c = layout.cutArch;
        const midX = (c.x1 + c.x2) / 2;
        const archPath = `M ${c.x1} ${c.y1} C ${c.x1} ${c.apexY}, ${c.x2} ${c.apexY}, ${c.x2} ${c.y2}`;
        svgEl('path', { class: `net-cut-arch state-${c.state}`, d: archPath, 'data-cut-arch': c.state }, netCutLayer);
        if (c.modusPonensId) {
          svgEl(
            'path',
            {
              class: `net-cut-drop state-${c.state}`,
              d: `M ${midX} ${c.apexY - 8} C ${midX} ${(c.apexY + c.mpY) / 2}, ${c.mpX} ${(c.apexY + c.mpY) / 2}, ${c.mpX} ${c.mpY}`,
            },
            netCutLayer
          );
        }
        const formatted = formulaApi.formatFormula(c.formula);
        const labelText = `Cut · ${truncateFormula(formatted.unicode || c.formula, 24)}`;
        const pillW = Math.max(104, labelText.length * 6.8 + 18);
        const pillG = svgEl('g', { class: 'net-cut-pill', transform: `translate(${midX} ${c.apexY - 12})` }, netCutLayer);
        svgEl('rect', { x: -pillW / 2, y: -11, width: pillW, height: 22, rx: 11 }, pillG);
        const txt = svgEl('text', { x: 0, y: 4, 'text-anchor': 'middle' }, pillG);
        txt.textContent = labelText;
        const title = svgEl('title', {}, pillG);
        title.textContent = `Common antecedent cut (${c.majorId} ↔ ${c.minorId}): ${formatted.unicode || c.formula}`;
      }

      // 4. Net nodes (lines + clickable syntax capsules)
      for (const n of layout.nodes) {
        if (n.kind === 'capsule') {
          const g = svgEl(
            'g',
            {
              class: 'net-capsule',
              role: 'button',
              tabindex: '0',
              'data-capsule': n.id,
              transform: `translate(${n.x} ${n.y})`,
            },
            netNodesLayer
          );
          svgEl('rect', { x: -n.width / 2, y: -n.height / 2, width: n.width, height: n.height, rx: 14 }, g);
          const lbl = svgEl('text', { x: 0, y: 4, 'text-anchor': 'middle' }, g);
          lbl.textContent = `+${n.count} syntax ${n.count === 1 ? 'step' : 'steps'} (click)`;
          const title = svgEl('title', {}, g);
          title.textContent = `Collapsed syntax lines for ${n.targetId}: ${n.lineIds.join(', ')}\nClick to expand wires.`;
          const expand = () => {
            if (netCam && netCam.wasDragged()) return;
            for (const rid of n.expandRootIds || []) expandedCapsules.add(rid);
            renderAll();
          };
          g.addEventListener('click', expand);
          g.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              expand();
            }
          });
          continue;
        }

        const classes = ['dag-node', `origin-${n.origin}`];
        if (n.isActive) classes.push('active');
        if (n.isActivePremise) classes.push('active-premise');
        if (n.isCommonAntecedent) classes.push('common-antecedent');
        if (n.id === selectedNodeId) classes.push('selected');

        const g = svgEl(
          'g',
          {
            class: classes.join(' '),
            role: 'button',
            tabindex: '0',
            'data-node': n.id,
            'aria-pressed': String(n.id === selectedNodeId),
            transform: `translate(${n.x} ${n.y})`,
          },
          netNodesLayer
        );

        // Classic axiom cap arch on top of 0-premise leaves
        if (n.isAxiom) {
          svgEl(
            'path',
            {
              class: `net-axiom-cap origin-${n.origin}`,
              d: `M ${-n.width / 2 + 24} ${-n.height / 2} C ${-n.width / 2 + 24} ${-n.height / 2 - 14}, ${n.width / 2 - 24} ${-n.height / 2 - 14}, ${n.width / 2 - 24} ${-n.height / 2}`,
            },
            g
          );
        }

        const formatted = formulaApi.formatFormula(n.formula);
        svgEl('rect', { x: -n.width / 2, y: -n.height / 2, width: n.width, height: n.height, rx: 10 }, g);
        const head = svgEl('text', { class: 'node-head', x: 0, y: -8, 'text-anchor': 'middle' }, g);
        head.textContent = `${n.id} · ${shortRule(n.rule)}`;
        const sub = svgEl('text', { class: 'node-formula', x: 0, y: 13, 'text-anchor': 'middle' }, g);
        sub.textContent = truncateFormula(formatted.unicode || n.formula, 30);
        const title = svgEl('title', {}, g);
        title.textContent = `${n.id} · ${shortRule(n.rule)} (${n.rule})\n${formatted.unicode || n.formula}`;
        g.addEventListener('click', () => {
          if (netCam && netCam.wasDragged()) return;
          selectedNodeId = n.id;
          renderAll();
        });
        g.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectedNodeId = n.id;
            renderAll();
          }
        });
      }

      if (netCam && (!netCam.isManual() || !netCam.hasCamera())) {
        netCam.fit(netCam.hasCamera());
      }
    }

    function syncViewPanels() {
      const setTab = (btn, isActive) => {
        if (!btn) return;
        btn.setAttribute('aria-selected', String(isActive));
        btn.setAttribute('class', `view-tab${isActive ? ' active' : ''}`);
      };
      setTab(viewGentzenBtn, activeView === 'gentzen');
      setTab(viewProofnetBtn, activeView === 'proofnet');
      setTab(viewDagBtn, activeView === 'dag');
      if (gentzenStage) gentzenStage.hidden = activeView !== 'gentzen';
      if (proofnetStage) proofnetStage.hidden = activeView !== 'proofnet';
      if (dagStage) dagStage.hidden = activeView !== 'dag';
      if (logicalCoreBtn) {
        logicalCoreBtn.hidden = activeView === 'dag';
        logicalCoreBtn.setAttribute('aria-pressed', String(logicalCoreOnly));
        logicalCoreBtn.textContent = logicalCoreOnly ? 'Logical core' : 'Full proof';
      }
      if (zoomControls) {
        zoomControls.hidden = false;
      }
      applyGentzenScale();
    }

    function setView(nextView) {
      if (!['gentzen', 'proofnet', 'dag'].includes(nextView)) return;
      if (nextView !== 'dag' && !proofViewsApi) return;
      activeView = nextView;
      syncViewPanels();
      if (lastProjection) {
        if (activeView === 'gentzen') renderGentzenView(lastProjection);
        else if (activeView === 'proofnet') {
          renderProofNetView(lastProjection);
          netCam?.fit(false);
        } else {
          renderGraph(lastProjection);
          dagCam.fit(false);
        }
      }
    }

    function setLogicalCore(flag) {
      logicalCoreOnly = Boolean(flag);
      expandedCapsules.clear();
      syncViewPanels();
      if (lastProjection) {
        renderGentzenView(lastProjection);
        renderProofNetView(lastProjection);
      }
    }

    function originLabel() {
      if (originMode === 'live') return 'Live check';
      if (originMode === 'saved_receipt') return 'Saved verification record (offline — kernel not run)';
      return 'Imported trace (offline — kernel not run)';
    }

    function renderBanner(proj) {
      clearChildren(verdictBanner);
      const isLive = originMode === 'live';
      verdictBanner.appendChild(
        el('span', { class: isLive ? 'pill pill-inference' : 'pill pill-minor', 'data-origin': originMode }, originLabel())
      );
      let badgeText = `Step ${proj.step} / ${proj.totalSteps} · ${proj.activeStep.kind.replace(/_/g, ' ')}`;
      let badgeClass = 'badge badge-progress';
      if (proj.verdictReached) {
        const prefix = isLive ? 'Live check: ' : 'Recorded verdict: ';
        if (trace.verification.verdict === 'accepted') {
          badgeText = `${prefix}Accepted after complete literal replay (concrete instance only)`;
          badgeClass = 'badge badge-accepted';
        } else {
          badgeText = `${prefix}Rejected (concrete instance only)${trace.verification.error ? ': ' + trace.verification.error : ''}`;
          badgeClass = 'badge badge-rejected';
        }
      } else if (proj.replayed) {
        badgeText = isLive
          ? 'Live check: Complete literal replay checked (concrete instance only)'
          : 'Recorded step: Complete literal replay checked (concrete instance only)';
        badgeClass = 'badge badge-replay';
      }
      verdictBanner.appendChild(el('span', { class: badgeClass }, badgeText));
      verdictBanner.appendChild(
        el(
          'span',
          { class: 'scope-note' },
          'Scope: concrete_instance_only — replay verifies this concrete Hilbert proof only (not the open uniform PA theorem; creates no PremiseAdmission). Local hashes cannot authenticate external authorship.'
        )
      );
    }

    function renderMilestones(proj) {
      clearChildren(milestoneBar);
      for (const m of milestones) {
        const reached = proj.step >= m.step;
        const current = proj.step === m.step;
        const btn = el(
          'button',
          {
            type: 'button',
            class: `milestone-chip${reached ? ' reached' : ''}${current ? ' current' : ''}`,
            'data-milestone': m.id,
            'data-step': m.step,
          },
          `${m.label} (${m.step})`
        );
        btn.addEventListener('click', () => {
          pause();
          goToStep(m.step);
        });
        milestoneBar.appendChild(btn);
      }
    }

    function renderInferenceRule(proj, rule, premises, conclusionFormula) {
      if (!premises.length || !conclusionFormula) return null;
      const box = el('div', { class: 'inference-box' });
      const premList = el('div', { class: 'inference-premises' });
      for (const p of premises) {
        const row = el('div', { class: 'inference-premise-row' });
        const btn = el('button', { type: 'button', class: 'premise-btn', 'data-premise': p }, p);
        btn.addEventListener('click', () => {
          selectedNodeId = p;
          renderAll();
        });
        row.appendChild(btn);
        const pNode = proj.byId.get(p);
        if (pNode?.formula) {
          const span = el('span', { class: 'premise-math' });
          renderMathInto(span, pNode.formula, { display: false, win });
          row.appendChild(span);
        }
        premList.appendChild(row);
      }
      box.appendChild(premList);
      const bar = el('div', { class: 'inference-bar' });
      bar.appendChild(el('span', { class: 'inference-bar-line' }));
      if (rule) bar.appendChild(el('span', { class: 'inference-bar-rule' }, shortRule(rule)));
      box.appendChild(bar);
      const concl = el('div', { class: 'inference-conclusion' });
      renderMathInto(concl, conclusionFormula, { display: false, win });
      box.appendChild(concl);
      return box;
    }

    function renderStepInspector(proj) {
      clearChildren(stepDetailEl);
      const s = proj.activeStep;
      stepDetailEl.appendChild(el('h3', {}, `Step ${s.step} · ${s.kind.replace(/_/g, ' ')}`));
      stepDetailEl.appendChild(el('p', { class: 'detail-text' }, s.detail));
      if (s.node_id || s.rule) {
        const meta = el('div', { class: 'meta-row' });
        if (s.node_id) meta.appendChild(el('span', { class: 'pill' }, s.node_id));
        if (s.rule) meta.appendChild(el('span', { class: 'pill pill-rule', title: s.rule }, shortRule(s.rule)));
        stepDetailEl.appendChild(meta);
      }
      const infCard = s.premises.length && s.formula ? renderInferenceRule(proj, s.rule, s.premises, s.formula) : null;
      if (infCard) {
        stepDetailEl.appendChild(infCard);
      }
      if (s.formula) {
        stepDetailEl.appendChild(buildFormulaView(s.formula, win));
      }
      if (s.premises.length && !infCard) {
        const wrap = el('div', { class: 'premise-list' });
        wrap.appendChild(el('span', { class: 'label' }, 'Joint premises: '));
        for (const p of s.premises) {
          const btn = el('button', { type: 'button', class: 'premise-btn', 'data-premise': p }, p);
          btn.addEventListener('click', () => {
            selectedNodeId = p;
            renderAll();
          });
          wrap.appendChild(btn);
        }
        stepDetailEl.appendChild(wrap);
      }
    }

    function renderAntecedentInspector(proj) {
      clearChildren(antecedentEl);
      if (!proj.commonAntecedent) {
        antecedentEl.hidden = true;
        return;
      }
      antecedentEl.hidden = false;
      const ca = proj.commonAntecedent;
      antecedentEl.appendChild(
        el('h3', {}, ca.matched ? 'Common Antecedent Matched' : 'Common Antecedent Mismatch')
      );
      antecedentEl.appendChild(buildFormulaView(ca.formula, win));
      antecedentEl.appendChild(
        el(
          'p',
          { class: 'meta-small' },
          `Major th: line:${ca.major_theorem_line} · Minor th: line:${ca.minor_theorem_line} · Major closure: line:${ca.major_closure_line}`
        )
      );
    }

    function renderNodeInspector(proj) {
      clearChildren(nodeDetailEl);
      const activeId =
        selectedNodeId && proj.byId.has(selectedNodeId) ? selectedNodeId : proj.activeStep.node_id;
      const node = activeId ? proj.byId.get(activeId) : null;

      nodeDetailEl.appendChild(el('h3', {}, node ? `Vertex ${node.id}` : 'Selected Vertex'));
      if (!node) {
        nodeDetailEl.appendChild(
          el('p', { class: 'muted' }, 'Step forward or click any proof vertex to inspect its judgment and premises.')
        );
      } else {
        const meta = el('div', { class: 'meta-row' });
        meta.appendChild(el('span', { class: `pill pill-${node.origin}` }, node.origin));
        if (node.rule) meta.appendChild(el('span', { class: 'pill pill-rule', title: node.rule }, shortRule(node.rule)));
        meta.appendChild(el('span', { class: 'pill' }, `step ${node.step}`));
        nodeDetailEl.appendChild(meta);
        const nodeInf = node.premises.length ? renderInferenceRule(proj, node.rule, node.premises, node.formula) : null;
        if (nodeInf) nodeDetailEl.appendChild(nodeInf);
        nodeDetailEl.appendChild(buildFormulaView(node.formula, win));

        const deriv = proj.derivations[node.id];
        if (deriv && deriv.omittedNodes.length) {
          const omitBox = el('div', { class: 'omitted-box' });
          omitBox.appendChild(
            el(
              'p',
              { class: 'meta-small' },
              `Projected through ${deriv.omittedNodes.length} hidden intermediate vertex(es): ${deriv.omittedNodes
                .map(n => n.id)
                .join(', ')}`
            )
          );
          const expandBtn = el(
            'button',
            { type: 'button', class: 'btn-secondary', 'data-action': 'expand-omitted' },
            'Expand original steps'
          );
          expandBtn.addEventListener('click', () => {
            for (const o of deriv.omittedNodes) hiddenIds.delete(o.id);
            renderAll();
          });
          omitBox.appendChild(expandBtn);
          nodeDetailEl.appendChild(omitBox);
        }

        const actions = el('div', { class: 'action-row' });
        const canHide = !proj.pinnedSet.has(node.id) && !proj.hiddenSet.has(node.id);
        const hideBtn = el(
          'button',
          {
            type: 'button',
            class: 'btn-secondary',
            'data-action': 'hide-vertex',
            ...(canHide ? {} : { disabled: 'disabled' }),
          },
          'Hide intermediate vertex'
        );
        hideBtn.addEventListener('click', () => {
          if (!canHide) return;
          hiddenIds.add(node.id);
          try {
            projectStep(trace, currentStep, hiddenIds);
          } catch (err) {
            hiddenIds.delete(node.id);
            if (statusLive) statusLive.textContent = err.message;
            return;
          }
          if (selectedNodeId === node.id) selectedNodeId = null;
          renderAll();
        });
        actions.appendChild(hideBtn);
        if (activeView === 'gentzen' && node.premises.length > 0) {
          const focusBtn = el(
            'button',
            { type: 'button', class: 'btn-secondary', 'data-action': 'focus-gentzen' },
            'Focus subtree in Gentzen'
          );
          focusBtn.addEventListener('click', () => {
            gentzenDrillStack = [{ id: node.id, label: node.id }];
            renderAll();
          });
          actions.appendChild(focusBtn);
        }
        nodeDetailEl.appendChild(actions);
      }

      if (hiddenIds.size > 0) {
        const restoreRow = el('div', { class: 'action-row' });
        const restoreBtn = el(
          'button',
          { type: 'button', class: 'btn-secondary', 'data-action': 'restore-all' },
          `Restore all hidden (${hiddenIds.size})`
        );
        restoreBtn.addEventListener('click', () => {
          hiddenIds.clear();
          renderAll();
        });
        restoreRow.appendChild(restoreBtn);
        nodeDetailEl.appendChild(restoreRow);
      }
    }

    function renderReceiptDrawer() {
      clearChildren(receiptEl);
      const list = el('dl', { class: 'receipt-dl' });
      const addRow = (k, v) => {
        list.appendChild(el('dt', {}, k));
        list.appendChild(el('dd', { title: String(v) }, String(v)));
      };

      const k = trace.kernel;
      addRow('Mode', originLabel());
      addRow('Kernel', `${k.name} ${k.version} (${k.profile})`);
      addRow('Crate', k.crate);
      if (k.git_commit) addRow('Git commit', k.git_commit);
      if (receipt) {
        addRow('Binary SHA-256', shortHash(receipt.kernel_binary.sha256));
        addRow('Exit code', receipt.exit_code);
        addRow('Captured', receipt.captured_at);
        addRow('Trace SHA-256', shortHash(receipt.raw_trace_sha256));
        const bindingStatus = rawTraceBinding?.status || (receipt.raw_trace_utf8 ? 'verified_exact_stdout' : 'legacy_unverifiable');
        addRow(
          'Trace binding',
          bindingStatus === 'verified_exact_stdout'
            ? 'Exact kernel output matches Trace SHA-256 (local integrity only; cannot authenticate external authorship)'
            : 'Unverifiable legacy v1 digest (original kernel output not embedded)'
        );
      } else {
        addRow('Source', 'Imported ask.apply-flat-trace JSON (offline view; no verification record metadata)');
      }

      for (const inp of trace.inputs) {
        const extra = inp.line_count !== null ? `, ${inp.line_count} lines` : '';
        addRow(
          `Input (${inp.role})`,
          `${shortHash(inp.sha256)} · ${inp.bytes} B${extra}`
        );
      }

      if (trace.result) {
        addRow(
          'Result proof',
          `${shortHash(trace.result.sha256)} · ${trace.result.bytes} B, ${trace.result.line_count} lines, ${trace.result.records} records`
        );
      } else {
        addRow('Result proof', 'none (rejected)');
      }

      addRow('Replay checked', String(trace.verification.replay_checked));
      addRow('Scope', trace.verification.scope);
      receiptEl.appendChild(list);
    }

    function renderControls(proj) {
      stepSlider.value = String(proj.step);
      stepCounter.textContent = `Step ${proj.step} / ${proj.totalSteps} (${proj.nodes.length}/${proj.totalNodes} vertices)`;
      playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
      playBtn.setAttribute('aria-pressed', String(playing));
      backBtn.disabled = proj.step <= 1;
      startBtn.disabled = proj.step <= 1;
      fwdBtn.disabled = proj.step >= proj.totalSteps;
      endBtn.disabled = proj.step >= proj.totalSteps;
    }

    function renderAll() {
      const proj = projectStep(trace, currentStep, hiddenIds);
      lastProjection = proj;
      syncViewPanels();
      renderBanner(proj);
      renderMilestones(proj);
      renderControls(proj);
      renderEmptyStageHint(proj);
      if (activeView === 'gentzen') {
        renderGentzenView(proj);
      } else if (activeView === 'proofnet') {
        renderProofNetView(proj);
      } else {
        renderGraph(proj);
      }
      renderStepInspector(proj);
      renderAntecedentInspector(proj);
      renderNodeInspector(proj);
      if (statusLive) {
        statusLive.textContent = `Step ${proj.step} of ${proj.totalSteps}: ${proj.activeStep.detail}`;
      }
      return proj;
    }

    function pause() {
      playing = false;
      if (timer !== null) {
        win.clearInterval(timer);
        timer = null;
      }
      if (lastProjection) renderControls(lastProjection);
    }

    function play() {
      if (playing) return;
      if (currentStep >= trace.steps.length) currentStep = 1;
      playing = true;
      renderAll();
      const intervalMs = Math.max(120, Math.round(BASE_STEP_MS / speed));
      timer = win.setInterval(() => {
        if (currentStep >= trace.steps.length) {
          pause();
          return;
        }
        currentStep += 1;
        gentzenDrillStack = [];
        renderAll();
        if (currentStep >= trace.steps.length) pause();
      }, intervalMs);
    }

    function goToStep(step) {
      currentStep = Math.max(1, Math.min(trace.steps.length, Math.floor(step)));
      gentzenDrillStack = [];
      return renderAll();
    }

    playBtn.addEventListener('click', () => (playing ? pause() : play()));
    backBtn.addEventListener('click', () => {
      pause();
      goToStep(currentStep - 1);
    });
    fwdBtn.addEventListener('click', () => {
      pause();
      goToStep(currentStep + 1);
    });
    startBtn.addEventListener('click', () => {
      pause();
      goToStep(1);
    });
    endBtn.addEventListener('click', () => {
      pause();
      goToStep(trace.steps.length);
    });
    stepSlider.addEventListener('input', () => {
      pause();
      goToStep(Number(stepSlider.value));
    });
    speedSelect.addEventListener('change', () => {
      const next = Number(speedSelect.value);
      speed = next > 0 ? next : 1;
      if (playing) {
        pause();
        play();
      }
    });
    fitBtn.addEventListener('click', () => fitCamera(true));
    zoomInBtn.addEventListener('click', () => zoomCamera(1 / 1.25));
    zoomOutBtn.addEventListener('click', () => zoomCamera(1.25));
    if (viewGentzenBtn) viewGentzenBtn.addEventListener('click', () => setView('gentzen'));
    if (viewProofnetBtn) viewProofnetBtn.addEventListener('click', () => setView('proofnet'));
    if (viewDagBtn) viewDagBtn.addEventListener('click', () => setView('dag'));
    if (logicalCoreBtn) logicalCoreBtn.addEventListener('click', () => setLogicalCore(!logicalCoreOnly));
    if (gentzenDottedSelect) {
      gentzenDottedSelect.addEventListener('change', () => {
        gentzenDottedStyle = gentzenDottedSelect.value === 'cone' ? 'cone' : 'vertical';
        renderAll();
      });
    }
    if (gentzenBranchSelect) {
      gentzenBranchSelect.addEventListener('change', () => {
        gentzenBranchAction = gentzenBranchSelect.value === 'inline' ? 'inline' : 'drill';
        renderAll();
      });
    }
    if (gentzenRefoldBtn) {
      gentzenRefoldBtn.addEventListener('click', () => {
        expandedCapsules.clear();
        expandedRefs.clear();
        renderAll();
      });
    }
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        vscodeApi?.postMessage({ type: 'save_receipt' });
      });
    }

    rootDoc.addEventListener('keydown', e => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (e.key === ' ' && tag !== 'button') {
        e.preventDefault();
        playing ? pause() : play();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        pause();
        goToStep(currentStep + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        pause();
        goToStep(currentStep - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        pause();
        goToStep(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        pause();
        goToStep(trace.steps.length);
      } else if (e.key === '1') {
        setView('proofnet');
      } else if (e.key === '2') {
        setView('gentzen');
      } else if (e.key === '3') {
        setView('dag');
      } else if (e.key === 'c' || e.key === 'C') {
        if (activeView !== 'dag') setLogicalCore(!logicalCoreOnly);
      }
    });

    renderReceiptDrawer();
    renderAll();

    return {
      getState: () => ({
        currentStep,
        totalSteps: trace.steps.length,
        playing,
        speed,
        activeView,
        logicalCoreOnly,
        gentzenDottedStyle,
        gentzenBranchAction,
        gentzenDrillStack: gentzenDrillStack.map(x => ({ ...x })),
        hiddenIds: [...hiddenIds],
        selectedNodeId,
        projection: lastProjection,
      }),
      play,
      pause,
      goToStep,
      setView,
      setLogicalCore,
      setGentzenDottedStyle: style => {
        gentzenDottedStyle = style === 'cone' ? 'cone' : 'vertical';
        if (gentzenDottedSelect) gentzenDottedSelect.value = gentzenDottedStyle;
        renderAll();
      },
      setGentzenBranchAction: action => {
        gentzenBranchAction = action === 'inline' ? 'inline' : 'drill';
        if (gentzenBranchSelect) gentzenBranchSelect.value = gentzenBranchAction;
        renderAll();
      },
      setSpeed: next => {
        speed = next > 0 ? next : 1;
        speedSelect.value = String(speed);
      },
      hideVertex: id => {
        hiddenIds.add(id);
        return renderAll();
      },
      restoreAll: () => {
        hiddenIds.clear();
        return renderAll();
      },
      dispose: () => {
        pause();
        cancelFrame(layoutAnim);
        dagCam.dispose();
        netCam?.dispose();
      },
    };
  }

  window.MRWSelectorPlayback = { mount, projectStep, computeMilestones, layoutGraph };

  const payloadNode = document.getElementById('selector-payload');
  if (payloadNode && payloadNode.textContent) {
    try {
      const parsed = JSON.parse(payloadNode.textContent);
      window.MRWSelectorPlayback.instance = mount(parsed);
    } catch (error) {
      const live = document.getElementById('status-live');
      if (live) live.textContent = `Could not initialize playback: ${error.message}`;
    }
  }
})();
