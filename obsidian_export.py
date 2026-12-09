"""Build a portable, one-way Obsidian vault from Thesis Workbench state.

This module only returns paths and bytes. It does not write to the filesystem.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import unicodedata
from datetime import date, datetime, timezone
from pathlib import PurePosixPath
from typing import Any, Callable
from urllib.parse import quote, urlsplit, urlunsplit


KINDS = ("question", "paper", "synthesis", "experiment", "chapter", "note", "task")
FOLDERS = {
    "question": "Generated/Questions",
    "paper": "Generated/Papers",
    "synthesis": "Generated/Arguments",
    "experiment": "Generated/Experiments",
    "chapter": "Generated/Chapters",
    "note": "Generated/Notes",
    "task": "Generated/Actions",
}
COLLECTIONS = {
    "paper": "papers",
    "synthesis": "syntheses",
    "experiment": "experiments",
    "chapter": "chapters",
    "note": "notes",
    "task": "tasks",
}
PAPER_EXTRACTION_FIELDS = (
    ("What it studies", "focus"),
    ("Approach or method", "approach"),
    ("Cost, trade-offs or stopping rule", "cost"),
    ("Setting or platform", "platform"),
    ("Validation and scope", "validation"),
    ("Limitations", "limitations"),
    ("Exact locator", "locator"),
    ("Claim recorded in the paper entry", "claim"),
)
EXPERIMENT_FIELDS = (
    "condition",
    "config",
    "parameters",
    "seed",
    "environment",
    "status",
    "version",
    "protocol",
    "result",
    "artifact",
    "notes",
    "date",
    "hours",
    "created",
)


def _rows(state: dict[str, Any], key: str) -> list[dict[str, Any]]:
    value = state.get(key)
    if not isinstance(value, list):
        return []
    return [row for row in value if isinstance(row, dict)]


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _id(record: dict[str, Any]) -> str:
    value = record.get("id")
    return value if isinstance(value, str) else ""


def _display(record: dict[str, Any], fallback: str) -> str:
    return _text(record.get("title")) or fallback


def _json_yaml(value: Any) -> str:
    """JSON flow values are valid YAML 1.2 and quote unsafe text reliably."""
    if isinstance(value, float) and not math.isfinite(value):
        return json.dumps(str(value), ensure_ascii=False)
    if isinstance(value, dict):
        safe = {str(key): item for key, item in value.items()}
        return json.dumps(safe, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if isinstance(value, (list, tuple)):
        return json.dumps(list(value), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if isinstance(value, (str, int, float, bool)) or value is None:
        return json.dumps(value, ensure_ascii=False, allow_nan=False)
    return json.dumps(str(value), ensure_ascii=False)


def _frontmatter(kind: str, record: dict[str, Any], title: str) -> str:
    record_id = record.get("id")
    aliases = [title]
    if isinstance(record_id, str) and record_id and record_id != title:
        aliases.append(record_id)
    properties: dict[str, Any] = {
        "type": kind,
        "recordId": record_id if record_id is not None else "",
        "title": title,
        "aliases": aliases,
    }
    fields = ["status", "verification", "kind", "rq", "chapterId", "paperId", "updated", "due"]
    if kind == "paper":
        fields += ["authors", "year", "venue", "citationKey", "topic", "doi", "url"]
    if kind == "experiment":
        fields += ["environment", "condition", "config", "seed", "version", "date"]
    for key in fields:
        if key in record:
            properties[key] = record[key]
    # Obsidian's property editor does not support nested properties. Full
    # records, including unknown and OPEN fields, live in desk-records.json.
    lines = ["---"]
    for key, value in properties.items():
        lines.append(f"{key}: {_json_yaml(value)}")
    lines.append("---")
    return "\n".join(lines)


def _slug(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    ascii_text = normalized.encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")
    return (slug[:32].rstrip("-") or "record")


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8", "surrogatepass")).hexdigest()


def _safe_component(record_id: str, duplicate: int = 1) -> str:
    # The fixed prefix avoids Windows device names; an ID digest disambiguates
    # case-folded, Unicode-normalized, and otherwise similar IDs.
    result = f"id-{_slug(record_id)}-{_digest(record_id)[:16]}"
    if duplicate > 1:
        result += f"-dup{duplicate}"
    return result + ".md"


def _attachment_suffix(name: str) -> str:
    suffix = PurePosixPath(name.replace("\\", "/")).suffix.lower()
    return suffix if re.fullmatch(r"\.[a-z0-9]{1,10}", suffix) else ".bin"


def _wiki_alias(value: Any) -> str:
    text = str(value if value is not None else "")
    text = re.sub(r"[\r\n]+", " ", text)
    return text.replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]").replace("|", "\\|")


def _wiki(path: str, alias: Any) -> str:
    destination = path[:-3] if path.endswith(".md") else path
    return f"[[{destination}|{_wiki_alias(alias)}]]"


def _markdown_text(value: Any) -> str:
    if value is None or value == "":
        return "Not recorded."
    if isinstance(value, str):
        return value
    return "```json\n" + json.dumps(value, ensure_ascii=False, indent=2, default=str) + "\n```"


def _section(label: str, value: Any) -> str:
    return f"### {label}\n\n{_markdown_text(value)}\n\n"


def _field_table(rows: list[tuple[str, Any]]) -> str:
    lines = ["| Field | Recorded value |", "| --- | --- |"]
    for name, value in rows:
        rendered = _text(value) if isinstance(value, str) else json.dumps(
            value, ensure_ascii=False, separators=(",", ":"), default=str
        ) if value is not None else ""
        rendered = rendered.replace("\\", "\\\\").replace("|", "\\|").replace("\r", " ").replace("\n", "<br>")
        lines.append(f"| {name} | {rendered or 'Not recorded.'} |")
    return "\n".join(lines) + "\n\n"


def _safe_http_url(value: Any) -> str:
    candidate = _text(value)
    if not candidate or any(char in candidate for char in "\r\n<>"):
        return ""
    try:
        parsed = urlsplit(candidate)
    except ValueError:
        return ""
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        return ""
    return urlunsplit(
        (
            parsed.scheme.lower(),
            parsed.netloc,
            quote(parsed.path, safe="/%:@!$&'()*+,;=-._~"),
            quote(parsed.query, safe="/?%:@!$&'()*+,;=-._~"),
            quote(parsed.fragment, safe="/?%:@!$&'()*+,;=-._~"),
        )
    )


def _doi_url(value: Any) -> str:
    doi = _text(value)
    doi = re.sub(r"^https?://(?:dx\.)?doi\.org/", "", doi, flags=re.IGNORECASE)
    if re.fullmatch(r"10\.\d{4,9}/\S+", doi, flags=re.IGNORECASE):
        return "https://doi.org/" + quote(doi, safe="/().;:_-")
    return ""


def _generated_at(value: Any) -> str:
    if value is None:
        return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc).isoformat(timespec="seconds").replace(
            "+00:00", "Z"
        )
    return str(value)


def _newlines(value: Any) -> str:
    return str(value if value is not None else "").replace("\r\n", "\n").replace("\r", "\n")


def _markdown_link(url: str, label: str) -> str:
    safe_label = label.replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]")
    return f"[{safe_label}](<{url}>)"


def build_vault(
    state: dict[str, Any],
    *,
    include_tasks: bool = True,
    include_attachments: bool = False,
    attachment_reader: Callable[[str], tuple[bytes, dict[str, Any]]] | None = None,
    exported_at: Any = None,
    preview_only: bool = False,
) -> dict[str, Any]:
    """Return ``{"files": {path: bytes}, "manifest": {...}}`` for a vault.

    All paths are vault-relative POSIX paths. ``preview_only`` never invokes
    ``attachment_reader``; attachment sizes then come only from state metadata.
    """
    if not isinstance(state, dict):
        raise TypeError("state must be a dictionary")

    warnings: list[str] = []
    warning_set: set[str] = set()

    def warn(message: str) -> None:
        if message not in warning_set:
            warning_set.add(message)
            warnings.append(message)

    project = state.get("project") if isinstance(state.get("project"), dict) else {}
    questions = [q for q in project.get("rq", []) if isinstance(q, dict)] if isinstance(project.get("rq"), list) else []
    collections: dict[str, list[dict[str, Any]]] = {
        "paper": _rows(state, "papers"),
        "synthesis": _rows(state, "syntheses"),
        "experiment": _rows(state, "experiments"),
        "chapter": _rows(state, "chapters"),
        "note": _rows(state, "notes"),
        "task": _rows(state, "tasks") if include_tasks else [],
    }
    all_records: dict[str, list[dict[str, Any]]] = {"question": questions, **collections}
    paths: dict[tuple[str, int], str] = {}
    by_id: dict[str, dict[str, dict[str, Any]]] = {kind: {} for kind in KINDS}
    id_to_path: dict[str, dict[str, str]] = {kind: {} for kind in KINDS}
    duplicate_counts: dict[tuple[str, str], int] = {}
    used_components: dict[str, set[str]] = {kind: set() for kind in KINDS}

    for kind in KINDS:
        for index, record in enumerate(all_records[kind]):
            record_id = _id(record)
            if not record_id:
                warn(f"{kind.title()} record at index {index} has no string ID; an export-only fallback name was assigned.")
                record_id = "missing-id-" + _digest(json.dumps(record, sort_keys=True, ensure_ascii=False, default=str))
            count_key = (kind, record_id)
            duplicate_counts[count_key] = duplicate_counts.get(count_key, 0) + 1
            duplicate_number = duplicate_counts[count_key]
            if duplicate_number > 1:
                warn(f"Duplicate {kind} ID {record_id!r}; links resolve to the first record.")
            component = _safe_component(record_id, duplicate_number)
            # The digest makes accidental collisions extraordinarily unlikely;
            # this final check also handles duplicate IDs and pathological input.
            folded = component.casefold()
            while folded in used_components[kind]:
                duplicate_number += 1
                component = _safe_component(record_id, duplicate_number)
                folded = component.casefold()
            used_components[kind].add(folded)
            path = f"{FOLDERS[kind]}/{component}"
            paths[(kind, index)] = path
            if record_id not in by_id[kind]:
                by_id[kind][record_id] = record
                id_to_path[kind][record_id] = path

    def get_record(kind: str, record_id: Any) -> dict[str, Any] | None:
        return by_id.get(kind, {}).get(record_id) if isinstance(record_id, str) else None

    def link(kind: str, record_id: Any, label: Any = None, *, warn_missing: bool = True) -> str:
        if not isinstance(record_id, str) or not record_id:
            return "Not linked."
        path = id_to_path.get(kind, {}).get(record_id)
        if path is None:
            if warn_missing:
                warn(f"Dangling {kind} reference: {record_id}.")
            return f"**Missing {kind}: {_wiki_alias(record_id)}**"
        record = get_record(kind, record_id) or {}
        title = label if label is not None else _display(record, record_id)
        return _wiki(path, title)

    files: dict[str, bytes] = {}
    attachment_status: dict[str, dict[str, Any]] = {}
    attachment_paths: list[dict[str, Any]] = []
    attachment_refs: dict[str, dict[str, Any]] = {}
    for paper in collections["paper"]:
        attachment = paper.get("attachment")
        if not attachment:
            continue
        if isinstance(attachment, str):
            attachment_id, info = attachment, {}
        elif isinstance(attachment, dict):
            attachment_id = attachment.get("id") if isinstance(attachment.get("id"), str) else ""
            info = attachment
        else:
            warn(f"Paper {_id(paper)!r} has an attachment reference with an invalid shape.")
            continue
        if not attachment_id:
            warn(f"Paper {_id(paper)!r} has an attachment reference without an ID.")
            continue
        attachment_refs.setdefault(attachment_id, info)

    attachment_bytes_estimated = 0
    for attachment_id, info in attachment_refs.items():
        raw_size = info.get("size")
        estimated_size = raw_size if isinstance(raw_size, int) and raw_size >= 0 else None
        if estimated_size is not None:
            attachment_bytes_estimated += estimated_size
        original_name = _text(info.get("name")) or f"attachment-{attachment_id}"
        attachment_stem = _safe_component(attachment_id)[:-3]
        attachment_path = f"Generated/Attachments/{attachment_stem}{_attachment_suffix(original_name)}"
        status = "not checked" if preview_only else "omitted"
        actual_size = estimated_size or 0
        if preview_only:
            if include_attachments:
                status = "estimated"
            else:
                status = "omitted"
        elif include_attachments:
            if attachment_reader is None:
                status = "missing"
                warn(f"Attachment {attachment_id!r} was referenced but no attachment reader was provided.")
            else:
                try:
                    payload, metadata = attachment_reader(attachment_id)
                    if not isinstance(payload, (bytes, bytearray, memoryview)):
                        raise TypeError("attachment reader did not return bytes")
                    if not isinstance(metadata, dict):
                        metadata = {}
                    payload_bytes = bytes(payload)
                    # The ID fixes the stem; only a checked extension comes
                    # from the current attachment metadata.
                    actual_name = _text(metadata.get("name")) or original_name
                    attachment_path = f"Generated/Attachments/{attachment_stem}{_attachment_suffix(actual_name)}"
                    files[attachment_path] = payload_bytes
                    actual_size = len(payload_bytes)
                    status = "included"
                    attachment_status[attachment_id] = {
                        "path": attachment_path,
                        "name": actual_name,
                        "size": actual_size,
                        "status": status,
                    }
                except Exception as exc:  # missing/deleted uploads are expected
                    status = "missing"
                    warn(f"Attachment {attachment_id!r} could not be read ({type(exc).__name__}).")
        if attachment_id not in attachment_status:
            attachment_status[attachment_id] = {
                "path": attachment_path,
                "name": original_name,
                "size": actual_size,
                "estimatedBytes": estimated_size,
                "status": status,
            }
        attachment_paths.append(
            {
                "id": attachment_id,
                "path": attachment_path,
                "name": attachment_status[attachment_id]["name"],
                "estimatedBytes": estimated_size,
                "size": attachment_status[attachment_id]["size"],
                "status": attachment_status[attachment_id]["status"],
            }
        )
        if preview_only and estimated_size is None:
            warn(f"Attachment {attachment_id!r} has no size estimate in state.")
        elif not preview_only and include_attachments and status == "missing":
            # Do not create a wikilink for a file that was not returned.
            pass
        elif not include_attachments:
            warn(f"Attachment {attachment_id!r} is referenced but excluded from this export.")

    if preview_only and include_attachments and attachment_refs:
        warn("Attachment availability was not checked; preview sizes are estimates from state.")

    def attachment_markdown(paper: dict[str, Any]) -> str:
        attachment = paper.get("attachment")
        if isinstance(attachment, dict):
            attachment_id = attachment.get("id")
        elif isinstance(attachment, str):
            attachment_id = attachment
        else:
            return "No upload is attached to this paper.\n\n"
        if not isinstance(attachment_id, str) or not attachment_id:
            return "The paper has an attachment reference without a usable ID.\n\n"
        status = attachment_status.get(attachment_id, {})
        if status.get("status") == "included":
            return f"Included file: {_wiki(status['path'], status['name'])}\n\n"
        if status.get("status") == "missing":
            return f"Upload `{_wiki_alias(attachment_id)}` is referenced but could not be included. No file link was created.\n\n"
        if preview_only and include_attachments:
            return f"Upload `{_wiki_alias(attachment_id)}` is referenced; availability was not checked in preview.\n\n"
        if not include_attachments:
            return f"Upload `{_wiki_alias(attachment_id)}` is referenced and excluded from this export.\n\n"
        return f"Upload `{_wiki_alias(attachment_id)}` is referenced; its availability is unknown.\n\n"

    def refs_section(label: str, refs: list[str]) -> str:
        unique = list(dict.fromkeys(refs))
        if not unique:
            return f"## {label}\n\nNone recorded.\n\n"
        return f"## {label}\n\n" + "\n".join(f"- {item}" for item in unique) + "\n\n"

    def questions_for_id(rq_id: Any) -> str:
        if not isinstance(rq_id, str) or not rq_id:
            return "Not linked."
        if rq_id not in by_id["question"]:
            warn(f"Dangling question reference: {rq_id}.")
            return f"**Missing question: {_wiki_alias(rq_id)}**"
        return link("question", rq_id)

    syntheses = collections["synthesis"]
    papers = collections["paper"]
    runs = collections["experiment"]
    chapters = collections["chapter"]
    notes = collections["note"]
    tasks = collections["task"]
    decisions = _rows(state, "decisions")

    # Relationship indexes power reverse links while retaining the source records.
    syntheses_by_question: dict[str, list[dict[str, Any]]] = {}
    syntheses_by_paper: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = {}
    syntheses_by_chapter: dict[str, list[dict[str, Any]]] = {}
    syntheses_by_run: dict[str, list[dict[str, Any]]] = {}
    for synthesis in syntheses:
        rq_id = synthesis.get("rq")
        if isinstance(rq_id, str) and rq_id:
            syntheses_by_question.setdefault(rq_id, []).append(synthesis)
        chapter_id = synthesis.get("chapterId")
        if isinstance(chapter_id, str) and chapter_id:
            syntheses_by_chapter.setdefault(chapter_id, []).append(synthesis)
        for source in synthesis.get("paperSources", []) if isinstance(synthesis.get("paperSources"), list) else []:
            if isinstance(source, dict) and isinstance(source.get("paperId"), str):
                syntheses_by_paper.setdefault(source["paperId"], []).append((synthesis, source))
        for run_id in synthesis.get("experimentIds", []) if isinstance(synthesis.get("experimentIds"), list) else []:
            if isinstance(run_id, str):
                syntheses_by_run.setdefault(run_id, []).append(synthesis)

    def tasks_for_synthesis(synthesis_id: str) -> list[dict[str, Any]]:
        if not include_tasks:
            return []
        return [task for task in tasks if task.get("synthesisId") == synthesis_id]

    entity_contents: dict[tuple[str, int], str] = {}

    for index, question in enumerate(questions):
        qid = _id(question) or f"missing question {index + 1}"
        title = _display(question, qid)
        body = _frontmatter("question", question, title) + "\n\n"
        body += f"# {title}\n\n"
        body += _section("Research question", question.get("question"))
        related_syntheses = [item for item in syntheses if item.get("rq") == qid]
        linked_papers: list[dict[str, Any]] = [paper for paper in papers if paper.get("rq") == qid]
        linked_paper_ids = {_id(paper) for paper in linked_papers}
        for synthesis in related_syntheses:
            for source in synthesis.get("paperSources", []) if isinstance(synthesis.get("paperSources"), list) else []:
                if isinstance(source, dict):
                    paper = get_record("paper", source.get("paperId"))
                    if paper and _id(paper) not in linked_paper_ids:
                        linked_papers.append(paper)
                        linked_paper_ids.add(_id(paper))
        related_runs = [run for run in runs if run.get("rq") == qid]
        related_run_ids = {_id(run) for run in related_runs}
        for synthesis in related_syntheses:
            for run_id in synthesis.get("experimentIds", []) if isinstance(synthesis.get("experimentIds"), list) else []:
                run = get_record("experiment", run_id)
                if run and _id(run) not in related_run_ids:
                    related_runs.append(run)
                    related_run_ids.add(_id(run))
        related_tasks = [task for task in tasks if task.get("rq") == qid or any(
            task.get("synthesisId") == _id(item) for item in related_syntheses
        )]
        body += refs_section("Arguments", [link("synthesis", _id(item)) for item in related_syntheses])
        body += refs_section("Related papers", [link("paper", _id(item)) for item in linked_papers])
        body += refs_section("Recorded experiment runs", [link("experiment", _id(item)) for item in related_runs])
        body += refs_section("Linked actions", [link("task", _id(item)) for item in related_tasks])
        entity_contents[("question", index)] = body

    for index, paper in enumerate(papers):
        paper_id = _id(paper) or f"missing paper {index + 1}"
        title = _display(paper, paper_id)
        body = _frontmatter("paper", paper, title) + "\n\n"
        body += f"# {title}\n\n"
        body += f"**Bibliographic verification:** {_text(paper.get('verification')) or 'unverified'}  \n"
        body += f"**Reading status:** {_text(paper.get('status')) or 'not recorded'}\n\n"
        body += "## Recorded citation metadata\n\n"
        citation_fields = [("Authors", paper.get("authors")), ("Year", paper.get("year")),
                           ("Venue", paper.get("venue")), ("DOI as recorded", paper.get("doi"))]
        body += _field_table(citation_fields)
        verified = _text(paper.get("verification")).lower() == "verified"
        doi_url = _doi_url(paper.get("doi")) if verified else ""
        publication_url = _safe_http_url(paper.get("url")) if verified else ""
        if doi_url:
            body += f"Original publication: {_markdown_link(doi_url, 'DOI')}\n\n"
        elif publication_url:
            body += f"Original publication: {_markdown_link(publication_url, 'Publication page')}\n\n"
        else:
            body += "No verified original publication link is available in this record.\n\n"
        if not verified:
            candidate_url = _safe_http_url(paper.get("url"))
            if candidate_url:
                body += f"Candidate URL (unverified; not a bibliography citation): {_markdown_link(candidate_url, 'open candidate')}\n\n"
            warn(f"Paper {paper_id!r} is unverified; its candidate metadata is not presented as a verified citation.")
        body += "## Structured reading extraction\n\n"
        body += _field_table([(label, paper.get(key)) for label, key in PAPER_EXTRACTION_FIELDS])
        body += _section("Paper record notes", paper.get("notes"))
        body += _section("Recorded topic", paper.get("topic"))
        body += _section("Citation key", paper.get("citationKey"))
        body += attachment_markdown(paper)
        rq_id = paper.get("rq")
        if rq_id:
            body += f"## Research question\n\n{questions_for_id(rq_id)}\n\n"
        related = syntheses_by_paper.get(paper_id, [])
        if related:
            source_lines = []
            for synthesis, source in related:
                role = _text(source.get("role")) or "Role not recorded"
                locator = _text(source.get("locator")) or "Locator not recorded"
                contribution = _text(source.get("summary")) or "Contribution not recorded"
                source_lines.append(
                    f"- {link('synthesis', _id(synthesis))} — **Role:** {role}; "
                    f"**Exact locator:** {locator}; **Contribution:** {contribution}"
                )
            body += "## Arguments using this paper\n\n" + "\n".join(source_lines) + "\n\n"
        else:
            body += "## Arguments using this paper\n\nNone recorded.\n\n"
        linked_tasks = [task for task in tasks if task.get("paperId") == paper_id]
        body += refs_section("Linked actions", [link("task", _id(task)) for task in linked_tasks])
        entity_contents[("paper", index)] = body

    for index, synthesis in enumerate(syntheses):
        synthesis_id = _id(synthesis) or f"missing synthesis {index + 1}"
        title = _display(synthesis, synthesis_id)
        body = _frontmatter("synthesis", synthesis, title) + "\n\n"
        body += f"# {title}\n\n"
        rq_id = synthesis.get("rq")
        chapter_id = synthesis.get("chapterId")
        body += f"**Stage:** {_text(synthesis.get('status')) or 'draft'}  \n"
        body += f"**Research question:** {questions_for_id(rq_id)}  \n"
        body += f"**Chapter:** {link('chapter', chapter_id) if chapter_id else 'Not linked.'}  \n"
        body += f"**Updated:** {_text(synthesis.get('updated')) or 'Not recorded.'}\n\n"
        for label, key in (
            ("Claim in the author's words", "claim"),
            ("Comparison across sources", "comparison"),
            ("Implication for the thesis", "implication"),
            ("Limitations and counterevidence", "limitations"),
        ):
            body += _section(label, synthesis.get(key))
        body += "## Original publications and exact evidence\n\n"
        source_rows = synthesis.get("paperSources", [])
        if not isinstance(source_rows, list) or not source_rows:
            body += "No publication source is linked.\n\n"
        else:
            for source_index, source in enumerate(source_rows, start=1):
                if not isinstance(source, dict):
                    warn(f"Synthesis {synthesis_id!r} has a malformed paper source at position {source_index}.")
                    body += f"### Source {source_index}\n\nMalformed source record retained: `{_wiki_alias(source)}`.\n\n"
                    continue
                paper_id = source.get("paperId")
                paper = get_record("paper", paper_id)
                body += f"### Source {source_index}: {link('paper', paper_id, _display(paper, str(paper_id)) if paper else None)}\n\n"
                if paper:
                    verified = paper.get("verification") == "verified"
                    original = (_doi_url(paper.get("doi")) or _safe_http_url(paper.get("url"))) if verified else ""
                    if original:
                        body += (
                            f"Original publication: {_text(paper.get('authors'))} "
                            f"({_text(paper.get('year'))}). {_display(paper, str(paper_id))}. "
                            f"{_text(paper.get('venue'))}. "
                            f"{_markdown_link(original, 'Original publication link')}\n\n"
                        )
                    else:
                        body += "Original publication metadata needs verification; the linked paper page is a working record.\n\n"
                body += f"**Role:** {_text(source.get('role')) or 'Not recorded'}  \n"
                body += f"**Exact locator:** {_text(source.get('locator')) or 'Not recorded'}  \n"
                body += f"**Contribution:** {_text(source.get('summary')) or 'Not recorded'}\n\n"
                if source.get("role") not in ("supports", "challenges", "context"):
                    warn(f"Synthesis {synthesis_id!r} has an unrecognized paper role: {source.get('role')!r}.")
        experiment_ids = synthesis.get("experimentIds", [])
        body += "## Own experimental records\n\n"
        if not isinstance(experiment_ids, list) or not experiment_ids:
            body += "No experiment is linked.\n\n"
        else:
            for run_id in experiment_ids:
                run = get_record("experiment", run_id)
                body += f"- {link('experiment', run_id, _display(run, str(run_id)) if run else None)}\n"
        body += "\n"
        body += _section("Next action", synthesis.get("nextAction"))
        linked_tasks = tasks_for_synthesis(synthesis_id)
        body += refs_section("Linked actions", [link("task", _id(task)) for task in linked_tasks])
        entity_contents[("synthesis", index)] = body

    for index, run in enumerate(runs):
        run_id = _id(run) or f"missing experiment {index + 1}"
        title = _display(run, run_id)
        body = _frontmatter("experiment", run, title) + "\n\n"
        body += f"# {title}\n\n"
        body += "**Record type:** Author's own experiment/run record. This is not a publication or bibliography entry.\n\n"
        body += _field_table([(key, run.get(key)) for key in EXPERIMENT_FIELDS])
        known = set(EXPERIMENT_FIELDS) | {"id", "title", "rq", "synthesisId"}
        other_fields = [(key, value) for key, value in run.items() if key not in known]
        if other_fields:
            body += "## Additional recorded configuration and outcomes\n\n"
            body += _field_table(other_fields)
        rq_id = run.get("rq")
        if rq_id:
            body += f"## Research question\n\n{questions_for_id(rq_id)}\n\n"
        linked_syntheses = syntheses_by_run.get(run_id, [])
        body += refs_section("Arguments using this run", [link("synthesis", _id(item)) for item in linked_syntheses])
        entity_contents[("experiment", index)] = body

    for index, chapter in enumerate(chapters):
        chapter_id = _id(chapter) or f"missing chapter {index + 1}"
        title = _display(chapter, chapter_id)
        body = _frontmatter("chapter", chapter, title) + "\n\n"
        body += f"# {title}\n\n"
        body += f"**Status:** {_text(chapter.get('status')) or 'Not recorded'}\n\n"
        body += _section("Chapter argument or intended role", chapter.get("target"))
        body += _section("Chapter notes", chapter.get("notes"))
        body += refs_section(
            "Arguments assigned to this chapter",
            [link("synthesis", _id(item)) for item in syntheses_by_chapter.get(chapter_id, [])],
        )
        linked_notes = [note for note in notes if note.get("chapterId") == chapter_id]
        body += refs_section("Own notes for this chapter", [link("note", _id(item)) for item in linked_notes])
        entity_contents[("chapter", index)] = body

    for index, note in enumerate(notes):
        note_id = _id(note) or f"missing note {index + 1}"
        title = _display(note, note_id)
        body = _frontmatter("note", note, title) + "\n\n"
        body += f"# {title}\n\n"
        body += f"**Kind:** {_text(note.get('kind')) or 'Not recorded'}  \n"
        body += f"**Tags:** {_text(note.get('tags')) or 'Not recorded'}  \n"
        body += f"**Updated:** {_text(note.get('updated')) or 'Not recorded'}\n\n"
        rq_id = note.get("rq")
        if rq_id:
            body += f"**Research question:** {questions_for_id(rq_id)}\n\n"
        paper_id = note.get("paperId")
        if paper_id:
            body += f"**Paper:** {link('paper', paper_id)}\n\n"
            paper = get_record("paper", paper_id)
            if paper and paper.get("verification") == "verified":
                original = _doi_url(paper.get("doi")) or _safe_http_url(paper.get("url"))
                if original:
                    body += f"Original publication: {_markdown_link(original, _display(paper, paper_id))}\n\n"
        chapter_id = note.get("chapterId")
        if chapter_id:
            body += f"**Chapter:** {link('chapter', chapter_id)}\n\n"
        body += "## Note\n\n" + (_newlines(note.get("body")) or "No note text recorded.") + "\n\n"
        entity_contents[("note", index)] = body

    for index, task in enumerate(tasks):
        task_id = _id(task) or f"missing task {index + 1}"
        title = _display(task, task_id)
        body = _frontmatter("task", task, title) + "\n\n"
        body += f"# {title}\n\n"
        body += "**Record type:** Planned or recorded action. Task status and dates are preserved as stored.\n\n"
        task_fields = [(key, value) for key, value in task.items() if key not in ("id", "title")]
        body += _field_table(task_fields)
        rq_id = task.get("rq")
        if rq_id:
            body += f"## Research question\n\n{questions_for_id(rq_id)}\n\n"
        paper_id = task.get("paperId")
        if paper_id:
            body += f"## Paper\n\n{link('paper', paper_id)}\n\n"
        synthesis_id = task.get("synthesisId")
        if synthesis_id:
            body += f"## Synthesis\n\n{link('synthesis', synthesis_id)}\n\n"
        dependencies = task.get("dependencies", [])
        if isinstance(dependencies, list) and dependencies:
            body += "## Task dependencies\n\n"
            body += "\n".join(f"- {link('task', dependency)}" for dependency in dependencies) + "\n\n"
        entity_contents[("task", index)] = body

    for key, content in entity_contents.items():
        files[paths[key]] = content.encode("utf-8")

    open_decisions = [decision for decision in decisions if _text(decision.get("status")).lower() in ("open", "tbd")]
    start = [
        "# Start here",
        "",
        f"**Project:** {_text(project.get('title')) or 'Thesis Workbench'}",
        "",
        "This folder is a one-way Markdown export from Thesis Workbench. Its generated pages retain the workbench record IDs and link to one another.",
        "",
        "## Open this vault",
        "",
        "1. Extract the export folder.",
        "2. Open the extracted folder itself as an Obsidian vault the first time.",
        "3. Keep your own writing and notes in `Personal/`.",
        "4. For a later export, remove or rename the old `Generated/` folder, then copy in the newly exported `Generated/` folder. Keep `Personal/` and `.obsidian/`.",
        "",
        "Edits in `Generated/` do not write back to Thesis Workbench. This export is one-way. The export contains no `.obsidian` configuration and never overwrites `Personal/`.",
        "",
        "## Refresh",
        "",
        "Generate a new export from the current Thesis Workbench state and extract it. Remove or rename the old `Generated/` folder, then copy in the new one so obsolete generated pages are removed. Keep the top-level `README.md`, `Personal/` notes and `.obsidian/` settings.",
        "",
        "## Project dates and planning status",
        "",
        "These values are exported as recorded planning context. Proposed, draft, planned, and OPEN values remain unapproved until changed in the workbench.",
        "",
    ]
    date_fields = (
        ("Literature review start", "reviewStart"),
        ("Thesis start", "thesisStart"),
        ("Proposed defence", "defence"),
        ("Protected break start", "breakStart"),
        ("Protected break end", "breakEnd"),
        ("Calendar status", "calendarStatus"),
        ("Capacity status", "capacityStatus"),
        ("Plan origin", "planOrigin"),
    )
    start += ["| Project field | Recorded value |", "| --- | --- |"]
    for label, key in date_fields:
        value = project.get(key)
        if value not in (None, ""):
            start.append(f"| {label} | {_text(value) or _wiki_alias(value)} |")
    start.append("")
    start += ["## Open decisions", ""]
    if open_decisions:
        for decision in open_decisions:
            start += [
                f"### {_display(decision, _id(decision) or 'Open decision')}",
                "",
                f"**Status:** {_text(decision.get('status')) or 'OPEN'}  ",
                f"**Due:** {_text(decision.get('due')) or 'Not recorded'}",
                "",
                _text(decision.get("notes")) or "No decision notes recorded.",
                "",
            ]
            if decision.get("outcome"):
                start += ["**Recorded outcome:**", "", _markdown_text(decision["outcome"]), ""]
            if decision.get("evidence"):
                start += ["**Recorded context/evidence field (not a bibliography entry):**", "", _markdown_text(decision["evidence"]), ""]
    else:
        start += ["No open decisions are recorded.\n"]
    start += [
        "## Research questions",
        "",
        *[f"- {link('question', _id(question), _id(question) + ': ' + _display(question, _id(question)))}" for question in questions],
        "",
        "## Thesis chapters",
        "",
        *[f"- {link('chapter', _id(chapter))}" for chapter in chapters],
        "",
        "## Academic-source boundary",
        "",
        "Only papers marked verified are presented with original DOI or publication links as citations. Unverified records remain candidate metadata. Local notes, proposals, plans, experiment records, and this export are working material, not bibliography entries. Experiment pages record the author's own work.",
        "",
        "## Generated folders",
        "",
        "- `Generated/Questions/` — research questions and reverse links.",
        "- `Generated/Papers/` — citation status and structured reading extraction.",
        "- `Generated/Arguments/` — source roles, exact locators, contributions, comparisons, and limitations.",
        "- `Generated/Experiments/` — the complete recorded configuration and outcome fields.",
        "- `Generated/Chapters/` — chapter arguments and linked syntheses.",
        "- `Generated/Notes/` — personal working notes already recorded in the desk.",
        "- `Generated/Actions/` — optional exported tasks.",
        "- `Generated/Attachments/` — optional uploaded files.",
        "",
    ]
    files["Generated/Start here.md"] = ("\n".join(start)).encode("utf-8")
    readme = """# Thesis Workbench Obsidian export

