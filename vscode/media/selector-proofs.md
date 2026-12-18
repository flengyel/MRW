# Artemov selector theory

Suppose a program returns a proof of $0=0$ on even inputs and a proof of
$1=1$ on odd inputs. At input $17$ the second proof is required. What
would establish that the program returns the right proof **at every input**?

Sergei Artemov calls the program a **selector**. A **verifier** is a
mathematical proof that the selector works throughout the family. This
tutorial constructs both for the parity example, then follows one of the
two proofs through MRW's recorded derivation.

Read offline. To follow the recording, use **MRW → Examples… → PA modus ponens**.
Only the optional live check needs the Rust executable.

## 1. Specify the family before choosing proofs

Work in Peano arithmetic (PA). A **serial property** is an effectively
enumerated sequence of formulas $F_0,F_1,\ldots$. We use closed formulas
and start at index zero. The order and repetitions matter.

Fix a coding of formulas and proofs by natural numbers. Write
$\ulcorner A\urcorner$ for the code of a formula $A$, and let
$P(p,a)$ mean that $p$ codes a PA proof whose conclusion has code $a$.
PA can express this check by reasoning about finite strings and the
rules used on their lines.

The **enumerator** $f$ returns the requested formula code
$f(n)=\ulcorner F_n\urcorner$. The **selector** $s$ returns a proof code.
We use primitive recursive functions, built from zero, successor and
projections by composition and primitive recursion. For a fixed $f$, a
**selector proof** is a pair $(s,v)$, where $v$ is a single PA derivation of

$$
\forall n\;P(s(n),f(n)).
$$

Here the function symbols abbreviate arithmetic definitions. The verifier
$v$ itself is a finite proof. A program that checks a supplied proof at
one index performs a different task.

## 2. Build a selector and its verifier

Let $A_0$ be $0=0$ and $A_1$ be $1=1$. Write $a_i=\ulcorner A_i\urcorner$
and choose a reflexivity proof of $A_i$ with code $p_i$ for $i=0,1$.
The two minor premises bundled with MRW are examples of such proofs.

Let $r(n)$ be the remainder on division by two. Put
$F_n=A_{r(n)}$, $f(n)=a_{r(n)}$ and $s(n)=p_{r(n)}$.
The following table uses symbols for the actual codes.

| Input $n$ | $r(n)$ | Sentence $F_n$ | Code $f(n)$ | Proof code $s(n)$ |
| ---: | ---: | --- | --- | --- |
| 0 | 0 | $0=0$ | $a_0$ | $p_0$ |
| 1 | 1 | $1=1$ | $a_1$ | $p_1$ |
| 2 | 0 | $0=0$ | $a_0$ | $p_0$ |
| 17 | 1 | $1=1$ | $a_1$ | $p_1$ |

**Construct the verifier.** The following argument describes the PA
derivation on paper. Write $\bar m$ for the numeral naming a number $m$.

1. Check the two fixed proofs. For the usual primitive recursive proof
   predicate, PA can verify each finite computation on numerals. This gives
   PA proofs of $P(\overline{p_0},\overline{a_0})$ and
   $P(\overline{p_1},\overline{a_1})$.
2. Define $r(0)=0$ and $r(n+1)=1\mathbin{\dot{-}}r(n)$, where the dot
   denotes subtraction truncated at zero. PA proves by induction that
   $r(n)=0$ or $r(n)=1$. The step exchanges the two values.
3. Fix an arbitrary $n$ in PA. If $r(n)=0$, the defining equations of
   $s$ and $f$ reduce the required proof check to the first computation.
   If $r(n)=1$, they reduce it to the second. Discharge the cases and
   generalize on $n$.

The argument works because **both** programs depend only on the same
remainder. Periodicity of the sentences alone would allow a program to
return a different proof, or a wrong one, on its next visit to a sentence.

**Try a faulty selector.** Keep $f$ fixed and replace $s$ by the constant
function $p_0$. Both sentences are theorems. Does the new pair work?

<details>
<summary>Check the first failure</summary>

At input $1$ the check is $P(\overline{p_0},\overline{a_1})$.
The last formula of the first proof is $0=0$. The requested formula is
$1=1$. A proof of the latter exists, but this program did not select it.

