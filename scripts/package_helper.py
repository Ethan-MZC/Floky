"""Build local Floky helpers. No consumer registration or Web Store requests."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MCP = ROOT / "mcp"
NODE = "v24.22.3"
TARGETS = {
    "win32-x64": ("Windows-x64", "win-x64.zip", "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"),
    "darwin-arm64": ("Mac-Apple-Silicon", "darwin-arm64.tar.gz", "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd"),
    "darwin-x64": ("Mac-Intel", "darwin-x64.tar.gz", "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7"),
}


def runtime(asset, digest):
    path = ROOT / "node_modules" / ".cache" / f"node-{NODE}-{asset}"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with urllib.request.urlopen(f"https://nodejs.org/dist/{NODE}/{path.name}", timeout=120) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError("Node archive digest mismatch")
        path.write_bytes(content)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected Node archive at {path}")
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as z:
            return z.read(path.stem + "/node.exe"), z.read(path.stem + "/LICENSE")
    with tarfile.open(path) as tar:
        prefix = path.name.removesuffix(".tar.gz")
        return tar.extractfile(prefix + "/bin/node").read(), tar.extractfile(prefix + "/LICENSE").read()


def package(target, dependencies, binaries, admin_sdk=False):
    label, asset, digest = TARGETS[target]
    windows = target == "win32-x64"
    node, license_text = runtime(asset, digest)
    out = ROOT / "dist" / (("Floky-Admin-Helper-" if admin_sdk else "Floky-Helper-") + label + ".zip")
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w") as z:
        def add(name, data, executable=False):
            info = zipfile.ZipInfo("Floky-Helper/" + name)
            info.create_system = 3
            info.external_attr = (0o100755 if executable else 0o100644) << 16
            z.writestr(info, data, zipfile.ZIP_DEFLATED, compresslevel=5)

        add("platform.txt", target)
        add("runtime/node.exe" if windows else "runtime/node", node, True)
        add("runtime/LICENSE", license_text)
        add("setup.mjs", (MCP / "setup.mjs").read_bytes())
        add("app/LICENSE", (ROOT / "LICENSE").read_bytes())
        add("app/NODE-LICENSE", license_text)
        add("README.txt", (MCP / ("sdk/INSTALL.txt" if admin_sdk else "INSTALL.txt")).read_bytes())
        for name in ([] if admin_sdk else ["agent-host.mjs", "codex.mjs", "server.mjs", "tools.mjs", "package.json", "package-lock.json"]):
            add("app/" + name, (MCP / name).read_bytes())
        if windows:
            for name in (["FlokyCodex.exe"] if admin_sdk else ["FlokyBridge.exe", "FlokyCodex.exe"]):
                add("app/" + name, (binaries / name).read_bytes(), True)
            add("Install.cmd", '@echo off\r\nchcp 65001 >nul\r\n"%~dp0runtime\\node.exe" "%~dp0setup.mjs"\r\npause\r\n')
        else:
            if not admin_sdk:
                add("app/mac-bridge.mjs", (MCP / "mac-bridge.mjs").read_bytes())
            add("Install.command", '#!/bin/sh\ncd -P "$(dirname "$0")" || exit 1\nexec ./runtime/node ./setup.mjs\n', True)
        # Only dependencies pinned in the production lock. Never include
        # developer machine configs, registry manifests or credentials.
        lock = json.loads((MCP / "package-lock.json").read_text(encoding="utf8"))
        for key, spec in ([] if admin_sdk else sorted(lock["packages"].items())):
            if not key or spec.get("dev"):
                continue
            folder = dependencies / key
            meta = json.loads((folder / "package.json").read_text(encoding="utf8"))
            if spec["version"] != meta["version"]:
                raise ValueError(f"Dependency version mismatch for {key}")
            for file in sorted(folder.rglob("*")):
                rel = file.relative_to(folder)
                if file.is_symlink() or not file.is_file() or "node_modules" in rel.parts:
                    continue
                if file.suffix in (".js", ".cjs", ".mjs", ".json") or file.name.upper().startswith(("LICENSE", "NOTICE", "COPYING")):
                    add("app/" + key + "/" + rel.as_posix(), file.read_bytes())
        if admin_sdk:
            sdk = MCP / "sdk"
            if not (sdk / "node_modules" / "@rollup" / ("rollup-" + target + ("-msvc" if windows else ""))).is_dir():
                raise ValueError("Run npm ci in mcp/sdk on the target OS/architecture first")
            for filename in ("host.mjs", "instance.mjs", "session.mjs", "project.mjs", "log.mjs", "draft.mjs", "package.json", "package-lock.json"):
                add("app/sdk/" + filename, (sdk / filename).read_bytes())
            # Native libraries, compiler types, templates and WASM are required.
            # Include only installed packages from the SDK's isolated production lock.
            sdk_lock = json.loads((sdk / "package-lock.json").read_text(encoding="utf8"))
            for key, spec in sorted(sdk_lock["packages"].items()):
                if not key or spec.get("dev"):
                    continue
                folder = sdk / key
                if not folder.exists() and spec.get("optional"):
                    continue
                if not folder.resolve().is_relative_to(sdk.resolve()) or folder.is_symlink():
                    raise ValueError("Invalid SDK package path")
                if json.loads((folder / "package.json").read_text(encoding="utf8"))["version"] != spec["version"]:
                    raise ValueError("SDK dependency mismatch: " + key)
                for file in sorted(folder.rglob("*")):
                    rel = file.relative_to(folder)
                    if file.is_symlink() or not file.is_file() or "node_modules" in rel.parts:
                        continue
                    if file.name == ".DS_Store":
                        continue
                    if file.name in (".npmrc", ".env", "credentials.enc"):
                        raise ValueError("Unexpected SDK file " + str(rel))
                    add("app/sdk/" + key + "/" + rel.as_posix(), file.read_bytes(), bool(file.stat().st_mode & 0o111))
    checksum = hashlib.sha256(out.read_bytes()).hexdigest()
    out.with_suffix(".zip.sha256").write_bytes(f"{checksum}  {out.name}\n".encode("ascii"))
    print(out.name, out.stat().st_size, checksum)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", choices=TARGETS)
    parser.add_argument("--admin-sdk", action="store_true", help="Add the separate admin QA host for the local target")
    parser.add_argument("--dependencies", type=Path, default=MCP)
    parser.add_argument("--binaries", type=Path, default=MCP / "build" / "qa")
    args = parser.parse_args()
    for os_target in [args.target] if args.target else TARGETS:
        package(os_target, args.dependencies, args.binaries, args.admin_sdk)
