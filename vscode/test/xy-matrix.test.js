'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { convert } = require('../src/xyMatrix');

test('Xy-pic conversion preserves directional labels, offsets, arrow styles, and matrix spacing', () => {
  const source = String.raw`\xymatrix@C=3em@R=2em{
  A \ar@{-->}@<.5ex>[1,2]_<{\text{first, then}} \ar@/^/[d]^>{g} & B \ar@{|->}[r]|{h} & C \\
  D & E \ar@{^{(}->}[r]^-{f} & F
}`;
  const expected = String.raw`\begin{tikzcd}[column sep=3em, row sep=2em]
  A \arrow[drr, dashed, shift left=.5ex, "{\text{first, then}}"{swap, pos=0}] \arrow[d, bend left, "{g}"{pos=1}] & B \arrow[r, maps to, "{h}"{description}] & C \\
  D & E \arrow[r, hook, "{f}"{pos=0.5}] & F
\end{tikzcd}`;
  assert.equal(convert(source), expected);
  assert.equal(convert('$$\n' + source + '\n$$'), expected);
  assert.equal(convert('~~~xymatrix\n' + source + '\n~~~'), expected);
});

test('nested TeX and comments keep the original cell and label boundaries', () => {
  const source = String.raw`\xymatrix{
A \% % \ar[l] & hidden \\
\ar[r]^{\text{a "quote", [x]}} & {\begin{smallmatrix} a & b \\ c & d\end{smallmatrix}}
}`;
  const expected = String.raw`\begin{tikzcd}
  A \% % \ar[l] & hidden \\
 \arrow[r, "{\text{a "quote", [x]}}"] & {\begin{smallmatrix} a & b \\ c & d\end{smallmatrix}}
\end{tikzcd}`;
  assert.equal(convert(source), expected);
});

test('comments between arrow tokens and in a nested label do not change the arrow', () => {
  const source = String.raw`\xymatrix{
A \ar% hidden } & \\
  [r]^% before the label
  {f_{\alpha}% comment about \hole
  } & B
}`;
  const expected = String.raw`\begin{tikzcd}
  A \arrow[r, "{f_{\alpha}% comment about \hole
  }"] & B
\end{tikzcd}`;
  assert.equal(convert(source), expected);
});

test('arrows can use explicitly empty cells as endpoints', () => {
  assert.equal(convert(String.raw`\xymatrix{A \ar[r] & }`), [
    String.raw`\begin{tikzcd}[nodes in empty cells]`,
    String.raw`  A \arrow[r] & `,
    String.raw`\end{tikzcd}`,
  ].join('\n'));
  assert.match(convert(String.raw`\xymatrix{\ar[r] & B}`), /\[nodes in empty cells\]/);
  assert.match(convert(String.raw`\xymatrix{A \ar[r] & % empty
}`), /\[nodes in empty cells\]/);
  assert.doesNotMatch(convert(String.raw`\xymatrix{A \ar[r] & B & }`), /nodes in empty cells/);
});

test('Xy-pic direction pairs, self-loops and fractional labels produce standard TikZ-cd', () => {
  const source = String.raw`\xymatrix{
  A && B \\
  C \ar@{-->}@(ru,ul)[rr]^(.3){f} && D \ar@(r,u)[]_{\ell}
}`;
  const expected = String.raw`\begin{tikzcd}
  A &  & B \\
  C \arrow[rr, dashed, out=45, in=135, distance=3pc, "{f}"{pos=.3}] &  & D \arrow[to=2-3, out=0, in=90, distance=3pc, "{\ell}"{swap}]
\end{tikzcd}`;
  assert.equal(convert(source), expected);
});

test('fixed-length Xy-pic bends keep the original dimension and reverse signed lengths', () => {
  const source = String.raw`\xymatrix{A \ar@/^1pc/[r]^f \ar@/_6pt/[r]_g \ar@/_-.5ex/[r]^h & B}`;
  const expected = String.raw`% Load \usepackage{quiver} in the preamble.
\begin{tikzcd}
  A \arrow[r, curve={pos=1/3,height=-\dimexpr 1pc*4/3\relax}, "{f}"] \arrow[r, curve={pos=1/3,height=\dimexpr 6pt*4/3\relax}, "{g}"{swap}] \arrow[r, curve={pos=1/3,height=-\dimexpr .5ex*4/3\relax}, "{h}"] & B
\end{tikzcd}`;
  assert.equal(convert(source), expected);
});