Extract this folder and open the extracted folder as an Obsidian vault initially. Generated pages are a one-way export from Thesis Workbench; edits here do not write back to the desk.

Keep your own writing in `Personal/`. On later exports, remove or rename the old `Generated/` folder, then copy in the new one. Preserve `Personal/` and `.obsidian/` settings. No configuration is included in the export. See [Generated/Start here](Generated/Start%20here.md) for refresh steps and project boundaries.
"""
    files["README.md"] = readme.encode("utf-8")
    files["Generated/desk-records.json"] = (
        json.dumps({"project": project, "records": all_records}, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")

    counts = {kind: len(all_records[kind]) for kind in KINDS}
    entity_entries = []
    for kind in KINDS:
        for index, record in enumerate(all_records[kind]):
            entity_entries.append(
                {
                    "path": paths[(kind, index)],
                    "kind": kind,
                    "title": _display(record, _id(record) or f"Untitled {kind}"),
                    "id": record.get("id", ""),
                }
            )
    selected_sample = next(
        (index for index in range(len(syntheses))),
        None,
    )
    if selected_sample is not None:
        sample_path = paths[("synthesis", selected_sample)]
    elif questions:
        sample_path = paths[("question", 0)]
    else:
        sample_path = "Generated/Start here.md"
    sample_content = files[sample_path].decode("utf-8")

    exported_attachment_count = sum(item["status"] == "included" for item in attachment_paths)
    exported_attachment_bytes = sum(item["size"] for item in attachment_paths if item["status"] == "included")
    if preview_only and include_attachments:
        projected_attachment_count = len(attachment_paths)
        projected_attachment_bytes = attachment_bytes_estimated
    else:
        projected_attachment_count = exported_attachment_count
        projected_attachment_bytes = exported_attachment_bytes

    generated_at = _generated_at(exported_at)
    manifest = {
        "generatedAt": generated_at,
        "previewOnly": bool(preview_only),
        "counts": counts,
        "noteCount": sum(counts.values()),
        "fileCount": len(files) + 1 + (projected_attachment_count if preview_only else 0),
        "attachmentCount": projected_attachment_count,
        "attachmentBytes": projected_attachment_bytes,
        "attachmentBytesEstimated": attachment_bytes_estimated,
        "attachmentPaths": attachment_paths,
        "warnings": warnings,
        "entries": entity_entries,
        "sample": {"path": sample_path, "content": sample_content},
    }
    files["Generated/export-manifest.json"] = (
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode("utf-8")
    return {"files": files, "manifest": manifest}
