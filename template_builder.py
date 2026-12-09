"""Build a starter workspace for any thesis from a few answers.

The result is an ordinary Thesis Workbench plan (schema version 1). Dates are derived from five dates
and the shares below, so the plan fits a thesis of any length. Everything is a proposal that the person
edits afterwards; nothing is marked done or decided.
"""
from __future__ import annotations

import datetime as _dt
import json
import re
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent / "app"
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MIN_LITERATURE_DAYS = 7
MIN_THESIS_DAYS = 60


def _date(value: str, label: str) -> _dt.date:
    if not isinstance(value, str) or not ISO.match(value):
        raise ValueError(f"{label} must use YYYY-MM-DD")
    try:
        return _dt.date.fromisoformat(value)
    except ValueError as error:
        raise ValueError(f"{label} is not a real date") from error


def default_config(today: _dt.date | None = None) -> dict:
    """Suggested answers, so the setup form opens with a plausible plan."""
    today = today or _dt.date.today()
    monday = today + _dt.timedelta(days=(7 - today.weekday()) % 7)
    review = monday
    thesis = review + _dt.timedelta(weeks=6)
    defence = thesis + _dt.timedelta(weeks=34)
    return {
        "title": "My thesis", "subtitle": "", "programme": "",
        "reviewStart": review.isoformat(), "thesisStart": thesis.isoformat(), "defence": defence.isoformat(),
        "breakStart": "", "breakEnd": "", "weeklyHours": 40, "wipLimit": 3, "focusMinutes": 50,
        "rq": [{"id": "RQ1", "title": "Main question", "question": ""}],
    }


def validate_config(config) -> dict:
    """Return a clean copy or raise ValueError with a message a person can act on."""
    if not isinstance(config, dict):
        raise ValueError("the setup answers must be an object")
    base = default_config()
    cfg = {**base, **{k: v for k, v in config.items() if k in base}}
    cfg["title"] = str(cfg["title"]).strip()
    if not cfg["title"] or len(cfg["title"]) > 200:
        raise ValueError("give the thesis a title of at most 200 characters")
    cfg["subtitle"] = str(cfg["subtitle"]).strip()[:400]
    cfg["programme"] = str(cfg["programme"]).strip()[:200]
    review, thesis, defence = (_date(cfg[k], k) for k in ("reviewStart", "thesisStart", "defence"))
    if (thesis - review).days < MIN_LITERATURE_DAYS:
        raise ValueError(f"the thesis should start at least {MIN_LITERATURE_DAYS} days after the literature phase begins; "
                         "if you have no separate literature phase, start it a few weeks before the thesis")
    if (defence - thesis).days < MIN_THESIS_DAYS:
        raise ValueError(f"the defence should be at least {MIN_THESIS_DAYS} days after the thesis starts")
    if bool(cfg["breakStart"]) != bool(cfg["breakEnd"]):
        raise ValueError("give both break dates, or leave both empty for no planned break")
    if cfg["breakStart"]:
        bs, be = _date(cfg["breakStart"], "breakStart"), _date(cfg["breakEnd"], "breakEnd")
        if be < bs:
            raise ValueError("the break must end on or after its start")
    else:  # no break: park the break after the defence, where it blocks no planned work
        after = defence + _dt.timedelta(days=30)
        cfg["breakStart"] = cfg["breakEnd"] = after.isoformat()
    for key, low, high in (("weeklyHours", 1, 100), ("wipLimit", 1, 20), ("focusMinutes", 5, 180)):
        try:
            value = float(cfg[key])
        except (TypeError, ValueError):
            raise ValueError(f"{key} must be a number") from None
        if not low <= value <= high:
            raise ValueError(f"{key} must be between {low} and {high}")
        cfg[key] = int(value) if value == int(value) else value
    rqs = cfg["rq"] if isinstance(cfg["rq"], list) else []
    clean_rq = []
    for item in rqs:
        if not isinstance(item, dict) or len(clean_rq) >= 5:
            continue
        question = str(item.get("question", "")).strip()[:600]
        if not question:
            continue
        title = str(item.get("title", "")).strip()[:120] or " ".join(question.split()[:8])
        clean_rq.append({"id": f"RQ{len(clean_rq) + 1}", "title": title, "question": question})
    cfg["rq"] = clean_rq or [{"id": "RQ1", "title": "Main question", "question": "Write your research question here."}]
    return cfg


