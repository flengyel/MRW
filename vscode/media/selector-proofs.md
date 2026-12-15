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

**The consistency scheme.** Use the usual PA proof predicate and set
$\bot$ to $0=1$. Let $D(x)$ be $\neg P(x,\ulcorner\bot\urcorner)$.
Thus $D(\bar n)$ says that $n$ fails to code a PA proof of a contradiction.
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

## Further reading

- Sergei Artemov, [Serial properties, selector proofs and the provability of consistency](https://doi.org/10.1093/logcom/exae034),
  *Journal of Logic and Computation* **35** (2025), exae034.
  In the [open preprint](https://arxiv.org/abs/2403.12272), see §§1.3,
  3.1 and 5.1–5.2 for the definitions, consistency construction and comparison.
- Elijah Gadsby, [Properties of Selector Proofs](https://arxiv.org/abs/2509.19373),
  §3, treats more general choices of theories and recursive functions.
