'use strict';

(() => {
  const startsMatrix = /^\s*\\xymatrix(?![A-Za-z])/;
  const MAX_AXIS = 16;
  const MAX_CELLS = 64;
  const MAX_ARROWS = 64;
  const MAX_CODE = 16384;
  const structuralTokens = /\\([A-Za-z]+)|\\[\s\S]|%[^\r\n]*|[{}&]/g;
  const twoCellCommand = /^\\((?:u{1,2}|d{1,2})(?:l{1,2}|r{1,2})?|l{1,2}|r{1,2})twocell$/;
  const twoCellDecoration = /(?:twocell|compositemap)$/;
  // Xy-pic's default two-cell control offset is 3.5 times the 5pt dash em.
  const twoCellControlOffset = 3.5 * 5;
  const trivia = /\s*(?:%[^\r\n]*\s*)*/y;
  const spacing = { '': 'sep', C: 'column sep', R: 'row sep' };
  const compassAngles = { r: 0, ur: 45, ru: 45, u: 90, ul: 135, lu: 135, l: 180,
    dl: 225, ld: 225, d: 270, dr: 315, rd: 315 };
  const dimension = '[+-]?(?:\\d{1,4}(?:\\.\\d{0,4})?|\\.\\d{1,4})(?:pt|pc|bp|mm|cm|in|ex|em|dd|cc|sp)';
  // Arrow shapes in the Xy-pic User's Guide, mapped to tikz-cd styles.
  const styles = new Map([
    ['->', []], ['-->', ['dashed']], ['.>', ['dotted']],
    ['<-', ['leftarrow']], ['<->', ['leftrightarrow']],
    ['-', ['no head']], ['--', ['dashed', 'no head']], ['.', ['dotted', 'no head']],
    ['=>', ['Rightarrow']], ['=', ['equal']], ['2->', ['Rightarrow']], ['2-', ['equal']],
    ['|->', ['maps to']], ['>->', ['tail']], ['->>', ['two heads']],
    ['^{(}->', ['hook']], ['_{(}->', ["hook'"]],
  ]);

  function skipTrivia(source, start) {
    trivia.lastIndex = start;
    trivia.exec(source);
    return trivia.lastIndex;
  }

  function groupEnd(source, start) {
    const tokens = new RegExp(structuralTokens);
    tokens.lastIndex = start + 1;
    let depth = 1;
    for (let token; (token = tokens.exec(source));) {
      if (token[0] === '{') depth++;
      if (token[0] === '}' && --depth === 0) return tokens.lastIndex;
    }
    throw Error('Unclosed Xy-pic group.');
  }

  function hopOffset(hops) {
    const count = direction => hops.split(direction).length - 1;
    return [count('d') - count('u'), count('r') - count('l')];
  }

  function readLabelTex(source, at) {
    let tex, end;
    if (source[at] === '{') {
      end = groupEnd(source, at);
      tex = source.slice(at + 1, end - 1);
    } else {
      const single = /\\[A-Za-z]+|[A-Za-z0-9]/y;
      single.lastIndex = at;
      const term = single.exec(source);
      if (!term) throw Error('Unsupported Xy-pic label or label position. Use a braced label.');
      end = single.lastIndex;
      tex = term[0];
    }
    for (const token of tex.matchAll(structuralTokens)) {
      if (/^(?:hole|object|xy|xymatrix)$/.test(token[1]) || twoCellDecoration.test(token[1])) {
        throw Error('Unsupported Xy-pic object in an arrow label.');
      }
    }
    return { tex, end };
  }

  function readTwoCell(source, start, hops) {
    const [row, column] = hopOffset(hops);
    const labels = { '^': '', '_': '' };
    const seen = new Set();
    let end = start;
    for (;;) {
      const at = skipTrivia(source, end);
      const side = source[at];
      if (side !== '^' && side !== '_') break;
      if (seen.has(side)) throw Error('Repeated Xy-pic two-cell label.');
      seen.add(side);
      const label = readLabelTex(source, skipTrivia(source, at + 1));
      if (/^[<*]/.test(label.tex.slice(skipTrivia(label.tex, 0)))) throw Error('Unsupported Xy-pic two-cell label switch.');
      labels[side] = label.tex;
      end = label.end;
    }
    let transformation = '';
    const at = skipTrivia(source, end);
    if (source[at] === '{') {
      const label = readLabelTex(source, at);
      if (/^(?:[\^_=`'"!<*]|\\omit(?![A-Za-z]))/.test(label.tex.slice(skipTrivia(label.tex, 0)))) throw Error('Unsupported Xy-pic two-cell orientation or placement switch.');
      transformation = label.tex;
      end = label.end;
    }
    return { row, column, twoCell: {
      upper: labels['^'], lower: labels['_'], transformation, controlOffset: twoCellControlOffset,
    }, end };
  }

  function readArrow(source, start) {
    const modifier = /@([23]?)(?=[{/<(])/y;
    const bendForm = new RegExp('/([_^])\\s*(' + dimension + ')?\\s*/', 'y');
    const directions = /\(\s*([ud]?[lr]|[lr]?[ud])\s*,\s*([ud]?[lr]|[lr]?[ud])\s*\)/y;
    const shift = new RegExp('<\\s*(' + dimension + ')\\s*>', 'y');
    const target = /\[\s*(?:([rlud]*)|([+-]?\d+)\s*,\s*([+-]?\d+))\s*\]/y;
    const label = /[_^|]/y;
    const positionMark = /[-<>]|\(\s*(\+?(?:\d+(?:\.\d*)?|\.\d+))\s*\)/y;
    const options = [], labels = [], seen = new Set();
    let end = start, tangents, bend;
    for (;;) {
      modifier.lastIndex = skipTrivia(source, end);
      const match = modifier.exec(source);
      if (!match) break;
      const at = modifier.lastIndex;
      const shape = source[at];
      if (match[1] && shape !== '{') throw Error('An Xy-pic arrow variant requires a tip and shaft description.');
      const form = shape === '(' ? '/' : shape;
      if (seen.has(form)) throw Error('Repeated Xy-pic arrow modifier.');
      seen.add(form);
      if (shape === '{') {
        end = groupEnd(source, at);
        const style = styles.get(match[1] + source.slice(at + 1, end - 1).trim());
        if (!style) throw Error('Unsupported Xy-pic arrow style.');
        options.push(...style);
      } else if (shape === '/') {
        bendForm.lastIndex = at;
        const curve = bendForm.exec(source);
        if (!curve) throw Error('An Xy-pic bend needs ^ or _, optionally followed by a numeric TeX dimension.');
        const [, side, length] = curve;
        if (length) {
          bend = { clockwise: (side === '_') !== length.startsWith('-'), length: length.replace(/^[+-]/, '') };
        } else {
          options.push(side === '^' ? 'bend left' : 'bend right');
        }
        end = bendForm.lastIndex;
      } else if (shape === '(') {
        directions.lastIndex = at;
        const pair = directions.exec(source);
        if (!pair) throw Error('An Xy-pic direction pair needs two compass directions, such as @(ur,ul).');
        tangents = { out: compassAngles[pair[1]], in: compassAngles[pair[2]] };
        end = directions.lastIndex;
      } else {
        shift.lastIndex = at;
        const distance = shift.exec(source);
        if (!distance) throw Error('An Xy-pic arrow shift needs a numeric TeX dimension.');
        const signed = distance[1];
        options.push(signed.startsWith('-') ? 'shift right=' + signed.slice(1) : 'shift left=' + signed.replace(/^\+/, ''));
        end = shift.lastIndex;
      }
    }
    target.lastIndex = skipTrivia(source, end);
    const destination = target.exec(source);
    if (!destination) throw Error('Expected relative Xy-pic hops or a [row,column] offset. Named targets are unsupported.');
    const [row, column] = destination[1] === undefined
      ? [Number(destination[2]), Number(destination[3])]
      : hopOffset(destination[1]);
    if (Math.abs(row) >= MAX_AXIS || Math.abs(column) >= MAX_AXIS) {
      throw Error('The Xy-pic arrow needs an offset within the matrix bounds.');
    }
    if (!row && !column && !tangents) throw Error('An Xy-pic self-loop needs a direction pair.');
    end = target.lastIndex;
    for (;;) {
      label.lastIndex = skipTrivia(source, end);
      const mark = label.exec(source);
      if (!mark) return { row, column, tangents, bend, options, labels, end };
      const side = mark[0];
      if (labels.some(item => item.side === side)) throw Error('Repeated Xy-pic label on the same side of an arrow.');
      let at = skipTrivia(source, label.lastIndex);
      positionMark.lastIndex = at;
      const placement = positionMark.exec(source);
      const fraction = placement?.[1];
      if (fraction && Number(fraction) > 1) throw Error('An Xy-pic label fraction needs a value from 0 to 1.');
      const position = fraction?.replace(/^\+/, '') ?? placement?.[0] ?? '';
      if (placement) at = skipTrivia(source, positionMark.lastIndex);
      const labelTex = readLabelTex(source, at);
      end = labelTex.end;
      labels.push({ side, position, tex: labelTex.tex });
    }
  }

  function texCell(tex) {
    const decorations = /^(?:xy|xymatrix|POS|save|restore|drop|connect|xyoption|ar|arrow)$/;
    let terminalComment = false;
    for (const token of tex.matchAll(structuralTokens)) {
      if (decorations.test(token[1]) || twoCellDecoration.test(token[1])) {
        throw Error('Unsupported Xy-pic decoration inside a matrix entry.');
      }
      if (token[0].startsWith('%')) {
        terminalComment = token.index + token[0].length === tex.length;
      }
    }
    if (tex.startsWith('*', skipTrivia(tex, 0))) throw Error('Unsupported Xy-pic decoration inside a matrix entry.');
    // Keep a newline after a terminal comment so generated syntax survives it.
    return terminalComment ? tex + '\n' : tex;
  }

  function matrixRows(source, start) {
    const tokens = new RegExp(structuralTokens);
    tokens.lastIndex = start;
    const rows = [[]];
    let depth = 0, cells = 0, arrowCount = 0, arrows = [], mathEnd, arrowEnd, close;
    function checkTail(end) {
      if (arrowEnd !== undefined && skipTrivia(source, arrowEnd) < end) {
        throw Error('Unsupported syntax after an Xy-pic arrow.');
      }
    }
    function finishCell(end, next) {
      checkTail(end);
      if (++cells > MAX_CELLS || rows.at(-1).length >= MAX_AXIS) throw Error('Xy-pic matrix exceeds its cell limit.');
      const tex = texCell(source.slice(start, mathEnd ?? end).trim());
      rows.at(-1).push({ tex, arrows, empty: skipTrivia(tex, 0) === tex.length });
      start = next; mathEnd = arrowEnd = undefined; arrows = [];
    }
    for (let token; (token = tokens.exec(source));) {
      const value = token[0];
      const twoCell = depth === 0 && twoCellCommand.exec(value);
      if (value === '{') depth++;
      else if (value === '}') {
        if (depth === 0) {
          close = token.index;
          break;
        }
        depth--;
      }
      else if (depth === 0 && (value === '\\begin' || value === '\\end')) {
        throw Error('Wrap a LaTeX environment in braces inside an Xy-pic cell.');
      } else if (depth === 0 && (value === '\\ar' || value === '\\arrow' || twoCell)) {
        checkTail(token.index);
        if (++arrowCount > MAX_ARROWS) throw Error('Xy-pic matrix exceeds its arrow limit.');
        mathEnd ??= token.index;
        const { end, ...arrow } = twoCell
          ? readTwoCell(source, tokens.lastIndex, twoCell[1])
          : readArrow(source, tokens.lastIndex);
        arrows.push(arrow);
        arrowEnd = tokens.lastIndex = end;
      } else if (depth === 0 && (value === '&' || value === '\\\\')) {
        finishCell(token.index, tokens.lastIndex);
        if (value === '\\\\') {
          if (rows.length >= MAX_AXIS) throw Error('Xy-pic matrix exceeds its row limit.');
          rows.push([]);
        }
      }
    }
    if (close === undefined) throw Error('Unclosed Xy-pic group.');
    finishCell(close, close);
    let needsEmptyNodes = false;
    for (const [row, line] of rows.entries()) {
      for (const [column, cell] of line.entries()) {
        for (const arrow of cell.arrows) {
          const destination = rows[row + arrow.row]?.[column + arrow.column];
          if (!destination) throw Error('An Xy-pic arrow ends outside the matrix.');
          needsEmptyNodes ||= cell.empty || destination.empty;
        }
      }
    }
    return { rows, end: close + 1, needsEmptyNodes };
  }

  function parse(expression) {
    const open = startsMatrix.exec(expression);
    if (!open || expression.length > MAX_CODE) throw Error('Select one Xy-pic matrix of at most 16,384 characters.');
    const setting = new RegExp('@([RC]?)\\s*=\\s*(' + dimension + ')(?![A-Za-z])', 'y');
    const options = [];
    let at = open[0].length;
    for (;;) {
      at = setting.lastIndex = skipTrivia(expression, at);
      const match = setting.exec(expression);
      if (!match) break;
      options.push(spacing[match[1]] + '=' + match[2]);
      at = setting.lastIndex;
    }
    if (expression[at] !== '{') throw Error('Unsupported Xy-pic matrix option or missing opening brace.');
    const { rows, end, needsEmptyNodes } = matrixRows(expression, at + 1);
    if (skipTrivia(expression, end) < expression.length) throw Error('Select one standalone Xy-pic matrix.');
    return { options, rows, needsEmptyNodes };
  }

  function curveOption(clockwise, displacement) {
    // Elevate the quadratic to a cubic with the same midpoint displacement.
    const height = (clockwise ? '' : '-') + '\\dimexpr ' + displacement + '*4/3\\relax';
    return 'curve={pos=1/3,height=' + height + '}';
  }

  function twoCellCode(target, { upper, lower, transformation, controlOffset }, id) {
    const from = id + '-upper', to = id + '-lower';
    const label = (tex, options = '') => tex ? ', "{' + tex + '}"' + options : '';
    const midpoint = (controlOffset / 2) + 'pt';
    return '\\arrow[' + target + ', ' + curveOption(false, midpoint) + ', ""{coordinate, name=' + from + '}' + label(upper) + '] ' +
      '\\arrow[' + target + ', ' + curveOption(true, midpoint) + ', ""{coordinate, name=' + to + '}' + label(lower, '{swap}') + '] ' +
      '\\arrow[Rightarrow, from=' + from + ', to=' + to + label(transformation) + ']';
  }

  function arrowCode(arrow, row, column, index) {
    const vertical = (arrow.row < 0 ? 'u' : 'd').repeat(Math.abs(arrow.row));
    const horizontal = (arrow.column < 0 ? 'l' : 'r').repeat(Math.abs(arrow.column));
    const target = vertical + horizontal || 'to=' + (row + 1) + '-' + (column + 1);
    if (arrow.twoCell) return twoCellCode(target, arrow.twoCell, 'mrwxy-' + (row + 1) + '-' + (column + 1) + '-' + (index + 1));
    const curve = [];
    if (arrow.tangents) {
      // XyJax's direction-pair form uses a control point three picas along each tangent.
      curve.push('out=' + arrow.tangents.out, 'in=' + arrow.tangents.in, 'distance=3pc');
    } else if (arrow.bend) {
      curve.push(curveOption(arrow.bend.clockwise, arrow.bend.length));
    }
    const positions = { '<': 'pos=0', '-': 'pos=0.5', '>': 'pos=1' };
    const labels = arrow.labels.map(({side, position, tex}) => {
      const placement = position && (positions[position] ?? 'pos=' + position);
      const options = [(side === '_' && 'swap'), (side === '|' && 'description'), placement].filter(Boolean);
      const label = '"{' + tex + '}"';
      return options.length ? label + '{' + options.join(', ') + '}' : label;
    });
    return '\\arrow[' + [target, ...arrow.options, ...curve, ...labels].join(', ') + ']';
  }

  function tikzCode(matrix) {
    const options = matrix.needsEmptyNodes ? [...matrix.options, 'nodes in empty cells'] : matrix.options;
    const settings = options.length ? '[' + options.join(', ') + ']' : '';
    const rows = matrix.rows.map((line, row) => '  ' + line.map((cell, column) =>
      [cell.tex, ...cell.arrows.map((arrow, index) => arrowCode(arrow, row, column, index))].filter(Boolean).join(' ')).join(' & '));
    const needsQuiver = matrix.rows.flat().some(cell => cell.arrows.some(arrow => arrow.bend || arrow.twoCell));
    const preamble = needsQuiver ? '% Load \\usepackage{quiver} in the preamble.\n' : '';
    return preamble + '\\begin{tikzcd}' + settings + '\n' + rows.join(' \\\\\n') + '\n\\end{tikzcd}';
  }

  function convert(selection) {
    let source = selection.trim();
    const fence = /^(`{3,}|~{3,})[ \t]*xymatrix[ \t]*\r?\n([\s\S]*?)\r?\n\1$/i.exec(source);
    if (fence) source = fence[2].trim();
    for (const [open, close] of [['$$', '$$'], ['\\[', '\\]'], ['\\(', '\\)'], ['$', '$']]) {
      if (source.startsWith(open) && source.endsWith(close)) {
        source = source.slice(open.length, -close.length).trim();
        break;
      }
    }
    return tikzCode(parse(source));
  }

  const xyMatrix = { startsMatrix, parse, tikzCode, convert };
  if (typeof module === 'object' && module?.exports) module.exports = xyMatrix;
  else window.MRWXyMatrix = xyMatrix;
})();
