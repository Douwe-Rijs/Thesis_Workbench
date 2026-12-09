import http.client
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

import server
from search_service import SearchError, SearchService

QUERIES = {"version": "1.0", "protocolDate": "2026-11-30", "topics": [
    {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [
        {"id": "T1.1", "groups": [["a", "b"], ["c"]]}, {"id": "T1.2", "groups": [["d"]]}]},
    {"id": "T2", "name": "Two", "purpose": "p", "rq": "RQ2", "queries": [{"id": "T2.1", "groups": [["e"]]}]},
]}


class FakeRunner:
    """Stands in for scripts/run_search.py so the tests never touch the network."""
    def __init__(self, gate=None):
        self.gate = gate

    def load_dotenv(self, path=None):
        pass

    def strings_for(self, query):
        return {"openalex": "oa:" + str(query["groups"]), "arxiv": "ax", "scholar": "gs", "scopus": "sc", "ieee": "ie"}

    def new_run_dir(self, base):
        out = Path(base) / "2026-12-01_090000"
        n = 1
        while out.exists():
            n += 1
            out = Path(base) / f"2026-12-01_090000-{n}"
        return out

    def execute(self, topics, sources, limit, out, on_event=None, cancelled=None, queries_path=None):
        out.mkdir(parents=True)
        rows, stopped = [], False
        doc = json.loads(Path(queries_path).read_text())
        for topic in doc["topics"]:
            if topic["id"] not in topics:
                continue
            for query in topic["queries"]:
                for source in sources:
                    if self.gate:
                        self.gate.wait(5)
                    if cancelled and cancelled():
                        stopped = True
                        break
                    row = {"queryId": query["id"], "topic": topic["id"], "source": source, "query": "q", "total": 7,
                           "kept": 3, "retrievedAtUtc": "2026-12-01T09:00:00+00:00", "status": "ok"}
                    rows.append(row)
                    if on_event:
                        on_event(row, len(rows), 99)
        (out / "long-list.csv").write_text("key,title\ntitle:x,X\n", encoding="utf-8")
        meta = {"id": out.name, "dir": str(out), "startedUtc": "s", "finishedUtc": "f", "topics": topics, "sources": sources,
                "limit": limit, "queries": len(rows), "expected": 99, "cancelled": stopped, "uniqueRecords": 1,
                "openalexKey": False, "rows": rows}
        (out / "run.json").write_text(json.dumps(meta), encoding="utf-8")
        return meta


