'use strict';
// Isomorphic pure projection and layered DAG layout for ask.apply-flat-trace v1.
// Runs in both Node (selectorTrace.js) and the nonce-CSP playback webview (selectorPlayback.js).
(root => {
  const MAX_PROJECTED_ROUTES = 20000;

  function milestoneSteps(trace) {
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

  function projectStep(trace, stepNumber, hiddenIds = []) {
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

    // Reversible intermediate-vertex hiding: premises (zero incoming), goals/leaves
    // (zero outgoing), active step's node, and common-antecedent endpoints stay visible.
    const pinned = new Set();
    for (const node of allNodes) {
      if (!incoming.get(node.id).length || !outgoing.get(node.id).length || node.isActive || node.isCommonAntecedent) {
        pinned.add(node.id);
      }
    }

    const hidden = new Set();
    for (const id of hiddenIds || []) {
      if (byId.has(id) && !pinned.has(id)) hidden.add(id);
    }

    const visibleNodes = allNodes.filter(node => !hidden.has(node.id));
    const visibleIds = new Set(visibleNodes.map(n => n.id));
    const edges = [];
    const edgeKeys = new Set();
    const derivations = {};

    function resolveVisiblePremises(nodeId) {
      const node = byId.get(nodeId);
      const hiddenReachable = new Set();
      const stack = [...node.premises];
      let work = 0;
      while (stack.length) {
        const current = stack.pop();
        if (++work > MAX_PROJECTED_ROUTES) {
          throw new Error('Hiding these vertices exceeds the projected derivation bound.');
        }
        if (visibleIds.has(current) || hiddenReachable.has(current)) continue;
        if (!byId.has(current)) continue;
        hiddenReachable.add(current);
        for (const p of byId.get(current).premises) stack.push(p);
      }

      const orderedHidden = [...hiddenReachable].sort((a, b) => byId.get(a).step - byId.get(b).step);
      // Map each hidden node h -> Map(visibleSourceId -> Set(hidden intermediate ids on paths from visibleSourceId to h))
      const viaByHidden = new Map();
      for (const h of orderedHidden) {
        const map = new Map();
        for (const p of byId.get(h).premises) {
          if (++work > MAX_PROJECTED_ROUTES) {
            throw new Error('Hiding these vertices exceeds the projected derivation bound.');
          }
          if (visibleIds.has(p)) {
            let set = map.get(p);
            if (!set) {
              set = new Set();
              map.set(p, set);
            }
            set.add(h);
          } else if (viaByHidden.has(p)) {
            for (const [src, upstream] of viaByHidden.get(p)) {
              let set = map.get(src);
              if (!set) {
                set = new Set();
                map.set(src, set);
              }
              for (const mid of upstream) {
                if (++work > MAX_PROJECTED_ROUTES) {
                  throw new Error('Hiding these vertices exceeds the projected derivation bound.');
                }
                set.add(mid);
              }
              set.add(h);
            }
          }
        }
        viaByHidden.set(h, map);
      }

      const visibleOrder = [];
      const viaBySource = new Map();
      const touchSource = src => {
        if (!viaBySource.has(src)) {
          viaBySource.set(src, new Set());
          visibleOrder.push(src);
        }
        return viaBySource.get(src);
      };

      for (const p of node.premises) {
        if (visibleIds.has(p)) {
          touchSource(p);
        } else if (viaByHidden.has(p)) {
          for (const [src, mids] of viaByHidden.get(p)) {
            const set = touchSource(src);
            for (const mid of mids) {
              if (++work > MAX_PROJECTED_ROUTES) {
                throw new Error('Hiding these vertices exceeds the projected derivation bound.');
              }
              set.add(mid);
            }
          }
        }
      }

      const edgeVia = new Map();
      for (const src of visibleOrder) {
        edgeVia.set(
          src,
          [...viaBySource.get(src)].sort((a, b) => byId.get(a).step - byId.get(b).step)
        );
      }

      return { visible: visibleOrder, omitted: orderedHidden, edgeVia };
    }

    for (const node of visibleNodes) {
      const { visible, omitted, edgeVia } = resolveVisiblePremises(node.id);
      derivations[node.id] = {
        directPremises: [...node.premises],
        visiblePremises: visible,
        omittedNodes: omitted.map(id => {
          const item = byId.get(id);
          return { id, rule: item.rule, formula: item.formula, premises: [...item.premises] };
        }),
      };
      for (const from of visible) {
        const key = `${from}->${node.id}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        const via = edgeVia.get(from) || [];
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

    const replayed = prefix.some(s => s.kind === 'literal_replay');
    const verdictReached = prefix.some(s => s.kind === 'verdict');

    return {
      step: clamped,
      totalSteps: total,
      activeStep,
      nodes: visibleNodes,
      totalNodes: allNodes.length,
      byId,
      edges,
      hidden: [...hidden],
      hiddenSet: hidden,
      pinned: [...pinned],
      pinnedSet: pinned,
      derivations,
      antecedentVisible: antecedentReady,
      commonAntecedent: antecedentReady ? ca : null,
      replayed,
      verdictReached,
      verification: trace.verification,
      result: verdictReached ? trace.result : null,
      milestones: milestoneSteps(trace),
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

  const api = { MAX_PROJECTED_ROUTES, milestoneSteps, projectStep, layoutGraph };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (root) {
    root.MRWSelectorProjection = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
