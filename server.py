#!/usr/bin/env python3
"""Local HTTP API and persistence for Thesis Workbench."""

from __future__ import annotations

import argparse
import datetime as _datetime
import http.server
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import tempfile
import threading
import urllib.parse
import uuid
import zipfile
from obsidian_export import build_vault
from template_builder import build_state, default_state
from search_service import SearchError, SearchService


HOST = "127.0.0.1"
DEFAULT_PORT = 8768
PROJECT_DIR = Path(__file__).resolve().parent
DEFAULT_DATA_DIR = PROJECT_DIR / "data"
DEFAULT_SEED_PATH = None  # a new workspace starts from template_builder.default_state()
SCHEMA_VERSION = 1
VERSION = "1.0"

MAX_STATE_BYTES = 8 * 1024 * 1024
MAX_ATTACHMENT_BYTES = 32 * 1024 * 1024
MAX_ATTACHMENTS_BYTES = 512 * 1024 * 1024
MAX_RESTORE_BYTES = 524 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 1002
MAX_ATTACHMENT_COUNT = 1000
MAX_FILENAME_BYTES = 255
BACKUP_COUNT = 10
RESTORE_BACKUP_COUNT = 5

STATE_COLLECTIONS = (
    "phases",
    "milestones",
    "tasks",
    "papers",
    "notes",
    "experiments",
    "reviews",
    "sessions",
    "searches",
    "decisions",
    "chapters",
)
ATTACHMENT_ID_RE = re.compile(r"^[0-9a-f]{32}$")
BAD_PERCENT_RE = re.compile(r"%(?![0-9a-fA-F]{2})")
SAFE_INLINE_TYPES = {
    "application/pdf",
    "image/avif",
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
    "text/plain",
}
SAFE_TEXT_EXTENSIONS = {
    ".bib",
    ".csv",
    ".json",
    ".log",
    ".md",
    ".markdown",
    ".rst",
    ".tex",
    ".tsv",
    ".txt",
    ".yaml",
    ".yml",
}