</details>

**Beyond periodic families.** Now request $\bar n=\bar n$ at input $n$.
The two bundled proofs suggest a single pattern for infinitely many
distinct formulas. In each minor proof the kernel records five judgments.

| Line | Judgment | Reason |
| ---: | --- | --- |
| 1 | $\bar n$ is a term. | A numeral is a term. |
| 2 | $\bar n=\bar n$ is a theorem. | Reflexivity applied to line 1. |
| 3 | $\bar n$ is closed. | A numeral contains no variables. |
| 4 | The equation is closed. | Use line 3 twice, once for each side. |
| 5 | The equation is a proved sentence. | Combine lines 4 and 2. |

The proof generator can fill the single numeral field with $n$ while
keeping the references fixed. A verifier for this encoding must prove in
PA that the changing field is read correctly and the five judgments
remain valid for every $n$. This is a construction task. The two example
files supply only the cases $0$ and $1$.

## 3. Follow one proof in MRW

Open **MRW: Play Artemov Proof Example (PA Modus Ponens)** from the
Command Palette. Choose **Hilbert Graph** and jump to **Common antecedent**.
The display shows a recorded application of *modus ponens*, the inference
from $A\to B$ and $A$ to $B$. It reuses the proof of $A_0$ above.

Let $S$ denote successor. In the induction axiom take the formula
$\varphi(x)$ to be $x=x$. Abbreviate its induction step and conclusion by

$$
H=\forall x\,(x=x\to Sx=Sx),\qquad C=\forall x\,(x=x).
$$

The major premise on line 11 is $A_0\to(H\to C)$. The minor premise on
line 26 is $A_0$. **Predict the conclusion before advancing.** Has the
derivation supplied the induction step $H$?

<details>
<summary>Compare the prediction with lines 30 and 31</summary>

Choose **New inferences**, then advance one step. The line numbers belong
to the merged proof. The playback counter also counts events such as
matching the antecedent.

| Proof line | What happens |
| ---: | --- |
| 11 | Rule 59 gives the indicated instance of induction. |
| 26 | Rule 51 gives $0=0$ by reflexivity. This was line 2 of the separate minor proof. |
| 30 | Rule 47 applies modus ponens to 11 and 26, yielding $H\to C$. |
| 31 | Rule 60 uses the closure check on line 22 and the theorem on line 30 to certify $H\to C$ as a sentence. |

To see the syntactic checks, switch from **Logical core** to **Full proof**.
The recorded application supplies the base case. To derive $C$ by this
route would require a proof of $H$ and one more application of modus ponens.

</details>

Jump to **Literal replay** and **Verdict**. The recorded verdict concerns
this 31-line derivation. Its scope is `concrete_instance_only`.
Offline playback starts no checker. It neither registers the selector of
§2 nor admits a premise into MRW's Justification Logic.

**Optional live experiment.** With a trusted local `ask-kernel`, run
**MRW: Run Artemov Selector Kernel (Modus Ponens)…**. Choose the accepted
$0=0$ sample, then run the command again and choose **Antecedent mismatch**.
The second major proof requires $1=1$ and the minor proof supplies $0=0$.
Both equations are theorems, yet the mismatch prevents modus ponens.
The minor conclusion must match the required antecedent literally.

## 4. From one application to a family

Now take any two families of sentences $A_n$ and $B_n$. Suppose selectors
$s_1,s_2$ give proofs of $A_n\to B_n$ and $A_n$, respectively.
To construct a selector for $B_n$, apply modus ponens to their outputs at
the same index. Call this operation on proof codes $m$. Write $I(a,b)$
for the code of the implication whose antecedent and consequent have
codes $a$ and $b$, and $\mathrm{Sent}(a)$ for the assertion that $a$
codes a sentence.

**What would justify the construction uniformly?** One sufficient lemma,
proved in PA for the chosen coding and a total primitive recursive $m$, is

$$
\begin{aligned}
\forall p,q,a,b\;\bigl(&\mathrm{Sent}(a)\land\mathrm{Sent}(b)\\
 &{}\land P(p,I(a,b))\land P(q,a)\\
 &{}\to P(m(p,q),b)\bigr).
\end{aligned}
$$

