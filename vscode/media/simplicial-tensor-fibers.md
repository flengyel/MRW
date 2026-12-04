# Counting fibers in simplicial tensors

When a product is expanded, several choices of terms can give the
same expression. To find that expression's coefficient, add the
contributions of those choices. The first example does this for a
word in two letters. The second uses the positions of the letters
to test which sums can come from deleting vertices. Both examples
begin with maps of finite ordered sets.

## From the standard simplex to a sphere

For $n\ge 0$, write $[n]=\lbrace 0,\ldots,n\rbrace$ with its usual order.
A map $f:[p]\to[q]$ is **nondecreasing** if $f(i)\le f(j)$
whenever $i\le j$ in $[p]$. The **simplex category** $\Delta$
has the finite ordinals $[n]$ as objects and the nondecreasing
maps as morphisms, with ordinary function composition. Write
$\Delta([q],[r])$ for the set of its maps $[q]\to[r]$.

### Simplicial sets and maps

A **simplicial set** is a functor $K:\Delta^{\mathrm{op}}\to\mathbf{Set}$,
where $\Delta^{\mathrm{op}}$ has the same objects as $\Delta$ and
reverses its arrows, and $\mathbf{Set}$ is the category of sets and
functions. For $q\ge0$, write $K_q=K([q])$ for the set of simplices
in degree $q$. Its elements are called $q$-simplices. Those in
degree zero are vertices, and those in degree one are edges.

For $\theta:[p]\to[q]$ in $\Delta$, write $\theta^{\mathrm{op}}$
for the corresponding arrow $[q]\to[p]$ in $\Delta^{\mathrm{op}}$.
The function $K(\theta^{\mathrm{op}}):K_q\to K_p$ is called
restriction along $\theta$. When $K$ is understood, write $\theta^*$
for this function.

<details>
<summary>How restrictions compose</summary>

The identity on $[q]$ induces the identity on $K_q$. For
$\psi:[m]\to[p]$, restricting a $q$-simplex along $\theta$ and then
along $\psi$ gives the same $m$-simplex as restricting along
$\theta\circ\psi$. This is the functor law
$(\theta\circ\psi)^*=\psi^*\circ\theta^*$.

</details>

A **map of simplicial sets** $\alpha:K\to L$ is a natural transformation
between the functors. Its component in degree $q$ is a function
$\alpha_q:K_q\to L_q$. For every $\theta:[p]\to[q]$ in $\Delta$,
the two paths in the square agree as functions $K_q\to L_p$.

![The naturality square. From K_q to L_p, either apply the degree-q component and restrict in L, or restrict in K and apply the degree-p component.](simplicial-naturality.svg)

<details>
<summary>Read the square at an edge</summary>

Take $q=1$ and $p=0$. The map $\theta:[0]\to[1]$ sending $0$ to
$1$ selects vertex $1$. For an edge $x\in K_1$, the square says
that vertex $1$ of the edge $\alpha_1(x)$ is the image under
$\alpha_0$ of vertex $1$ of $x$.

</details>

<details>
<summary>TikZ source for the naturality square</summary>

