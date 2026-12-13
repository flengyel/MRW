# Work through a proof with the Codex companion

Use this optional tool to request a proposed proof outline from selected
passages and keep it beside a saved question. Ordinary reading and questions
written in notes require none of these steps. For explanatory prose without a
proof graph, see [AI assistance](READER_AI_WORKFLOW.md) or
[source-study help](ACTIVE_STUDY_WORKFLOW.md#retain-companion-help).

Run **MRW: Work through a proof…** from the Command Palette, or choose **Work
through a proof…** in the retained reader. Select the proof and any prerequisite
passages, enter the question, and save the work. Only selected passages are
included. **MRW: Continue proof work** reopens the saved question, passages and
any imported outline.

In the proof-study view:

1. **Copy handoff for Codex** copies the question, selected text, source
   references and revisions, attribution, and the required outline format.
   Paste the handoff into Codex.
2. Copy the proposed JSON object or its complete JSON code block. **Import
   outline from clipboard** checks it and saves a new outline beside the study.
   The graph viewer opens directly.
3. Select a claim and choose **Edit summary** to correct its claim and
   explanation. Identify the author and choose Reader correction or AI proposal.
   **Save summary** edits and saves the ordinary outline file; VS Code owns undo.
4. Return to the study tab to update the unfinished question with **Save
   question**. **MRW: Continue proof work** returns to the remembered study.
   An active `.mrw-study.json` file takes precedence; its editor title also has
   a study icon.

The `.mrw-study.json` file holds the question, exact selected quotations,
references and outline filename. The `.mrw-proof.json` file holds the proposed
graph. Exact UTF-8 quotation files are saved in `study-sources` beside them.
Imports create new files and refuse overwrites.

The handoff excludes unselected reader notes and supplied evidence. Copying and
importing are explicit; MRW sends no API request, runs no compiler and retrieves
no new source in these steps. A graph vertex can open its corresponding Stacks
Project page through an explicit link.

Import checks the graph format, acyclicity, source references, scope and joint
premises. It also checks quotations against the retained source before creating
the graph. It does not establish mathematical correctness or the sufficiency of
the premises. Proposed explanations keep AI attribution; reader corrections are
separate attributed edits.

Copying the study file carries its quotation text, but private MRW destinations
still require the matching saved-source store. A study using local sources needs
an HTTPS bibliographic reference in the retained source description to fit the
current graph format.

<a id="steps-removed-and-remaining-friction"></a>

## Start an atlas from a passage

Select a theorem and proof or a prose section in Markdown or LaTeX. Run
**MRW: Generate Mathematical Atlas…** from the editor context menu or Command
Palette. A saved Stacks reader offers **Generate atlas…** for the
selected passage. Its handoff keeps the qualified source and passage links.
Lean files can be outlined as source text.

MRW captures the editor revision, including unsaved text. Choose a view in the
atlas.

- **Proof map** opens first. Select a component to inspect its statement and
  explicit references. If a reference links two components, follow it to the
  cited result.
- **Blueprint** shows individual statements, proofs and definitions where the
  source identifies them. A citation connects the passage containing it to
  its target. A proof link connects a statement with the proof supplied in the
  source. Elaborated Lean dependencies and proof checks require separate
  evidence.
- **Reading list** shows the components by passage. Group related passages or
  open a component to edit its title, question, hypotheses, conclusion and next
  use.

LaTeX atlases open with numbered results and labelled equations. Use **Show
prose** to include the surrounding passages. The reading list groups results
by section. MRW uses printed numbers from a current adjacent `.aux` when
available, or computes them from local theorem and equation counters it can
resolve. Follow a numbered equation reference to its retained passage.
Citing excerpts appear once per passage, with controls for each occurrence.

The diagrams wrap and split into pages when the pane is narrow. Drag to pan,
use **Ctrl+wheel** or **+** and **−** to zoom, and select **Fit** to reset the
view. Select a node to read its typeset passage. **Open exact source** opens the
captured text.

Open a component to choose which cited statements to include in the outline.
Include a cited proof when you want to use it. A missing or ambiguous
reference stays beside its occurrence. **Contents** remains available for
ordinary Markdown heading navigation. In the Stacks proof of 08ZH, follow
the citation to 08ZE and open the statement to check why the diagonal is
closed. The Hausdorff hypothesis is on the common target $Z$.

For a relative Markdown link to another file in the selected notes folder,
choose **Open linked note** beside the citing occurrence. You can also open
the occurrence and run **Follow Document Link** in the captured text. A
heading link opens at that heading in the Markdown editor. Save any edits to
the target, select the statement, and right-click **Retain Selection for Atlas
Citation**. MRW returns to the same citing occurrence in the captured proof.

Use **Return to Atlas**, then **Save atlas revision** to keep the link. On
reopening the atlas in the same workspace and private store, **Open retained
passage** opens the selected wording at its earlier revision. **Return to
Document** selects the same citing occurrence, even if identical links appear
elsewhere in the proof. Regenerating from an unchanged (or relocated unchanged)
passage carries only demonstrably identical scoped citation pins and reader
corrections, leaving changed or ambiguous occurrences unresolved and preserving
the predecessor atlas untouched. Retained citations are never copied
automatically into a handoff, admission or inference. Write why the statement
applies in your working note. Use **Insert Source or Passage Link…** to cite
the retained passage there. Missing files or headings are reported when you
follow the link.

Use **Copy handoff for Codex** to copy only the selected inputs. **Import
companion outline** opens a review. Inspect which premises are used together
and correct the reason or premises before accepting. An inference needs a cited
reason. Keep an unresolved reason visible in the explanation. To supply the
inferences yourself, choose **Write an outline** and cite the relevant passage.
The review and graph check structure. Mathematical judgment remains with the
reader.

Open an exact statement, proof, or citation occurrence to read the captured
text in VS Code. Use **MRW: Return to Atlas** to recover the component or
selected node. **Save atlas revision** keeps the captured text and descriptions.
Accepted graphs and their exact text snapshots are saved beside it. A corrected
companion proposal retains a link to the original.
Open a saved `.mrw-atlas.json` file in VS Code to recover its views and
captured passages, even after the original source changes. If the file opens
as JSON, use the **Open Mathematical Atlas…** graph button in the editor
toolbar, or choose **Reopen Editor With… → Mathematical Atlas** from the tab
menu. Choose **Text Editor** there to inspect the JSON.
**MRW: Open Mathematical Atlas…** also offers a file picker.

Outside the workspace, the atlas and its captured passages open in a
read-only preview. In the workspace, **Regenerate from source** keeps the
earlier atlas and carries descriptions only when their evidence still matches.
Reselect an edited portion before regenerating a partial atlas.

The extractor recognizes supported Markdown headings, local links and named
blocks, and LaTeX labels, statements, proof environments and literal references.
It does not run TeX, follow external bibliography files, extract PDF text, or
elaborate Lean. Open a separate bounded proof graph for a component. The atlas
does not project inference across component boundaries. Reopening and reading
saved passages use local data.

## Limits

Passage selection and transfer to and from Codex are manual. The returned
outline must match the requested format; rejected replies need correction.
The proof outline and study occupy separate tabs. Mathematical checking is a
separate task.
