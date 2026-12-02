# Operads from finite lists

The inputs of an operad operation form an ordered list. When operations are
substituted into its slots, their input lists are concatenated. The list monad
makes that rule explicit and gives a first example, the associative operad.

These notes accompany Gijs Heuts and Ieke Moerdijk’s *Simplicial and Dendroidal
Homotopy Theory* (2022), Chapter 1, “Operads.” Page numbers refer to the printed
book. [Chapter and PDF](https://doi.org/10.1007/978-3-031-10447-3_1)

- [The list monad](#the-list-monad) explains ordered lists, singleton insertion
  and flattening.
- [The associative operad](#the-associative-operad) uses words in which each
  input label occurs once.
- [Coloured symmetric operads](#coloured-symmetric-operads) assigns a set of
  operations to each input list and output colour.
- [Algebras and trees](#algebras-and-trees) connects the definition to functions
  and to grafting.

## The list monad

Write $\mathbf{Sets}$ for the category of sets and functions. We give the
types of the tuples, lists and maps so that each step can be expressed in
proof assistants.

For each nonnegative integer $n$, let $I_n=\{1,\ldots,n\}$, with
$I_0=\varnothing$. For a set $X$, the elements of $X^n$ are the functions
$I_n\to X$. We write such a function as a tuple $\mathbf{x}=(x_1,\ldots,x_n)$,
where $x_i=\mathbf{x}(i)$.
The positions in $I_n$ give the order, and entries of a tuple can repeat.

Define the set of finite lists over $X$ as the coproduct
$$
L(X)=\coprod_{n\ge0}X^n,
\qquad \iota_n^X:X^n\to L(X).
$$
The map $\iota_n^X$ is the injection for the summand of length $n$. The
**coproduct property** lets us define a map on lists by giving a map on
tuples of each length. Given a set $Y$ and a map $h_n:X^n\to Y$ for each
$n$, there is a unique map $h:L(X)\to Y$ such that
$$
h\circ\iota_n^X=h_n \qquad (n\ge0).
$$

One concrete choice for $L(X)$ is the set of all pairs $(n,\mathbf{x})$
with $n\ge0$ and $\mathbf{x}\in X^n$. In this model the injection tags a
tuple with its length, so
$$
\iota_n^X(\mathbf{x})=(n,\mathbf{x}).
$$
For fixed $n$, the tagged tuples form the image
$$
\iota_n^X(X^n)=\{(n,\mathbf{x})\mid\mathbf{x}\in X^n\}=\{n\}\times X^n.
$$

For any chosen coproduct $L(X)$, the rule
$(n,\mathbf{x})\mapsto\iota_n^X(\mathbf{x})$ gives the unique bijection
from the model with the length first to $L(X)$ that preserves the injections.
When we choose that same model for $L(X)$, the bijection is the identity.
If we put the length last, then $\iota_n^X(\mathbf{x})=(\mathbf{x},n)$
and the bijection interchanges the two coordinates.

Working with the injections lets us specify a map before choosing a
representation. For example, take $Y$ to be the set of nonnegative integers
and put $h_n(\mathbf{x})=n$. The resulting map $h$ gives the length of a
list in every model, since $h(\iota_n^X(\mathbf{x}))=n$.

An implementation of lists chooses a representation. To compute the length,
it reads the first coordinate of $(n,\mathbf{x})$ or the second coordinate
of $(\mathbf{x},n)$, according to that choice. In a proof assistant based
on dependent type theory, one choice is a **dependent pair**
$(n,\mathbf{x})$, in which $n$ determines the type $I_n\to X$ of
$\mathbf{x}$.

In any coproduct model, the list $[x_1,\ldots,x_n]$ denotes
$\iota_n^X((x_1,\ldots,x_n))$. In particular, the empty tuple $()\in X^0$
gives the empty list $[]=\iota_0^X(())\in L(X)$.

For a function $f:X\to Y$, applying $f$ entrywise gives a function
$f^n:X^n\to Y^n$ for each $n$. The functions $\iota_n^Y\circ f^n$
determine $L(f):L(X)\to L(Y)$, with
$$
L(f)([x_1,\ldots,x_n])=[f(x_1),\ldots,f(x_n)].
$$
Applying an identity function leaves every entry fixed. For a second
function $g:Y\to Z$, applying $f$ and then $g$ to each entry has the effect
of applying $g\circ f$. Thus $L$ is a functor $L:\mathbf{Sets}\to\mathbf{Sets}$.

The function $\eta_X:X\to L(X)$ sends $x$ to the one-entry list $[x]$.

### Flattening

Taking $L(X)$ as the set of possible entries gives the coproduct
$$
L(L(X))=\coprod_{m\ge0}L(X)^m,
\qquad \iota_m^{L(X)}:L(X)^m\to L(L(X)).
$$
An input to flattening is an element of this coproduct. It determines the
summand $L(X)^m$ by its outer length $m$. The tuple in that summand contains
$m$ lists, each with its own length.

For fixed $X$ and each $m$, define a function $c_m:L(X)^m\to L(X)$. Given
$(\ell_1,\ldots,\ell_m)$, let $n_i$ be the length of $\ell_i$ and write
$\ell_i=[x_{i1},\ldots,x_{in_i}]$. Put $s_0=0$ and $s_i=n_1+\cdots+n_i$.
The value of $c_m$ is $\iota_{s_m}^X((y_1,\ldots,y_{s_m}))$, where
$$
y_{s_{i-1}+j}=x_{ij}
\qquad (1\le i\le m,\ 1\le j\le n_i).
$$
The positions from $s_{i-1}+1$ through $s_i$ belong to the $i$-th inner
list. These blocks are disjoint and cover all $s_m$ positions. A list of
length zero has an empty block.

The maps $c_m$ specify flattening on tuples of each outer length $m$.
In any coproduct model they determine the unique map $\mu_X:L(L(X))\to L(X)$
satisfying
$$
\mu_X\circ\iota_m^{L(X)}=c_m
\qquad (m\ge0).
$$
Thus $\mu_X([\ell_1,\ldots,\ell_m])=c_m(\ell_1,\ldots,\ell_m)$.
For $m=0$ the output has length $s_0=0$. The equation $\mu_X([])=[]$
uses empty lists at two types. Its input is $\iota_0^{L(X)}(())$ and its
output is $\iota_0^X(())$.

For example, take $X=\{u,v,w\}$. The triple $([u,v],[],[w])$ is an element
of $L(X)^3$. Its image under $\iota_3^{L(X)}$ is the list $[[u,v],[],[w]]$.
With the length first, this list is $(3,([u,v],[],[w]))$. The lengths of the
three entries are $2,0,1$, so the successive offsets are $0,2,2,3$. The
resulting list is
$$
\mu_X([[u,v],[],[w]])=c_3([u,v],[],[w])=[u,v,w].
$$

### Monad axioms

An **endofunctor** $T$ on a category sends its objects and arrows to objects
and arrows of the same category, preserving identities and composition. Write
$T^2=T\circ T$ and $T^3=T\circ T\circ T$.

A **monad** consists of an endofunctor $T$, a unit $\eta:\mathrm{Id}\to T$ and a
multiplication $\mu:T^2\to T$. The unit and multiplication are natural
transformations. This means that their component arrows $\eta_X:X\to TX$ and
$\mu_X:T^2X\to TX$ make the following squares commute for every arrow $f:X\to Y$.

Naturality of the unit means applying $f$ commutes with inserting a singleton
when $T=L$.

```tikz
\huge
\begin{tikzcd}
X \arrow[r,"\eta_X"] \arrow[d,"f"'] & TX \arrow[d,"T(f)"] \\
Y \arrow[r,"\eta_Y"'] & TY
\end{tikzcd}
```

Naturality of multiplication means applying $f$ to every entry gives the same
list before or after flattening when $T=L$.

```tikz
\huge
\begin{tikzcd}
T^2X \arrow[r,"\mu_X"] \arrow[d,"T^2(f)"'] & TX \arrow[d,"T(f)"] \\
T^2Y \arrow[r,"\mu_Y"'] & TY
\end{tikzcd}
```

The first **unit law** says that $\mu_X\circ\eta_{TX}$ is the identity on $TX$.
For lists, $\eta_{LX}$ wraps the whole list in a singleton. Flattening unwraps
it.

```tikz
\huge
\begin{tikzcd}
TX \arrow[r,"\eta_{TX}"] \arrow[dr,"\mathrm{id}_{TX}"'] &
T^2X \arrow[d,"\mu_X"] \\
& TX
\end{tikzcd}
```

The second unit law says that $\mu_X\circ T(\eta_X)$ is the identity on $TX$.
For lists, $L(\eta_X)$ wraps each entry in a singleton. Flattening joins the
singletons. In particular, both unit laws apply to the empty list.

```tikz
\huge
\begin{tikzcd}
TX \arrow[r,"T(\eta_X)"] \arrow[dr,"\mathrm{id}_{TX}"'] &
T^2X \arrow[d,"\mu_X"] \\
& TX
\end{tikzcd}
```

The **associativity law** says that the following square commutes for every
object $X$.

```tikz
\huge
\begin{tikzcd}
T^3X \arrow[r,"T(\mu_X)"] \arrow[d,"\mu_{TX}"'] &
T^2X \arrow[d,"\mu_X"] \\
T^2X \arrow[r,"\mu_X"'] & TX
\end{tikzcd}
```

An element of $L^3(X)$ is a list of blocks, each of which is a list of
lists over $X$. The map $L(\mu_X)$ concatenates the lists within each block.
The map $\mu_{LX}$ concatenates the blocks with the lists over $X$ as
entries. Both maps give elements of $L(L(X))$. On either path, the final
application of $\mu_X$ reads the entries in order by outer, middle and inner
position. Thus $(L,\eta,\mu)$ is a monad.
[Leinster, *General Operads and Multicategories*, Example 1.4(ii)](https://arxiv.org/pdf/math/9810053#page=5)

## The associative operad

Use $I_n$ as the set of input labels. Let $\mathrm{Assoc}(n)$ be the set of
words in $L(I_n)$ in which each label occurs exactly once. For instance,
$\mathrm{Assoc}(2)$ contains $[1,2]$ and $[2,1]$, and $\mathrm{Assoc}(0)$
contains just $[]$. A word tells us in which order to read the inputs.

To substitute into a word $w\in\mathrm{Assoc}(n)$, choose a word
$v_i\in\mathrm{Assoc}(k_i)$ for each input label $i$. Put $N=k_1+\cdots+k_n$.
Give $v_i$ the next $k_i$ labels after the first $k_1+\cdots+k_{i-1}$ labels,
preserving its order. The renumbered word $b_i$ uses the labels assigned to
block $i$. Define $f:I_n\to L(I_N)$ by $f(i)=b_i$. The composite is
$$
\mu_{I_N}\bigl(L(f)(w)\bigr).
$$
The map $L(f):L(I_n)\to L(L(I_N))$ replaces each label in $w$ by its assigned
word. For $w=[2,1]$, with $b_1=[1,2]$ and $b_2=[3]$, the intermediate list is
$L(f)(w)=[[3],[1,2]]$. Applying $\mu_{I_N}$ gives $[3,1,2]$. Every final label
occurs once because each block occurs once and the blocks partition $I_N$.

The identity operation is $[1]$. When substituting at three levels, number the
final slots by their successive positions in the three levels. Either order
of substitution then uses the same numbering and reads the same nested word,
by associativity of flattening. A permutation $\sigma$ of $I_n$ sends new
slot $j$ to old slot $\sigma(j)$. Its right action on a word replaces each old
label $i$ by $\sigma^{-1}(i)$. Relabelling whole blocks or labels within a
block commutes with substitution in the corresponding order.

This constructs the one-colour **associative operad** from the list monad.
An operation of arity $n$ is a permutation of $n$ labels, identifying
$\mathrm{Assoc}(n)$ with $\Sigma_n$. The free algebra for this
operad on a set $X$ consists of words in $X$, whose entries can repeat.
Its free-algebra monad is $L$. [Heuts–Moerdijk, Example 1.5(b), p. 7, and §1.2.2, p. 14](https://doi.org/10.1007/978-3-031-10447-3_1)

## Coloured symmetric operads

Let $C$ be a set whose elements are called **colours**. A colour specifies a
type of input or output. A coloured symmetric operad $P$ in $\mathbf{Sets}$ gives
a set $P(\ell;c)$ for every list $\ell\in L(C)$ and colour $c\in C$. An element of
$P([c_1,\ldots,c_n];c)$ takes inputs of colours $c_1,\ldots,c_n$ in those
positions and produces one output of colour $c$. The same colour can occur
at several positions.

Choose $p\in P([c_1,\ldots,c_n];c)$. The tuple $(q_1,\ldots,q_n)$ used for
substitution contains one operation $q_i\in P(\ell_i;c_i)$ for each slot of
$p$. Its output colour must match that slot. The composite has output colour
$c$ and its input list is obtained by flattening the list of the inner input
lists:
$$
p(q_1,\ldots,q_n)\in P\bigl(\mu_C([\ell_1,\ldots,\ell_n]);c\bigr).
$$
Flattening determines the set to which the composite belongs. The operad
specifies the member of that set.

Each colour $c$ has a unit operation $1_c\in P([c];c)$. Substituting the units
into all slots of $p$, or substituting $p$ into the sole slot of $1_c$, gives
$p$. In a three-level substitution, composing the inner two levels first or
the outer two levels first gives the same operation.

For every permutation $\sigma$ of $I_n$, the operad gives a right action
$p\mapsto p\cdot\sigma$ that puts the old slot $\sigma(j)$ in new position
$j$. The identity permutation acts as the identity, and
$(p\cdot\sigma)\cdot\tau=p\cdot(\sigma\circ\tau)$. Substitution is equivariant:
reordering the outer slots together with their assigned operations gives the
original composite acted on by the induced permutation of whole input blocks.
Permuting the inputs of an inner operation gives the original composite acted
on by the corresponding permutation within its block.
[Heuts–Moerdijk, Definition 1.1 and Remark 1.2, pp. 4–5](https://doi.org/10.1007/978-3-031-10447-3_1)

### A repeated colour and an empty block

Suppose $p\in P([a,b,a];c)$. Choose $q_1\in P([u,v];a)$,
$q_2\in P([];b)$ and $q_3\in P([w];a)$. The two slots of colour $a$ occupy
different positions. The operation $q_2$ supplies an output of colour $b$,
and its empty list contributes zero inputs. Thus
$p(q_1,q_2,q_3)\in P([u,v,w];c)$.

What is the composite’s input list if $q_2$ is replaced by $1_b$? How does
that list change if the inner operations assigned to slots one and three are
then exchanged?

## Algebras and trees

Take a set $A_c$ for each colour $c$. An algebra for $P$ interprets an operation
$p\in P([c_1,\ldots,c_n];c)$ as a function
$A(p):A_{c_1}\times\cdots\times A_{c_n}\to A_c$, respecting units,
substitution and permutations. The input list gives the colours of the
slots. An input tuple to $A(p)$ supplies an actual element of each
corresponding set. Substitution is then ordinary composition with the functions
for the inner operations applied to their respective blocks.
[Heuts–Moerdijk, Example 1.3(a), p. 5, and Definition 1.10, p. 10](https://doi.org/10.1007/978-3-031-10447-3_1)

In §1.3, a rooted tree represents operations at its vertices and their slots
by edges. Grafting a tree to an input attaches the output root of the inserted
tree to that input. The leaves record the inputs that remain. Sections 1.4–1.5
use this picture to describe substitution and construct free operads. Those
free operads enter the definition of the tree category in §3.2.
[Heuts–Moerdijk, Chapter 1, §§1.3–1.5](https://doi.org/10.1007/978-3-031-10447-3_1) · [Chapter 3, §3.2](https://doi.org/10.1007/978-3-031-10447-3_3)