~~~latex
\Large
\begin{tikzcd}[column sep=4em, row sep=2.5em]
K_q \arrow[r,"\alpha_q"] \arrow[d,"K(\theta^{\mathrm{op}})"'] &
L_q \arrow[d,"L(\theta^{\mathrm{op}})"] \\
K_p \arrow[r,"\alpha_p"'] & L_p
\end{tikzcd}
~~~

</details>

### The standard simplex

For $r\ge0$, the **standard $r$-simplex** $\Delta[r]$ is the simplicial
set with

$$
\Delta[r]_q=\Delta([q],[r]).
$$

The restriction of $f\in\Delta[r]_q$ along $\theta$ is $f\circ\theta$.

The **value list** of $f:[q]\to[r]$ is $(f(0),\ldots,f(q))$.
It has $q+1$ entries, indexed from $0$ to $q$. When the map is
nondecreasing, the entries satisfy $f(0)\le\cdots\le f(q)$.
Conversely, a list $(a_0,\ldots,a_q)$ with $a_0\le\cdots\le a_q$
in $[r]$ defines the nondecreasing map $f:[q]\to[r]$ given by
$f(k)=a_k$ for $k\in[q]$.
[Kerodon, Simplicial Sets](https://kerodon.net/tag/0004)

### Identify the boundary simplices

Here $r\ge1$. A nondecreasing injection $[r-1]\to[r]$ has $r$
elements in its image, so it omits exactly one value $i\in[r]$.
Write $\delta^i$ for the **coface map** that omits $i$. Its value list
consists of the remaining values in increasing order.

A map $f:[q]\to[r]$ **factors through** $\delta^i$ if there is a
nondecreasing map $g:[q]\to[r-1]$ with $f=\delta^i\circ g$.
This is equivalent to $f$ omitting $i$.

In degree $q$, the **face opposite vertex $i$** consists of all
$f\in\Delta[r]_q$ that factor through $\delta^i$. For the fixed $r$,
let $B_q$ be the union of the faces in degree $q$. By the
factorization criterion,

$$
B_q=\{f\in\Delta[r]_q\mid f\text{ omits at least one value of }[r]\}.
$$

For a nondecreasing map $\theta:[p]\to[q]$, the values of
$f\circ\theta$ all occur among the values of $f$. Thus a restriction
sends $B_q$ into $B_p$. The **boundary** $\partial\Delta[r]$ is the
simplicial set with degree-$q$ set $B_q$ and those restrictions.
[Kerodon, Boundary of a Standard Simplex](https://kerodon.net/tag/000R)

<details>
<summary>Factor through a coface</summary>

For $k\in[r-1]$, the value $\delta^i(k)$ is $k$ when $k<i$ and
$k+1$ when $k\ge i$. Every value of $\delta^i\circ g$ lies
in the image of $\delta^i$, so this composite omits $i$. Conversely,
if $f$ omits $i$, define $g(k)$ as the unique preimage of $f(k)$
under $\delta^i$ for each $k\in[q]$. These preimages are
nondecreasing because $\delta^i$ lists its image in increasing order.

For $r=2$ and $i=1$, the injection $\delta^1:[1]\to[2]$ has
value list $(0,2)$. It represents the edge from vertex $0$ to vertex
$2$ in $\Delta[2]$. The map $f:[2]\to[2]$ with list $(0,0,2)$
factors as $\delta^1\circ g$, where $g:[2]\to[1]$ has list
$(0,0,1)$. Applying $\delta^1$ to the three entries of $g$
gives $(0,0,2)$.

A given coface map omits one value. The constant map with list
$(0,0,0)$ omits both $1$ and $2$, so it factors through both
$\delta^1$ and $\delta^2$.

</details>

### The quotient and its basepoint

A map missing vertex $i$ represents a simplex in the boundary face
opposite $i$. Identifying the boundary of a closed geometric
$r$-simplex to one point gives a space homeomorphic to the $r$-sphere.
The simplicial quotient identifies all the maps in $B_q$ in each degree.
[Kerodon, Geometric Realization](https://kerodon.net/tag/001X)

To construct $S^r$ for $r\ge1$, put the following relation on
the maps $f,g\in\Delta[r]_q$ in each degree.

$$
f\sim_q g\quad\Longleftrightarrow\quad f=g\ \text{or}\ f,g\in B_q.
$$

Write $\overline f$ for the equivalence class of $f$. The set
$S^r_q=\Delta[r]_q/{\sim_q}$ consists of these classes.

Let $c_q:[q]\to[r]$ be the constant map $c_q(k)=0$ for all $k\in[q]$.
It omits $1$ because $r\ge1$, so $c_q\in B_q$. Its equivalence
class is the set of all boundary maps in degree $q$. Denote
this class by $*_q$.

$$
*_q=\overline{c_q}=B_q.
$$

A **basepoint** of a set is a chosen element. We choose $*_q$
as the basepoint of $S^r_q$.

For a nondecreasing map $\theta:[p]\to[q]$, define the
restriction $S^r_q\to S^r_p$ by

$$
\overline f\longmapsto\overline{f\circ\theta}.
$$

These restrictions make $S^r$ a simplicial set and send $*_q$ to
$*_p$. Write $S^r=\Delta[r]/\partial\Delta[r]$ for this **simplicial
$r$-sphere**.

<details>
<summary>Why restriction passes to the quotient</summary>

If $f=g$, their restrictions agree. If $f,g\in B_q$, both
restrictions belong to $B_p$ and give the same class there.
Thus the restriction depends only on the class of $f$.
Restriction along an identity fixes every class. Restricting
$\overline f$ along $\theta$ and then along $\psi$ gives
$\overline{f\circ\theta\circ\psi}$, the restriction along
$\theta\circ\psi$. Finally, $c_q\circ\theta=c_p$ gives the formula
for restriction on the basepoint.

</details>

### The map selecting the basepoint

For the standard $0$-simplex, the formula gives

$$
\Delta[0]_q=\Delta([q],[0])=\{u_q\},
$$

where $u_q:[q]\to[0]$ is the unique nondecreasing map to $[0]=\{0\}$.
Restricting $u_q$ along any nondecreasing map $[p]\to[q]$ gives
$u_p$. Since each degree has one simplex, $\Delta[0]$ is
**terminal**. Every simplicial set has exactly one map to it.

To select the basepoint of the sphere, use the map of simplicial
sets $b:\Delta[0]\to S^r$. Its function in degree $q$ is

$$
b_q:\Delta[0]_q\to S^r_q,\qquad b_q(u_q)=*_q=\overline{c_q}=B_q.
$$

These functions commute with restrictions because $u_q$ restricts
to $u_p$ and $*_q$ restricts to $*_p$.

A **non-basepoint $q$-simplex** is any class of $S^r_q$ other than
$*_q$. Each such class is a singleton $\{f\}$, where
$f:[q]\to[r]$ is a nondecreasing surjection, meaning that $f$ takes
every value of $[r]$. We label the class by $f$ and often write
its value list.

<details>
<summary>Maps to and from the terminal simplex</summary>

A map $K\to\Delta[0]$ has only one possible component $K_q\to\{u_q\}$
in each degree. Both paths in the naturality square send each
simplex in $K_q$ to $u_p$.

To specify a map $\Delta[0]\to K$, choose a vertex in $K_0$.
The simplex $u_q$ is the restriction of $u_0$ along $u_q:[q]\to[0]$,
so the image of $u_q$ must be the restriction of the chosen vertex
along that arrow. These choices commute with restrictions by
the functor law. Every map $[0]\to[r]$ with $r\ge1$ omits a value.
Thus $*_0$ is the only vertex of $S^r$, and $b$ is the unique map
$\Delta[0]\to S^r$.

</details>

<details>
<summary>The map from the boundary to the terminal simplex</summary>

In the construction of $S^r$, the unique map
$\partial\Delta[r]\to\Delta[0]$ sends every $f\in B_q$ to $u_q$.
Following it by $b$ sends every boundary $q$-simplex to $*_q$,
which is also the value of the quotient map $\Delta[r]\to S^r$
on the boundary.

</details>

<details>
<summary>What maps can pass through the quotient?</summary>

Let $K$ be a simplicial set with chosen basepoint vertex $v\in K_0$. Its restriction along $[q]\to[0]$ is
the basepoint simplex $v_q\in K_q$. Suppose a simplicial map
$h:\Delta[r]\to K$ has functions $h_q:\Delta[r]_q\to K_q$ that
send every element of $B_q$ to $v_q$. Then $h_q$ has one value on
each class, so the rule $\overline f\mapsto h_q(f)$ defines a map
$S^r\to K$ in each degree and sends $*_q$ to $v_q$. These rules
commute with restrictions since $h$ does. This map is unique
because every class has a representative.

</details>

<details>
<summary>Build the simplicial 2-sphere from a triangle</summary>

For $r=2$ and $q=1$, the six maps in $\Delta[2]_1$ have lists
$(0,0)$, $(0,1)$, $(0,2)$, $(1,1)$, $(1,2)$, and $(2,2)$.
Each misses a value in $[2]$, so these six maps form the
single class $*_1$. In degree zero the three maps with lists
$(0)$, $(1)$, and $(2)$ form the class $*_0$.
In degree two, the identity map $[2]\to[2]$ with list $(0,1,2)$
gives the only singleton class. Its faces give $*_1$, since deleting
any entry leaves only two values. In degree three, $q=3$ and $r=2$. A
nondecreasing surjection $[3]\to[2]$ takes the three values $0,1,2$
in four entries, so exactly one value is repeated. The three
non-basepoint simplices have value lists $(0,0,1,2)$, $(0,1,1,2)$,
and $(0,1,2,2)$.

Geometric realization glues ordinary topological simplices along
the maps of a simplicial set. It realizes $\Delta[2]$ as a closed
triangle and the quotient as that triangle with its entire boundary
identified to one point. This point is the topological basepoint.
Its open neighborhoods are the complements of compact subsets of the
open disk. The resulting space is the one-point compactification
of the open disk, which is homeomorphic to the topological sphere
$S^2$.
[Kerodon, Geometric Realization](https://kerodon.net/tag/001X)

</details>

### Faces, degeneracies, and cuts

For $q\ge1$ and $i\in[q]$, the coface map $\delta^i:[q-1]\to[q]$
induces a **face operator** $d_i:K_q\to K_{q-1}$ on a simplicial
set $K$. It restricts a simplex in degree $q$ along $\delta^i$.
For $f:[q]\to[r]$ in the standard simplex, $d_i(f)=f\circ\delta^i$.
The value list of $d_i(f)$ is therefore obtained by deleting entry
$i$ from the value list of $f$. For example, applying $d_i$ to the
identity $[q]\to[q]$ gives the simplex represented by $\delta^i$.

For $q\ge0$ and $i\in[q]$, the **degeneracy operator**
$s_i:K_q\to K_{q+1}$ restricts along the nondecreasing surjection
$[q+1]\to[q]$ which sends both $i$ and $i+1$ to $i$ and takes
each other value once. On a value list this repeats entry $i$.
In the sphere, if deleting entry $i$ leaves a list that misses
a value in $[r]$, then the face of $\overline f$ is $*_{q-1}$.

For a nondecreasing surjection $f:[q]\to[r]$, its **cut set** is

$$
C(f)=\{j\in\{1,\ldots,q\}\mid f(j-1)<f(j)\}.
$$

Each **cut** is the index of the entry where the value increases.
The list begins at $f(0)=0$ and ends at $f(q)=r$. Every increase
is by one, since a larger jump would skip a value of $[r]$.
Going from $0$ to $r$ takes $r$ such increases, so $C(f)$ has
exactly $r$ elements.

To recover the map from the cut positions, choose a subset
$J\subseteq \{1,\ldots,q\}$ of size $r$. Define
$f_J:[q]\to[r]$ by

$$
f_J(k)=\bigl|\{j\in J\mid j\le k\}\bigr|\qquad(k\in[q]).
$$

The value $f_J(k)$ counts the chosen positions up through index $k$.
The list starts at $0$, ends at $r$, and increases by one precisely
at the positions in $J$. It therefore takes every value in $[r]$,
and $C(f_J)=J$. For a nondecreasing surjection $f$, counting the
increases in $C(f)$ up through index $k$ gives $f(k)$, so
$f_{C(f)}=f$.

For the degree-three simplices of $S^2$, **$q=3$ and $r=2$**.
Here $q$ is the degree of the simplex and $r$ is the dimension
of the sphere. Each list in the table represents a nondecreasing
surjection $f:[3]\to[2]$. Its four entries give $f(0),f(1),f(2),f(3)$
in order, and each of $0,1,2$ occurs. Each cut set has two elements
because the values increase twice, from $0$ to $1$ and from $1$ to $2$.
For example, $J=\{2,3\}$ gives $f_J(0)=f_J(1)=0$, $f_J(2)=1$,
and $f_J(3)=2$. Reading those values back, the increases occur
at indices $2$ and $3$.

| Cut set $J$ | Value list of $f_J:[3]\to[2]$ |
| --- | --- |
| $\{2,3\}$ | $(0,0,1,2)$ |
| $\{1,3\}$ | $(0,1,1,2)$ |
| $\{1,2\}$ | $(0,1,2,2)$ |

<details>
<summary>Delete and repeat a vertex in degree three</summary>

Apply $d_1$ to $(0,0,1,2)$. The result $(0,1,2)$ still takes
all three values. Apply the same face to $(0,1,2,2)$. The result
$(0,2,2)$ misses $1$, so the face is $*_2$.

A simplex is **degenerate** if it is the result of a degeneracy
applied to a simplex in lower degree. For instance,
$(0,1,1,2)=s_1(0,1,2)$ is degenerate and is still a non-basepoint
simplex of $S^2$. It survives the quotient because all three
values occur.

</details>

## One signed coefficient

### The free group and its Magnus expansion

In degree $q$, form the **free group** on the non-basepoint simplices
of $S^r$. Its elements are represented by words in those generators
and their formal inverses. Multiply by concatenating and cancelling
adjacent inverse pairs. The empty group word represents the identity.
Write $F[S^r]_q$ for this group. A face or degeneracy acts on each
generator by the corresponding operation on its simplex. A generator
whose image simplex is the basepoint maps to the group identity.
Together these groups and maps form Milnor's free simplicial group
$F[S^r]$. [Bartholdi and Mikhailov, §1.3](https://arxiv.org/html/1805.10894#S1.SS3)

Use $r=1$ and $q=2$ for the first calculation. The two non-basepoint
simplices of the circle in this degree are $(0,1,1)$ and $(0,0,1)$.
Let $a$ and $b$ be their respective generators in $F[S^1]_2$.
Give $a$ a formal letter $X$ and $b$ a formal letter $Y$. A **word in
$X,Y$** is a finite ordered list of those letters. For instance, $XYX$ has
first letter $X$, second letter $Y$, and third letter $X$.
The empty word is written $1$. The **weight** of a word is its length.

A **formal series** assigns an integer coefficient to each word in
$X,Y$, including the empty word. Add coefficientwise, and multiply
by concatenating words. To find
the coefficient of $XY$ in a product of series, sum over its three
splits $(1,XY)$, $(X,Y)$, and $(XY,1)$, multiplying the coefficients
of the left and right parts. Every word has finitely many splits,
so each product coefficient is defined. The letters are
**noncommuting** because $XY$ and $YX$ are distinct words.

The **Magnus expansion** is the group homomorphism from $F[S^1]_2$
to the multiplicatively invertible formal series in $X,Y$ determined by

$$
\mathcal M(a)=1+X,\qquad \mathcal M(b)=1+Y.
$$

For instance, $a^{-1}$ maps to $1-X+X^2-X^3+\cdots$, where $X^j$
is a word of $j$ copies of $X$. Multiplying this series by $1+X$
gives constant coefficient one and zero coefficient on every
nonempty word. The formula for $b^{-1}$ uses $Y$. In other degrees
or for another sphere, use one letter per non-basepoint simplex.
[Bartholdi and Mikhailov, §1.1](https://arxiv.org/html/1805.10894#S1.SS1)

<details>
<summary>What happens when a group word cancels?</summary>

The written word $aa^{-1}$ represents the identity. In its Magnus
expansion the coefficient of $X^2$ receives $+1$ from $1\cdot X^2$
and $-1$ from $X\cdot(-X)$. Their sum is zero.

</details>

### The fiber of a target word

In a product of Magnus series, choose one term from each factor,
in the written order. Each chosen term consists of a coefficient
and a word. A generator offers lengths zero and one, both with coefficient one.
An inverse offers lengths $0,1,2,\ldots$, and a choice of length $j$
contributes sign $(-1)^j$.
Keep the length choices as a tuple. There is a function sending
each tuple to the word obtained by concatenating the words in its chosen terms.
The **fiber over a target word** $W$ is the inverse image of $W$
under this function. The coefficient of $W$ is the sum of the
products of the signs over this fiber.

Take the group word $aba^{-1}b^{-1}$. A choice of lengths
$(j_1,j_2,j_3,j_4)$ lies in $\{0,1\}^2\times\mathbb Z_{\ge0}^2$.
The function sends it to $X^{j_1}Y^{j_2}X^{j_3}Y^{j_4}$ in the set
of finite words in $X,Y$. This choice contributes $(-1)^{j_3+j_4}$
to the coefficient of that word.

| Target word | Tuples in its fiber | Signs | Coefficient |
| --- | --- | --- | ---: |
| $XY$ | $(1,1,0,0)$, $(1,0,0,1)$, $(0,0,1,1)$ | $+1,-1,+1$ | $1$ |
| $YX$ | $(0,1,1,0)$ | $-1$ | $-1$ |

<details>
<summary>Allow integer exponents in a group word</summary>

For an integer exponent $e$ and a nonnegative integer $j$, the
coefficient of $X^j$ in $(1+X)^e$ is the generalized binomial
coefficient $\binom{e}{j}$. It equals $1$ at $j=0$ and
$e(e-1)\cdots(e-j+1)/j!$ for $j>0$. In this form the terms of
one factor may contribute integers other than signs. The coefficient
of a target word is still the sum of the products of the chosen
coefficients over its fiber.

</details>

<details>
<summary>Compute the two coefficients by counting prefixes</summary>

A prefix of a word is an initial segment. After reading some factors,
keep the signed count for each prefix of the target. A choice of length
$j$ extends a prefix only if the next $j$ letters all match the
letter of the current factor. The code represents a group word by
its sequence of formal letters and exponents $+1$ or $-1$.

~~~python
from collections import defaultdict


def coefficient(factors, target):
    prefixes = {0: 1}
    for letter, exponent in factors:
        updated = defaultdict(int)
        for start, total in prefixes.items():
            remaining = len(target) - start
            limit = remaining if exponent == -1 else min(1, remaining)
            for copies in range(limit + 1):
                end = start + copies
                if target[start:end] == letter * copies:
                    sign = (-1)**copies if exponent == -1 else 1
                    updated[end] += total * sign
        prefixes = updated
    return prefixes.get(len(target), 0)


factors = (("X", 1), ("Y", 1), ("X", -1), ("Y", -1))
assert (coefficient(factors, "XY"), coefficient(factors, "YX")) == (1, -1)
assert coefficient((("X", 1), ("X", -1)), "XX") == 0
~~~

</details>

<a id="an-order-two-cycle-in-an-integral-lie-complex"></a>

## An order-two class in integral Lie homology

### From simplices to chains

Let $A_q$ be the **free abelian group** on the non-basepoint
$q$-simplices of $S^2$. Its elements are the finite integer linear
combinations of those simplices. Faces and degeneracies act linearly,
with a basepoint image counted as zero. For the basis simplex with cuts
$i<j$, write $c_{ij}$, with the degree specified by the context.

For each $w\ge 1$, the tensor power $A_q^{\otimes w}$ over $\mathbb Z$
has a basis of ordered products of $w$ basis simplices. For instance,
for basis simplices $a,b$ of $A_q$, write $ab$ for $a\otimes b$.
The **tensor algebra** is the direct sum of these powers, with
$\mathbb Z$ in weight zero and multiplication by concatenation.
For elements $a,b,c$ of this algebra, the **Lie bracket** is
$[a,b]=ab-ba$. This operation is bilinear and alternating, meaning
$[a,a]=0$, and satisfies the Jacobi identity

$$
[a,[b,c]]+[b,[c,a]]+[c,[a,b]]=0.
$$

The subgroup generated from $A_q$ by taking brackets is the free Lie
algebra on $A_q$ over $\mathbb Z$. Its weight-two part $L^2_q$ is spanned
by brackets of two basis simplices. There is one basis bracket per
unordered pair of distinct simplices. We write its two factors in
increasing order of their cut lists, comparing the first cut before
the second.

<details>
<summary>Why one bracket per unordered pair is a basis</summary>

Bilinearity and $[a,a]=0$ give $[a,b]=-[b,a]$. Thus the
increasing pairs span. When each bracket is expanded as $ab-ba$,
its coefficient on the increasing word $ab$ is one.
No other increasing bracket has that word in its expansion.
These coefficients show that the brackets are independent.

</details>

A **chain complex** of abelian groups consists of groups $C_q$ and
boundary maps $\partial:C_q\to C_{q-1}$ with $\partial^2=0$.
Take $C_{-1}=0$ for complexes starting in degree zero. An element of
$C_q$ is a chain. A chain with zero boundary is a **cycle**, and a
chain of the form $\partial v$ for some $v\in C_{q+1}$ is a **boundary**.
A **filling** of a cycle is a chain whose boundary is that cycle.
The homology group $H_q$ is the group of cycles modulo the subgroup
of boundaries.

For $q\ge1$ the boundary on $L^2_q$ is the alternating sum of the face
maps in degree $q$,

$$
\partial=\sum_{i=0}^q(-1)^i d_i.
$$

We use the **normalized chain complex** $C_q$ obtained by quotienting
$L^2_q$ by the subgroup generated by the images of degeneracies.
A basis bracket survives in $C_q$ exactly when its cut lists together
cover all $q$ cuts. Indeed, if they both miss cut $j$, both repeat
a vertex at positions $j-1,j$ and the whole bracket is the image
under $s_{j-1}$ of a bracket in degree $q-1$. Conversely, a degeneracy
repeats an entry at the same position in both factors, so both miss
that cut.

<details>
<summary>Why the boundary squares to zero and descends to the quotient</summary>

Deleting vertices $i<j$ in the two possible orders gives
$d_i d_j=d_{j-1}d_i$. In $\partial^2$ these two composites
have opposite signs, so all terms cancel. The equality remains
valid after linear extension and after identifying every basepoint
image with zero. On a degenerate chain $s_i v$, the faces $d_i$
and $d_{i+1}$ each undo the repetition and cancel in the alternating
sum. Every other face is again a degeneracy of a face of $v$.
The degenerate subgroup therefore maps to the degenerate subgroup in
the next lower degree. [Kerodon, The Homology of Simplicial Sets](https://kerodon.net/tag/00Q9)

</details>

### The cut fibers and a choice of species

To form the **cut fibers** of a tensor word, label its $w$ factor
positions by $1,\ldots,w$. Let $J_k$ be the cut set in factor $k$.
Take the function from the set of pairs $(k,j)$ with $j\in J_k$ to
$\{1,\ldots,q\}$ which sends $(k,j)$ to $j$. The fiber at cut $j$
can therefore be written as the set

$$
U_j=\{k: j\in J_k\}.
$$

Its members are the factors that contain this cut. Choose an unordered
pair of members of $U_j$ in $\binom{|U_j|}{2}$ ways. Summing the
counts over $j$ gives the total $\nu$ of shared pairs.

<details>
<summary>List the fibers of a word and follow one face</summary>

In degree four take the two-factor word $c_{13}c_{24}$. The fibers
at cuts $1,2,3,4$ are respectively $\{1\},\{2\},\{1\},\{2\}$, so
$\nu=0$. Deleting vertex $2$ merges cuts $2$ and $3$ and gives
the word $c_{12}c_{23}$ in degree three. The new fibers are
$\{1\},\{1,2\},\{2\}$, so $\nu=1$. At the new shared cut $2$,
factor $1$ uses its second cut and factor $2$ uses its first.

</details>

In the tensor complex, apply each face to all the factors, then
take their tensor product. Normalize by quotienting by degeneracies
as for the Lie complex. Only words covering all cuts survive. For
such a word either endpoint face loses a value in some factor and
gives zero. An interior face merges two adjacent fibers. If a factor lies in both, deleting the vertex loses a value
of that factor and the tensor term vanishes. If the two fibers are
disjoint, their members merge into one fiber. For fibers of sizes $s$
and $t$, the merge keeps every old shared pair and adds $st$ pairs.
It follows that the words with $\nu\ge p$ span a subcomplex for every
$p\ge0$. These subcomplexes shrink as $p$ increases, giving a
**decreasing filtration**. Intersecting them with the Lie chains gives
the filtration of the Lie complex.

A **combinatorial species** assigns a set of structures to each finite
set. A bijection of the label sets transports the structures, respecting
identity and composition. Here we use finite sets with two colors.
A member of $U_j$ has color first or second according to the position
of cut $j$ in that member's cut list. Compare the species that chooses
any pair with the species that chooses a pair of different colors.
For either species, a color-preserving bijection sends each chosen
pair to the pair of its images. Let $M$ be the count of the
different-color pairs, summed over the cuts.

<details>
<summary>Vary the species on the same three labels</summary>

Suppose a fiber contains the labels $a,b,c$, where $a,c$ have color
first and $b$ has color second. The species of all pairs has structures
$\{a,b\},\{a,c\},\{b,c\}$. Choosing different colors retains
$\{a,b\}$ and $\{b,c\}$. Choosing equal colors retains just $\{a,c\}$.
Each counts choices on the same fiber. In all three cases transport
acts on a chosen pair by relabeling its two members.

</details>

Under a surviving face, the position of a cut within its factor's
two-element list stays first or second. Thus every different-color
pair survives with its colors. The Lie chains spanned by brackets
with $M>0$ form a subcomplex. Quotienting by it discards those brackets
and keeps the boundary maps induced on the remaining ones.

### The cycle and its possible fillings

In degree three there are three basis brackets. They are cycles
because in degree two there is only one basis simplex, $c_{12}$,
and $[c_{12},c_{12}]=0$. All three give the same count $\nu$.
The count $M$ distinguishes the middle row.

| Cycle | Shared cut | Positions in the factors | $\nu$ | $M$ |
| --- | ---: | --- | ---: | ---: |
| $x=[c_{12},c_{13}]$ | 1 | first, first | 1 | 0 |
| $u=[c_{12},c_{23}]$ | 2 | second, first | 1 | 1 |
| $y=[c_{13},c_{23}]$ | 3 | second, second | 1 | 0 |

A degree-four bracket must cover four cuts with two cuts in each
factor. Its two cut sets must be disjoint, so the three ways to
partition the four cuts into pairs give all the basis brackets in
degree four. For instance, on $[c_{12},c_{34}]$ only $d_2$ survives.
It merges cuts 2 and 3 to give $[c_{12},c_{23}]$ with sign $+1$.

| Degree-four basis bracket | Integral boundary | Boundary in the quotient |
| --- | --- | --- |
| $A=[c_{12},c_{34}]$ | $u$ | $0$ |
| $B=[c_{13},c_{24}]$ | $-x+u-y$ | $-x-y$ |
| $C=[c_{14},c_{23}]$ | $x-y$ | $x-y$ |

The quotient suggests a test for whether $x$ bounds. Add the
coefficients on $x$ and $y$ modulo two. This homomorphism
vanishes on the boundary of each basis bracket and hence on
every boundary. It takes value one on $x$, so $x$ represents a
nonzero class. In the original complex $\partial(A-B+C)=2x$.
Thus the class of $x$ has **exact order two**. [The general calculation](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/experiments/baer_species_hopf_benchmarks.md)

<details>
<summary>Compute the boundaries and test the class in Python</summary>

A face reconstructs the values from the cuts and deletes the
chosen vertex. It returns no cut list if a value was lost. The
boundary omits terms whose factors are equal or fail to cover all
cuts. Put the two cut lists of each surviving term back into the
chosen order and reverse the sign if the factors were exchanged.

~~~python
from collections import Counter


def face(cuts, degree, vertex):
    values = [sum(c <= k for c in cuts) for k in range(degree + 1)]
    del values[vertex]
    if len(set(values)) < len(cuts) + 1:
        return None
    return tuple(k for k in range(1, degree) if values[k - 1] != values[k])


def boundary(left, right, degree):
    terms = Counter()
    for vertex in range(degree + 1):
        a, b = (face(cuts, degree, vertex) for cuts in (left, right))
        if a is None or b is None or a == b:
            continue
        if len(set(a + b)) != degree - 1:
            continue
        ordered = tuple(sorted((a, b)))
        terms[ordered] += (-1)**vertex * (1 if a < b else -1)
    return {bracket: value for bracket, value in terms.items() if value}


a, b, c = (1, 2), (1, 3), (2, 3)
x, u, y = (a, b), (a, c), (b, c)
assert all(boundary(*row, 3) == {} for row in (x, u, y))
dA = boundary(a, (3, 4), 4)
dB = boundary(b, (2, 4), 4)
dC = boundary((1, 4), c, 4)
assert (dA, dB, dC) == ({u: 1}, {x: -1, u: 1, y: -1}, {x: 1, y: -1})


def parity(chain):
    return (chain.get(x, 0) + chain.get(y, 0)) % 2


assert [parity(chain) for chain in (dA, dB, dC, {x: 1})] == [0, 0, 0, 1]
assert [dA.get(row, 0) - dB.get(row, 0) + dC.get(row, 0)
        for row in (x, u, y)] == [2, 0, 0]
~~~

</details>

## Counting a boundary for the 7-sphere

A **Moore representative** in $F[S^r]_q$ has $d_i w=1$ for
$0\le i<q$. Its last face $d_qw$ remains to be checked. In an additive
normalized chain complex the corresponding boundary is the signed
last face, $(-1)^q d_q$.

The **lower central series** of a group $G$ starts with $\gamma_1 G=G$.
Here $\gamma_{k+1}G$ is generated by commutators $[g,h]=g^{-1}h^{-1}gh$
with $g\in G$ and $h\in\gamma_kG$. On a free group, belonging to
$\gamma_kG$ means that the Magnus expansion has no nonconstant
coefficient in weights less than $k$. The quotient
$\gamma_kG/\gamma_{k+1}G$ keeps the weight-$k$ piece. [Bartholdi and Mikhailov, §1](https://arxiv.org/html/1805.10894#S1)

Take the group word in $F[S^6]_{11}$ constructed below. Its first
nonconstant Magnus terms have weight two. Apply the face maps to
the group word, expand each resulting word, and take the alternating
sum of the weight-four terms. After discarding terms with a common
missing cut, the sum has 1,144 brackets of two weight-two brackets. These brackets use disjoint sets of
ordered tensor words. Expanding each bracket gives eight words, four of
each sign. Thus the boundary has **9,152 ordered terms**, with 4,576
coefficients of each sign.

<details>
<summary>Where the 1,144 brackets come from</summary>

For a cut set $D$, write $g_D$ for the generator with those cuts.
Partition $\{2,\ldots,11\}$ into sets $P,Q$ of size five, with $2\in P$.
For each partition use the group commutator
$[g_{\{1\}\cup P},g_{\{1\}\cup Q}]$, or its inverse if the number of
pairs $(p,q)\in P\times Q$ with $q<p$ is odd. Multiply in increasing
order of the cut lists of $P$.

At face $i$ with $3\le i\le 10$, a factor survives when $i$ and $i+1$
belong to opposite sets. Fix the subset of $\{3,\ldots,i-1\}$
assigned to $P$ and let $k$ be its size. There are
$\binom{i-3}{k}$ ways to choose this subset. For the terms with
$i\in P$, the tail of $P$ then takes $3-k$ elements from
$\{i+2,\ldots,11\}$. There are $\binom{10-i}{3-k}$ choices of that tail.
Swapping membership of $i$ and $i+1$ gives the same face term with
opposite exponent. The blocks with the fixed earlier subset have
the terms followed by their inverses in the same tail order. The
weight-four terms of that product have one bracket for each
unordered pair of distinct tails. To see the eight words of one
bracket, let $a,b,c,d$ be its four basis letters and write
$[[a,b],[c,d]]=(ab-ba)(cd-dc)-(cd-dc)(ab-ba)$.
Each product gives four words. Summing first over $k$ and then over
the faces gives the total. [Derivation and group-face check](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/experiments/filtered_sphere_fibers.md#two-checks-on-representatives)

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
assert sum(counts) == 1_144
assert 8 * sum(counts) == 9_152
~~~

</details>

<details>
<summary>How the coefficient count enters a homotopy calculation</summary>

For a pointed topological space $Z$, the homotopy group $\pi_j(Z)$
consists of maps from the sphere $S^j$ to $Z$ carrying basepoint to
basepoint, modulo continuous deformation through such maps.
For $j\ge1$, multiply by pinching an equator to obtain two spheres
joined at their basepoints and applying one map on each. For
$j\ge2$ the group is abelian. In $\pi_j(S^r)$ the sphere is the
geometric realization of the simplicial sphere $S^r$.
Milnor's construction identifies the degree-$q$ simplicial homotopy
group of $F[S^r]$ with $\pi_{q+1}(S^{r+1})$. [Bartholdi and Mikhailov, §3.1](https://arxiv.org/html/1805.10894#S3.SS1)

A **spectral sequence** computes in successive pages. Each page has
boundary maps called differentials, and its homology gives the next
page. The **Curtis spectral sequence** uses the lower central
series of $F[S^r]$. Its first page takes homology in each weight.
A representative with boundary of a higher weight than itself may
give a later differential. The weight-two to weight-four calculation
above gives a candidate for the differential of weight increase two.
[Mikhailov, §14](https://arxiv.org/html/1808.00681#S14)

The integer $k$ in $\pi_{r+k}(S^r)$ is the **stem**. The stable
$k$-stem is the group obtained once suspension induces
isomorphisms on these groups as $r$ increases. The nonvanishing
of the differential for $S^7$ uses the first-page calculation
and the stable 3- and 4-stems. For the source, a homomorphism
on the degree-11 weight-two chains vanishes on incoming boundaries
modulo two and takes value one on the source. Four chosen
coefficients are also checked by computing the group last face
directly. [Source and target classes](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/experiments/filtered_sphere_fibers.md#two-checks-on-representatives) · [Stable stems, Table 1.1](https://arxiv.org/html/2001.04511)

</details>

## Four sphere groups at the prime two

For an abelian group, its **2-primary subgroup** consists of
the elements whose order is a power of two, including the zero
element. Write $G$ for this subgroup of $\pi_{43}(S^{10})$.
Let $2G=\{2g:g\in G\}$, the image of doubling.

<details>
<summary>Recover the cyclic summands from the group and its doubling image</summary>

The **Adams spectral sequence** is a different sequence of pages
for computing homotopy groups. A chart arranges the groups in a
page by stem and filtration. The entries that survive to the final
page describe successive quotients of the filtered homotopy group.
Recovering the whole group can require determining how those
quotients join. For instance, a cyclic group of order four and
a sum of two cyclic groups of order two each have a subgroup of order two
with quotient of order two. Doubling distinguishes them.

Here Baer's unstable Adams chart, together with the calculation
of suspension in this range, gives $|G|=32$ and $|2G|=2$.
In a cyclic group of order $2^k$ with $k\ge1$, doubling has image
of order $2^{k-1}$. By the classification of finite abelian groups,
$G$ is a sum of such cyclic groups. Its doubling image has
order two exactly when one summand has order four and all others
have order two. The order $32$ then gives three summands of
order two. [Comparison with Baer's chart](https://github.com/flengyel/SimplicialTensors/blob/d4ee8c92c5ac2d2b4299123f4436b54085a602ec/docs/research/unstable_sphere_groups_at_two.md#doubling-in-the-33-stem-of-the-10--and-11-spheres)

</details>

Write $C_m$ for the cyclic group of order $m$ and $C_m^a$ for the
direct sum of $a$ copies. Further chart comparisons give the
following subgroups.

| Homotopy group | 2-primary subgroup |
| --- | --- |
| $\pi_{43}(S^{10})$ | $C_4\oplus C_2^3$ |
| $\pi_{44}(S^{10})$ | $C_8\oplus C_2^3$ |
| $\pi_{44}(S^{11})$ | $C_8\oplus C_2^4$ |
| $\pi_{48}(S^{15})$ | $C_8\oplus C_4\oplus C_2^4$ |

For $\pi_{49}(S^{16})$ the comparison determines the order of
the 2-primary subgroup, $2^{13}$. Its cyclic decomposition remains
open in this calculation. [Comparison arguments](https://github.com/flengyel/SimplicialTensors/blob/d4ee8c92c5ac2d2b4299123f4436b54085a602ec/docs/research/unstable_sphere_groups_at_two.md)

## What the prime-five probes show

The $S^9$ calculation uses $F[S^8]$. Start with four weight-25
Lie chains in degree 47. A **lift** here is a group word with the
specified weight-25 leading term. Construct it by expressing
the chain in brackets, replacing brackets by group commutators,
and arranging the first 47 faces to be trivial. A **coefficient
probe** reads one specified ordered word's coefficient.

For the four initial lifts, probe their last faces at four
chosen words of weight 25. The matrix of integers obtained is
$5I_4$, where $I_4$ is the four-by-four identity matrix. The
entries vanish modulo five. Over the integers they give an
obstruction to these four last faces vanishing in weight 25.
[The four lifts and probes](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/research/curtis_moore_lifts_at_five.md#an-integral-obstruction-in-weight-25)

<details>
<summary>Obtain integral cycles by dividing a boundary by five</summary>

In a complex of free abelian groups, let $\bar v$ be a cycle
modulo five and let $v$ be an integral chain reducing to it.
Then $\partial v=5z$ for a unique integral chain $z$. Since
$5\partial z=\partial^2v=0$ and the groups are torsion-free,
$\partial z=0$. Changing the integral preimage $v$ by $5u$
changes $z$ by the boundary $\partial u$. If $\bar v$ changes by
$\partial\bar w$, lift the new cycle to $v+\partial w$ to obtain
the same $z$. The homology class of $z$ is the **integral
Bockstein** of the class of $\bar v$.

In the calculation, four such Bocksteins give corrected
weight-25 cycles. Evaluating their coefficients on the marked
words gives the matrix $I_4$. Group words with these leading
terms have last faces starting in weight at least 26. [Correction and leading cycles](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/research/curtis_moore_lifts_at_five.md#correcting-the-leading-cycle)

</details>

<details>
<summary>Follow a coefficient through the corrections at weights 26 to 28</summary>

Let $P_2$ be the homomorphism sending each free generator to its
square. It commutes with the face maps. On the Magnus series it sends
a letter $X$ to $2X+X^2$. If the last face of $w$ first has a
nonconstant term in weight $k$, the last face of $P_2(w)$ has
that term multiplied by $2^k$. The last face of
$P_2(w)w^{-2^k}$ therefore vanishes in weight $k$.
The corrections at weights 26, 27, and 28 leave a nonzero
weight-29 coefficient.

To find a coefficient of a Lie filling of 29 times the
weight-29 cycle, begin with the requested tensor word and work
backwards through the possible faces and bracket terms. The unscaled last-face sum is $-3750$. The correction at weight $k$
multiplies its weight-29 coefficient by $2^{29}-2^k$ for the chosen
word. The reverse enumeration for the Lie filling has signed sum
$15000$ and the same common factor.
[Weight-29 calculation](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/research/curtis_moore_lifts_at_five.md#coefficient-fibers-of-the-primitive)

~~~python
from math import prod

scale = prod(2**29 - 2**k for k in (26, 27, 28))
assert -3_750 * scale == -190405816589304095016222720000
assert 15_000 * scale == 761623266357216380064890880000
~~~

</details>

At weight 625, the calculation looks for a linear combination of
probes that vanishes on all boundaries modulo five. It tests
12 single-word probes and a second family of six probes, each a sum
of ordered coefficients. Evaluating the probes on selected boundaries
gives a matrix of full column rank in each family. Full column rank
means its homogeneous equations have only the zero solution, so these
families yield no nonzero functional that vanishes on all boundaries.
The nonzero differential is known by comparison with a stable
calculation of homotopy groups. Direct evaluation of the corrected
group last face at weight 625 remains open. [Probe calculation](https://github.com/flengyel/SimplicialTensors/blob/1764010f99ca554dd2fc0e5fe1d578c29d052d33/docs/research/curtis_moore_lifts_at_five.md#searching-for-a-weight-625-detector) · [Stable comparison](https://nyjm.albany.edu/j/2023/29-27p.pdf#page=18)

<details>
<summary>Run the SimplicialTensors experiments</summary>

The Python blocks in this note use the standard library. With the
SimplicialTensors dependencies installed, run the full experiments
from its repository root.

~~~sh
PYTHONPATH=src python3 experiments/filtered_sphere_fibers.py
PYTHONPATH=src python3 experiments/curtis_stem38_group_probes.py
PYTHONPATH=src python3 experiments/curtis_stem38_group_probes.py --detector
~~~

</details>
