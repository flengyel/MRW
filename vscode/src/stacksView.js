'use strict';
// Source text stays inert. Only local KaTeX generates MathML, with fresh
// macro state and the same bounds for prose formulas and diagram labels.
(() => {
  function node(tag, parent, text, className) {
    const value = document.createElement(tag);
    if (text !== undefined) value.textContent = text;
    if (className) value.className = className;
    parent.append(value); return value;
  }
  function math(target, text, display, macros) {
    window.katex.render(window.MRWNormalizeNegatedRelations(text), target, { output: 'mathml', displayMode: display,
      trust: false, strict: 'error', throwOnError: true, maxExpand: 1000,
      maxSize: 20, macros: { ...macros }, globalGroup: false });
  }
  const names = { r: 'Right arrow', l: 'Left arrow', u: 'Up arrow', d: 'Down arrow' };
  const svgNamespace = 'http://www.w3.org/2000/svg';
  function svgPath(svg) {
    const path = document.createElementNS(svgNamespace, 'path');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return path;
  }
  function twoCellGeometry(row, column, controlOffset) {
    const halfChord = 31, tipLength = 4, tipWidth = 2, endpointOffset = 1, padding = 3;
    const midpoint = (controlOffset + endpointOffset) / 2;
    const halfWidth = Math.abs(column) * halfChord + Math.abs(row) * (midpoint + padding);
    const halfHeight = Math.abs(row) * halfChord + Math.abs(column) * (midpoint + padding);
    const point = (along, across) => [
      halfWidth + along * column + across * row,
      halfHeight + along * row - across * column,
    ].join(' ');
    const end = halfChord - 1;
    const curve = side => {
      const across = side * endpointOffset, control = side * controlOffset;
      const tangent = Math.atan2(across - control, end);
      const back = end - tipLength * Math.cos(tangent), base = across - tipLength * Math.sin(tangent);
      const spreadAlong = tipWidth * Math.sin(tangent), spreadAcross = tipWidth * Math.cos(tangent);
      return 'M' + point(-end, across) + ' Q' + point(0, control) + ' ' + point(end, across) +
        ' M' + point(back - spreadAlong, base + spreadAcross) + ' L' + point(end, across) + ' ' +
        point(back + spreadAlong, base - spreadAcross);
    };
    const arrowEnd = -midpoint + 1;
    const shaft = side => 'M' + point(side, midpoint - 1) + ' L' + point(side, arrowEnd + tipLength / 2);
    const doubleArrow = shaft(-.65) + ' ' + shaft(.65) +
      ' M' + point(-tipWidth, arrowEnd + tipLength) + ' L' + point(0, arrowEnd) + ' ' + point(tipWidth, arrowEnd + tipLength);
    return { viewBox: '0 0 ' + (2 * halfWidth) + ' ' + (2 * halfHeight), path: curve(1) + ' ' + curve(-1) + ' ' + doubleArrow };
  }

  function drawTwoCell(track, { direction, row, column, twoCell }, macros) {
    const { upper, lower, transformation, controlOffset } = twoCell;
    const first = direction === 'r' || direction === 'u' ? upper : lower;
    const second = direction === 'r' || direction === 'u' ? lower : upper;
    if (first) math(node('span', track, undefined, 'xy-label'), first, false, macros);
    else node('span', track);
    const center = node('span', track, undefined, 'xy-two-cell-center');
    const svg = document.createElementNS(svgNamespace, 'svg');
    const geometry = twoCellGeometry(row, column, controlOffset);
    svg.setAttribute('viewBox', geometry.viewBox);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Two parallel arrows joined by a double arrow');
    svgPath(svg).setAttribute('d', geometry.path);
    center.append(svg);
    if (transformation) math(node('span', center, undefined, 'xy-two-cell-label'), transformation, false, macros);
    if (second) math(node('span', track, undefined, 'xy-label'), second, false, macros);
    else node('span', track);
  }

  function applySpacing(grid, options) {
    // Convert TeX points and their derived units to CSS points. Leave font
    // units relative to the rendered objects and labels.
    const pointUnits = { pt: 1, pc: 12, bp: 72.27 / 72, dd: 1238 / 1157, cc: 12 * 1238 / 1157, sp: 1 / 65536 };
    for (const setting of options) {
      const [axis, dimension] = setting.split('=');
      const unit = /[a-z]+$/.exec(dimension)[0];
      const length = Number.parseFloat(dimension);
      const gap = pointUnits[unit] === undefined ? dimension : (length * pointUnits[unit] * 72 / 72.27) + 'pt';
      if (length < 0) throw Error('Negative Xy-pic spacing is outside the preview syntax.');
      if (axis !== 'row sep') grid.style.columnGap = gap;
      if (axis !== 'column sep') grid.style.rowGap = gap;
    }
  }

  function measureStraightArrow(arrow, bounds) {
    const rect = cell => {
      const measured = cell.anchor.getBoundingClientRect();
      return { x: measured.left - bounds.left + measured.width / 2, y: measured.top - bounds.top + measured.height / 2,
        halfWidth: cell.empty ? 0 : measured.width / 2, halfHeight: cell.empty ? 0 : measured.height / 2 };
    };
    const from = rect(arrow.from), to = rect(arrow.to);
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!length) return;
    const x = dx / length, y = dy / length;
    const inset = cell => Math.min(
      x ? cell.halfWidth / Math.abs(x) : Infinity,
      y ? cell.halfHeight / Math.abs(y) : Infinity);
    const fromEdge = inset(from), toEdge = length - inset(to);
    if (toEdge <= fromEdge) return;
    const gap = Math.min(2, (toEdge - fromEdge) / 4);
    const start = fromEdge + gap, end = toEdge - gap;
    const point = (along, across) => [from.x + along * x + across * y, from.y + along * y - across * x];
    const join = (along, across = 0) => point(along, across).join(' ');
    const tipLength = Math.min(5, (end - start) / 3);
    arrow.shaft.setAttribute('d', 'M' + join(start) + ' L' + join(end) +
      ' M' + join(end - tipLength, tipLength / 2) + ' L' + join(end) + ' ' + join(end - tipLength, -tipLength / 2));
    for (const label of arrow.labels) {
      const along = label.position === '<' ? start : label.position === '>' ? end :
        label.position === '-' ? (start + end) / 2 : Number(label.position || .5) * length;
      const size = label.node.getBoundingClientRect();
      const clearance = (Math.abs(y) * size.width + Math.abs(x) * size.height) / 2 + 3;
      const across = label.side === '^' ? clearance : label.side === '_' ? -clearance : 0;
      const [left, top] = point(along, across);
      label.node.style.left = left + 'px';
      label.node.style.top = top + 'px';
    }
  }

  function straightDiagram(parent, matrix, macros) {
    const box = document.createElement('figure');
    box.className = 'published-xymatrix';
    box.setAttribute('aria-label', 'Xy-pic diagram');
    const canvas = node('div', box, undefined, 'xy-diagram-canvas');
    const grid = node('div', canvas, undefined, 'xy-diagram-grid');
    grid.style.gridTemplateColumns = 'repeat(' + Math.max(...matrix.rows.map(row => row.length)) + ', max-content)';
    applySpacing(grid, matrix.options);
    const cells = matrix.rows.map((row, r) => row.map((cell, c) => {
      const slot = node('div', grid, undefined, 'xy-grid-cell');
      slot.style.gridRow = String(r + 1);
      slot.style.gridColumn = String(c + 1);
      const anchor = node('span', slot, undefined, 'xy-object');
      if (cell.tex) math(anchor, cell.tex, false, macros);
      return { anchor, empty: cell.empty };
    }));
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('class', 'xy-diagram-arrows');
    svg.setAttribute('aria-hidden', 'true');
    canvas.append(svg);
    const arrows = [];
    for (const [r, row] of matrix.rows.entries()) {
      for (const [c, cell] of row.entries()) {
        for (const arrow of cell.arrows) {
          const shaft = svgPath(svg);
          const labels = arrow.labels.filter(label => label.tex).map(label => {
            const element = node('span', canvas, undefined, 'xy-diagram-label');
            if (label.side === '|') element.className += ' xy-on-arrow';
            math(element, label.tex, false, macros);
            return { ...label, node: element };
          });
          arrows.push({ shaft, labels, from: cells[r][c], to: cells[r + arrow.row][c + arrow.column] });
        }
      }
    }
    function layout() {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return false;
      svg.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
      for (const arrow of arrows) measureStraightArrow(arrow, bounds);
      return true;
    }
    parent.append(box);
    if (typeof ResizeObserver === 'function') {
      // Observe until the proof is visible and its max-content grid has been laid out.
      const observer = new ResizeObserver(() => {
        if (!canvas.isConnected || layout()) observer.disconnect();
      });
      observer.observe(canvas);
    } else {
      layout();
    }
  }

  function diagram(parent, matrix, macros) {
    const { rows } = matrix;
    const arrows = rows.flat().flatMap(cell => cell.arrows);
    const simple = arrows.every(arrow => !arrow.twoCell && !arrow.tangents && !arrow.bend && !arrow.options.length);
    const needsGrid = matrix.options.length || arrows.some(arrow => Math.abs(arrow.row) + Math.abs(arrow.column) !== 1 ||
      arrow.labels?.some(label => label.side === '|' || !['', '-'].includes(label.position)));
    if (simple && needsGrid) return straightDiagram(parent, matrix, macros);
    if (matrix.options.length) throw Error('The preview supports spacing with straight matrix arrows.');
    const width = 2 * Math.max(...rows.map(row => row.length)) - 1;
    const grid = Array.from({ length: 2 * rows.length - 1 }, () => Array(width).fill(null));
    for (const [r, row] of rows.entries()) {
      for (const [c, cell] of row.entries()) {
        grid[2 * r][2 * c] = cell;
        for (const arrow of cell.arrows) {
          const { row: dr, column: dc } = arrow;
          if (Math.abs(dr) + Math.abs(dc) !== 1 || (!arrow.twoCell && (arrow.tangents || arrow.bend || arrow.options.length ||
              arrow.labels.some(label => label.side === '|' || !['', '-'].includes(label.position))))) {
            throw Error('The preview supports straight arrows and basic two-cells between adjacent cells.');
          }
          const direction = dr ? (dr > 0 ? 'd' : 'u') : (dc > 0 ? 'r' : 'l');
          if (grid[2 * r + dr][2 * c + dc]) throw Error('Parallel Xy-pic arrows are outside the preview syntax.');
          grid[2 * r + dr][2 * c + dc] = { ...arrow, direction };
        }
      }
    }
    const box = document.createElement('figure');
    box.className = 'published-xymatrix';
    box.setAttribute('aria-label', 'Xy-pic diagram');
    const body = node('tbody', node('table', box));
    for (const line of grid) {
      const row = node('tr', body);
      for (const slot of line) {
        const cell = node('td', row);
        if (!slot) continue;
        if (!slot.direction) {
          if (slot.tex) math(node('span', cell, undefined, 'xy-object'), slot.tex, false, macros);
          continue;
        }
        const direction = slot.direction;
        const horizontal = direction === 'l' || direction === 'r';
        const track = node('span', cell, undefined, horizontal ? 'xy-horizontal' : 'xy-vertical');
        if (slot.twoCell) {
          track.className += ' xy-two-cell';
          track.dataset.direction = direction;
          drawTwoCell(track, slot, macros);
          continue;
        }
        const sides = direction === 'r' || direction === 'u' ? ['^', '_'] : ['_', '^'];
        const first = node('span', track, undefined, 'xy-label');
        const shaft = node('span', track, undefined, 'xy-arrow');
        shaft.dataset.direction = direction;
        shaft.setAttribute('role', 'img');
        shaft.setAttribute('aria-label', names[direction]);
        const second = node('span', track, undefined, 'xy-label');
        const label = side => slot.labels.find(item => item.side === side)?.tex;
        if (label(sides[0])) math(first, label(sides[0]), false, macros);
        if (label(sides[1])) math(second, label(sides[1]), false, macros);
      }
    }
    parent.append(box);
  }
  function tokens(parent, values, action, macros) {
    for (const value of values) {
      if (value.kind === 'mathml' || value.kind === 'svg') {
        const target=node('span',parent,undefined,value.kind==='svg'?'published-diagram':'published-math');
        try{window.MRWSourceRendering.render(target,value.text,value.kind);}
        catch(error){node('pre',target,'[Display unavailable at this location: '+error.message+'. Read exact HTML or open the original page.]','warning');}
      } else if (value.kind === 'anchor') {node('span',parent).dataset.sourceAnchor=value.name;
      } else if (value.kind === 'link') {
        const link=node('button',parent,value.label,'source-reference');link.type='button';
        link.title=value.url.startsWith('#')?'Follow this anchor in the retained source':'Open this source link in your browser';
        link.addEventListener('click',()=>action('source_link',value.url));
      } else if (value.kind === 'math' && window.MRWXyMatrix.startsMatrix.test(value.text)) {
        let matrix;
        try {
          matrix = window.MRWXyMatrix.parse(value.text);
          diagram(parent, matrix, macros);
        } catch (error) {
          node('pre', parent, value.text);
          node('span', parent, ' [Xy-pic display unavailable. ' + error.message + ']', 'warning');
        }
        if (matrix) {
          const code = node('details', parent);
          node('summary', code, 'TikZ code');
          node('pre', code, window.MRWXyMatrix.tikzCode(matrix));
        }
      } else if (value.kind === 'math') {
        const target = node(value.display ? 'div' : 'span', parent, undefined, 'published-math');
        try {
          math(target, value.text, value.display, macros);
        } catch (error) {
          target.textContent = value.text;
          node('span', parent, ' [Math display unavailable; exact TeX shown: ' + error.message + ']', 'warning');
        }
      } else if (value.kind === 'text') node('span', parent, value.text);
      else if (value.kind === 'raw') node('pre', parent, value.text);
      else if (value.kind === 'paragraph') { node('br', parent); node('br', parent); }
      else if (value.kind === 'reference') {
        if (!value.tag) node('span', parent, value.label + ' [unresolved source reference]', 'warning');
        else {
          const button = node('button', parent, (value.qualified_tag || value.tag) + (value.retained ? '' : ' ↗'), 'source-reference');
          button.type = 'button'; button.dataset.action = 'stacks-reference'; button.dataset.tag = value.qualified_tag || value.tag;
          button.title = value.retained ? 'Follow this explicit citation to the exact retained statement; works offline.'
            : 'External prerequisite: open its canonical source citation in your browser.';
          button.addEventListener('click', () => action(value.retained ? 'stacks_reference' : 'stacks_citation', value.qualified_tag || value.tag));
        }
      } else if (value.kind === 'list') {
        const list = node(value.ordered ? 'ol' : 'ul', parent);
        for (const item of value.items) tokens(node('li', list), item, action, macros);
      } else if (value.kind === 'slogan') {
        const box = node('aside', parent, undefined, 'source-slogan');
        node('span', box, 'Source slogan: '); tokens(box, value.children, action, macros);
      } else if (['em', 'strong', 'code', 'group'].includes(value.kind)) {
        tokens(node(value.kind === 'group' ? 'span' : value.kind, parent), value.children, action, macros);
      } else node('pre', parent, '[Unsupported display fragment; open exact retained source.]', 'warning');
    }
  }
  function part(parent, published, action, macros = {}) {
    const box = node('div', parent, undefined, 'published-content');
    box.dataset.publishedPart = published.region;
    if (published.warning) node('p', box, 'Display limitation: ' + published.warning + '. Exact retained source is available below.', 'warning');
    tokens(box, published.tokens, action, macros);
    const exact = node('details', parent);
    node('summary', exact, published.format === 'html' ? 'Exact retained HTML for this passage' : 'Exact retained TeX for this passage');
    node('pre', exact, published.exact_text);
  }
  function header(parent, value, action) {
    node('p', parent, [value.authors,value.source_name||value.chapter,value.section_number!=null?'Section '+value.section_number:null,value.qualified_tag||value.tag].filter(Boolean).join(' · '));
    node('p', parent, 'Published source structure and explicit citations; no complete dependency graph or mathematical verification is asserted.', 'muted');
    if (value.limitation) node('p', parent, 'Source retained only: ' + value.limitation + '. No generated regions are presented.', 'warning');
    const citation = node('button', parent, 'Open canonical source citation ↗');
    citation.type = 'button'; citation.dataset.action = 'stacks-citation';
    citation.title = 'Open today’s canonical page in the browser; the reader keeps its retained revision.';
    citation.addEventListener('click', () => action('stacks_citation', value.qualified_tag || value.tag));
    const backlinks = node('button', parent, 'Show backlinks…');
    backlinks.title = 'Find explicit citations to this qualified source in the selected notes folder.';
    backlinks.type = 'button'; backlinks.addEventListener('click', () => action('published_backlinks', value.qualified_tag));
    const details = node('details', parent);
    node('summary', details, 'Source revision, chapter context and license');
    node('p', details, value.source_file + (value.commit ? ' · Git ' + value.commit : ' · Page SHA-256 ' + value.source_revision) + ' · retrieved ' + value.retrieved_at);
    node('p', details, 'Retained SHA-256 ' + value.source_revision);
    node('p', details, value.citation);
    if(value.producer)node('p',details,'Display from '+value.producer.pluginId+' '+value.producer.pluginVersion+' · API '+value.producer.apiVersion);
    if(value.derived_from)node('p',details,'Derived from saved source '+value.derived_from+'. Earlier citations and annotations remain with that source.');
    node('p', details, value.license + '. Rendering is a derived view; the exact retained source is available offline.');
    for (const [label, entry] of [['Chapter', { title: value.chapter, tag: value.chapter_tag }],
      ['Previous section', value.previous], ['Next section', value.next]]) {
      if (!entry) continue;
      node('span', details, label + ': ' + entry.title + ' ');
      if (entry.tag) {
        const link = node('button', details, (value.source_id ? value.source_id + ':' : '') + entry.tag + ' ↗'); link.type = 'button';
        link.title = `Open the current ${label.toLowerCase()} page in your browser.`;
        link.addEventListener('click', () => action('stacks_citation', (value.source_id ? value.source_id + ':' : '') + entry.tag));
      }
    }
    const navigation = node('nav', parent, undefined, 'published-toc');
    navigation.setAttribute('aria-label', 'Imported section statements and proofs');
    for (const item of Object.values(value.parts)) {
      const jump = node('button', navigation, item.role === 'context' ? 'Opening context' : (item.qualified_tag || item.tag) + ' · ' + item.role);
      jump.type = 'button'; jump.dataset.action = 'stacks-jump'; jump.dataset.region = item.region;
      jump.title = `Read this ${item.role} in the retained section; no network request.`;
      jump.addEventListener('click', () => action('stacks_jump', item.region));
    }
  }
  window.MRWStacks = { header, part };
})();