def _plus(day: _dt.date, days: int) -> str:
    return (day + _dt.timedelta(days=days)).isoformat()


def _strictly_increasing(cuts: list[int]) -> list[int]:
    """Give every stage at least one day, however short the period is."""
    cuts = list(cuts)
    for i in range(1, len(cuts)):
        cuts[i] = max(cuts[i], cuts[i - 1] + 1)
    for i in range(len(cuts) - 2, 0, -1):
        cuts[i] = min(cuts[i], cuts[i + 1] - 1)
    return cuts


def build_state(config, today: _dt.date | None = None) -> dict:
    cfg = validate_config(config)
    today = today or _dt.date.today()
    created = today.isoformat()
    review, thesis, defence = (_dt.date.fromisoformat(cfg[k]) for k in ("reviewStart", "thesisStart", "defence"))
    lit_days = (thesis - review).days
    span = (defence - thesis).days

    def lit(f: float) -> int:
        return round(f * lit_days)

    def th(f: float) -> int:
        return round(f * span)

    # ---- phases -------------------------------------------------------------------------------
    lit_cuts = _strictly_increasing([0, lit(0.22), lit(0.78), lit_days])
    th_cuts = _strictly_increasing([0, th(0.15), th(0.55), th(0.70), th(0.88), th(0.94), span - 5, span + 1])
    phase_specs = [
        ("lit-search", "Search and screen", review, lit_cuts[0], lit_cuts[1], "literature", "Documented search, long list, and a comparison-table skeleton."),
        ("lit-reading", "Read and compare", review, lit_cuts[1], lit_cuts[2], "literature", "Critically compare the closest papers and test the gap."),
        ("lit-report", "Review report and presentation", review, lit_cuts[2], lit_cuts[3], "writing", "Written review and presentation, ready for supervisor feedback."),
        ("scope", "Scope and first results", thesis, th_cuts[0], th_cuts[1], "research", "Agreed questions, method, success criteria and a first pilot."),
        ("core", "Core work", thesis, th_cuts[1], th_cuts[2], "research", "The main experiments, fieldwork or analysis."),
        ("analysis", "Analysis and extra work", thesis, th_cuts[2], th_cuts[3], "research", "Complete the analysis, close gaps, freeze the results."),
        ("writing", "Writing", thesis, th_cuts[3], th_cuts[4], "writing", "A complete draft connecting questions, method, results and limits."),
        ("buffer", "Buffer and supervisor reading", thesis, th_cuts[4], th_cuts[5], "writing", "Feedback and essential repairs."),
        ("revisions", "Revisions and defence preparation", thesis, th_cuts[5], th_cuts[6], "writing", "Final thesis and presentation."),
        ("defence", "Defence", thesis, th_cuts[6], th_cuts[7], "admin", "Committee, defence and hand-over."),
    ]
    phases = []
    for pid, title, origin, a, b, stream, output in phase_specs:
        start, end = _plus(origin, a), _plus(origin, max(a, b - 1))
        phases.append({"id": pid, "title": title, "start": start, "end": end, "stream": stream, "output": output,
                       "proposalRef": "Generated from your dates; edit freely.", "status": "proposed"})

    # ---- milestones ---------------------------------------------------------------------------
    ms = [
        ("lit-start", "Literature phase begins", _plus(review, 0), "lit-search", "milestone", "Search scope and report requirements agreed.", "Confirm workload and start date with your supervisor."),
        ("lit-report", "Literature report and presentation", _plus(thesis, -1), "lit-report", "deliverable", "Report and presentation ready for assessment.", "Narrow the reading to the closest works and keep the report as the fixed end point."),
        ("kickoff", "Thesis kick-off", _plus(thesis, 0), "scope", "milestone", "Questions, comparisons, gates, access and committee dates agreed.", "Keep administrative dates OPEN until confirmed by your programme."),
        ("gate-first", "First checkpoint: feasibility", _plus(thesis, th(0.15)), "scope", "gate", "Evidence that the question can be answered with the planned method, with a pilot result and a dated decision.", "Change the task or the method before large work starts."),
        ("midterm", "Mid-term review", _plus(thesis, th(0.45)), "core", "milestone", "Results so far, what changed since kick-off, and the plan for the rest.", "Cut scope in an order you wrote down in advance."),
        ("results", "Results complete", _plus(thesis, th(0.70) - 1), "analysis", "deliverable", "All planned analyses done, documented and reproducible.", "Report what is complete and the limits of what is not."),
        ("draft", "Complete draft", _plus(thesis, th(0.88) - 1), "writing", "deliverable", "All chapters, figures and references present.", "Use the buffer for essential repairs, not new work."),
        ("green-light", "Green light", _plus(defence, -round(0.06 * span)), "buffer", "gate", "Supervisor agrees the thesis can be defended.", "Keep a fallback date for the defence."),
        ("defence", "Defence", _plus(defence, 0), "defence", "milestone", "Final thesis, presentation and code and data hand-over.", "Fix committee dates early."),
    ]
    milestones = [{"id": i, "title": t, "date": d, "phaseId": p, "type": k, "criteria": c, "fallback": f, "status": "planned",
                   "evidence": "", "proposalRef": "Generated from your dates; confirm with your programme."} for i, t, d, p, k, c, f in ms]

    # ---- tasks --------------------------------------------------------------------------------
    # (title, stream, due, hours, milestone, rq, definition, notes, status, priority)
    L, T = lambda f: _plus(review, lit(f)), lambda f: _plus(thesis, th(f))
    task_specs = [
        ("Confirm dates, workload and expectations with your supervisor", "setup", _plus(review, 3), 2, "lit-start", "", "Dates, hours per week and deliverables written down.", "Record the answers as decisions.", "next", "high"),
        ("Set up your reference manager and folders", "setup", _plus(review, 3), 2, "lit-start", "", "Library, backup and naming scheme work.", "Keep PDFs and notes backed up.", "next", "medium"),
        ("Write the research question and scope", "setup", _plus(review, 4), 3, "lit-start", "RQ1", "One question you can answer, and what is out of scope.", "Ask your supervisor to challenge it.", "next", "high"),
        ("Write the literature search protocol", "literature", L(0.08), 4, "lit-start", "RQ1", "Databases, concepts with several phrasings, eligibility rules and dates.", "Use the Run search tab for the queries.", "backlog", "high"),
        ("Run and log the first search batch", "literature", L(0.13), 4, "lit-start", "RQ1", "Every query has a database, date, hit count and notes.", "Log as you go.", "backlog", "high"),
        ("Screen the long list", "literature", L(0.20), 4, "lit-start", "RQ1", "Closest works retained, exclusions with a reason.", "Use the Screen and relevance tab.", "backlog", "high"),
        ("Read and extract the closest papers", "literature", L(0.60), 14, "lit-report", "RQ1", "Comparison table filled with exact locators.", "Critical comparison, not a list.", "backlog", "high"),
        ("Stress-test the gap", "literature", L(0.72), 4, "lit-report", "RQ1", "Counterexamples searched for and recorded.", "A gap in the search is not a gap in the field.", "backlog", "high"),
        ("Draft the literature report", "writing", L(0.90), 16, "lit-report", "", "A full draft of the report.", "", "backlog", "high"),
        ("Prepare the review presentation", "writing", L(1.0) if lit_days > 1 else L(0.99), 6, "lit-report", "", "Slides and a practice run.", "", "backlog", "medium"),
        ("Kick-off: agree questions, scope and dates", "admin", T(0.0), 3, "kickoff", "", "Decisions recorded, committee dates reserved.", "", "backlog", "high"),
        ("Define the method and the success criteria", "research", T(0.06), 8, "gate-first", "RQ1", "Method, comparison and thresholds written down and dated.", "Write thresholds before you see results.", "backlog", "high"),
        ("Set up tools, data and environment", "research", T(0.10), 10, "gate-first", "", "Everything runs end to end on a small example.", "", "backlog", "high"),
        ("Run a first pilot and record what happened", "research", T(0.14), 12, "gate-first", "RQ1", "A pilot result, including failures.", "", "backlog", "high"),
        ("Decide go or no-go at the first checkpoint", "research", T(0.15), 2, "gate-first", "", "The decision, its evidence and the next action recorded.", "", "backlog", "high"),
        ("Run the core experiments or analysis", "research", T(0.50), 60, "midterm", "RQ1", "All planned runs recorded with configuration and outcome.", "", "backlog", "high"),
        ("Prepare the mid-term review", "admin", T(0.45), 6, "midterm", "", "Short presentation of results, changes and plan.", "", "backlog", "medium"),
        ("Complete the analysis and figures", "research", T(0.69), 24, "results", "RQ1", "Final figures and tables, reproducible from the data.", "", "backlog", "high"),
        ("Write methods and results", "writing", T(0.80), 30, "draft", "", "Methods and results chapters drafted.", "", "backlog", "high"),
        ("Complete a full draft", "writing", T(0.87), 24, "draft", "", "All chapters present.", "", "backlog", "high"),
        ("Supervisor feedback round", "writing", T(0.93), 4, "green-light", "", "Feedback listed and planned.", "", "backlog", "high"),
        ("Revise the thesis", "writing", T(0.97), 24, "green-light", "", "Feedback addressed, final text ready.", "", "backlog", "high"),
        ("Prepare the defence presentation", "writing", _plus(defence, -7), 10, "defence", "", "Slides and expected questions reviewed.", "", "backlog", "high"),
        ("Hand over code, data and the final thesis", "admin", _plus(defence, -2), 3, "defence", "", "Repository, data and library submission done.", "Check your programme's requirements.", "backlog", "medium"),
    ]
    tasks = [{"id": f"task-{i + 1:03d}", "title": t, "stream": s, "due": d, "hours": h, "milestoneId": m, "rq": rq,
              "definition": df, "notes": n, "status": st, "priority": pr, "scheduled": "", "paperId": "", "dependencies": [],
              "estimateStatus": "Starter estimate {ASSUMPTION}", "created": created, "completed": "", "actualHours": 0}
             for i, (t, s, d, h, m, rq, df, n, st, pr) in enumerate(task_specs)]

    decisions = [
        {"id": "decision-dates", "title": "Confirm programme milestones and committee dates", "status": "open", "due": _plus(thesis, 0), "rq": "",
         "notes": "The plan was generated from your dates. Your programme's official milestones may differ.", "outcome": "", "evidence": ""},
        {"id": "decision-scope", "title": "Agree the research question and scope with your supervisor", "status": "open", "due": _plus(review, 14), "rq": "RQ1",
         "notes": "", "outcome": "", "evidence": ""},
        {"id": "decision-access", "title": "Confirm data, tools, equipment and access", "status": "open", "due": _plus(thesis, th(0.05)), "rq": "",
         "notes": "List what you need and who can give it to you.", "outcome": "", "evidence": ""},
    ]
    chapter_specs = [
        ("chapter-intro", "1. Introduction and research questions", "Motivate the problem and state the questions and scope."),
        ("chapter-related", "2. Related work and the gap", "Synthesise the literature by idea and show the testable gap."),
        ("chapter-design", "3. Problem formulation and design", "Define the task, comparison, thresholds and evaluation."),
        ("chapter-methods", "4. Implementation and methods", "Explain the method, data, tools and how to reproduce it."),
        ("chapter-results", "5. Results and evaluation", "Show the results, including per-case and negative results."),
        ("chapter-discussion", "6. Discussion and limitations", "Interpret the findings and name the threats to validity."),
        ("chapter-conclusion", "7. Conclusions and future work", "Answer each question at the scope the evidence supports."),
    ]
    chapters = [{"id": i, "title": t, "status": "outline", "target": g, "notes": ""} for i, t, g in chapter_specs]
    notes = [
        {"id": "note-reading-template", "title": "Reading note template", "kind": "template", "rq": "", "paperId": "", "chapterId": "chapter-related",
         "tags": "reading, template", "updated": created, "body": "Question this paper informs:\n\nClaim in my own words:\n\nEvidence and exact section, page or figure:\n\nMethod and data:\n\nValidation and scope:\n\nLimits, counterexamples and relation to my thesis:\n\nNext action:"},
        {"id": "note-experiment-template", "title": "Experiment note template", "kind": "template", "rq": "", "paperId": "", "chapterId": "chapter-methods",
         "tags": "experiment, template", "updated": created, "body": "Question and hypothesis:\n\nSetup, version and configuration:\n\nThresholds set before this run:\n\nExpected interpretation:\n\nObserved results and where the artifact is:\n\nFailures, negative results and limits:\n\nWhat I will change next, and why:"},
        {"id": "note-meeting-template", "title": "Supervisor meeting template", "kind": "template", "rq": "", "paperId": "", "chapterId": "",
         "tags": "meeting, template", "updated": created, "body": "Date and attendees:\n\nProgress since the last meeting, with evidence:\n\nDecisions needed:\n\nQuestions and alternatives:\n\nFeedback received (record the actual feedback):\n\nAgreed actions, owner and due date:\n\nNext meeting:"},
        {"id": "note-search-protocol", "title": "Literature search protocol (template)", "kind": "idea", "rq": "", "paperId": "", "chapterId": "chapter-related",
         "tags": "protocol, literature review", "updated": created,
         "body": "Your protocol lives in data/research/search-protocol.md. Your queries live in data/research/search-queries.json and are editable in Run search, Edit queries.\n\nFill in: the review question, eligibility rules, databases, concepts with several phrasings each, screening steps and a time budget. Write it before you search, then log every change.\n\nRun search runs arXiv and OpenAlex from here. Scopus, Google Scholar and IEEE Xplore have no free API, so copy their strings from the tab and import the CSV you export."},
    ]
    try:
        sections = json.loads((APP_DIR / "proposal-skeleton.json").read_text(encoding="utf-8"))
        for section in sections:
            section["updated"] = created
    except (OSError, ValueError):
        sections = []

    project = {
        "title": cfg["title"], "subtitle": cfg["subtitle"], "programme": cfg["programme"],
        "reviewStart": cfg["reviewStart"], "thesisStart": cfg["thesisStart"], "defence": cfg["defence"],
        "breakStart": cfg["breakStart"], "breakEnd": cfg["breakEnd"],
        "weeklyHours": cfg["weeklyHours"], "wipLimit": cfg["wipLimit"], "focusMinutes": cfg["focusMinutes"],
        "calendarStatus": "proposed",
        "capacityStatus": "Starter capacity and task-hour estimates {ASSUMPTION}. Edit them after your first weekly review.",
        "planOrigin": "Generated from the dates you gave in setup. Every date, task and estimate is a proposal you can change.",
        "rq": cfg["rq"], "setupComplete": True,
    }
    return {"schemaVersion": 1, "project": project, "phases": phases, "milestones": milestones, "tasks": tasks, "papers": [],
            "decisions": decisions, "chapters": chapters, "syntheses": [], "notes": notes, "experiments": [], "reviews": [],
            "sessions": [], "searches": [], "proposalSections": sections}


def default_state(today: _dt.date | None = None) -> dict:
    """What a brand-new workspace holds before setup: a plausible plan marked as not yet set up."""
    state = build_state(default_config(today), today)
    state["project"]["setupComplete"] = False
    return state
