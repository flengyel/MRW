# Source plugins: use and authoring (API 1)

Source acquisition follows [the integration contract](INTEGRATION_BOUNDARIES.md):
an adapter retains separately identified source snapshots without gaining
authority to edit an external library or run computations. Source plugins, Lean
lesson packs, and the optional [diagnostics companion](DIAGNOSTICS_PLUGIN.md)
stay strictly separate—API 1 grants no maintenance, scheduling, or storage
repair authority.

## Built-in sources and plugin management

| Command | Behavior |
| --- | --- |
| **MRW: Import Source…** | Lists all enabled sources (built-in and user-registered). **Sources and references…** also exposes direct commands for Stacks Project, Kerodon, [Clowder](CLOWDER_WORKFLOW.md), and [nLab](NLAB_WORKFLOW.md). |
| **MRW: Add Source Plugin…** | Registers a local data-only JSON profile or an installed Python adapter (no window reload or VSIX rebuild needed). |
| **MRW: Manage Source Plugins…** | Enables, disables, or removes registrations (including built-ins). |

- **Data-only profile:** Selects an installed parser family using JSON data.
- **Python adapter:** Trusted installed code running with your account's
  permissions (its Python subprocess is **not** a sandbox). MRW never discovers
  executable workspace files or executes code from a website. Listing installed
  entry points reads package metadata only; confirming **Enable adapter** loads
  the selected code.

## A working external profile

1. Download [gerby-example.json](../examples/source-plugins/gerby-example.json)
   to any directory outside the MRW installation.
2. Run **MRW: Add Source Plugin… → Data-only source profile** and pick that
   file.
3. Run **MRW: Import Source… → External Gerby profile example**, enter `0004`,
   review the hash and destination, and confirm import. (This uses Kerodon's
   supported HTML under an example namespace and does not claim support for
   other sites.)

Built-in parser families:

- `gerby-html-v1`: Expects Kerodon's section HTML structure (tagged statements
  and proof articles). Different selectors, asset layouts, or revision schemes
  require a parser change rather than configuration guessing.
- `nlab-html-v1`: Expects nLab revision bodies and headings.
- `stacks-git-v1` and Clowder: Dedicated built-in adapters (not configurable as
  data-only profiles). PreTeXt remains a candidate for a future adapter.

## A working external Python adapter

1. Copy [the adapter template](../examples/source-plugins/adapter) outside the
   MRW installation and install it into a Python 3.11+ virtual environment:

   ```sh
   python3 -m venv ~/venvs/mrw-sources
   ~/venvs/mrw-sources/bin/python -m pip install /path/to/copied/adapter
   ```

2. Set **MRW: Python Executable** (`mrw.pythonExecutable`, User or Remote
   setting) to that environment's Python.
3. Run **MRW: Add Source Plugin… → Installed Python adapter → example
   (mrw-example-source)** and confirm the trusted-code prompt.
4. Run **MRW: Import Source… → External Python adapter example** and enter
   `0004`.

Ordinary reading continues using the bundled MRW core while Python loads the
entry point from your configured interpreter's installed packages.

### Adapter interface (`mrw.sources`)

Register a zero-argument factory under entry-point group `mrw.sources` that
returns an adapter with `.manifest` and five methods:

| Method | Input → result |
| --- | --- |
| `recognize(value)` | User input string → `bool` (no network acquisition) |
| `normalize(value)` | Input → `{itemId, revision, fragment, canonicalUrl}` |
| `plan(item, host)` | Normalized item + core acquisition helper → acquisition plan |
| `parse(item, resources, plan)` | Item + `{name: bytes}` + plan → display model |
| `live_url(item)` | Item → declared-origin HTTPS URL of the current live page |

Subclass `ProfileAdapter` in `mrw.source_adapters` for existing parser
families, or override `plan`/`parse` (or all five methods) for a new format.
Public helpers in `mrw.source_api` include `API_VERSION`, `SourceDocument`,
`source_span`, `normalize`, `qualified`, and `page_url`. Parsers never receive
a saved-store handle; they return data that the core validates, hashes, and
persists.

### Acquisition helper and HTTPS restrictions

Call `host.fetch(name, url, limit=2097152)` inside `plan` for every dependency
(including revision-discovery requests) and return:

```python
{
    "primary": "page.html",
    "revision": {"kind": "dated-snapshot", "label": None, "verified": False},
    "canonicalUrl": "https://example.org/page/Example"
}
```

- Core uses `live_url` for current-page navigation, keeping revision URLs
  separate in the item and retained resource metadata. Revision kinds are
  `git`, `upstream-revision`, and `dated-snapshot`. An optional `identityKey`
  preserves deterministic IDs (as in Stacks/Kerodon) within namespace, byte,
  and scope constraints without overwriting conflicting sources.
- **Fetch bounds:** At most **8 resources** (**16** for built-in Clowder),
  **2 MiB** combined UTF-8 bytes, and **25 seconds** per response.
- **HTTPS rules:** Exact declared HTTPS origins only; redirects, embedded
  credentials, proxies, and URL fragments are rejected. Clowder retains
  same-site SVGs rendered offline through the restricted SVG vocabulary.
  Because executable adapters are trusted code, use `host.fetch` to preserve
  complete acquisition provenance.