On unsuitable inputs $m$ may return a fixed default. Let $a(n)$ and
$b(n)$ enumerate the two sentence codes. Suppose PA proves that they
code sentences and that the two input enumerators return $I(a(n),b(n))$
and $a(n)$ respectively. Substitute $s_1(n),s_2(n),a(n),b(n)$ in the
lemma, apply the two verifiers and generalize on $n$. This gives a
verifier for the selector $n\mapsto m(s_1(n),s_2(n))$.

Line 26 suggests a concrete proof obligation. Proofs stored separately
can use the same line numbers. A uniform argument must establish that
renumbering preserves every reference to an earlier premise. Watching one
successful renumbering leaves that lemma to prove.

### How the external kernel writes the assertion

The Artemov Selector Proof Kernel uses arithmetic graphs $G_s(n,p)$ and
$G_f(n,a)$ to express the outputs of the submitted programs. Its proof
predicate $P_3$ checks coded Hilbert derivations. The target for the
ordinary PA verifier has the form

$$
\forall n\,\forall p\,\forall a\,
\bigl((G_s(n,p)\land G_f(n,a))\to P_3(p,a)\bigr).
$$

PA proofs of totality and uniqueness for both graphs justify the function
notation in §1. Without totality, a missing output could make the
implication vacuous.
The Rust executable checks evidence. The verifier $v$ is the PA proof
submitted as evidence. MRW's live application command checks individual
modus ponens constructions.

## 5. Why the universal closure is a different question

A **scheme** is a family obtained by substituting numerals into a fixed
formula, $F_n=\varphi(\bar n)$. For this family distinguish three claims.

| Claim | Required evidence |
| --- | --- |
| Instance provability | For each standard $n$, there is a PA proof of $\varphi(\bar n)$. |
| Selector provability | A single selector and a PA proof that it supplies the required proof at every index. |
| Strong provability | A PA derivation of $\forall x\,\varphi(x)$. |

A proof of the universal closure gives a selector by appending universal
instantiation at the requested numeral. PA can verify this syntactic
transformation. Conversely, for any fixed standard input we can compute
the selected proof and replay it. Why does a selector with a verifier
provide each instance, assuming PA is consistent?

<details>
<summary>Explain the role of consistency</summary>

At a fixed standard input, the proof check is a finite computation.
If it failed, PA could prove its negative by that computation. The
verifier, specialized to the same numeral, proves its positive. Consistency
excludes this possibility. The selected derivation therefore passes the
check. This argument about individual standard inputs supplies no rule
inside PA for passing from provability to truth. Such a rule would require
a **reflection principle**.

</details>

**The consistency scheme.** Use the usual PA proof predicate and take the
false equation $0=1$ as the conventional contradiction sentence (distinct
syntactically from the primitive falsity constant $\bot$ used in §7).
Let $D(x)$ be $\neg P(x,\ulcorner 0=1\urcorner)$.
Thus $D(\bar n)$ says that $n$ fails to code a PA proof of $0=1$.
Let $d(n)$ compute the code of $D(\bar n)$.

Artemov's selector theorem for this scheme has the form

$$
\mathrm{PA}\vdash\forall n\;P(s(n),d(n)).
$$

The usual consistency sentence is $\forall x\,D(x)$. Gödel's second
incompleteness theorem precludes a consistent PA from deriving that
sentence with its usual arithmetization. In the selector theorem the
outer predicate checks a proof of a sentence about $n$. Erasing that
predicate would change the theorem.

**Two constructions to compare.** In §3.1 Artemov chooses a partial truth
predicate of sufficient complexity for a given finite derivation and
checks an invariant along its lines. In §5.2 he considers a case split.
If the input fails the contradiction-proof check, formalize that finite
calculation. If it passes, append a derivation of the requested denial
from the contradiction itself. This second branch explains why Artemov
distinguishes meeting the formal scheme from explaining why a derivation
cannot contain a contradiction.

## 6. Exercise on sums of powers

Here are three solutions of $A^x+B^y=C^z$ in positive integers with
exponents greater than two. Number the rows from zero.

