import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from zipfile import ZipFile

import store_queue as queue
import webstore
from test_release import status


class QueueTests(unittest.TestCase):
    version = "0.28.0"
    entry = ("commit", "queued", "a" * 64)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        file = Path(folder.name) / "archive.zip"
        with ZipFile(file, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"version": self.version}))
        self.mark = self.mock("mark")
        self.download = self.mock("download", return_value=file)
        self.candidate = self.mock("candidate", return_value=self.entry)

    def mock(self, name, **kwargs):
        target = patch("store_queue." + name, **kwargs)
        self.addCleanup(target.stop)
        return target.start()

    def run_queue(self, *responses, phase="queued"):
        self.call = Mock(side_effect=responses)
        return queue.poll(self.version, ("commit", phase, self.entry[2]), self.call)

    def test_no_download_or_write_during_review_or_staging(self):
        for state in ("PENDING_REVIEW", "STAGED"):
            self.assertIn("Waiting", self.run_queue(status(state)))
            self.call.assert_called_once_with("fetchStatus")
        self.mark.assert_not_called()
        self.download.assert_not_called()

    def test_publish_once_then_watch_for_approval(self):
        self.run_queue(status(), status(), {"uploadState": "SUCCEEDED", "crxVersion": self.version},
                       {"state": "PENDING_REVIEW"})
        self.assertEqual([c.args[0] for c in self.call.call_args_list], ["fetchStatus", "fetchStatus", "upload", "publish"])
        self.run_queue(status("PENDING_REVIEW", self.version), phase="submitted")
        self.run_queue(status("PUBLISHED", self.version), phase="submitted")
        self.assertEqual([c.args[1] for c in self.mark.call_args_list], ["sending", "submitted", "published"])
        self.download.assert_called_once()

    def test_rejected_or_lost_submission_stops_queue(self):
        for result in (status("REJECTED"), status("CANCELLED"), status(), {}):
            with self.assertRaises(webstore.Blocked):
                self.run_queue(result, phase="submitted")
            self.mark.assert_called_with("commit", "blocked", self.entry[2])
        self.download.assert_not_called()

    def test_main_changed_before_upload(self):
        self.candidate.return_value = None
        self.assertIn("Skipping", self.run_queue(status(), status()))
        self.assertTrue(all(c.args == ("fetchStatus",) for c in self.call.call_args_list))
        self.mark.assert_not_called()

    def test_different_review_started_during_download(self):
        self.run_queue(status(), status("PENDING_REVIEW"))
        self.assertEqual(self.call.call_count, 2)
        self.mark.assert_not_called()

    def test_transport_failure_cannot_repeat_an_upload(self):
        with self.assertRaises(TimeoutError):
            self.run_queue(status(), status(), TimeoutError())
        self.mark.assert_called_once_with("commit", "sending", self.entry[2])


class CandidateTests(unittest.TestCase):
    @patch("store_queue.latest", return_value=True)
    @patch("store_queue.git", return_value="commit")
    @patch("store_queue.state", return_value=("sending", "a" * 64))
    @patch("store_queue.mark")
    def test_manual_recovery_is_exact_version_only(self, mark, state, git, latest):
        with self.assertRaises(ValueError):
            queue.candidate("0.28.0", "0.27.1")
        mark.assert_not_called()
        self.assertEqual(queue.candidate("0.28.0", "0.28.0"), ("commit", "queued", "a" * 64))
        mark.assert_called_once_with("commit", "queued", "a" * 64)

    @patch("store_queue.latest", return_value=False)
    @patch("store_queue.git")
    def test_skip_superseded_version(self, git, latest):
        self.assertIsNone(queue.candidate("0.28.0"))
        git.assert_not_called()

    @patch("store_queue.latest", return_value=True)
    @patch("store_queue.git", return_value="commit")
    @patch("store_queue.state")
    def test_idle_and_terminal_markers_do_not_run(self, state, git, latest):
        for phase in (None, "published", "sending", "blocked"):
            state.return_value = phase, "a" * 64
            self.assertIsNone(queue.candidate("0.28.0"))

    @patch("store_queue.gh")
    def test_only_bot_checksum_marker_is_accepted(self, gh):
        marker = {"context": queue.CONTEXT, "description": "queued " + "a" * 64,
                  "state": "pending", "creator": {"login": "github-actions[bot]"}}
        gh.return_value = json.dumps([[marker]])
        self.assertEqual(queue.state("commit"), ("queued", "a" * 64))
        marker["creator"]["login"] = "another"
        gh.return_value = json.dumps([[marker]])
        with self.assertRaises(ValueError):
            queue.state("commit")

    @patch("store_queue.gh")
    def test_corrupt_zip_is_blocked(self, gh):
        gh.return_value = '{"isDraft":false,"isPrerelease":false}'
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "Floky-0.28.0.zip").write_bytes(b"incorrect")
            with self.assertRaises(webstore.Blocked):
                queue.download("0.28.0", "a" * 64, folder)
