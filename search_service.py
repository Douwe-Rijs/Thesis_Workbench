"""Run the literature searches from the desk.

A thin job wrapper around scripts/run_search.py. One run at a time, in a background thread.
The OpenAlex key stays on the server: it is read from the environment or the git-ignored .env file
and is never sent to the browser or written into a run folder.
"""
from __future__ import annotations

import csv
import datetime as dt
import importlib.util
import io
import json
import os
import re
import tempfile
import threading
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent
RUN_ID_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(_\d{6})?(-\d+)?$")
API_SOURCES = {"arxiv": "arXiv", "openalex": "OpenAlex", "scopus": "Scopus", "ieee": "IEEE Xplore"}
SOURCE_KEYS = {"scopus": "SCOPUS_API_KEY", "ieee": "IEEE_API_KEY"}   # sources that need a key in the environment
MAX_LIMIT = 5000
DECISIONS = ("", "include", "maybe", "exclude")
REASON_RE = re.compile(r"^(X[1-6])?$")
MIN_SCREENED = 5       # fewer screened records than this say little about a query
LONG_LIST_FIELDS = ["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason", "seeds"]
POOL_FIELDS = LONG_LIST_FIELDS + ["first_seen"]
TOPIC_ID_RE = re.compile(r"^[A-Za-z][A-Za-z0-9]{0,9}$")
QUERY_ID_RE = re.compile(r"^([A-Za-z][A-Za-z0-9]{0,9})\.([1-9][0-9]{0,3})$")
MAX_TOPICS, MAX_QUERIES_PER_TOPIC, MAX_GROUPS, MAX_TERMS, MAX_TERM_LENGTH, MAX_TEXT = 40, 60, 8, 12, 120, 600


class SearchError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def validate_topics(topics) -> list:
    """Validate and normalise an edited query set. Raises SearchError(400) with a message for a person."""
    def bad(message):
        raise SearchError(400, message)

    if not isinstance(topics, list) or not topics:
        bad("The query set needs at least one topic.")
    if len(topics) > MAX_TOPICS:
        bad(f"At most {MAX_TOPICS} topics are allowed.")
    clean, topic_ids, query_ids = [], set(), set()
    for topic in topics:
        if not isinstance(topic, dict):
            bad("A topic is not an object.")
        tid = topic.get("id")
        if not isinstance(tid, str) or not TOPIC_ID_RE.match(tid):
            bad("A topic ID is 1 to 10 letters or digits and starts with a letter, for example T2.")
        if tid in topic_ids:
            bad(f"The topic ID {tid} is used twice.")
        topic_ids.add(tid)
        meta = {}
        for key in ("name", "purpose", "rq"):
            value = topic.get(key, "")
            if not isinstance(value, str) or len(value) > MAX_TEXT:
                bad(f"Topic {tid}: {key} must be text of at most {MAX_TEXT} characters.")
            meta[key] = value.strip()
        if not meta["name"]:
            bad(f"Topic {tid} needs a name.")
        queries = topic.get("queries")
        if not isinstance(queries, list) or not queries:
            bad(f"Topic {tid} needs at least one query.")
        if len(queries) > MAX_QUERIES_PER_TOPIC:
            bad(f"Topic {tid} has more than {MAX_QUERIES_PER_TOPIC} queries.")
        clean_queries = []
        for query in queries:
            if not isinstance(query, dict):
                bad(f"Topic {tid}: a query is not an object.")
            qid = query.get("id")
            match = QUERY_ID_RE.match(qid) if isinstance(qid, str) else None
            if not match or match.group(1) != tid:
                bad(f"Topic {tid}: a query ID looks like {tid}.1, with the topic ID first. Got {qid!r}.")
            if qid in query_ids:
                bad(f"The query ID {qid} is used twice.")
            query_ids.add(qid)
            groups = query.get("groups")
            if not isinstance(groups, list) or not groups or len(groups) > MAX_GROUPS:
                bad(f"Query {qid} needs 1 to {MAX_GROUPS} groups.")
            clean_groups = []
            for group in groups:
                if not isinstance(group, list) or not group or len(group) > MAX_TERMS:
                    bad(f"Query {qid}: each group needs 1 to {MAX_TERMS} terms.")
                terms = []
                for term in group:
                    if not isinstance(term, str):
                        bad(f"Query {qid}: a term is not text.")
                    term = " ".join(term.split())
                    if not term or len(term) > MAX_TERM_LENGTH:
                        bad(f"Query {qid}: a term must be 1 to {MAX_TERM_LENGTH} characters.")
                    if '"' in term or "|" in term:
                        bad(f"Query {qid}: terms cannot contain quotes or the | character ({term!r}). Quotes are added for you.")
                    if term not in terms:
                        terms.append(term)
                clean_groups.append(terms)
            clean_queries.append({"id": qid, "groups": clean_groups})
        clean.append({"id": tid, **meta, "queries": clean_queries})
    return clean


