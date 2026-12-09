"""Run the literature search queries against open APIs and keep a dated, replicable record.

Reads data/research/search-queries.json (created from templates/ on first use). For each query it asks arXiv and OpenAlex,
stores the raw results, and writes a summary table and a de-duplicated long list.
Standard library only. Needs internet access. Google Scholar, Scopus, IEEE Xplore
and the TU Delft repository have no usable free API: run `--print-strings` and
paste the strings by hand, export CSV files into <run>/manual/, merge them with --merge-manual,
then log the counts in the desk.

Examples:
  python3 scripts/run_search.py --print-strings
  python3 scripts/run_search.py --topics T2,G --sources arxiv,openalex
  OPENALEX_API_KEY=... python3 scripts/run_search.py

The OpenAlex key is optional. Without one the daily budget is small and shared.
Get a free key in your own OpenAlex account. Put `OPENALEX_API_KEY=...` in a `.env` file in the
project folder (see `.env.example`; `.env` is git-ignored), in a `.env` inside your data folder, or in your shell environment.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("WORKBENCH_DATA_DIR") or ROOT / "data")
RESEARCH = DATA / "research"          # personal, git-ignored: queries, protocol and dated runs
QUERIES = RESEARCH / "search-queries.json"
ATOM = {"a": "http://www.w3.org/2005/Atom", "os": "http://a9.com/-/spec/opensearch/1.1/",
        "ax": "http://arxiv.org/schemas/atom"}
USER_AGENT = "thesis-workbench-literature-search/1.0"
ARXIV_DELAY = 3.2  # arXiv's terms of use: at most one request every three seconds, one connection at a time
ARXIV_COOLDOWN_HOURS = 6   # after a refusal (403 or 429) arXiv is left alone this long. Its terms give no unblock time
ARXIV_TERMS = "https://info.arxiv.org/help/api/tou.html"
STATE_DIR: Path | None = None   # where the arXiv pacing and cooldown files live (set by execute, default research/)


def _arxiv_files() -> tuple[Path, Path]:
    base = STATE_DIR or RESEARCH
    return base / "arxiv-last-request.txt", base / "arxiv-cooldown.json"


def arxiv_cooldown() -> dict | None:
    """The cooldown record if arXiv refused us recently and the wait is not over, else None."""
    _, path = _arxiv_files()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if float(data.get("until", 0)) > time.time() else None


def arxiv_set_cooldown(code: int, hours: float = ARXIV_COOLDOWN_HOURS) -> None:
    _, path = _arxiv_files()
    path.parent.mkdir(parents=True, exist_ok=True)
    now = time.time()
    path.write_text(json.dumps({"until": now + hours * 3600, "code": code,
                                "at": dt.datetime.fromtimestamp(now).isoformat(timespec="seconds")}), encoding="utf-8")


def arxiv_clear_cooldown() -> None:
    _, path = _arxiv_files()
    try:
        path.unlink()
    except OSError:
        pass


def arxiv_fetch(url: str) -> bytes:
    """Every arXiv request goes through here: one at a time, at least ARXIV_DELAY seconds after the previous one (also
    across restarts, through a timestamp file), and never retried after a refusal. A 403 or 429 starts a cooldown."""
    cooling = arxiv_cooldown()
    if cooling:
        raise RuntimeError(f"arXiv refused requests at {cooling['at']} (HTTP {cooling['code']}), so it is left alone until "
                           f"{dt.datetime.fromtimestamp(float(cooling['until'])).strftime('%d %b %H:%M')}. Terms: {ARXIV_TERMS}")
    stamp, _ = _arxiv_files()
    try:
        wait = ARXIV_DELAY - (time.time() - float(stamp.read_text()))
    except (OSError, ValueError):
        wait = 0.0
    if wait > 0:
        time.sleep(wait)
    stamp.parent.mkdir(parents=True, exist_ok=True)
    stamp.write_text(str(time.time()))
    try:
        return fetch(url, tries=1)
    except urllib.error.HTTPError as error:
        if error.code in (403, 429):
            arxiv_set_cooldown(error.code)
        raise



def ensure_research_files() -> None:
    """On first use, copy the shipped query and protocol templates into the personal data folder."""
    RESEARCH.mkdir(parents=True, exist_ok=True)
    for name in ("search-queries.json", "search-protocol.md"):
        target, template = RESEARCH / name, ROOT / "templates" / name
        if not target.exists() and template.is_file():
            target.write_bytes(template.read_bytes())


def load_dotenv(path: Path = ROOT / ".env") -> None:
    """Read KEY=value lines from .env into the environment. A variable already set wins.
    The file is git-ignored. It never goes into search records."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, _, value = line.partition("=")
        name = name.strip().removeprefix("export ").strip()
        value = value.strip().strip("'\"")
        if name and name not in os.environ:
            os.environ[name] = value


