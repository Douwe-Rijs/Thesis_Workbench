import datetime
import json
from pathlib import Path
import sys
import unittest

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

import template_builder as tb
from server import validate_state


def config(**overrides):
    base = {"title": "A thesis", "reviewStart": "2026-11-30", "thesisStart": "2027-01-11", "defence": "2027-09-10",
            "breakStart": "2027-02-08", "breakEnd": "2027-02-19"}
    base.update(overrides)
    return base


class TemplateBuilderTests(unittest.TestCase):
    def test_default_state_is_valid_and_marked_not_set_up(self):
        state = tb.default_state()
        validate_state(state)
        self.assertIs(state["project"]["setupComplete"], False)
        self.assertTrue(state["tasks"] and state["phases"] and state["milestones"] and state["proposalSections"])

    def test_built_state_is_valid_and_complete(self):
        state = tb.build_state(config(title="  My study  ", subtitle="Does X help Y?"))
        validate_state(state)
        self.assertIs(state["project"]["setupComplete"], True)
        self.assertEqual(state["project"]["title"], "My study")
        self.assertEqual(state["papers"], [])
        self.assertTrue(all(t["status"] in ("backlog", "next") for t in state["tasks"]), "nothing is marked done or started")
        self.assertEqual({n["kind"] for n in state["notes"]} <= {"template", "idea"}, True)

    def test_plan_fits_the_dates_for_short_and_long_theses(self):
        for review, thesis, defence in (("2026-11-30", "2027-01-11", "2027-09-10"),
                                        ("2026-09-01", "2026-10-01", "2026-12-15"),      # a short, 75-day thesis
                                        ("2026-01-05", "2026-03-01", "2028-03-01")):    # a two-year thesis
            state = tb.build_state(config(reviewStart=review, thesisStart=thesis, defence=defence, breakStart="", breakEnd=""))
            phases = state["phases"]
            self.assertEqual(phases[0]["start"], review)
            self.assertEqual(phases[-1]["end"], defence)
            for phase in phases:
                self.assertLessEqual(phase["start"], phase["end"], phase["id"])
            for earlier, later in zip(phases, phases[1:]):
                self.assertLess(earlier["start"], later["start"])
            for milestone in state["milestones"]:
                self.assertTrue(review <= milestone["date"] <= defence, milestone["id"])
            for task in state["tasks"]:
                self.assertTrue(review <= task["due"] <= defence, (task["title"], task["due"]))
            self.assertGreater(state["project"]["breakStart"], defence, "no break: parked after the defence")

    def test_task_and_milestone_links_resolve(self):
        state = tb.build_state(config())
        milestone_ids = {m["id"] for m in state["milestones"]}
        phase_ids = {p["id"] for p in state["phases"]}
        rq_ids = {q["id"] for q in state["project"]["rq"]}
        for task in state["tasks"]:
            self.assertIn(task["milestoneId"], milestone_ids)
            self.assertTrue(task["rq"] == "" or task["rq"] in rq_ids)
        for milestone in state["milestones"]:
            self.assertIn(milestone["phaseId"], phase_ids)
        self.assertEqual(len({t["id"] for t in state["tasks"]}), len(state["tasks"]))

    def test_research_questions_are_cleaned_and_numbered(self):
        state = tb.build_state(config(rq=[{"question": "  First?  "}, {"question": ""}, {"title": "Named", "question": "Second?"}, "junk"]))
        self.assertEqual([(q["id"], q["title"]) for q in state["project"]["rq"]], [("RQ1", "First?"), ("RQ2", "Named")])
        self.assertEqual(tb.build_state(config(rq=[]))["project"]["rq"][0]["id"], "RQ1")

    def test_bad_answers_are_refused_with_a_message(self):
        bad = [({"title": " "}, "title"), ({"title": "x" * 201}, "title"), ({"reviewStart": "01/02/2027"}, "YYYY-MM-DD"),
               ({"reviewStart": "2027-02-30"}, "real date"), ({"thesisStart": "2026-12-01"}, "thesis should start"),
               ({"defence": "2027-02-01"}, "defence should be"), ({"breakStart": "2027-02-08", "breakEnd": ""}, "both break dates"),
               ({"breakStart": "2027-02-19", "breakEnd": "2027-02-08"}, "break must end"), ({"weeklyHours": 0}, "weeklyHours"),
               ({"weeklyHours": "lots"}, "weeklyHours")]
        for overrides, fragment in bad:
            with self.assertRaises(ValueError, msg=str(overrides)) as caught:
                tb.build_state(config(**overrides))
            self.assertIn(fragment, str(caught.exception))
        with self.assertRaises(ValueError):
            tb.validate_config("not an object")

    def test_unknown_answers_are_ignored(self):
        state = tb.build_state(config(setupComplete=False, tasks=["x"], evil="<script>"))
        self.assertIs(state["project"]["setupComplete"], True)
        self.assertNotIn("evil", json.dumps(state))

    def test_the_test_fixture_matches_the_builder(self):
        fixture = json.loads((PROJECT_DIR / "tests" / "fixtures" / "sample-state.json").read_text(encoding="utf-8"))
        rebuilt = tb.build_state({"title": "Example thesis", "subtitle": "Does method A beat method B under constraint C?",
                                  "programme": "Example programme", "reviewStart": "2026-11-30", "thesisStart": "2027-01-11",
                                  "defence": "2027-09-10", "breakStart": "2027-02-08", "breakEnd": "2027-02-19",
                                  "rq": [{"question": "When does method A beat method B?"},
                                         {"question": "Can method A be learned without extra supervision?"},
                                         {"question": "How does it degrade outside the training range?"}]}, today=datetime.date(2026, 12, 1))
        for key in ("phases", "milestones", "tasks", "chapters", "decisions"):
            self.assertEqual(fixture[key], rebuilt[key], f"run python3 scripts/make_fixture.py ({key} changed)")


if __name__ == "__main__":
    unittest.main()
