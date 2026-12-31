"""Prepare, check and package Floky with the Python standard library."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = "extension/manifest.json"
COMPONENT = r"(?:0|[1-9][0-9]{0,4})"
BUMPS = ("major", "minor", "patch")


def parse_version(value, *, chrome=False):
    parts = value.split(".")
    if len(parts) not in ((1, 2, 3, 4) if chrome else (3,)) or not all(
        re.fullmatch(COMPONENT, part) for part in parts
    ):
        raise ValueError(f"Invalid version {value!r}")
    numbers = tuple(map(int, parts))
    if max(numbers) > 65535 or not any(numbers):
        raise ValueError(f"Version outside Chrome limits: {value}")
    return numbers + (0,) * (4 - len(parts))


def bump(version, kind):
    parts = list(parse_version(version)[:3])
    index = BUMPS.index(kind)
    parts[index] += 1
    parts[index + 1:] = [0] * (2 - index)
    result = ".".join(map(str, parts))
    parse_version(result)
    return result


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, encoding="utf-8").strip()


def check_history(version, tags, base=None, same_commit=False):
    current = parse_version(version)
    if base is not None and current <= parse_version(base):
        raise ValueError(f"{version} must be newer than {base}")
    for tag in tags:
        if not re.fullmatch(r"v[0-9]+(?:\.[0-9]+){2,3}", tag):
            continue
        if same_commit and tag == "v" + version:
            continue
        if current <= parse_version(tag[1:], chrome=True):
            raise ValueError(f"{version} conflicts with existing tag {tag}")


def read(path):
    return path.read_text(encoding="utf-8")


def notes_link(version):
    return f"[{version} release notes](docs/releases/{version}.md)"


def prepare(root, kind, summary, tags):
    summary = summary.strip()
    if not summary or "\n" in summary or "\r" in summary:
        raise ValueError("Provide one line of user-facing release notes")
    manifest = read(root / MANIFEST)
    old = json.loads(manifest)["version"]
    version = bump(old, kind)
    check_history(version, tags, old)
    notes = root / "docs" / "releases" / f"{version}.md"
    if notes.exists():
        raise ValueError(f"Release notes already exist for {version}")
    changelog = read(root / "CHANGELOG.md")
    readme = read(root / "README.md")
    if not changelog.startswith("# Changelog\n\n") or notes_link(old) not in readme:
        raise ValueError("Check the changelog heading and current README release link")
    intro = f"## New in {version}\n\n{summary}\n\n"
    readme, count = re.subn(r"^## New in " + re.escape(old) + r"\n.*?(?=^## )",
                            lambda _: intro, readme, count=1, flags=re.M | re.S)
    if not count:
        raise ValueError("Missing current README release section")
    manifest = re.sub(r'("version"\s*:\s*")[^"]+"', rf'\g<1>{version}"', manifest, count=1)
    if json.loads(manifest)["version"] != version:
        raise ValueError("Cannot update manifest version")
    entry = f"## {version}\n\n- {summary}\n\n{notes_link(version)}\n\n"
    notes.write_text(summary + "\n", encoding="utf-8")
    (root / "CHANGELOG.md").write_text(changelog.replace("# Changelog\n\n", "# Changelog\n\n" + entry, 1), encoding="utf-8")
    (root / "README.md").write_text(readme.replace(notes_link(old), notes_link(version), 1), encoding="utf-8")
    (root / MANIFEST).write_text(manifest, encoding="utf-8")
    return version


def check_docs(root, version):
    link = notes_link(version)
    changelog = read(root / "CHANGELOG.md")
    readme = read(root / "README.md")
    if not read(root / "docs" / "releases" / f"{version}.md").strip():
        raise ValueError("Release notes are empty")
    if not changelog.startswith(f"# Changelog\n\n## {version}\n") or link not in changelog:
        raise ValueError("Changelog does not start with this release")
    if f"## New in {version}\n" not in readme or link not in readme:
        raise ValueError("README release section is out of date")


def runtime_files(root, manifest):
    source = root / "extension"
    # Only ship runtime resources and their licenses. New entry points must be explicit.
    files = {"manifest.json", "LICENSE", "sidepanel.html", manifest["background"]["service_worker"],
             *manifest["icons"].values(), "_locales/en/messages.json", "_locales/ko/messages.json",
             "lucide-icons.js"}
    for group in manifest["web_accessible_resources"]:
        files.update(group["resources"])
    for name in ("codex-color", "claude-color", "gemini-color", "openai", "ollama", "lmstudio", "mcp"):
        files.add(f"vendor/lobe-icons/{name}.svg")
    files.add("vendor/lobe-icons/LICENSE")
    for entry in ("worker.js", "sidepanel.html", "sidepanel.js"):
        files.update(re.findall(r"""['"]([\w-]+\.(?:js|css))['"]""", read(source / entry)))
    files.update(path.relative_to(source).as_posix() for path in (source / "fonts").glob("*OFL.txt"))
    if any(Path(name).name.lower().startswith(("security-", "security.", "integrated-")) for name in files):
        raise ValueError("Enterprise security files cannot be included in a public package")
    # Chrome loads the source directory directly. Keep the repository license in the ZIP.
    sources = {name: (root if name == "LICENSE" else source) / name for name in files}
    for file, path in sources.items():
        if not re.fullmatch(r"[\w.-]+(?:/[\w.-]+)*", file) or ".." in path.parts or not path.resolve().is_relative_to(root):
            raise ValueError(f"Invalid archive path {file}")
        if not path.is_file():
            raise ValueError(f"Missing file {file}")
        if file.endswith(".json"):
            json.loads(read(path))
    return sources


