'use strict';
// Isomorphic recursive-descent parser and mathematical formatter (LaTeX + Unicode)
// for Peano Arithmetic terms, formulas, contexts, and Hilbert proof judgments
// emitted by ask-kernel. Falls back cleanly to exact kernel text on unknown syntax.
(root => {
  const MAX_INPUT_CHARS = 65536;
  const MAX_DEPTH = 128;
  const MAX_NODES = 4096;

  const SUBSCRIPTS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
  const toSubscript = digits => String(digits).replace(/[0-9]/g, d => SUBSCRIPTS[Number(d)]);

  const ARITY = {
    num: 1,
    var: 1,
    succ: 1,
    add: 2,
    mul: 2,
    eq: 2,
    bot: 0,
    imp: 2,
    all: 2,
    nil: 0,
    cons: 2,
    term: 1,
    nonnum: 1,
    next: 2,
    form: 1,
    in: 2,
    bt: 2,
    bf: 2,
    ft: 2,
    ff: 2,
    st: 4,
    sf: 4,
    th: 1,
    sentence: 1,
  };

  const JUDGMENT_LABELS = {
    th: 'PA theorem',
    sentence: 'Closed PA theorem (sentence)',
    bf: 'Bounded formula',
    bt: 'Bounded term',
    sf: 'Formula substitution',
    st: 'Term substitution',
    term: 'Term well-formedness',
    nonnum: 'Non-numeral term',
    next: 'Successor step',
    form: 'Formula well-formedness',
    in: 'Variable in context',
    ft: 'Fresh variable (term)',
    ff: 'Fresh variable (formula)',
  };

  function parseTerm(input) {
    if (typeof input !== 'string' || !input.length || input.length > MAX_INPUT_CHARS) return null;
    let pos = 0;
    let nodes = 0;
    const len = input.length;

    const skipWs = () => {
      while (pos < len && (input[pos] === ' ' || input[pos] === '\t' || input[pos] === '\n' || input[pos] === '\r')) {
        pos += 1;
      }
    };

    function parseExpr(depth) {
      if (depth > MAX_DEPTH || ++nodes > MAX_NODES) return null;
      skipWs();
      if (pos >= len) return null;

      // Natural number literal
      if (input[pos] >= '0' && input[pos] <= '9') {
        const start = pos;
        while (pos < len && input[pos] >= '0' && input[pos] <= '9') pos += 1;
        return { kind: 'nat', value: input.slice(start, pos) };
      }

      // Constructor identifier
      const start = pos;
      while (pos < len && ((input[pos] >= 'a' && input[pos] <= 'z') || input[pos] === '_')) pos += 1;
      if (pos === start) return null;
      const name = input.slice(start, pos);
      if (!Object.hasOwn(ARITY, name)) return null;
      const expected = ARITY[name];

      skipWs();
      const args = [];
      if (expected > 0) {
        if (input[pos] !== '(') return null;
        pos += 1;
        for (let i = 0; i < expected; i++) {
          const arg = parseExpr(depth + 1);
          if (!arg) return null;
          args.push(arg);
          skipWs();
          if (i < expected - 1) {
            if (input[pos] !== ',') return null;
            pos += 1;
          }
        }
        if (input[pos] !== ')') return null;
        pos += 1;
      }
      return { kind: 'app', name, args };
    }

    const ast = parseExpr(0);
    if (!ast) return null;
    skipWs();
    return pos === len ? ast : null;
  }

  function flattenContext(node) {
    const vars = [];
    let cur = node;
    let guard = 0;
    while (cur && cur.kind === 'app' && cur.name === 'cons' && guard++ < MAX_DEPTH) {
      if (cur.args[0]?.kind !== 'nat') return null;
      vars.push(cur.args[0].value);
      cur = cur.args[1];
    }
    if (cur && cur.kind === 'app' && cur.name === 'nil') return vars;
    return null;
  }

  function renderLatex(node, prec = 0) {
    if (!node) return '';
    if (node.kind === 'nat') return node.value;
    const { name, args } = node;
    switch (name) {
      case 'num':
        return args[0].kind === 'nat' ? args[0].value : renderLatex(args[0]);
      case 'var':
        return args[0].kind === 'nat' ? `x_{${args[0].value}}` : `x_{${renderLatex(args[0])}}`;
      case 'succ':
        return `S(${renderLatex(args[0], 0)})`;
      case 'add': {
        const s = `${renderLatex(args[0], 1)} + ${renderLatex(args[1], 2)}`;
        return prec > 1 ? `(${s})` : s;
      }
      case 'mul': {
        const s = `${renderLatex(args[0], 2)} \\cdot ${renderLatex(args[1], 3)}`;
        return prec > 2 ? `(${s})` : s;
      }
      case 'eq':
        return `${renderLatex(args[0], 0)} = ${renderLatex(args[1], 0)}`;
      case 'bot':
        return '\\bot';
      case 'imp': {
        const leftNeedsParen = args[0].kind === 'app' && (args[0].name === 'imp' || args[0].name === 'all');
        const lhs = leftNeedsParen ? `(${renderLatex(args[0], 0)})` : renderLatex(args[0], 0);
        const rhs = renderLatex(args[1], 0);
        const s = `${lhs} \\to ${rhs}`;
        return prec > 0 ? `(${s})` : s;
      }
      case 'all': {
        const v = args[0].kind === 'nat' ? `x_{${args[0].value}}` : renderLatex(args[0]);
        const bodyIsCompound = args[1].kind === 'app' && (args[1].name === 'imp' || args[1].name === 'all');
        const body = bodyIsCompound ? `(${renderLatex(args[1], 0)})` : renderLatex(args[1], 0);
        const s = `\\forall ${v}\\, ${body}`;
        return prec > 0 ? `(${s})` : s;
      }
      case 'nil':
        return '\\varnothing';
      case 'cons': {
        const vars = flattenContext(node);
        if (vars) return vars.length ? vars.map(v => `x_{${v}}`).join(', ') : '\\varnothing';
        return `${renderLatex(args[0])}, ${renderLatex(args[1])}`;
      }
      case 'th':
        return `\\vdash_{\\mathrm{PA}} ${renderLatex(args[0], 0)}`;
      case 'sentence':
        return `\\vdash_{\\mathrm{PA}}^{\\mathrm{sent}} ${renderLatex(args[0], 0)}`;
      case 'bf': {
        const vars = flattenContext(args[0]);
        const ctx = vars && vars.length === 0 ? '\\varnothing' : renderLatex(args[0], 0);
        return `${ctx} \\vdash_{\\mathrm{form}} ${renderLatex(args[1], 0)}`;
      }
      case 'bt': {
        const vars = flattenContext(args[0]);
        const ctx = vars && vars.length === 0 ? '\\varnothing' : renderLatex(args[0], 0);
        return `${ctx} \\vdash_{\\mathrm{term}} ${renderLatex(args[1], 0)}`;
      }
      case 'in': {
        const v = args[0].kind === 'nat' ? `x_{${args[0].value}}` : renderLatex(args[0]);
        const vars = flattenContext(args[1]);
        const setStr = vars ? (vars.length ? `\\{${vars.map(d => `x_{${d}}`).join(', ')}\\}` : '\\varnothing') : renderLatex(args[1], 0);
        return `${v} \\in ${setStr}`;
      }
      case 'term':
        return `${renderLatex(args[0], 0)}\\ \\mathrm{term}`;
      case 'nonnum':
        return `${renderLatex(args[0], 0)}\\ \\mathrm{nonnum}`;
      case 'next':
        return `\\mathrm{next}(${renderLatex(args[0], 0)},\\, ${renderLatex(args[1], 0)})`;
      case 'form':
        return `${renderLatex(args[0], 0)}\\ \\mathrm{formula}`;
      case 'ft':
      case 'ff': {
        const v = args[0].kind === 'nat' ? `x_{${args[0].value}}` : renderLatex(args[0]);
        return `${v} \\notin \\mathrm{FV}(${renderLatex(args[1], 0)})`;
      }
      case 'st': {
        const v = args[0].kind === 'nat' ? `x_{${args[0].value}}` : renderLatex(args[0]);
        return `${renderLatex(args[2], 3)}[${v} := ${renderLatex(args[1], 0)}] \\equiv ${renderLatex(args[3], 0)}`;
      }
      case 'sf': {
        const v = args[0].kind === 'nat' ? `x_{${args[0].value}}` : renderLatex(args[0]);
        return `(${renderLatex(args[2], 0)})[${v} := ${renderLatex(args[1], 0)}] \\equiv (${renderLatex(args[3], 0)})`;
      }
      default:
        return '';
    }
  }

  function renderUnicode(node, prec = 0) {
    if (!node) return '';
    if (node.kind === 'nat') return node.value;
    const { name, args } = node;
    switch (name) {
      case 'num':
        return args[0].kind === 'nat' ? args[0].value : renderUnicode(args[0]);
      case 'var':
        return args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : `x(${renderUnicode(args[0])})`;
      case 'succ':
        return `S(${renderUnicode(args[0], 0)})`;
      case 'add': {
        const s = `${renderUnicode(args[0], 1)} + ${renderUnicode(args[1], 2)}`;
        return prec > 1 ? `(${s})` : s;
      }
      case 'mul': {
        const s = `${renderUnicode(args[0], 2)} · ${renderUnicode(args[1], 3)}`;
        return prec > 2 ? `(${s})` : s;
      }
      case 'eq':
        return `${renderUnicode(args[0], 0)} = ${renderUnicode(args[1], 0)}`;
      case 'bot':
        return '⊥';
      case 'imp': {
        const leftNeedsParen = args[0].kind === 'app' && (args[0].name === 'imp' || args[0].name === 'all');
        const lhs = leftNeedsParen ? `(${renderUnicode(args[0], 0)})` : renderUnicode(args[0], 0);
        const rhs = renderUnicode(args[1], 0);
        const s = `${lhs} → ${rhs}`;
        return prec > 0 ? `(${s})` : s;
      }
      case 'all': {
        const v = args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : renderUnicode(args[0]);
        const bodyIsCompound = args[1].kind === 'app' && (args[1].name === 'imp' || args[1].name === 'all');
        const body = bodyIsCompound ? `(${renderUnicode(args[1], 0)})` : renderUnicode(args[1], 0);
        const s = `∀${v} ${body}`;
        return prec > 0 ? `(${s})` : s;
      }
      case 'nil':
        return '∅';
      case 'cons': {
        const vars = flattenContext(node);
        if (vars) return vars.length ? vars.map(v => `x${toSubscript(v)}`).join(', ') : '∅';
        return `${renderUnicode(args[0])}, ${renderUnicode(args[1])}`;
      }
      case 'th':
        return `⊢_PA ${renderUnicode(args[0], 0)}`;
      case 'sentence':
        return `⊢_PAˢᵉⁿᵗ ${renderUnicode(args[0], 0)}`;
      case 'bf': {
        const vars = flattenContext(args[0]);
        const ctx = vars && vars.length === 0 ? '∅' : renderUnicode(args[0], 0);
        return `${ctx} ⊢_form ${renderUnicode(args[1], 0)}`;
      }
      case 'bt': {
        const vars = flattenContext(args[0]);
        const ctx = vars && vars.length === 0 ? '∅' : renderUnicode(args[0], 0);
        return `${ctx} ⊢_term ${renderUnicode(args[1], 0)}`;
      }
      case 'in': {
        const v = args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : renderUnicode(args[0]);
        const vars = flattenContext(args[1]);
        const setStr = vars ? (vars.length ? `{${vars.map(d => `x${toSubscript(d)}`).join(', ')}}` : '∅') : renderUnicode(args[1], 0);
        return `${v} ∈ ${setStr}`;
      }
      case 'term':
        return `${renderUnicode(args[0], 0)} term`;
      case 'nonnum':
        return `${renderUnicode(args[0], 0)} nonnum`;
      case 'next':
        return `next(${renderUnicode(args[0], 0)}, ${renderUnicode(args[1], 0)})`;
      case 'form':
        return `${renderUnicode(args[0], 0)} formula`;
      case 'ft':
      case 'ff': {
        const v = args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : renderUnicode(args[0]);
        return `${v} ∉ FV(${renderUnicode(args[1], 0)})`;
      }
      case 'st': {
        const v = args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : renderUnicode(args[0]);
        return `${renderUnicode(args[2], 3)}[${v} := ${renderUnicode(args[1], 0)}] ≡ ${renderUnicode(args[3], 0)}`;
      }
      case 'sf': {
        const v = args[0].kind === 'nat' ? `x${toSubscript(args[0].value)}` : renderUnicode(args[0]);
        return `(${renderUnicode(args[2], 0)})[${v} := ${renderUnicode(args[1], 0)}] ≡ (${renderUnicode(args[3], 0)})`;
      }
      default:
        return '';
    }
  }

  function formatFormula(raw) {
    if (typeof raw !== 'string' || !raw.trim()) {
      return { parsed: false, latex: null, unicode: '', judgment: null, raw: raw || '' };
    }
    const ast = parseTerm(raw);
    if (!ast) {
      return { parsed: false, latex: null, unicode: raw, judgment: null, raw };
    }
    let judgment = null;
    if (ast.kind === 'app') {
      if (ast.name === 'bf' && ast.args[0]?.kind === 'app' && ast.args[0].name === 'nil') {
        judgment = 'Closed formula';
      } else if (ast.name === 'bt' && ast.args[0]?.kind === 'app' && ast.args[0].name === 'nil') {
        judgment = 'Closed term';
      } else if (Object.hasOwn(JUDGMENT_LABELS, ast.name)) {
        judgment = JUDGMENT_LABELS[ast.name];
      } else if (['eq', 'bot', 'imp', 'all'].includes(ast.name)) {
        judgment = 'PA formula';
      } else if (['num', 'var', 'succ', 'add', 'mul'].includes(ast.name)) {
        judgment = 'PA term';
      }
    }
    return {
      parsed: true,
      latex: renderLatex(ast, 0),
      unicode: renderUnicode(ast, 0),
      judgment,
      raw,
    };
  }

  function formatRuleLabel(rule) {
    if (!rule) return '';
    const idx = rule.indexOf(':');
    const short = idx >= 0 ? rule.slice(idx + 1) : rule;
    const pretty = {
      term_num: 'Term (numeral)',
      nonnum_var: 'Non-numeral (variable)',
      nonnum_succ: 'Non-numeral (successor)',
      term_nonnum: 'Term (non-numeral)',
      next_succ: 'Successor step',
      in_head: 'Context head',
      bt_num: 'Closed numeral term',
      bt_var: 'Bound variable term',
      bt_succ: 'Bound successor term',
      bf_eq: 'Bound equality formula',
      bf_imp: 'Bound implication',
      bf_all: 'Bound ∀-formula',
      st_var_hit: 'Term subst (hit)',
      sf_eq: 'Formula subst (=)',
      modus_ponens: 'Modus ponens',
      eq_refl: 'Equality reflexivity',
      pa_induction: 'PA induction',
      sentence: 'Sentence closure',
    };
    return pretty[short] || short.replace(/_/g, ' ');
  }

  const api = { parseTerm, formatFormula, formatRuleLabel };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (root) {
    root.MRWSelectorFormula = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