def wait_for(service, states, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        if service.status()["state"] in states:
            return service.status()
        time.sleep(0.02)
    raise AssertionError(f"state stayed {service.status()['state']}")


class SearchServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.research = Path(self.tmp.name)
        (self.research / "search-queries.json").write_text(json.dumps(QUERIES), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_config_lists_topics_with_strings_and_never_a_key(self):
        config = SearchService(self.research, runner=FakeRunner()).config()
        self.assertEqual([t["id"] for t in config["topics"]], ["T1", "T2"])
        self.assertEqual(config["topics"][0]["queries"][0]["strings"]["scopus"], "sc")
        self.assertNotIn("key", json.dumps(config).lower().replace("openalexkey", "").replace("scopuskey", "").replace("ieeekey", ""))
        # Only yes or no flags about keys are sent, never a key.
        import os
        os.environ["SCOPUS_API_KEY"], os.environ["OPENALEX_API_KEY"], os.environ["IEEE_API_KEY"] = "scopus-secret-123", "openalex-secret-456", "ieee-secret-789"
        try:
            sent = json.dumps(SearchService(self.research, runner=FakeRunner()).config())
        finally:
            os.environ.pop("SCOPUS_API_KEY"), os.environ.pop("OPENALEX_API_KEY"), os.environ.pop("IEEE_API_KEY")
        self.assertNotIn("secret", sent)

    def test_run_records_progress_and_listing(self):
        service = SearchService(self.research, runner=FakeRunner())
        service.start(["T1"], ["arxiv", "openalex"], 5)
        status = wait_for(service, {"done"})
        self.assertEqual(status["done"], 4)
        runs = service.runs()
        self.assertEqual(len(runs), 1)
        run_id = runs[0]["id"]
        self.assertNotIn("dir", service.run_meta(run_id))
        self.assertIn(b"title:x", service.long_list(run_id))

    def test_input_is_validated(self):
        service = SearchService(self.research, runner=FakeRunner())
        for args in ((["nope"], ["arxiv"], 5), ([], ["arxiv"], 5), (["T1"], ["scopus"], 5), (["T1"], [], 5),
                     (["T1"], ["arxiv"], 0), (["T1"], ["arxiv"], 5001), (["T1"], ["arxiv"], True), ("T1", ["arxiv"], 5),
                     (["T1"], ["arxiv", "arxiv"], 5)):
            with self.assertRaises(SearchError, msg=str(args)):
                service.start(*args)

    def test_only_one_run_and_cancel(self):
        gate = threading.Event()
        service = SearchService(self.research, runner=FakeRunner(gate))
        service.start(["T1", "T2"], ["arxiv"], 5)
        with self.assertRaises(SearchError) as caught:
            service.start(["T1"], ["arxiv"], 5)
        self.assertEqual(caught.exception.status, 409)
        service.cancel()
        gate.set()
        self.assertEqual(wait_for(service, {"cancelled", "done"})["state"], "cancelled")
        with self.assertRaises(SearchError):
            service.cancel()

    def test_run_ids_cannot_escape_the_runs_folder(self):
        service = SearchService(self.research, runner=FakeRunner())
        for bad in ("../x", "..", "a/b", "2026-12-01_09", "", "2026-12-01/../.."):
            with self.assertRaises(SearchError):
                service.run_meta(bad)


class SearchHttpTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "research").mkdir()
        (root / "research" / "search-queries.json").write_text(json.dumps(QUERIES), encoding="utf-8")
        seed = root / "seed.json"
        seed.write_text(json.dumps({"schemaVersion": 1}), encoding="utf-8")
        self.httpd = server.create_server(port=0, data_dir=root / "data", seed_path=PROJECT_DIR / "tests" / "fixtures" / "sample-state.json",
                                          app_dir=root / "app", research_dir=root / "research")
        self.httpd.search = SearchService(root / "research", runner=FakeRunner())
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def call(self, method, path, body=None, content_type="application/json"):
        conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_port, timeout=5)
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers = {"Content-Type": content_type}
        conn.request(method, path, body=data, headers=headers)
        response = conn.getresponse()
        raw = response.read()
        conn.close()
        return response.status, raw

    def test_endpoints(self):
        status, raw = self.call("GET", "/api/search/config")
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(raw)["topics"]), 2)
        self.assertEqual(self.call("POST", "/api/search/run", {"topics": ["zzz"], "sources": ["arxiv"], "limit": 5})[0], 400)
        self.assertEqual(self.call("POST", "/api/search/run", {"topics": ["T1"], "sources": ["arxiv"], "limit": 5}, "text/plain")[0], 415)
        status, raw = self.call("POST", "/api/search/run", {"topics": ["T1"], "sources": ["arxiv"], "limit": 5})
        self.assertEqual(status, 202)
        wait_for(self.httpd.search, {"done"})
        run_id = json.loads(self.call("GET", "/api/search/runs")[1])["runs"][0]["id"]
        status, raw = self.call("GET", f"/api/search/runs/{run_id}/long-list.csv")
        self.assertEqual((status, raw.startswith(b'\xef\xbb\xbf"key","title"')), (200, True))
        self.assertEqual(self.call("GET", "/api/search/runs/..%2f..")[0], 400)
        self.assertEqual(self.call("GET", "/api/search/nothing")[0], 404)
        self.assertEqual(self.call("POST", "/api/search/cancel", {})[0], 409)



class QueryEditingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.research = Path(self.tmp.name)
        self.path = self.research / "search-queries.json"
        self.path.write_text(json.dumps(QUERIES), encoding="utf-8")
        self.service = SearchService(self.research, runner=FakeRunner())

    def tearDown(self):
        self.tmp.cleanup()

    def topics(self):
        return json.loads(json.dumps(QUERIES["topics"]))

    def save(self, topics, base=0):
        return self.service.save_queries({"topics": topics, "baseRevision": base})

    def test_add_edit_remove_keeps_history_and_change_log(self):
        topics = self.topics()
        topics[0]["queries"].append({"id": "T1.3", "groups": [[" new  term ", "other"], ["x"]]})
        topics[0]["queries"][0]["groups"] = [["a"]]
        topics[1]["queries"] = [{"id": "T2.2", "groups": [["z"]]}]
        result = self.save(topics)
        self.assertEqual((result["changed"], result["revision"]), (True, 1))
        saved = json.loads(self.path.read_text())
        self.assertEqual(saved["revision"], 1)
        self.assertEqual(saved["topics"][0]["queries"][2]["groups"], [["new term", "other"], ["x"]])
        entry = saved["changeLog"][-1]
        self.assertEqual((entry["addedQueries"], entry["editedQueries"], entry["removedQueries"]), (["T1.3", "T2.2"], ["T1.1"], ["T2.1"]))
        self.assertIn("Added T1.3, T2.2", entry["summary"])
        history = list((self.research / "search-queries-history").glob("*.json"))
        self.assertEqual(len(history), 1)
        self.assertEqual(json.loads(history[0].read_text())["topics"], QUERIES["topics"])
        self.assertEqual(self.service.config()["revision"], 1)

    def test_no_change_writes_nothing(self):
        result = self.save(self.topics())
        self.assertFalse(result["changed"])
        self.assertFalse((self.research / "search-queries-history").exists())
        self.assertNotIn("revision", json.loads(self.path.read_text()))

    def test_stale_revision_is_refused(self):
        topics = self.topics()
        topics[0]["name"] = "Renamed"
        self.save(topics)
        with self.assertRaises(SearchError) as caught:
            self.save(topics, base=0)
        self.assertEqual(caught.exception.status, 409)

    def test_invalid_sets_are_rejected_and_the_file_is_untouched(self):
        original = self.path.read_text()
        def with_query(**changes):
            topics = self.topics()
            topics[0]["queries"][0].update(changes)
            return topics
        bad_sets = [
            [], "x",
            with_query(id="T2.1"),            # duplicate of an existing ID
            with_query(id="X1.1"),            # wrong topic prefix
            with_query(id="T1"),              # no number
            with_query(groups=[]),
            with_query(groups=[[]]),
            with_query(groups=[['say "hi"']]),
            with_query(groups=[["a|b"]]),
            with_query(groups=[[" "]]),
            with_query(groups=[["x" * 121]]),
            with_query(groups=[["a"]] * 9),
        ]
        topics = self.topics(); topics[0]["queries"] = []
        bad_sets.append(topics)
        topics = self.topics(); topics[1]["id"] = "T1"
        bad_sets.append(topics)
        topics = self.topics(); topics[0]["name"] = "  "
        bad_sets.append(topics)
        for candidate in bad_sets:
            with self.assertRaises(SearchError, msg=str(candidate)[:80]):
                self.save(candidate)
        self.assertEqual(self.path.read_text(), original)

    def test_editing_is_blocked_while_a_search_runs(self):
        gate = threading.Event()
        service = SearchService(self.research, runner=FakeRunner(gate))
        service.start(["T1"], ["arxiv"], 5)
        with self.assertRaises(SearchError) as caught:
            service.save_queries({"topics": self.topics(), "baseRevision": 0})
        self.assertEqual(caught.exception.status, 409)
        gate.set()
        wait_for(service, {"done"})

    def test_config_reports_which_queries_ran(self):
        self.service.start(["T1"], ["arxiv"], 5)
        wait_for(self.service, {"done"})
        used = self.service.config()["used"]
        self.assertEqual(sorted(used), ["T1.1", "T1.2"])


class QueryEditingHttpTests(SearchHttpTests):
    def test_put_endpoint(self):
        topics = json.loads(json.dumps(QUERIES["topics"]))
        topics[0]["queries"].append({"id": "T1.3", "groups": [["q"]]})
        status, raw = self.call("PUT", "/api/search/queries", {"topics": topics, "baseRevision": 0})
        self.assertEqual((status, json.loads(raw)["revision"]), (200, 1))
        self.assertEqual(self.call("PUT", "/api/search/queries", {"topics": topics, "baseRevision": 0})[0], 409)
        self.assertEqual(self.call("PUT", "/api/search/queries", {"topics": [], "baseRevision": 1})[0], 400)
        self.assertEqual(self.call("PUT", "/api/search/queries", {"topics": topics, "baseRevision": 1}, "text/plain")[0], 415)
        self.assertEqual(len(json.loads(self.call("GET", "/api/search/config")[1])["topics"][0]["queries"]), 3)


