import csv
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
import urllib.error

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

from search_service import SearchError, SearchService, _load_runner

runner = _load_runner()


def work(wid, title, year=2024, cited=10, refs=None, doi=None):
    return {"id": f"https://openalex.org/{wid}", "doi": f"https://doi.org/{doi or '10.1/' + wid.lower()}", "title": title,
            "publication_year": year, "cited_by_count": cited, "referenced_works": [f"https://openalex.org/{r}" for r in (refs or [])],
            "primary_location": {"source": {"display_name": "Journal"}}, "authorships": [{"author": {"display_name": "A. Author"}}],
            "abstract_inverted_index": {"hello": [0], "world": [1]}}


WORKS = {
    "10.1/a": work("W1", "Seed A", refs=["W10", "W11", "W12"]),
    "10.1/b": work("W2", "Seed B", refs=["W10", "W11"]),
    "10.1/c": work("W3", "Seed C", refs=["W10"]),
}
CATALOG = {"W10": work("W10", "Classic Paper", year=1990, cited=900), "W11": work("W11", "Second Classic", year=2001, cited=300),
           "W12": work("W12", "Rarely Cited Reference", year=2010, cited=5),
           "W20": work("W20", "New Citing Paper", year=2026, cited=1), "W21": work("W21", "Another Citing Paper", year=2025, cited=3)}
CITES = {"W1": ["W20", "W21"], "W2": ["W20"], "W3": []}


def fake_oa_json(path, params=None):
    params = params or {}
    if path.startswith("works/doi:"):
        doi = path[len("works/doi:"):]
        if doi in WORKS:
            return WORKS[doi]
        raise urllib.error.HTTPError(path, 404, "not found", {}, None)
    if path == "works":
        flt = params.get("filter", "")
        if flt.startswith("cites:"):
            return {"results": [CATALOG[w] for w in CITES[flt[6:]]], "meta": {"count": len(CITES[flt[6:]])}}
        if flt.startswith("openalex:"):
            return {"results": [CATALOG[w] for w in flt[9:].split("|") if w in CATALOG], "meta": {}}
        if "search" in params:
            return {"results": [], "meta": {}}
    raise AssertionError(f"unexpected request {path} {params}")