| Row | Equation | Values $(u,v,w)$ of the three powers |
| ---: | --- | --- |
| 0 | $2^4+2^4=2^5$ | $(16,16,32)$ |
| 1 | $3^3+6^3=3^5$ | $(27,216,243)$ |
| 2 | $4^3+4^3=2^7$ | $(64,64,128)$ |

Let $\mathrm{Cop}(u,v)$ say that $u$ and $v$ have no common divisor
greater than one. For each row the requested PA sentence is

$$
R_i=(\bar u_i+\bar v_i=\bar w_i)\land
\neg\mathrm{Cop}(\bar u_i,\bar v_i).
$$

At input $n$ request $R_{n\bmod 3}$. Which sentence does $10$ select?
Give a witness for its second conjunct. How would the verifier change
for a list of length $k>0$? Would it establish that the list exhausts
the solutions in a specified search region?

<details>
<summary>Check the row, the verifier and the missing premise</summary>

The remainder is $1$. Prove $27+216=243$ and use the divisor $3$,
since $27=3\cdot 9$ and $216=3\cdot 72$. The selector must return a
proof of the conjunction, so returning just the number $3$ would fail.

For each fixed $k$, verify one proof of $R_i$ per row and establish in PA
that both lookups use the same remainder between $0$ and $k-1$. A finite
case split gives the verifier, just as in §2.

For Beal's conjecture the question concerns the bases. A prime dividing
both summands divides their sum. By Euclid's lemma a prime dividing a
positive power divides its base, so all three bases share the prime.
To apply this argument throughout a search region, one still needs a
separate proof that every solution there occurs in the list.

</details>

## 7. A verified infinite family — the Beal pilot

The parity selector of §2 handles two alternating formulas, and the
sums-of-powers exercise of §6 cycles through a finite table. The next
step is an infinite family of distinct sentences indexed by all natural
numbers, together with a single finite ordinary PA derivation that
verifies a selector for the entire family.

### The pilot family and its direct arithmetic proof

Write $S$ for successor and $\bot$ for the primitive falsity constant
(the Hilbert syntax record `bot`, written `["false"]` in the surface PA
representation). Although $\bot$ and the equation $0=1$ are provably
equivalent in PA, they have different literal syntax and different Buss
codes; the pilot sentences and derivations use primitive falsity $\bot$
directly. For each $n\in\mathbb{N}$ define the payload $x_n=2^n-1$. Let
$t_n$ be the Hilbert numeral term representing $S^{x_n}0$ (a single `num`
syntax record with argument $x_n$). With variables $z,h,a,b$ numbered
$0,1,2,3$, define the terms

$$
K_n(h)=t_n+\bigl(t_n\cdot(h+h)+(h+h)\bigr),
\qquad
D_n(h)=S(S(K_n(h))).
$$

In the standard model of arithmetic, $K_n(h)=2^n(2h+1)-1$ and
$D_n(h)=1+2^n(2h+1)\ge 2$. The $n$-th pilot sentence $A_n$ is

$$
\forall h\,\forall a\,\forall b\,
\Bigl[
  \Bigl(\forall z\,
    \bigl(a\cdot S(S(z))=a\cdot D_n(h)
      \to(b\cdot S(S(z))=b\cdot D_n(h)\to\bot)\bigr)\Bigr)
  \to\bot
\Bigr].
$$

Each $A_n$ asserts that the products $a\cdot D_n(h)$ and $b\cdot D_n(h)$
cannot fail to share a factor of the form $S(S(z))$ (a common factor at
least $2$).

**Direct arithmetic proof.** Fix $h,a,b$ and assume the inner universal
hypothesis. Instantiate that quantifier at the witness $z=K_n(h)$.
Because $D_n(h)$ is the term $S(S(K_n(h)))$, the two resulting
antecedents are the syntactic identities

$$
a\cdot S(S(K_n(h)))=a\cdot D_n(h),
\qquad
b\cdot S(S(K_n(h)))=b\cdot D_n(h).
$$

Both hold by reflexivity of equality. Two applications of modus ponens
yield $\bot$. Discharging the assumption and generalizing over $b,a,h$
completes the derivation of $A_n$.