POOL_HEADER = "key,title,authors,year,venue,doi,arxiv,url,cited_by,found_by,decision,reason,seeds,first_seen\n"
POOL = (
    POOL_HEADER
    + "title:a,Paper A,X,2025,V,,,,,T1.1:arxiv T1.10:arxiv,include,,,2026-12-01\n"
    + "title:b,Paper B,X,2025,V,,,,,T1.1:arxiv,maybe,,,2026-12-01\n"
    + "title:c,Paper C,X,2025,V,,,,,T1.1:openalex,exclude,X2,,2026-12-01\n"
    + "title:d,Paper D,X,2025,V,,,,,T1.1:arxiv,exclude,X3,,2026-12-01\n"
    + "title:e,Paper E,X,2025,V,,,,,T1.1:arxiv,include,,,2026-12-01\n"
    + "title:f,Paper F,X,2025,V,,,,,T1.1:arxiv,,,,2026-12-01\n"
    + "title:g,Paper G,X,2025,V,,,,,T1.2:arxiv,include,,,2026-12-01\n"
)


class ScreeningTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.research = Path(self.tmp.name)
        (self.research / "search-queries.json").write_text(json.dumps(QUERIES), encoding="utf-8")
        self.service = SearchService(self.research, runner=FakeRunner())
        (self.research / "screening-pool.csv").write_text(POOL, encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_pool_and_relevance(self):
        records = self.service.pool()
        self.assertEqual(len(records), 7)
        self.assertEqual(records[0]["found_by"], "T1.1:arxiv T1.10:arxiv", "records found by more tags come first")
        queries = self.service.relevance()["queries"]
        t11 = queries["T1.1"]
        # 6 records found by T1.1, 5 screened: include A, E; maybe B; exclude C, D; F undecided
        self.assertEqual((t11["found"], t11["screened"], t11["relevant"], t11["percent"]), (6, 5, 3, 60))
        self.assertEqual(t11["signal"], "ok")
        # T1.10 must not be mistaken for T1.1, and one screened record is too few to judge
        self.assertEqual((queries["T1.10"]["found"], queries["T1.10"]["signal"]), (1, "few"))
        self.assertNotIn("run", t11, "relevance is over one pool, not over a run")

    def test_snowball_tags_are_not_queries(self):
        (self.research / "screening-pool.csv").write_text(POOL_HEADER + "title:s,S,X,2025,V,,,,,SB.b:openalex,include,,3,2026-12-01\n", encoding="utf-8")
        self.assertEqual(self.service.relevance()["queries"], {})

    def test_signals_follow_the_page_thresholds(self):
        from search_service import relevance_signal
        self.assertEqual(relevance_signal(4, 4), "few")
        self.assertEqual(relevance_signal(10, 4), "adjust")
        self.assertEqual(relevance_signal(10, 5), "ok")
        self.assertEqual(relevance_signal(10, 8), "good")
        self.assertEqual(relevance_signal(10, 10), "broaden")

    def test_decisions_are_saved_and_columns_kept(self):
        self.service.set_decisions([{"key": "title:f", "decision": "exclude", "reason": "X5"},
                                    {"key": "title:a", "decision": "maybe", "reason": "X1"}])
        records = {r["key"]: r for r in self.service.pool()}
        self.assertEqual((records["title:f"]["decision"], records["title:f"]["reason"]), ("exclude", "X5"))
        self.assertEqual((records["title:a"]["decision"], records["title:a"]["reason"]), ("maybe", ""), "reasons only for exclusions")
        self.assertEqual(records["title:b"]["title"], "Paper B")
        self.assertEqual(self.service.relevance()["queries"]["T1.1"]["screened"], 6)
        self.service.set_decisions([{"key": "title:f", "decision": "", "reason": ""}])
        self.assertEqual(self.service.relevance()["queries"]["T1.1"]["screened"], 5)

    def test_bad_decisions_are_rejected_and_nothing_changes(self):
        before = (self.research / "screening-pool.csv").read_text()
        for changes in ([], "x", [{"key": 1}], [{"key": "title:a", "decision": "yes"}], [{"key": "title:a", "decision": "exclude", "reason": "bad"}],
                        [{"key": "title:a", "decision": "include"}, {"key": "title:missing", "decision": "include"}]):
            with self.assertRaises(SearchError, msg=str(changes)):
                self.service.set_decisions(changes)
        self.assertEqual((self.research / "screening-pool.csv").read_text(), before)

    def test_http_endpoints(self):
        class Http(SearchHttpTests):
            def runTest(inner):
                pass
        http = Http()
        http.setUp()
        try:
            http.httpd.search = SearchService(self.research, runner=FakeRunner())
            (Path(http.httpd.search.research_dir) / "screening-pool.csv").write_text(POOL, encoding="utf-8")
            self.assertEqual(len(json.loads(http.call("GET", "/api/search/pool")[1])["records"]), 7)
            status, raw = http.call("PUT", "/api/search/pool/decisions", {"changes": [{"key": "title:f", "decision": "include"}]})
            self.assertEqual((status, json.loads(raw)["updated"]), (200, 1))
            self.assertEqual(http.call("PUT", "/api/search/pool/decisions", {"changes": [{"key": "title:f", "decision": "nope"}]})[0], 400)
            self.assertEqual(http.call("PUT", "/api/search/pool/decisions", {"changes": [{"key": "title:nope", "decision": "include"}]})[0], 404)
            self.assertIn("T1.1", json.loads(http.call("GET", "/api/search/relevance")[1])["queries"])
            self.assertTrue(http.call("GET", "/api/search/pool.csv")[1].startswith(b"\xef\xbb\xbf"))
        finally:
            http.tearDown()


class SpreadsheetSafeCsvTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.research = Path(self.tmp.name)
        (self.research / "search-queries.json").write_text(json.dumps(QUERIES), encoding="utf-8")
        self.service = SearchService(self.research, runner=FakeRunner())
        folder = self.research / "search-runs" / "2026-12-01_090000"
        folder.mkdir(parents=True)
        # An older file: no byte-order mark, raw arXiv ids, an en dash in a title.
        (folder / "long-list.csv").write_bytes((
            "key,title,authors,year,venue,doi,arxiv,url,cited_by,found_by,decision,reason\r\n"
            "title:a,Size\u2013weight illusion,X,2001,V,,2411.09020,,,T1.1:arxiv,,\r\n"
            "title:b,No id,X,2001,V,,,,,T1.1:arxiv,,\r\n").encode("utf-8"))
        (folder / "run.json").write_text(json.dumps({"id": folder.name, "rows": []}), encoding="utf-8")
        self.run_id = folder.name

    def tearDown(self):
        self.tmp.cleanup()

    def test_download_has_bom_and_text_safe_arxiv_ids(self):
        raw = self.service.long_list(self.run_id)
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        text = raw.decode("utf-8-sig")
        self.assertIn("arXiv:2411.09020", text)
        self.assertIn("Size\u2013weight", text)
        rows = list(__import__("csv").DictReader(io.StringIO(text)))
        self.assertEqual((rows[0]["arxiv"], rows[1]["arxiv"]), ("arXiv:2411.09020", ""))

    def test_every_field_is_quoted_so_semicolons_cannot_split_columns(self):
        folder = self.research / "search-runs" / self.run_id
        (folder / "long-list.csv").write_text(
            "key,title,authors,year,venue,doi,arxiv,url,cited_by,found_by,decision,reason\r\n"
            "title:a,A title,Ann Lee; Bo Chen; Cy Dow,2025,CoRL,,,,,T1.1:arxiv,,\r\n", encoding="utf-8")
        lines = self.service.long_list(self.run_id).decode("utf-8-sig").splitlines()
        self.assertTrue(all(l.startswith('"') and l.endswith('"') for l in lines), lines)
        import csv as _csv
        self.assertEqual({len(r) for r in _csv.reader(io.StringIO("\n".join(lines)))}, {12})

    def test_the_pool_download_is_spreadsheet_safe_too(self):
        (self.research / "screening-pool.csv").write_text(
            POOL_HEADER + "title:a,A title,Ann Lee; Bo Chen,2025,CoRL,,2411.09020,,,T1.1:arxiv,,,,2026-12-01\n", encoding="utf-8")
        raw = self.service.pool_csv()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        text = raw.decode("utf-8-sig")
        self.assertEqual(text.count("arXiv:"), 1)
        lines = text.splitlines()
        self.assertTrue(all(l.startswith('"') and l.endswith('"') for l in lines), lines)


if __name__ == "__main__":
    unittest.main()
