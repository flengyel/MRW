# Zotero references and attachments

Use Zotero to search references, retain bibliographic metadata and attachments,
insert citations into ordinary Markdown notes, and preview Pandoc/CSL citations.
No study or question form is required.

Zotero remains the maintaining system for your library. Following
[the integration contract](INTEGRATION_BOUNDARIES.md), MRW uses Zotero's
documented read-only local API and never writes to Zotero's SQLite database or
attachment store.

## Connect and find a reference

1. Start Zotero. In **Settings → Advanced**, enable **Allow other applications
   on this computer to communicate with Zotero**. Set this once in the Zotero
   application that holds your library (on Windows when using Windows + WSL2).
   Keep Zotero running for searches and new attachment reads; retained material
   reopens offline.
2. Run **MRW: Connect Zotero…**:
   - For Windows Zotero from Debian WSL2, choose **Windows Zotero from WSL**,
     then select **My Library** or a listed group library.
   - For Zotero on the Linux extension host, choose **Zotero on this Linux
     host**.
3. Run **MRW: Find Zotero Reference…**, enter a title, author, or phrase, and
   select a reference. Results page in groups of 50, displaying title, creators,
   date, and item key.

This workflow requires neither a cloud-synced library nor a Web API key. MRW
verifies API version 3 and records the server identity, schema version, and
client version. If connecting reports **Local API is not enabled** (HTTP 403),
enable the setting inside Zotero (not VS Code) and rerun **MRW: Connect
Zotero…**. MRW never falls back to reading SQLite directly.

### WSL and Remote SSH transport boundaries

Under WSL2, requests run through a bounded Windows PowerShell process targeting
Windows loopback. MRW forwards no port, installs no service, and never builds
script text from search terms. Extension activation makes no Zotero request and
starts no process. Windows loopback access requires WSL interop and standard
Windows PowerShell. On Remote - SSH hosts, choose the local connection only
when Zotero runs on that remote Linux host.

## Read an attachment and return

Choose **Open attachment…** on a reference and select the file. MRW retains its
exact bytes and SHA-256 digest before opening the copy in its existing document
reader; Zotero's original file stays untouched.

- **Supported formats (up to 128 MiB):** PDF, Markdown, plain text, TeX, Lean,
  and BibTeX. Open HTML snapshots and other formats with **Open in Zotero**.
- **PDF reading and Return:** PDFs open in an installed VS Code PDF viewer or
  the explicit system-reader fallback (MRW does not restore PDF pages or extract
  PDF text). **MRW: Return to Document** restores the originating editor
  location without losing unsaved text; preview-only invocation returns to the
  Contents heading rather than the clicked citation.
- **Path checks:** MRW reports unavailable files or unsupported Windows paths
  and never guesses a replacement attachment. Windows drive-letter file URLs map
  to `/mnt/…`; UNC paths and custom mount layouts are not inferred. Both the API
  and the underlying file must be accessible.

## Cite in a note

Focus a Markdown note and choose **Insert citation in note**. Zotero formats the
citation using `chicago-note-bibliography`; MRW converts the result to inert
text and inserts a Markdown link to the retained reference alongside a link to
the current Zotero item. Insertion is a single Undo step, never replaces
selected text or saves the file, and cancels if the editor or selection changes
during preparation.

When no editable note is focused (for example, while reading a retained source),
use **Copy citation** or **Copy reference link** and paste into any note. This
links the reference without altering the source record or opening a registration
form.

A retained citation points to immutable bibliographic metadata, not an MRW
exact-passage citation. A DOI, item key, or bibliographic citation is neither a
content revision nor a mathematical warrant. The separate **Zotero** link opens
the live library item and may reflect later edits.

## Citation rendering in existing notes

VS Code's native Markdown preview formats bracketed Pandoc citations such as
`[@key]`, `[see @key, p. 4]`, and `[@first; @second]` through Pandoc/CSL and
generates an in-view bibliography. Your note text, YAML front matter, cursor
positions, dirty buffers, and Return pins remain unchanged; MRW never appends a
bibliography to the file.

### Configure Pandoc and citation source

Install a trusted Pandoc executable on the workspace host. When **MRW: Citation
Executable** is empty, MRW runs `pandoc` on `PATH` (and tries `pandoc.exe` on
`PATH` under WSL2 to reuse a Windows installation). You can also configure an
explicit executable path in trusted settings. MRW never executes paths declared
inside notes or Obsidian configuration.

Set **MRW: Citation Source** to choose how MRW resolves citation metadata:

| Mode | Resolution order and behavior |
| --- | --- |
| `auto` (default) | 1) Note `bibliography` / inline `references` or explicit **Citation Bibliography** setting. 2) Pandoc Reference List settings from a selected Obsidian vault (live Better BibTeX library IDs or scoped local bibliography), or a connected personal Zotero library. Falls back to a configured local export with an explicit stale/offline notice if live lookup is unavailable. |
| `bibliography` | Uses only scoped local CSL-JSON or BibTeX/BibLaTeX exports (or inline `references`) within the selected notes/workspace root. |
| `zotero` | Requires live Better BibTeX lookup and reports an error if unavailable. **Citation Zotero Libraries** accepts up to 8 Better BibTeX library IDs (not Web API group IDs); empty reuses companion settings or defaults to My Library. An empty companion library selection is reported rather than broadened silently. |

