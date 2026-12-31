from copy import deepcopy
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import unittest
from zipfile import ZipFile

import enterprise
import integrated
import release


class IntegratedTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.source = self.root / "extension"
        shutil.copy(release.ROOT / "LICENSE", self.root)
        shutil.copytree(release.ROOT / "extension", self.source, ignore=shutil.ignore_patterns("dist"))
        self.output = self.root / "dist" / "integrated"
        self.target = self.output / "floky"
        self.zip = self.output / "floky.zip"

    def build(self, config=enterprise.EXAMPLE):
        return integrated.package(self.root, config, self.output)

    def test_single_editor_action_private_security_frame_and_deterministic_output(self):
        original = json.loads(release.read(self.source / "manifest.json"))
        (self.source / "security-config.js").write_text("untrusted local settings")
        (self.source / "integrated-unrelated.js").write_text("do not include")
        digest = self.build()
        self.assertEqual(self.build(), digest)
        self.assertEqual(digest, hashlib.sha256(self.zip.read_bytes()).hexdigest())
        self.assertEqual(self.zip.with_suffix(".zip.sha256").read_bytes(), f"{digest}  floky.zip\n".encode())
        with ZipFile(self.zip) as data:
            manifest = json.loads(data.read("manifest.json"))
            expected = dict(deepcopy(original), version=release.bump(original["version"], "patch"), name="Floky QA")
            expected["web_accessible_resources"][0]["matches"].append("https://studio.corp.example/*")
            self.assertEqual(manifest, expected)
            self.assertEqual(manifest["background"], {"service_worker": "worker.js"})
            self.assertNotIn("security-worker.js", data.namelist())
            self.assertNotIn("integrated-unrelated.js", data.namelist())
            self.assertEqual(set(data.namelist()), {p.relative_to(self.target).as_posix()
                                                      for p in self.target.rglob("*") if p.is_file()})
            for filename in data.namelist():
                self.assertEqual(data.read(filename), (self.target / filename).read_bytes())
            parent = data.read("sidepanel.html").decode()
            frame = data.read("security-panel.html").decode()
            for panel in (parent, frame):
                self.assertTrue(set(re.findall(r'(?:src|href)="([^"]+)"', panel)) <= set(data.namelist()))
            for file in ("security-panel.js", "security-model.js", "security-reader.js"):
                self.assertNotIn(file, parent)
                self.assertIn(file, frame)
            self.assertIn("connect-src 'none'", frame)
            self.assertNotIn("frame-ancestors", frame)
            self.assertLess(frame.index("Content-Security-Policy"), frame.index("<script"))
            self.assertLess(parent.index("security-config.js"), parent.index("integrated-security.js"))
            self.assertLess(parent.index("integrated-security.js"), parent.index("bottleneck-panel.js"))
            self.assertIn("integrated-security.css", data.namelist())
            for locale in ("ko", "en"):
                messages = json.loads(data.read(f"_locales/{locale}/messages.json"))
                for label in ("openCommands", "activeTitle"):
                    self.assertIn(manifest["name"], messages[label]["message"])
            self.assertIn("diagram-tree.js", data.namelist())
            for file in ("verification-worker.js", "bottleneck-panel.js", "ai-provider.js", "mcp-panel.js"):
                self.assertIn(file, data.namelist())
            worker = data.read("worker.js").decode()
            self.assertIn("chrome.storage.local.get({[keys.panelLayout]:'sidebar'},", worker)
            self.assertIn("const editorFiles=['integrated-origins.js'", worker)
            self.assertIn("importScripts('security-config.js','integrated-origins.js'", worker)
            self.assertIn("globalThis.flokyOnPremiseOrigin", data.read("sidepanel.js").decode())
            config = json.loads(data.read("security-config.js").decode().split(" = ")[1].removesuffix(";\n"))
            self.assertEqual(config, enterprise.load_config(enterprise.EXAMPLE))
            origins = data.read("integrated-origins.js").decode()
            self.assertIn(config["instances"][0]["origin"], origins)
            self.assertNotIn(config["instances"][1]["origin"], origins)
            self.assertNotIn("/api/", origins)
        self.assertEqual(json.loads(release.read(self.source / "manifest.json")), original)
        self.assertNotIn("integrated-", release.read(self.source / "sidepanel.html"))
        self.assertFalse((self.root / "dist/floky-enterprise").exists())
        self.assertFalse((self.root / "dist" / ("Floky-" + original["version"] + ".zip")).exists())

    def test_unregistered_tenants_and_stale_configuration_are_not_packaged(self):
        config = self.root / "instances.json"
        model = enterprise.load_config(enterprise.EXAMPLE)
        config.write_text(json.dumps({"instances": model["instances"][1:]}))
        self.build(config)
        manifest = json.loads(release.read(self.target / "manifest.json"))
        original = json.loads(release.read(self.source / "manifest.json"))
        self.assertEqual(manifest["web_accessible_resources"], original["web_accessible_resources"])
        self.assertNotIn("studio.corp.example", release.read(self.target / "security-config.js"))
        self.assertNotIn("studio.corp.example", release.read(self.target / "integrated-origins.js"))
        previous = self.zip.read_bytes()
        config.write_text('{"instances":[]}')
        with self.assertRaises(ValueError):
            self.build(config)
        self.assertEqual(self.zip.read_bytes(), previous)
        (self.target / "notes.txt").write_text("keep")
        with self.assertRaisesRegex(ValueError, "unrelated"):
            self.build()
        self.assertEqual(self.zip.read_bytes(), previous)
        self.assertEqual(release.read(self.target / "notes.txt"), "keep")

    def test_self_hosted_asset_matches_deduplicate_ports_without_broadening_runtime_access(self):
        config = self.root / "instances.json"
        example = enterprise.load_config(enterprise.EXAMPLE)["instances"][0]
        origins = ["https://studio.corp.example:8443", "https://studio.corp.example:9443",
                   "https://[2001:db8::1]:9443"]
        config.write_text(json.dumps({"instances": [dict(example, origin=origin) for origin in origins]}))
        self.build(config)
        for name in ("integrated-origins.js", "security-config.js"):
            script = release.read(self.target / name)
            for origin in origins:
                self.assertIn(origin, script)
            self.assertNotIn('"https://studio.corp.example"', script)
        manifest = json.loads(release.read(self.target / "manifest.json"))
        original = json.loads(release.read(self.source / "manifest.json"))
        expected = original["web_accessible_resources"]
        expected[0]["matches"].extend(["https://[2001:db8::1]/*", "https://studio.corp.example/*"])
        self.assertEqual(manifest["web_accessible_resources"], expected)
        for k in ("permissions", "optional_permissions", "optional_host_permissions"):
            self.assertEqual(manifest[k], original[k])

    def test_product_packaging_is_separate_and_fails_closed_on_drift(self):
        manifest = json.loads(release.read(self.source / "manifest.json"))
        public = release.runtime_files(self.root, manifest)
        self.assertFalse(set(public) & integrated.BRIDGE)
        enterprise.package(self.root, enterprise.EXAMPLE)
        with ZipFile(self.root / "dist/floky-enterprise.zip") as data:
            self.assertFalse(set(data.namelist()) & integrated.BRIDGE)
            self.assertNotIn("sidepanel.html", data.namelist())
        panel = self.source / "sidepanel.html"
        text = release.read(panel)
        panel.write_text(text.replace('<script src="bottleneck-panel.js"></script>', ""))
        with self.assertRaisesRegex(ValueError, "integration point"):
            self.build()
        panel.write_text(text + '<script src="integrated-security.js"></script>')
        with self.assertRaisesRegex(ValueError, "Enterprise"):
            release.runtime_files(self.root, manifest)
        self.assertFalse(self.zip.exists())
