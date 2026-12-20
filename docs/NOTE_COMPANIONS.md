# Notes applications and the MRW handoff

MRW opens ordinary Markdown notes directly in VS Code and delegates new-note
creation to your configured notes application so your existing templates and
filenames stay in charge. Obsidian and Emacs are optional; see
[Integration boundaries](INTEGRATION_BOUNDARIES.md).

## Develop and link notes

A source note can hold a question, a calculation, or part of an argument. Link
it to an exact retained passage whenever provenance matters—both the source
annotation and the linked note remain independently editable afterward, while
the link pins the retained passage and its revision.

## Start a note from MRW

Choose **Reading and notes → New note in your authoring application…**, **New
Note…** in the **MRW Document** menu, or **MRW: New Note…** in the Command
Palette:

| Selected notes folder | Behavior |
| --- | --- |
| Configured Obsidian vault | Brings Obsidian forward and runs your configured template-creation command. An unset command stops with setup instructions (no plain-file fallback). Obsidian owns prompts, templates, and filenames ([Obsidian New Note](OBSIDIAN_WORKFLOW.md#new-note)). |
| Any other folder | Opens a blank VS Code Markdown editor beside your current document; use Save to choose filename and location. |

Your current MRW document stays open. Return from Obsidian with **Open in
MRW**, or open the file via **Open Document…**. For non-Markdown files, create
them in their authoring app or VS Code extension and open them in MRW. For
retained passages, you can also
[capture a passage in Emacs](#capture-a-passage-in-emacs).

### Continue a saved reader annotation

On any saved reader annotation, choose **Link another note…** to run your
creation command or select an existing note, save in its native editor, and
choose **Confirm selected saved note and link**. See
[Continue a reader annotation](OBSIDIAN_WORKFLOW.md#continue-a-reader-annotation)
for optional copying, format validation, and recovery. Links are many-to-many
and preserve an attributed source snapshot without requiring matching prose or
retiring the source annotation.

## Obsidian handoff

Configure your vault root and template-creation command in
[Obsidian setup](OBSIDIAN_WORKFLOW.md#new-note). Creating a note uses the
Obsidian CLI, opening an existing note uses the desktop URI handler (no CLI
needed), and returning uses the optional **Open in MRW** command or an MRW note
link (see [What the handoff does](OBSIDIAN_WORKFLOW.md#what-the-handoff-does)).
Dispatching a creation command never proves the note was saved, and MRW never
guesses or scans for new filenames.

## Capture a passage in Emacs

Choose **Capture passage in Emacs** in a saved source's passage tools, or run
**MRW: Capture Passage in Emacs…** and pick a saved passage. MRW opens an Emacs
capture draft carrying the retained passage and a link to its exact revision.
Add your note and press `C-c C-c` to finish (or `C-c C-k` to cancel). Emacs
owns the file destination and Save; if dispatch is unclear, check Emacs before
sending again.

### Set up a capture template

Run Emacs and `emacsclient` on the same Linux/WSL host as the MRW extension,
load `org-protocol`, and run `M-x server-start` (MRW calls `emacsclient` on
`PATH` against the default local server). The examples below use Org 9.7's
per-template `:hook`.

Add this shared hook to your Emacs configuration to append the source link and
escaped passage after Org expands the template:

```elisp
(require 'org-protocol)

(defun my-mrw-insert-passage ()
  (let ((link (plist-get org-store-link-plist :annotation))
        (text (plist-get org-store-link-plist :initial)))
    (save-excursion
      (goto-char (point-max))
      (when (stringp link) (insert "\n" link "\n"))
      (when (and (stringp text) (not (string-empty-p text)))
        (insert "\n#+begin_example\n" (org-escape-code-in-string text)
                "\n#+end_example\n")))))
```

#### Denote

Install `denote`, set `denote-directory` to your notes folder, and configure
**MRW: Org Capture Backend** to `denote` and **MRW: Org Capture Template** to
`m` (or your chosen key in both tools). Denote handles title/keyword prompts
and filename IDs
([Tietze's EmacsConf setup](https://emacsconf.org/2025/talks/zettelkasten/) ·
[Denote manual](https://protesilaos.com/emacs/denote)):

```elisp
(require 'denote)

(defun my-mrw-denote-template ()
  (let ((denote-org-capture-specifiers "%?\n"))
    (denote-org-capture)))

(add-to-list 'org-capture-templates
             '("m" "MRW passage in Denote" plain
               (file denote-last-path) (function my-mrw-denote-template)
               :hook my-mrw-insert-passage))
```

#### Org-roam

Configure `org-roam-directory`, enable `org-roam-db-autosync-mode`, and set
**MRW: Org Capture Backend** to `org-roam` and **MRW: Org Capture Template** to
`m` (uses Org-roam 2.3.1's `roam-ref` protocol so existing nodes referencing
the same passage can be reused; see the
[Org-roam manual](https://www.orgroam.com/manual.html)):

```elisp
(require 'org-roam-protocol)

(add-to-list 'org-roam-capture-ref-templates
             '("m" "MRW passage in Org-roam" plain "%?\n"
               :target (file+head "%<%Y%m%d%H%M%S>--${slug}.org"
                                  "#+title: ${title}\n")
               :hook my-mrw-insert-passage))
```

### Return to the passage from Emacs

Register the `vscode` link type in Org so `C-c C-o` opens the saved link via
`browse-url` (under WSL, ensure your opener forwards `vscode:` URLs to Windows
VS Code; otherwise copy the URL and run **MRW: Open Link from Clipboard** in
the owning workspace):

```elisp
(org-link-set-parameters "vscode" :follow
  (lambda (target _) (browse-url (concat "vscode:" target))))
```

Edit and follow backlinks inside Denote or Org-roam. MRW can open `.org` files
as plain text via **Open Document…**, while MRW's Contents and backlinks apply
to Markdown notes.

## The Archive (proposed)

The Archive documents `match`, `search`, and `matchOrCreate` URLs (use
`matchOrCreate` only for explicit creation). An MRW adapter remains unbuilt and
would require verified macOS note-opening and return behavior
([The Archive help](https://zettelkasten.de/the-archive/help/)).
