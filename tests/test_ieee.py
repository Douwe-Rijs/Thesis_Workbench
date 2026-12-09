import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

from search_service import SearchError, SearchService, _load_runner

runner = _load_runner()
QUERY = {"id": "T1.1", "groups": [["rapid motor adaptation", "RMA"], ["legged"]]}


def article(n, **extra):
    return {"title": f"Paper {n}", "authors": {"authors": [{"full_name": f"Author {n}"}, {"full_name": "Second Author"}]},
            "publication_year": 2020 + n % 6, "publication_title": "IEEE Robotics and Automation Letters", "doi": f"10.1109/ABC.{n}",
            "abstract": f"Abstract   of paper {n}.", "citing_paper_count": n, "html_url": f"https://ieeexplore.ieee.org/document/{n}",
            "content_type": "Journals", **extra}


def reply(articles, total):
    return json.dumps({"total_records": total, "total_searched": 9999, "articles": articles}).encode()


class IeeeRunnerTests(unittest.TestCase):
    def setUp(self):
        self.original_fetch, self.original_key = runner.fetch, os.environ.get("IEEE_API_KEY")
        os.environ["IEEE_API_KEY"] = "ieee-secret-key"
        self.calls = []

    def tearDown(self):
        runner.fetch = self.original_fetch
        if self.original_key is None:
            os.environ.pop("IEEE_API_KEY", None)
        else:
            os.environ["IEEE_API_KEY"] = self.original_key

    def fake(self, pages):
        def fetch(url, tries=4, headers=None):
            self.calls.append(url)
            return pages[len(self.calls) - 1]
        runner.fetch = fetch

    def test_fields_are_mapped_and_abstracts_kept(self):
        self.fake([reply([article(3)], 1)])
        result = runner.run_ieee(QUERY, 10)
        item = result["items"][0]
        self.assertEqual((item["title"], item["authors"], item["year"], item["venue"], item["doi"], item["cited_by"]),
                         ("Paper 3", ["Author 3", "Second Author"], "2023", "IEEE Robotics and Automation Letters", "10.1109/abc.3", 3))
        self.assertEqual((item["abstract"], item["url"], item["type"]), ("Abstract of paper 3.", "https://doi.org/10.1109/abc.3", "Journals"))
        self.assertEqual(result["total"], 1)

    def test_the_key_never_reaches_the_saved_record(self):
        self.fake([reply([article(1)], 1)])
        result = runner.run_ieee(QUERY, 5)
        self.assertIn("ieee-secret-key", self.calls[0], "it is sent to IEEE")
        self.assertNotIn("ieee-secret-key", json.dumps(result))
        self.assertIn("apikey=REDACTED", result["url"])

    def test_pages_until_the_limit_or_the_total(self):
        self.fake([reply([article(i) for i in range(1, 4)], 5), reply([article(i) for i in range(4, 6)], 5)])
        result = runner.run_ieee(QUERY, 50)
        self.assertEqual((len(result["items"]), len(self.calls), result["total"]), (5, 2, 5))
        second = urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[1]).query)
        self.assertEqual(second["start_record"], ["4"])

    def test_limit_caps_the_records_and_the_request_size(self):
        self.fake([reply([article(i) for i in range(1, 8)], 100)])
        result = runner.run_ieee(QUERY, 7)
        self.assertEqual(len(result["items"]), 7)
        self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[0]).query)["max_records"], ["7"])

    def test_no_hits_and_since_year(self):
        self.fake([json.dumps({"total_records": 0, "total_searched": 5}).encode()])
        result = runner.run_ieee(QUERY, 10, since="2026-11-30")
        self.assertEqual((result["total"], result["items"]), (0, []))
        self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[0]).query)["start_year"], ["2026"])

    def test_a_refused_request_says_what_to_check(self):
        def fetch(url, tries=4, headers=None):
            raise urllib.error.HTTPError(url, 403, "Forbidden", {}, io.BytesIO(b"<error>over quota</error>"))
        runner.fetch = fetch
        with self.assertRaises(RuntimeError) as caught:
            runner.run_ieee(QUERY, 5)
        self.assertIn("HTTP 403", str(caught.exception))
        self.assertIn("over quota", str(caught.exception), "IEEE's own message is shown")
        self.assertNotIn("ieee-secret-key", str(caught.exception))

    def test_an_inactive_developer_key_is_explained(self):
        def fetch(url, tries=4, headers=None):
            raise urllib.error.HTTPError(url, 403, "Forbidden", {}, io.BytesIO(b"<h1>Developer Inactive</h1>"))
        runner.fetch = fetch
        with self.assertRaises(RuntimeError) as caught:
            runner.run_ieee(QUERY, 5)
        self.assertIn("Developer Inactive", str(caught.exception))
        self.assertIn("activated by IEEE", str(caught.exception))

    def test_without_a_key_it_says_where_to_put_it(self):
        os.environ.pop("IEEE_API_KEY")
        with self.assertRaises(RuntimeError) as caught:
            runner.run_ieee(QUERY, 5)
        self.assertIn("IEEE_API_KEY", str(caught.exception))

    def test_ieee_is_registered(self):
        self.assertIn("ieee", runner.RUNNERS)


class IeeeServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps({"version": "1", "protocolDate": "2026-12-02", "topics": [
            {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [QUERY]}]}))
        self.service = SearchService(research, runner=runner)
        self.original = {k: os.environ.get(k) for k in ("IEEE_API_KEY", "SCOPUS_API_KEY")}

    def tearDown(self):
        self.temp.cleanup()
        for k, v in self.original.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)

    def test_config_and_start_follow_the_key(self):
        os.environ.pop("IEEE_API_KEY", None)
        sources = {s["id"]: s for s in self.service.config()["sources"]}
        self.assertFalse(sources["ieee"]["available"])
        with self.assertRaises(SearchError) as caught:
            self.service.start(["T1"], ["ieee"], 10)
        self.assertIn("IEEE_API_KEY", caught.exception.message)
        os.environ["IEEE_API_KEY"] = "x"
        self.assertTrue({s["id"]: s for s in self.service.config()["sources"]}["ieee"]["available"])
        self.assertNotIn('"x"', json.dumps(self.service.config()))


if __name__ == "__main__":
    unittest.main()
