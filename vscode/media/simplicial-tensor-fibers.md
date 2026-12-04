# Counting fibers in simplicial tensors

An ordered coefficient of a group word can be computed by counting the
choices that produce it. The circle calculation below shows the rule.
The same rule helps count the terms of a boundary for $S^7$ and inspect a
prime-five lift for $S^9$. [SimplicialTensors](https://github.com/flengyel/SimplicialTensors)

## One signed coefficient

Write a nonbasepoint simplex of the simplicial $r$-sphere in degree $q$
as a nondecreasing surjection from $\{0,\ldots,q\}$ to
$\{0,\ldots,r\}$. Its **cuts** are the positions $j$ where the value
increases from vertex $j-1$ to vertex $j$. In degree two of the circle
there are two nonbasepoint simplices, with cuts $\{1\}$ and $\{2\}$.
Write $a,b$ for their free group generators.

The Magnus expansion replaces $a,b$ by $1+X,1+Y$, respectively,
in the algebra of formal series in noncommuting letters. The
**weight** of a monomial is its length. A group factor with exponent
$e$ contributes $\binom ej$ when it supplies $j$ copies of its letter.
In particular, an inverse contributes $(-1)^j$. A **fiber** over a
target monomial consists of the choices of $j$ that produce that word
in order. Its signed sum is the coefficient.
[Bartholdi and Mikhailov, §1](https://arxiv.org/html/1805.10894#S1)

For $aba^{-1}b^{-1}$ the weight-two coefficients of $XY$ and $YX$
are $1$ and $-1$. The code counts only initial segments of the
requested word.

~~~python
from collections import defaultdict

def coefficient(word, target):
    prefixes = {0: 1}
    for letter, exponent in word:
        updated = defaultdict(int)
        for start, total in prefixes.items():
            stop = len(target) - start if exponent == -1 else 1
            for copies in range(stop + 1):
                end = start + copies
                if target[start:end] == letter * copies:
                    sign = (-1)**copies if exponent == -1 else 1
                    updated[end] += total * sign
        prefixes = updated
    return prefixes[len(target)]

word = (("X", 1), ("Y", 1), ("X", -1), ("Y", -1))
assert (coefficient(word, "XY"), coefficient(word, "YX")) == (1, -1)
~~~

## Counting a boundary for the 7-sphere

In degree $q$, the Milnor construction $F[S^r]$ is the free group on
the nonbasepoint simplices of $S^r$. A face deletes a vertex and
reindexes the cuts. If a value of the surjection is lost, the image
is the basepoint and the group generator maps to the identity. A
**Moore representative** in degree $q$ has its first $q$ faces
trivial. Its last face is the candidate boundary. The filtration by
commutator length, called the lower central series, gives the
Curtis spectral sequence for $S^{r+1}$.

The $S^7$ calculation uses a degree-11 source of weight two in
$F[S^6]$. Passing to normalized chains means discarding a monomial
if some cut is absent from every factor. The normalized weight-four
boundary is indexed by pairs of inverse commutator factors that cross
when brought together. At interior face $i$, fix the membership of $k$ cuts before
the deleted vertex. There are $\binom{i-3}{k}$ choices for that
membership. For each choice there are $\binom{10-i}{3-k}$
possible tails. Each unordered pair of distinct tails gives one
bracket. Expanding the two commutators in that bracket gives eight
ordered terms, four of each sign. The supports in this calculation
are disjoint.

~~~python
from math import comb

def choose(n, k):
    return comb(n, k) if 0 <= k <= n else 0

counts = [
    sum(choose(i - 3, k) * choose(choose(10 - i, 3 - k), 2)
        for k in range(i - 2))
    for i in range(3, 11)
]
assert counts == [595, 295, 145, 69, 30, 10, 0, 0]
assert sum(counts) == 1144
assert 8 * sum(counts) == 9152
~~~

The normalized boundary has **9,152 ordered terms**, split evenly
between the two signs. Four coefficient probes agree with the exact
group last face. A functional on the weight-two source pairs to one
modulo two and vanishes on the incoming Lie boundaries. The
identification of the boundary with the nonzero Curtis differential
also uses the first-page calculation and the known stable 3- and
4-stems. [Kan's allowable words](https://arxiv.org/html/1808.00681#S5) ·
[Stable stems, Table 1.1](https://arxiv.org/html/2001.04511)

## Four sphere groups at the prime two

How much of a homotopy group can one recover from a chart? Let $G$ be the
subgroup of elements of $\pi_{43}(S^{10})$ whose orders are powers of two.
Baer’s unstable Adams chart, together with the suspension calculation,
gives $|G|=32$ and $|2G|=2$, where $2G$ is the image of doubling.
Each cyclic summand of order $2^k$ contributes a factor $2^{k-1}$ to
the order of $2G$. Thus exactly one summand has order four and the other
three have order two. [Chart calculation and proof](https://github.com/flengyel/SimplicialTensors/blob/d4ee8c92c5ac2d2b4299123f4436b54085a602ec/docs/research/unstable_sphere_groups_at_two.md#doubling-in-the-33-stem-of-the-10--and-11-spheres)

Write $C_m$ for the cyclic group of order $m$. The chart comparisons give
the following 2-primary subgroups.

| Homotopy group | 2-primary subgroup |
| --- | --- |
| $\pi_{43}(S^{10})$ | $C_4\oplus C_2^3$ |
| $\pi_{44}(S^{10})$ | $C_8\oplus C_2^3$ |
| $\pi_{44}(S^{11})$ | $C_8\oplus C_2^4$ |
| $\pi_{48}(S^{15})$ | $C_8\oplus C_4\oplus C_2^4$ |

For $\pi_{49}(S^{16})$ the same comparison determines the order of the
2-primary subgroup, $2^{13}$. Its cyclic decomposition remains open in
this calculation. [Comparison arguments](https://github.com/flengyel/SimplicialTensors/blob/d4ee8c92c5ac2d2b4299123f4436b54085a602ec/docs/research/unstable_sphere_groups_at_two.md) · [Reproduce the chart data](https://github.com/flengyel/SimplicialTensors/blob/d4ee8c92c5ac2d2b4299123f4436b54085a602ec/docs/experiments/sphere_adams_comparison.md)

## What the prime-five probes show

For $S^9$, four weight-25 lifts give $5I_4$ when their last faces are
evaluated on four selected monomials, where $I_4$ is the
four-by-four identity matrix. This is an integral obstruction to
those representatives being cycles. Lift a cycle modulo five to an integral chain. Its alternating
boundary is divisible by five. The quotient represents the
**integral Bockstein**. The resulting four leading cycles have marked
coefficient matrix $I_4$.

For one corrected lift, let $P_2$ square each group generator.
If the last face of a word $w$ starts in weight $k$, replacing $w$
by $P_2(w)w^{-2^k}$ clears weight $k$. Applying the rule at
weights 26 through 28 leaves a nonzero weight-29 coefficient.
A reverse enumeration starts from the desired monomial and finds
one coefficient of a Lie chain whose boundary is 29 times that
weight-29 cycle. The integers $-3750$ and $15000$ are the two
signed sums before the common scaling shown below.

~~~python
from math import prod

scale = prod(2**29 - 2**k for k in (26, 27, 28))
assert -3750 * scale == -190405816589304095016222720000
assert 15000 * scale == 761623266357216380064890880000
~~~

At weight 625 the sampled boundary equations have full rank on the
12 marked probes and on a family of six factored probes. A factored
probe represents a sum of ordered coefficients. Full rank excludes
both families as detectors of the class.
The stable comparison establishes the nonzero differential. A
direct evaluation of the corrected group last face at weight 625
remains open. [Accelerated Curtis sequence](https://arxiv.org/html/1503.08314v3#S3.SS6) ·
[Secondary Adams differentials](https://nyjm.albany.edu/j/2023/29-27p.pdf#page=18)

The Python blocks above run with the standard library. They reproduce
the coefficient recurrence, the crossing count and the integer scaling.
For a SimplicialTensors working checkout containing the full experiments,
install its Python dependencies and run the following commands.

~~~sh
PYTHONPATH=src python3 experiments/filtered_sphere_fibers.py
PYTHONPATH=src python3 experiments/curtis_stem38_group_probes.py
PYTHONPATH=src python3 experiments/curtis_stem38_group_probes.py --detector
~~~