def package(root, admin=False, *, preview=False):
    manifest = json.loads(read(root / MANIFEST))
    version = manifest["version"]
    parse_version(version)
    check_docs(root, version)
    sources = runtime_files(root, manifest)
    files = sources.keys()
    output = root / "dist" / (f"Floky-Admin-QA-{version}.zip" if admin else f"Floky-{version}.zip")
    if preview:
        output = root / "dist" / "preview" / "Floky-Sidebar.zip"
        target = output.parent / "extension"
        if not target.resolve().is_relative_to(root) or any(
            p.is_symlink() or not p.resolve().is_relative_to(target.resolve()) or
            (p.is_file() and p.relative_to(target).as_posix() not in files)
            for p in target.rglob("*")
        ):
            raise ValueError("The preview folder contains links or unrelated files. Use a clean preview folder.")
        output.parent.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(output, "w") as archive:
        for file in sorted(files):
            info = zipfile.ZipInfo(file)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, sources[file].read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix(".zip.sha256").write_bytes(f"{digest}  {output.name}\n".encode("ascii"))
    if preview:
        with zipfile.ZipFile(output) as archive:
            archive.extractall(target)
            for name in files:
                if sources[name].read_bytes() != (target / name).read_bytes():
                    raise ValueError(f"Unpacked file differs from source: {name}")
            size = sum(entry.file_size for entry in archive.infolist())
        print(f"{output.name}   {output.stat().st_size:,} bytes")
        print(f"{target}   {size:,} bytes, {len(files)} files")
    return digest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    prep = commands.add_parser("prepare")
    prep.add_argument("kind", choices=BUMPS)
    prep.add_argument("--summary", required=True)
    check = commands.add_parser("check")
    check.add_argument("--base", required=True, help="Git commit before the proposed release")
    check.add_argument("--retry", action="store_true")
    commands.add_parser("package")
    commands.add_parser("preview")
    commands.add_parser("admin-qa")
    args = parser.parse_args()
    if args.command == "prepare":
        print(prepare(ROOT, args.kind, args.summary, git("tag", "--list", "v*").splitlines()))
    elif args.command in ("package", "admin-qa", "preview"):
        print(package(ROOT, args.command == "admin-qa", preview=args.command == "preview"))
    else:
        version = json.loads(read(ROOT / MANIFEST))["version"]
        parse_version(version)
        # Releases up to 0.29.0 kept the manifest at the repository root.
        old_path = git("ls-tree", "--name-only", args.base, "--", MANIFEST) or "manifest.json"
        base = json.loads(git("show", args.base + ":" + old_path))["version"]
        changed = version != base
        if changed:
            tag = "v" + version
            tags = git("tag", "--list", "v*").splitlines()
            retry = args.retry and tag in tags and git("rev-list", "-1", "refs/tags/" + tag) == git("rev-parse", "HEAD")
            check_history(version, tags, base, retry)
        check_docs(ROOT, version)
        print(f"version={version}")
        print("changed=" + str(changed).lower())


if __name__ == "__main__":
    main()