def quote(term: str) -> str:
    return f'"{term}"'


def boolean(groups, wrap=lambda t: quote(t)) -> str:
    parts = []
    for group in groups:
        terms = [wrap(t) for t in group]
        parts.append(terms[0] if len(terms) == 1 else "(" + " OR ".join(terms) + ")")
    return " AND ".join(parts)


def strings_for(query: dict) -> dict:
    groups = query["groups"]
    plain = boolean(groups)
    return {
        "openalex": plain,
        "arxiv": boolean(groups, lambda t: f'all:"{t}"'),
        "scholar": plain,
        "scopus": f"TITLE-ABS-KEY({plain})",
        "ieee": plain,
        "dimensions": plain,
        "lens": f"(title:({plain}) OR abstract:({plain}))",
    }


def fetch(url: str, tries: int = 4, headers: dict | None = None) -> bytes:
    delay = 5.0
    for attempt in range(tries):
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code in (429, 500, 502, 503) and attempt < tries - 1:
                time.sleep(delay)
                delay *= 2
                continue
            raise
        except urllib.error.URLError:
            if attempt < tries - 1:
                time.sleep(delay)
                delay *= 2
                continue
            raise
    raise RuntimeError("unreachable")


def abstract_from_inverted(index) -> str:
    """OpenAlex sends abstracts as {word: [positions]}. Put the words back in order."""
    if not index:
        return ""
    words = {}
    for word, positions in index.items():
        for position in positions:
            words[position] = word
    return " ".join(words[i] for i in sorted(words))


def valid_date(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value))


ARXIV_PAGE = 500            # records per arXiv request when a search takes more than one page


def run_arxiv(query: dict, limit: int, since: str | None = None) -> dict:
    search = strings_for(query)["arxiv"]
    if since:
        search = f"({search}) AND submittedDate:[{since.replace('-', '')}0000 TO 209912312359]"
    items, total, start, first_url = [], 0, 0, ""
    while len(items) < limit:
        params = {"search_query": search, "start": start, "max_results": min(ARXIV_PAGE, limit - len(items)), "sortBy": "relevance"}
        url = "https://export.arxiv.org/api/query?" + urllib.parse.urlencode(params)
        first_url = first_url or url
        root = ET.fromstring(arxiv_fetch(url))
        total = int(root.findtext("os:totalResults", default="0", namespaces=ATOM))
        entries = root.findall("a:entry", ATOM)
        for entry in entries:
            link = entry.findtext("a:id", default="", namespaces=ATOM)
            arxiv_id = re.sub(r"v\d+$", "", link.rsplit("/abs/", 1)[-1])
            items.append({
                "title": " ".join((entry.findtext("a:title", default="", namespaces=ATOM)).split()),
                "authors": [a.findtext("a:name", default="", namespaces=ATOM) for a in entry.findall("a:author", ATOM)],
                "year": (entry.findtext("a:published", default="", namespaces=ATOM) or "")[:4],
                "venue": "arXiv",
                "doi": (entry.findtext("ax:doi", default="", namespaces=ATOM) or "").lower(),
                "arxiv": arxiv_id,
                "url": link,
                "abstract": " ".join((entry.findtext("a:summary", default="", namespaces=ATOM)).split()),
                "cited_by": None,
            })
        start += len(entries)
        if not entries or start >= total:
            break
    return {"url": first_url, "query": search, "total": total, "items": items[:limit]}


def run_openalex(query: dict, limit: int, since: str | None = None) -> dict:
    search = strings_for(query)["openalex"]
    flt = f"title_and_abstract.search:{search}" + (f",from_publication_date:{since}" if since else "")
    key = os.environ.get("OPENALEX_API_KEY")
    items, total, page, first_url = [], 0, 1, ""
    limit = min(limit, 10000)    # OpenAlex basic paging stops at 10,000 records
    while len(items) < limit:
        params = {"filter": flt, "per-page": min(200, limit - len(items)), "page": page, "sort": "relevance_score:desc", "select": OA_SELECT}
        if key:
            params["api_key"] = key
        url = "https://api.openalex.org/works?" + urllib.parse.urlencode(params)
        first_url = first_url or url
        data = json.loads(fetch(url))
        total = (data.get("meta") or {}).get("count", 0)
        results = data.get("results", [])
        for work in results:
            source = ((work.get("primary_location") or {}).get("source") or {}).get("display_name") or ""
            doi = (work.get("doi") or "").replace("https://doi.org/", "").lower()
            items.append({
                "title": " ".join((work.get("title") or "").split()),
                "authors": [(a.get("author") or {}).get("display_name", "") for a in (work.get("authorships") or [])][:8],
                "year": str(work.get("publication_year") or ""),
                "venue": source,
                "doi": doi,
                "arxiv": "",
                "url": work.get("doi") or work.get("id") or "",
                "abstract": abstract_from_inverted(work.get("abstract_inverted_index")),
                "cited_by": work.get("cited_by_count"),
                "type": work.get("type") or "",
            })
        if not results or len(items) >= total:
            break
        page += 1
        time.sleep(0.2)
    # Never write the key into the record.
    safe_url = re.sub(r"api_key=[^&]+", "api_key=REDACTED", first_url)
    return {"url": safe_url, "query": search, "total": total, "items": items[:limit]}


