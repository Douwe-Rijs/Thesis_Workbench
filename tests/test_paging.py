import json
from pathlib import Path
import sys
import unittest
import urllib.parse

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

from search_service import _load_runner

runner = _load_runner()
QUERY = {"id": "T1.1", "groups": [["a", "b"], ["c"]]}


def atom(entries, total):
    body = "".join(f"<entry><id>http://arxiv.org/abs/2601.{n:05d}v1</id><title>Paper {n}</title><summary>S {n}</summary>"
                   f"<published>2026-01-01T00:00:00Z</published><author><name>A {n}</name></author></entry>" for n in entries)
    return (f'<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">'
            f"<opensearch:totalResults>{total}</opensearch:totalResults>{body}</feed>").encode()


def oa(works, total):
    return json.dumps({"meta": {"count": total}, "results": [
        {"id": f"https://openalex.org/W{n}", "doi": f"https://doi.org/10.1/{n}", "title": f"Work {n}", "publication_year": 2025,
         "cited_by_count": n, "primary_location": {"source": {"display_name": "J"}}, "authorships": [], "type": "article"} for n in works]}).encode()


class PagingTests(unittest.TestCase):
    def setUp(self):
        self.original = runner.fetch, runner.ARXIV_DELAY, runner.time.sleep
        runner.time.sleep = lambda s: None
        self.calls = []

    def tearDown(self):
        runner.fetch, runner.ARXIV_DELAY, runner.time.sleep = self.original

    def fake(self, pages):
        def fetch(url, tries=4, headers=None):
            self.calls.append(url)
            return pages[len(self.calls) - 1]
        runner.fetch = fetch

    def q(self, i):
        return urllib.parse.parse_qs(urllib.parse.urlsplit(self.calls[i]).query)

    def test_arxiv_takes_every_page_until_the_total(self):
        runner.ARXIV_PAGE = 3
        self.fake([atom([1, 2, 3], 7), atom([4, 5, 6], 7), atom([7], 7)])
        try:
            result = runner.run_arxiv(QUERY, 100)
        finally:
            runner.ARXIV_PAGE = 500
        self.assertEqual((len(result["items"]), result["total"], len(self.calls)), (7, 7, 3))
        self.assertEqual([self.q(i)["start"] for i in range(3)], [["0"], ["3"], ["6"]])
        self.assertEqual(result["items"][6]["arxiv"], "2601.00007")

    def test_arxiv_stops_at_the_limit_and_asks_only_for_what_is_left(self):
        runner.ARXIV_PAGE = 3
        self.fake([atom([1, 2, 3], 50), atom([4, 5], 50)])
        try:
            result = runner.run_arxiv(QUERY, 5)
        finally:
            runner.ARXIV_PAGE = 500
        self.assertEqual((len(result["items"]), len(self.calls)), (5, 2))
        self.assertEqual(self.q(1)["max_results"], ["2"])

    def test_arxiv_one_page_when_everything_fits(self):
        self.fake([atom([1, 2], 2)])
        self.assertEqual((len(runner.run_arxiv(QUERY, 1000)["items"]), len(self.calls)), (2, 1))

    def test_openalex_pages_of_200_until_the_total(self):
        self.fake([oa(range(200), 450), oa(range(200, 400), 450), oa(range(400, 450), 450)])
        result = runner.run_openalex(QUERY, 1000)
        self.assertEqual((len(result["items"]), result["total"], len(self.calls)), (450, 450, 3))
        self.assertEqual([self.q(i)["page"] for i in range(3)], [["1"], ["2"], ["3"]])
        self.assertTrue(all(self.q(i)["per-page"] == ["200"] for i in range(3)))

    def test_openalex_respects_the_limit_and_never_saves_the_key(self):
        import os
        os.environ["OPENALEX_API_KEY"] = "oa-secret"
        try:
            self.fake([oa(range(200), 5000), oa(range(200, 250), 5000)])
            result = runner.run_openalex(QUERY, 250)
        finally:
            os.environ.pop("OPENALEX_API_KEY")
        self.assertEqual((len(result["items"]), self.q(1)["per-page"]), (250, ["50"]))
        self.assertNotIn("oa-secret", json.dumps(result))
        self.assertIn("api_key=REDACTED", result["url"])

    def test_openalex_stops_on_an_empty_page(self):
        self.fake([oa([], 10)])
        self.assertEqual((runner.run_openalex(QUERY, 100)["items"], len(self.calls)), ([], 1))


if __name__ == "__main__":
    unittest.main()
