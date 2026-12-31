"""Build one local QA extension for the editor and the configured Security Check panel."""

import argparse
import json
from pathlib import Path

import enterprise
import release


NAME = "floky"
BRIDGE = {"integrated-security.js", "integrated-security.css", "security-diagram-map.js"}
PANEL_SCRIPTS = (
    '<script src="security-config.js"></script>'
    '<script src="integrated-origins.js"></script>'
    '<script src="security-diagram-map.js"></script>'
    '<script src="integrated-security.js"></script>'
)


def replace(files, name, before, after, count=1):
    # Refuse a partial integration if an upstream entry point changes.
    text = files[name].decode()
    if text.count(before) != count:
        raise ValueError(f"Unexpected integration point in {name}")
    files[name] = text.replace(before, after).encode()


def wire_editor(files, config):
    # Only the exact self-hosted origins are needed in the isolated editor.
    # Keep the endpoint map and role-sensitive code out of injected scripts.
    origins = [i["origin"] for i in config["instances"] if i["environment"] == "A"]
    files["integrated-origins.js"] = (
        "globalThis.flokyOnPremiseOrigin = href => {\n"
        "  try {\n"
        "    const url = new URL(href);\n"
        f"    return url.protocol === 'https:' && !url.username && !url.password && {json.dumps(origins)}.includes(url.origin);\n"
        "  } catch { return false; }\n"
        "};\n"
    ).encode()
    replace(files, "worker.js", "importScripts(",
            "importScripts('security-config.js','integrated-origins.js',")
    replace(files, "worker.js", "const editorFiles=[", "const editorFiles=['integrated-origins.js',")
    replace(files, "worker.js", "chrome.storage.local.get(keys.panelLayout,",
            "chrome.storage.local.get({[keys.panelLayout]:'sidebar'},")
    # Preserve SaaS editing on existing public hosts. Only the security reader
    # can access the configured endpoint, with its own exact A/B origin checks.
    base = r"/^https:\/\/[^/]+\.service-now\.com\//i"
    for name, arg, count in (
        ("worker.js", "tab.url || ''", 2),
        ("worker.js", "sender.url || ''", 2),
        ("sidepanel.js", "tab?.url||''", 1),
    ):
        guard = f"{base}.test({arg})"
        replace(files, name, guard, f"({guard} || globalThis.flokyOnPremiseOrigin({arg}))", count)
    shell = r"/^https:\/\/[^/]+\.service-now\.com\/now\/workflow[-_]studio\//i.test(sender.url || '')"
    replace(files, "worker.js", shell, f"({shell} || (globalThis.flokyOnPremiseOrigin(sender.url) && "
            r"/^\/now\/workflow[-_]studio\//i.test(new URL(sender.url).pathname)))")


def allow_editor_assets(manifest, config):
    # Chrome's resource match patterns address hosts, not ports. Keep the
    # port in both runtime allowlists. Expose only the existing editor assets.
    matches = sorted({f"https://{enterprise.ORIGIN.fullmatch(i['origin'])[1]}/*"
                      for i in config["instances"] if i["environment"] == "A"})
    if not matches:
        return
    for group in manifest["web_accessible_resources"]:
        if all(name == "icons/floky-48.png" or
               (name.startswith("fonts/") and name.endswith((".ttf", ".woff2")))
               for name in group["resources"]):
            group["matches"].extend(matches)


def package(root, config_path, output):
    root = root.resolve()
    config = enterprise.load_config(config_path)
    manifest = json.loads(release.read(root / release.MANIFEST))
    sources = release.runtime_files(root, manifest)
    if any(path.resolve() != path for path in sources.values()):
        raise ValueError("Linked files are not supported in the QA build")
    files = {name: path.read_bytes() for name, path in sources.items()}
    extras = (enterprise.FILES - files.keys() - {"security-worker.js"}) | BRIDGE
    files.update(enterprise.security_files(root, config, extras))

    # Retain the full editor's permission model, locale and one action/worker.
    manifest["version"] = release.bump(manifest["version"], "patch")
    manifest["name"] = "Floky QA"
    allow_editor_assets(manifest, config)
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    for locale in ("ko", "en"):
        name = f"_locales/{locale}/messages.json"
        messages = json.loads(files[name])
        for field in ("openCommands", "activeTitle", "commandDescription"):
            messages[field]["message"] = messages[field]["message"].replace("Floky", manifest["name"], 1)
        files[name] = (json.dumps(messages, ensure_ascii=False, indent=2) + "\n").encode()
    anchor = '<script src="bottleneck-panel.js"></script>'
    replace(files, "sidepanel.html", anchor, PANEL_SCRIPTS + anchor)
    # The editor can still use its optional providers. Restrict the embedded
    # security document itself before it loads any assets. frame-ancestors
    # is not supported in meta CSP and would forbid the parent side panel.
    policy = enterprise.EXTENSION_CSP.replace("frame-ancestors 'none'; ", "")
    charset = '<meta charset="utf-8">'
    replace(files, "security-panel.html", charset, charset +
            f'\n  <meta http-equiv="Content-Security-Policy" content="{policy}">')
    wire_editor(files, config)
    return enterprise.write_package(output.absolute(), NAME, files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True, help="Approved A/B instance list")
    parser.add_argument("--output", type=Path, default=release.ROOT / "dist" / "integrated",
                        help="Folder for the unpacked extension, ZIP and SHA-256")
    args = parser.parse_args()
    try:
        digest = package(release.ROOT, args.config, args.output)
    except ValueError as error:
        parser.error(str(error))
    except OSError:
        parser.error("Cannot read the inputs or write the QA extension")
    print(f"{digest}  {args.output / NAME}.zip")
    print(f"Load unpacked: {(args.output / NAME).absolute()}")


if __name__ == "__main__":
    main()
