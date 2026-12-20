# Subsystem ownership and integration boundaries

MRW delegates creation and execution to the application responsible for the
document or computation. The table below identifies the owner of each operation
and distinguishes current integrations from proposals.

## Ownership and delegation

The maintaining system owns its creation workflow, identities, format rules,
execution state and lifecycle. An MRW adapter may initiate an explicitly
requested operation through that system's supported commands, APIs or file
interfaces. It must not bypass the maintaining system or introduce a competing
template engine, editor, kernel manager, evaluator, job queue or database writer.
Putting a bypass in a plugin does not change this requirement.

Ownership concerns the operation and its contract, not which process physically
writes bytes. Opening an existing note or notebook in its appropriate VS Code
editor and explicitly editing and saving it is allowed. Calling the external
system's supported creation or execution command is delegation. Independently
creating an externally maintained note outside its configured creation workflow,
rewriting a managed database or fabricating a job's state is a bypass.

MRW owns its source notes, retained snapshots, annotations, associations and
provenance records. A retained copy has its own capture identity and does not
replace the external original or acquire authority over its lifecycle. Deleting
an MRW copy or association must not delete the original. Each subsystem remains
optional outside operations that actually require it.

| Subsystem | Responsibilities retained by the subsystem | MRW's integration role |
| --- | --- | --- |
| Notes applications (Obsidian, Emacs Denote/Org-roam) | Create externally maintained notes using their configured workflow; assign identities, filenames, and templates; maintain indexes. | Open existing notes, support native editing, delegate Obsidian New Note via CLI and [Emacs passage capture](NOTE_COMPANIONS.md#capture-a-passage-in-emacs) via `emacsclient`/`org-protocol`, and maintain explicit source associations. |
| Jupyter and the selected notebook editor | Create, edit, save, and render native notebooks; select kernels and dispatch explicit cell execution. | Open notebooks through the host, retain selected saved results, associate notes, and provide supported comparison/export. |
| SagePod | Supply the configured container, Jupyter server, SageMath environment, and their lifecycle interfaces. | Use documented interfaces for authorized connection or lifecycle actions; record the environment actually used. No second SageMath runtime or container service. |
| Zotero, Pandoc, and Better BibTeX | Maintain reference and attachment identities, bibliographic metadata, CSL formatting, and managed-library operations. | Use supported read-only local API lookup, attachment retention, and Pandoc/CSL preview rendering. No direct writes to Zotero's SQLite database or managed files. |
| Lean 4 and its host extension | Elaborate and check proofs, report diagnostics, and maintain native proof interaction. | Navigate to exact files/declarations, open native InfoView, extract declaration facts in a sandboxed read-only build for correspondence review, and retain scoped checking evidence. No competing language client or unstated informal correspondence claim. |
| Artemov Selector Kernel (`ask-kernel`) | Parse `.buss` Hilbert proofs, merge and construct modus ponens applications, replay concrete instances, and emit versioned JSON traces (`ask.kernel-info` / `ask.apply-flat-trace` v1). | Explicitly invoke the configured local Rust binary with `shell: false`, verify binary and input/output digests, animate stepwise proof construction (Proof Net, Gentzen Tree, Hilbert Graph), and save immutable concrete-instance verification records (`scope: concrete_instance_only`). Never runs on startup or offline viewing, never claims the open uniform PA theorem, and never creates a Justification Logic `PremiseAdmission`. See [selector kernel workflow](SELECTOR_KERNEL_WORKFLOW.md). |
| TeX / TikZ toolchain (`pdfLaTeX`, Poppler, `bubblewrap`) | Compile explicitly requested `tikz` and `xymatrix` blocks into restricted SVGs. | Run only on explicit **Render diagram** click inside a network-isolated, workspace-free `bubblewrap` sandbox without `-shell-escape`; cache derived SVGs separately from note text. See [TikZ workflow](TIKZ_WORKFLOW.md). |
| Published source adapters and RSS/Atom feeds | Serve official upstream source pages/commits (Stacks Project, Kerodon, Clowder, nLab, registered API 1 adapters) and Mathematics News feeds. | Fetch only on explicit import or refresh under bounded HTTPS rules (no redirects/credentials); retain immutable snapshots and attribution separately from editable annotations. See [Source plugins](SOURCE_PLUGINS.md) and [Reading companions](READING_COMPANIONS.md). |
| AI providers and companions (OpenAI Responses API, Codex) | Generate model completions and own companion chat sessions. | Prepare exact frozen UTF-8 previews requiring separate **Send Exact Preview** (environment-only `OPENAI_API_KEY`) or explicit manual clipboard handoffs for Codex; preserve inert attribution and immutable terminal `ModelCall` records. See [Reader AI workflow](READER_AI_WORKFLOW.md). |
| Diagnostics companion (`flengyel.mrw-diagnostics`) | Configure, schedule, aggregate, and present bounded read-only feature-use and integrity reports in plugin-owned storage. | Core supplies versioned read-only inspection APIs and retains essential storage checks; disabling the companion never weakens core integrity or blocks work. See [Diagnostics plugin](DIAGNOSTICS_PLUGIN.md). |
| CoCalc *(proposed)* | Own remote project identities, collaborative documents, notebook execution, kernels, and project lifecycle. | [Proposed adapter](COCALC_ADAPTER.md) to open selected projects/files and associate deliberately exported results with notes. |
| SageQueue *(proposed)* | Assign task identities; submit jobs; manage partitions, workers, resources, status, logs, cancellation, and retries. | Future adapter may delegate queue operations and retain task references/results without editing queue internals or building a competing scheduler. |
| Wolfram Alpha & Wolfram Engine *(proposed)* | Interpret queries or evaluate native Wolfram notebooks and own execution state. | Future adapters may submit explicit queries or delegate notebook evaluation and retain attributed results without conflating them with formal proof checking. |

CoCalc, SageQueue, Wolfram, and The Archive adapters are not currently implemented in MRW. SagePod
connection uses the Jupyter extension; MRW does not currently start its container
or submit queue jobs. These are current capability limits, not a permanent ban
on explicit delegation through a future supported adapter.

## Source notes and externally maintained notes

Source notes remain useful working material. The reader may develop several
notes from one source note, or combine several sources in one note. Linking
them must not require identical text, retire the source note or certify that the
note is intellectually complete. Preserve the source revision used and allow
later work to develop independently. Human selection, formulation and links
between ideas remain distinct from copying and format validation.

For an Obsidian vault, MRW invokes the configured creation command. Obsidian
creates the note and applies its template. For an ordinary folder, MRW opens
an untitled Markdown file in VS Code. [Capture Passage in Emacs](NOTE_COMPANIONS.md#capture-a-passage-in-emacs)
provides a retained passage and return link to the configured Denote or Org-roam
template. Emacs owns the resulting draft and saved note.

Earlier exact-copy transfer records remain preserved. Current associations
capture a source snapshot without requiring identical destination prose or
retiring the source annotation. See the [workflow](OBSIDIAN_WORKFLOW.md#continue-a-reader-annotation)
and current [verification status](DESIGN_RECONCILIATION.md).

## Synchronization and referential integrity

Synchronization with the maintaining system is encouraged. Preserve usable
references as existing material is edited, moved or renamed. Prefer shared files
where both editors can safely use them; otherwise use the selected synchronization
service or the subsystem's supported interface. MRW should maintain its scoped
associations, not introduce a second general synchronization service.

Keep external logical identity, current location, content revision and MRW
capture identity separate. A verified rename can update a current locator;
an immutable citation still identifies the revision originally retained.
Use explicit identity mappings, supported notifications or deliberate relinking.
Do not guess by title, silently replace dirty buffers, overwrite conflicting
edits, recreate a deleted target or report an unavailable replica as current.
When automatic reconciliation is unsupported, report the limit and offer a
working relink/recovery route.

Synchronizing saved notebook files does not synchronize live kernel memory,
reconstruct a container environment or recreate queue execution state.
Refreshing a job uses the queue's identity and status interface; reconnecting a
kernel does not rerun it. Source notes and independently developed notes are
separate works, not replicas whose text must be synchronized.

## Execution and evidence

Ordinary opening, reading, synchronization, comparison and recovery do not make
MRW independently submit a computation, job, proof check, model request or
Wolfram query. Native editors retain their normal behavior: opening a Lean file
may trigger the Lean extension's elaboration and diagnostics. That is distinct
from an MRW-initiated Check or rerun. Scoped reads of metadata, external
identities and status may support synchronization without submitting work. An explicit Run,
Submit, Retry, Query or Check action may delegate the named operation. Make its
destination and scope visible and preserve the subsystem's confirmation and
resource rules. Do not retry an uncertain submission unless the subsystem's
idempotency contract or a verified request identity makes that safe.

Distinguish request preparation, dispatch, acceptance, running, completion,
failure and cancellation. Record only states the adapter can establish, with
their origin. A submitted request is not a completed computation; a retained
output is not an independently reproduced result. Keep external task/run IDs
beside MRW capture IDs when available. A hash verifies retained bytes, not
mathematical truth or the authenticity of a producer's account.

## Integration review and testing

Periodic report findings are reviewed through
[Codex maintenance](CODEX_MAINTENANCE.md), with every proposed correction compared
against this contract and the [reconciliation register](DESIGN_RECONCILIATION.md).
Reports supply evidence; they neither override the design nor authorize a new
creation, repair or execution route.

[Selective Lean formalization](CONTRACT_FORMALIZATION.md) may check stable
invariants of these contracts. A proved abstract model is not a proof of the
Python/JavaScript implementation; state its assumptions and demonstrate the
correspondence. Formal verification remains separate from native integration
tests and mathematical usefulness.

MRW is an integration workbench. Use ports and adapters: core expresses the
needed capability; each adapter translates it into its subsystem's supported
operations. Keep the common model limited to references, captures, provenance
and observable outcomes. A query service, notebook editor and job queue need
different capability contracts, not an artificial universal create/run/sync API.

Each adapter supplies a compact, versioned contract:

| Contract item | Required statement |
| --- | --- |
| Ownership and capabilities | Responsible system, supported operations, authorized write/execution route, host/API versions and prerequisites. |
| Identity and scope | External logical ID, current locator, revision and MRW capture ID; selected workspace, account, kernel or queue as applicable. |
| Outcomes and recovery | What dispatch, acceptance and completion establish; correlation, cancellation, uncertain outcomes, safe retry and reconciliation. |
| Synchronization | Freshness, concurrent edits, conflict/rename/deletion handling, and limits when the owner is unavailable. |
| Observation | User-facing feature ID, instrumentation owner, availability/coverage, observable outcomes and unobservable intervals. |
| Inspection and repair | Bounded read-only checks, ownership of findings and supported recovery routes; inspection must not invoke a mutating sync operation. |
| Tests | Isolated targets and evidence for success, failure, cancellation, interruption and missing optional software. |

Missing optional software must not prevent unrelated MRW work. Lightweight
[usage recording](OPERATIONAL_USAGE.md) remains in core; the optional
[diagnostics plugin](DIAGNOSTICS_PLUGIN.md) owns periodic reports and their
presentation. Core integrity checks remain necessary without that plugin.

Use isolated vaults, workspaces, kernels, containers and queues for automated
mutation tests. Read-only identity inspection may establish the target; verify
it before focus changes, dispatch of work or writes. A fixture filename is
insufficient. Tests must not automate
the user's live authoring prompts, restart an unrelated kernel, submit production
jobs or delete external work. Exercise cancellation and uncertain completion as
well as the successful round trip. Keep component tests distinct from evidence
that the intended external workflow was exercised.
