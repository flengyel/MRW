'use strict';
// Stepwise animated SVG playback for Rust ask-kernel proof-construction traces.
// All formulas, rules, details, and hashes are inserted strictly via textContent.
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MAX_PROJECTED_ROUTES = 20000;
  const BASE_STEP_MS = 900;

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
    if (!rule) return '';
    const idx = rule.indexOf(':');
    return idx >= 0 ? rule.slice(idx + 1) : rule;
  }

  function shortHash(hex) {
    if (!hex || hex.length < 16) return hex || '—';
    return `${hex.slice(0, 12)}…${hex.slice(-8)}`;
  }

  function computeMilestones(trace) {
    const steps = trace.steps || [];
    const milestones = [];
    const first = pred => steps.find(pred);
    const inputStep = first(s => s.kind === 'input');
    if (inputStep) milestones.push({ id: 'inputs', label: 'Inputs', step: inputStep.step });
    const majorStep = first(s => s.kind === 'import' && /^Imported major line\b/.test(s.detail));
    if (majorStep) milestones.push({ id: 'major', label: 'Major proof', step: majorStep.step });
    const minorStep = first(s => s.kind === 'import' && /^Imported minor line\b/.test(s.detail));
    if (minorStep) milestones.push({ id: 'minor', label: 'Minor proof', step: minorStep.step });
    const antecedentStep = first(s => s.kind === 'antecedent_identification');
    if (antecedentStep) milestones.push({ id: 'antecedent', label: 'Common antecedent', step: antecedentStep.step });
    const inferenceStep = first(s => s.kind === 'inference');
    if (inferenceStep) milestones.push({ id: 'inference', label: 'New inferences', step: inferenceStep.step });
    const replayStep = first(s => s.kind === 'literal_replay');
    if (replayStep) milestones.push({ id: 'replay', label: 'Literal replay', step: replayStep.step });
    const verdictStep = first(s => s.kind === 'verdict');
    if (verdictStep) milestones.push({ id: 'verdict', label: 'Verdict', step: verdictStep.step });
    return milestones;
  }

  function projectStep(trace, stepNumber, hiddenSet) {
    const total = trace.steps.length;
    const clamped = Math.max(1, Math.min(total, Math.floor(stepNumber || 1)));
    const prefix = trace.steps.slice(0, clamped);
    const activeStep = prefix[prefix.length - 1];
    const ca = trace.common_antecedent;
    const antecedentReady = Boolean(ca && prefix.some(s => s.kind === 'antecedent_identification'));
    const antecedentNodes = new Set();
    if (antecedentReady) {
      antecedentNodes.add(`line:${ca.major_theorem_line}`);
      antecedentNodes.add(`line:${ca.minor_theorem_line}`);
      antecedentNodes.add(`line:${ca.major_closure_line}`);
    }

    const allNodes = [];
    const byId = new Map();
    const incoming = new Map();
    const outgoing = new Map();

    for (const s of prefix) {
      if (!s.node_id) continue;
      let origin = 'inference';
      if (s.kind === 'import') {
        origin = /^Imported minor line\b/.test(s.detail) ? 'minor' : 'major';
      }
      const node = {
        id: s.node_id,
        step: s.step,
        kind: s.kind,
        origin,
        formula: s.formula || '',
        rule: s.rule || '',
        premises: [...s.premises],
        detail: s.detail,
        isCommonAntecedent: antecedentNodes.has(s.node_id),
        isActive: activeStep.node_id === s.node_id,
        isActivePremise: activeStep.premises.includes(s.node_id),
      };
      allNodes.push(node);
      byId.set(node.id, node);
      incoming.set(node.id, [...s.premises]);
      outgoing.set(node.id, []);
    }

    for (const node of allNodes) {
      for (const p of node.premises) {
        if (outgoing.has(p)) outgoing.get(p).push(node.id);
      }
    }

    const pinned = new Set();
    for (const node of allNodes) {
      if (!incoming.get(node.id).length || !outgoing.get(node.id).length || node.isActive || node.isCommonAntecedent) {
        pinned.add(node.id);
      }
    }

    const hidden = new Set();
    for (const id of hiddenSet) {
      if (byId.has(id) && !pinned.has(id)) hidden.add(id);
    }

    const visibleNodes = allNodes.filter(n => !hidden.has(n.id));
    const visibleIds = new Set(visibleNodes.map(n => n.id));
    const edges = [];
    const edgeKeys = new Set();
    const derivations = {};

    function resolveVisiblePremises(nodeId) {
      const node = byId.get(nodeId);
      const result = new Set();
      const omitted = new Set();
      const stack = [...node.premises];
      const visited = new Set();
      let count = 0;
      while (stack.length) {
        const cur = stack.pop();
        if (visited.has(cur)) continue;
        visited.add(cur);
        if (++count > MAX_PROJECTED_ROUTES) {
          throw new Error('Hiding these vertices exceeds the projected derivation bound.');
        }
        if (visibleIds.has(cur)) {
          result.add(cur);
        } else {
          omitted.add(cur);
          for (const p of byId.get(cur)?.premises || []) stack.push(p);
        }
      }
      return { visible: [...result], omitted: [...omitted] };
    }

    for (const node of visibleNodes) {
      const { visible, omitted } = resolveVisiblePremises(node.id);
      derivations[node.id] = {
        directPremises: node.premises,
        visiblePremises: visible,
        omittedNodes: omitted.map(id => byId.get(id)),
      };
      for (const from of visible) {
        const key = `${from}->${node.id}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        const via = omitted.length && !node.premises.includes(from) ? omitted : [];
        edges.push({
          from,
          to: node.id,
          via,
          active:
            (activeStep.node_id === node.id && activeStep.premises.includes(from)) ||
            (activeStep.kind === 'antecedent_identification' &&
              activeStep.premises.includes(from) &&
              activeStep.premises.includes(node.id)),
        });
      }
    }

    return {
      step: clamped,
      totalSteps: total,
      activeStep,
      nodes: visibleNodes,
      totalNodes: allNodes.length,
      byId,
      edges,
      hidden,
      pinned,
      derivations,
      antecedentReady,
      commonAntecedent: antecedentReady ? ca : null,
      replayed: prefix.some(s => s.kind === 'literal_replay'),
      verdictReached: prefix.some(s => s.kind === 'verdict'),
    };
  }

  function layoutGraph(nodes, edges) {
    const ranks = {};
    const columns = [];
    const incomingByTo = new Map();
    for (const e of edges) {
      if (!incomingByTo.has(e.to)) incomingByTo.set(e.to, []);
      incomingByTo.get(e.to).push(e.from);
    }
    for (const node of nodes) {
      const inc = (incomingByTo.get(node.id) || []).map(id => ranks[id]).filter(r => r !== undefined);
      const rank = inc.length ? Math.max(...inc) + 1 : 0;
      ranks[node.id] = rank;
      (columns[rank] ||= []).push(node);
    }

    const originOrder = { major: 0, inference: 1, minor: 2 };
    for (const col of columns) {
      col.sort((a, b) => {
        const oa = originOrder[a.origin] ?? 1;
        const ob = originOrder[b.origin] ?? 1;
        if (oa !== ob) return oa - ob;
        return a.step - b.step;
      });
    }

    const colSpacing = 250;
    const rowSpacing = 82;
    const maxColLen = columns.reduce((m, c) => Math.max(m, c ? c.length : 0), 1);
    const height = Math.max(360, maxColLen * rowSpacing + 60);
    const positions = {};

    columns.forEach((col, rank) => {
      if (!col) return;
      col.forEach((node, idx) => {
        positions[node.id] = {
          x: rank * colSpacing + 130,
          y: ((idx + 0.5) * height) / col.length,
        };
      });
    });

    return {
      positions,
      width: Math.max(460, Math.max(1, columns.length) * colSpacing + 40),
      height,
    };
  }

  function mount(payload, rootDoc = document, win = window) {
    const vscodeApi = typeof win.acquireVsCodeApi === 'function' ? win.acquireVsCodeApi() : null;
    const trace = payload.trace;
    const receipt = payload.receipt || null;
    const milestones = computeMilestones(trace);

    let currentStep = Math.max(1, Math.min(trace.steps.length, payload.initialStep || 1));
    let playing = false;
    let speed = 1;
    let timer = null;
    const hiddenIds = new Set();
    let selectedNodeId = null;
    let lastProjection = null;

    const svgWrap = rootDoc.getElementById('graph-stage');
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

    let positions = {};
    let bounds = { width: 520, height: 380 };
    let camera = null;
    let manualCamera = false;
    let layoutAnim = null;
    let cameraAnim = null;
    let dragging = null;
    let dragged = false;
    const nodeGroups = new Map();
    const edgePaths = new Map();

    const reducedMotion = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const now = () => win.performance?.now?.() ?? Date.now();
    const reqFrame = fn => (win.requestAnimationFrame ? win.requestAnimationFrame(fn) : (fn(now() + 1000), 0));
    const cancelFrame = id => {
      if (id !== null && id !== undefined) win.cancelAnimationFrame?.(id);
    };

    function setCamera(value) {
      camera = value;
      svg.setAttribute('viewBox', `${value.x} ${value.y} ${value.w} ${value.h}`);
    }

    function moveCamera(target, animated = true) {
      cancelFrame(cameraAnim);
      if (!camera || reducedMotion() || !animated || !win.requestAnimationFrame) {
        setCamera(target);
        return;
      }
      const start = { ...camera };
      const t0 = now();
      function tick(t) {
        const f = Math.min(1, (t - t0) / 240);
        const ease = 1 - (1 - f) ** 3;
        setCamera({
          x: start.x + (target.x - start.x) * ease,
          y: start.y + (target.y - start.y) * ease,
          w: start.w + (target.w - start.w) * ease,
          h: start.h + (target.h - start.h) * ease,
        });
        if (f < 1) cameraAnim = reqFrame(tick);
      }
      cameraAnim = reqFrame(tick);
    }

    function fitCamera(animated = true) {
      manualCamera = false;
      const rect = svg.getBoundingClientRect?.();
      const aspect = rect?.width && rect?.height ? rect.width / rect.height : 1.45;
      const w = Math.max(bounds.width + 40, (bounds.height + 40) * aspect);
      const h = w / aspect;
      moveCamera({ x: (bounds.width - w) / 2, y: (bounds.height - h) / 2, w, h }, animated);
    }

    function zoomCamera(factor, anchor = null) {
      if (!camera) return;
      manualCamera = true;
      cancelFrame(cameraAnim);
      const minW = Math.max(180, bounds.width * 0.18);
      const maxW = Math.max(1200, bounds.width * 4.5);
      const nextW = Math.max(minW, Math.min(maxW, camera.w * factor));
      const actualFactor = nextW / camera.w;
      const pivot = anchor || { x: camera.x + camera.w / 2, y: camera.y + camera.h / 2 };
      setCamera({
        x: pivot.x - (pivot.x - camera.x) * actualFactor,
        y: pivot.y - (pivot.y - camera.y) * actualFactor,
        w: camera.w * actualFactor,
        h: camera.h * actualFactor,
      });
    }

    function svgPoint(e) {
      const rect = svg.getBoundingClientRect?.() || { left: 0, top: 0, width: 800, height: 500 };
      const w = rect.width || 800;
      const h = rect.height || 500;
      return {
        x: camera.x + ((e.clientX - rect.left) * camera.w) / w,
        y: camera.y + ((e.clientY - rect.top) * camera.h) / h,
      };
    }

    svg.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !camera) return;
      dragging = { x: e.clientX, y: e.clientY, camera: { ...camera } };
      dragged = false;
    });
    svg.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - dragging.x;
      const dy = e.clientY - dragging.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragged = true;
      if (!dragged) return;
      manualCamera = true;
      const rect = svg.getBoundingClientRect?.() || { width: 800, height: 500 };
      setCamera({
        ...dragging.camera,
        x: dragging.camera.x - (dx * dragging.camera.w) / (rect.width || 800),
        y: dragging.camera.y - (dy * dragging.camera.h) / (rect.height || 500),
      });
    });
    const endDrag = () => {
      dragging = null;
    };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
    svg.addEventListener(
      'wheel',
      e => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        zoomCamera(e.deltaY > 0 ? 1.18 : 1 / 1.18, svgPoint(e));
      },
      { passive: false }
    );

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
          svgEl('rect', { x: -96, y: -28, width: 192, height: 56, rx: 8 }, group);
          const head = svgEl('text', { class: 'node-head', x: 0, y: -7, 'text-anchor': 'middle' }, group);
          head.textContent = `${node.id} · ${shortRule(node.rule)}`;
          const sub = svgEl('text', { class: 'node-formula', x: 0, y: 13, 'text-anchor': 'middle' }, group);
          sub.textContent = truncateFormula(node.formula, 27);
          const title = svgEl('title', {}, group);
          title.textContent = `${node.id} (${node.rule})\n${node.formula}`;
          group.addEventListener('click', () => {
            if (dragged) return;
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
      if (!manualCamera || !camera) fitCamera(Boolean(camera));
    }

    function renderBanner(proj) {
      clearChildren(verdictBanner);
      let badgeText = `Step ${proj.step} / ${proj.totalSteps} · ${proj.activeStep.kind.replace(/_/g, ' ')}`;
      let badgeClass = 'badge badge-progress';
      if (proj.verdictReached) {
        if (trace.verification.verdict === 'accepted') {
          badgeText = 'Accepted after complete literal replay (concrete instance only)';
          badgeClass = 'badge badge-accepted';
        } else {
          badgeText = `Rejected (concrete instance only)${trace.verification.error ? ': ' + trace.verification.error : ''}`;
          badgeClass = 'badge badge-rejected';
        }
      } else if (proj.replayed) {
        badgeText = 'Complete literal replay checked (concrete instance only)';
        badgeClass = 'badge badge-replay';
      }
      verdictBanner.appendChild(el('span', { class: badgeClass }, badgeText));
      verdictBanner.appendChild(
        el(
          'span',
          { class: 'scope-note' },
          'Scope: concrete_instance_only — replay verifies this concrete Hilbert proof only (not the open uniform PA theorem; creates no PremiseAdmission).'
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

    function renderStepInspector(proj) {
      clearChildren(stepDetailEl);
      const s = proj.activeStep;
      stepDetailEl.appendChild(el('h3', {}, `Step ${s.step} · ${s.kind.replace(/_/g, ' ')}`));
      stepDetailEl.appendChild(el('p', { class: 'detail-text' }, s.detail));
      if (s.node_id || s.rule) {
        const meta = el('div', { class: 'meta-row' });
        if (s.node_id) meta.appendChild(el('span', { class: 'pill' }, s.node_id));
        if (s.rule) meta.appendChild(el('span', { class: 'pill pill-rule' }, s.rule));
        stepDetailEl.appendChild(meta);
      }
      if (s.formula) {
        stepDetailEl.appendChild(el('pre', { class: 'formula-box' }, s.formula));
      }
      if (s.premises.length) {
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
      antecedentEl.appendChild(el('pre', { class: 'formula-box' }, ca.formula));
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
          el('p', { class: 'muted' }, 'Step forward or click any proof vertex to inspect its formula and premises.')
        );
      } else {
        const meta = el('div', { class: 'meta-row' });
        meta.appendChild(el('span', { class: `pill pill-${node.origin}` }, node.origin));
        if (node.rule) meta.appendChild(el('span', { class: 'pill pill-rule' }, node.rule));
        meta.appendChild(el('span', { class: 'pill' }, `step ${node.step}`));
        nodeDetailEl.appendChild(meta);
        nodeDetailEl.appendChild(el('pre', { class: 'formula-box' }, node.formula));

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
        const canHide = !proj.pinned.has(node.id) && !proj.hidden.has(node.id);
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
      addRow('Kernel', `${k.name} ${k.version} (${k.profile})`);
      addRow('Crate', k.crate);
      if (k.git_commit) addRow('Git commit', k.git_commit);
      if (receipt) {
        addRow('Binary SHA-256', shortHash(receipt.kernel_binary.sha256));
        addRow('Exit code', receipt.exit_code);
        addRow('Captured', receipt.captured_at);
        addRow('Raw trace SHA-256', shortHash(receipt.raw_trace_sha256));
      } else {
        addRow('Source', 'Raw ask.apply-flat-trace JSON (offline view)');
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
      renderBanner(proj);
      renderMilestones(proj);
      renderControls(proj);
      renderGraph(proj);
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
        renderAll();
        if (currentStep >= trace.steps.length) pause();
      }, intervalMs);
    }

    function goToStep(step) {
      currentStep = Math.max(1, Math.min(trace.steps.length, Math.floor(step)));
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
        hiddenIds: [...hiddenIds],
        selectedNodeId,
        projection: lastProjection,
      }),
      play,
      pause,
      goToStep,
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
        cancelFrame(cameraAnim);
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