SCOPUS_PAGE = 25            # the STANDARD view returns at most 25 records per request


def run_scopus(query: dict, limit: int, since: str | None = None) -> dict:
    """Elsevier's Scopus Search API (STANDARD view: no abstracts, first author only). Needs SCOPUS_API_KEY and an
    institutional network or token. The key goes in a header, never into the URL or the saved record. since keeps
    records added to Scopus after that date."""
    key = os.environ.get("SCOPUS_API_KEY")
    if not key:
        raise RuntimeError("SCOPUS_API_KEY is not set. Put it in the .env file next to your data.")
    search = strings_for(query)["scopus"]
    if since:
        search = f"({search}) AND ORIG-LOAD-DATE AFT {since.replace('-', '')}"
    items, total, start = [], 0, 0
    while len(items) < limit:
        params = {"query": search, "count": min(SCOPUS_PAGE, limit - len(items)), "start": start, "view": "STANDARD"}
        url = "https://api.elsevier.com/content/search/scopus?" + urllib.parse.urlencode(params)
        try:
            data = json.loads(fetch(url, headers={"X-ELS-APIKey": key, "Accept": "application/json"}))
        except urllib.error.HTTPError as error:
            detail = ""
            try:
                detail = json.loads(error.read()).get("service-error", {}).get("status", {}).get("statusText", "")
            except Exception:
                pass
            raise RuntimeError(f"Scopus refused the request (HTTP {error.code}). {detail} "
                               "Check the key and that you are on the TU Delft network or VPN.") from error
        results = data.get("search-results", {})
        total = int(results.get("opensearch:totalResults") or 0)
        entries = [e for e in results.get("entry", []) if e.get("dc:title")]   # a no-hit answer is one entry with an error
        for entry in entries:
            doi = (entry.get("prism:doi") or "").lower()
            link = next((l.get("@href") for l in entry.get("link", []) if l.get("@ref") == "scopus"), "")
            items.append({
                "title": " ".join(entry["dc:title"].split()),
                "authors": [entry["dc:creator"]] if entry.get("dc:creator") else [],
                "year": (entry.get("prism:coverDate") or "")[:4],
                "venue": entry.get("prism:publicationName") or "",
                "doi": doi, "arxiv": "",
                "url": f"https://doi.org/{doi}" if doi else link,
                "abstract": "",
                "cited_by": int(entry["citedby-count"]) if str(entry.get("citedby-count", "")).isdigit() else None,
                "type": entry.get("subtypeDescription") or "",
            })
        start += SCOPUS_PAGE
        if not entries or start >= total:
            break
        time.sleep(0.2)
    return {"url": "https://api.elsevier.com/content/search/scopus (key in header)", "query": search, "total": total, "items": items[:limit]}


IEEE_PAGE = 200             # the IEEE Xplore API returns at most 200 records per request