**Why this argument does not certify a selector.** Proving $A_n$ in
arithmetic establishes a statement about numbers, not a theorem about a
program and its output codes. A selector for the family must output a
valid encoded Hilbert derivation whose final closed-sentence judgment
has the exact code of $A_n$. The encoded Hilbert derivation must also
record every auxiliary judgment required by the proof predicate—term
formation, formula formation, variable binding, freshness, capture-free
substitution and sentence closure—with every premise reference pointing
to an earlier valid line. The short arithmetic proof above verifies none
of those coding, indexing or program-graph obligations.

### Programs, graphs and the uniform PA theorem

Fix two unary primitive recursive programs $s$ and $f$:

- $s(n)$ returns the canonical base-four Buss word coding a 121-line
  Hilbert derivation of $A_n$, stored in 892 fields with a 167-row
  syntax table.
- $f(n)$ returns the canonical base-four Buss word coding the sentence
  $A_n$, stored in 73 fields with a 27-row syntax table.

In the Artemov Selector Proof Kernel, the fixed definitions of $s$ and
$f$ compile into PA arithmetic graph formulas $G_s(v_2,v_0)$ and
$G_f(v_2,v_1)$ expressing $s(v_2)=v_0$ and $f(v_2)=v_1$, accompanied by
PA proofs of totality and uniqueness for both graphs.

**Uniform PA selector theorem (checked certificate).** An empty-context
ordinary PA natural-deduction derivation establishes

$$
\forall v_2\,\forall v_0\,\forall v_1\,
\Bigl((G_s(v_2,v_0)\land G_f(v_2,v_1))\to P_3(v_0,v_1)\Bigr).
$$

Here $v_2$ ranges over all natural-number inputs $n$, $v_0$ is the
Hilbert proof code produced by $s(v_2)$ and $v_1$ is the sentence code
produced by $f(v_2)$. The arithmetic proof predicate $P_3(p,c)$ asserts
that $p$ decodes to a well-formed Hilbert derivation, $c$ decodes to a
well-formed formula table, every line of $p$ satisfies one of the fixed
Hilbert inference clauses, the formula table of $c$ embeds into the
syntax table of $p$, and the final line of $p$ is the closed-sentence
judgment for the root of $c$. Execution resource bounds of an external
checker do not occur in this sentence.

### The shared changing field in both Buss words

In canonical flat Buss encoding, each field starts with the base-four
separator digit $1$, followed by the binary expansion of its value from
most to least significant bit, writing each bit $e\in\{0,1\}$ as the
base-four digit $2+e$. Zero has an empty binary expansion, so its
singleton word is the single base-four digit $1$. Write $\mathrm{enc}$
for the sequence code.

Across both $s(n)$ and $f(n)$, only **field 4** (indexed from zero)
depends on $n$. Because $x_n=2^n-1$ has exactly $n$ binary ones, its
singleton word consists of the separator $1$ followed by $n$ digits
equal to $3$, for $n+1$ base-four digits including the separator. Put

$$
x_n=2^n-1,
\qquad
q_n=4^n,
\qquad
w_n=\mathrm{enc}([x_n])=4^n+\sum_{j=0}^{n-1}3\cdot 4^j=2q_n-1.
$$

At $n=0$, the stored field value is $0$, the singleton word is $1$ and
its place multiplier is $4q_0=4$.

| Input $n$ | Payload $x_n$ | Base-four singleton | Decimal singleton code $w_n$ | Place multiplier $4q_n$ |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | $1$ | 1 | 4 |
| 1 | 1 | $13$ | 7 | 16 |
| 2 | 3 | $133$ | 31 | 64 |
| 3 | 7 | $1333$ | 127 | 256 |

Let $P$ denote the code of the four constant header fields:
$[2,2,167,0]$ ($P=2{,}045{,}229{,}821$) for $s(n)$ and $[2,1,27,0]$
($P=7{,}987{,}133$) for $f(n)$. For either word, the prefix through
field 4 satisfies the recurrence

$$
b_0=4P+1,\qquad b_{n+1}=4b_n+3,
$$

with seeds $8{,}180{,}919{,}285$ and $31{,}948{,}533$. Induction gives
$b_n+1=(4P+2)q_n$, and since $w_n+1=2q_n$,

$$
b_n=P(4q_n)+w_n.
$$