def diff_topics(old: list, new: list) -> dict:
    """Describe what changed between two query sets, by query and topic ID."""
    old_q = {q["id"]: q["groups"] for t in old for q in t["queries"]}
    new_q = {q["id"]: q["groups"] for t in new for q in t["queries"]}
    old_t = {t["id"]: (t.get("name"), t.get("purpose"), t.get("rq")) for t in old}
    new_t = {t["id"]: (t.get("name"), t.get("purpose"), t.get("rq")) for t in new}
    return {
        "addedQueries": sorted(set(new_q) - set(old_q)),
        "removedQueries": sorted(set(old_q) - set(new_q)),
        "editedQueries": sorted(q for q in set(old_q) & set(new_q) if old_q[q] != new_q[q]),
        "addedTopics": sorted(set(new_t) - set(old_t)),
        "removedTopics": sorted(set(old_t) - set(new_t)),
        "editedTopics": sorted(t for t in set(old_t) & set(new_t) if old_t[t] != new_t[t]),
    }


def describe_diff(diff: dict) -> str:
    labels = (("addedTopics", "Added topics"), ("removedTopics", "Removed topics"), ("editedTopics", "Edited topics"),
              ("addedQueries", "Added"), ("editedQueries", "Edited"), ("removedQueries", "Removed"))
    return ". ".join(f"{label} {', '.join(diff[key])}" for key, label in labels if diff[key]) + "." if any(diff.values()) else ""


def relevance_signal(screened: int, relevant: int) -> str:
    """Follow the TU Delft search-plan page: under 50% relevant means adjust the terms, about 80% is a proper
    search, and all relevant means you may be missing literature."""
    if screened < MIN_SCREENED:
        return "few"
    share = relevant / screened
    if share < 0.5:
        return "adjust"
    if share >= 1.0:
        return "broaden"
    return "good" if share >= 0.8 else "ok"