def run_ieee(query: dict, limit: int, since: str | None = None) -> dict:
    """IEEE Xplore metadata API (developer.ieee.org). Needs IEEE_API_KEY. The key travels in the URL, so the saved record
    holds a redacted copy. since keeps records from that year on (the API filters by year only). Abstracts are included."""
    key = os.environ.get("IEEE_API_KEY")
    if not key:
        raise RuntimeError("IEEE_API_KEY is not set. Put it in the .env file next to your data.")
    search = strings_for(query)["ieee"]
    items, total, start = [], 0, 1
    safe_url = ""
    while len(items) < limit:
        params = {"apikey": key, "format": "json", "querytext": search, "max_records": min(IEEE_PAGE, limit - len(items)),
                  "start_record": start}
        if since:
            params["start_year"] = since[:4]
        url = "https://ieeexploreapi.ieee.org/api/v1/search/articles?" + urllib.parse.urlencode(params)
        safe_url = re.sub(r"apikey=[^&]+", "apikey=REDACTED", url)
        try:
            data = json.loads(fetch(url))
        except urllib.error.HTTPError as error:
            try:
                detail = re.sub(r"<[^>]+>", " ", error.read().decode("utf-8", "ignore"))
                detail = " ".join(detail.replace(key, "<key>").split())[:120]
            except Exception:
                detail = ""
            raise RuntimeError(f"IEEE Xplore refused the request (HTTP {error.code}{': ' + detail if detail else ''}). "
                               "A new key must be activated by IEEE first. Also check the daily quota.") from error
        total = int(data.get("total_records") or 0)
        articles = data.get("articles") or []
        for art in articles:
            if not art.get("title"):
                continue
            authors = [a.get("full_name", "") for a in (art.get("authors") or {}).get("authors", []) if a.get("full_name")][:8]
            doi = (art.get("doi") or "").lower()
            cited = art.get("citing_paper_count")
            items.append({
                "title": " ".join(art["title"].split()),
                "authors": authors,
                "year": str(art.get("publication_year") or ""),
                "venue": art.get("publication_title") or "",
                "doi": doi, "arxiv": "",
                "url": f"https://doi.org/{doi}" if doi else art.get("html_url", ""),
                "abstract": " ".join((art.get("abstract") or "").split()),
                "cited_by": int(cited) if str(cited or "").isdigit() else None,
                "type": art.get("content_type") or "",
            })
        start += len(articles) or IEEE_PAGE
        if not articles or len(items) >= total:
            break
        time.sleep(0.3)
    return {"url": safe_url, "query": search, "total": total, "items": items[:limit]}


OA_SELECT = "id,doi,title,publication_year,cited_by_count,type,primary_location,authorships,abstract_inverted_index"
RUNNERS = {"arxiv": run_arxiv, "openalex": run_openalex, "scopus": run_scopus, "ieee": run_ieee}


def spreadsheet_safe_arxiv(arxiv_id: str) -> str:
    """Spreadsheets read 2411.09020 as a number and drop the trailing zero. The prefix keeps it text.
    Readers strip it again (see strip_arxiv_prefix)."""
    return f"arXiv:{arxiv_id}" if arxiv_id else ""


def strip_arxiv_prefix(value: str) -> str:
    return re.sub(r"^arxiv:\s*", "", value or "", flags=re.IGNORECASE)


def norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()


def dedup_key(item: dict) -> str:
    """One record per work. The same paper appears under different ids in arXiv and OpenAlex,
    so the normalised title is the key; ids are merged into the record."""
    return "title:" + norm_title(item["title"])


def merge_manual(run_dir: Path) -> int:
    """Merge manual exports (Scopus, IEEE Xplore, Google Scholar via a reference manager) into long-list.csv.

    Put CSV exports in <run_dir>/manual/ named <queryId>-<source>.csv, for example T2.1-scopus.csv.
    Scopus CSV columns (Title, Authors, Year, Source title, DOI, Cited by, Link, Abstract) are recognised;
    other CSV files work if they use similar column names. Existing decisions and reasons are kept."""
    list_path = run_dir / "long-list.csv"
    if not list_path.is_file():
        print(f"{list_path} not found. Run the script for this date first, or pass --out.", file=sys.stderr)
        return 2
    with list_path.open(newline="", encoding="utf-8-sig") as handle:
        existing = list(csv.DictReader(handle))
    records = {norm_title(r["title"]): r for r in existing}
    added = merged = 0
    manual_dir = run_dir / "manual"
    files = sorted(manual_dir.glob("*.csv")) if manual_dir.is_dir() else []
    if not files:
        print(f"No CSV files in {manual_dir}.", file=sys.stderr)
        return 2
    for file in files:
        tag = file.stem  # for example T2.1-scopus
        with file.open(newline="", encoding="utf-8-sig") as handle:
            for row in csv.DictReader(handle):
                low = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
                title = low.get("title") or low.get("document title") or low.get("article title") or ""
                if not title:
                    continue
                key = norm_title(title)
                found = tag.replace("-", ":", 1)
                doi = (low.get("doi") or "").lower().replace("https://doi.org/", "")
                if key in records:
                    rec = records[key]
                    if found not in rec["found_by"].split():
                        rec["found_by"] = (rec["found_by"] + " " + found).strip()
                    for field, value in (("doi", doi), ("venue", low.get("source title") or low.get("publication title") or ""),
                                         ("cited_by", low.get("cited by") or "")):
                        if not rec.get(field) and value:
                            rec[field] = value
                    merged += 1
                else:
                    records[key] = {"key": "title:" + key, "title": " ".join(title.split()),
                                    "authors": (low.get("authors") or "").replace(",", ";"),
                                    "year": low.get("year") or (low.get("publication year") or ""),
                                    "venue": low.get("source title") or low.get("publication title") or "",
                                    "doi": doi, "arxiv": "", "url": low.get("link") or low.get("pdf link") or "",
                                    "cited_by": low.get("cited by") or "", "found_by": found, "decision": "", "reason": ""}
                    added += 1
    fields = ["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason"]
    with list_path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore", quoting=csv.QUOTE_ALL)
        writer.writeheader()
        for rec in sorted(records.values(), key=lambda r: (-len(r["found_by"].split()), r["title"])):
            writer.writerow(rec)
    print(f"Merged {len(files)} file(s) into {list_path}: {added} new records, {merged} already known. Total {len(records)}.")
    return 0


