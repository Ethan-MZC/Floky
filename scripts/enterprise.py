"""Build the Floky Security Check extension locally for explicitly approved instances."""

import argparse
import hashlib
import ipaddress
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import zipfile

from release import MANIFEST, ROOT, parse_version, read


EXAMPLE = ROOT / "scripts/enterprise.example.json"
NAME = "floky-enterprise"
ICONS = {str(size): f"icons/floky-{size}.png" for size in (16, 32, 48, 128)}
# The side panel and background worker have no network clients. The isolated
# reader performs its own same-origin checks in the active Studio document.
EXTENSION_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
    "connect-src 'none'; object-src 'none'; font-src 'none'; worker-src 'none'; "
    "frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none';"
)
FILES = {
    "security-worker.js", "security-panel.html", "security-panel.js",
    "security-reader.js", "security-model.js", "security.css",
    "diagram.css", "diagram-viewport.js", "diagram-icons.js", "diagram-tree.js",
    "_locales/en/messages.json", "_locales/ko/messages.json", *ICONS.values(),
}
ORIGIN = re.compile(r"https://([A-Za-z0-9.-]+|\[[0-9a-fA-F:.]+\])(?::([0-9]{1,5}))?")
LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
ENDPOINT = re.compile(r"/api/(?!now/)[a-z][a-z0-9_]{0,63}/[a-z][a-z0-9_]{0,63}/security")


def canonical_origin(value, environment):
    match = ORIGIN.fullmatch(value) if isinstance(value, str) else None
    if not match or environment not in ("A", "B"):
        raise ValueError("Expected an exact HTTPS origin and environment A or B")
    host = match[1].lower()
    port = int(match[2] or "443")
    if not 1 <= port <= 65535 or (environment == "B" and port != 443):
        raise ValueError("Invalid HTTPS port for this environment")
    if host.startswith("["):
        try:
            host = f"[{ipaddress.IPv6Address(host[1:-1])}]"
        except ValueError:
            raise ValueError("Invalid IPv6 host") from None
    elif re.fullmatch(r"(?:[0-9]+|0x[0-9a-f]*)", host.split(".")[-1]):
        # Do not let browser-specific numeric host notation alias another origin.
        try:
            host = str(ipaddress.IPv4Address(host))
        except ValueError:
            raise ValueError("Expected a canonical IPv4 address") from None
    elif len(host) > 253 or not all(LABEL.fullmatch(label) for label in host.split(".")):
        raise ValueError("Invalid HTTPS host")
    if host == "service-now.com" or host.endswith(".service-now.com") != (environment == "B"):
        raise ValueError("Use environment B for an exact ServiceNow SaaS tenant host")
    return f"https://{host}" + (f":{port}" if port != 443 else "")


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key in enterprise configuration")
    return result


def load_config(path):
    try:
        data = json.loads(read(path), object_pairs_hook=unique_keys)
    except (json.JSONDecodeError, UnicodeDecodeError, RecursionError):
        raise ValueError("Expected a UTF-8 JSON enterprise configuration") from None
    if not isinstance(data, dict) or set(data) != {"instances"}:
        raise ValueError("Only instances may be configured")
    if not isinstance(data["instances"], list) or not data["instances"]:
        raise ValueError("Configure at least one instance")
    seen = set()
    for instance in data["instances"]:
        if not isinstance(instance, dict) or set(instance) != {"origin", "environment", "endpoint"}:
            raise ValueError("Each instance requires only origin, environment and endpoint")
        origin = canonical_origin(instance["origin"], instance["environment"])
        if origin in seen:
            raise ValueError("Duplicate instance origin")
        seen.add(origin)
        instance["origin"] = origin
        if not isinstance(instance["endpoint"], str) or not ENDPOINT.fullmatch(instance["endpoint"]):
            raise ValueError("Expected the dedicated /api/<namespace>/<api>/security endpoint")
    return data


def manifest(root):
    original = json.loads(read(root / MANIFEST))
    parse_version(original["version"])
    # Never inherit optional hosts, messaging or entry points from the public builds.
    return {
        "manifest_version": 3,
        "name": original["name"],
        "version": original["version"],
        "default_locale": original["default_locale"],
        "minimum_chrome_version": original["minimum_chrome_version"],
        "description": "Review security policies for approved Workflow Studio instances.",
        "permissions": ["activeTab", "sidePanel", "scripting"],
        "content_security_policy": {"extension_pages": EXTENSION_CSP},
        "icons": ICONS,
        "action": {"default_title": "Floky Security Check"},
        "background": {"service_worker": "security-worker.js"},
        "side_panel": {"default_path": "security-panel.html"},
    }


def security_files(root, config, names):
    config = json.dumps(config, sort_keys=True, separators=(",", ":"))
    files = {"security-config.js": f"globalThis.flokySecurityConfig = {config};\n".encode()}
    for name in names:
        path = (root if name == "LICENSE" else root / "extension") / name
        if path.resolve() != path or not path.is_file():
            raise ValueError(f"Missing or linked enterprise file: {name}")
        files[name] = path.read_bytes()
        if name.endswith(".json"):
            json.loads(files[name])

    return files


def package(root, config_path):
    root = root.resolve()
    files = security_files(root, load_config(config_path), FILES | {"LICENSE"})
    files["manifest.json"] = (json.dumps(manifest(root), indent=2) + "\n").encode()
    return write_package(root / "dist", NAME, files)


def write_package(dist, package_name, files):
    target = dist / package_name
    output = dist / f"{package_name}.zip"
    digest_file = output.with_suffix(".zip.sha256")
    if any(path.resolve() != path or path.is_symlink() for path in (dist, target, output, digest_file)):
        raise ValueError("Enterprise build outputs must not be linked")
    if any(path.is_dir() for path in (output, digest_file)) or target.is_file():
        raise ValueError("Unexpected enterprise output file or directory")
    # Avoid shipping or deleting unrelated local files on a rebuild.
    directories = {parent.as_posix() for name in files for parent in Path(name).parents}
    for path in target.rglob("*"):
        expected = directories if path.is_dir() else files
        if path.is_symlink() or path.resolve() != path or path.relative_to(target).as_posix() not in expected:
            raise ValueError("Use a clean enterprise output folder without links or unrelated files")

    dist.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dist) as tmp:
        staging = Path(tmp)
        archive = staging / output.name
        with zipfile.ZipFile(archive, "w") as package_zip:
            for name, data in sorted(files.items()):
                info = zipfile.ZipInfo(name)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                package_zip.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        checksum = staging / digest_file.name
        checksum.write_bytes(f"{digest}  {output.name}\n".encode("ascii"))
        with zipfile.ZipFile(archive) as package_zip:
            package_zip.extractall(staging / package_name)
        # Publish operator-specific settings after their associated code.
        for name in sorted(files, key=lambda name: name == "security-config.js"):
            dest = target / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            (staging / package_name / name).replace(dest)
        archive.replace(output)
        checksum.replace(digest_file)
    return digest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=EXAMPLE,
                        help="Operator-approved JSON instance list (default: synthetic A/B example)")
    args = parser.parse_args()
    try:
        digest = package(ROOT, args.config)
    except ValueError as error:
        parser.error(str(error))
    except OSError:
        parser.error("Cannot read the build inputs or write the enterprise outputs")
    print(f"{digest}  dist/{NAME}.zip")


if __name__ == "__main__":
    main()