Appending the constant suffix $R$ of $L$ base-four digits ($L=5{,}404$
for the 887 suffix fields of $s(n)$, $L=265$ for the 68 suffix fields of
$f(n)$) produces $b_n 4^L+R$. Each increment of $n$ adds two bits, so
the complete words have bit lengths $10{,}841+2n$ and $555+2n$.

### Verifying all 167 proof rows, 27 formula rows and 121 Hilbert lines

In PA, a decoded view of a Buss word supplies a finite table $T$ of
field values. Write $\mathrm{Hit}(T,i,v)$ for the relation asserting
that $T$ stores $v$ at index $i$. At index 4 an explicit hit for $0$
when $n=0$ distinguishes a stored zero field from an out-of-range lookup
that also defaults to zero.

Using $b_n=P(4q_n)+w_n$ for both program graphs, the PA derivation opens
the existential witnesses $(w,q,x)$ for the changing singleton once. The
same literal variable $x$ then populates field 4 of both completed value
tables, avoiding a second power-functionality proof to identify two
separately unpacked payloads.

Concatenating blocks shifts indices by the length of the preceding
fields. A shifted hit at index $i$ in a block of length $m$ beginning at
offset $d$ is written

$$
\exists j\,\bigl(j<m\land d+j=i\land \mathrm{Hit}(T,j,v)\bigr).
$$

Keeping the offset explicit allows each constant block to retain its
local numbering. The derivation partitions the 963 constant fields into
14 blocks (the two four-field prefixes, 11 proof-suffix blocks and 1
sentence-suffix block). Together with the two occurrences of field 4,
they account for all 965 field positions.

To establish $P_3(v_0,v_1)$, the proof supplies 25 outer witnesses:
seven for the two field counts, the two field tables, the proof-table
size, the final line number and the sentence root; and eighteen for the
eight syntax columns of each table, the line-address table and the
embedding map from the 27 sentence rows into the 167 proof rows. The
embedding maps sentence row 0 to proof row 0 and sentence root 26 to
proof row 159, which carries the final closed-sentence judgment. Across
all 121 Hilbert lines, only three selected clause patterns inspect the
varying numeral payload: line 10 (term formation for `num`), line 46
(substitution into a numeral) and line 91 (binding for a numeral). The
inequality checks at lines 39, 47 and 56 compare fixed variable numbers
and do not depend on $n$. Discharging the witnesses and graph hypotheses
and introducing the three universal quantifiers yields the selector
theorem.

### Comparing the 46-record arithmetic proof and the uniform verifier

Replacing the numeral $t_n$ in $A_n$ by an outer universally quantified
variable $y$ yields a single closed arithmetic sentence whose ordinary
PA natural-deduction proof uses **46 packed records** (11 inferences,
1,431 bits). By contrast, the uniform PA selector verifier uses
**4,992,576 packed records** (1,876,689 inferences, 581,892,555 bits),
compressed from 9,024,817 records in a direct union of separate
derivations via shared arithmetic and table lemmas, shifted constant
blocks, pruning and variable-name coalescing, remaining 7,424 records
below the 5,000,000-record ceiling.

The two derivations prove different propositions:

| Derivation | Packed records | Proposition proved in PA |
| --- | ---: | --- |
| Arithmetic template proof | 46 | Direct quantified arithmetic statement $\forall y\,\forall h\,\forall a\,\forall b\,[\dots]$ |
| Uniform selector verifier | 4,992,576 | Metamathematical theorem $\forall v_2\,\forall v_0\,\forall v_1\,((G_s(v_2,v_0)\land G_f(v_2,v_1))\to P_3(v_0,v_1))$ |

The 46-record derivation is accepted against its own arithmetic goal and
rejected when checked against the selector goal or selector input.

### Two-reader verification, instance replays and negative controls

In the external Artemov Selector Proof Kernel, both the production Rust
checker (`ask-kernel`) and an independent Python packed checker verified
the same 4,992,576-record word under identical resource limits:

- **Empty-context PA verification:** both readers accepted the packed
  natural-deduction derivation against the literal selector goal.
- **Uniform selector registration:** both readers registered the pair
  $(s,f)$ against the verified derivation and produced matching parsed
  selector receipts.
