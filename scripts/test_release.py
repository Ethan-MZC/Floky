import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

import release
import package_helper
import webstore


class HelperTests(unittest.TestCase):
    def test_rejects_old_chat_only_host(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "FlokyBridge.exe").write_bytes(b"bridge")
            (root / "FlokyCodex.exe").write_bytes(b"chat only")
            with self.assertRaisesRegex(ValueError, "SDK dispatch"):
                package_helper.windows_hosts(root)


class VersionTests(unittest.TestCase):
    def test_increments_reset_lower_parts(self):
        self.assertEqual(release.bump("0.27.1", "patch"), "0.27.2")
        self.assertEqual(release.bump("0.27.1", "minor"), "0.28.0")
        self.assertEqual(release.bump("0.27.1", "major"), "1.0.0")
        with self.assertRaises(ValueError):
            release.bump("0.27.65535", "patch")

    def test_chrome_limits_and_repository_format(self):
        for version in ["0.0.0", "01.2.3", "1.02.3", "1.2.65536", "1.2.3-rc", "1.2", "1.2.3.4", "1.2.-1"]:
            with self.subTest(version=version), self.assertRaises(ValueError):
                release.parse_version(version)
        self.assertEqual(release.parse_version("1.2.3"), release.parse_version("1.2.3.0", chrome=True))
        self.assertEqual(release.parse_version("0.27.65535"), (0, 27, 65535, 0))

    def test_monotonic_versions_and_retry(self):
        release.check_history("0.10.0", ["v0.9.9"], "0.9.9")
        release.check_history("0.10.0", ["v0.10.0"], "0.9.9", same_commit=True)
        for tags, base in [(["v0.10.0"], "0.9.9"), (["v0.10.0.1"], "0.9.9"), ([], "0.11.0")]:
            with self.assertRaises(ValueError):
                release.check_history("0.10.0", tags, base)

    def test_prepare_and_package_in_isolation(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            for name in ("README.md", "CHANGELOG.md", "LICENSE"):
                shutil.copy(release.ROOT / name, root)
            source = root / "extension"
            shutil.copytree(release.ROOT / "extension", source, ignore=shutil.ignore_patterns("dist"))
            (root / "docs/releases").mkdir(parents=True)
            (root / ".env").write_text("unrelated")
            (source / "local.js").write_text("unrelated")
            (source / "security-config.js").write_text("private build configuration")
            (source / "dist").mkdir()
            (source / "dist/helper.zip").write_bytes(b"local helper")
            (root / "old/dist").mkdir(parents=True)
            (root / "old/chat-markdown.js").write_text("archived")
            (root / "old/dist/backup.zip").write_bytes(b"private")
            original = json.loads(release.read(source / "manifest.json"))
            target = release.bump(original["version"], "minor")
            with self.assertRaises(ValueError):
                release.prepare(root, "minor", "Notes", ["v" + target])
            self.assertEqual(json.loads(release.read(source / "manifest.json")), original)
            summary = "선택한 단계에서 주석 검토"
            self.assertEqual(release.prepare(root, "minor", summary, []), target)
            self.assertEqual(release.read(root / "docs/releases" / (target + ".md")).strip(), summary)
            self.assertEqual(release.package(root), release.package(root))
            self.assertEqual(release.package(root, preview=True), release.package(root))
            preview = root / "dist/preview/extension"
            self.assertTrue((preview / "manifest.json").is_file())
            self.assertFalse((preview / "dist").exists())
            (preview / "unrelated.txt").write_text("keep")
            with self.assertRaisesRegex(ValueError, "unrelated"):
                release.package(root, preview=True)
            with ZipFile(root / "dist" / f"Floky-{target}.zip") as archive:
                self.assertEqual(json.loads(archive.read("manifest.json")), dict(original, version=target))
                self.assertIn("flow-context.js", archive.namelist())
                self.assertFalse(any(name.startswith(("dist/", "extension/", "tests/")) for name in archive.namelist()))
                self.assertIn("mcp-panel.js", archive.namelist())
                for script in ("core-model", "core-planner", "core-routes", "core-fields", "core-bindings", "core-execution", "core-registry", "core-script", "core-goals", "core-recovery", "studio-core", "action-catalog"):
                    self.assertIn(script + ".js", archive.namelist())
                self.assertIn("lucide-icons.js", archive.namelist())
                self.assertNotIn("chat-markdown.js", archive.namelist())
                self.assertFalse(any(name.startswith("old/") for name in archive.namelist()))
                self.assertIn("vendor/lobe-icons/LICENSE", archive.namelist())
                self.assertIn("vendor/lobe-icons/codex-color.svg", archive.namelist())
                self.assertFalse(any(name.startswith("mcp/") or name.endswith(".exe") for name in archive.namelist()))
                self.assertIn("fonts/OFL.txt", archive.namelist())
                self.assertFalse({".env", "local.js", "CHANGELOG.md"} & set(archive.namelist()))
                self.assertFalse(any(name.startswith(("security-", "security.")) for name in archive.namelist()))
                self.assertIsNone(archive.testzip())
            (source / "flow-context.js").unlink()
            with self.assertRaisesRegex(ValueError, "Missing file"):
                release.package(root)

    def test_public_entry_point_cannot_pull_in_enterprise_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            source = root / "extension"
            source.mkdir()
            shutil.copy(release.ROOT / release.MANIFEST, source)
            for name in ("worker.js", "sidepanel.html", "sidepanel.js"):
                (source / name).write_text("")
            with patch.object(release, "check_docs"):
                for name in ("security-panel.js", "security-config.js", "security.css"):
                    (source / "sidepanel.html").write_text(f'<script src="{name}"></script>')
                    for options in ({}, {"admin": True}, {"preview": True}):
                        with self.subTest(name=name, **options), self.assertRaisesRegex(ValueError, "Enterprise"):
                            release.package(root, **options)
            self.assertFalse((root / "dist").exists())


def status(state="PUBLISHED", version="0.27.1"):
    key = "publishedItemRevisionStatus" if state == "PUBLISHED" else "submittedItemRevisionStatus"
    return {key: {"state": state, "distributionChannels": [{"crxVersion": version}]}}


class StoreTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.archive = Path(temp.name) / "extension.zip"
        with ZipFile(self.archive, "w") as archive:
            archive.writestr("manifest.json", '{"version":"0.28.0"}')
        self.call = Mock()

    def submit(self, *responses):
        self.call.side_effect = responses
        return webstore.submit(self.call, "0.28.0", self.archive, pause=lambda _: None)

    def test_never_replace_existing_review_or_newer_version(self):
        for state in ["PENDING_REVIEW", "STAGED", "PUBLISHED"]:
            self.assertIn("Skipped", self.submit(status(state, "0.28.0")))
        for current in [status("PENDING_REVIEW"), status("STAGED"), status("PUBLISHED", "0.29.0"),
                        status("REJECTED", "0.28.0"), {"lastAsyncUploadState": "IN_PROGRESS"}]:
            with self.assertRaises(RuntimeError):
                self.submit(current)
        self.assertTrue(all(c.args == ("fetchStatus",) for c in self.call.call_args_list))

    def test_failed_or_mismatched_upload_stops_before_publish(self):
        for result in [{"uploadState": "FAILED"}, {"uploadState": "SUCCEEDED", "crxVersion": "0.30.0"}]:
            with self.assertRaises(RuntimeError):
                self.submit(status(), result)
        self.assertFalse(any(c.args[0] == "publish" for c in self.call.call_args_list))

    def test_in_progress_must_finish(self):
        progress = {"lastAsyncUploadState": "IN_PROGRESS"}
        with self.assertRaisesRegex(RuntimeError, "not confirmed"):
            self.submit(status(), {"uploadState": "IN_PROGRESS"}, *([progress] * 30))
        self.assertFalse(any(c.args[0] == "publish" for c in self.call.call_args_list))

    def test_async_upload_then_submit_for_review(self):
        result = self.submit(status(), {"uploadState": "IN_PROGRESS"},
                             {"lastAsyncUploadState": "SUCCEEDED"}, {"state": "PENDING_REVIEW"})
        self.assertIn("PENDING_REVIEW", result)
        self.assertEqual([c.args[0] for c in self.call.call_args_list], ["fetchStatus", "upload", "fetchStatus", "publish"])

    @patch("webstore.urlopen")
    def test_v2_requests_use_zip_and_normal_review(self, urlopen):
        item = "publishers/example/items/" + "a" * 32
        replies = [status(), {"uploadState": "SUCCEEDED", "crxVersion": "0.28.0"}, {"state": "PENDING_REVIEW"}]
        urlopen.return_value.__enter__.return_value.read.side_effect = [json.dumps(dict(reply, name=item)) for reply in replies]
        client = webstore.store_client("example", "a" * 32, "test-token")
        webstore.submit(client, "0.28.0", self.archive)
        check, upload, publish = [c.args[0] for c in urlopen.call_args_list]
        self.assertEqual(check.get_method(), "GET")
        self.assertEqual(upload.full_url, "https://chromewebstore.googleapis.com/upload/v2/" + item + ":upload")
        self.assertEqual(upload.data, self.archive.read_bytes())
        self.assertEqual(publish.full_url, "https://chromewebstore.googleapis.com/v2/" + item + ":publish")
        self.assertEqual(json.loads(publish.data), {"publishType": "DEFAULT_PUBLISH"})
