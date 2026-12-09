import http.client
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest

PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR))

import server
from search_service import SearchService, validate_topics

ANSWERS = {"title": "Setup test", "subtitle": "Why?", "programme": "Test programme", "reviewStart": "2026-11-30",
           "thesisStart": "2027-01-11", "defence": "2027-09-10", "breakStart": "", "breakEnd": "", "weeklyHours": 30,
           "rq": [{"question": "Does it work?"}]}


class FirstRunTests(unittest.TestCase):
    """A fresh clone has no saved state. It must ask for setup, then behave like any workspace."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.httpd = server.create_server(port=0, data_dir=Path(self.tmp.name) / "data")
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def call(self, method, path, body=None, content_type="application/json"):
        conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_port, timeout=5)
        conn.request(method, path, body=None if body is None else json.dumps(body).encode(), headers={"Content-Type": content_type} if body is not None else {})
        response = conn.getresponse()
        raw = response.read()
        conn.close()
        return response.status, (json.loads(raw) if raw[:1] in (b"{", b"[") else raw)

    def test_new_workspace_asks_for_setup_then_saves_the_plan(self):
        status, first = self.call("GET", "/api/state")
        self.assertEqual((status, first["revision"], first["state"]["project"]["setupComplete"]), (200, 0, False))
        self.assertFalse((Path(self.tmp.name) / "data" / "state.json").exists(), "reading must not create state")
        status, done = self.call("POST", "/api/setup", {"config": ANSWERS})
        self.assertEqual((status, done["revision"], done["state"]["project"]["title"]), (200, 1, "Setup test"))
        self.assertEqual(done["state"]["project"]["weeklyHours"], 30)
        self.assertTrue((Path(self.tmp.name) / "data" / "state.json").exists())
        status, again = self.call("GET", "/api/state")
        self.assertEqual((status, again["state"]["project"]["setupComplete"]), (200, True))

    def test_setup_runs_only_once(self):
        self.assertEqual(self.call("POST", "/api/setup", {"config": ANSWERS})[0], 200)
        status, body = self.call("POST", "/api/setup", {"config": {**ANSWERS, "title": "Overwrite"}})
        self.assertEqual(status, 409)
        self.assertEqual(self.call("GET", "/api/state")[1]["state"]["project"]["title"], "Setup test")

    def test_bad_answers_give_a_readable_error_and_save_nothing(self):
        status, body = self.call("POST", "/api/setup", {"config": {**ANSWERS, "thesisStart": "2026-12-01"}})
        self.assertEqual(status, 400)
        self.assertIn("thesis should start", body["error"])
        self.assertEqual(self.call("POST", "/api/setup", {"config": "nope"})[0], 400)
        self.assertEqual(self.call("POST", "/api/setup", {})[0], 400)
        self.assertEqual(self.call("POST", "/api/setup", {"config": ANSWERS}, "text/plain")[0], 415)
        self.assertFalse((Path(self.tmp.name) / "data" / "state.json").exists())

    def test_search_files_start_from_the_templates_inside_the_data_folder(self):
        research = Path(self.tmp.name) / "data" / "research"
        self.assertTrue((research / "search-queries.json").is_file())
        self.assertTrue((research / "search-protocol.md").is_file())
        doc = json.loads((research / "search-queries.json").read_text(encoding="utf-8"))
        validate_topics(doc["topics"])
        self.assertEqual(self.call("GET", "/api/search/config")[1]["topics"][0]["id"], "T1")

    def test_templates_do_not_overwrite_personal_files(self):
        research = Path(self.tmp.name) / "data" / "research"
        (research / "search-queries.json").write_text('{"topics": []}', encoding="utf-8")
        SearchService(research)
        self.assertEqual((research / "search-queries.json").read_text(encoding="utf-8"), '{"topics": []}')


if __name__ == "__main__":
    unittest.main()