### Live Better BibTeX lookup vs. local exports

Live formatting requires Zotero running with **Better BibTeX** enabled. MRW
queries the documented read-only `item.pandoc_filter` method only for keys
present in the note within the selected libraries—never searching by title or
exporting the whole library. Under WSL2, requests use fixed Windows loopback
without port forwarding.

- **Source notices:** The preview notice records when metadata was read, the
  selected library names (via read-only `user.groups(false)`, falling back to
  selected IDs on timeout), Better BibTeX IDs, and whether lookup used Windows
  or local Zotero. For local exports actually read, the notice displays the
  filename relative to the selected notes/workspace folder; unused exports are
  not named. Inline references identify their containing note. The live API does
  not expose Zotero's library database filename or path.
- **Missing or ambiguous keys:** A successful live reply reporting a missing key
  never substitutes an older export. Missing and duplicate keys remain visible
  and labeled as unresolved or ambiguous. Open Zotero, fix the library or
  export, and run **MRW: Refresh Citation Preview** (returning window focus also
  refreshes open notes).
- **Styles and scope:** Set **Citation Style** or the note's `csl` front matter
  to a local independent CSL file inside the notes/workspace root (empty uses
  Pandoc's default). MRW does not download remote or dependent styles, run
  document filters, rewrite citekeys, or write to Zotero. Standalone narrative
  `@key` syntax is unsupported. Markdown links, escaped text, inline code, and
  fenced code blocks keep their normal behavior.

A citekey or library ID is not an immutable revision: citation previews show a
current metadata snapshot separate from MRW's retained reference records. Reader
annotations inside the saved source reader use the same citation processor while
keeping annotation text, attribution, and safe links exact.

### Bounds and refresh behavior

- **Limits:** Processing is serialized and bounded to 4 MiB notes, resources,
  and output, 128 citation groups, and 128 distinct keys.
- **Timeouts:** Pandoc subprocesses time out after 15 seconds; Windows loopback
  lookups have a 12-second outer timeout.
- **Stale results:** Lookup and formatting run asynchronously (raw citations may
  appear briefly before rendering completes). Results for older buffer versions,
  closed documents, or a disposed extension are discarded. File and setting
  changes automatically refresh derived previews, including in external selected
  notes folders.

API contracts:
[Better BibTeX JSON-RPC](https://retorque.re/zotero-better-bibtex/exporting/json-rpc/),
[Pandoc citations](https://pandoc.org/MANUAL.html#citations), and
[VS Code Markdown extensions](https://code.visualstudio.com/api/extension-guides/markdown-extension).

## Resume and inspect

- **MRW: Resume Zotero Reference…** lists retained references (most recent
  first) so you can reopen metadata or retained attachments offline, and
  recovers completed records even if updating the last-selection pointer was
  interrupted. Clicking an MRW citation link reopens that exact record (open the
  workspace named in the link first).
- **Inspect retained reference** displays the full record as text: library
  scope, item and attachment keys, local metadata versions, API instance,
  acquisition time, origin, and attachment hash.
- **Return to originating note** restores the recorded note location when its
  text still matches. MRW never overwrites an edited note with a saved copy to
  make Return succeed.
- **Read current metadata** creates a new retained reference while keeping
  earlier citations pinned. If metadata changes before an attachment is
  retained, MRW stops and asks you to select current metadata. Changed
  attachment bytes receive a new digest while earlier copies keep reopening
  their original bytes.

## Storage and limits

Host-local workspace storage holds immutable, digest-named JSON records in
`zotero-v1/references/` and digest-named attachments in
`zotero-v1/attachments/`. Bytes are synchronized and verified before
acknowledgment; partial staging files are ignored. Original Zotero files are
never modified, moved, or deleted, and study archive/deletion never removes
Zotero records or attachments.

- **Local versions and server identity:** Version counters belong to the
  recorded local Zotero instance, not Web API versions. Older local APIs without
  a server ID are labeled with a missing identity rather than an invented one;
  metadata bytes are still retained, but cross-instance matching is unavailable.
- **Unsupported capabilities:** No Web API transport, library writes, two-way
  synchronization, shared reference store, or general PROV exporter. Citation
  preview refresh and local CSL selection are separate from reference retention.
- **Display and size caps:** Resume lists up to 500 retained references (exact
  links still open older records), library selection lists up to 100 groups, and
  API responses exceeding 4 MiB require a narrower search. Attachment tabs
  currently display digest filenames.

## Provenance mapping

Under the [common provenance model](PROVENANCE_DESIGN.md), retained metadata and
attachment bytes are entities, acquisition is the read activity associated with
MRW and the recorded Zotero API instance, `acquiredAt` records observation time,
`derivedFrom` links an attachment-bearing reference to its bibliographic
snapshot, and the note location records where the interaction occurred. These
fields record origin and derivation of copies; they do not assert mathematical
truth, comprehension, or proof, and add no general PROV storage/export service.

API references:
[Zotero local API](https://www.zotero.org/support/dev/web_api/v3/local_api) and
[API v3 read requests](https://www.zotero.org/support/dev/web_api/v3/basics).