- **Concrete instance replays:** both readers evaluated $s(n)$ and
  $f(n)$ and replayed the 121-line Hilbert proof at four inputs:
  $n=0,1,16,336$. These four replays illustrate the uniform theorem on
  particular numerals; finite sampling does not establish the universal
  quantifier over all $n$.
- **Process-level negative controls:** six rejection checks (three
  perturbations run under both readers) verify literal binding to the
  claim and programs: renaming a bound variable in the goal, swapping
  the two arguments of $P_3$ in the conclusion and replacing the family
  program $f$ by a constant-one program are each rejected for their
  intended logical reasons.

MRW itself visualizes and replays individual concrete Hilbert
derivations (`concrete_instance_only`). Uniform selector verification
and registration are executed by the external Artemov Selector Proof
Kernel, not inside MRW.

### Exercise on the shared field and program binding

1. Compute the payload $x_2$, base-four singleton, decimal singleton
   code $w_2$ and place multiplier $4q_2$ at input $n=2$.
2. Explain the $n=0$ case: what value is stored in field 4, what is its
   singleton code, and why does $\mathrm{Hit}(T,4,0)$ matter?
3. Suppose the family program $f$ is replaced by the constant program
   returning $1$ on every input while $s$ and the verifier proof remain
   unchanged. Identify precisely what fails.

<details>
<summary>Check the calculation, the zero case and the registration failure</summary>

1. At $n=2$, $x_2=2^2-1=3$, which is `11` in binary. Prepending the
   separator $1$ and mapping each $1$-bit to $3$ gives the base-four
   singleton $133$. Its decimal value is
   $w_2=1\cdot 4^2+3\cdot 4+3=31=2\cdot 4^2-1$, with $q_2=4^2=16$ and
   place multiplier $4q_2=64$.
2. At $n=0$, $x_0=2^0-1=0$ has an empty binary expansion. Its singleton
   word is just the separator digit $1$, so $w_0=1$, the field has
   $0+1=1$ base-four digit and $4q_0=4$. Because an out-of-range table
   lookup can also evaluate to zero, the explicit judgment
   $\mathrm{Hit}(T,4,0)$ is needed to record that index 4 actually
   stores the field value $0$.
3. Replacing $f$ by the constant-one program changes the compiled graph
   formula $G_f(v_2,v_1)$ in the required selector target. The unchanged
   verifier proves the implication for the original graph of $f$, not
   for the constant-one graph, so both readers reject the submission at
   registration for literal target mismatch. At concrete inputs such as
   $n=0$, $s(0)$ still codes a proof of $A_0$, whose sentence code is
   not $1$.

</details>

### Relation to the mod-336 problem and open Beal obligations

Factoring the largest power of two from $d-1$ shows that every integer
$d\ge 2$ has the form $D_n(h)=1+2^n(2h+1)$ for unique $n,h\in\mathbb{N}$.
The pilot family therefore parametrizes the common nonunit-divisor
witness pattern over all divisors $d\ge 2$. Applying it to a Beal
equation $A^x+B^y=C^z$ across a finite residue-class table such as the
336 residue classes modulo 336 still requires proving the numerical
product identities, the sum identity and the passage from a common
nonunit divisor to a common prime divisor.

As in §5, the pilot selector theorem yields no general reflection rule
and does not infer a universal closure by removing $P_3$. The following
problems remain separate open obligations:

- generalizing the uniform selector construction from $x_n=2^n-1$ to
  arbitrary numeral payloads;
- constructing a single mod-336 enumerator together with its uniform PA
  verifier;
- proving the three premises $H_{74}$, $J$ and $C$ of the separately
  verified conditional reduction $H_{74}\to(J\to(C\to B))$;
- establishing the unconditional Beal conclusion $B$.

## Further reading

- Sergei Artemov, [Serial properties, selector proofs and the provability of consistency](https://doi.org/10.1093/logcom/exae034),
  *Journal of Logic and Computation* **35** (2025), exae034.
  In the [open preprint](https://arxiv.org/abs/2403.12272), see §§1.3,
  3.1 and 5.1–5.2 for the definitions, consistency construction and comparison.
- Elijah Gadsby, [Properties of Selector Proofs](https://arxiv.org/abs/2509.19373),
  §3, treats more general choices of theories and recursive functions.
