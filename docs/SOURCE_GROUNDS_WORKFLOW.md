# Write and correct an inference from a note

Select text in an ordinary Markdown editor and choose **Proofs → Justification…
→ Use selected Markdown text**. MRW captures the selected buffer text, including
unsaved edits. Use **Use selection with saved passages…** to include evidence
from another source alongside that selection. **Choose saved passages…** starts
from passages you have already retained.

## Write or correct a step

1. Choose **Write an inference**. State the conclusion and use **Add premise**
   for each claim it requires. Give the reason, explain why the inference
   holds, and state where it applies. Choose the claim you want to reach under
   **Goal**.
2. Under **Supporting passages (optional)**, select the passages that support
   each claim or reason. A passage can locate a mistake without supplying
   evidence for the repair. **Save inference** retains the step for later review.
3. For a companion proposal, use **Copy passages for Codex** and **Import
   proposal from clipboard**. In the saved view, **Correct inference** lets
   you add or remove premises, change the conclusion, and choose the goal.
   The captured passage and the supplied proposal remain available beside
   the attributed revision. **Cancel** discards the unsaved correction.

Each row under **Reviewed grounds** names one reason. For premises $A$ and
$B$ and conclusion $C$, the reason is for $A\to(B\to C)$. To record a
reason for $A$ itself, choose **Write an inference**, choose $A$ under
**Use claim**, and leave the premise list empty. Supply a reason for $B$ in
the same way if the argument requires one.

## Check an explicit set of grounds

Select the grounds you accept and choose **Admit selected grounds**. A
correction has its own revision and needs its own selection of grounds. Choose
**Search under these admissions** to check which admitted reasons compose
to reach the goal. **Withdraw a ground…** lets you run the same search in a
successor context. **Open earlier context** recovers the earlier result.

The Lean checker treats the mathematical claims as atoms and checks how the
admitted reasons compose. For a worked introduction to reading a route, see
[Euclid’s lemma](JUSTIFICATION_EUCLID_EXAMPLE.md).

## Return and resume

Use **Return to document** to recover the captured selection. When the note
differs from the captured revision, the reader displays the saved text and
offers **Open current note**. VS Code handles edits, Save and Undo.

Open **Justification…** again and choose **Resume inference**. Choices from
the exact selected passage appear first, followed by other choices from the
same note. This works before admission and after restart. **Review inference**
in a retained result opens the exact revision used with those grounds.
Reopening an inference or a result reads its saved records.

## Correct the matrix in a graph argument

Let $G$ be a finite simple graph on at least two vertices. An order of its
vertices traces a Hamiltonian path when each successive pair in the order
is an edge. Insert one isolated vertex between each successive pair, keeping
all the original edges. Let $M$ be the adjacency matrix in the resulting
order. Over $\mathbb F_2$, the boundary $\partial M$ is the sum of the
submatrices obtained by deleting row $i$ and column $i$ for each $i$.

The implication to record has two premises. Let $H$ say that the chosen order
traces a Hamiltonian path and let $I$ say that $M$ is the adjacency matrix
after insertion in that order. The conclusion $C$ says that $\partial M$ has
full rank over $\mathbb F_2$. Cite the proposition on ordered graph ranks for
the rule $H\to(I\to C)$. If the selected note asserts full rank for the
ordinary adjacency matrix, retain it as the location of the mistake.
[Proposition on ordered graph ranks](https://github.com/flengyel/SimplicialTensors/blob/9a13d0ac7cc6e611f7d31e280354efd1aa5bb008/tex/generated_section.tex#L440-L458)

For the path $0$–$1$–$2$, the calculation gives these ranks.

| Vertex order | Boundary of the ordinary matrix | Boundary after insertion |
| --- | --- | --- |
| $0,1,2$ | 0 of 2 | 4 of 4 |
| $0,2,1$ | 0 of 2 | 2 of 4 |

Run this at the root of the [pinned Simplicial Tensors checkout](https://github.com/flengyel/SimplicialTensors/tree/9a13d0ac7cc6e611f7d31e280354efd1aa5bb008)
with the project’s Python dependencies installed. Keep the calculation and its output as an independent
passage if you want to cite the example.

```sh
PYTHONPATH=src:. python3 - <<'PY'
import numpy as np
from experiments.interleaved_graph_paths import binary_rank, interleaved_boundary
from simplicial_tensors.tensor_ops import bdry

path = np.eye(3, k=1, dtype=bool) | np.eye(3, k=-1, dtype=bool)
for order in [(0, 1, 2), (0, 2, 1)]:
    matrix = path[np.ix_(order, order)]
    print(order, binary_rank(bdry(matrix)), binary_rank(interleaved_boundary(matrix)))
PY
```

Admit the rule and reasons for $H$ and $I$ in the order $0,1,2$. The search
finds a route to $C$ by applying the rule twice. Withdraw the reason for $I$.
The successor has no route to $C$ with these grounds. The calculation
establishes the ranks for this example. The retained search identifies which
admissions it used.

## Limits

A selection covers one Markdown buffer. Retained passages can supply
material from several documents. The companion import uses the schema
included in its handoff. At most 32 sources, claims and grounds are accepted.
Preparations allow 32 revisions and 128 records within the shared 64 MiB
justification limit. See the [runtime requirements](JUSTIFICATION_ROUTE_SEARCH.md)
for local checker setup and search bounds.
