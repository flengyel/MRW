"""Read-only Stacks Project TeX parser, tag-map resolution, and offline view enricher."""

from __future__ import annotations

import re

from ._json import sha256_hex as digest
from .outline_primitives import item_by_id
from .published_sources import local_tag, qualify_view
from .source_api import source_span
from .source_spans import span_text
from .stacks_tex import UnsupportedTex, comment_mask, display_tokens, group, math_aliases
from .workspace import strict_json

REPOSITORY = "https://github.com/stacks/stacks-project"
RAW = "https://raw.githubusercontent.com/stacks/stacks-project/"
REF = "https://api.github.com/repos/stacks/stacks-project/git/ref/heads/master"
PACKET_LIMIT = 2 * 1024 * 1024
PACKET_SCHEMA = "mrw.stacks-acquisition"
MANIFEST_SCHEMA = "mrw.stacks-section"
ITEMS = {
    "lemma", "theorem", "proposition", "corollary", "definition",
    "remark", "example", "exercise", "situation",
}
PASSIVE_ENVS = {
    "enumerate", "itemize", "slogan", "reference", "history",
    "equation", "equation*", "align", "align*", "gather", "gather*",
}

ENVIRONMENT = re.compile(r"\\(begin|end)\s*\{([A-Za-z*]+)\}")
LABEL = re.compile(r"\\label\s*\{([^{}]+)\}")
PROOF_START = re.compile(r"\s*\\begin\s*\{proof\}")


def section_tag(value):
    return local_tag("stacks-project", value)


def canonical_url(tag):
    if not isinstance(tag, str) or not re.fullmatch(r"[A-Z0-9]{4}", tag):
        raise ValueError("Invalid retained Stacks tag")
    return "https://stacks.math.columbia.edu/tag/" + tag


