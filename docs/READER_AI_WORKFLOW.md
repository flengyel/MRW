# Ask AI about a retained reader passage

MRW provides two separate, explicit ways to discuss a retained passage with AI.
Ordinary reading and annotation require neither.

| Workflow | Transport | Credentials needed | Creates MRW `ModelCall`? |
| --- | --- | --- | --- |
| **Codex companion (manual clipboard)** | Copy exact passage and link into the Codex sidebar or another companion | Your companion sign-in only (does not configure MRW's API connector) | No |
| **OpenAI Responses API connector** | Frozen UTF-8 request preview + separate **Send Exact Preview** action | `OPENAI_API_KEY` inherited by the Linux extension host | Yes |

<a id="temporary-companion-codex-in-vs-code"></a>

## Codex in VS Code

Open the workspace containing your retained source (saved sources belong to
their workspace's store—an MRW development checkout does not expose another
workspace's saved sources), then open the Codex sidebar:

1. Select the passage in MRW (choose **Show proof** first if the proof is
   folded).
2. Run **MRW: Copy Source or Passage Link…** (or choose **Copy link to this
   passage** in the reader's passage tools) and paste the complete Markdown
   link into your Codex prompt to record the retained revision and exact range.
3. Copy the matching quotation from the reader's exact-source disclosure into
   your prompt, keeping source text, your question, and commentary distinct.
   The link alone never transfers text or grants access to MRW's private store.
4. Keep useful replies in an ordinary note or notebook with source reference
   and AI attribution. To save a reply as a reader annotation, choose **Add a
   note**, paste the text, expand **Attribution**, set **Origin** to **ai
   proposal** and **Author** to **Codex**, and choose **Save** (wait for save
   confirmation before typing further edits, and keep later reader corrections
   separately attributed).

For repeated study on selected sources, use the
[source-study clipboard handoff](ACTIVE_STUDY_WORKFLOW.md#retain-companion-help);
for proposed proof graphs, use [Work through a proof](PROOF_STUDY_WORKFLOW.md).
Both are manual clipboard workflows requiring no MRW API credentials. **Ask
OpenAI API about this passage…** uses the separate API connector below, not the
Codex sidebar or Copilot.

## Setup (OpenAI Responses API connector)

Follow [installation path A](INSTALLATION.md#a-install-mrw-for-reading-and-research)
with Python 3.11+ and MRW on your Linux or WSL2 workspace host (SagePod is
optional computation and does not supply the AI connection).

1. Expose `OPENAI_API_KEY` to the Linux extension host environment—never store
   credentials in notes, repository files, or workspace settings. Exporting the
   variable inside an already-open integrated terminal does not update a
   running extension host.
   - Under WSL2, configure `~/.vscode-server/server-env-setup` using valid
     Bourne-shell syntax (preserving existing lines), save open documents and
     reader forms, and restart the WSL VS Code server. See Microsoft's
     [WSL environment setup instructions](https://code.visualstudio.com/docs/remote/wsl#_advanced-environment-setup-script).
     MRW never edits this script or stores credentials.
2. Optionally set `mrw.model` in User or Remote settings (or enter a model when
   prompted).

Preparing a request preview requires neither an API key nor network access;
sending requires valid credentials and access to the chosen model.

## Ask, preview, and send

Beside each passage in the saved-source reader:

- **Add a note** keeps a passage draft; **Delete reader note…** deletes a saved
  annotation after confirmation.
- **Link Obsidian note…** links a vault note without freezing its text;
  **Change or remove link…** removes only the MRW association, never the note
  file.
- **Link another note…** (on a saved annotation) links an existing note or
  creates one through your configured notes application, keeping both works
  independently editable with no AI call (see
  [Continue a reader annotation](OBSIDIAN_WORKFLOW.md#continue-a-reader-annotation)).
- **More…** contains **Ask OpenAI API about this passage…** and **Copy passage
  for Codex…**.

To send a bounded API request:

1. Open your workspace and retained source via **MRW: Open Saved Source…** or a
   source/passage link.
2. Beside the passage (expand folded proofs first), choose **More… → Ask OpenAI
   API about this passage…**, or run **MRW: Ask OpenAI API About Reader
   Passage…** from the Command Palette to pick a passage.
3. Enter your question (for example, *"Explain the governing idea and identify
   the assumptions used in this argument."*) and choose a model if prompted.
   Cancelling leaves sources and annotations unchanged.
4. Inspect the frozen UTF-8 request preview. By default it includes only your
   selected quotation, bibliographic label, and exact reference—excluding reader
   annotations, unsaved notes, and supplied evidence. Use Command Palette
   actions to edit the question or remove context; each edit produces a new
   preview.
5. With the current preview active, run **MRW: Send Exact Preview**. MRW sends
   exactly one request and records its terminal result (`not sent` if
   credentials are missing; uncertain outcomes are never retried automatically).
6. Review the attributed response with the response index/passage commands, and
   switch back to the source-reader tab to return to your drafts. Copy or
   retain useful excerpts explicitly while preserving AI attribution—MRW never
   rewrites annotations or Markdown automatically.

Finish or discard an existing unsent request before starting another (a second
request is rejected so your first preview is never overwritten). Unsent
requests live in memory only and do not survive a host restart; copy important
questions into a note and save open drafts before reloading.

## Exact targets and scope

MRW resolves retained quotations within their matching workspace and private
store even after the original file changes or disappears, without substituting
similarly named files, searching other workspaces, or normalizing quotation
bytes.

- **Changed passage associations:** Choose **More… → Ask OpenAI API about the
  earlier linked passage…** to target the range stored in an older link (the
  preview reports the change). Current passage buttons use the displayed reader
  revision; stale readers fail explicitly until refreshed.
- **Strict bounds:** Missing storage, wrong scope, and oversized requests fail
  explicitly without substituting or truncating source text.
- **Epistemic boundary:** Source preservation and response attribution do not
  establish mathematical correctness, comprehension, or verified dependencies.
  Direct notebook-cell capture and Copilot backends are not implemented here.

<a id="validation-and-remaining-observation"></a>

## Verification limit

A complete live native API round-trip with return to an unsaved annotation has
not yet been verified in a live window. Ordinary reading and the Codex manual
clipboard workflow operate independently of the API connector.