test('Xy-pic two-cells connect the two distinct functor paths in editable TikZ', () => {
  const source = String.raw`\xymatrix{
    \mathcal{A} \rtwocell^{F_i}_{G^j}{t} & \mathcal{B} \ltwocell^H_K{\eta}
  }`;
  const tikz = convert(source);
  assert.match(tikz, /\\arrow\[r, curve=\{pos=1\/3,height=-\\dimexpr 8\.75pt\*4\/3\\relax\}, ""\{coordinate, name=mrwxy-1-1-1-upper\}, "\{F_i\}"\]/);
  assert.match(tikz, /\\arrow\[r, curve=\{pos=1\/3,height=\\dimexpr 8\.75pt\*4\/3\\relax\}, ""\{coordinate, name=mrwxy-1-1-1-lower\}, "\{G\^j\}"\{swap\}\]/);
  assert.match(tikz, /\\arrow\[Rightarrow, from=mrwxy-1-1-1-upper, to=mrwxy-1-1-1-lower, "\{t\}"\]/);
  assert.match(tikz, /\\arrow\[l, curve=\{[^}]+\}, ""\{coordinate, name=mrwxy-1-2-1-upper\}/);
  assert.match(tikz, /\\arrow\[Rightarrow, from=mrwxy-1-2-1-upper, to=mrwxy-1-2-1-lower, "\{\\eta\}"\]/);
  assert.doesNotMatch(tikz, /twocell|\\xymatrix/);
});

test('unsupported Xy-pic constructs fail rather than yielding partial TikZ', () => {
  for (const [source, message] of [
    [String.raw`\xymatrix{A \ar[r] & B} plus \xymatrix{C}`, /one standalone/],
    [String.raw`\xymatrix{A \ar[r]^{f_{\alpha}} & B`, /Unclosed Xy-pic group/],
    [String.raw`\xymatrix{A \ar@{...>}[r] & B}`, /arrow style/],
    [String.raw`\xymatrix{A \ar@/^2bm/[r] & B}`, /numeric TeX dimension/],
    [String.raw`\xymatrix{A \ar@(r,u)@/^/[r] & B}`, /Repeated Xy-pic arrow modifier/],
    [String.raw`\xymatrix{A \ar@(north,u)[r] & B}`, /two compass directions/],
    [String.raw`\xymatrix{A \ar[]^f}`, /self-loop needs a direction pair/],
    [String.raw`\xymatrix{A \ar[r]^(1.2){f} & B}`, /label fraction/],
    [String.raw`\xymatrix{A \ar"name" & B}`, /Named targets/],
    [String.raw`\xymatrix{A \ar[r]^f^g & B}`, /Repeated Xy-pic label/],
    [String.raw`\xymatrix{A \ar[rr] & B}`, /outside the matrix/],
    [String.raw`\xymatrix{A \ar[r]|\hole & B}`, /arrow label/],
    [String.raw`\xymatrix{A \rtwocell^F_G{t}}`, /outside the matrix/],
    [String.raw`\xymatrix{A \rtwocell^F_G{^t} & B}`, /orientation or placement switch/],
    [String.raw`\xymatrix{A \rtwocell^F^G{t} & B}`, /Repeated Xy-pic two-cell label/],
    [String.raw`\xymatrix{A \xuppertwocell[r]{} & B}`, /decoration/],
    [String.raw`\xymatrix{*+[F]{A} \ar[r] & B}`, /decoration/],
    [String.raw`\xymatrix{A \ar[r] & \begin{smallmatrix} a & b\end{smallmatrix}}`, /Wrap a LaTeX environment/],
  ]) assert.throws(() => convert(source), message);
});
