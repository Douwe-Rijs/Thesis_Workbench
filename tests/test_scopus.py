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


def entry(n, **extra):
    return {"dc:title": f"Paper {n}", "dc:creator": f"Author {n}", "prism:coverDate": f"202{n % 7}-05-01",
            "prism:publicationName": "Journal X", "prism:doi": f"10.1/ABC{n}", "citedby-count": str(n),
            "subtypeDescription": "Article", "link": [{"@ref": "scopus", "@href": f"https://www.scopus.com/record/{n}"}], **extra}


def page(entries, total):
    return json.dumps({"search-results": {"opensearch:totalResults": str(total), "entry": entries}}).encode()


class ScopusRunnerTests(unittest.TestCase):
    def setUp(self):
        self.original_fetch, self.original_key = runner.fetch, os.environ.get("SCOPUS_API_KEY")
        os.environ["SCOPUS_API_KEY"] = "secret-test-key"
        self.calls = []

    def tearDown(self):
        runner.fetch = self.original_fetch
        if self.original_key is None:
            os.environ.pop("SCOPUS_API_KEY", None)
        else:
            os.environ["SCOPUS_API_KEY"] = self.original_key

    def fake(self, pages):
        def fetch(url, tries=4, headers=None):
            self.calls.append((url, headers))
            return pages[len(self.calls) - 1]
        runner.fetch = fetch

    def test_pages_of_25_until_the_limit_and_fields_mapped(self):
        self.fake([page([entry(i) for i in range(25)], 80), page([entry(i) for i in range(25, 40)], 80)])
        result = runner.run_scopus(QUERY, 40)
        self.assertEqual((result["total"], len(result["items"]), len(self.calls)), (80, 40, 2))
        first = result["items"][0]
        self.assertEqual((first["title"], first["authors"], first["year"], first["venue"], first["doi"], first["cited_by"]),
                         ("Paper 0", ["Author 0"], "2020", "Journal X", "10.1/abc0", 0))
        self.assertEqual(first["url"], "https://doi.org/10.1/abc0")
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[0][0]).query)
        self.assertEqual((query["count"], query["start"], query["view"]), (["25"], ["0"], ["STANDARD"]))
        self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[1][0]).query)["count"], ["15"], "the last page asks only for what is left")
        self.assertIn("TITLE-ABS-KEY(", result["query"])

    def test_the_key_is_sent_in_a_header_and_never_saved_in_the_record(self):
        self.fake([page([entry(1)], 1)])
        result = runner.run_scopus(QUERY, 5)
        self.assertEqual(self.calls[0][1]["X-ELS-APIKey"], "secret-test-key")
        self.assertNotIn("secret-test-key", self.calls[0][0])
        self.assertNotIn("secret-test-key", json.dumps(result))

    def test_a_search_with_no_hits_gives_an_empty_result(self):
        self.fake([json.dumps({"search-results": {"opensearch:totalResults": "0", "entry": [{"@_fa": "true", "error": "Result set was empty"}]}}).encode()])
        result = runner.run_scopus(QUERY, 10)
        self.assertEqual((result["total"], result["items"]), (0, []))
        self.assertEqual(len(self.calls), 1)

    def test_since_limits_to_records_added_after_the_date(self):
        self.fake([page([entry(1)], 1)])
        result = runner.run_scopus(QUERY, 5, since="2026-11-30")
        self.assertTrue(result["query"].endswith("AND ORIG-LOAD-DATE AFT 20261130"))

    def test_a_refused_request_explains_what_to_check(self):
        body = json.dumps({"service-error": {"status": {"statusText": "The requestor is not authorized"}}}).encode()

        def fetch(url, tries=4, headers=None):
            raise urllib.error.HTTPError(url, 401, "Unauthorized", {}, io.BytesIO(body))
        runner.fetch = fetch
        with self.assertRaises(RuntimeError) as caught:
            runner.run_scopus(QUERY, 5)
        message = str(caught.exception)
        self.assertIn("HTTP 401", message)
        self.assertIn("not authorized", message)
        self.assertIn("network or VPN", message)

    def test_without_a_key_it_says_where_to_put_it(self):
        os.environ.pop("SCOPUS_API_KEY")
        with self.assertRaises(RuntimeError) as caught:
            runner.run_scopus(QUERY, 5)
        self.assertIn("SCOPUS_API_KEY", str(caught.exception))

    def test_scopus_is_a_registered_source(self):
        self.assertIn("scopus", runner.RUNNERS)


class ScopusServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps({"version": "1", "protocolDate": "2026-12-02", "topics": [
            {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [QUERY]}]}))
        self.service = SearchService(research, runner=runner)
        self.original = os.environ.get("SCOPUS_API_KEY")

    def tearDown(self):
        self.temp.cleanup()
        if self.original is None:
            os.environ.pop("SCOPUS_API_KEY", None)
        else:
            os.environ["SCOPUS_API_KEY"] = self.original

    def test_config_says_whether_scopus_can_be_used(self):
        os.environ.pop("SCOPUS_API_KEY", None)
        sources = {s["id"]: s for s in self.service.config()["sources"]}
        self.assertEqual((sources["scopus"]["available"], sources["arxiv"]["available"]), (False, True))
        os.environ["SCOPUS_API_KEY"] = "x"
        self.assertTrue({s["id"]: s for s in self.service.config()["sources"]}["scopus"]["available"])
        self.assertTrue(self.service.config()["scopusKey"])

    def test_starting_a_scopus_run_without_a_key_is_refused(self):
        os.environ.pop("SCOPUS_API_KEY", None)
        with self.assertRaises(SearchError) as caught:
            self.service.start(["T1"], ["scopus"], 10)
        self.assertEqual(caught.exception.status, 400)
        self.assertIn("SCOPUS_API_KEY", caught.exception.message)


if __name__ == "__main__":
    unittest.main()
