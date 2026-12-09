import copy
import http.client
import json
from pathlib import Path
import sys
import tempfile
import threading
import urllib.parse
import zipfile
import io
import unittest


PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

import server


def make_seed():
    return {
        "schemaVersion": 1,
        "project": {
            "title": "Example thesis",
            "rq": [{"id": "RQ1", "title": "When does probing pay?"}],
            "reviewStart": "2026-11-30",
            "thesisStart": "2027-01-11",
            "defence": "2027-09-10",
            "breakStart": "2027-02-08",
            "breakEnd": "2027-02-19",
            "weeklyHours": 40,
            "wipLimit": 3,
            "focusMinutes": 50,
        },
        "phases": [],
        "milestones": [],
        "tasks": [],
        "papers": [],
        "notes": [],
        "experiments": [],
        "reviews": [],
        "sessions": [],
        "searches": [],
        "decisions": [],
        "chapters": [],
    }


def make_synthesis(**overrides):
    synthesis = {"id": "synthesis-one", "status": "draft"}
    synthesis.update(overrides)
    return synthesis


class WorkbenchServerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.seed_path = self.root / "seed.json"
        self.seed_path.write_text(json.dumps(make_seed()), encoding="utf-8")
        self.data_dir = self.root / "data"
        self.server, self.thread = self._start_server(self.data_dir)

    def tearDown(self):
        self._stop_server()
        self.temporary.cleanup()

    def _start_server(self, data_dir):
        httpd = server.create_server(
            port=0,
            data_dir=data_dir,
            seed_path=self.seed_path,
            app_dir=self.root / "app",
        )
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        return httpd, thread

    def _stop_server(self):
        if getattr(self, "server", None) is not None:
            self.server.shutdown()
            self.server.server_close()
            self.thread.join(timeout=2)
            self.server = None

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection(
            "127.0.0.1", self.server.server_port, timeout=5
        )
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        status = response.status
        response_headers = dict(response.getheaders())
        response_body = response.read()
        connection.close()
        return status, response_headers, response_body

    def get_state(self):
        status, _headers, body = self.request("GET", "/api/state")
        self.assertEqual(status, 200, body.decode("utf-8", errors="replace"))
        return json.loads(body)

    def put_state(self, state, revision):
        body = json.dumps({"state": state, "revision": revision}).encode("utf-8")
        return self.request(
            "PUT",
            "/api/state",
            body,
            {"Content-Type": "application/json"},
        )

    def test_stale_revision_returns_conflict_and_preserves_current_state(self):
        initial = self.get_state()
        first = copy.deepcopy(initial["state"])
        first["project"]["title"] = "Saved edit"
        first["syntheses"] = [make_synthesis(claim="Saved synthesis")]
        status, _headers, saved_body = self.put_state(first, 0)
        self.assertEqual(status, 200, saved_body.decode())
        self.assertEqual(json.loads(saved_body)["revision"], 1)

        stale = copy.deepcopy(initial["state"])
        stale["project"]["title"] = "Stale edit"
        stale["syntheses"] = [make_synthesis(claim="Stale synthesis")]
        status, _headers, conflict_body = self.put_state(stale, 0)
        self.assertEqual(status, 409)
        conflict = json.loads(conflict_body)
        self.assertEqual(conflict["revision"], 1)
        self.assertEqual(conflict["state"]["project"]["title"], "Saved edit")
        self.assertEqual(
            conflict["state"]["syntheses"][0]["claim"], "Saved synthesis"
        )
        self.assertEqual(self.get_state()["state"]["project"]["title"], "Saved edit")

    def test_legacy_state_and_backup_without_syntheses_remain_compatible(self):
        legacy_state = make_seed()
        legacy_envelope = {"state": legacy_state, "revision": 7}
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "state.json").write_text(
            json.dumps(legacy_envelope), encoding="utf-8"
        )

        loaded = self.get_state()
        self.assertEqual(loaded, legacy_envelope)
        self.assertNotIn("syntheses", loaded["state"])

        old_backup = io.BytesIO()
        with zipfile.ZipFile(old_backup, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("state.json", json.dumps(legacy_envelope))
            archive.writestr("attachments.json", "{}")

        restored_data = self.root / "legacy-restored-data"
        self._stop_server()
        self.server, self.thread = self._start_server(restored_data)
        status, _headers, response_body = self.request(
            "POST", "/api/restore", old_backup.getvalue()
        )
        self.assertEqual(status, 200, response_body.decode())
        restored = json.loads(response_body)
        self.assertEqual(restored["state"], legacy_state)
        self.assertNotIn("syntheses", restored["state"])
        self.assertEqual(self.get_state()["state"], legacy_state)

    def test_synthesis_validation_accepts_optional_draft_fields_and_dangling_links(self):
        state = make_seed()
        state["syntheses"] = [
            make_synthesis(
                paperSources=[{"paperId": "deleted-paper"}],
                experimentIds=["deleted-experiment"],
            )
        ]
        self.assertIs(server.validate_state(state), state)

    def test_synthesis_validation_rejects_malformed_optional_fields(self):
        def with_syntheses(rows):
            state = make_seed()
            state["syntheses"] = rows
            return state

        optional_text_fields = (
            "title",
            "rq",
            "chapterId",
            "claim",
            "comparison",
            "implication",
            "limitations",
            "nextAction",
            "updated",
        )
        invalid_cases = [
            ("collection is not an array", {}),
            ("record is not an object", [None]),
            ("id is missing", [{"status": "draft"}]),
            ("id is blank", [make_synthesis(id="  ")]),
            ("id is not a string", [make_synthesis(id=1)]),
            (
                "ids are duplicated",
                [make_synthesis(), make_synthesis()],
            ),
            ("status is missing", [{"id": "synthesis-one"}]),
            ("status is invalid", [make_synthesis(status="planned")]),
            ("status is not a string", [make_synthesis(status=[])]),
            ("paperSources is not an array", [make_synthesis(paperSources={})]),
            ("paper source is not an object", [make_synthesis(paperSources=["p1"])]),
            (
                "paper source id is blank",
                [make_synthesis(paperSources=[{"paperId": "  "}])],
            ),
            (
                "paper source id is not a string",
                [make_synthesis(paperSources=[{"paperId": 7}])],
            ),
            (
                "paper source role has the wrong type",
                [make_synthesis(paperSources=[{"paperId": "p1", "role": []}])],
            ),
            (
                "paper source role is unknown",
                [
                    make_synthesis(
                        paperSources=[{"paperId": "p1", "role": "neutral"}]
                    )
                ],
            ),
            (
                "paper source role is null",
                [make_synthesis(paperSources=[{"paperId": "p1", "role": None}])],
            ),
            (
                "paper source locator is not text",
                [
                    make_synthesis(
                        paperSources=[{"paperId": "p1", "locator": 4}]
                    )
                ],
            ),
            (
                "paper source summary is not text",
                [
                    make_synthesis(
                        paperSources=[{"paperId": "p1", "summary": None}]
                    )
                ],
            ),
            ("experimentIds is not an array", [make_synthesis(experimentIds="e1")]),
            (
                "experiment id is blank",
                [make_synthesis(experimentIds=[" "])],
            ),
            (
                "experiment id is not a string",
                [make_synthesis(experimentIds=[1])],
            ),
            (
                "experiment ids are duplicated",
                [make_synthesis(experimentIds=["e1", "e1"])],
            ),
        ]
        invalid_cases.extend(
            (f"{field} is not text", [make_synthesis(**{field: False})])
            for field in optional_text_fields
        )

        for description, syntheses in invalid_cases:
            with self.subTest(description=description):
                with self.assertRaises(ValueError):
                    server.validate_state(with_syntheses(syntheses))

        current = self.get_state()
        invalid_state = copy.deepcopy(current["state"])
        invalid_state["syntheses"] = [
            make_synthesis(paperSources=[{"paperId": "p1", "locator": 17}])
        ]
        status, _headers, response_body = self.put_state(
            invalid_state, current["revision"]
        )
        self.assertEqual(status, 400, response_body.decode())
        self.assertEqual(self.get_state(), current)

    def test_state_persists_across_restart_and_keeps_rolling_snapshot(self):
        state = self.get_state()["state"]
        state["project"]["title"] = "Persisted title"
        status, _headers, body = self.put_state(state, 0)
        self.assertEqual(status, 200, body.decode())
        self.assertEqual(json.loads(body)["revision"], 1)

        snapshots = list((self.data_dir / "backups").glob("state-r0-*.json"))
        self.assertEqual(len(snapshots), 1)
        self.assertEqual(json.loads(snapshots[0].read_text(encoding="utf-8"))["revision"], 0)

        self._stop_server()
        self.server, self.thread = self._start_server(self.data_dir)
        loaded = self.get_state()
        self.assertEqual(loaded["revision"], 1)
        self.assertEqual(loaded["state"]["project"]["title"], "Persisted title")

    def test_attachment_and_backup_restore_round_trip(self):
        state = self.get_state()["state"]
        state["project"]["title"] = "State inside backup"
        synthesis = make_synthesis(
            title="Example thesis",
            rq="RQ1",
            chapterId="deleted-chapter",
            status="ready",
            claim="A probe is useful when its expected information value exceeds its cost.",
            comparison="Compared with acting immediately, probing adds time but reduces uncertainty.",
            implication="Choose the next probe using its likely value and practical cost.",
            limitations="The estimate rests on a small local sample.",
            nextAction="Gather a second task-level observation.",
            updated="2026-11-16T10:15:00Z",
            paperSources=[
                {
                    "paperId": "deleted-paper",
                    "role": "supports",
                    "locator": "pp. 12-14, Table 2; DOI page section 4.1",
                    "summary": "Reports the measurement used for the comparison.",
                    "customSourceField": {"reviewed": True},
                }
            ],
            experimentIds=["deleted-experiment"],
            customSynthesisField={"confidence": "provisional", "reviewer": "local"},
        )
        state["syntheses"] = [synthesis]
        status, _headers, body = self.put_state(state, 0)
        self.assertEqual(status, 200, body.decode())

        original_name = "café notes.pdf"
        upload_body = b"%PDF-1.4 test attachment"
        encoded_name = urllib.parse.quote(original_name, safe="-_.!~*'()")
        status, _headers, body = self.request(
            "POST",
            "/api/attachments",
            upload_body,
            {"X-File-Name": encoded_name, "Content-Type": "application/pdf"},
        )
        self.assertEqual(status, 201, body.decode())
        attachment = json.loads(body)
        self.assertEqual(attachment["name"], original_name)
        self.assertEqual(attachment["size"], len(upload_body))

        status, response_headers, downloaded = self.request(
            "GET", attachment["url"]
        )
        self.assertEqual(status, 200)
        self.assertEqual(downloaded, upload_body)
        self.assertTrue(response_headers["Content-Disposition"].startswith("inline;"))
        status, response_headers, head_body = self.request("HEAD", attachment["url"])
        self.assertEqual(status, 200)
        self.assertEqual(head_body, b"")
        self.assertEqual(int(response_headers["Content-Length"]), len(upload_body))

        status, _headers, active_attachment_body = self.request(
            "POST",
            "/api/attachments",
            b"<script>should remain a download</script>",
            {"X-File-Name": "unsafe.html"},
        )
        self.assertEqual(status, 201)
        active_attachment = json.loads(active_attachment_body)
        status, response_headers, _body = self.request(
            "GET", active_attachment["url"]
        )
        self.assertEqual(status, 200)
        self.assertEqual(response_headers["Content-Type"], "application/octet-stream")
        self.assertTrue(response_headers["Content-Disposition"].startswith("attachment;"))

        current = self.get_state()
        current["state"]["papers"].append(
            {"id": "paper-one", "title": "Attached paper", "attachment": attachment}
        )
        status, _headers, body = self.put_state(current["state"], current["revision"])
        self.assertEqual(status, 200, body.decode())
        status, _headers, backup = self.request("GET", "/api/backup")
        self.assertEqual(status, 200)
        self.assertEqual(zipfile.is_zipfile(io.BytesIO(backup)), True)

        restored_data = self.root / "restored-data"
        self._stop_server()
        self.server, self.thread = self._start_server(restored_data)
        status, _headers, restore_response = self.request(
            "POST", "/api/restore", backup
        )
        self.assertEqual(status, 200, restore_response.decode())
        restored = json.loads(restore_response)
        self.assertEqual(restored["state"]["project"]["title"], "State inside backup")
        self.assertEqual(restored["revision"], 3)
        self.assertEqual(restored["state"]["papers"][0]["attachment"]["id"], attachment["id"])
        self.assertEqual(restored["state"]["syntheses"], [synthesis])
        self.assertTrue(list((restored_data / "backups").glob("restore-*.zip")))

        status, _headers, downloaded = self.request("GET", attachment["url"])
        self.assertEqual(status, 200)
        self.assertEqual(downloaded, upload_body)
        self.assertEqual(self.get_state()["state"], restored["state"])

    def test_restore_rejects_traversal_and_malformed_archives_without_changes(self):
        before = self.get_state()
        traversal = io.BytesIO()
        with zipfile.ZipFile(traversal, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(
                "state.json",
                json.dumps({"state": before["state"], "revision": before["revision"]}),
            )
            archive.writestr("attachments.json", "{}")
            archive.writestr("../escaped.txt", "outside")
        status, _headers, body = self.request(
            "POST", "/api/restore", traversal.getvalue()
        )
        self.assertEqual(status, 400)
        self.assertIn("unsafe path", json.loads(body)["error"])
        self.assertFalse((self.root / "escaped.txt").exists())
        self.assertEqual(self.get_state(), before)

        status, _headers, _body = self.request(
            "POST", "/api/restore", b"not a ZIP archive"
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.get_state(), before)

        missing_file_state = copy.deepcopy(before["state"])
        missing_file_state["papers"].append(
            {"id": "paper-missing", "title": "Missing PDF", "attachment": {"id": "a" * 32}}
        )
        missing_file_zip = io.BytesIO()
        with zipfile.ZipFile(missing_file_zip, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("state.json", json.dumps({"state": missing_file_state, "revision": 0}))
            archive.writestr("attachments.json", "{}")
        status, _headers, body = self.request("POST", "/api/restore", missing_file_zip.getvalue())
        self.assertEqual(status, 400)
        self.assertIn("missing from the backup", json.loads(body)["error"])
        self.assertEqual(self.get_state(), before)

        invalid_state = io.BytesIO()
        with zipfile.ZipFile(invalid_state, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(
                "state.json",
                json.dumps({"state": {"schemaVersion": 1}, "revision": 5}),
            )
            archive.writestr("attachments.json", "{}")
        status, _headers, body = self.request(
            "POST", "/api/restore", invalid_state.getvalue()
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.get_state(), before)

    def test_browser_can_navigate_to_landing_page_without_opening_data_endpoints(self):
        app = self.root / "app"
        app.mkdir()
        (app / "index.html").write_text("<html><title>Thesis desk</title></html>")
        navigation = {
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
        }
        status, _headers, body = self.request("GET", "/", headers=navigation)
        self.assertEqual(status, 200)
        self.assertIn(b"Thesis desk", body)
        status, _headers, _body = self.request("GET", "/api/state", headers=navigation)
        self.assertEqual(status, 403)
        status, _headers, _body = self.request(
            "PUT", "/api/state", b"{}", {**navigation, "Content-Type": "application/json"}
        )
        self.assertEqual(status, 403)
        status, _headers, _body = self.request(
            "GET", "/", headers={**navigation, "Sec-Fetch-Mode": "cors"}
        )
        self.assertEqual(status, 403)

    def test_host_and_origin_checks_reject_remote_web_origins(self):
        status, _headers, _body = self.request(
            "GET",
            "/api/health",
            headers={"Host": f"example.com:{self.server.server_port}"},
        )
        self.assertEqual(status, 403)

        status, _headers, _body = self.request(
            "GET",
            "/api/health",
            headers={
                "Host": f"127.0.0.1:{self.server.server_port}",
                "Origin": "http://example.com",
            },
        )
        self.assertEqual(status, 403)

        local_origin = f"http://127.0.0.1:{self.server.server_port}"
        status, _headers, body = self.request(
            "GET",
            "/api/health",
            headers={
                "Host": f"127.0.0.1:{self.server.server_port}",
                "Origin": local_origin,
            },
        )
        self.assertEqual(status, 200, body.decode())




class WorkingProposalValidationTests(unittest.TestCase):
    def _state(self):
        import json
        from pathlib import Path
        return json.loads((Path(__file__).resolve().parent / "fixtures" / "sample-state.json").read_text(encoding="utf-8"))

    def test_seed_with_proposal_sections_is_valid(self):
        state = self._state()
        self.assertGreater(len(state["proposalSections"]), 5)
        server.validate_state(state)

    def test_plan_without_proposal_sections_is_valid(self):
        state = self._state()
        del state["proposalSections"]
        server.validate_state(state)

    def test_bad_proposal_sections_are_rejected(self):
        for sections in ("text", [{"id": "a", "title": "", "body": "x"}], [{"id": "a", "title": "t", "body": 1}],
                         [{"id": "a", "title": "t", "body": "x"}, {"id": "a", "title": "t", "body": "x"}],
                         [{"id": "a", "title": "t", "body": "x", "mark": "other"}]):
            state = self._state()
            state["proposalSections"] = sections
            with self.assertRaises(ValueError):
                server.validate_state(state)


if __name__ == "__main__":
    unittest.main()