class APIError(Exception):
    """An expected API error with an HTTP status."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class StorageError(Exception):
    """Saved local data could not be read or safely updated."""


def _reject_json_constant(value: str):
    raise ValueError(f"invalid JSON constant: {value}")


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _decode_json(raw: bytes):
    return json.loads(
        raw.decode("utf-8"),
        object_pairs_hook=_unique_object,
        parse_constant=_reject_json_constant,
    )


def _json_bytes(value) -> bytes:
    return (
        json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    ).encode("utf-8")


def validate_state(state) -> dict:
    """Validate the public schema without discarding user-defined fields."""
    if not isinstance(state, dict):
        raise ValueError("state must be an object")
    schema_version = state.get("schemaVersion")
    if isinstance(schema_version, bool) or schema_version != SCHEMA_VERSION:
        raise ValueError(f"schemaVersion must be {SCHEMA_VERSION}")
    if not isinstance(state.get("project"), dict):
        raise ValueError("project must be an object")
    project = state["project"]
    if not isinstance(project.get("title"), str) or not project["title"].strip():
        raise ValueError("project title must be non-empty text")
    if not isinstance(project.get("rq"), list):
        raise ValueError("project research questions must be an array")
    for question in project["rq"]:
        if not isinstance(question, dict) or not isinstance(question.get("id"), str) or not isinstance(question.get("title"), str):
            raise ValueError("research questions require id and title strings")
    for key in ("reviewStart", "thesisStart", "defence", "breakStart", "breakEnd"):
        value = project.get(key)
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError(f"project {key} must use YYYY-MM-DD")
        _datetime.date.fromisoformat(value)
    for key in ("weeklyHours", "wipLimit", "focusMinutes"):
        value = project.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
            raise ValueError(f"project {key} must be a positive number")
    for collection in STATE_COLLECTIONS:
        rows = state.get(collection)
        if not isinstance(rows, list):
            raise ValueError(f"{collection} must be an array")
        seen_ids = set()
        for index, row in enumerate(rows):
            if not isinstance(row, dict):
                raise ValueError(f"{collection}[{index}] must be an object")
            item_id = row.get("id")
            if not isinstance(item_id, str) or not item_id.strip():
                raise ValueError(f"{collection}[{index}].id must be a string")
            if item_id in seen_ids:
                raise ValueError(f"{collection} contains duplicate id {item_id!r}")
            seen_ids.add(item_id)
    _validate_syntheses(state)
    _validate_proposal(state)
    _validate_id_fields(state)
    _validate_date_fields(state)
    return state


def _validate_proposal(state):
    """Validate the working-proposal sections when the optional collection is present."""
    if "proposalSections" not in state:
        return
    sections = state["proposalSections"]
    if not isinstance(sections, list):
        raise ValueError("proposalSections must be an array")
    seen_ids = set()
    for index, section in enumerate(sections):
        prefix = f"proposalSections[{index}]"
        if not isinstance(section, dict):
            raise ValueError(f"{prefix} must be an object")
        section_id = section.get("id")
        if not isinstance(section_id, str) or not section_id.strip():
            raise ValueError(f"{prefix}.id must be a string")
        if section_id in seen_ids:
            raise ValueError(f"proposalSections contains duplicate id {section_id!r}")
        seen_ids.add(section_id)
        for key in ("title", "body"):
            if not isinstance(section.get(key), str):
                raise ValueError(f"{prefix}.{key} must be text")
        if not section["title"].strip():
            raise ValueError(f"{prefix}.title must not be empty")
        if section.get("mark") not in (None, "original", "revised", "new"):
            raise ValueError(f"{prefix}.mark is invalid")


def _validate_syntheses(state):
    """Validate synthesis records when the optional collection is present."""
    if "syntheses" not in state:
        return
    syntheses = state["syntheses"]
    if not isinstance(syntheses, list):
        raise ValueError("syntheses must be an array")

    text_fields = (
        "title",
        "rq",
        "chapterId",
        "claim",
        "comparison",
        "implication",
        "limitations",
        "nextAction",
        "updated",
    )
    valid_statuses = {"draft", "ready", "used"}
    seen_ids = set()
    for index, synthesis in enumerate(syntheses):
        prefix = f"syntheses[{index}]"
        if not isinstance(synthesis, dict):
            raise ValueError(f"{prefix} must be an object")

        synthesis_id = synthesis.get("id")
        if not isinstance(synthesis_id, str) or not synthesis_id.strip():
            raise ValueError(f"{prefix}.id must be a non-empty string")
        if synthesis_id in seen_ids:
            raise ValueError(f"syntheses contains duplicate id {synthesis_id!r}")
        seen_ids.add(synthesis_id)

        status = synthesis.get("status")
        if not isinstance(status, str) or status not in valid_statuses:
            raise ValueError(f"{prefix}.status must be draft, ready, or used")
        for field in text_fields:
            if field in synthesis and not isinstance(synthesis[field], str):
                raise ValueError(f"{prefix}.{field} must be a string")

        if "paperSources" in synthesis:
            paper_sources = synthesis["paperSources"]
            if not isinstance(paper_sources, list):
                raise ValueError(f"{prefix}.paperSources must be an array")
            for source_index, source in enumerate(paper_sources):
                source_prefix = f"{prefix}.paperSources[{source_index}]"
                if not isinstance(source, dict):
                    raise ValueError(f"{source_prefix} must be an object")
                paper_id = source.get("paperId")
                if not isinstance(paper_id, str) or not paper_id.strip():
                    raise ValueError(f"{source_prefix}.paperId must be a non-empty string")
                if "role" in source:
                    role = source["role"]
                    if not isinstance(role, str) or role not in {
                        "supports",
                        "challenges",
                        "context",
                    }:
                        raise ValueError(
                            f"{source_prefix}.role must be supports, challenges, or context"
                        )
                for field in ("locator", "summary"):
                    if field in source and not isinstance(source[field], str):
                        raise ValueError(f"{source_prefix}.{field} must be a string")

        if "experimentIds" in synthesis:
            experiment_ids = synthesis["experimentIds"]
            if not isinstance(experiment_ids, list):
                raise ValueError(f"{prefix}.experimentIds must be an array")
            seen_experiment_ids = set()
            for experiment_id in experiment_ids:
                if not isinstance(experiment_id, str) or not experiment_id.strip():
                    raise ValueError(
                        f"{prefix}.experimentIds must contain non-empty strings"
                    )
                if experiment_id in seen_experiment_ids:
                    raise ValueError(
                        f"{prefix}.experimentIds contains duplicate id {experiment_id!r}"
                    )
                seen_experiment_ids.add(experiment_id)


def _validate_id_fields(value):
    if isinstance(value, dict):
        for key, child in value.items():
            if key == "id" and (not isinstance(child, str) or not child.strip()):
                raise ValueError("id fields must be non-empty strings")
            _validate_id_fields(child)
    elif isinstance(value, list):
        for child in value:
            _validate_id_fields(child)


def _validate_date_fields(value):
    if isinstance(value, dict):
        for key, child in value.items():
            key_text = str(key)
            if re.search(r"(date|deadline|due)$", key_text, flags=re.IGNORECASE):
                if child is None or child == "":
                    continue
                if not isinstance(child, str):
                    raise ValueError(f"{key_text} must use YYYY-MM-DD")
                try:
                    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", child):
                        raise ValueError
                    _datetime.date.fromisoformat(child)
                except ValueError as error:
                    raise ValueError(f"{key_text} must use YYYY-MM-DD") from error
            _validate_date_fields(child)
    elif isinstance(value, list):
        for child in value:
            _validate_date_fields(child)


def _safe_filename(name) -> str:
    if not isinstance(name, str):
        raise ValueError("attachment name must be text")
    name = name.replace("\\", "/").split("/")[-1]
    name = "".join(ch for ch in name if ord(ch) >= 32 and ord(ch) != 127)
    name = name.strip()
    if name in ("", ".", ".."):
        raise ValueError("attachment name is empty or unsafe")
    encoded = name.encode("utf-8")
    if len(encoded) > MAX_FILENAME_BYTES:
        raise ValueError("attachment name is too long")
    return name


def _content_type(name: str) -> str:
    if Path(name).suffix.lower() in SAFE_TEXT_EXTENSIONS:
        return "text/plain"
    guessed, _encoding = mimetypes.guess_type(name, strict=False)
    if guessed == "text/plain":
        return "text/plain"
    if guessed in SAFE_INLINE_TYPES:
        return guessed
    return "application/octet-stream"


def _metadata_content_type(value, name: str) -> str:
    """Derive serving type from the filename, never from untrusted metadata."""
    del value
    return _content_type(name)


def _is_regular_file(path: Path) -> bool:
    try:
        return path.is_file() and not path.is_symlink()
    except OSError:
        return False


class WorkbenchStore:
    """Thread-safe disk store. All paths are rooted in the chosen data folder."""

    def __init__(self, data_dir, seed_path=None):
        self.data_dir = Path(data_dir).resolve()
        self.seed_path = Path(seed_path).resolve() if seed_path else None
        self.state_path = self.data_dir / "state.json"
        self.attachments_dir = self.data_dir / "attachments"
        self.attachment_metadata_path = self.data_dir / "attachments.json"
        self.backups_dir = self.data_dir / "backups"
        self.lock = threading.RLock()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.attachments_dir.mkdir(parents=True, exist_ok=True)
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        for directory in (self.attachments_dir, self.backups_dir):
            if directory.is_symlink() or not directory.is_dir():
                raise StorageError(f"storage directory is unsafe: {directory.name}")

    def current(self):
        with self.lock:
            if self.state_path.exists():
                envelope = self._read_envelope(self.state_path)
            elif self.seed_path is None:
                envelope = {"state": default_state(), "revision": 0}
            else:
                if not _is_regular_file(self.seed_path):
                    raise StorageError(f"seed file is not available: {self.seed_path}")
                try:
                    seed_raw = self.seed_path.read_bytes()
                    if len(seed_raw) > MAX_STATE_BYTES:
                        raise ValueError("seed file exceeds the size limit")
                    seed = _decode_json(seed_raw)
                    validate_state(seed)
                except (OSError, UnicodeError, json.JSONDecodeError, ValueError, RecursionError) as error:
                    raise StorageError(f"seed file is invalid: {error}") from error
                envelope = {"state": seed, "revision": 0}
            return {"state": envelope["state"], "revision": envelope["revision"]}

    def setup(self, config):
        """First-run setup: build the starter plan from the person's answers. Only while the workspace is new."""
        try:
            state = build_state(config)
        except ValueError as error:
            raise APIError(400, str(error)) from error
        with self.lock:
            current = self.current()
            if current["state"].get("project", {}).get("setupComplete") is not False:
                raise APIError(409, "this workspace is already set up")
            return self.save(state, current["revision"])

    def save(self, state, expected_revision: int):
        validate_state(state)
        raw_state = _json_bytes(state)
        if len(raw_state) > MAX_STATE_BYTES:
            raise APIError(413, "state is too large")
        with self.lock:
            current = self.current()
            if expected_revision != current["revision"]:
                raise APIError(409, "revision conflict")
            self._write_state_snapshot(current)
            updated = {"state": state, "revision": current["revision"] + 1}
            self._atomic_write(self.state_path, _json_bytes(updated))
            return updated

    def add_attachment(self, name: str, content: bytes):
        if len(content) > MAX_ATTACHMENT_BYTES:
            raise APIError(413, "attachment exceeds the per-file size limit")
        name = _safe_filename(name)
        with self.lock:
            metadata = self._read_attachment_metadata()
            if len(metadata) >= MAX_ATTACHMENT_COUNT:
                raise APIError(413, "attachment count limit reached")
            total = sum(int(item["size"]) for item in metadata.values())
            if total + len(content) > MAX_ATTACHMENTS_BYTES:
                raise APIError(413, "attachment storage limit reached")

            attachment_id = uuid.uuid4().hex
            path = self.attachments_dir / attachment_id
            entry = {
                "name": name,
                "size": len(content),
                "contentType": _content_type(name),
            }
            self._atomic_write(path, content)
            metadata[attachment_id] = entry
            try:
                self._atomic_write(self.attachment_metadata_path, _json_bytes(metadata))
            except Exception:
                try:
                    path.unlink()
                except OSError:
                    pass
                raise
            return {
                "id": attachment_id,
                **entry,
                "url": f"/attachments/{attachment_id}",
            }

    def read_attachment(self, attachment_id: str):
        if not ATTACHMENT_ID_RE.fullmatch(attachment_id):
            raise APIError(404, "attachment not found")
        with self.lock:
            metadata = self._read_attachment_metadata()
            entry = metadata.get(attachment_id)
            path = self.attachments_dir / attachment_id
            if entry is None or not _is_regular_file(path):
                raise APIError(404, "attachment not found")
            try:
                content = path.read_bytes()
            except OSError as error:
                raise StorageError(f"could not read attachment: {error}") from error
            if len(content) != entry["size"]:
                raise StorageError("attachment size does not match its metadata")
            return content, entry

    def make_backup(self) -> bytes:
        with self.lock:
            return self._make_backup_bytes(self.current())

    def restore(self, archive_bytes: bytes):
        if len(archive_bytes) > MAX_RESTORE_BYTES:
            raise APIError(413, "backup archive is too large")
        try:
            incoming, imported_revision, files = self._parse_backup(archive_bytes)
        except Exception as error:
            # The archive is untrusted input; normalize decompressor, parser,
            # and ZIP-structure failures into one client-facing validation error.
            raise APIError(400, f"invalid backup: {error}") from error

        with self.lock:
            current = self.current()
            existing_backup = self._make_backup_bytes(current)
            self._save_restore_backup(existing_backup)
            revision = max(current["revision"], imported_revision) + 1
            envelope = {"state": incoming, "revision": revision}
            self._install_restored_data(envelope, files)
            return envelope

    def _read_envelope(self, path: Path):
        if not _is_regular_file(path):
            raise StorageError("saved state is not a regular file")
        try:
            raw = path.read_bytes()
            if len(raw) > MAX_STATE_BYTES:
                raise ValueError("saved state exceeds the size limit")
            envelope = _decode_json(raw)
            if not isinstance(envelope, dict):
                raise ValueError("saved state must be an object")
            validate_state(envelope.get("state"))
            revision = envelope.get("revision")
            if isinstance(revision, bool) or not isinstance(revision, int) or revision < 0:
                raise ValueError("saved revision must be a non-negative integer")
            return {"state": envelope["state"], "revision": revision}
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError, RecursionError) as error:
            raise StorageError(f"saved state is invalid: {error}") from error

    def _read_attachment_metadata(self):
        if not self.attachment_metadata_path.exists():
            # Recover a folder populated by an earlier interrupted upload only
            # when it is empty; otherwise fail closed.
            if any(self.attachments_dir.iterdir()):
                raise StorageError("attachment metadata is missing")
            return {}
        if not _is_regular_file(self.attachment_metadata_path):
            raise StorageError("attachment metadata is not a regular file")
        try:
            raw = self.attachment_metadata_path.read_bytes()
            if len(raw) > 2 * 1024 * 1024:
                raise ValueError("attachment metadata exceeds the size limit")
            metadata = _decode_json(raw)
            if not isinstance(metadata, dict) or len(metadata) > MAX_ATTACHMENT_COUNT:
                raise ValueError("attachment metadata is invalid")
            total = 0
            for attachment_id, entry in metadata.items():
                if not isinstance(attachment_id, str) or not ATTACHMENT_ID_RE.fullmatch(attachment_id):
                    raise ValueError("invalid attachment id")
                if not isinstance(entry, dict):
                    raise ValueError("invalid attachment metadata entry")
                name = _safe_filename(entry.get("name"))
                size = entry.get("size")
                if isinstance(size, bool) or not isinstance(size, int) or size < 0 or size > MAX_ATTACHMENT_BYTES:
                    raise ValueError("invalid attachment size")
                entry["name"] = name
                entry["contentType"] = _metadata_content_type(entry.get("contentType"), name)
                total += size
                path = self.attachments_dir / attachment_id
                if not _is_regular_file(path) or path.stat().st_size != size:
                    raise ValueError("attachment is missing or has the wrong size")
            if total > MAX_ATTACHMENTS_BYTES:
                raise ValueError("attachment storage limit exceeded")
            actual_entries = {item.name for item in self.attachments_dir.iterdir()}
            if actual_entries != set(metadata):
                raise ValueError("attachment folder contains unregistered files")
            return metadata
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
            raise StorageError(f"attachment metadata is invalid: {error}") from error

    def _write_state_snapshot(self, envelope):
        stamp = _datetime.datetime.now(_datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        name = f"state-r{envelope['revision']}-{stamp}-{uuid.uuid4().hex[:8]}.json"
        self._atomic_write(self.backups_dir / name, _json_bytes(envelope))
        snapshots = sorted(
            self.backups_dir.glob("state-r*.json"),
            key=lambda item: item.stat().st_mtime_ns,
            reverse=True,
        )
        for old in snapshots[BACKUP_COUNT:]:
            old.unlink(missing_ok=True)

    def _save_restore_backup(self, data: bytes):
        stamp = _datetime.datetime.now(_datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        path = self.backups_dir / f"restore-{stamp}-{uuid.uuid4().hex[:8]}.zip"
        self._atomic_write(path, data)
        snapshots = sorted(
            self.backups_dir.glob("restore-*.zip"),
            key=lambda item: item.stat().st_mtime_ns,
            reverse=True,
        )
        for old in snapshots[RESTORE_BACKUP_COUNT:]:
            old.unlink(missing_ok=True)

    def _make_backup_bytes(self, envelope):
        metadata = self._read_attachment_metadata()
        total = sum(item["size"] for item in metadata.values())
        if total > MAX_ATTACHMENTS_BYTES:
            raise StorageError("attachment storage limit exceeded")
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("state.json", _json_bytes(envelope))
            archive.writestr("attachments.json", _json_bytes(metadata))
            for attachment_id in sorted(metadata):
                path = self.attachments_dir / attachment_id
                with path.open("rb") as attachment:
                    archive.writestr(f"attachments/{attachment_id}", attachment.read())
        return stream.getvalue()

    def _parse_backup(self, archive_bytes: bytes):
        with zipfile.ZipFile(io.BytesIO(archive_bytes), "r") as archive:
            infos = archive.infolist()
            if not infos or len(infos) > MAX_ARCHIVE_ENTRIES:
                raise ValueError("archive entry count is invalid")
            names = set()
            total_uncompressed = 0
            for info in infos:
                name = info.filename
                if (
                    not name
                    or info.orig_filename != name
                    or "\x00" in name
                    or "\\" in name
                    or name.startswith("/")
                    or re.match(r"^[a-zA-Z]:", name)
                    or any(part in ("", ".", "..") for part in name.split("/"))
                ):
                    raise ValueError("archive contains an unsafe path")
                if name in names:
                    raise ValueError("archive contains duplicate paths")
                names.add(name)
                if info.is_dir() or info.flag_bits & 0x1:
                    raise ValueError("directories and encrypted entries are not allowed")
                if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                    raise ValueError("unsupported archive compression")
                mode = (info.external_attr >> 16) & 0o170000
                if mode == 0o120000:
                    raise ValueError("symbolic links are not allowed")
                if mode not in (0, 0o100000, 0o040000):
                    raise ValueError("special files are not allowed")
                total_uncompressed += info.file_size
                if total_uncompressed > MAX_ATTACHMENTS_BYTES + MAX_STATE_BYTES + 2 * 1024 * 1024:
                    raise ValueError("archive expands beyond the size limit")

            if "state.json" not in names or "attachments.json" not in names:
                raise ValueError("state.json and attachments.json are required")
            allowed = {"state.json", "attachments.json"}
            for name in names:
                if name.startswith("attachments/"):
                    attachment_id = name[len("attachments/"):]
                    if not ATTACHMENT_ID_RE.fullmatch(attachment_id):
                        raise ValueError("archive contains an invalid attachment path")
                    allowed.add(name)
                elif name not in ("state.json", "attachments.json"):
                    raise ValueError("archive contains an unexpected path")
            if names != allowed:
                raise ValueError("archive entries are inconsistent")

            state_raw = self._read_zip_member(archive, "state.json", MAX_STATE_BYTES)
            manifest_raw = self._read_zip_member(archive, "attachments.json", 2 * 1024 * 1024)
            envelope = _decode_json(state_raw)
            if not isinstance(envelope, dict):
                raise ValueError("backup state must be an object")
            state = validate_state(envelope.get("state"))
            revision = envelope.get("revision")
            if isinstance(revision, bool) or not isinstance(revision, int) or revision < 0:
                raise ValueError("backup revision must be a non-negative integer")
            manifest = _decode_json(manifest_raw)
            if not isinstance(manifest, dict) or len(manifest) > MAX_ATTACHMENT_COUNT:
                raise ValueError("attachment manifest is invalid")

            files = {}
            attachment_total = 0
            for attachment_id, entry in manifest.items():
                if not isinstance(attachment_id, str) or not ATTACHMENT_ID_RE.fullmatch(attachment_id):
                    raise ValueError("attachment manifest contains an invalid id")
                if not isinstance(entry, dict):
                    raise ValueError("attachment manifest entry is invalid")
                name = _safe_filename(entry.get("name"))
                size = entry.get("size")
                if isinstance(size, bool) or not isinstance(size, int) or size < 0 or size > MAX_ATTACHMENT_BYTES:
                    raise ValueError("attachment size is invalid")
                content_type = _metadata_content_type(entry.get("contentType"), name)
                member = f"attachments/{attachment_id}"
                if member not in names:
                    raise ValueError("attachment data is missing")
                content = self._read_zip_member(archive, member, MAX_ATTACHMENT_BYTES)
                if len(content) != size:
                    raise ValueError("attachment size does not match the manifest")
                attachment_total += size
                if attachment_total > MAX_ATTACHMENTS_BYTES:
                    raise ValueError("attachments exceed the storage limit")
                files[attachment_id] = {
                    "content": content,
                    "metadata": {
                        "name": name,
                        "size": size,
                        "contentType": content_type,
                    },
                }
            if {name for name in names if name.startswith("attachments/")} != {
                f"attachments/{attachment_id}" for attachment_id in files
            }:
                raise ValueError("archive has unregistered attachment files")
            for paper in state["papers"]:
                attachment = paper.get("attachment")
                if attachment is None:
                    continue
                if not isinstance(attachment, dict) or attachment.get("id") not in files:
                    raise ValueError("a paper refers to an attachment missing from the backup")
                attachment_id = attachment["id"]
                paper["attachment"] = {
                    "id": attachment_id,
                    **files[attachment_id]["metadata"],
                    "url": f"/attachments/{attachment_id}",
                }
            return state, revision, files

    @staticmethod
    def _read_zip_member(archive, name, limit):
        info = archive.getinfo(name)
        if info.file_size > limit:
            raise ValueError(f"{name} exceeds the size limit")
        with archive.open(info, "r") as member:
            content = member.read(limit + 1)
        if len(content) != info.file_size or len(content) > limit:
            raise ValueError(f"{name} has an invalid expanded size")
        return content

    def _install_restored_data(self, envelope, files):
        stage = Path(tempfile.mkdtemp(prefix=".restore-", dir=self.data_dir))
        new_state = stage / "state.json"
        new_metadata = stage / "attachments.json"
        new_attachments = stage / "attachments"
        metadata = {}
        try:
            new_attachments.mkdir()
            self._atomic_write(new_state, _json_bytes(envelope))
            for attachment_id, item in files.items():
                self._atomic_write(new_attachments / attachment_id, item["content"])
                metadata[attachment_id] = item["metadata"]
            self._atomic_write(new_metadata, _json_bytes(metadata))

            targets = (
                (self.state_path, new_state, stage / "old-state.json"),
                (self.attachment_metadata_path, new_metadata, stage / "old-attachments.json"),
                (self.attachments_dir, new_attachments, stage / "old-attachments"),
            )
            moved_old = []
            installed = []
            try:
                for target, _new_path, old_path in targets:
                    if target.exists() or target.is_symlink():
                        os.replace(target, old_path)
                        moved_old.append((target, old_path))
                for target, new_path, _old_path in targets:
                    os.replace(new_path, target)
                    installed.append(target)
            except Exception:
                for target in reversed(installed):
                    if target.is_dir() and not target.is_symlink():
                        shutil.rmtree(target, ignore_errors=True)
                    else:
                        target.unlink(missing_ok=True)
                for target, old_path in reversed(moved_old):
                    if old_path.exists() or old_path.is_symlink():
                        os.replace(old_path, target)
                raise
        finally:
            shutil.rmtree(stage, ignore_errors=True)

    @staticmethod
    def _atomic_write(path: Path, content: bytes):
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
        temporary = Path(temporary_name)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(content)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
        except Exception:
            try:
                temporary.unlink()
            except OSError:
                pass
            raise


class WorkbenchHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, data_dir, seed_path=None, app_dir=None, research_dir=None):
        self.store = WorkbenchStore(data_dir, seed_path)
        self.search = SearchService(research_dir or Path(data_dir) / "research")
        self.app_dir = Path(app_dir or (PROJECT_DIR / "app")).resolve()
        super().__init__(server_address, WorkbenchRequestHandler)


class WorkbenchRequestHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ThesisWorkbench/1.0"
    sys_version = ""

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self._request_is_local():
            return
        path = urllib.parse.urlsplit(self.path).path
        try:
            if path == "/api/health":
                self._send_json(200, {"ok": True, "version": VERSION, "features": ["synthesis", "knowledge-graph", "obsidian-vault"]})
            elif path == "/api/state":
                self._send_json(200, self.server.store.current())
            elif path in ("/api/obsidian/preview", "/api/obsidian/export"):
                self._serve_obsidian(preview=path.endswith("/preview"))
            elif path == "/api/backup":
                self._send_bytes(
                    200,
                    self.server.store.make_backup(),
                    "application/zip",
                    headers={"Content-Disposition": 'attachment; filename="thesis-workbench-backup.zip"'},
                )
            elif path.startswith("/attachments/"):
                attachment_id = path[len("/attachments/"):]
                content, metadata = self.server.store.read_attachment(attachment_id)
                content_type = _metadata_content_type(metadata.get("contentType"), metadata["name"])
                base_content_type = content_type.split(";", 1)[0].strip().lower()
                disposition = "inline" if base_content_type in SAFE_INLINE_TYPES else "attachment"
                if base_content_type == "text/plain":
                    content_type = "text/plain; charset=utf-8"
                quoted = urllib.parse.quote(metadata["name"], safe="")
                ascii_name = metadata["name"].encode("ascii", "ignore").decode("ascii")
                ascii_name = re.sub(r'[^A-Za-z0-9._ -]', "_", ascii_name).strip() or "attachment"
                self._send_bytes(
                    200,
                    content,
                    content_type,
                    headers={
                        "Content-Disposition": (
                            f'{disposition}; filename="{ascii_name}"; filename*=UTF-8\'\'{quoted}'
                        )
                    },
                )
            elif path.startswith("/api/search/"):
                self._serve_search(path)
            elif path.startswith("/api/"):
                self._send_json(404, {"error": "not found"})
            else:
                self._serve_app(path)
        except SearchError as error:
            self._send_json(error.status, {"error": error.message})
        except APIError as error:
            self._send_json(error.status, {"error": error.message})
        except StorageError as error:
            self._send_json(500, {"error": str(error)})
        except (OSError, ValueError) as error:
            self._send_json(500, {"error": str(error)})

    def _serve_search(self, path):
        search = self.server.search
        if path == "/api/search/config":
            self._send_json(200, search.config())
        elif path == "/api/search/status":
            self._send_json(200, search.status())
        elif path == "/api/search/runs":
            self._send_json(200, {"runs": search.runs()})
        elif path == "/api/search/relevance":
            self._send_json(200, search.relevance())
        elif path == "/api/search/decisions":
            self._send_json(200, {"decisions": search.decisions()})
        elif path == "/api/search/included":
            self._send_json(200, {"included": search.included()})
        elif path == "/api/search/abstract":
            params = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query, keep_blank_values=True, max_num_fields=4)
            self._send_json(200, search.abstract((params.get("key") or [""])[0]))
        elif path == "/api/search/pool":
            self._send_json(200, {"records": search.pool()})
        elif path == "/api/search/pool.csv":
            self._send_bytes(200, search.pool_csv(), "text/csv; charset=utf-8")
        else:
            match = re.fullmatch(r"/api/search/runs/([^/]+?)(/long-list\.csv)?", path)
            if not match:
                raise SearchError(404, "not found")
            if match.group(2):
                self._send_bytes(200, search.long_list(match.group(1)), "text/csv; charset=utf-8")
            else:
                self._send_json(200, search.run_meta(match.group(1)))

    def _serve_obsidian(self, *, preview: bool):
        """Return a revision-pinned, read-only vault preview or download."""
        try:
            params = urllib.parse.parse_qs(
                urllib.parse.urlsplit(self.path).query,
                keep_blank_values=True, max_num_fields=8,
            )
        except ValueError as error:
            raise APIError(400, "invalid export options") from error
        allowed = {"tasks", "attachments", "revision", "note"} if preview else {"tasks", "attachments", "revision"}
        if set(params) - allowed or any(len(values) != 1 for values in params.values()):
            raise APIError(400, "unknown or duplicate export options")

        def flag(name, default):
            value = params.get(name, ["1" if default else "0"])[0]
            if value not in ("0", "1"):
                raise APIError(400, f"{name} must be 0 or 1")
            return value == "1"

        expected = None
        if "revision" in params:
            value = params["revision"][0]
            if not re.fullmatch(r"\d{1,18}", value):
                raise APIError(400, "revision must be a non-negative integer")
            expected = int(value)
        include_tasks, include_attachments = flag("tasks", True), flag("attachments", False)
        with self.server.store.lock:
            current = self.server.store.current()
            if expected is not None and current["revision"] != expected:
                raise APIError(409, "the saved plan changed; reload it before exporting")
            result = build_vault(
                current["state"], include_tasks=include_tasks,
                include_attachments=include_attachments,
                attachment_reader=self.server.store.read_attachment if include_attachments else None,
                preview_only=preview,
            )
        manifest = result["manifest"]
        manifest["revision"] = current["revision"]
        if preview:
            note_path = params.get("note", [""])[0]
            if note_path:
                if not any(entry["path"] == note_path for entry in manifest["entries"]):
                    raise APIError(404, "that generated note is not in this export")
                manifest["sample"] = {"path": note_path, "content": result["files"][note_path].decode("utf-8")}
            self._send_json(200, manifest)
            return
        result["files"]["Generated/export-manifest.json"] = _json_bytes(manifest)
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, content in result["files"].items():
                archive.writestr(name, content)
        self._send_bytes(
            200, output.getvalue(), "application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="thesis-obsidian-vault.zip"',
                "X-Obsidian-Warning-Count": str(len(manifest["warnings"])),
                "X-Obsidian-Note-Count": str(manifest["noteCount"]),
                "X-Obsidian-Attachment-Count": str(manifest["attachmentCount"]),
            },
        )

    def do_PUT(self):
        if not self._request_is_local():
            return
        put_path = urllib.parse.urlsplit(self.path).path
        if put_path == "/api/search/queries":
            try:
                self._require_json_content_type()
                self._send_json(200, self.server.search.save_queries(_decode_json(self._read_body(512 * 1024))))
            except SearchError as error:
                self._send_json(error.status, {"error": error.message})
            except APIError as error:
                self._send_json(error.status, {"error": error.message})
            except (UnicodeError, json.JSONDecodeError, ValueError, RecursionError):
                self._send_json(400, {"error": "invalid JSON"})
            except OSError as error:
                self._send_json(500, {"error": str(error)})
            return
        if put_path == "/api/search/pool/decisions":
            try:
                self._require_json_content_type()
                payload = _decode_json(self._read_body(256 * 1024))
                if not isinstance(payload, dict):
                    raise APIError(400, "body must be an object")
                self._send_json(200, self.server.search.set_decisions(payload.get("changes")))
            except SearchError as error:
                self._send_json(error.status, {"error": error.message})
            except APIError as error:
                self._send_json(error.status, {"error": error.message})
            except (UnicodeError, json.JSONDecodeError, ValueError, RecursionError):
                self._send_json(400, {"error": "invalid JSON"})
            except OSError as error:
                self._send_json(500, {"error": str(error)})
            return
        if put_path != "/api/state":
            self.close_connection = True
            self._send_json(404, {"error": "not found"})
            return
        try:
            self._require_json_content_type()
            payload = _decode_json(self._read_body(MAX_STATE_BYTES + 1024))
            if not isinstance(payload, dict) or not isinstance(payload.get("state"), dict):
                raise APIError(400, "body must contain a state object and revision")
            revision = payload.get("revision")
            if isinstance(revision, bool) or not isinstance(revision, int) or revision < 0:
                raise APIError(400, "revision must be a non-negative integer")
            result = self.server.store.save(payload["state"], revision)
            self._send_json(200, result)
        except APIError as error:
            if error.status == 409:
                try:
                    current = self.server.store.current()
                    self._send_json(
                        409,
                        {
                            "error": error.message,
                            "state": current["state"],
                            "revision": current["revision"],
                        },
                    )
                except StorageError as storage_error:
                    self._send_json(500, {"error": str(storage_error)})
            else:
                self._send_json(error.status, {"error": error.message})
        except (UnicodeError, json.JSONDecodeError, ValueError, RecursionError):
            self._send_json(400, {"error": "invalid JSON or state"})
        except StorageError as error:
            self._send_json(500, {"error": str(error)})
        except OSError as error:
            self._send_json(500, {"error": str(error)})

    def do_POST(self):
        if not self._request_is_local():
            return
        path = urllib.parse.urlsplit(self.path).path
        try:
            if path == "/api/attachments":
                name_header = self.headers.get_all("X-File-Name") or []
                if len(name_header) != 1 or BAD_PERCENT_RE.search(name_header[0]):
                    self.close_connection = True
                    raise APIError(400, "X-File-Name must be one encoded filename")
                try:
                    name = urllib.parse.unquote(name_header[0], encoding="utf-8", errors="strict")
                except (UnicodeDecodeError, ValueError) as error:
                    raise APIError(400, "X-File-Name is not valid UTF-8") from error
                result = self.server.store.add_attachment(name, self._read_body(MAX_ATTACHMENT_BYTES))
                self._send_json(201, result)
            elif path == "/api/restore":
                archive = self._read_body(MAX_RESTORE_BYTES)
                result = self.server.store.restore(archive)
                self._send_json(200, result)
            elif path == "/api/setup":
                self._require_json_content_type()
                payload = _decode_json(self._read_body(64 * 1024))
                if not isinstance(payload, dict):
                    raise APIError(400, "body must be an object")
                self._send_json(200, self.server.store.setup(payload.get("config")))
            elif path == "/api/search/arxiv/reset":
                self._send_json(200, self.server.search.reset_arxiv_cooldown())
            elif path == "/api/search/ledger/rebuild":
                self._send_json(200, self.server.search.rebuild_ledger())
            elif path in ("/api/search/run", "/api/search/cancel", "/api/search/snowball"):
                self._require_json_content_type()
                payload = _decode_json(self._read_body(16 * 1024))
                if not isinstance(payload, dict):
                    raise APIError(400, "body must be an object")
                if path.endswith("/cancel"):
                    self._send_json(200, self.server.search.cancel())
                elif path.endswith("/snowball"):
                    self._send_json(202, self.server.search.start_snowball(payload.get("direction", "both"), payload.get("perSeedLimit", 100),
                                                                          payload.get("topN", 150), payload.get("keys")))
                else:
                    self._send_json(202, self.server.search.start(payload.get("topics"), payload.get("sources"), payload.get("limit"),
                                                                  payload.get("since")))
            else:
                self.close_connection = True
                self._send_json(404, {"error": "not found"})
        except SearchError as error:
            self._send_json(error.status, {"error": error.message})
        except APIError as error:
            self._send_json(error.status, {"error": error.message})
        except (UnicodeError, json.JSONDecodeError, ValueError):
            self._send_json(400, {"error": "invalid request"})
        except StorageError as error:
            self._send_json(500, {"error": str(error)})
        except OSError as error:
            self._send_json(500, {"error": str(error)})

    def do_DELETE(self):
        if not self._request_is_local():
            return
        self.close_connection = True
        self._send_json(405, {"error": "method not allowed"}, headers={"Allow": "GET, PUT, POST"})

    def do_OPTIONS(self):
        if not self._request_is_local():
            return
        self.close_connection = True
        self._send_json(405, {"error": "method not allowed"}, headers={"Allow": "GET, PUT, POST"})

    def _request_is_local(self):
        hosts = self.headers.get_all("Host") or []
        if len(hosts) != 1 or not self._local_authority(hosts[0]):
            self.close_connection = True
            self._send_json(403, {"error": "request host is not allowed"})
            return False

        origin_values = self.headers.get_all("Origin") or []
        if len(origin_values) > 1:
            self.close_connection = True
            self._send_json(403, {"error": "request origin is not allowed"})
            return False
        authority_host = self._host_name(hosts[0])
        if origin_values and not self._local_origin(origin_values[0], authority_host):
            self.close_connection = True
            self._send_json(403, {"error": "request origin is not allowed"})
            return False

        referers = self.headers.get_all("Referer") or []
        if len(referers) > 1 or (
            referers and not self._local_origin(referers[0], authority_host, referer=True)
        ):
            self.close_connection = True
            self._send_json(403, {"error": "request referrer is not allowed"})
            return False
        fetch_site = (self.headers.get("Sec-Fetch-Site") or "").lower()
        landing_navigation = (
            self.command in ("GET", "HEAD")
            and urllib.parse.urlsplit(self.path).path == "/"
            and (self.headers.get("Sec-Fetch-Mode") or "").lower() == "navigate"
            and (self.headers.get("Sec-Fetch-Dest") or "").lower() == "document"
        )
        if fetch_site == "cross-site" and not landing_navigation:
            self.close_connection = True
            self._send_json(403, {"error": "cross-site requests are not allowed"})
            return False
        return True

    def _local_authority(self, value):
        try:
            parsed = urllib.parse.urlsplit("//" + value)
            hostname = (parsed.hostname or "").lower()
            port = parsed.port
        except ValueError:
            return False
        return (
            hostname in ("127.0.0.1", "localhost")
            and port == self.server.server_port
            and not parsed.username
            and not parsed.password
            and not parsed.path
            and not parsed.query
            and not parsed.fragment
        )

    @staticmethod
    def _host_name(value):
        try:
            return (urllib.parse.urlsplit("//" + value).hostname or "").lower()
        except ValueError:
            return ""

    def _local_origin(self, value, expected_host, referer=False):
        try:
            parsed = urllib.parse.urlsplit(value)
            if parsed.scheme.lower() != "http" or parsed.username or parsed.password:
                return False
            hostname = (parsed.hostname or "").lower()
            port = parsed.port or 80
            if hostname not in ("127.0.0.1", "localhost") or port != self.server.server_port:
                return False
            if hostname != expected_host:
                return False
            if not referer and (parsed.path or parsed.query or parsed.fragment):
                return False
            return True
        except ValueError:
            return False

    def _require_json_content_type(self):
        values = self.headers.get_all("Content-Type") or []
        if len(values) != 1 or values[0].split(";", 1)[0].strip().lower() != "application/json":
            self.close_connection = True
            raise APIError(415, "Content-Type must be application/json")

    def _read_body(self, limit):
        if self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            raise APIError(400, "transfer-encoded request bodies are not supported")
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) != 1 or not re.fullmatch(r"\d+", lengths[0].strip()):
            self.close_connection = True
            raise APIError(411, "one valid Content-Length is required")
        size = int(lengths[0])
        if size > limit:
            self.close_connection = True
            raise APIError(413, "request body exceeds the size limit")
        body = self.rfile.read(size)
        if len(body) != size:
            self.close_connection = True
            raise APIError(400, "request body is incomplete")
        return body

    def _serve_app(self, request_path):
        try:
            decoded_path = urllib.parse.unquote(request_path, encoding="utf-8", errors="strict")
        except UnicodeDecodeError:
            self._send_json(400, {"error": "invalid URL path"})
            return
        if "\x00" in decoded_path or "\\" in decoded_path:
            self._send_json(400, {"error": "invalid URL path"})
            return
        segments = decoded_path.lstrip("/").split("/")
        if any(segment in (".", "..") for segment in segments):
            self._send_json(403, {"error": "path is not allowed"})
            return
        relative = "/".join(segments)
        candidate = self.server.app_dir / relative if relative else self.server.app_dir / "index.html"
        if candidate.is_dir():
            candidate = candidate / "index.html"
        try:
            resolved = candidate.resolve(strict=True)
            resolved.relative_to(self.server.app_dir)
            if not resolved.is_file():
                raise FileNotFoundError
            content = resolved.read_bytes()
        except (OSError, ValueError):
            self._send_json(404, {"error": "not found"})
            return
        content_type, _encoding = mimetypes.guess_type(resolved.name, strict=False)
        if content_type is None:
            content_type = "application/octet-stream"
        self._send_bytes(200, content, content_type)

    def _send_json(self, status, value, headers=None):
        try:
            body = _json_bytes(value)
        except (TypeError, ValueError):
            status = 500
            body = b'{"error":"response encoding failed"}\n'
        self._send_bytes(status, body, "application/json; charset=utf-8", headers=headers)

    def _send_bytes(self, status, body, content_type, headers=None):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            if self.close_connection:
                self.send_header("Connection", "close")
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, fmt, *args):
        # Keep the personal local service quiet; exceptions remain visible.
        return


def create_server(port=DEFAULT_PORT, data_dir=DEFAULT_DATA_DIR, seed_path=DEFAULT_SEED_PATH, app_dir=None, research_dir=None):
    return WorkbenchHTTPServer((HOST, int(port)), data_dir, seed_path=seed_path, app_dir=app_dir, research_dir=research_dir)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the local Thesis Workbench service.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--research-dir", type=Path, default=None, help="folder with search-queries.json; search runs are written below it (default: <data-dir>/research)")
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    server = create_server(port=args.port, data_dir=args.data_dir, research_dir=args.research_dir)
    try:
        print(f"Thesis Workbench listening at http://{HOST}:{server.server_port}")
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
