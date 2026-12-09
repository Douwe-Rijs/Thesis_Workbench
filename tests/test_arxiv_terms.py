"""arXiv's terms of use for its API: one request every three seconds, one connection, and leave it alone when it refuses."""
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
import urllib.error

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

from search_service import SearchService, _load_runner

runner = _load_runner()
QUERY = {"id": "T1.1", "groups": [["a"], ["b"]]}
FEED = (b'<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">'
        b"<opensearch:totalResults>1</opensearch:totalResults><entry><id>http://arxiv.org/abs/2601.00001v1</id><title>P</title>"
        b"<summary>S</summary><published>2026-01-01T00:00:00Z</published><author><name>A</name></author></entry></feed>")


class FakeClock:
    def __init__(self):
        self.now = 1_000_000.0
        self.sleeps = []

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


class ArxivTermsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.original = runner.fetch, runner.STATE_DIR, runner.time.time, runner.time.sleep
        self.clock = FakeClock()
        runner.time.time, runner.time.sleep = self.clock.time, self.clock.sleep
        runner.STATE_DIR = Path(self.temp.name)
        self.requests = []

    def tearDown(self):
        runner.fetch, runner.STATE_DIR, runner.time.time, runner.time.sleep = self.original
        self.temp.cleanup()

    def ok(self):
        def fetch(url, tries=4, headers=None):
            self.requests.append((self.clock.now, tries))
            return FEED
        runner.fetch = fetch

    def refuse(self, code):
        def fetch(url, tries=4, headers=None):
            self.requests.append((self.clock.now, tries))
            raise urllib.error.HTTPError(url, code, "x", {}, io.BytesIO(b"no"))
        runner.fetch = fetch

    def test_requests_are_at_least_three_seconds_apart_even_when_called_back_to_back(self):
        self.ok()
        for _ in range(4):
            runner.run_arxiv(QUERY, 10)
        gaps = [b[0] - a[0] for a, b in zip(self.requests, self.requests[1:])]
        self.assertTrue(all(g >= 3.0 for g in gaps), gaps)

    def test_the_pacing_survives_a_restart_because_it_is_kept_in_a_file(self):
        self.ok()
        runner.run_arxiv(QUERY, 10)
        first = self.requests[0][0]
        self.clock.now = first + 1.0      # "restart" one second later: the file still says when the last request was
        runner.run_arxiv(QUERY, 10)
        self.assertGreaterEqual(self.requests[1][0] - first, 3.0)

    def test_a_request_is_never_retried(self):
        self.ok()
        runner.run_arxiv(QUERY, 10)
        self.assertEqual(self.requests[0][1], 1)

    def test_a_refusal_starts_a_cooldown_and_later_calls_do_not_reach_arxiv(self):
        self.refuse(403)
        with self.assertRaises(urllib.error.HTTPError):
            runner.run_arxiv(QUERY, 10)
        self.assertEqual(runner.arxiv_cooldown()["code"], 403)
        with self.assertRaises(RuntimeError) as caught:
            runner.run_arxiv(QUERY, 10)
        self.assertIn("left alone until", str(caught.exception))
        self.assertIn("info.arxiv.org/help/api/tou.html", str(caught.exception))
        self.assertEqual(len(self.requests), 1, "the second call never went out")

    def test_429_counts_as_a_refusal_too_and_the_cooldown_ends(self):
        self.refuse(429)
        with self.assertRaises(urllib.error.HTTPError):
            runner.run_arxiv(QUERY, 10)
        self.assertIsNotNone(runner.arxiv_cooldown())
        self.clock.now += runner.ARXIV_COOLDOWN_HOURS * 3600 + 1
        self.assertIsNone(runner.arxiv_cooldown())

    def test_other_errors_do_not_start_a_cooldown(self):
        self.refuse(500)
        with self.assertRaises(urllib.error.HTTPError):
            runner.run_arxiv(QUERY, 10)
        self.assertIsNone(runner.arxiv_cooldown())

    def test_a_run_stops_sending_requests_after_the_first_refusal(self):
        self.refuse(403)
        research = Path(self.temp.name)
        queries = {"version": "1", "protocolDate": "x", "topics": [{"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1",
                   "queries": [{"id": f"T1.{n}", "groups": [["a"]]} for n in range(1, 6)]}]}
        (research / "search-queries.json").write_text(json.dumps(queries))
        meta = runner.execute(["T1"], ["arxiv"], 10, research / "run", queries_path=research / "search-queries.json")
        self.assertEqual(len(self.requests), 1, "one refused request, then arXiv is left alone for the other four queries")
        self.assertEqual(len([r for r in meta["rows"] if "left alone until" in r["status"]]), 4)

    def test_the_cooldown_can_be_cleared_from_the_service(self):
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps({"version": "1", "protocolDate": "x", "topics": [
            {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [QUERY]}]}))
        service = SearchService(research, runner=runner)
        self.assertIsNone(service.config()["arxivCooldown"])
        runner.arxiv_set_cooldown(403)
        self.assertEqual(service.config()["arxivCooldown"]["code"], 403)
        self.assertIsNone(service.reset_arxiv_cooldown()["arxivCooldown"])

    def test_a_failed_request_does_not_count_as_a_changed_query_in_the_pool(self):
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps({"version": "1", "protocolDate": "x", "topics": [
            {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [QUERY]}]}))
        service = SearchService(research, runner=runner)
        folder = service.runs_dir / "2026-12-02_090000"
        (folder / "raw").mkdir(parents=True)
        (folder / "raw" / "T1.1-arxiv.json").write_text(json.dumps({"queryId": "T1.1", "source": "arxiv", "query": "new", "status": "error: HTTP Error 403", "items": []}))
        self.assertEqual(service._query_strings(folder.name), {})


if __name__ == "__main__":
    unittest.main()
