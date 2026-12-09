import copy
import http.client
import io
import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.parse import urlencode
from zipfile import ZipFile
from unittest.mock import patch

from server import create_server


class ObsidianAPITests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="thesis-obsidian-api-")
        self.server = create_server(port=0, data_dir=self.directory.name, seed_path=Path(__file__).resolve().parent / "fixtures" / "sample-state.json")
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.directory.cleanup()

    def get(self, path, headers=None):
        client = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        client.request("GET", path, headers=headers or {})
        response = client.getresponse()
        result = (response.status, dict(response.getheaders()), response.read())
        client.close()
        return result

    def test_preview_export_and_note_selection_are_read_only(self):
        before = self.server.store.current()
        status, _, body = self.get("/api/health")
        self.assertEqual(status, 200)
        self.assertIn("obsidian-vault", json.loads(body)["features"])
        status, _, body = self.get("/api/obsidian/preview?revision=0")
        self.assertEqual(status, 200)
        preview = json.loads(body)
        self.assertEqual(preview["counts"]["task"], 24)
        self.assertEqual(preview["counts"]["synthesis"], 0)
        self.assertEqual(preview["revision"], 0)
        paper = next(e for e in preview["entries"] if e["kind"] == "paper")
        status, _, body = self.get("/api/obsidian/preview?" + urlencode({"revision": 0, "note": paper["path"]}))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["sample"]["path"], paper["path"])
        status, headers, body = self.get("/api/obsidian/export?revision=0")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "application/zip")
        with ZipFile(io.BytesIO(body)) as archive:
            self.assertEqual(archive.testzip(), None)
            self.assertIn("Generated/Start here.md", archive.namelist())
            self.assertIn("Generated/desk-records.json", archive.namelist())
            manifest = json.loads(archive.read("Generated/export-manifest.json"))
            self.assertEqual(manifest["fileCount"], len(archive.namelist()))
            self.assertEqual(manifest["revision"], 0)
            self.assertFalse(any(name.startswith(("Personal/", ".obsidian/")) for name in archive.namelist()))
        self.assertEqual(self.server.store.current(), before)
        self.assertFalse(self.server.store.state_path.exists(), "Exporting the seed must not create a saved plan")

    def test_optional_actions_and_offline_working_copies(self):
        current = self.server.store.current()
        state = copy.deepcopy(current["state"])
        upload = self.server.store.add_attachment("source copy.pdf", b"%PDF-offline-fixture")
        state["papers"][0]["attachment"] = upload
        saved = self.server.store.save(state, current["revision"])
        revision = saved["revision"]
        with patch.object(self.server.store, "read_attachment", side_effect=AssertionError("preview read bytes")):
            status, _, body = self.get(f"/api/obsidian/preview?revision={revision}&tasks=0&attachments=1")
        self.assertEqual(status, 200)
        preview = json.loads(body)
        self.assertEqual(preview["counts"]["task"], 0)
        self.assertEqual(preview["attachmentCount"], 1)
        self.assertEqual(preview["attachmentBytes"], len(b"%PDF-offline-fixture"))
        status, _, body = self.get(f"/api/obsidian/export?revision={revision}&tasks=0&attachments=1")
        self.assertEqual(status, 200)
        with ZipFile(io.BytesIO(body)) as archive:
            manifest = json.loads(archive.read("Generated/export-manifest.json"))
            path = manifest["attachmentPaths"][0]["path"]
            self.assertEqual(archive.read(path), b"%PDF-offline-fixture")
            paper_path = next(e["path"] for e in manifest["entries"] if e["id"] == state["papers"][0]["id"])
            self.assertIn(f"[[{path}|source copy.pdf]]", archive.read(paper_path).decode())
            self.assertFalse(any(name.startswith("Generated/Actions/") for name in archive.namelist()))
            self.assertEqual(manifest["fileCount"], len(archive.namelist()))
        self.assertEqual(self.server.store.current(), saved)

    def test_stale_revision_and_invalid_options_do_not_export(self):
        current = self.server.store.current()
        self.server.store.save(current["state"], current["revision"])
        for endpoint in ("preview", "export"):
            status, _, body = self.get(f"/api/obsidian/{endpoint}?revision=0")
            self.assertEqual(status, 409)
            self.assertIn("changed", json.loads(body)["error"])
        for query in ("tasks=true", "tasks=0&tasks=1", "revision=-1", "unknown=1"):
            status, _, _ = self.get("/api/obsidian/preview?" + query)
            self.assertEqual(status, 400)
        status, _, _ = self.get("/api/obsidian/preview?" + urlencode({"note": "../../state.json"}))
        self.assertEqual(status, 404)

    def test_export_keeps_local_request_protection(self):
        status, _, _ = self.get("/api/obsidian/export", {"Origin": "https://example.org"})
        self.assertEqual(status, 403)


if __name__ == "__main__":
    unittest.main()
