# Work through a proof and generate mathematical atlases

Use these optional tools to request a proposed proof outline from selected
passages, or to generate an interactive **Mathematical Atlas** directly from a
Markdown, LaTeX, or Lean passage. Ordinary reading and questions written in
notes require none of these steps.

For explanatory prose without a proof graph, see
[AI assistance](READER_AI_WORKFLOW.md) or
[source-study help](ACTIVE_STUDY_WORKFLOW.md#retain-companion-help).

## Work through a proof with Codex

1. Run **MRW: Work through a proof…** from the Command Palette, or choose
   **Work through a proof…** in the retained reader.
2. Select the proof and any prerequisite passages, enter your question, and save
   the work. MRW includes only the passages you explicitly select.
3. In the proof-study view, choose **Copy handoff for Codex**. MRW copies your
   question, the selected text, source references and revisions, attribution,
   and the required outline format. Paste the handoff into Codex.
4. Copy the proposed JSON object (or its complete JSON code block) returned by
   Codex, then choose **Import outline from clipboard**. MRW validates the JSON,
   saves a new outline beside the study, and opens the graph viewer directly.
5. Select any claim and choose **Edit summary** to correct its claim or
   explanation. Identify the author and choose **Reader correction** or **AI
   proposal**, then choose **Save summary** to update the ordinary outline file
   (VS Code owns Undo).
6. Return to the study tab to update your unfinished question with **Save
   question**.

Run **MRW: Continue proof work** to reopen your remembered study, its passages,
and any imported outline. An active `.mrw-study.json` editor takes precedence;
its editor title bar also provides a study icon.

### Files and verification boundaries

| File or folder | Contents |
| --- | --- |
| `.mrw-study.json` | Question, exact selected quotations, references, and outline filename |
| `.mrw-proof.json` | Proposed proof-outline graph (new imports refuse to overwrite existing files) |
| `study-sources/` | Exact UTF-8 quotation snapshots saved beside the study and outline |

- **Explicit transfer only:** The handoff excludes unselected reader notes and
  supplied evidence. Copying and importing send no API request, run no compiler,
  and retrieve no new source. Graph vertices can open their corresponding Stacks
  Project page only through an explicit link.
- **Structural check, not proof checking:** Import checks graph format,
  acyclicity, source references, scope, joint premises, and quotations against
  the retained source. It does not establish mathematical correctness or premise
  sufficiency. Proposed explanations keep AI attribution; reader corrections
  remain separate attributed edits.
- **Portability:** Copying a study file carries its quotation text, but private
  MRW destinations still require the matching saved-source store. A study using
  local sources needs an HTTPS bibliographic reference in the retained source
  description to fit the current graph format.

<a id="steps-removed-and-remaining-friction"></a>

## Start an atlas from a passage

Select a theorem and proof (or a prose section) in Markdown or LaTeX, then run
**MRW: Generate Mathematical Atlas…** from the editor context menu or Command
Palette. In a saved Stacks reader, choose **Generate atlas…** for the selected
passage to keep its qualified source and passage links. You can also outline
local Lean files as source text.

MRW captures the current editor revision, including unsaved text.

### Choose an atlas view

| View | What it shows |
| --- | --- |
| **Proof map** | Opens first. Displays components, statements, and explicit references. Follow any inter-component reference to the cited result. |
| **Blueprint** | Shows individual statements, proofs, and definitions where the source identifies them, with citation links and proof links. Elaborated Lean dependencies and formal checks require separate evidence. |
| **Reading list** | Lists components in passage order (grouped by section in LaTeX). Group related passages or open a component to edit its title, question, hypotheses, conclusion, and next use. |

LaTeX atlases open with numbered results and labeled equations; choose **Show
prose** to include surrounding passages. MRW reads printed numbers from a
current adjacent `.aux` file when available, or computes them from resolvable
local theorem and equation counters. Follow a numbered equation reference to
jump to its retained passage. Citing excerpts appear once per passage, with
controls for each occurrence.

### Navigate, pan, and zoom

Diagrams wrap and split into pages in narrow panes.

- **Pan:** Drag the canvas.
- **Zoom:** Use **Ctrl+wheel**, **+**, or **−**; choose **Fit** to reset the
  view.
- **Inspect:** Select a node to read its typeset passage, or choose **Open exact
  source** to inspect the captured text in VS Code.

Open a component to choose which cited statements (and optional cited proofs) to
include in the outline. Missing or ambiguous references stay visible beside
their occurrence. **Contents** remains available for ordinary Markdown heading
navigation. For example, in the Stacks proof of `08ZH`, follow the citation to
`08ZE` and open its statement to verify that the Hausdorff hypothesis applies to
the common target $Z$.

### Follow linked notes and retain atlas citations

1. For a relative Markdown link to another file in the selected notes folder,
   choose **Open linked note** beside the citing occurrence (or open the
   occurrence and run **Follow Document Link** in the captured text). Heading
   links open directly at the target heading.
2. Save any edits to the target note, select the cited statement, and
   right-click **Retain Selection for Atlas Citation**. MRW returns to the exact
   citing occurrence in the captured proof.
3. Run **Return to Atlas**, then choose **Save atlas revision** to keep the
   link.

When you reopen the atlas in the same workspace and private store, **Open
retained passage** opens the selected wording at its earlier revision, and
**Return to Document** selects the exact citing occurrence (even when identical
links appear elsewhere in the proof).

Regenerating from an unchanged or relocated unchanged passage carries over only
demonstrably identical scoped citation pins and reader corrections; changed or
ambiguous occurrences remain unresolved, and the predecessor atlas remains
intact. Retained citations are never copied automatically into a handoff,
admission, or inference. Record why a cited statement applies in your working
note, and use **Insert Source or Passage Link…** to cite the retained passage
there. MRW reports missing files or headings when you follow a link.

### Request a companion outline or write your own

- **Copy handoff for Codex:** Copies only the inputs you selected.
- **Import companion outline:** Opens a review so you can inspect joint premises
  and correct reasons or premises before accepting. Every inference requires a
  cited reason; keep unresolved reasons visible in the explanation.
- **Write an outline:** Lets you enter inferences directly and cite relevant
  passages.

The review and graph check structure only; mathematical judgment remains yours.

### Save, reopen, and regenerate an atlas

- Use **MRW: Return to Atlas** after inspecting an exact statement, proof, or
  citation occurrence to return to the component or selected node.
- Choose **Save atlas revision** to store the captured text, descriptions,
  accepted graphs, and exact text snapshots beside the atlas. Corrected
  companion proposals retain a link to the original.
- Open a saved `.mrw-atlas.json` file in VS Code to restore its views and
  captured passages offline, even after the original source changes. If it opens
  as raw JSON, click the **Open Mathematical Atlas…** graph icon in the editor
  toolbar, or choose **Reopen Editor With… → Mathematical Atlas** from the tab
  menu (choose **Text Editor** to inspect the raw JSON). **MRW: Open
  Mathematical Atlas…** also offers a file picker.
- Outside the workspace, saved atlases and captured passages open in read-only
  preview mode. Inside the workspace, **Regenerate from source** preserves the
  earlier atlas and carries descriptions only where evidence still matches
  (reselect an edited portion before regenerating a partial atlas).

## Limits

- Passage selection and Codex clipboard transfers are manual. Returned outlines
  must match the requested JSON format; rejected replies require correction.
- The proof outline and proof-study view occupy separate tabs.
- The atlas extractor recognizes supported Markdown headings, local links, and
  named blocks, as well as LaTeX labels, statements, proof environments, and
  literal references. It does not run TeX, follow external bibliography files,
  extract PDF text, or elaborate Lean.
- Open a separate bounded proof graph for each component; the atlas does not
  project inferences across component boundaries.
- Structure validation does not perform mathematical proof checking.
