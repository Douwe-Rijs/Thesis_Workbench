import copy
import json
import unittest
from pathlib import Path

from obsidian_export import build_vault


ROOT = Path(__file__).resolve().parents[1]


def starter_state():
    return json.loads((ROOT / "tests" / "fixtures" / "sample-state.json").read_text(encoding="utf-8"))


def text_file(result, path):
    return result["files"][path].decode("utf-8")


def entry(result, kind, record_id):
    return next(
        item for item in result["manifest"]["entries"]
        if item["kind"] == kind and item["id"] == record_id
    )


def markdown(result, kind, record_id):
    return text_file(result, entry(result, kind, record_id)["path"])


class ObsidianExportTests(unittest.TestCase):
    def test_stable_id_paths_frontmatter_and_manifest_counts(self):
        state = starter_state()
        first = build_vault(state, exported_at="2026-11-17T10:00:00Z")
        changed = copy.deepcopy(state)
        changed["papers"][0]["title"] = "A title changed later"
        changed["papers"][0]["updated"] = "2030-01-01"
        second = build_vault(changed, exported_at="2030-01-01T00:00:00Z")

        paper_path = entry(first, "paper", "paper-alpha")["path"]
        self.assertEqual(paper_path, entry(second, "paper", "paper-alpha")["path"])
        self.assertTrue(paper_path.startswith("Generated/Papers/id-paper-alpha-"))
        content = text_file(first, paper_path)
        self.assertTrue(content.startswith("---\n"))
        frontmatter = content.split("---\n", 2)[1]
        props = dict(line.split(": ", 1) for line in frontmatter.splitlines())
        self.assertEqual(json.loads(props["type"]), "paper")
        self.assertEqual(json.loads(props["recordId"]), "paper-alpha")
        self.assertEqual(json.loads(props["aliases"])[0], "Example paper alpha")
        self.assertEqual(first["manifest"]["fileCount"], len(first["files"]))
        self.assertEqual(first["manifest"]["noteCount"], sum(first["manifest"]["counts"].values()))
        self.assertEqual(first["manifest"]["sample"]["path"], entry(first, "question", "RQ1")["path"])
        self.assertNotIn(".obsidian", "\n".join(first["files"]))
        self.assertFalse(any(path.startswith("Personal/") for path in first["files"]))

    def test_original_source_citations_and_unverified_candidates_are_distinguished(self):
        state = starter_state()
        state["papers"][0]["doi"] = "10.1234/example.paper"
        state["papers"][0]["url"] = "https://example.org/original"
        result = build_vault(state)
        verified = markdown(result, "paper", "paper-alpha")
        self.assertIn("https://doi.org/10.1234/example.paper", verified)
        self.assertIn("Original publication:", verified)
        self.assertNotIn("verificationUrl", verified.split("## Recorded citation metadata", 1)[-1])

        unverified = markdown(result, "paper", "paper-beta")
        self.assertIn("Candidate URL (unverified; not a bibliography citation)", unverified)
        self.assertIn("Bibliographic verification:** unverified", unverified)
        self.assertTrue(any("Paper 'paper-beta' is unverified" in warning
                            for warning in result["manifest"]["warnings"]))
        start = text_file(result, "Generated/Start here.md")
        self.assertIn("Local notes, proposals, plans, experiment records", start)

    def test_synthesis_source_roles_locator_contribution_and_reverse_links(self):
        state = starter_state()
        state["syntheses"] = [{
            "id": "argument-1",
            "title": "Example comparison",
            "rq": "RQ1",
            "chapterId": "chapter-related",
            "status": "draft",
            "claim": "The claim remains a draft.",
            "comparison": "Recorded comparison.",
            "implication": "Recorded implication.",
            "limitations": "OPEN limitation.",
            "nextAction": "Read the source.",
            "paperSources": [{
                "paperId": "paper-alpha",
                "role": "challenges",
                "locator": "Section 4.2, Figure 3",
                "summary": "Results from a related setting qualify transfer.",
            }],
            "experimentIds": ["run-1"],
            "updated": "2026-11-17",
        }]
        state["experiments"] = [{
            "id": "run-1",
            "title": "Planned run",
            "status": "planned",
            "condition": "C1",
            "config": "weights OPEN",
            "seed": 7,
            "protocol": "Thresholds TBD",
            "result": "",
            "artifact": "",
        }]
        result = build_vault(state)
        synthesis = markdown(result, "synthesis", "argument-1")
        self.assertIn("**Role:** challenges", synthesis)
        self.assertIn("**Exact locator:** Section 4.2, Figure 3", synthesis)
        self.assertIn("**Contribution:** Results from a related setting qualify transfer.", synthesis)
        self.assertIn("weights OPEN", markdown(result, "experiment", "run-1"))
        self.assertIn("Thresholds TBD", markdown(result, "experiment", "run-1"))
        self.assertIn("not a publication or bibliography entry", markdown(result, "experiment", "run-1"))
        self.assertIn("https://example.org/alpha", synthesis)
        self.assertIn("[[Generated/Experiments/", markdown(result, "question", "RQ1"))

        question = markdown(result, "question", "RQ1")
        paper = markdown(result, "paper", "paper-alpha")
        chapter = markdown(result, "chapter", "chapter-related")
        run = markdown(result, "experiment", "run-1")
        self.assertIn("[[Generated/Arguments/", question)
        self.assertIn("[[Generated/Arguments/", paper)
        self.assertIn("[[Generated/Arguments/", chapter)
        self.assertIn("[[Generated/Arguments/", run)
        self.assertEqual(result["manifest"]["sample"]["path"], entry(result, "synthesis", "argument-1")["path"])

    def test_missing_references_are_visible_and_source_details_survive(self):
        state = starter_state()
        state["syntheses"] = [{
            "id": "orphan-argument",
            "title": "Orphan source",
            "rq": "RQ99",
            "chapterId": "chapter-missing",
            "status": "draft",
            "paperSources": [{
                "paperId": "paper-deleted",
                "role": "supports",
                "locator": "Table 8, row 2",
                "summary": "The deleted source contributed this note.",
            }],
            "experimentIds": ["run-deleted"],
        }]
        result = build_vault(state)
        content = markdown(result, "synthesis", "orphan-argument")
        self.assertIn("Missing question: RQ99", content)
        self.assertIn("Missing chapter: chapter-missing", content)
        self.assertIn("Missing paper: paper-deleted", content)
        self.assertIn("Table 8, row 2", content)
        self.assertIn("The deleted source contributed this note.", content)
        self.assertIn("Missing experiment: run-deleted", content)
        self.assertTrue(any("Dangling paper reference: paper-deleted" in warning
                            for warning in result["manifest"]["warnings"]))

    def test_optional_tasks_and_linked_action_notes(self):
        state = starter_state()
        state["syntheses"] = [{
            "id": "argument-1", "title": "Claim", "rq": "RQ1",
            "paperSources": [], "experimentIds": [],
        }]
        state["tasks"] = [{
            "id": "task-link", "title": "Draft paragraph", "synthesisId": "argument-1",
            "rq": "RQ1", "status": "next", "due": "2027-02-01",
        }]
        included = build_vault(state, include_tasks=True)
        excluded = build_vault(state, include_tasks=False)
        self.assertIn(entry(included, "task", "task-link")["path"], included["files"])
        self.assertIn("[[Generated/Actions/", markdown(included, "synthesis", "argument-1"))
        self.assertEqual(excluded["manifest"]["counts"]["task"], 0)
        self.assertFalse(any(item["kind"] == "task" for item in excluded["manifest"]["entries"]))
        self.assertFalse(any(path.startswith("Generated/Actions/") for path in excluded["files"]))

    def test_attachment_bytes_missing_files_and_preview_never_reads_bytes(self):
        state = starter_state()
        state["papers"][0]["attachment"] = {"id": "up:../pdf", "name": "../original paper.pdf", "size": 13}
        calls = []

        def reader(attachment_id):
            calls.append(attachment_id)
            return b"%PDF-test-data", {"name": "original paper.pdf", "size": 14}

        preview = build_vault(
            state, include_attachments=True, attachment_reader=reader,
            preview_only=True, exported_at="2026-11-17",
        )
        self.assertEqual(calls, [])
        self.assertEqual(preview["manifest"]["attachmentCount"], 1)
        self.assertEqual(preview["manifest"]["attachmentBytes"], 13)
        self.assertEqual(preview["manifest"]["attachmentPaths"][0]["estimatedBytes"], 13)
        self.assertEqual(preview["manifest"]["attachmentPaths"][0]["status"], "estimated")
        self.assertTrue(any("availability was not checked" in warning
                            for warning in preview["manifest"]["warnings"]))

        actual = build_vault(state, include_attachments=True, attachment_reader=reader)
        self.assertEqual(calls, ["up:../pdf"])
        attachment = actual["manifest"]["attachmentPaths"][0]
        self.assertEqual(attachment["status"], "included")
        self.assertEqual(actual["files"][attachment["path"]], b"%PDF-test-data")
        self.assertEqual(actual["manifest"]["attachmentBytes"], len(b"%PDF-test-data"))
        paper = markdown(actual, "paper", "paper-alpha")
        self.assertIn(f"[[{attachment['path']}|original paper.pdf]]", paper)
        self.assertEqual(preview["manifest"]["fileCount"], len(preview["files"]) + 1)
        self.assertNotIn("../", attachment["path"])

        def missing(_attachment_id):
            raise FileNotFoundError("not present")

        failed = build_vault(state, include_attachments=True, attachment_reader=missing)
        failed_meta = failed["manifest"]["attachmentPaths"][0]
        self.assertEqual(failed_meta["status"], "missing")
        self.assertNotIn(failed_meta["path"], failed["files"])
        self.assertIn("No file link was created", markdown(failed, "paper", "paper-alpha"))
        self.assertTrue(any("could not be read" in warning for warning in failed["manifest"]["warnings"]))

    def test_wiki_alias_escaping_and_path_collisions_are_safe(self):
        state = starter_state()
        state["notes"] = [{
            "id": "CON/../Ａ",
            "title": "Odd [title]|name\nnext",
            "body": "Keep this body.",
            "kind": "working",
            "chapterId": "chapter-related",
        }, {
            "id": "con/../A",
            "title": "Second note",
            "body": "",
        }]
        state["project"]["rq"].append({
            "id": "CON/../Ａ", "title": "Question collision [x]|y", "question": "OPEN",
        })
        result = build_vault(state)
        note_entry = entry(result, "note", "CON/../Ａ")
        question_entry = entry(result, "question", "CON/../Ａ")
        self.assertNotEqual(note_entry["path"], question_entry["path"])
        note_path = note_entry["path"]
        self.assertNotIn("..", note_path)
        self.assertTrue(note_path.isascii())
        self.assertEqual(len({path.casefold() for path in result["files"]}), len(result["files"]))
        question = markdown(result, "question", "CON/../Ａ")
        note = markdown(result, "note", "CON/../Ａ")
        self.assertIn("Odd [title]|name", note)
        self.assertIn("Question collision", question)
        chapter = markdown(result, "chapter", "chapter-related")
        self.assertIn(r"[[Generated/Notes/", chapter)
        self.assertIn(r"Odd \[title\]\|name next]]", chapter)
        self.assertNotEqual(
            entry(result, "note", "CON/../Ａ")["path"],
            entry(result, "note", "con/../A")["path"],
        )

    def test_duplicate_cross_type_ids_unsafe_ids_and_no_mutation(self):
        state = starter_state()
        state["papers"].append(copy.deepcopy(state["papers"][0]))
        state["papers"][-1]["title"] = "Duplicate paper record"
        state["experiments"] = [{"id": "../CON:sample", "title": "Unsafe ID", "config": "OPEN"}]
        before = copy.deepcopy(state)
        result = build_vault(state)
        self.assertEqual(state, before)
        record_snapshot = json.loads(result["files"]["Generated/desk-records.json"])
        self.assertEqual(record_snapshot["records"]["paper"], state["papers"])
        paper_entries = [item for item in result["manifest"]["entries"]
                         if item["kind"] == "paper" and item["id"] == "paper-alpha"]
        self.assertEqual(len(paper_entries), 2)
        self.assertNotEqual(paper_entries[0]["path"], paper_entries[1]["path"])
        unsafe = entry(result, "experiment", "../CON:sample")["path"]
        self.assertNotIn("..", unsafe)
        self.assertNotIn("CON:", unsafe)
        self.assertTrue(any("Duplicate paper ID" in warning for warning in result["manifest"]["warnings"]))

    def test_legacy_state_without_syntheses_and_empty_questions(self):
        state = starter_state()
        state.pop("syntheses")
        result = build_vault(state, include_tasks=False)
        self.assertEqual(result["manifest"]["counts"]["synthesis"], 0)
        self.assertEqual(result["manifest"]["counts"]["task"], 0)
        self.assertEqual(result["manifest"]["sample"]["path"], entry(result, "question", "RQ1")["path"])

        empty = build_vault({"project": {"title": "Empty"}})
        self.assertEqual(empty["manifest"]["sample"]["path"], "Generated/Start here.md")
        self.assertEqual(empty["manifest"]["counts"], {kind: 0 for kind in (
            "question", "paper", "synthesis", "experiment", "chapter", "note", "task"
        )})

    def test_preview_includes_estimated_attachment_paths_when_files_are_excluded(self):
        state = starter_state()
        state["papers"][0]["attachment"] = {"id": "preview-upload", "name": "file.pdf", "size": 22}
        result = build_vault(state, include_attachments=False, preview_only=True)
        meta = result["manifest"]["attachmentPaths"][0]
        self.assertEqual(meta["path"].split("/")[1], "Attachments")
        self.assertEqual(meta["estimatedBytes"], 22)
        self.assertEqual(meta["status"], "omitted")
        self.assertEqual(result["manifest"]["attachmentCount"], 0)
        self.assertTrue(any("excluded from this export" in warning for warning in result["manifest"]["warnings"]))


if __name__ == "__main__":
    unittest.main()