def tag_map(raw):
    mapping, reverse = {}, {}
    for line in raw.decode("utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        if not re.fullmatch(r"[0-9A-Z]{4},[A-Za-z0-9_.:+-]+", line):
            raise ValueError("Unsupported or malformed pinned Stacks tag-map line")
        tag, name = line.split(",")
        if tag in mapping or name in reverse:
            raise ValueError("Ambiguous pinned Stacks tag map; no target was guessed")
        mapping[tag], reverse[name] = name, tag
    if not mapping:
        raise ValueError("Empty Stacks tag map")
    return mapping, reverse


def chapter_for(mapping, tag):
    name = mapping.get(tag)
    if name is None:
        raise ValueError("Unknown Stacks tag " + tag)
    chapters = (label.removesuffix("-section-phantom") for label in mapping.values() if label.endswith("-section-phantom"))
    result_prefixes = tuple(env + "-" for env in ITEMS)
    results = [
        (chapter, name[len(chapter) + 1 :])
        for chapter in chapters
        if re.fullmatch(r"[a-z][a-z0-9-]{0,79}", chapter)
        and name.startswith(chapter + "-")
        and name[len(chapter) + 1 :].startswith(result_prefixes)
    ]
    if len(results) == 1:
        return results[0]
    if results:
        raise ValueError("Ambiguous chapter for Stacks result " + tag)
    match = re.fullmatch(r"([a-z][a-z0-9-]{0,79})-(section-.+)", name)
    if not match or match[1] == "preamble":
        raise ValueError("Choose a Stacks section or supported result tag")
    if match[2] == "section-phantom":
        raise ValueError("This tag identifies a chapter; choose a section or result within it")
    return match[1], match[2]


def _environments(masked, start, end, *, validate=True):
    stack = []
    for match in ENVIRONMENT.finditer(masked, start, end):
        command, env = match[1], match[2]
        if command == "begin":
            if validate and env not in ITEMS | PASSIVE_ENVS | {"proof"}:
                raise UnsupportedTex("Unsupported source environment " + env)
            if validate and stack and env in ITEMS | {"proof"}:
                raise UnsupportedTex("Nested result/proof environments require unsupported source interpretation")
            if not stack:
                opened = match.start()
            stack.append(env)
        else:
            if not stack or stack.pop() != env:
                raise UnsupportedTex("Mismatched source environment " + env)
            if not stack:
                yield opened, match.end(), env
    if stack:
        raise UnsupportedTex("Unclosed source environment " + stack[-1])


def _result_extent(masked, start, end, target, tag):
    # Establish the target's boundaries before checking supported display structure.
    environments = _environments(masked, start, end, validate=False)
    for a, b, env in environments:
        if not a < target < b:
            continue
        first_label = LABEL.search(masked, a, b)
        if env not in ITEMS or first_label is None or first_label.start() != target:
            break
        if PROOF_START.match(masked, b, end):
            _, b, _ = next(environments)
        return a, b, env
    raise ValueError("Source/tag-map revision mismatch: no complete result for " + tag)


def _heading(masked, match):
    title, end = group(masked, match.end())
    label = re.match(r"\s*\\label\s*\{([^{}]+)\}", masked[end:])
    if label is None:
        raise ValueError("A source section lacks its immediate published label")
    return dict(title=title, label=label[1], start=match.start(), body=end + label.end())


def extract(source, mapping_raw, tag):
    """Recover complete top-level spans, respecting nested environments/comments."""
    mapping, reverse = tag_map(mapping_raw)
    chapter, label = chapter_for(mapping, tag)
    value = source.text.removeprefix("\ufeff")
    masked = comment_mask(value)
    sections = [_heading(masked, match) for match in re.finditer(r"\\section\b", masked)]
    is_section = label.startswith("section-")
    if is_section:
        matches = [i for i, section in enumerate(sections) if section["label"] == label]
    else:
        labels = [match.start() for match in LABEL.finditer(masked) if match[1] == label]
        if len(labels) != 1:
            raise ValueError("Source/tag-map revision mismatch: result label for " + tag + " is not unique")
        matches = [i for i, section in enumerate(sections) if section["body"] <= labels[0]][-1:]
    if len(matches) != 1:
        raise ValueError("Source/tag-map revision mismatch: the selected passage is not uniquely present")
    index = matches[0]
    selected = sections[index]
    end = sections[index + 1]["start"] if index + 1 < len(sections) else masked.find(r"\end{document}", selected["body"])
    if end < 0:
        raise ValueError("The containing source section has no complete end boundary")
    start, body_start, title = selected["start"], selected["body"], selected["title"]
    if not is_section:
        start, end, env = _result_extent(masked, body_start, end, labels[0], tag)
        body_start, title = start, env.capitalize() + " " + tag
    title_match = re.search(r"\\title\s*\{", masked)
    chapter_title = group(masked, title_match.start() + len(r"\title"))[0] if title_match else chapter

    def neighbour(offset):
        if not is_section or not 0 <= offset < len(sections):
            return None
        item = sections[offset]
        return dict(title=item["title"], tag=reverse.get(chapter + "-" + item["label"]))

    result = dict(
        tag=tag,
        title=title,
        chapter=chapter_title,
        chapter_tag=reverse.get(chapter + "-section-phantom"),
        section_number=index + 1 if is_section else None,
        previous=neighbour(index - 1),
        next=neighbour(index + 1),
        span=source_span(source, start, end),
        parts=[],
        references={},
        limitation=None,
    )
    body = masked[body_start:end]
    for match in re.finditer(r"\\ref\s*\{([^{}]+)\}", body):
        ref = match[1]
        result["references"][ref] = dict(tag=reverse.get(ref) or reverse.get(chapter + "-" + ref))
    try:
        if re.search(r"\\(?:input|include|def|edef|newcommand|renewcommand|catcode)\b", body):
            raise UnsupportedTex("Passage contains an inclusion or macro definition; source retained without expansion")
        cursor, last_tag = body_start, None

        def context(a, b):
            if masked[a:b].strip():
                result["parts"].append(dict(role="context", tag=tag, title="Source context", span=source_span(source, a, b), body=[a, b]))

        for a, b, env in _environments(masked, body_start, end):
            context(cursor, a)
            env_open = re.match(r"\\begin\s*\{[^{}]+\}", masked[a:b])
            env_close = re.search(r"\\end\s*\{[^{}]+\}$", masked[a:b])
            content = [a + env_open.end(), a + env_close.start()]
            if env in ITEMS:
                primary_label = LABEL.search(masked, a, b)
                item_tag = reverse.get(chapter + "-" + primary_label[1]) if primary_label else None
                if item_tag is None:
                    raise ValueError("Source/tag-map revision mismatch: a published result has no matching stable tag")
                last_tag = item_tag
                role, title = "statement", env.capitalize() + " " + item_tag + " — Statement"
            elif env == "proof":
                if last_tag is None:
                    raise UnsupportedTex("A proof has no preceding tagged statement")
                item_tag, role, title = last_tag, "proof", last_tag + " — Proof"
            else:
                item_tag, role, title, content = tag, "context", "Source context", [a, b]
            result["parts"].append(dict(role=role, tag=item_tag, title=title, span=source_span(source, a, b), body=content))
            cursor = b
        context(cursor, end)
        if len(result["parts"]) > 64:
            raise UnsupportedTex("Section exceeds the existing 64-region outline limit")
        if not result["parts"]:
            raise UnsupportedTex("Section has no supported source content")
    except UnsupportedTex as exc:
        result["limitation"] = str(exc)
        result["parts"] = []
    return result


def retained_math_macros(store, files):
    """Supply supported math aliases from the same retained preamble revision."""
    record = files.get("preamble.tex", {})
    attached = item_by_id(store.state["artifacts"], record.get("artifact"))
    if attached is None:
        return {}
    return math_aliases(store.artifact(attached).decode("utf-8-sig"))


def _manifest(store):
    acquisition = store.state["acquisition"]
    item = next((a for a in store.state["artifacts"] if a["id"] == acquisition["artifact"]), None)
    if item is None:
        raise ValueError("Retained Stacks provenance is missing")
    manifest = strict_json(store.artifact(item))
    if manifest.get("schema") != MANIFEST_SCHEMA or manifest.get("version") != 1 or manifest.get("source_revision") != store.state["source"]["revision"]:
        raise ValueError("Retained Stacks source/provenance revision mismatch")
    files = {}
    for name, record in manifest["files"].items():
        if record["artifact"] is None:
            raw = store.source().text.encode("utf-8")
        else:
            attached = next((a for a in store.state["artifacts"] if a["id"] == record["artifact"]), None)
            if attached is None:
                raise ValueError("Retained Stacks metadata dependency is missing: " + name)
            raw = store.artifact(attached)
        if digest(raw) != record["sha256"]:
            raise ValueError("Retained Stacks metadata revision differs: " + name)
        files[name] = raw
    source = store.source()
    section = extract(source, files["tags/tags"], manifest["tag"])
    expected = [{key: value for key, value in part.items() if key != "region"} for part in manifest["parts"]]
    if expected != section["parts"]:
        raise ValueError("Retained Stacks structure differs from its exact source")
    return manifest, section


def enrich(store, value):
    """Build display data from retained bytes only; never reads a remote URL."""
    try:
        manifest, section = _manifest(store)
        source = store.source()
        text = source.text.removeprefix("\ufeff")
        parts, targets = {}, {}
        for part in manifest["parts"]:
            if part["role"] == "statement":
                targets[part["tag"]] = dict(region=part["region"], span=part["span"])
        for part in manifest["parts"]:
            raw = text[slice(*part["body"])]
            refs = {key: dict(**entry, retained=entry["tag"] in targets) for key, entry in section["references"].items()}
            tokens, warning = display_tokens(raw, refs)
            parts[part["region"]] = dict(**part, tokens=tokens, warning=warning, exact_text=span_text(source, part["span"]))
        value["published"] = dict(
            **{
                key: manifest[key]
                for key in (
                    "tag", "title", "chapter", "chapter_tag", "section_number", "previous", "next",
                    "commit", "retrieved_at", "limitation",
                )
            },
            parts=parts,
            citation=canonical_url(manifest["tag"]),
            authors="The Stacks Project Authors",
            reference_tags=sorted({r["tag"] for r in section["references"].values() if r["tag"]}),
            license="Upstream GNU Free Documentation License (COPYING retained)",
            acquisition_artifacts=[
                a["id"]
                for a in value["artifacts"]
                if a["id"] == value["acquisition"]["artifact"] or any(r["artifact"] == a["id"] for r in manifest["files"].values())
            ],
            source_file=manifest["source_file"],
            source_revision=source.revision,
            math_macros=retained_math_macros(store, manifest["files"]),
            error=None,
        )
        qualify_view(value["published"], "stacks-project")
        value["source_status"] = "retained upstream import"
    except (OSError, ValueError, KeyError, TypeError) as exc:
        value["published"] = {"error": "Retained Stacks import unavailable: " + str(exc)}
    return value
