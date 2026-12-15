'use strict';
// Isomorphic pure builders for Gentzen derivation trees and animated top-to-bottom
// proof-net geometric layouts over ask.apply-flat-trace v1 projections.
// Runs in both Node tests and the nonce-CSP playback webview.
(root => {
  const MAX_TREE_NODES = 160;
  const MAX_CLOSURE_STEPS = 4096;

  function classifyLineRole(node) {
    if (!node) return 'syntax';
    const f = String(node.formula || '').trim();
    const r = String(node.rule || '').trim();
    if (/^(th|sentence)\(/.test(f)) return 'theorem';
    if (/(modus_ponens|eq_refl|pa_induction|sentence|axiom|prop_|quant_|ind_)/.test(r)) return 'theorem';
    return 'syntax';
  }

  const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

  function formatSubproofLabel(index) {
    const digits = String(Math.max(1, index))
      .split('')
      .map(d => SUBSCRIPT_DIGITS[Number(d)] || d)
      .join('');
    return `𝒟${digits}`;
  }

  function collectSubproofClosure(proj, startId) {
    const start = proj.byId.get(startId);
    if (!start) return { count: 0, lineIds: [] };
    const seen = new Set();
    const stack = [startId];
    let guard = 0;
    while (stack.length && ++guard <= MAX_CLOSURE_STEPS) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      const n = proj.byId.get(id);
      if (!n) continue;
      seen.add(id);
      for (const p of n.premises || []) {
        if (!seen.has(p)) stack.push(p);
      }
    }
    const lineIds = [...seen].sort((a, b) => (proj.byId.get(a)?.step || 0) - (proj.byId.get(b)?.step || 0));
    return { count: lineIds.length, lineIds };
  }

  function collectSyntaxClosure(proj, startId) {
    const start = proj.byId.get(startId);
    if (!start) return { count: 0, lineIds: [] };
    const seen = new Set();
    const stack = [startId];
    let guard = 0;
    while (stack.length && ++guard <= MAX_CLOSURE_STEPS) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      const n = proj.byId.get(id);
      if (!n || classifyLineRole(n) === 'theorem') continue;
      seen.add(id);
      for (const p of n.premises || []) {
        if (!seen.has(p)) stack.push(p);
      }
    }
    const lineIds = [...seen].sort((a, b) => (proj.byId.get(a)?.step || 0) - (proj.byId.get(b)?.step || 0));
    return { count: lineIds.length, lineIds };
  }

  function pickGentzenRoots(proj, drillRootId = null) {
    if (!proj || !proj.nodes || !proj.nodes.length) {
      return { mode: 'empty', rootIds: [], followingDrill: false };
    }
    if (drillRootId && proj.byId.has(drillRootId)) {
      return { mode: 'single', rootIds: [drillRootId], followingDrill: true };
    }
    const s = proj.activeStep;
    if (s && s.kind === 'antecedent_identification' && proj.commonAntecedent) {
      const majorId = `line:${proj.commonAntecedent.major_theorem_line}`;
      const minorId = `line:${proj.commonAntecedent.minor_theorem_line}`;
      const pair = [majorId, minorId].filter(id => proj.byId.has(id));
      if (pair.length === 2) {
        return { mode: 'antecedent_pair', rootIds: pair, followingDrill: false };
      }
    }
    if (s && s.node_id && proj.byId.has(s.node_id)) {
      return { mode: 'single', rootIds: [s.node_id], followingDrill: false };
    }
    if (s && Array.isArray(s.premises) && s.premises.length) {
      const valid = s.premises.filter(id => proj.byId.has(id));
      if (valid.length === 1) return { mode: 'single', rootIds: valid, followingDrill: false };
      if (valid.length > 1) return { mode: 'multi', rootIds: valid, followingDrill: false };
    }
    for (let i = proj.nodes.length - 1; i >= 0; i--) {
      if (classifyLineRole(proj.nodes[i]) === 'theorem') {
        return { mode: 'single', rootIds: [proj.nodes[i].id], followingDrill: false };
      }
    }
    return { mode: 'single', rootIds: [proj.nodes[proj.nodes.length - 1].id], followingDrill: false };
  }

  function buildGentzenTree(
    proj,
    rootId,
    {
      logicalCoreOnly = true,
      maxDepth = 2,
      expandedRefs = null,
      expandedCapsules = null,
      maxNodes = MAX_TREE_NODES,
      labelCounter = null,
    } = {}
  ) {
    const refExpanded = expandedRefs instanceof Set ? expandedRefs : new Set(expandedRefs || []);
    const capExpanded = expandedCapsules instanceof Set ? expandedCapsules : new Set(expandedCapsules || []);
    const counter = labelCounter || { next: 1 };
    const renderedOnce = new Set();
    let count = 0;

    function walk(id, depth, parentIsTheorem, pathKey, localDepthLimit) {
      const node = proj.byId.get(id);
      if (!node) return null;
      const hasPremises = Array.isArray(node.premises) && node.premises.length > 0;
      const isExpandedInline = capExpanded.has(pathKey) || capExpanded.has(id);

      // In Logical Core mode, fold pure syntax premises directly under theorem rules into dotted sub-derivations.
      if (
        depth > 0 &&
        logicalCoreOnly &&
        parentIsTheorem &&
        classifyLineRole(node) === 'syntax' &&
        !isExpandedInline
      ) {
        const closure = collectSyntaxClosure(proj, id);
        return {
          kind: 'dotted_subproof',
          id,
          pathKey,
          label: formatSubproofLabel(counter.next++),
          isSyntaxOnly: true,
          node,
          count: closure.count,
          lineIds: closure.lineIds,
        };
      }

      // Depth-bound deeper sub-derivations into paper-style dotted sub-derivations (𝒟₁, 𝒟₂, …)
      // so wide derivations always stay readable on standard monitors.
      if (depth >= localDepthLimit && hasPremises && !isExpandedInline) {
        const closure = collectSubproofClosure(proj, id);
        return {
          kind: 'dotted_subproof',
          id,
          pathKey,
          label: formatSubproofLabel(counter.next++),
          isSyntaxOnly: classifyLineRole(node) === 'syntax',
          node,
          count: closure.count,
          lineIds: closure.lineIds,
        };
      }

      // Deduplicate shared DAG lines after their first expansion, with click-to-expand.
      if (depth > 0 && renderedOnce.has(id) && !refExpanded.has(pathKey)) {
        return {
          kind: 'ref',
          id,
          pathKey,
          node,
        };
      }

      if (++count > maxNodes) {
        return {
          kind: 'ref',
          id,
          pathKey,
          node,
          truncated: true,
        };
      }

      renderedOnce.add(id);
      const isTheorem = classifyLineRole(node) === 'theorem';
      const nextDepthLimit = isExpandedInline ? depth + Math.max(1, maxDepth) : localDepthLimit;
      const premises = [];
      const rawPremises = node.premises || [];
      for (let i = 0; i < rawPremises.length; i++) {
        const pid = rawPremises[i];
        const child = walk(pid, depth + 1, isTheorem, `${pathKey}>${i}:${pid}`, nextDepthLimit);
        if (child) premises.push(child);
      }

      return {
        kind: 'rule',
        id,
        pathKey,
        node,
        role: isTheorem ? 'theorem' : 'syntax',
        expandedInline: depth > 0 && isExpandedInline,
        premises,
      };
    }

    return walk(rootId, 0, false, `root:${rootId}`, Math.max(1, maxDepth));
  }

  function layoutProofNet(
    proj,
    {
      logicalCoreOnly = true,
      expandedCapsules = null,
    } = {}
  ) {
    const capExpanded = expandedCapsules instanceof Set ? expandedCapsules : new Set(expandedCapsules || []);
    if (!proj || !proj.nodes || !proj.nodes.length) {
      return {
        nodes: [],
        contractions: [],
        wires: [],
        cutArch: null,
        bounds: { width: 560, height: 360 },
      };
    }

    const ca = proj.commonAntecedent;
    const theoremIds = new Set(proj.nodes.filter(n => classifyLineRole(n) === 'theorem').map(n => n.id));
    const hasAnyTheorem = theoremIds.size > 0;

    // Determine which literal lines are shown directly as net nodes vs folded into syntax capsules.
    const keptLineIds = new Set();
    if (!logicalCoreOnly || !hasAnyTheorem) {
      for (const n of proj.nodes) keptLineIds.add(n.id);
    } else {
      for (const n of proj.nodes) {
        if (
          classifyLineRole(n) === 'theorem' ||
          n.isActive ||
          n.isCommonAntecedent ||
          capExpanded.has(n.id)
        ) {
          keptLineIds.add(n.id);
        }
      }
      // If a capsule was expanded, include its full syntax closure so every expanded premise is visible.
      for (const expId of capExpanded) {
        const closure = collectSyntaxClosure(proj, expId);
        for (const cid of closure.lineIds) {
          if (proj.byId.has(cid)) keptLineIds.add(cid);
        }
      }
      // Also keep immediate premises of active syntax step so stepping stays clear.
      if (proj.activeStep?.node_id && proj.byId.has(proj.activeStep.node_id)) {
        const activeNode = proj.byId.get(proj.activeStep.node_id);
        if (classifyLineRole(activeNode) === 'syntax') {
          for (const p of activeNode.premises || []) {
            if (proj.byId.has(p)) keptLineIds.add(p);
          }
        }
      }
    }

    // Build net nodes (lines + syntax capsules attached to kept lines).
    const netNodes = [];
    const netById = new Map();
    const rawLinks = []; // { fromId, toId, active, omitted }
    const linkSeen = new Set();

    const addLink = (fromId, toId, active, omitted) => {
      const key = `${fromId}->${toId}`;
      if (linkSeen.has(key)) return;
      linkSeen.add(key);
      rawLinks.push({ id: key, fromId, toId, active: Boolean(active), omitted: Boolean(omitted) });
    };

    for (const n of proj.nodes) {
      if (!keptLineIds.has(n.id)) continue;
      const item = {
        id: n.id,
        kind: 'line',
        role: classifyLineRole(n),
        origin: n.origin,
        node: n,
        formula: n.formula,
        rule: n.rule,
        isActive: n.isActive,
        isActivePremise: n.isActivePremise,
        isCommonAntecedent: n.isCommonAntecedent,
        isAxiom: n.premises.length === 0,
        step: n.step,
        width: 214,
        height: 60,
      };
      netNodes.push(item);
      netById.set(item.id, item);
    }

    // Connect kept nodes; collapse unkept syntax premise subtrees into clickable capsules.
    const capsuleByTarget = new Map();
    const lineItems = [...netNodes];
    for (const item of lineItems) {
      const n = item.node;
      const collapsedSyntaxRoots = [];
      for (const p of n.premises || []) {
        if (keptLineIds.has(p)) {
          addLink(p, n.id, proj.activeStep.node_id === n.id && proj.activeStep.premises.includes(p), false);
        } else if (proj.byId.has(p)) {
          collapsedSyntaxRoots.push(p);
        }
      }
      if (collapsedSyntaxRoots.length) {
        const allLines = new Set();
        for (const r of collapsedSyntaxRoots) {
          const c = collectSyntaxClosure(proj, r);
          for (const lid of c.lineIds) allLines.add(lid);
        }
        const sortedIds = [...allLines].sort((a, b) => (proj.byId.get(a)?.step || 0) - (proj.byId.get(b)?.step || 0));
        const capId = `capsule:${n.id}`;
        const cap = {
          id: capId,
          kind: 'capsule',
          role: 'syntax',
          origin: n.origin,
          targetId: n.id,
          expandRootIds: collapsedSyntaxRoots,
          count: sortedIds.length,
          lineIds: sortedIds,
          formula: '',
          rule: `${sortedIds.length} syntax ${sortedIds.length === 1 ? 'step' : 'steps'}`,
          isActive: false,
          isActivePremise: false,
          isCommonAntecedent: false,
          isAxiom: true,
          step: (proj.byId.get(sortedIds[0])?.step || n.step) - 0.5,
          width: 172,
          height: 44,
        };
        capsuleByTarget.set(n.id, cap);
        netNodes.push(cap);
        netById.set(capId, cap);
        addLink(capId, n.id, false, true);
      }
    }

    // Compute in/out adjacency among netNodes.
    const incoming = new Map(netNodes.map(n => [n.id, []]));
    const outgoing = new Map(netNodes.map(n => [n.id, []]));
    for (const l of rawLinks) {
      if (incoming.has(l.toId) && outgoing.has(l.fromId)) {
        incoming.get(l.toId).push(l.fromId);
        outgoing.get(l.fromId).push(l.toId);
      }
    }

    // Top-to-bottom rank (longest path from top leaves/axioms).
    const rank = new Map();
    const sortedForRank = [...netNodes].sort((a, b) => a.step - b.step);
    for (const n of sortedForRank) {
      const inc = incoming.get(n.id) || [];
      let r = 0;
      for (const p of inc) {
        r = Math.max(r, (rank.get(p) ?? 0) + 1);
      }
      rank.set(n.id, r);
    }

    // Align major/minor theorem pair onto the same horizontal row when both exist and feed modus ponens
    // (makes the Girard-style cut arch horizontal, crisp, and symmetrical!).
    let majorId = ca ? `line:${ca.major_theorem_line}` : null;
    let minorId = ca ? `line:${ca.minor_theorem_line}` : null;
    if (majorId && minorId && netById.has(majorId) && netById.has(minorId)) {
      const rMaj = rank.get(majorId) ?? 0;
      const rMin = rank.get(minorId) ?? 0;
      const commonRank = Math.max(rMaj, rMin);
      rank.set(majorId, commonRank);
      rank.set(minorId, commonRank);
      // Re-propagate downstream ranks from major/minor.
      for (const n of sortedForRank) {
        const inc = incoming.get(n.id) || [];
        let r = rank.get(n.id) ?? 0;
        for (const p of inc) {
          r = Math.max(r, (rank.get(p) ?? 0) + 1);
        }
        rank.set(n.id, r);
      }
    }

    const columnsByRank = new Map();
    for (const n of netNodes) {
      const r = rank.get(n.id) ?? 0;
      n.rank = r;
      n.isConclusion = (outgoing.get(n.id) || []).length === 0;
      if (!columnsByRank.has(r)) columnsByRank.set(r, []);
      columnsByRank.get(r).push(n);
    }

    const originWeight = o => (o === 'major' ? 0 : o === 'inference' ? 1 : 2);
    const maxRank = Math.max(0, ...columnsByRank.keys());
    const colGap = 248;
    const rowGap = 118;
    const padX = 140;
    const padY = 74;

    let maxRowWidth = 0;
    const rowLists = [];
    for (let r = 0; r <= maxRank; r++) {
      const list = columnsByRank.get(r) || [];
      list.sort((a, b) => {
        const ow = originWeight(a.origin) - originWeight(b.origin);
        if (ow !== 0) return ow;
        return a.step - b.step;
      });
      rowLists.push(list);
      maxRowWidth = Math.max(maxRowWidth, Math.max(1, list.length) * colGap);
    }

    const totalWidth = Math.max(600, maxRowWidth + padX * 2);
    for (let r = 0; r <= maxRank; r++) {
      const list = rowLists[r];
      const span = (list.length - 1) * colGap;
      const startX = totalWidth / 2 - span / 2;
      const y = padY + r * rowGap;
      list.forEach((n, idx) => {
        n.x = startX + idx * colGap;
        n.y = y;
      });
    }

    // Explicit fan-out / contraction junctions for any visible node with 2+ consumers.
    const contractions = [];
    const contractionBySource = new Map();
    for (const n of netNodes) {
      const targets = outgoing.get(n.id) || [];
      if (targets.length >= 2) {
        const dot = {
          id: `fanout:${n.id}`,
          sourceId: n.id,
          x: n.x,
          y: n.y + n.height / 2 + 18,
          targets: [...targets],
          origin: n.origin,
        };
        contractions.push(dot);
        contractionBySource.set(n.id, dot);
      }
    }

    // Build top-to-bottom proof wires.
    const wires = [];
    for (const l of rawLinks) {
      const a = netById.get(l.fromId);
      const b = netById.get(l.toId);
      if (!a || !b) continue;
      const fan = contractionBySource.get(a.id);
      const fromX = fan ? fan.x : a.x;
      const fromY = fan ? fan.y : a.y + a.height / 2;
      const toX = b.x;
      const toY = b.y - b.height / 2;
      wires.push({
        id: l.id,
        fromId: a.id,
        toId: b.id,
        fromX,
        fromY,
        toX,
        toY,
        viaContraction: Boolean(fan),
        active: l.active,
        omitted: l.omitted,
        kind: 'wire',
      });
    }

    // Build Girard-style Cut / Detachment Arch when common antecedent is visible.
    let cutArch = null;
    if (proj.antecedentVisible && ca && majorId && minorId && netById.has(majorId) && netById.has(minorId)) {
      const maj = netById.get(majorId);
      const min = netById.get(minorId);
      const mpNode = proj.nodes.find(n => n.origin === 'inference' && /modus_ponens/.test(n.rule || ''));
      const mpNet = mpNode ? netById.get(mpNode.id) : null;
      let state = ca.matched ? 'matched' : 'mismatch';
      if (ca.matched && mpNet) state = 'detached';
      if (ca.matched && proj.replayed && proj.verification?.verdict === 'accepted') state = 'accepted';
      const x1 = maj.x + maj.width / 2 - 14;
      const y1 = maj.y + maj.height / 2;
      const x2 = min.x - min.width / 2 + 14;
      const y2 = min.y + min.height / 2;
      const apexY = Math.max(y1, y2) + 34;
      cutArch = {
        majorId,
        minorId,
        modusPonensId: mpNet ? mpNet.id : null,
        formula: ca.formula,
        matched: Boolean(ca.matched),
        x1,
        y1,
        x2,
        y2,
        apexY,
        mpX: mpNet ? mpNet.x : (x1 + x2) / 2,
        mpY: mpNet ? mpNet.y - mpNet.height / 2 : apexY + 24,
        state,
      };
    }

    // Add downward conclusion exit wires for final proved conclusion(s).
    const conclusionNodes = netNodes.filter(n => n.kind === 'line' && n.isConclusion);
    const bottomY = padY + maxRank * rowGap + 74;
    for (const c of conclusionNodes) {
      wires.push({
        id: `conclusion:${c.id}`,
        fromId: c.id,
        toId: null,
        fromX: c.x,
        fromY: c.y + c.height / 2,
        toX: c.x,
        toY: c.y + c.height / 2 + 34,
        viaContraction: false,
        active: Boolean(proj.replayed || proj.verdictReached),
        omitted: false,
        kind: 'conclusion',
      });
    }

    return {
      nodes: netNodes,
      contractions,
      wires,
      cutArch,
      bounds: {
        width: totalWidth,
        height: Math.max(360, bottomY + 34),
      },
    };
  }

  const api = {
    formatSubproofLabel,
    classifyLineRole,
    collectSubproofClosure,
    collectSyntaxClosure,
    pickGentzenRoots,
    buildGentzenTree,
    layoutProofNet,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MRWSelectorProofViews = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
