import csv
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

from search_service import SearchService, _load_runner

QUERIES = {"version": "1", "protocolDate": "2026-12-02", "topics": [
    {"id": "T1", "name": "One", "purpose": "p", "rq": "RQ1", "queries": [{"id": "T1.1", "groups": [["a"]]}, {"id": "T1.2", "groups": [["b"]]}]}]}


class PoolTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        research = Path(self.temp.name) / "research"
        research.mkdir()
        (research / "search-queries.json").write_text(json.dumps(QUERIES))
        self.service = SearchService(research, runner=_load_runner())

    def tearDown(self):
        self.temp.cleanup()

    def make_run(self, run_id, rows, strings, **meta):
        """rows: (key, found_by). strings: {'T1.1:arxiv': 'search string'}."""
        folder = self.service.runs_dir / run_id
        (folder / "raw").mkdir(parents=True)
        with (folder / "long-list.csv").open("w", newline="", encoding="utf-8-sig") as handle:
            writer = csv.writer(handle, quoting=csv.QUOTE_ALL)
            writer.writerow(["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason"])
            for key, found_by in rows:
                writer.writerow([key, key.split(":")[1].title(), "A", "2025", "V", "", "", "", "", found_by, "", ""])
        for token, string in strings.items():
            qid, source = token.split(":")
            (folder / "raw" / f"{qid}-{source}.json").write_text(json.dumps({"queryId": qid, "source": source, "query": string, "items": []}))
        (folder / "run.json").write_text(json.dumps({"id": run_id, "topics": ["T1"], "sources": ["arxiv"], "uniqueRecords": len(rows),
                                                      "startedUtc": f"{run_id[:10]}T09:00:00+00:00", **meta}))
        return run_id

    def pool(self):
        return {r["key"]: r for r in self.service.pool()}

    def test_a_run_fills_an_empty_pool_and_gives_it_no_decisions(self):
        run = self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv"), ("title:bb", "T1.1:arxiv T1.2:arxiv")], {"T1.1:arxiv": "s1", "T1.2:arxiv": "s2"})
        result = self.service.merge_run(run)
        self.assertEqual((result["added"], result["merged"], result["dropped"], result["pool"]), (2, 0, 0, 2))
        self.assertEqual([r["key"] for r in self.service.pool()][0], "title:bb", "records found by more tags come first")
        self.assertEqual(self.pool()["title:aa"]["first_seen"], "2026-12-01")

    def test_a_second_run_merges_into_the_same_pool_so_there_is_one_screening(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv")], {"T1.1:arxiv": "s1"}))
        self.service.set_decisions([{"key": "title:aa", "decision": "exclude", "reason": "X2"}])
        self.service.merge_run(self.make_run("2026-12-02_090000", [("title:aa", "T1.1:arxiv T1.1:scopus"), ("title:cc", "T1.1:scopus")],
                                             {"T1.1:arxiv": "s1", "T1.1:scopus": "s1s"}))
        pool = self.pool()
        self.assertEqual(sorted(pool), ["title:aa", "title:cc"])
        self.assertEqual(pool["title:aa"]["found_by"], "T1.1:arxiv T1.1:scopus")
        self.assertEqual((pool["title:aa"]["decision"], pool["title:aa"]["reason"]), ("exclude", "X2"), "decisions survive a rerun")
        self.assertEqual(pool["title:cc"]["decision"], "")

    def test_a_search_run_replaces_the_pool_except_included_papers(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv"), ("title:bb", "T1.1:arxiv"), ("title:cc", "T1.1:arxiv T1.2:arxiv"), ("title:mm", "T1.1:arxiv")],
                                             {"T1.1:arxiv": "s1", "T1.2:arxiv": "s2"}))
        self.service.set_decisions([{"key": "title:aa", "decision": "include"}, {"key": "title:bb", "decision": "exclude", "reason": "X2"},
                                    {"key": "title:mm", "decision": "maybe"}])
        result = self.service.merge_run(self.make_run("2026-12-02_090000", [("title:dd", "T1.1:arxiv"), ("title:cc", "T1.2:arxiv")],
                                                      {"T1.1:arxiv": "s1", "T1.2:arxiv": "s2"}))
        pool = self.pool()
        self.assertEqual(sorted(pool), ["title:aa", "title:cc", "title:dd"], "last run's results plus the included paper, nothing else")
        self.assertEqual(pool["title:aa"]["decision"], "include")
        self.assertEqual(pool["title:aa"]["found_by"], "T1.1:arxiv", "an included paper keeps the tag of the query that found it")
        self.assertEqual(result["dropped"], 3)
        self.assertEqual(self.service.decisions()["title:bb"], "exclude", "dropped records keep their decision in the ledger")
        self.assertEqual(self.service.decisions()["title:mm"], "maybe")

    def test_records_from_a_source_that_failed_this_time_are_not_dropped(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv"), ("title:bb", "T1.1:openalex")], {"T1.1:arxiv": "s", "T1.1:openalex": "s"}))
        self.service.merge_run(self.make_run("2026-12-02_090000", [("title:cc", "T1.1:openalex")], {"T1.1:openalex": "s"}, sources=["arxiv", "openalex"]))
        self.assertEqual(sorted(self.pool()), ["title:aa", "title:cc"], "arxiv failed so title:aa stays; openalex ran so title:bb went")

    def test_a_dropped_record_comes_back_with_its_decision_when_found_again(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:bb", "T1.1:arxiv")], {"T1.1:arxiv": "old"}))
        self.service.set_decisions([{"key": "title:bb", "decision": "exclude", "reason": "X3"}])
        self.service.merge_run(self.make_run("2026-12-02_090000", [("title:zz", "T1.1:arxiv")], {"T1.1:arxiv": "new"}))
        self.assertNotIn("title:bb", self.pool())
        result = self.service.merge_run(self.make_run("2026-12-03_090000", [("title:bb", "T1.2:arxiv")], {"T1.2:arxiv": "other"}))
        self.assertEqual((self.pool()["title:bb"]["decision"], self.pool()["title:bb"]["reason"], result["decided"]), ("exclude", "X3", 1))

    def test_deleting_every_run_loses_nothing(self):
        run = self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv"), ("title:bb", "T1.1:arxiv")], {"T1.1:arxiv": "s"})
        self.service.merge_run(run)
        self.service.set_decisions([{"key": "title:aa", "decision": "include"}])
        shutil.rmtree(self.service.runs_dir / run)
        self.assertEqual(sorted(self.pool()), ["title:aa", "title:bb"])
        self.assertEqual([r["title"] for r in self.service.included()], ["Aa"])

    def test_alert_and_snowball_runs_only_add(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv")], {"T1.1:arxiv": "s"}))
        alert = self.make_run("2026-12-02_090000", [("title:nn", "T1.1:arxiv")], {"T1.1:arxiv": "different"}, since="2026-12-01")
        self.assertEqual((self.service.merge_run(alert)["dropped"], sorted(self.pool())), (0, ["title:aa", "title:nn"]))
        snow = self.make_run("2026-12-03_090000", [("title:ss", "SB.b:openalex")], {}, kind="snowball")
        self.service.merge_run(snow)
        self.assertEqual(sorted(self.pool()), ["title:aa", "title:nn", "title:ss"])

    def test_snowball_seeds_come_from_the_pool_and_the_ledger(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv")], {"T1.1:arxiv": "s"}))
        self.service.set_decisions([{"key": "title:aa", "decision": "include"}])
        self.assertEqual([r["key"] for r in self.service.included()], ["title:aa"])
        self.assertIn("title:aa", self.service.known_keys())

    def test_the_pool_starts_from_the_ledger_when_it_has_never_existed(self):
        self.service._ledger_save({"title:inc": {"decision": "include", "reason": "", "title": "Inc", "year": "2024", "doi": "10.1/x", "arxiv": "", "decidedAt": "2026-11-30"},
                                   "title:exc": {"decision": "exclude", "reason": "X2", "title": "Exc", "year": "", "doi": "", "arxiv": "", "decidedAt": "2026-11-30"},
                                   "title:may": {"decision": "maybe", "reason": "", "title": "May", "year": "", "doi": "", "arxiv": "", "decidedAt": "2026-11-30"}})
        pool = self.pool()
        self.assertEqual(sorted(pool), ["title:inc", "title:may"], "included and maybe papers are kept, excluded ones are only remembered")
        self.assertEqual((pool["title:inc"]["title"], pool["title:inc"]["doi"], pool["title:inc"]["decision"]), ("Inc", "10.1/x", "include"))

    def test_relevance_is_over_the_pool_not_a_run(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [(f"title:r{i}", "T1.1:arxiv") for i in range(8)], {"T1.1:arxiv": "s"}))
        self.service.set_decisions([{"key": f"title:r{i}", "decision": "include" if i < 4 else "exclude", "reason": "" if i < 4 else "X2"} for i in range(8)])
        self.service.merge_run(self.make_run("2026-12-02_090000", [(f"title:r{i}", "T1.1:arxiv") for i in range(12)], {"T1.1:arxiv": "s"}))
        entry = self.service.relevance()["queries"]["T1.1"]
        self.assertEqual((entry["found"], entry["screened"], entry["percent"]), (12, 8, 50))

    def test_rebuild_ledger_from_the_pool_is_safe_to_repeat(self):
        self.service.merge_run(self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv")], {"T1.1:arxiv": "s"}))
        self.service.set_decisions([{"key": "title:aa", "decision": "include"}])
        self.service.ledger_path.unlink()
        self.assertEqual(self.service.rebuild_ledger()["counts"], {"include": 1})
        self.assertEqual(self.service.rebuild_ledger()["added"], 0)

    def test_abstract_is_found_for_a_pool_record_and_cached(self):
        run = self.make_run("2026-12-01_090000", [("title:aa", "T1.1:arxiv")], {"T1.1:arxiv": "s"})
        (self.service.runs_dir / run / "raw" / "T1.1-arxiv.json").write_text(json.dumps({"queryId": "T1.1", "source": "arxiv", "query": "s", "items": [{"title": "Aa", "abstract": "Saved."}]}))
        self.service.merge_run(run)
        self.assertEqual(self.service.abstract("title:aa"), {"abstract": "Saved.", "source": "run"})
        shutil.rmtree(self.service.runs_dir / run)
        self.assertEqual(self.service.abstract("title:aa"), {"abstract": "Saved.", "source": "saved"})

    def test_a_finished_run_through_the_job_lands_in_the_pool(self):
        import time
        runner = self.service.runner
        original = runner.execute

        def fake_execute(topics, sources, limit, out, on_event=None, cancelled=None, queries_path=None, **kw):
            (out / "raw").mkdir(parents=True)
            (out / "raw" / "T1.1-arxiv.json").write_text(json.dumps({"queryId": "T1.1", "source": "arxiv", "query": "s", "items": []}))
            with (out / "long-list.csv").open("w", newline="", encoding="utf-8-sig") as handle:
                writer = csv.writer(handle, quoting=csv.QUOTE_ALL)
                writer.writerow(["key", "title", "authors", "year", "venue", "doi", "arxiv", "url", "cited_by", "found_by", "decision", "reason"])
                writer.writerow(["title:jj", "Jj", "A", "2025", "V", "", "", "", "", "T1.1:arxiv", "", ""])
            meta = {"id": out.name, "topics": ["T1"], "sources": ["arxiv"], "uniqueRecords": 1, "cancelled": False, "rows": [], "startedUtc": "2026-12-02T09:00:00+00:00"}
            (out / "run.json").write_text(json.dumps(meta))
            return meta
        runner.execute = fake_execute
        try:
            self.service.start(["T1"], ["arxiv"], 10)
            for _ in range(100):
                if self.service.status()["state"] != "running":
                    break
                time.sleep(0.05)
        finally:
            runner.execute = original
        status = self.service.status()
        self.assertEqual((status["state"], status["merged"]["added"]), ("done", 1))
        self.assertEqual(list(self.pool()), ["title:jj"])


if __name__ == "__main__":
    unittest.main()
