import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import unittest
from zipfile import ZipFile

import enterprise


ENDPOINT = "/api/x_floky/security_check/security"
SELF = {"origin": "https://studio.corp.example", "environment": "A", "endpoint": ENDPOINT}
SAAS = {"origin": "https://example.service-now.com", "environment": "B", "endpoint": ENDPOINT}


class EnterpriseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.config = self.root / "instances.json"
        self.output = self.root / "dist/floky-enterprise.zip"
        self.target = self.root / "dist/floky-enterprise"

    def configure(self, data):
        self.config.write_text(json.dumps(data), encoding="utf-8")
        return enterprise.load_config(self.config)

    def copy_source(self):
        shutil.copy(enterprise.ROOT / "LICENSE", self.root)
        shutil.copytree(enterprise.ROOT / "extension", self.root / "extension",
                        ignore=shutil.ignore_patterns("dist"))

    def test_mixed_installation_and_separate_ports(self):
        self.assertEqual(enterprise.load_config(enterprise.EXAMPLE), {"instances": [SELF, SAAS]})
        instances = [
            dict(SELF, origin="https://Studio.Corp.Example:443"),
            dict(SELF, origin="https://studio.corp.example:8443"),
            dict(SAAS, origin="https://example.service-now.com:443"),
        ]
        self.assertEqual(self.configure({"instances": instances})["instances"], [SELF, instances[1], SAAS])
        for origin in ("https://studio", "https://192.0.2.1:8443", "https://[2001:db8::1]"):
            self.assertEqual(enterprise.canonical_origin(origin, "A"), origin)

    def test_bad_origins_are_rejected_as_a_group(self):
        for environment, bad in {
            "A": [None, "", "http://studio.example", "https://*.example", "https://studio.example/",
                  "https://user@studio.example", "https://studio.example:0", "https://studio.example:65536",
                  "https://studio.example?q", "https://studio.example#fragment", "https://studio.example\\path",
                  "https://studio.example\n", "https://studio..example", "https://studio.example.",
                  "https://127.1", "https://0x7f000001", "https://[abcd]", "https://2130706433",
                  "https://example.service-now.com"],
            "B": ["https://service-now.com", "https://*.service-now.com", "https://example-service-now.com",
                  "https://example.service-now.com.corp.example", "https://example.service-now.com:8443",
                  "https://example.service-now.com/path"],
        }.items():
            for value in bad:
                with self.subTest(value=value), self.assertRaises(ValueError):
                    self.configure({"instances": [SELF, dict(SELF, origin=value, environment=environment)]})

    def test_rejects_duplicate_and_unrecognized_keys_without_echoing_values(self):
        for data in (None, {}, [], {"instances": [SELF], "extra": "SENTINEL"},
                     {"instances": []}, {"instances": {}}, {"instances": [None]},
                     {"instances": [dict(SELF, environment="C")]},
                     {"instances": [SELF, dict(SELF, origin=SELF["origin"] + ":443")]},
                     {"instances": [dict(SELF, token="SENTINEL")]},
                     {"instances": [dict(SELF, origin="https://SENTINEL@studio.corp.example")]},
                     {"instances": [{"origin": SELF["origin"], "environment": "A"}]}):
            with self.subTest(data=data), self.assertRaises(ValueError) as error:
                self.configure(data)
            self.assertNotIn("SENTINEL", str(error.exception))
        for invalid in ('{"instances":[],"instances":[]}', '{"instances":[{"origin":1,"origin":2}]}',
                        '{"instances":'):
            self.config.write_text(invalid, encoding="utf-8")
            with self.assertRaises(ValueError):
                enterprise.load_config(self.config)

    def test_requires_dedicated_endpoint(self):
        for value in (None, "/api/now/table/security", "https://studio.corp.example" + ENDPOINT,
                      ENDPOINT + "/", ENDPOINT + "?filter=1", ENDPOINT + "#fragment", ENDPOINT + "\n",
                      "/api/x_floky/../security", "/api/x_floky/Foo/security", "/api/x/a%2fb/security",
                      "/api/x/" + "a" * 65 + "/security", "/api/x/a/security/flow"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.configure({"instances": [dict(SELF, endpoint=value)]})

    def test_extension_csp_only_allows_packaged_scripts_styles_and_images(self):
        self.copy_source()
        self.configure({"instances": [dict(SELF, origin="https://intranet.example:8443"), SAAS]})
        enterprise.package(self.root, self.config)
        with ZipFile(self.output) as archive:
            policy = json.loads(archive.read("manifest.json"))["content_security_policy"]
        self.assertEqual(set(policy), {"extension_pages"})
        directives = [entry.strip() for entry in policy["extension_pages"].split(";") if entry.strip()]
        self.assertCountEqual(directives, [
            "script-src 'self'", "style-src 'self'", "img-src 'self'",
            "default-src 'none'", "connect-src 'none'", "object-src 'none'", "font-src 'none'",
            "worker-src 'none'", "frame-src 'none'", "frame-ancestors 'none'",
            "base-uri 'none'", "form-action 'none'",
        ])

    def test_archive_and_unpacked_files_are_the_same_strict_subset(self):
        self.copy_source()
        (self.root / "extension/security-config.js").write_bytes(b"untrusted local configuration")
        (self.root / "extension/security-other.js").write_bytes(b"unrelated")
        digest = enterprise.package(self.root, enterprise.EXAMPLE)
        self.assertEqual(digest, enterprise.package(self.root, enterprise.EXAMPLE))
        self.assertEqual(digest, hashlib.sha256(self.output.read_bytes()).hexdigest())
        self.assertEqual(self.output.with_suffix(".zip.sha256").read_bytes(),
                         f"{digest}  floky-enterprise.zip\n".encode())
        expected = {
            "manifest.json", "LICENSE", "security-worker.js", "security-panel.html", "security-panel.js",
            "security-model.js", "security-reader.js", "security-config.js", "security.css", "diagram.css",
            "diagram-viewport.js", "diagram-icons.js", "diagram-tree.js", "_locales/en/messages.json",
            "_locales/ko/messages.json", *(f"icons/floky-{size}.png" for size in (16, 32, 48, 128)),
        }
        with ZipFile(self.output) as archive:
            self.assertCountEqual(archive.namelist(), expected)
            self.assertEqual({p.relative_to(self.target).as_posix()
                              for p in self.target.rglob("*") if p.is_file()}, expected)
            for name in expected:
                self.assertEqual(archive.read(name), (self.target / name).read_bytes())
            manifest = json.loads(archive.read("manifest.json"))
            self.assertEqual(set(manifest), {
                "manifest_version", "name", "version", "minimum_chrome_version", "default_locale",
                "description", "icons", "permissions", "content_security_policy", "background", "side_panel", "action",
            })
            self.assertEqual(manifest["background"], {"service_worker": "security-worker.js"})
            self.assertEqual(manifest["side_panel"], {"default_path": "security-panel.html"})
            self.assertCountEqual(manifest["permissions"], ["activeTab", "scripting", "sidePanel"])
            panel = archive.read("security-panel.html").decode()
            resources = re.findall(r"""(?:src|href)=["']([^"']+)["']""", panel)
            self.assertIn("security-config.js", resources)
            self.assertIn("security-panel.js", resources)
            self.assertLess(resources.index("security-config.js"), resources.index("security-panel.js"))
            self.assertTrue(set(resources) <= expected)
            original = json.loads((self.root / enterprise.MANIFEST).read_text(encoding="utf-8"))
            for key in ("name", "version", "minimum_chrome_version", "default_locale", "icons"):
                self.assertEqual(manifest[key], original[key])
        self.configure({"instances": [dict(SELF, origin="https://intranet.example:8443")]})
        self.assertNotEqual(enterprise.package(self.root, self.config), digest)
        config = (self.target / "security-config.js").read_text(encoding="utf-8")
        self.assertTrue(config.startswith("globalThis.flokySecurityConfig = "))
        self.assertEqual(json.loads(config.split(" = ", 1)[1].removesuffix(";\n")),
                         json.loads(self.config.read_text(encoding="utf-8")))
        self.assertNotIn("service-now.com", config)

    def test_rebuild_refuses_unrelated_files_and_incomplete_inputs(self):
        self.copy_source()
        self.target.mkdir(parents=True)
        extra = self.target / "unrelated.txt"
        extra.write_bytes(b"keep")
        with self.assertRaisesRegex(ValueError, "unrelated"):
            enterprise.package(self.root, enterprise.EXAMPLE)
        self.assertEqual(extra.read_bytes(), b"keep")
        self.assertFalse(self.output.exists())
        (self.root / "extension/security-reader.js").unlink()
        with self.assertRaisesRegex(ValueError, "Missing"):
            enterprise.package(self.root, enterprise.EXAMPLE)
        self.assertFalse(self.output.exists())

    def test_invalid_operator_config_cannot_replace_existing_archive(self):
        self.output.parent.mkdir()
        self.output.write_bytes(b"previous package")
        self.config.write_text('{"instances":[]}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "at least one"):
            enterprise.package(self.root, self.config)
        self.assertFalse(self.target.exists())
        self.assertEqual(self.output.read_bytes(), b"previous package")