SEEDS = [{"key": f"title:seed {n}", "title": f"Seed {n.upper()}", "doi": f"10.1/{n}", "arxiv": ""} for n in "abc"]


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.original = runner.oa_json
        runner.oa_json = fake_oa_json
        self.temp = tempfile.TemporaryDirectory()

    def tearDown(self):
        runner.oa_json = self.original
        self.temp.cleanup()

    def rows(self, out):
        with (out / "long-list.csv").open(newline="", encoding="utf-8-sig") as handle:
            return list(csv.DictReader(handle))

    def test_abstract_rebuilt_from_inverted_index(self):
        self.assertEqual(runner.abstract_from_inverted({"world": [1], "hello": [0]}), "hello world")
        self.assertEqual(runner.abstract_from_inverted(None), "")

    def test_strings_include_dimensions_and_lens(self):
        strings = runner.strings_for({"groups": [["a", "b"], ["c"]]})
        self.assertEqual(strings["dimensions"], '("a" OR "b") AND "c"')
        self.assertEqual(strings["lens"], '(title:(("a" OR "b") AND "c") OR abstract:(("a" OR "b") AND "c"))')

    def test_since_must_be_a_date(self):
        with self.assertRaises(ValueError):
            runner.execute(["T1"], ["arxiv"], 5, Path(self.temp.name) / "r", queries_path=Path(self.temp.name) / "q.json", since="yesterday")

    def test_backward_ranks_by_how_many_seeds_cite_the_work(self):
        out = Path(self.temp.name) / "run"
        meta = runner.snowball(SEEDS, "backward", 50, 10, out)
        rows = self.rows(out)
        self.assertEqual([r["title"] for r in rows], ["Classic Paper", "Second Classic", "Rarely Cited Reference"])
        self.assertEqual([r["seeds"] for r in rows], ["3", "2", "1"])
        self.assertTrue(all(r["found_by"] == "SB.b:openalex" for r in rows))
        self.assertEqual((meta["kind"], meta["seedsFound"], meta["uniqueRecords"]), ("snowball", 3, 3))
        self.assertEqual(rows[0]["year"], "1990")

    def test_backward_respects_top_n(self):
        out = Path(self.temp.name) / "run"
        runner.snowball(SEEDS, "backward", 50, 2, out)
        self.assertEqual([r["title"] for r in self.rows(out)], ["Classic Paper", "Second Classic"])

    def test_forward_counts_seeds_a_citing_paper_cites(self):
        out = Path(self.temp.name) / "run"
        runner.snowball(SEEDS, "forward", 50, 10, out)
        rows = self.rows(out)
        self.assertEqual([(r["title"], r["seeds"]) for r in rows], [("New Citing Paper", "2"), ("Another Citing Paper", "1")])
        self.assertTrue(all(r["found_by"] == "SB.f:openalex" for r in rows))

    def test_both_directions_merge_and_leave_out_known_records(self):
        out = Path(self.temp.name) / "run"
        known = {"title:second classic"}
        meta = runner.snowball(SEEDS, "both", 50, 10, out, known_keys=known)
        titles = [r["title"] for r in self.rows(out)]
        self.assertNotIn("Second Classic", titles)
        self.assertEqual(meta["skippedKnown"], 1)
        self.assertEqual(titles[0], "Classic Paper")
        self.assertTrue((out / "summary.md").is_file() and (out / "raw" / "seeds.json").is_file())

    def test_unresolved_seed_is_reported_not_fatal(self):
        out = Path(self.temp.name) / "run"
        seeds = SEEDS + [{"key": "title:missing", "title": "Missing Paper", "doi": "10.1/none", "arxiv": ""}]
        meta = runner.snowball(seeds, "backward", 50, 10, out)
        self.assertEqual((meta["seeds"], meta["seedsFound"]), (4, 3))
        self.assertIn("Missing Paper", (out / "raw" / "seeds.json").read_text())

    def test_arxiv_seed_is_looked_up_by_its_datacite_doi(self):
        WORKS["10.48550/arxiv.2606.03297"] = work("W9", "Arxiv Seed", refs=["W10"])
        try:
            out = Path(self.temp.name) / "run"
            runner.snowball([{"key": "k", "title": "Arxiv Seed", "doi": "", "arxiv": "arXiv:2606.03297v1"}], "backward", 5, 5, out)
            self.assertEqual([r["title"] for r in self.rows(out)], ["Classic Paper"])
        finally:
            del WORKS["10.48550/arxiv.2606.03297"]

    def test_bad_direction_is_refused(self):
        with self.assertRaises(ValueError):
            runner.snowball(SEEDS, "sideways", 5, 5, Path(self.temp.name) / "r")


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps({"version": "1", "protocolDate": "2026-12-01", "topics": [
            {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [{"id": "T1.1", "groups": [["a"]]}]}]}))
        self.runner = _load_runner()
        self.service = SearchService(research, runner=self.runner)
        run = self.service.runs_dir / "2026-12-01_090000"
        (run / "raw").mkdir(parents=True)
        with (run / "long-list.csv").open("w", newline="", encoding="utf-8-sig") as handle:
            writer = csv.writer(handle, quoting=csv.QUOTE_ALL)
            writer.writerow(["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason"])
            for key, title, doi in (("title:alpha paper", "Alpha Paper", "10.1/a"), ("title:beta paper", "Beta Paper", ""),
                                    ("title:gamma paper", "Gamma Paper", ""), ("title:delta paper", "Delta Paper", "")):
                writer.writerow([key, title, "A", "2025", "V", doi, "", "", "", "T1.1:arxiv", "", ""])
        (run / "run.json").write_text(json.dumps({"id": run.name, "topics": ["T1"], "sources": ["arxiv"], "uniqueRecords": 4,
                                                  "startedUtc": "2026-12-01T09:00:00+00:00"}))
        (run / "raw" / "T1.1-arxiv.json").write_text(json.dumps({"queryId": "T1.1", "source": "arxiv", "query": "s",
                                                                   "items": [{"title": "Beta Paper", "abstract": "Saved abstract."}]}))
        self.run_id = run.name
        self.service.merge_run(self.run_id)
        self.service.set_decisions([{"key": "title:alpha paper", "decision": "include"}, {"key": "title:beta paper", "decision": "include"},
                                    {"key": "title:gamma paper", "decision": "exclude", "reason": "X2"}])

    def tearDown(self):
        self.temp.cleanup()

    def test_included_lists_each_included_record_once(self):
        self.assertEqual(sorted(r["title"] for r in self.service.included()), ["Alpha Paper", "Beta Paper"])

    def test_decisions_come_from_the_pool_and_the_ledger(self):
        self.assertEqual(self.service.decisions(), {"title:alpha paper": "include", "title:beta paper": "include", "title:gamma paper": "exclude"})

    def test_known_keys_cover_the_pool_and_the_ledger(self):
        self.assertIn("title:delta paper", self.service.known_keys())

    def test_abstract_comes_from_the_saved_response_and_is_cached(self):
        self.assertEqual(self.service.abstract("title:beta paper"), {"abstract": "Saved abstract.", "source": "run"})
        self.assertEqual(self.service.abstract("title:beta paper")["source"], "saved")
        with self.assertRaises(SearchError) as caught:
            self.service.abstract("title:nothing")
        self.assertEqual(caught.exception.status, 404)

    def test_abstract_falls_back_to_openalex(self):
        original = self.runner.oa_json
        self.runner.oa_json = lambda path, params=None: {"abstract_inverted_index": {"from": [0], "openalex": [1]}, "title": "Alpha Paper"}
        try:
            result = self.service.abstract("title:alpha paper")
        finally:
            self.runner.oa_json = original
        self.assertEqual(result, {"abstract": "from openalex", "source": "openalex"})

    def test_snowball_validates_input_and_needs_seeds(self):
        for args in (("sideways", 10, 10), ("both", 0, 10), ("both", 10, True), ("both", 500, 10)):
            with self.assertRaises(SearchError) as caught:
                self.service.start_snowball(*args)
            self.assertEqual(caught.exception.status, 400)
        with self.assertRaises(SearchError):
            self.service.start_snowball("both", 10, 10, keys=["title:not included"])

    def test_snowball_job_lands_in_the_same_pool(self):
        original = self.runner.oa_json
        self.runner.oa_json = fake_oa_json
        WORKS["10.1/a"] = work("W1", "Alpha Paper", refs=["W10"])
        try:
            self.service.start_snowball("backward", 10, 10, keys=["title:alpha paper"])
            for _ in range(100):
                if self.service.status()["state"] != "running":
                    break
                time.sleep(0.05)
        finally:
            self.runner.oa_json = original
            WORKS["10.1/a"] = work("W1", "Seed A", refs=["W10", "W11", "W12"])
        status = self.service.status()
        self.assertEqual((status["state"], status["kind"], status["uniqueRecords"], status["merged"]["added"]), ("done", "snowball", 1, 1))
        pool = {r["key"]: r for r in self.service.pool()}
        self.assertEqual((pool["title:classic paper"]["seeds"], pool["title:classic paper"]["found_by"]), ("1", "SB.b:openalex"))
        self.assertIn("title:alpha paper", pool, "the original records are still there: one list")
        self.service.set_decisions([{"key": "title:classic paper", "decision": "include"}])
        self.assertEqual({r["key"]: r for r in self.service.pool()}["title:classic paper"]["seeds"], "1", "decisions keep the seeds column")

    def test_since_must_be_a_date(self):
        with self.assertRaises(SearchError) as caught:
            self.service.start(["T1"], ["arxiv"], 10, since="last week")
        self.assertEqual(caught.exception.status, 400)


if __name__ == "__main__":
    unittest.main()
