"""Write tests/fixtures/sample-state.json: a fixed, neutral workspace used by the tests.

Run after changing template_builder.py or the plan shape:  python3 scripts/make_fixture.py
"""
from pathlib import Path
import datetime
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import template_builder  # noqa: E402

CONFIG = {
    "title": "Example thesis", "subtitle": "Does method A beat method B under constraint C?", "programme": "Example programme",
    "reviewStart": "2026-11-30", "thesisStart": "2027-01-11", "defence": "2027-09-10",
    "breakStart": "2027-02-08", "breakEnd": "2027-02-19", "weeklyHours": 40, "wipLimit": 3, "focusMinutes": 50,
    "rq": [{"question": "When does method A beat method B?"}, {"question": "Can method A be learned without extra supervision?"},
           {"question": "How does it degrade outside the training range?"}],
}


def paper(slug, title, verified, status, rq=""):
    return {"id": f"paper-{slug}", "title": title, "authors": "Example Author", "year": "2020", "venue": "Example Journal",
            "url": "https://example.org/" + slug, "doi": "", "status": status, "verification": "verified" if verified else "unverified",
            "topic": "Example topic", "rq": rq, "notes": "", "focus": "", "approach": "", "cost": "", "platform": "", "validation": "",
            "limitations": "", "locator": "", "claim": "", "attachment": None, "citationKey": "", "bibtex": "",
            "verifiedAt": "2026-12-01" if verified else "", "verificationUrl": "https://example.org/" + slug if verified else "",
            "origin": "Test fixture"}


def main():
    state = template_builder.build_state(CONFIG, today=datetime.date(2026, 12, 1))
    state["papers"] = [paper("alpha", "Example paper alpha", True, "reading", "RQ1"), paper("beta", "Example paper beta", False, "inbox"),
                       paper("gamma", "Example paper gamma", False, "inbox"), paper("delta", "Example paper delta", False, "inbox", "RQ2"),
                       paper("epsilon", "Example paper epsilon", False, "inbox")]
    target = ROOT / "tests" / "fixtures" / "sample-state.json"
    target.write_text(json.dumps(state, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {target.relative_to(ROOT)}: {len(state['tasks'])} tasks, {len(state['papers'])} papers")


if __name__ == "__main__":
    main()