def new_run_dir(base: Path | None = None) -> Path:
    """A fresh folder for each run, so a second run never overwrites a dated record."""
    base = base or RESEARCH / "search-runs"
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d_%H%M%S")
    out = base / stamp
    suffix = 1
    while out.exists():
        suffix += 1
        out = base / f"{stamp}-{suffix}"
    return out


def execute(topic_ids, sources, limit, out=None, on_event=None, cancelled=None, queries_path=None, since=None, known_keys=None) -> dict:
    """Run the queries of the given topics against the given sources and write the run folder.

    on_event(row, done, total) is called after each query and source. cancelled() may return True to stop
    early; the files written so far are kept and the run is marked cancelled. Returns the run metadata,
    which is also saved as run.json.

    since ("YYYY-MM-DD") keeps only records published on or after that date, like a search alert you run by hand.
    known_keys is a set of keys from earlier runs: records already seen are left out of the new long list."""
    if since is not None and not valid_date(since):
        raise ValueError("since must be a date like 2026-12-01")
    if queries_path is None:
        ensure_research_files()
    doc = json.loads((queries_path or QUERIES).read_text(encoding="utf-8"))
    wanted = set(topic_ids)
    topics = [t for t in doc["topics"] if not wanted or t["id"] in wanted]
    load_dotenv()
    load_dotenv(DATA / ".env")
    started = dt.datetime.now(dt.timezone.utc)
    out = Path(out) if out else new_run_dir()
    raw_dir = out / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    total = sum(len(t["queries"]) for t in topics) * len(sources)
    global STATE_DIR
    STATE_DIR = Path(queries_path).parent if queries_path else None
    rows, long_list, stopped = [], {}, False
    for topic in topics:
        for query in topic["queries"]:
            for source in sources:
                if cancelled and cancelled():
                    stopped = True
                    break
                retrieved = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
                try:
                    result = RUNNERS[source](query, limit, since=since) if since else RUNNERS[source](query, limit)
                    status = "ok"
                except Exception as error:  # keep going; the summary shows the failure
                    result = {"url": "", "query": strings_for(query)[source], "total": None, "items": []}
                    status = f"error: {error}"
                record = {"queryId": query["id"], "topic": topic["id"], "source": source, "retrievedAtUtc": retrieved,
                          "status": status, **result}
                (raw_dir / f"{query['id']}-{source}.json").write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8")
                row = {"queryId": query["id"], "topic": topic["id"], "source": source, "query": result["query"],
                       "total": result["total"], "kept": len(result["items"]), "retrievedAtUtc": retrieved, "status": status}
                rows.append(row)
                for item in result["items"]:
                    entry = long_list.setdefault(dedup_key(item), {**item, "found_by": []})
                    entry["found_by"].append(f"{query['id']}:{source}")
                    if not entry.get("abstract") and item.get("abstract"):
                        entry["abstract"] = item["abstract"]
                    for field in ("doi", "arxiv", "venue"):
                        if not entry.get(field) and item.get(field):
                            entry[field] = item[field]
                    if entry.get("venue") == "arXiv" and item.get("venue") not in ("", "arXiv", None):
                        entry["venue"] = item["venue"]
                    if entry.get("cited_by") is None and item.get("cited_by") is not None:
                        entry["cited_by"] = item["cited_by"]
                if on_event:
                    on_event(row, len(rows), total)
            if stopped:
                break
        if stopped:
            break

    skipped = 0
    if known_keys:
        for key in [k for k in long_list if k in known_keys]:
            del long_list[key]
            skipped += 1
    finished = dt.datetime.now(dt.timezone.utc)
    lines = ["| Query | Topic | Source | Total hits | Kept | Retrieved (UTC) | Status |", "|---|---|---|---:|---:|---|---|"]
    lines += [f"| {r['queryId']} | {r['topic']} | {r['source']} | {r['total'] if r['total'] is not None else ''} | {r['kept']} | {r['retrievedAtUtc']} | {r['status']} |" for r in rows]
    header = (f"# Search run {started.date()}\n\nRun by `scripts/run_search.py` from `search-queries.json`.\n"
              f"Sources: {', '.join(sources)}. Kept per query and source: {limit}. Total hits are the database's own count.\n"
              f"{'This run was cancelled before all queries finished.' + chr(10) if stopped else ''}"
              f"{'Only records published since ' + since + '.' + chr(10) if since else ''}"
              f"{str(skipped) + ' records already in earlier runs were left out.' + chr(10) if known_keys else ''}"
              f"Long list: {len(long_list)} unique records after de-duplication by normalised title (ids merged).\n\n")
    (out / "summary.md").write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
    # UTF-8 with a byte-order mark so Excel and LibreOffice read accents and dashes correctly.
    with (out / "long-list.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        # Quote every field. Authors are joined with semicolons, which a spreadsheet that treats ; as a
        # separator would otherwise split into extra columns and shift year, venue and the rest.
        writer = csv.writer(handle, quoting=csv.QUOTE_ALL)
        writer.writerow(["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason"])
        for key, item in sorted(long_list.items(), key=lambda kv: (-len(kv[1]["found_by"]), kv[1]["title"])):
            writer.writerow([key, item["title"], "; ".join(item["authors"]), item["year"], item["venue"], item["doi"],
                             spreadsheet_safe_arxiv(item["arxiv"]), item["url"], item["cited_by"] if item["cited_by"] is not None else "",
                             " ".join(item["found_by"]), "", ""])
    meta = {"id": out.name, "dir": str(out), "startedUtc": started.isoformat(timespec="seconds"),
            "finishedUtc": finished.isoformat(timespec="seconds"), "topics": [t["id"] for t in topics], "sources": list(sources),
            "limit": limit, "queries": len(rows), "expected": total, "cancelled": stopped, "uniqueRecords": len(long_list), "since": since or "", "skippedKnown": skipped,
            "openalexKey": bool(os.environ.get("OPENALEX_API_KEY")), "scopusKey": bool(os.environ.get("SCOPUS_API_KEY")), "ieeeKey": bool(os.environ.get("IEEE_API_KEY")), "rows": rows}
    (out / "run.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    return meta


# ---- abstracts and snowballing (OpenAlex) -------------------------------------------------
def oa_json(path: str, params: dict | None = None) -> dict:
    """One OpenAlex request. The key is added here and never returned. Tests replace this function."""
    params = dict(params or {})
    key = os.environ.get("OPENALEX_API_KEY")
    if key:
        params["api_key"] = key
    query = urllib.parse.urlencode(params, safe=":|,")
    return json.loads(fetch(f"https://api.openalex.org/{path}" + (f"?{query}" if query else "")))


def oa_short(identifier: str) -> str:
    return (identifier or "").rsplit("/", 1)[-1]


def work_item(work: dict) -> dict:
    source = ((work.get("primary_location") or {}).get("source") or {}).get("display_name") or ""
    doi = (work.get("doi") or "").replace("https://doi.org/", "").lower()
    return {
        "title": " ".join((work.get("title") or "").split()),
        "authors": [(a.get("author") or {}).get("display_name", "") for a in (work.get("authorships") or [])][:8],
        "year": str(work.get("publication_year") or ""),
        "venue": source, "doi": doi, "arxiv": "",
        "url": work.get("doi") or work.get("id") or "",
        "abstract": abstract_from_inverted(work.get("abstract_inverted_index")),
        "cited_by": work.get("cited_by_count"),
        "openalex": oa_short(work.get("id") or ""),
    }


def resolve_work(record: dict, select: str = "id,doi,title,referenced_works,abstract_inverted_index") -> dict | None:
    """Find the OpenAlex work for a long-list record: by DOI, then by arXiv id, then by exact title."""
    doi = (record.get("doi") or "").strip().lower().replace("https://doi.org/", "")
    arxiv = re.sub(r"^arxiv:", "", (record.get("arxiv") or "").strip(), flags=re.I)
    arxiv = re.sub(r"v\d+$", "", arxiv)
    tries = []
    if doi:
        tries.append(f"works/doi:{doi}")
    if arxiv:
        tries.append(f"works/doi:10.48550/arxiv.{arxiv.lower()}")
    for path in tries:
        try:
            return oa_json(path, {"select": select})
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
    title = (record.get("title") or "").strip()
    if title:
        data = oa_json("works", {"search": title, "per-page": 1, "select": select})
        for work in data.get("results", []):
            if norm_title(work.get("title") or "") == norm_title(title):
                return work
    return None


def fetch_abstract(record: dict) -> str:
    work = resolve_work(record)
    return abstract_from_inverted((work or {}).get("abstract_inverted_index"))


def snowball(seeds, direction="both", per_seed_limit=100, top_n=150, out=None, on_event=None, cancelled=None,
             known_keys=None) -> dict:
    """Backward (references) and forward (citing papers) snowballing from seed records.

    Candidates are ranked by how many of the seeds they are linked to: a work referenced by many of your included
    papers is probably foundational. Writes a run folder in the same format as a search run, so the same screening
    screen reads it. Query ids are SB.b (backward) and SB.f (forward)."""
    if direction not in ("backward", "forward", "both"):
        raise ValueError("direction must be backward, forward or both")
    load_dotenv()
    load_dotenv(DATA / ".env")
    started = dt.datetime.now(dt.timezone.utc)
    out = Path(out) if out else new_run_dir()
    raw_dir = out / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    steps = len(seeds) * (2 if direction == "both" else 1) + (1 if direction in ("backward", "both") else 0)
    rows, resolved, back_count, back_seen = [], [], {}, set()
    fwd_items, fwd_count = {}, {}
    stopped, unresolved = False, []

    def emit(row):
        rows.append(row)
        if on_event:
            on_event(row, len(rows), steps)

    for seed in seeds:
        if cancelled and cancelled():
            stopped = True
            break
        work, problem = None, ""
        try:
            work = resolve_work(seed)
        except Exception as error:  # one bad seed must not stop the run
            problem = f" ({error})"
        if not work:
            unresolved.append(f"{seed.get('title', '')[:60]}{problem}")
            emit({"queryId": "SB.b", "topic": "SB", "source": "openalex", "total": None, "kept": 0, "status": "seed not found"})
            continue
        wid = oa_short(work.get("id") or "")
        resolved.append({"key": seed.get("key", ""), "title": seed.get("title", ""), "openalex": wid})
        if direction in ("backward", "both"):
            refs = [oa_short(r) for r in work.get("referenced_works") or []]
            for ref in set(refs):
                back_count[ref] = back_count.get(ref, 0) + 1
            emit({"queryId": "SB.b", "topic": "SB", "source": "openalex", "total": len(refs), "kept": len(refs), "status": "ok"})
        if direction in ("forward", "both"):
            if cancelled and cancelled():
                stopped = True
                break
            try:
                data = oa_json("works", {"filter": f"cites:{wid}", "per-page": min(per_seed_limit, 200),
                                         "sort": "cited_by_count:desc", "select": OA_SELECT})
                status = "ok"
            except Exception as error:
                data, status = {"results": [], "meta": {"count": 0}}, f"error: {error}"
            for citing in data.get("results", []):
                item = work_item(citing)
                key = dedup_key(item)
                fwd_items.setdefault(key, item)
                fwd_count[key] = fwd_count.get(key, 0) + 1
            emit({"queryId": "SB.f", "topic": "SB", "source": "openalex", "total": (data.get("meta") or {}).get("count", 0),
                  "kept": len(data.get("results", [])), "status": status})
        time.sleep(0.15)

    seed_ids = {r["openalex"] for r in resolved}
    candidates = {}   # key -> [item, seeds, tokens]
    if direction in ("backward", "both") and back_count and not stopped:
        wanted = [w for w, _ in sorted(back_count.items(), key=lambda kv: -kv[1]) if w not in seed_ids]
        wanted = wanted[:max(1, top_n)]
        for start in range(0, len(wanted), 50):
            if cancelled and cancelled():
                stopped = True
                break
            chunk = wanted[start:start + 50]
            data = oa_json("works", {"filter": "openalex:" + "|".join(chunk), "per-page": 50, "select": OA_SELECT})
            for work in data.get("results", []):
                item = work_item(work)
                if not item["title"]:
                    continue
                candidates[dedup_key(item)] = [item, back_count.get(oa_short(work.get("id") or ""), 1), {"SB.b:openalex"}]
        emit({"queryId": "SB.b", "topic": "SB", "source": "openalex", "total": len(back_count), "kept": len(candidates), "status": "ok"})
    for key, item in fwd_items.items():
        if item.get("openalex") in seed_ids:
            continue
        entry = candidates.get(key)
        if entry:
            entry[1] += fwd_count[key]
            entry[2].add("SB.f:openalex")
        else:
            candidates[key] = [item, fwd_count[key], {"SB.f:openalex"}]

    skipped = 0
    if known_keys:
        for key in [k for k in candidates if k in known_keys]:
            del candidates[key]
            skipped += 1
    finished = dt.datetime.now(dt.timezone.utc)
    (raw_dir / "seeds.json").write_text(json.dumps({"direction": direction, "resolved": resolved, "unresolved": unresolved}, indent=1, ensure_ascii=False), encoding="utf-8")
    lines = ["| Step | Total | Kept | Status |", "|---|---:|---:|---|"]
    lines += [f"| {r['queryId']} | {r['total'] if r['total'] is not None else ''} | {r['kept']} | {r['status']} |" for r in rows]
    header = (f"# Snowball run {started.date()}\n\nSeeds: {len(seeds)} included papers ({len(resolved)} found in OpenAlex). "
              f"Direction: {direction}. Forward limit per seed: {per_seed_limit}. Backward: top {top_n} by seed count.\n"
              f"{'This run was cancelled before it finished.' + chr(10) if stopped else ''}"
              f"{str(skipped) + ' records already in earlier runs were left out.' + chr(10) if known_keys else ''}"
              f"Candidates: {len(candidates)}. The seeds column counts how many of your seeds each candidate is linked to "
              f"(SB.b: referenced by them, SB.f: cites them).\n\n")
    (out / "summary.md").write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
    with (out / "long-list.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle, quoting=csv.QUOTE_ALL)
        writer.writerow(["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason", "seeds"])
        ranked = sorted(candidates.items(), key=lambda kv: (-kv[1][1], -(kv[1][0].get("cited_by") or 0), kv[1][0]["title"]))
        for key, (item, count, tokens) in ranked:
            writer.writerow([key, item["title"], "; ".join(item["authors"]), item["year"], item["venue"], item["doi"], "",
                             item["url"], item["cited_by"] if item["cited_by"] is not None else "", " ".join(sorted(tokens)), "", "", count])
    meta = {"id": out.name, "dir": str(out), "startedUtc": started.isoformat(timespec="seconds"),
            "finishedUtc": finished.isoformat(timespec="seconds"), "topics": ["SB"], "sources": ["openalex"],
            "limit": per_seed_limit, "queries": len(rows), "expected": steps, "cancelled": stopped,
            "uniqueRecords": len(candidates), "kind": "snowball", "direction": direction, "seeds": len(seeds),
            "seedsFound": len(resolved), "skippedKnown": skipped, "rows": rows}
    (out / "run.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    return meta


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--topics", default="", help="comma-separated topic ids, for example T2,G (default: all)")
    parser.add_argument("--sources", default="arxiv,openalex", help="comma-separated: arxiv, openalex, scopus (needs SCOPUS_API_KEY), ieee (needs IEEE_API_KEY)")
    parser.add_argument("--limit", type=int, default=50, help="results kept per query and source (default 50)")
    parser.add_argument("--out", default="", help="output folder (default data/research/search-runs/<UTC date_time>)")
    parser.add_argument("--merge-manual", metavar="RUN_DIR", default="",
                        help="merge CSV exports from RUN_DIR/manual/ into RUN_DIR/long-list.csv and exit")
    parser.add_argument("--print-strings", action="store_true", help="print the query strings for manual databases and exit")
    args = parser.parse_args(argv)
    load_dotenv()
    load_dotenv(DATA / ".env")
    ensure_research_files()
    if args.merge_manual:
        return merge_manual(Path(args.merge_manual))

    doc = json.loads(QUERIES.read_text(encoding="utf-8"))
    wanted = {t.strip() for t in args.topics.split(",") if t.strip()}
    topics = [t for t in doc["topics"] if not wanted or t["id"] in wanted]
    if not topics:
        print("No topic matches --topics.", file=sys.stderr)
        return 2

    if args.print_strings:
        for topic in topics:
            print(f"\n## {topic['id']} {topic['name']}")
            for query in topic["queries"]:
                s = strings_for(query)
                print(f"\n{query['id']}\n  Scholar / IEEE: {s['scholar']}\n  Scopus:         {s['scopus']}")
        return 0

    sources = [s.strip() for s in args.sources.split(",") if s.strip()]
    for source in sources:
        if source not in RUNNERS:
            print(f"Unknown source {source!r}.", file=sys.stderr)
            return 2
    out = Path(args.out) if args.out else None

    def show(row, done, total):
        print(f"{row['queryId']:6} {row['source']:9} hits={row['total']!s:>8} kept={row['kept']:3} {row['status']}", flush=True)

    meta = execute([t["id"] for t in topics], sources, args.limit, out, on_event=show)
    print(f"\nWrote {meta['dir']}/summary.md and long-list.csv ({meta['uniqueRecords']} unique records).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
