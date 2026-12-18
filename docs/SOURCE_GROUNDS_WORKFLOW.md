# Write and correct an inference from a note

Turn a selected Markdown passage (or retained source passages) into an explicit
inference, optionally incorporate a Codex proposal, admit the grounds you
accept, and check which admitted reasons compose to reach your goal.

Start from **Proofs → Justification…** with one of three entry points:

| Entry point | What it captures |
| --- | --- |
| **Use selected Markdown text** | Captures your active Markdown editor selection, including unsaved edits |
| **Use selection with saved passages…** | Combines your active Markdown selection with retained passages from other sources |
| **Choose saved passages…** | Starts directly from passages you have already retained |

## Write or correct a step

1. Choose **Write an inference**. Enter the conclusion, click **Add premise**
   for each required claim, supply the reason and scope of applicability, and
   choose your target claim under **Goal**.
2. Under **Supporting passages (optional)**, attach passages that support each
   claim or reason (a passage can also locate a mistake without supplying
   evidence for its repair), then choose **Save inference**.
3. To incorporate a companion proposal instead, choose **Copy passages for
   Codex**, paste into Codex, and run **Import proposal from clipboard**. In
   the saved view, choose **Correct inference** to add or remove premises,
   revise the conclusion, or change the goal while preserving the captured
   passage and original proposal beside your attributed revision (**Cancel**
   discards unsaved corrections).

Each row under **Reviewed grounds** names one reason. For premises $A$ and $B$
and conclusion $C$, the reason supports $A\to(B\to C)$. To record a reason for
$A$ itself, choose **Write an inference**, select $A$ under **Use claim**, and
leave the premise list empty (repeat for $B$ if needed).

## Check an explicit set of grounds

1. Select the grounds you accept and choose **Admit selected grounds** (each
   correction creates its own revision requiring its own explicit selection).
2. Choose **Search under these admissions** to check which admitted reasons
   compose to reach your goal.
3. Choose **Withdraw a ground…** to test a successor context without that
   admission, or **Open earlier context** to revisit the predecessor result.

The Lean checker treats mathematical claims as opaque atoms and verifies how
admitted reasons compose. For a worked introduction to reading routes, see
[Euclid’s lemma](JUSTIFICATION_EUCLID_EXAMPLE.md).

## Return and resume

- **Return to document:** Restores your captured selection. If the note changed
  since capture, MRW shows the saved text alongside **Open current note** (VS
  Code owns editing, Save, and Undo).
- **Resume inference:** Reopen **Proofs → Justification… → Resume inference**
  before admission or after restart (inferences matching the selected passage
  appear first, followed by other inferences from the same note).
- **Review inference:** In any retained search result, opens the exact
  inference revision used with those grounds offline from saved records.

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

For the path $0$–$1$–$2$, the calculation gives these ranks:

| Vertex order | Boundary of the ordinary matrix | Boundary after insertion |
| --- | --- | --- |
| $0,1,2$ | 0 of 2 | 4 of 4 |
| $0,2,1$ | 0 of 2 | 2 of 4 |

Run this at the root of the
[pinned Simplicial Tensors checkout](https://github.com/flengyel/SimplicialTensors/tree/9a13d0ac7cc6e611f7d31e280354efd1aa5bb008)
with the project's Python dependencies installed. Retain the calculation and
its output as an independent passage if you want to cite the example:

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
finds a route to $C$ by applying the rule twice. Withdraw the reason for $I$;
the successor context has no route to $C$ under those grounds. The calculation
establishes the ranks for this example, while the retained search identifies
which admissions were used.

## Limits

| Resource | Limit |
| --- | --- |
| Buffer selection | Single Markdown buffer (use retained passages to combine multiple documents) |
| Sources, claims, and grounds | 32 each |
| Preparation revisions / records | 32 revisions, 128 records within the shared 64 MiB justification store limit |

Companion imports must match the JSON schema bundled in the clipboard handoff.
See [Bounded route search](JUSTIFICATION_ROUTE_SEARCH.md) for local checker
setup and search bounds.