def _load_runner():
    spec = importlib.util.spec_from_file_location("run_search", PROJECT_DIR / "scripts" / "run_search.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SearchService:
    def __init__(self, research_dir: Path | None = None, runner=None):
        # Personal search files live in the data folder (git-ignored), never in the repository.
        self.research_dir = Path(research_dir or PROJECT_DIR / "data" / "research").resolve()
        self.research_dir.mkdir(parents=True, exist_ok=True)
        for name in ("search-queries.json", "search-protocol.md"):  # first use: start from the shipped templates
            target, template = self.research_dir / name, PROJECT_DIR / "templates" / name
            if not target.exists() and template.is_file():
                target.write_bytes(template.read_bytes())
        self.queries_path = self.research_dir / "search-queries.json"
        self.ledger_path = self.research_dir / "screening-ledger.json"
        self.pool_path = self.research_dir / "screening-pool.csv"
        self.pool_meta_path = self.research_dir / "screening-pool-meta.json"
        self.runs_dir = self.research_dir / "search-runs"
        self.runner = runner or _load_runner()
        self._lock = threading.Lock()
        self._job = {"state": "idle"}
        self._cancel = threading.Event()

    # ---- read-only information -------------------------------------------------
    def config(self) -> dict:
        if not self.queries_path.is_file():
            raise SearchError(404, "research/search-queries.json is missing")
        doc = json.loads(self.queries_path.read_text(encoding="utf-8"))
        self.runner.load_dotenv(PROJECT_DIR / ".env")
        self.runner.load_dotenv(self.research_dir.parent / ".env")   # a .env beside your data wins over none
        topics = []
        for topic in doc["topics"]:
            topics.append({**{k: topic[k] for k in ("id", "name", "purpose", "rq")},
                           "queries": [{"id": q["id"], "groups": q["groups"], "strings": self.runner.strings_for(q)}
                                       for q in topic["queries"]]})
        used = {}
        for run in self.runs():
            for qid in self._queries_in_run(run["id"]):
                used.setdefault(qid, []).append(run["id"])
        return {"version": doc.get("version"), "protocolDate": doc.get("protocolDate"), "topics": topics,
                "revision": int(doc.get("revision", 0)), "changeLog": doc.get("changeLog", [])[-20:], "used": used,
                "running": self._job.get("state") == "running",
                "sources": [{"id": k, "label": v, "available": k not in SOURCE_KEYS or bool(os.environ.get(SOURCE_KEYS[k]))} for k, v in API_SOURCES.items()],
                "openalexKey": bool(os.environ.get("OPENALEX_API_KEY")), "scopusKey": bool(os.environ.get("SCOPUS_API_KEY")), "ieeeKey": bool(os.environ.get("IEEE_API_KEY")), "maxLimit": MAX_LIMIT,
                "arxivCooldown": self._arxiv_cooldown()}

    def _arxiv_cooldown(self):
        """Set when arXiv refused us (HTTP 403 or 429). arXiv is then left alone for a while, as its terms ask."""
        check = getattr(self.runner, "arxiv_cooldown", None)
        if not check:
            return None
        self.runner.STATE_DIR = self.research_dir
        found = check()
        return {"until": found["until"], "at": found["at"], "code": found["code"]} if found else None

    def reset_arxiv_cooldown(self) -> dict:
        clear = getattr(self.runner, "arxiv_clear_cooldown", None)
        if clear:
            self.runner.STATE_DIR = self.research_dir
            clear()
        return {"arxivCooldown": self._arxiv_cooldown()}

    def _queries_in_run(self, run_id: str) -> set:
        try:
            meta = json.loads((self.runs_dir / run_id / "run.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return set()
        return {row["queryId"] for row in meta.get("rows", []) if isinstance(row, dict) and "queryId" in row}

    def save_queries(self, payload) -> dict:
        """Replace the query set. Keeps a numbered copy of the old file and a change log, and refuses stale edits."""
        if not isinstance(payload, dict):
            raise SearchError(400, "body must be an object")
        topics = validate_topics(payload.get("topics"))
        base = payload.get("baseRevision")
        if isinstance(base, bool) or not isinstance(base, int) or base < 0:
            raise SearchError(400, "baseRevision must be a whole number")
        with self._lock:
            if self._job.get("state") == "running":
                raise SearchError(409, "A search is running. Wait for it to finish or stop it before editing the queries.")
            if not self.queries_path.is_file():
                raise SearchError(404, "research/search-queries.json is missing")
            current = json.loads(self.queries_path.read_text(encoding="utf-8"))
            revision = int(current.get("revision", 0))
            if base != revision:
                raise SearchError(409, "The query set changed since you opened it. Reload the tab and apply your edits again.")
            diff = diff_topics(current.get("topics", []), topics)
            if not any(diff.values()):
                return {"revision": revision, "changed": False}
            history = self.research_dir / "search-queries-history"
            history.mkdir(exist_ok=True)
            stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            (history / f"search-queries.r{revision:03d}.{stamp}.json").write_text(
                json.dumps(current, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
            entry = {"revision": revision + 1, "date": dt.datetime.now(dt.timezone.utc).date().isoformat(),
                     "summary": describe_diff(diff), **diff}
            new_doc = {**current, "revision": revision + 1, "topics": topics,
                       "changeLog": [*current.get("changeLog", []), entry]}
            handle, tmp = tempfile.mkstemp(dir=self.research_dir, prefix=".queries-", suffix=".tmp")
            try:
                with os.fdopen(handle, "w", encoding="utf-8") as out:
                    out.write(json.dumps(new_doc, indent=1, ensure_ascii=False) + "\n")
                os.replace(tmp, self.queries_path)
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)
        return {"revision": revision + 1, "changed": True, "summary": entry["summary"]}

    def status(self) -> dict:
        with self._lock:
            return json.loads(json.dumps(self._job))

    def runs(self) -> list:
        out = []
        if self.runs_dir.is_dir():
            for folder in sorted(self.runs_dir.iterdir(), reverse=True):
                meta_path = folder / "run.json"
                if not (folder.is_dir() and RUN_ID_RE.match(folder.name) and meta_path.is_file()):
                    continue
                try:
                    meta = json.loads(meta_path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                out.append({k: meta.get(k) for k in ("id", "startedUtc", "finishedUtc", "topics", "sources", "limit",
                                                     "queries", "expected", "cancelled", "uniqueRecords", "kind", "direction", "seeds",
                                                     "since", "merged")})
        return out

    def _run_folder(self, run_id: str) -> Path:
        if not RUN_ID_RE.match(run_id or ""):
            raise SearchError(400, "invalid run id")
        folder = (self.runs_dir / run_id).resolve()
        if folder.parent != self.runs_dir.resolve() or not folder.is_dir():
            raise SearchError(404, "run not found")
        return folder

    def run_meta(self, run_id: str) -> dict:
        folder = self._run_folder(run_id)
        try:
            meta = json.loads((folder / "run.json").read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise SearchError(404, "run record not found") from error
        meta.pop("dir", None)  # never expose local paths
        return meta

    def long_list(self, run_id: str) -> bytes:
        """The CSV for download. Older files are made spreadsheet-safe on the way out: a UTF-8 byte-order mark,
        and arXiv ids kept as text so Excel and LibreOffice do not turn 2411.09020 into 2411.0902."""
        _, fields, rows = self._read_long_list(run_id)
        buffer = io.StringIO(newline="")
        writer = csv.DictWriter(buffer, fieldnames=fields, extrasaction="ignore", quoting=csv.QUOTE_ALL)
        writer.writeheader()
        for row in rows:
            arxiv = (row.get("arxiv") or "").strip()
            if arxiv and not arxiv.lower().startswith("arxiv:"):
                row["arxiv"] = f"arXiv:{arxiv}"
            writer.writerow(row)
        return ("\ufeff" + buffer.getvalue()).encode("utf-8")

    # ---- screening and relevance -----------------------------------------------
    def _read_long_list(self, run_id: str):
        path = self._run_folder(run_id) / "long-list.csv"
        if not path.is_file():
            raise SearchError(404, "long list not found")
        with path.open(newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            return path, list(reader.fieldnames or LONG_LIST_FIELDS), list(reader)

    # ---- the screening ledger ---------------------------------------------------------
    # Your decisions belong to papers, not to runs. They are kept in research/screening-ledger.json, keyed by the
    # record key, so deleting old runs never loses them, and any new run picks them up.
    def _ledger_load(self) -> dict:
        try:
            data = json.loads(self.ledger_path.read_text(encoding="utf-8"))
            return data.get("records", {}) if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def _ledger_save(self, records: dict) -> None:
        handle, tmp = tempfile.mkstemp(dir=self.research_dir, prefix=".ledger-", suffix=".tmp")
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as out:
                json.dump({"version": 1, "records": records}, out, ensure_ascii=False, indent=1, sort_keys=True)
            os.replace(tmp, self.ledger_path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)

    def _ledger_update(self, changes: dict) -> None:
        """changes: key -> (decision, reason, row). An empty decision removes the entry."""
        records = self._ledger_load()
        today = dt.date.today().isoformat()
        for key, (decision, reason, row) in changes.items():
            if not decision:
                records.pop(key, None)
                continue
            records[key] = {"decision": decision, "reason": reason, "decidedAt": today,
                            **{k: (row.get(k) or "") for k in ("title", "year", "doi", "arxiv")}}
        self._ledger_save(records)

    def rebuild_ledger(self) -> dict:
        """Collect every decision from every run into the ledger (include beats maybe beats exclude). Safe to repeat."""
        rank = {"include": 3, "maybe": 2, "exclude": 1}
        with self._lock:
            records = self._ledger_load()
            added = 0
            for row in self._pool_read():
                d = row.get("decision") or ""
                if d in rank and row.get("key") and rank[d] > rank.get(records.get(row["key"], {}).get("decision"), 0):
                    added += row["key"] not in records
                    records[row["key"]] = {"decision": d, "reason": row.get("reason", "") if d == "exclude" else "",
                                           "decidedAt": row.get("first_seen", ""), **{k: (row.get(k) or "") for k in ("title", "year", "doi", "arxiv")}}
            for run in self.runs():
                try:
                    _, _, rows = self._read_long_list(run["id"])
                except SearchError:
                    continue
                for r in rows:
                    d = r.get("decision") or ""
                    if d not in rank or not r.get("key"):
                        continue
                    if rank[d] > rank.get(records.get(r["key"], {}).get("decision"), 0):
                        if r["key"] not in records:
                            added += 1
                        records[r["key"]] = {"decision": d, "reason": r.get("reason", "") if d == "exclude" else "",
                                             "decidedAt": run["id"][:10], **{k: (r.get(k) or "") for k in ("title", "year", "doi", "arxiv")}}
            self._ledger_save(records)
        counts = {}
        for v in records.values():
            counts[v["decision"]] = counts.get(v["decision"], 0) + 1
        return {"records": len(records), "added": added, "counts": counts}

    # ---- the screening pool ------------------------------------------------------------
    # One list to screen. Every search, alert and snowball run merges its records into it, so there is one screening and
    # never one per run. A paper you included stays in it for good. Runs themselves stay as a dated record of what was
    # searched (summary, raw responses); decisions live here and in the ledger.
    @staticmethod
    def _tokens(row: dict) -> set:
        return {t for t in (row.get("found_by") or "").split() if t}

    def _pool_read(self) -> list:
        if not self.pool_path.is_file():
            # First use: start the pool with the papers you included or marked maybe, which the ledger remembers.
            rows = []
            for key, entry in sorted(self._ledger_load().items()):
                if entry.get("decision") in ("include", "maybe"):
                    rows.append({**{f: "" for f in POOL_FIELDS}, "key": key, "title": entry.get("title", ""), "year": entry.get("year", ""),
                                 "doi": entry.get("doi", ""), "arxiv": entry.get("arxiv", ""), "decision": entry["decision"],
                                 "first_seen": entry.get("decidedAt", "")})
            if rows:
                self._pool_write(rows)
            return rows
        with self.pool_path.open(newline="", encoding="utf-8-sig") as handle:
            return [{f: (r.get(f) or "") for f in POOL_FIELDS} for r in csv.DictReader(handle)]

    def _pool_write(self, rows: list) -> None:
        rows = sorted(rows, key=lambda r: (-len(self._tokens(r)), -(int(r["seeds"]) if str(r.get("seeds", "")).isdigit() else 0), r.get("title", "")))
        handle, tmp = tempfile.mkstemp(dir=self.research_dir, prefix=".pool-", suffix=".tmp")
        try:
            with os.fdopen(handle, "w", newline="", encoding="utf-8-sig") as out:
                writer = csv.DictWriter(out, fieldnames=POOL_FIELDS, extrasaction="ignore", quoting=csv.QUOTE_ALL)
                writer.writeheader()
                writer.writerows(rows)
            os.replace(tmp, self.pool_path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)

    def _meta_load(self) -> dict:
        try:
            data = json.loads(self.pool_meta_path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def pool(self) -> list:
        with self._lock:
            return self._pool_read()

    def pool_csv(self) -> bytes:
        buffer = io.StringIO(newline="")
        writer = csv.DictWriter(buffer, fieldnames=POOL_FIELDS, extrasaction="ignore", quoting=csv.QUOTE_ALL)
        writer.writeheader()
        for row in self.pool():
            arxiv = (row.get("arxiv") or "").strip()
            writer.writerow({**row, "arxiv": f"arXiv:{arxiv}" if arxiv and not arxiv.lower().startswith("arxiv:") else arxiv})
        return ("\ufeff" + buffer.getvalue()).encode("utf-8")

    def merge_run(self, run_id: str) -> dict:
        """Merge a finished run into the pool.

A full search run replaces the pool: everything not included is dropped, then the run's results are added, each with
        the decision you already made on the same paper (the ledger). Included papers are never dropped and gain the run's
        source tags. Alert and snowball runs only add."""
        meta = self.run_meta(run_id)
        _, _, new_rows = self._read_long_list(run_id)
        full = self._is_full_search(meta)
        with self._lock:
            pool = {r["key"]: r for r in self._pool_read()}
            ledger = self._ledger_load()
            state = self._meta_load()
            strings = state.setdefault("queryStrings", {})
            dropped = 0
            if full:
                # A search run replaces the pool: only included papers carry over. Everything else is this run's results.
                # Decisions stay in the ledger, so a paper you excluded is excluded again if a later run finds it.
                ok = set(self._query_strings(run_id))
                failed = {f"{q}:{s}" for q in self._all_query_ids() for s in meta.get("sources", [])} - ok
                for key, row in list(pool.items()):
                    if row.get("decision") == "include":
                        continue
                    tokens = self._tokens(row)
                    if tokens and tokens <= failed:     # its only sources failed this time, so nothing says it is gone
                        continue
                    del pool[key]
                    dropped += 1
                strings.update(self._query_strings(run_id))
            added = merged = filled = 0
            first_seen = meta.get("startedUtc", "")[:10] or run_id[:10]
            for r in new_rows:
                key = r.get("key")
                if not key:
                    continue
                if key in pool:
                    row = pool[key]
                    row["found_by"] = " ".join(sorted(self._tokens(row) | self._tokens(r)))
                    for f in ("title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by"):
                        if not row.get(f) and r.get(f):
                            row[f] = r[f]
                    if (r.get("seeds") or "").isdigit():
                        row["seeds"] = str(max(int(row.get("seeds") or 0), int(r["seeds"])))
                    merged += 1
                else:
                    row = {f: (r.get(f) or "") for f in POOL_FIELDS}
                    row["decision"] = row["reason"] = ""
                    row["first_seen"] = first_seen
                    entry = ledger.get(key)
                    if entry:
                        row["decision"] = entry["decision"]
                        row["reason"] = entry.get("reason", "") if entry["decision"] == "exclude" else ""
                        filled += 1
                    pool[key] = row
                    added += 1
            self._pool_write(list(pool.values()))
            self.pool_meta_path.write_text(json.dumps(state, indent=1, ensure_ascii=False), encoding="utf-8")
            record = json.loads((self._run_folder(run_id) / "run.json").read_text(encoding="utf-8"))
            result = {"added": added, "merged": merged, "dropped": dropped, "decided": filled, "pool": len(pool)}
            record["merged"] = result
            (self._run_folder(run_id) / "run.json").write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8")
            return result

    def set_decisions(self, changes) -> dict:
        """Record include/maybe/exclude (and an exclusion reason) for records in the pool. Saved in the ledger too."""
        if not isinstance(changes, list) or not changes or len(changes) > 500:
            raise SearchError(400, "send 1 to 500 changes")
        clean = {}
        for change in changes:
            if not isinstance(change, dict) or not isinstance(change.get("key"), str):
                raise SearchError(400, "each change needs a record key")
            decision, reason = change.get("decision", ""), change.get("reason", "")
            if decision not in DECISIONS:
                raise SearchError(400, "decision must be include, maybe, exclude or empty")
            if not isinstance(reason, str) or not REASON_RE.match(reason):
                raise SearchError(400, "reason must be empty or a code from X1 to X6")
            clean[change["key"]] = (decision, reason if decision == "exclude" else "")
        with self._lock:
            rows = self._pool_read()
            by_key = {r["key"]: r for r in rows}
            if [k for k in clean if k not in by_key]:
                raise SearchError(404, "a record is not in the pool")
            for key, (decision, reason) in clean.items():
                by_key[key]["decision"], by_key[key]["reason"] = decision, reason
            self._pool_write(rows)
            self._ledger_update({k: (d, reason, by_key[k]) for k, (d, reason) in clean.items()})
        return {"updated": len(clean)}

    def relevance(self) -> dict:
        """Per query: the share of screened records marked include or maybe, over the pool. One list, so no mixing of runs.
        Snowball tags (SB.*) are left out: they are not queries you can rewrite."""
        stats = {}
        for row in self.pool():
            decision = row.get("decision", "")
            for qid in {t.split(":", 1)[0] for t in self._tokens(row)}:
                if qid.startswith("SB."):
                    continue
                entry = stats.setdefault(qid, {"found": 0, "screened": 0, "include": 0, "maybe": 0, "exclude": 0})
                entry["found"] += 1
                if decision in ("include", "maybe", "exclude"):
                    entry["screened"] += 1
                    entry[decision] += 1
        result = {}
        for qid, entry in stats.items():
            if not entry["screened"]:
                continue
            relevant = entry["include"] + entry["maybe"]
            result[qid] = {**entry, "relevant": relevant, "percent": round(100 * relevant / entry["screened"]),
                           "signal": relevance_signal(entry["screened"], relevant)}
        return {"queries": result, "minScreened": MIN_SCREENED}

    def decisions(self) -> dict:
        """One decision per paper, from the ledger and the pool (include wins over maybe, maybe over exclude)."""
        rank = {"include": 3, "maybe": 2, "exclude": 1}
        best = {k: v["decision"] for k, v in self._ledger_load().items() if v.get("decision") in rank}
        for r in self.pool():
            d = r.get("decision") or ""
            if d in rank and rank[d] > rank.get(best.get(r["key"]), 0):
                best[r["key"]] = d
        return best

    def included(self) -> list:
        """Every paper marked include, once: the seeds for snowballing."""
        out, seen = [], set()
        for r in self.pool():
            if r.get("decision") == "include" and r["key"] not in seen:
                seen.add(r["key"])
                out.append({k: r.get(k, "") for k in ("key", "title", "year", "doi", "arxiv")})
        for key, entry in self._ledger_load().items():
            if entry.get("decision") == "include" and key not in seen:
                seen.add(key)
                out.append({"key": key, **{k: entry.get(k, "") for k in ("title", "year", "doi", "arxiv")}})
        return out

    def known_keys(self) -> set:
        """Everything already in the pool or decided, so alert and snowball runs only show what is new."""
        return {r["key"] for r in self.pool()} | set(self._ledger_load())

    def abstract(self, key: str) -> dict:
        """The abstract of one pool record. Found in a saved response when a database sent it; otherwise asked from OpenAlex
        once and kept in research/abstracts-cache.json."""
        row = next((r for r in self.pool() if r["key"] == key), None)
        if row is None:
            raise SearchError(404, "record not found")
        cache_path = self.research_dir / "abstracts-cache.json"
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.is_file() else {}
        except (OSError, ValueError):
            cache = {}
        if cache.get(key):
            return {"abstract": cache[key], "source": "saved"}
        found, source = "", "run"
        for folder in sorted(self.runs_dir.glob("*/raw")) if self.runs_dir.is_dir() else []:
            for raw in sorted(folder.glob("*.json")):
                try:
                    items = json.loads(raw.read_text(encoding="utf-8")).get("items", [])
                except (OSError, ValueError):
                    continue
                found = next((i["abstract"] for i in items if i.get("abstract") and self.runner.dedup_key(i) == key), "")
                if found:
                    break
            if found:
                break
        if not found:
            source = "openalex"
            try:
                found = self.runner.fetch_abstract(row)
            except Exception as error:
                raise SearchError(502, f"could not reach OpenAlex: {str(error)[:120]}") from error
        if found:
            cache[key] = found
            handle, tmp = tempfile.mkstemp(dir=self.research_dir, prefix=".abstracts-", suffix=".tmp")
            with os.fdopen(handle, "w", encoding="utf-8") as out:
                json.dump(cache, out, ensure_ascii=False)
            os.replace(tmp, cache_path)
        return {"abstract": found, "source": source if found else "none"}

    def _all_query_ids(self) -> list:
        try:
            current = json.loads(self.queries_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        return [q["id"] for t in current.get("topics", []) for q in t.get("queries", [])]

    @staticmethod
    def _is_full_search(meta: dict) -> bool:
        """A run of the queries themselves. Snowball runs and date-limited alert runs only show part of a query's results."""
        return meta.get("kind") != "snowball" and not meta.get("since")

    # ---- carrying screening over between runs ---------------------------------------
    def _query_strings(self, run_id: str) -> dict:
        """{'T1.1:arxiv': the exact string that was searched} from a run's saved responses."""
        folder = self._run_folder(run_id) / "raw"
        out = {}
        for raw in sorted(folder.glob("*.json")) if folder.is_dir() else []:
            try:
                data = json.loads(raw.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if data.get("queryId") and data.get("source") and data.get("query") and data.get("status", "ok") == "ok":   # a failed request says nothing about the query
                out[f"{data['queryId']}:{data['source']}"] = data["query"]
        return out

    # ---- running ---------------------------------------------------------------
    def start(self, topics, sources, limit, since=None) -> dict:
        config = self.config()
        known = {t["id"] for t in config["topics"]}
        if not isinstance(topics, list) or not topics or not all(isinstance(t, str) and t in known for t in topics):
            raise SearchError(400, "choose at least one known topic")
        if not isinstance(sources, list) or not sources or not all(s in API_SOURCES for s in sources) or len(set(sources)) != len(sources):
            raise SearchError(400, "choose arXiv, OpenAlex, Scopus, IEEE Xplore or a mix")
        for source in sources:
            if source in SOURCE_KEYS and not os.environ.get(SOURCE_KEYS[source]):
                raise SearchError(400, f"{API_SOURCES[source]} needs {SOURCE_KEYS[source]} in the .env file")
        if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MAX_LIMIT:
            raise SearchError(400, f"limit must be a whole number from 1 to {MAX_LIMIT}")
        if since not in (None, "") and not (isinstance(since, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", since)):
            raise SearchError(400, "since must be a date like 2026-12-01")
        since = since or None
        expected = sum(len(t["queries"]) for t in config["topics"] if t["id"] in topics) * len(sources)
        with self._lock:
            if self._job.get("state") == "running":
                raise SearchError(409, "a search is already running")
            self._cancel.clear()
            out = self.runner.new_run_dir(self.runs_dir)
            self._job = {"state": "running", "kind": "search", "runId": out.name, "topics": topics, "sources": sources,
                         "limit": limit, "since": since or "", "done": 0, "total": expected, "rows": [], "error": "",
                         "cancelRequested": False}
        thread = threading.Thread(target=self._work, args=(topics, sources, limit, out, since), daemon=True)
        thread.start()
        return self.status()

    def cancel(self) -> dict:
        with self._lock:
            if self._job.get("state") != "running":
                raise SearchError(409, "no search is running")
            self._job["cancelRequested"] = True
        self._cancel.set()
        return self.status()

    def start_snowball(self, direction, per_seed_limit, top_n, keys=None) -> dict:
        if direction not in ("backward", "forward", "both"):
            raise SearchError(400, "direction must be backward, forward or both")
        for name, value, high in (("per-seed limit", per_seed_limit, 200), ("top N", top_n, 500)):
            if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= high:
                raise SearchError(400, f"{name} must be a whole number from 1 to {high}")
        seeds = self.included()
        if keys is not None:
            if not isinstance(keys, list) or not all(isinstance(k, str) for k in keys):
                raise SearchError(400, "keys must be a list of record keys")
            seeds = [r for r in seeds if r["key"] in set(keys)]
        if not seeds:
            raise SearchError(400, "no included papers to start from; mark some records include first")
        if len(seeds) > 200:
            raise SearchError(400, "at most 200 seed papers per snowball run")
        known = self.known_keys()
        steps = len(seeds) * (2 if direction == "both" else 1) + (1 if direction != "forward" else 0)
        with self._lock:
            if self._job.get("state") == "running":
                raise SearchError(409, "a search is already running")
            self._cancel.clear()
            out = self.runner.new_run_dir(self.runs_dir)
            self._job = {"state": "running", "kind": "snowball", "runId": out.name, "topics": ["SB"], "sources": ["openalex"],
                         "limit": per_seed_limit, "done": 0, "total": steps, "rows": [], "error": "", "cancelRequested": False}
        thread = threading.Thread(target=self._work_snowball, args=(seeds, direction, per_seed_limit, top_n, out, known), daemon=True)
        thread.start()
        return self.status()

    def _work_snowball(self, seeds, direction, per_seed_limit, top_n, out, known):
        def on_event(row, done, total):
            with self._lock:
                self._job["done"] = done
                self._job["total"] = max(total, done)
                self._job["rows"].append({k: row[k] for k in ("queryId", "topic", "source", "total", "kept", "status")})
        try:
            meta = self.runner.snowball(seeds, direction, per_seed_limit, top_n, out, on_event=on_event,
                                        cancelled=self._cancel.is_set, known_keys=known)
            try:
                merged = self.merge_run(out.name)
            except Exception as error:
                merged = {"error": str(error)[:200]}
            with self._lock:
                self._job["state"] = "cancelled" if meta["cancelled"] else "done"
                self._job["uniqueRecords"] = meta["uniqueRecords"]
                self._job["merged"] = merged
        except Exception as error:
            with self._lock:
                self._job["state"] = "error"
                self._job["error"] = str(error)[:300]

    def _work(self, topics, sources, limit, out, since=None):
        def on_event(row, done, total):
            with self._lock:
                self._job["done"] = done
                self._job["total"] = total
                self._job["rows"].append({k: row[k] for k in ("queryId", "topic", "source", "total", "kept", "status")})
        try:
            extra = {"since": since, "known_keys": self.known_keys()} if since else {}
            meta = self.runner.execute(topics, sources, limit, out, on_event=on_event, cancelled=self._cancel.is_set,
                                       queries_path=self.queries_path, **extra)
            try:
                merged = self.merge_run(out.name)
            except Exception as error:  # never fail a finished run over this
                merged = {"error": str(error)[:200]}
            with self._lock:
                self._job["state"] = "cancelled" if meta["cancelled"] else "done"
                self._job["uniqueRecords"] = meta["uniqueRecords"]
                self._job["merged"] = merged
        except Exception as error:  # surface any failure in the UI
            with self._lock:
                self._job["state"] = "error"
                self._job["error"] = str(error)[:300]