## Manifest

Every field is required; unknown fields and API versions are rejected:

```json
{
  "apiVersion": 1,
  "pluginId": "example.gerby-profile",
  "pluginVersion": "1.0.0",
  "sourceId": "gerby-example",
  "name": "External Gerby profile example",
  "parser": "gerby-html-v1",
  "origins": ["https://kerodon.net"],
  "urlRules": {"identifier": "tag", "itemPath": "/tag/{id}", "revisionPath": null},
  "capabilities": {"onlineView": true, "savedImport": true, "sectionSelection": false, "revisionLookup": false},
  "attribution": {"authors": "Jacob Lurie", "license": "No license statement supplied by the retrieved page", "url": "https://kerodon.net"}
}
```

- **Namespaces:** `sourceId` is a stable lowercase namespace (`[a-z0-9-]`, max
  64 chars) unchanged across plugin versions. `pluginId` and `pluginVersion`
  identify the producer and revision. Conflicting namespace claims—including
  claiming a removed namespace with a different plugin—are rejected.
- **URL rules:** `origins[0]` is the canonical site; `itemPath` contains one
  `{id}`, and optional `revisionPath` also contains `{revision}`. `identifier`
  is `tag` (4 alphanumeric chars) or `page` (case-sensitive Unicode name: `+`
  for spaces and `%2B` for literal `+` in URLs; retained IDs reversibly
  percent-encode spaces, `+`, and `/`). Fragments never enter item identity.
- **Registry storage:** Registrations live host-locally in
  `~/.config/mrw/source-plugins.json` (respecting `XDG_CONFIG_HOME`; set
  absolute `MRW_SOURCE_PLUGIN_REGISTRY` for isolated tests) and are never read
  from notes or repositories. Malformed entries emit diagnostics without
  breaking unrelated sources. Removing a registration reserves its namespace
  and never deletes saved records.

## Display model 1

Return a bounded display structure from `parse`:

```python
{
    "displayVersion": 1, "title": "Example", "format": "html",
    "parts": [{
        "key": "definition", "itemId": "Example", "anchor": "Definition",
        "role": "context", "title": "Definition",
        "span": source_span(source, start, end),
        "tokens": [{"kind": "text", "text": "Exact source projection"}],
        "warning": None
    }],
    "choices": [{"id": "whole", "title": "Whole page", "first": 0, "last": 1}],
    "default": "whole"
}
```

Construct `source = SourceDocument.from_bytes('/page.html', resources['page.html'])`.
`source_span` accepts half-open Unicode offsets in BOM-free text, preserves
original line endings, and emits the source SHA-256 and scalar range.

| Display bound / field | Constraint |
| --- | --- |
| Parts per snapshot | Max **128** (each mapped to a nonempty span up to **256 KiB**) |
| Section choices | Max **129** (half-open `[first, last)` ranges; supplied fragments must resolve uniquely) |
| Total display payload | Max **2 MiB** |
| Part roles / formats | Roles: `context`, `statement`, `proof` · Formats: `html`, `tex` |
| Optional `navigation` | `chapter`, `chapter_tag`, `section_number`, `previous`, `next` (each neighbor `null` or `{title, tag}`) |

### Supported tokens and safe rendering

- `text`, `raw`, `math`: `text` string (`math` accepts optional `display: true`).
- `paragraph`: block separator.
- `em`, `strong`, `code`, `group`, `slogan`: nested `children` tokens.
- `list`: `ordered` boolean and `items` token arrays.
- `reference`: `tag`, `label`, `retained` boolean (core supplies namespace).
- `link`: `url` (HTTP(S) or local `#fragment`) and `label`.
- `anchor`: original `name` for local navigation.
- `mathml`, `svg`: restricted inert XML validated by both core and reader
  (`mrw.source_rendering.safe_tree` applies an allowlist, rewrites local SVG
  IDs/references, and maps black ink to theme color).

Source HTML is never injected directly: active elements, external resources,
foreign objects, and event handlers are rejected. Unsupported media must emit a
visible `raw` fallback and part `warning` while keeping original bytes
available. Vocabularies and nesting/size bounds are enforced in
`mrw.source_rendering` and rechecked in `vscode/src/sourceRendering.js`.

## Retention and upgrades

Core publishes `mrw.source-snapshot` version 1 containing resource hashes,
URLs, exact bytes, item/revision evidence, UTC acquisition time, selected
scope, attribution, normalized display/mappings, and producer metadata—keeping
existing source records and links intact without storage migration.

- Offline reopening, annotations, and copied citations read only the retained
  snapshot; disabling, removing, or upgrading a plugin never reparses it.
- Identical reimports reopen the existing record and annotations; changed bytes
  create a new record.
- **MRW: Reparse Saved Source…** explicitly creates a derived snapshot from
  retained bytes using the active plugin (new plugin snapshots only; never
  moves annotations; records `derivedFrom` while keeping earlier links valid;
  missing headings error rather than falling back to the whole page).

These checks validate structure, byte provenance, and navigation—not
mathematical correctness or upstream revision claims.
